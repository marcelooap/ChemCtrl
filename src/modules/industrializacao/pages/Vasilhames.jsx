import React, { useState, useCallback, useEffect, useRef, useMemo, useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { useRealtimeEntity } from '@industrializacao/hooks/useRealtimeEntity';
import { useRecipes } from '@industrializacao/hooks/useRecipes';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import { Search, Eye, Pencil, Truck, FileText, Printer, Loader2, Plus, ArrowUpRight, History, Trash2 } from 'lucide-react';
import { Input } from '@shared/components/ui/input';
import { Button } from '@shared/components/ui/button';
import { Checkbox } from '@shared/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { useToast } from '@shared/components/ui/use-toast';
import ConfirmDialog from '@industrializacao/components/ConfirmDialog';
import { generateBoletaPDF, generateVasilhamesReportPDF } from '@industrializacao/lib/pdfReports';
import { usePermissions } from '@industrializacao/lib/rbac/PermissionProvider';
import { zeroOutTankaStock } from '@industrializacao/lib/tankUtils';
import {
  PACKAGING_TYPES,
  isAggregatedUnitContainer,
  getContainerPackageQty,
  formatAggregatedContainerLabel,
  isUnitPackagingLike,
  getOriginalPackageQty,
} from '@industrializacao/lib/packagingTypes';
import { fmtDate, fmtNumber, todayDateInputValue, toDateInputValue } from '@/i18n/formatters';
import { matchesSearchText, normalizeSearchKey } from '@shared/lib/utils';
import {
  buildContainerYardRestorePatch,
  collectIndVasilhameItemsForContainer,
  syncSaidaVolumeDoContainer,
} from '@transbordo/lib/saidaIndContainer';
import { reconcileValidatedSaidaEmbalagens } from '@transbordo/lib/saidaFiscal';
import AddTankDialog from '@industrializacao/components/vasilhames/AddTankDialog';
import HistoryDialog from '@industrializacao/components/vasilhames/HistoryDialog';
import PrintContainerLabelDialog from '@industrializacao/components/vasilhames/PrintContainerLabelDialog';
import FractionalBadge from '@industrializacao/components/production/FractionalBadge';
import {
  productionOfContainer,
  containerDisplayVolume,
  containerDisplayNetWeight,
  containerDisplayGrossWeight,
} from '@industrializacao/lib/fractionalSupply';
import {
  resolveRecipeForContainer as resolveRecipeFromList,
  resolveProductCode,
} from '@industrializacao/lib/recipeRevisions';
import { effectiveOriginsOfContainer, applyProportionalOriginReduction } from '@industrializacao/lib/containerOrigins';
import { initialVolumeForProductionPackaging } from '@industrializacao/lib/productionViewUtils';
import { appendPackageExit, listIndContainerExitHistory } from '@industrializacao/lib/packageExitHistory';
import PackageExitHistory from '@industrializacao/components/vasilhames/PackageExitHistory';
import { createTransferRelationLookup } from '@industrializacao/lib/containerTransferIndex';
import { loadChemflowSaidasCached } from '@industrializacao/lib/chemflowSaidasCache';
import {
  buildContainerRowIndex,
  buildFractionalTransferContainerIds,
  buildProductionMaps,
  containerMatchesFractionalKeyword,
} from '@industrializacao/lib/vasilhamesListIndex';

const CONTAINER_STATUS_KEYS = {
  'No Pátio': 'containers.status.yard',
  Expedido: 'containers.status.shipped',
};

const parseArr = (v) => Array.isArray(v) ? v : (typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return []; } })() : []);

export default function Vasilhames() {
  const { t, i18n } = useTranslation();
  const { user, isReadOnly } = useOutletContext();
  const { hasPermission } = usePermissions();
  const [searchParams, setSearchParams] = useSearchParams();
  const canCreate = !isReadOnly && hasPermission('containers.create');
  const canEdit = !isReadOnly && hasPermission('containers.edit');
  const canDeleteContainer = !isReadOnly && hasPermission('containers.delete');
  const { data: containers, loading, reload: load } = useRealtimeEntity('Container', () => base44.entities.Container.list('-created_date', 500));
  const { data: recipes } = useRecipes('-updated_date', 500);
  const { data: productions } = useRealtimeEntity('Production', () => base44.entities.Production.list('-created_date', 500));
  const { data: transfers } = useRealtimeEntity('Transfer', () => base44.entities.Transfer.list('-created_date', 500));
  const { data: containerOrigins } = useRealtimeEntity('ContainerOrigin', () => base44.entities.ContainerOrigin.list('-created_date', 2000));
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [clientFilter, setClientFilter] = useState('all');
  const [showView, setShowView] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [showDepart, setShowDepart] = useState(false);
  const [showAddTank, setShowAddTank] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [editing, setEditing] = useState(null);
  const [departDate, setDepartDate] = useState(new Date().toISOString().split('T')[0]);
  const [departItem, setDepartItem] = useState(null);
  const [departQty, setDepartQty] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [savingDepart, setSavingDepart] = useState(false);
  const [selected, setSelected] = useState(new Set());
  const [sending, setSending] = useState(false);
  const [labelTarget, setLabelTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [highlightId, setHighlightId] = useState(null);
  const highlightRef = useRef(null);
  const expedicaoReconciledRef = useRef(false);
  const { toast } = useToast();
  const [viewSaidas, setViewSaidas] = useState([]);
  const [loadingViewSaidas, setLoadingViewSaidas] = useState(false);

  const na = t('common.notAvailable');

  const translateContainerStatus = useCallback((status) => {
    const key = CONTAINER_STATUS_KEYS[status];
    return key ? t(key) : status;
  }, [t]);

  const canDelete = canDeleteContainer;

  const deferredSearch = useDeferredValue(search);
  const deferredClientFilter = useDeferredValue(clientFilter);

  const clients = useMemo(
    () => Array.from(new Set(containers.map((c) => c.client).filter(Boolean))).sort(),
    [containers]
  );

  const productionMaps = useMemo(
    () => buildProductionMaps(productions || []),
    [productions]
  );

  const transferLookup = useMemo(
    () => createTransferRelationLookup(transfers || []),
    [transfers]
  );

  const rowIndex = useMemo(
    () =>
      buildContainerRowIndex({
        containers,
        productions: productions || [],
        transfers: transfers || [],
        containerOrigins: containerOrigins || [],
      }),
    [containers, productions, transfers, containerOrigins]
  );

  const fractionalTransferIds = useMemo(
    () => buildFractionalTransferContainerIds(transfers || []),
    [transfers]
  );

  const filtered = useMemo(() => {
    const qRaw = deferredSearch.toLowerCase().trim();
    const q = normalizeSearchKey(qRaw);
    const fractionalKeywords = new Set([
      'fracionado',
      'frac',
      'fractional',
      (t('production.fractional.badgeContainer') || '').toLowerCase().trim(),
      (t('production.fractional.badge') || '').toLowerCase().trim(),
    ].filter(Boolean));
    const isFractionalKeyword = Boolean(qRaw && fractionalKeywords.has(qRaw));

    return containers.filter((c) => {
      // Tankagem sem OP (ex.: glacial via sync/estoque) fica só na Tankagem.
      // Envase de PA com OP (ex.: ACE 75) ou complementação de OP continua listado em Vasilhames.
      const isTank = String(c.type || '').toLowerCase().includes('tank');
      const rowMeta = rowIndex.get(c.id);
      const hasOp = Boolean(
        String(c.op_number || '').trim() ||
          c.production_id ||
          rowMeta?.hasOpOrigin
      );
      if (isTank && !hasOp) return false;

      let matchSearch;
      if (!q) {
        matchSearch = true;
      } else if (isFractionalKeyword) {
        const prod = productionMaps.resolve(c);
        matchSearch = containerMatchesFractionalKeyword(
          c,
          prod,
          transfers,
          fractionalTransferIds
        );
      } else {
        const originSearchFields = (rowMeta?.origins || []).flatMap((o) => [
          o?.op_number,
          o?.numero_op,
          o?.lot,
          o?.lote,
        ]);
        matchSearch = [
          c.product,
          c.client,
          c.container_number,
          c.barril_number,
          c.lot,
          c.op_number,
          ...originSearchFields,
        ].some((v) => matchesSearchText(v, q));
      }
      const matchStatus = statusFilter === 'all' || c.status === statusFilter;
      const matchClient =
        deferredClientFilter === 'all' || c.client === deferredClientFilter;
      return matchSearch && matchStatus && matchClient;
    });
  }, [
    containers,
    deferredSearch,
    deferredClientFilter,
    productionMaps,
    rowIndex,
    transfers,
    fractionalTransferIds,
    t,
    statusFilter,
  ]);

  const productCodeOf = (c) => {
    const production = productionOfContainer(c, productions || []);
    return resolveProductCode(recipes || [], c, production) || c.product;
  };

  const handlePrintLabel = (container) => {
    setLabelTarget(container);
  };

  const toggleSelect = (id) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const allFilteredSelected = filtered.length > 0 && filtered.every(c => selected.has(c.id));
  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelected(prev => {
        const next = new Set(prev);
        filtered.forEach(c => next.delete(c.id));
        return next;
      });
    } else {
      setSelected(prev => {
        const next = new Set(prev);
        filtered.forEach(c => next.add(c.id));
        return next;
      });
    }
  };

  const selectedContainers = containers.filter(c => selected.has(c.id));

  const enviarDados = () => {
    const productIds = new Set(selectedContainers.map(productCodeOf));
    if (productIds.size > 1) {
      toast({
        title: t('containers.vasilhames.validationTitle'),
        description: t('containers.vasilhames.validationSameProduct'),
        variant: 'destructive',
      });
      return;
    }
    setSending(true);
    try {
      const first = selectedContainers[0];
      const production = productionOfContainer(first, productions || []);
      const recipe = resolveRecipeFromList(recipes || [], first, production);
      generateVasilhamesReportPDF(selectedContainers, recipe, recipes || [], productions || []);
      toast({ title: t('containers.messages.reportGenerated'), description: t('containers.messages.reportExported', { count: selectedContainers.length }) });
    } catch (err) {
      toast({ title: t('containers.vasilhames.reportError'), description: err.message, variant: 'destructive' });
    } finally {
      setSending(false);
    }
  };

  const fmt = (n) => fmtNumber(n || 0, { minimumFractionDigits: 0, maximumFractionDigits: 0 }, i18n.language);
  const fmtWeight = (n) => fmtNumber(n || 0, { minimumFractionDigits: 0, maximumFractionDigits: 0 }, i18n.language);
  const prodOf = (c) => productionOfContainer(c, productions);
  const fmtRegId = (n) => n != null ? String(n).padStart(2, '0') : na;

  const restoreContainerToYard = async (container) => {
    let linked = [];
    try {
      const saidas = await loadChemflowSaidasCached();
      linked = collectIndVasilhameItemsForContainer(saidas, container.id).filter(
        ({ saida }) => saida?.enviado_ao_fiscal || saida?.status === 'enviado_fiscal'
      );
      // Se não houver saída fiscal, ainda tenta qualquer vínculo para recuperar volume
      if (linked.length === 0) {
        linked = collectIndVasilhameItemsForContainer(saidas, container.id);
      }
    } catch {
      linked = [];
    }

    const patch =
      buildContainerYardRestorePatch(container, linked) || {
        status: 'No Pátio',
        departure_date: null,
      };

    await base44.entities.Container.update(container.id, patch);
    return patch;
  };

  const saveEdit = async () => {
    const original = containers.find((c) => c.id === editing.id) || editing;
    const wantYard =
      editing.status === 'No Pátio' || !String(editing.departure_date || '').trim();
    const wasExpedido =
      original.status === 'Expedido' || Boolean(original.departure_date);

    setSavingEdit(true);
    try {
      if (wantYard && wasExpedido) {
        await restoreContainerToYard(original);
      } else {
        const updates = { ...editing };
        const cleanNextLot = String(updates.lot ?? '').replace(/[\t\r\n]+/g, ' ').trim();
        const cleanPrevLot = String(original.lot ?? '').trim();
        const prevVolNum = parseFloat(original.volume) || 0;
        const nextVolNum = parseFloat(updates.volume) || 0;
        const lotChanged = cleanNextLot !== cleanPrevLot;
        const volChanged = Math.abs(nextVolNum - prevVolNum) > 0.001;
        updates.lot = cleanNextLot;

        if (Array.isArray(original.composicao) && original.composicao.length > 0 && (lotChanged || volChanged)) {
          const editedAt = new Date().toISOString();
          let nextComp = original.composicao.map((entry) => ({ ...entry }));
          if (lotChanged && cleanNextLot) {
            const uniqueLots = new Set(
              nextComp.map((c) => String(c.lote ?? c.lot ?? '').trim()).filter(Boolean)
            );
            nextComp = nextComp.map((c) => {
              const currLot = String(c.lote ?? c.lot ?? '').trim();
              if (uniqueLots.size <= 1 || !cleanPrevLot || currLot === cleanPrevLot) {
                const origLote = String(c.lote_original || currLot || cleanPrevLot || '').trim() || null;
                const prevHist = Array.isArray(c.lote_historico) ? c.lote_historico : [];
                return {
                  ...c,
                  lote: cleanNextLot,
                  lot: cleanNextLot,
                  lote_original: origLote,
                  lote_manual: true,
                  lote_historico: [
                    ...prevHist,
                    { de: currLot || cleanPrevLot || null, para: cleanNextLot, alterado_em: editedAt },
                  ],
                };
              }
              return c;
            });
          }
          if (volChanged) {
            const totalCurr = nextComp.reduce((s, c) => s + (Number(c.volume_atual ?? c.volume ?? c.quantidade_l) || 0), 0);
            if (nextVolNum <= 0) {
              nextComp = nextComp.map((c) => ({ ...c, volume_atual: 0, quantidade_l: 0 }));
            } else if (totalCurr > 0) {
              let allocated = 0;
              nextComp = nextComp.map((c, idx) => {
                const currV = Number(c.volume_atual ?? c.volume ?? c.quantidade_l) || 0;
                const scaled =
                  idx === nextComp.length - 1
                    ? Math.max(0, Math.round((nextVolNum - allocated) * 1000) / 1000)
                    : Math.round(((currV * nextVolNum) / totalCurr) * 1000) / 1000;
                allocated += scaled;
                return { ...c, volume_atual: scaled, quantidade_l: scaled };
              });
            } else if (nextComp.length === 1) {
              nextComp[0] = { ...nextComp[0], volume_atual: nextVolNum, quantidade_l: nextVolNum };
            }
          }
          updates.composicao = nextComp;
        }

        if (wantYard) {
          updates.status = 'No Pátio';
          updates.departure_date = null;
        } else {
          updates.status = 'Expedido';
          updates.is_fractional = false;
          updates.departure_date =
            editing.departure_date || todayDateInputValue();
        }
        await base44.entities.Container.update(editing.id, updates);
        const prevVol = prevVolNum;
        const nextVol = nextVolNum;
        if (Math.abs(nextVol - prevVol) > 0.001) {
          try {
            await syncSaidaVolumeDoContainer(editing.id, updates, {
              previousVolume: prevVol,
            });
          } catch (err) {
            console.error(
              '[Ind] Falha ao alinhar saídas após editar volume do vasilhame:',
              err
            );
          }
        }
      }
      if ((editing.type || '').toLowerCase().includes('tank') && editing.container_number) {
        await zeroOutTankaStock(editing.container_number);
      }
      setShowEdit(false); load();
      toast({ title: t('containers.messages.updated') });
    } catch (err) {
      toast({ title: t('errors.saveFailed'), description: err.message, variant: 'destructive' });
    } finally {
      setSavingEdit(false);
    }
  };

  const confirmDepart = async () => {
    if (!departItem) return;

    // Sem data = reverter para No Pátio + restaurar volume da embalagem
    if (!String(departDate || '').trim()) {
      setSavingDepart(true);
      try {
        await restoreContainerToYard(departItem);
        setShowDepart(false);
        load();
        toast({ title: t('containers.messages.statusRevertedToYard') });
      } catch (err) {
        toast({ title: t('containers.messages.departError'), description: err.message, variant: 'destructive' });
      } finally {
        setSavingDepart(false);
      }
      return;
    }

    const aggregated = isAggregatedUnitContainer(departItem);
    const stockQty = getContainerPackageQty(departItem);

    if (aggregated) {
      const removeQty = parseInt(departQty, 10);
      if (!Number.isFinite(removeQty) || removeQty < 1) {
        toast({
          title: t('containers.vasilhames.validationTitle'),
          description: t('containers.vasilhames.departQtyRequired'),
          variant: 'destructive',
        });
        return;
      }
      if (removeQty > stockQty) {
        toast({
          title: t('containers.vasilhames.validationTitle'),
          description: t('containers.vasilhames.departQtyExceeded', { stock: stockQty }),
          variant: 'destructive',
        });
        return;
      }
    }

    setSavingDepart(true);
    try {
      const production = prodOf(departItem);
      const initialVolume = initialVolumeForProductionPackaging(
        departItem,
        containerOrigins,
        production,
      );
      const originalQty = getOriginalPackageQty(departItem, {
        initialVolume,
        productionVolume: production?.volume,
      });
      const qtyShipped = aggregated ? parseInt(departQty, 10) : 1;
      const oldVolume = parseFloat(departItem.volume) || 0;
      const withdrawnVolume = aggregated && qtyShipped < stockQty
        ? oldVolume * (qtyShipped / stockQty)
        : oldVolume;
      const historyPatch = {
        original_package_qty: originalQty,
        package_exits: appendPackageExit(departItem.package_exits, {
          date: departDate,
          qty: qtyShipped,
          volume: withdrawnVolume,
          source: 'patio',
          operator: user?.nome || user?.full_name || '',
        }),
      };

      if (aggregated) {
        const removeQty = parseInt(departQty, 10);
        if (removeQty >= stockQty) {
          await base44.entities.Container.update(departItem.id, {
            status: 'Expedido',
            departure_date: departDate,
            is_fractional: false,
            ...historyPatch,
          });
        } else {
          const newQty = stockQty - removeQty;
          const ratio = newQty / stockQty;
          const newVolume = oldVolume - withdrawnVolume;
          const newNet = (parseFloat(departItem.net_weight) || 0) * ratio;
          const tare = parseFloat(departItem.tare) || 0;
          const newGross = newNet + tare * newQty;

          await base44.entities.Container.update(departItem.id, {
            container_number: formatAggregatedContainerLabel(newQty, departItem.type),
            volume: newVolume,
            net_weight: newNet,
            gross_weight: newGross,
            ...historyPatch,
          });

          await applyProportionalOriginReduction(
            base44.entities,
            containerOrigins,
            departItem.id,
            withdrawnVolume,
          );
        }
      } else {
        await base44.entities.Container.update(departItem.id, {
          status: 'Expedido',
          departure_date: departDate,
          is_fractional: false,
          ...historyPatch,
        });
      }
      setShowDepart(false);
      load();
      toast({ title: t('containers.messages.departRegistered') });
    } catch (err) {
      toast({ title: t('containers.messages.departError'), description: err.message, variant: 'destructive' });
    } finally {
      setSavingDepart(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await base44.entities.Container.delete(deleteTarget.id);
      toast({ title: t('containers.messages.deleted') });
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast({ title: t('containers.messages.deleteError'), description: err.message, variant: 'destructive' });
    }
  };

  const statusBadge = (s) => {
    const c = { 'No Pátio': 'bg-amber-100 text-amber-700', Expedido: 'bg-green-100 text-green-700' };
    return <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${c[s] || 'bg-muted'}`}>{translateContainerStatus(s)}</span>;
  };

  const filteredYard = useMemo(
    () => filtered.filter((c) => c.status === 'No Pátio'),
    [filtered]
  );
  const noPatioCount = useMemo(
    () => filteredYard.reduce((s, c) => s + getContainerPackageQty(c), 0),
    [filteredYard]
  );
  const noPatioVolume = useMemo(
    () =>
      filteredYard.reduce(
        (s, c) => s + (rowIndex.get(c.id)?.displayVolume ?? containerDisplayVolume(c, productions)),
        0
      ),
    [filteredYard, rowIndex, productions]
  );

  useEffect(() => {
    const id = searchParams.get('id');
    if (!id || loading) return;
    const match = containers.find((c) => c.id === id);
    if (!match) return;
    setHighlightId(id);
    setSearch('');
    setStatusFilter('all');
    setClientFilter('all');
    const next = new URLSearchParams(searchParams);
    next.delete('id');
    setSearchParams(next, { replace: true });
  }, [searchParams, loading, containers, setSearchParams]);

  // Corrige containers validados na saída que ficaram "No Pátio" sem data.
  useEffect(() => {
    if (loading || !containers?.length || expedicaoReconciledRef.current) {
      return undefined;
    }
    expedicaoReconciledRef.current = true;
    let cancelled = false;
    (async () => {
      try {
        const saidas = await loadChemflowSaidasCached();
        if (cancelled) return;
        const { containersFixed } = await reconcileValidatedSaidaEmbalagens(
          saidas || []
        );
        if (!cancelled && containersFixed > 0) {
          load();
        }
      } catch (err) {
        console.error(
          '[Vasilhames] Falha ao reconciliar expedição das saídas:',
          err
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loading, containers?.length, load]);

  useEffect(() => {
    if (!highlightId || !highlightRef.current) return;
    highlightRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const timer = setTimeout(() => setHighlightId(null), 4000);
    return () => clearTimeout(timer);
  }, [highlightId, filtered]);

  useEffect(() => {
    if (!showView || !viewing?.id || !isUnitPackagingLike(viewing.type, viewing.container_number)) {
      setViewSaidas([]);
      setLoadingViewSaidas(false);
      return undefined;
    }
    let cancelled = false;
    setLoadingViewSaidas(true);
    loadChemflowSaidasCached()
      .then((list) => {
        if (!cancelled) setViewSaidas(list || []);
      })
      .catch(() => {
        if (!cancelled) setViewSaidas([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingViewSaidas(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showView, viewing?.id, viewing?.type, viewing?.container_number]);

  const viewExitHistoryRows = useMemo(() => {
    if (!viewing?.id || !isUnitPackagingLike(viewing.type, viewing.container_number)) {
      return [];
    }
    const saidasForContainer = (viewSaidas || []).filter((s) =>
      (s.itens || []).some((item) => item?.container_id === viewing.id)
    );
    return listIndContainerExitHistory({
      container: containers.find((c) => c.id === viewing.id) || viewing,
      origins: containerOrigins,
      saidas: saidasForContainer,
      production: prodOf(viewing),
    });
  }, [viewing, viewSaidas, containerOrigins, containers, productions]);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="shrink-0 flex items-center justify-between mb-4">
        <div>
          <h1 className="text-2xl font-bold">{t('containers.vasilhames.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('containers.vasilhames.subtitle', { count: containers.length })}</p>
        </div>
        {canCreate && (
          <Button onClick={() => setShowAddTank(true)} style={{ background: '#2575D1' }} className="text-white hover:opacity-90">
            <Plus className="w-4 h-4 mr-2" /> {t('containers.actions.addTank')}
          </Button>
        )}
      </div>

      <div className="bg-card rounded-xl shadow-sm border border-border flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="shrink-0 p-4 border-b border-border flex items-center gap-3">
          <div className="relative flex-1 max-w-md"><Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" /><Input placeholder={t('containers.vasilhames.searchPlaceholder')} value={search} onChange={e => setSearch(e.target.value)} className="pl-9" /></div>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-32"><SelectValue placeholder={t('common.all')} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('common.all')}</SelectItem>
              <SelectItem value="No Pátio">{t('containers.status.yard')}</SelectItem>
              <SelectItem value="Expedido">{t('containers.status.shipped')}</SelectItem>
            </SelectContent>
          </Select>
          <Select value={clientFilter} onValueChange={setClientFilter}>
            <SelectTrigger className="w-44"><SelectValue placeholder={t('containers.fields.client')} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('containers.vasilhames.allClients')}</SelectItem>
              {clients.map(cl => <SelectItem key={cl} value={cl}>{cl}</SelectItem>)}
            </SelectContent>
          </Select>
          {selected.size > 0 && (
            <Button onClick={enviarDados} disabled={sending} className="text-white" style={{ background: '#2575D1' }}>
              {sending ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> {t('containers.vasilhames.generating')}</> : <><FileText className="w-4 h-4 mr-2" /> {t('containers.vasilhames.sendData', { count: selected.size })}</>}
            </Button>
          )}
          <Button variant="outline" onClick={() => setShowHistory(true)} className="gap-2 ml-auto shrink-0">
            <History className="w-4 h-4" /> {t('containers.actions.history')}
          </Button>
        </div>

        {loading ? <div className="flex items-center justify-center h-32"><div className="w-6 h-6 border-2 border-border border-t-[#2575D1] rounded-full animate-spin" /></div> : (
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto">
            <table className="w-full chemctrl-table">
              <thead className="sticky top-0 z-10"><tr className="border-b border-border bg-muted/50/50">
                <th className="px-3 py-3 text-center w-10"><Checkbox checked={allFilteredSelected} onCheckedChange={toggleSelectAll} aria-label={t('containers.vasilhames.selectAll')} /></th>
                <th className="px-4 py-3 text-left">{t('quality.ensaios.table.id')}</th>
                <th className="px-4 py-3 text-left whitespace-nowrap" title={t('containers.vasilhames.fillDateHint')}>{t('containers.vasilhames.fillDate')}</th>
                <th className="px-4 py-3 text-left">{t('production.opNumber')}</th>
                <th className="px-4 py-3 text-left">{t('containers.fields.plateNumber')}</th>
                <th className="px-4 py-3 text-left">{t('containers.fields.barrelNumber')}</th>
                <th className="px-4 py-3 text-left">{t('containers.fields.product')}</th>
                <th className="px-4 py-3 text-left">{t('containers.fields.client')}</th>
                <th className="px-4 py-3 text-left">{t('quality.fields.lot')}</th>
                <th className="px-4 py-3 text-right">{t('containers.fields.volume')} (L)</th>
                <th className="px-4 py-3 text-center">{t('containers.fields.status')}</th>
                <th className="px-4 py-3 text-left">{t('containers.vasilhames.departureDate')}</th>
                <th className="px-4 py-3 text-center">{t('common.actions')}</th>
              </tr></thead>
              <tbody>
                {filtered.map(c => {
                  const rowMeta = rowIndex.get(c.id);
                  const prod = rowMeta?.production ?? prodOf(c);
                  const isHighlighted = highlightId === c.id;
                  return (
                  <tr
                    key={c.id}
                    ref={isHighlighted ? highlightRef : undefined}
                    className={`border-b border-border hover:bg-accent/30 ${selected.has(c.id) ? 'bg-blue-50/40' : ''} ${isHighlighted ? 'bg-primary/10 ring-2 ring-inset ring-primary' : ''}`}
                  >
                    <td className="px-3 py-2.5 text-center"><Checkbox checked={selected.has(c.id)} onCheckedChange={() => toggleSelect(c.id)} aria-label={t('containers.vasilhames.selectItem', { label: c.container_number || c.id })} /></td>
                    <td className="px-4 py-2.5 text-sm font-bold text-muted-foreground">{fmtRegId(c.registration_id)}</td>
                    <td className="px-4 py-2.5 text-sm whitespace-nowrap">{c.created_date ? fmtDate(c.created_date, undefined, i18n.language) : na}</td>
                    <td className="px-4 py-2.5 font-semibold text-sm" style={{ color: '#2575D1' }}>
                      {(c.op_number || rowMeta?.primaryOpNumber) ? (
                        <span className="inline-flex items-center gap-1">
                          {c.op_number || rowMeta?.primaryOpNumber}
                          {(rowMeta?.extraOriginCount ?? 0) > 0 && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-700">
                              +{rowMeta.extraOriginCount}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">{t('containers.vasilhames.manual')}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-sm font-medium">
                      <span className="inline-flex items-center gap-1">
                        {c.container_number}
                        {rowMeta?.transferRel && (
                            <ArrowUpRight
                              className="w-3.5 h-3.5"
                              style={{ color: '#4B0082' }}
                              title={
                                rowMeta.transferRel.role === 'origem'
                                  ? t('containers.vasilhames.transferOrigin')
                                  : t('containers.vasilhames.transferDest')
                              }
                            />
                          )}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-sm font-medium">{c.barril_number || na}</td>
                    <td className="px-4 py-2.5 text-sm">{c.product}</td>
                    <td className="px-4 py-2.5 text-sm text-muted-foreground">{c.client}</td>
                    <td className="px-4 py-2.5 text-sm">{c.lot}</td>
                    <td className="px-4 py-2.5 text-right text-sm font-medium">
                      <span className="inline-flex items-center justify-end gap-1">
                        <FractionalBadge
                          production={prod}
                          container={c}
                          transfers={transfers}
                          fractional={rowMeta?.showFractionalBadge}
                          variant="container"
                        />
                        {fmt(rowMeta?.displayVolume ?? containerDisplayVolume(c, productions))}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-center">{statusBadge(c.status)}</td>
                    <td className="px-4 py-2.5 text-sm">{c.departure_date ? fmtDate(c.departure_date, undefined, i18n.language) : na}</td>
                    <td className="px-4 py-2.5 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button onClick={() => handlePrintLabel(c)} className="p-1 rounded hover:bg-muted" title={t('containers.vasilhames.printLabel')}><Printer className="w-3.5 h-3.5 text-muted-foreground" /></button>
                        <button onClick={() => { setViewing(c); setShowView(true); }} className="p-1 rounded hover:bg-muted"><Eye className="w-3.5 h-3.5 text-muted-foreground" /></button>
                        {canEdit && <button onClick={() => { setEditing({ ...c }); setShowEdit(true); }} className="p-1 rounded hover:bg-muted"><Pencil className="w-3.5 h-3.5 text-muted-foreground" /></button>}
                        {canDelete && <button onClick={() => setDeleteTarget(c)} className="p-1 rounded hover:bg-red-50" title={t('containers.vasilhames.delete')}><Trash2 className="w-3.5 h-3.5 text-red-500" /></button>}
                        {canEdit && (
                          <button
                            onClick={() => {
                              setDepartItem(c);
                              setDepartDate(
                                c.departure_date
                                  ? toDateInputValue(c.departure_date)
                                  : todayDateInputValue()
                              );
                              setDepartQty(isAggregatedUnitContainer(c) ? '1' : '');
                              setShowDepart(true);
                            }}
                            className="p-1 rounded hover:bg-muted"
                            title={t('containers.actions.depart')}
                          >
                            <Truck className="w-3.5 h-3.5 text-green-600" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );})}
              </tbody>
            </table>
          </div>
        )}
        <div className="shrink-0 px-4 py-3 border-t border-border flex items-center gap-6 text-xs text-muted-foreground">
          <span>{t('containers.vasilhames.yardCount')}: <strong>{noPatioCount}</strong></span>
          <span>{t('containers.vasilhames.yardVolume')}: <strong>{fmt(noPatioVolume)} L</strong></span>
          <span>{t('containers.vasilhames.displayed')}: {filtered.length}</span>
          {selected.size > 0 && (
            <>
              <span className="font-semibold" style={{ color: '#2575D1' }}>{t('containers.vasilhames.selected')}: {selected.size}</span>
              <button onClick={() => setSelected(new Set())} className="text-blue-500 underline">{t('containers.vasilhames.clearSelection')}</button>
            </>
          )}
        </div>
      </div>

      {/* View */}
      <Dialog open={showView} onOpenChange={setShowView}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{t('containers.vasilhames.viewTitle')}</DialogTitle></DialogHeader>
          {viewing && (
            <div className="space-y-5">
              <div className="flex items-center gap-4 p-4 rounded-lg bg-blue-50">
                <div className="flex-1">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t('containers.fields.plateNumber')}</p>
                  <p className="text-lg font-bold mt-0.5">{viewing.container_number || na}</p>
                </div>
                <div className="w-px h-12 bg-border" />
                <div className="flex-1">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t('containers.fields.barrelNumber')}</p>
                  <p className="text-lg font-bold mt-0.5">{viewing.barril_number || na}</p>
                </div>
                <div className="w-px h-12 bg-border" />
                <div className="flex-1">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t('containers.fields.registrationId')}</p>
                  <p className="text-lg font-bold mt-0.5 text-primary">{fmtRegId(viewing.registration_id)}</p>
                </div>
              </div>

              <div>
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-1 h-4 rounded" style={{ background: '#2575D1' }} />
                  <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wide">{t('containers.vasilhames.opData')}</h4>
                </div>
                <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm bg-muted/50/50 rounded-lg p-4">
                  <div className="flex items-center justify-between border-b border-border pb-2"><span className="text-muted-foreground">{t('production.opNumber')}</span><span className="font-bold" style={{ color: '#2575D1' }}>{viewing.op_number || na}</span></div>
                  <div className="flex items-center justify-between border-b border-border pb-2"><span className="text-muted-foreground">{t('quality.fields.lot')}</span><span className="font-medium">{viewing.lot || na}</span></div>
                  <div className="flex items-center justify-between border-b border-border pb-2"><span className="text-muted-foreground">{t('containers.fields.product')}</span><span className="font-bold text-right">{viewing.product || na}</span></div>
                  <div className="flex items-center justify-between border-b border-border pb-2"><span className="text-muted-foreground">{t('containers.fields.client')}</span><span className="font-medium text-right">{viewing.client || na}</span></div>
                  <div className="flex items-center justify-between"><span className="text-muted-foreground">{t('containers.fields.status')}</span>{statusBadge(viewing.status)}</div>
                  <div className="flex items-center justify-between"><span className="text-muted-foreground">{t('containers.vasilhames.departureDate')}</span><span className="font-medium">{viewing.departure_date ? fmtDate(viewing.departure_date, undefined, i18n.language) : na}</span></div>
                </div>
              </div>

              <div>
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-1 h-4 rounded" style={{ background: '#2575D1' }} />
                  <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wide">{t('containers.vasilhames.packagingData')}</h4>
                </div>
                <div className="grid grid-cols-3 gap-3 text-sm">
                  <div className="bg-muted/50/50 rounded-lg p-3"><p className="text-xs text-muted-foreground mb-1">{t('containers.vasilhames.type')}</p><p className="font-bold">{viewing.type || na}</p></div>
                  <div className="bg-muted/50/50 rounded-lg p-3"><p className="text-xs text-muted-foreground mb-1">{t('containers.fields.volume')} (L)</p><p className="font-bold text-base inline-flex items-center gap-1" style={{ color: '#2575D1' }}><FractionalBadge production={prodOf(viewing)} container={viewing} transfers={transfers} variant="container" />{fmt(containerDisplayVolume(viewing, productions))}</p></div>
                  <div className="bg-muted/50/50 rounded-lg p-3"><p className="text-xs text-muted-foreground mb-1">{t('containers.vasilhames.tare')}</p><p className="font-medium">{fmt(viewing.tare)}</p></div>
                  <div className="bg-muted/50/50 rounded-lg p-3"><p className="text-xs text-muted-foreground mb-1">{t('containers.fields.netWeight')} (kg)</p><p className="font-bold text-base text-green-700">{fmtWeight(containerDisplayNetWeight(viewing, productions, recipes))}</p></div>
                  <div className="bg-muted/50/50 rounded-lg p-3"><p className="text-xs text-muted-foreground mb-1">{t('containers.fields.grossWeight')} (kg)</p><p className="font-bold text-base">{fmtWeight(containerDisplayGrossWeight(viewing, productions, recipes))}</p></div>
                  <div className="bg-muted/50/50 rounded-lg p-3"><p className="text-xs text-muted-foreground mb-1">{t('containers.vasilhames.minTest')}</p><p className="font-medium">{viewing.min_test_date ? fmtDate(viewing.min_test_date, undefined, i18n.language) : na}</p></div>
                </div>
              </div>

              {(() => {
                const origins = effectiveOriginsOfContainer(containerOrigins, viewing);
                if (origins.length === 0) return null;
                return (
                  <div>
                    <div className="flex items-center gap-2 mb-3">
                      <div className="w-1 h-4 rounded" style={{ background: '#2575D1' }} />
                      <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wide">{t('containers.vasilhames.compositionByOrigin')}</h4>
                    </div>
                    <div className="bg-muted/50/50 rounded-lg p-4 space-y-1.5 text-sm">
                      {origins.map((o, i) => (
                        <div key={o.id || i} className="flex items-center gap-3 text-xs bg-card rounded px-3 py-2 border border-border">
                          <span className="text-muted-foreground tabular-nums">{String(i + 1).padStart(2, '0')}-</span>
                          <span className="font-semibold" style={{ color: '#2575D1' }}>{o.op_number || na}</span>
                          <span className="text-muted-foreground">{t('quality.fields.lot')}: {o.lot || na}</span>
                          <span className="ml-auto font-medium">{fmt(o.volume)} L</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {isUnitPackagingLike(viewing.type, viewing.container_number) && (
                <PackageExitHistory
                  loading={loadingViewSaidas}
                  rows={viewExitHistoryRows}
                />
              )}

              <div>
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-1 h-4 rounded" style={{ background: '#2575D1' }} />
                  <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wide">{t('containers.vasilhames.logistics')}</h4>
                </div>
                <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm bg-muted/50/50 rounded-lg p-4">
                  <div className="flex items-center justify-between border-b border-border pb-2"><span className="text-muted-foreground">{t('containers.fields.seals')}</span><span className="font-medium text-right">{viewing.seals || na}</span></div>
                  <div className="flex items-center justify-between border-b border-border pb-2"><span className="text-muted-foreground">{t('containers.vasilhames.sling')}</span><span className="font-medium">{viewing.sling || na}</span></div>
                  <div className="flex items-center justify-between"><span className="text-muted-foreground">{t('containers.vasilhames.gps')}</span><span className="font-medium">{viewing.gps || na}</span></div>
                  <div className="flex items-center justify-between"><span className="text-muted-foreground">{t('common.responsible')}</span><span className="font-medium">{viewing.operator || na}</span></div>
                </div>
              </div>

              {(() => {
                const rel = transferLookup(viewing);
                if (!rel) return null;
                const { transfer, role } = rel;
                const origins = parseArr(transfer.origins);
                const dests = parseArr(transfer.destinations);
                return (
                  <div>
                    <div className="flex items-center gap-2 mb-3">
                      <div className="w-1 h-4 rounded bg-purple-600" />
                      <h4 className="text-xs font-bold uppercase tracking-wide text-purple-700">{t('containers.transfer.title')}</h4>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">
                        {role === 'origem' ? t('containers.transferPage.roles.origin') : t('containers.transferPage.roles.destination')}
                      </span>
                    </div>
                    <div className="bg-muted/50/50 rounded-lg p-4 space-y-3 text-sm">
                      <div className="grid grid-cols-3 gap-3 pb-2 border-b border-border">
                        <div><p className="text-xs text-muted-foreground">{t('containers.transferPage.table.record')}</p><p className="font-bold" style={{ color: '#7C3AED' }}>{transfer.transfer_number || na}</p></div>
                        <div><p className="text-xs text-muted-foreground">{t('common.date')}</p><p className="font-medium">{transfer.date ? fmtDate(transfer.date, undefined, i18n.language) : na}</p></div>
                        <div><p className="text-xs text-muted-foreground">{t('common.type')}</p><p className="font-medium">{dests[0]?.type || transfer.destination_type || na}</p></div>
                      </div>
                      {origins.length > 0 && (
                        <div>
                          <p className="text-xs font-semibold text-muted-foreground mb-2">{t('containers.vasilhames.originPackaging')}</p>
                          <div className="space-y-1.5">
                            {origins.map((o, i) => (
                              <div key={i} className="flex items-center gap-3 text-xs bg-card rounded px-3 py-1.5 border border-border">
                                <span className="font-semibold" style={{ color: '#2575D1' }}>{o.container_number || na}</span>
                                <span className="text-muted-foreground">{o.barril_number || na}</span>
                                <span className="text-muted-foreground">{t('quality.fields.lot')}: {o.lot || na}</span>
                                <span className="ml-auto font-medium">{t('containers.vasilhames.volumeWithdrawn')}: {fmt(o.volume_used)} L</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {dests.length > 0 && (
                        <div>
                          <p className="text-xs font-semibold text-muted-foreground mb-2">{t('containers.vasilhames.destinations')}</p>
                          <div className="space-y-1.5">
                            {dests.map((d, i) => (
                              <div key={i} className="flex items-center gap-3 text-xs bg-card rounded px-3 py-1.5 border border-border">
                                <span className="font-semibold" style={{ color: '#2575D1' }}>{d.placa || na}</span>
                                <span className="text-muted-foreground">{d.barril || na}</span>
                                <span className="text-muted-foreground">{d.packaging_type || d.type || na}</span>
                                <span className="ml-auto font-medium">{t('containers.fields.volume')}: {fmt(d.volume)} L</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
          <div className="flex justify-between mt-4 pt-4 border-t">
            <Button variant="outline" onClick={() => generateBoletaPDF(viewing, productions, recipes)} className="gap-2">
              <FileText className="w-4 h-4" /> {t('containers.actions.generateBoleta')}
            </Button>
            <Button variant="outline" onClick={() => setShowView(false)}>{t('buttons.close')}</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit */}
      <Dialog open={showEdit} onOpenChange={setShowEdit}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{t('containers.vasilhames.editTitle', { product: editing?.product })}</DialogTitle></DialogHeader>
          {editing && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-muted-foreground">{t('containers.fields.plateNumber')}</label>
                <Input value={editing.container_number || ''} onChange={e => setEditing({ ...editing, container_number: e.target.value })} />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">{t('containers.fields.barrelNumber')}</label>
                <Input value={editing.barril_number || ''} onChange={e => setEditing({ ...editing, barril_number: e.target.value })} />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">{t('containers.vasilhames.type')}</label>
                <Select value={editing.type || ''} onValueChange={v => setEditing({ ...editing, type: v })}>
                  <SelectTrigger><SelectValue placeholder={t('common.selectOption')} /></SelectTrigger>
                  <SelectContent>
                    {PACKAGING_TYPES.map(type => <SelectItem key={type} value={type}>{type}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">{t('quality.fields.lot')}</label>
                <Input value={editing.lot || ''} onChange={e => setEditing({ ...editing, lot: e.target.value })} placeholder={t('containers.vasilhames.lotPlaceholder')} />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">{t('containers.fields.volume')} (L)</label>
                <Input type="number" value={editing.volume || ''} onChange={e => setEditing({ ...editing, volume: parseFloat(e.target.value) || 0 })} />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">{t('containers.fields.seals')}</label>
                <Input value={editing.seals || ''} onChange={e => setEditing({ ...editing, seals: e.target.value })} />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">{t('containers.vasilhames.tare')}</label>
                <Input type="number" value={editing.tare || ''} onChange={e => setEditing({ ...editing, tare: parseFloat(e.target.value) || 0 })} />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">{t('containers.vasilhames.sling')}</label>
                <Input value={editing.sling || ''} onChange={e => setEditing({ ...editing, sling: e.target.value })} />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">{t('containers.vasilhames.gps')}</label>
                <Input value={editing.gps || ''} onChange={e => setEditing({ ...editing, gps: e.target.value })} />
              </div>
              <div className="col-span-2">
                <label className="text-xs font-medium text-muted-foreground">{t('containers.vasilhames.minTestDate')}</label>
                <Input type="date" value={editing.min_test_date || ''} onChange={e => setEditing({ ...editing, min_test_date: e.target.value })} />
              </div>
              <div className="col-span-2">
                <label className="text-xs font-medium text-muted-foreground">{t('containers.fields.status')}</label>
                <Select
                  value={editing.status || (editing.departure_date ? 'Expedido' : 'No Pátio')}
                  onValueChange={(v) =>
                    setEditing({
                      ...editing,
                      status: v,
                      departure_date:
                        v === 'No Pátio'
                          ? ''
                          : editing.departure_date || todayDateInputValue(),
                    })
                  }
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="No Pátio">{t('containers.status.yard')}</SelectItem>
                    <SelectItem value="Expedido">{t('containers.status.shipped')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2">
                <label className="text-xs font-medium text-muted-foreground">{t('containers.vasilhames.departureDateField')}</label>
                <Input
                  type="date"
                  value={toDateInputValue(editing.departure_date) || ''}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      departure_date: e.target.value,
                      status: e.target.value ? 'Expedido' : 'No Pátio',
                    })
                  }
                />
                <p className="text-xs text-muted-foreground mt-1">{t('containers.vasilhames.departureHint')}</p>
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2 mt-4">
            <Button variant="outline" onClick={() => setShowEdit(false)} disabled={savingEdit}>{t('buttons.cancel')}</Button>
            <Button onClick={saveEdit} disabled={savingEdit} style={{ background: '#2575D1', color: 'white' }}>
              {savingEdit ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> {t('common.saving')}</> : t('quality.coaPage.saveChanges')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Depart */}
      <Dialog open={showDepart} onOpenChange={setShowDepart}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>{t('containers.vasilhames.departTitle')}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            {departItem && isAggregatedUnitContainer(departItem) && (
              <>
                <div className="rounded-lg bg-muted/50 px-3 py-2 text-sm">
                  <p className="text-xs text-muted-foreground mb-0.5">{t('containers.fields.plateNumber')}</p>
                  <p className="font-semibold">{departItem.container_number}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {t('containers.vasilhames.departStockQty', { count: getContainerPackageQty(departItem) })}
                  </p>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground">{t('containers.vasilhames.departQty')} *</label>
                  <Input
                    type="number"
                    min={1}
                    max={getContainerPackageQty(departItem)}
                    step={1}
                    value={departQty}
                    onChange={(e) => setDepartQty(e.target.value)}
                  />
                </div>
              </>
            )}
            <div>
              <label className="text-xs font-medium text-muted-foreground">{t('containers.vasilhames.departureDateField')}</label>
              <Input type="date" value={departDate} onChange={(e) => setDepartDate(e.target.value)} />
              <p className="text-xs text-muted-foreground mt-1">{t('containers.vasilhames.departDialogHint')}</p>
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <Button variant="outline" onClick={() => setShowDepart(false)} disabled={savingDepart}>{t('buttons.cancel')}</Button>
            <Button onClick={confirmDepart} disabled={savingDepart} style={{ background: '#2575D1', color: 'white' }}>
              {savingDepart
                ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> {t('containers.vasilhames.confirming')}</>
                : !String(departDate || '').trim()
                  ? t('containers.vasilhames.confirmRevertYard')
                  : t('containers.vasilhames.confirmDepart')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Adicionar Tanque */}
      <AddTankDialog open={showAddTank} onOpenChange={setShowAddTank} onSaved={load} />

      <PrintContainerLabelDialog
        key={labelTarget?.id || 'closed'}
        open={!!labelTarget}
        onOpenChange={(v) => { if (!v) setLabelTarget(null); }}
        container={labelTarget}
        productions={productions}
        recipes={recipes}
      />

      {/* Histórico */}
      <HistoryDialog
        open={showHistory}
        onOpenChange={setShowHistory}
        containers={containers}
        transfers={transfers}
        productions={productions}
        recipes={recipes}
        containerOrigins={containerOrigins}
      />

      <ConfirmDialog open={!!deleteTarget} onOpenChange={(v) => !v && setDeleteTarget(null)}
        title={t('containers.vasilhames.deleteTitle')}
        message={t('containers.vasilhames.deleteMessage', {
          plate: deleteTarget?.container_number || '',
          barrel: deleteTarget?.barril_number ? t('containers.vasilhames.deleteBarrelSuffix', { barrel: deleteTarget.barril_number }) : '',
        })}
        confirmLabel={t('buttons.delete')}
        confirmColor="#DC2626"
        onConfirm={confirmDelete} />
    </div>
  );
}
