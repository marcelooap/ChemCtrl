import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { useRealtimeEntity } from '@industrializacao/hooks/useRealtimeEntity';
import { getMisturadorBadgeClasses, listMisturadoresAtivos } from '@painel/lib/misturadoresCadastro';
import { useRecipes } from '@industrializacao/hooks/useRecipes';
import { useNavigate } from 'react-router-dom';
import { Search, Eye, Pencil, Ban, Loader2, PackagePlus } from 'lucide-react';
import { Input } from '@shared/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { useToast } from '@shared/components/ui/use-toast';
import { ServerPaginationBar } from '@shared/components/ServerPaginationBar';
import { DEFAULT_PAGE_SIZE, LIST_PROJECTIONS } from '@shared/lib/pagination';
import { useDebouncedValue } from '@shared/hooks/useDebouncedValue';
import { perfMark } from '@shared/lib/perfMarks';
import ConfirmDialog from '@industrializacao/components/ConfirmDialog';
import InvoiceToggle from '@industrializacao/components/productions/InvoiceToggle';
import QrCodeDialog from '@industrializacao/components/productions/QrCodeDialog';
import ProductionViewDialog from '@industrializacao/components/production/ProductionViewDialog';
import FractionalBadge from '@industrializacao/components/production/FractionalBadge';
import { isComplementPending } from '@industrializacao/lib/fractionalSupply';
import { resolveProductionRecipe, syncFractionalVolumesAfterMpChange, } from '@industrializacao/lib/syncProductionMpVolumes';
import { parseArr, containersOfProductionLot, formatContainerPackagingForProduction, formatProductionListPackagingLabel, resolveProductionEnvaseContainers, } from '@industrializacao/lib/productionViewUtils';
import { packagingRowsForProduction } from '@industrializacao/lib/containerOrigins';
import { fmtDate, fmtNumber, fmtCurrency } from '@/i18n/formatters';
import { translateProductionStatus } from '@/i18n/domainMaps';
import moment from 'moment';
import { usePermissions } from '@industrializacao/lib/rbac/PermissionProvider';
import { RBAC_ADMIN_SLUG } from '@industrializacao/lib/rbac/permissionCatalog';
import { deductStock, restoreStock, restoreStockFromMaterials } from '@industrializacao/lib/stockRpc';
import { lerAtual, mesmasMateriasPrimas } from '@industrializacao/lib/lerAtual';
import { comCompensacao } from '@shared/lib/compensacao';
import { healProductionsCanceledByCqReject, syncOrderFromProductions, } from '@industrializacao/lib/orderProductionStatus';
/** Último conjunto de OPs canceladas já verificado pelo reparo de CQ (por sessão do navegador). */
let lastCqCancelHealKey = '';
const StatusBadge = ({ status }) => {
    const c = {
        'Aguardando Início': 'bg-muted text-foreground',
        'Em Produção': 'bg-blue-100 text-blue-700',
        'Qualidade': 'bg-amber-100 text-amber-700',
        'Envase': 'bg-purple-100 text-purple-700',
        'Finalizado': 'bg-green-100 text-green-700',
        'Cancelado': 'bg-red-100 text-red-700',
    };
    return _jsx("span", { className: `text-xs font-semibold px-2.5 py-0.5 rounded-full ${c[status] || 'bg-muted'}`, children: translateProductionStatus(status) });
};
export default function Producoes() {
    const { t, i18n } = useTranslation();
    const { hasPermission, user, perfil } = usePermissions();
    const canEditOp = hasPermission('productions.edit_op');
    const canCancelOp = hasPermission('productions.cancel');
    const canComplementLot = hasPermission('productions.complement');
    const isAdmin = Boolean(perfil?.slug === RBAC_ADMIN_SLUG
        || perfil?.id === 'perfil_administrador'
        || (user?.nivel || '').toLowerCase() === 'administrador'
        || (user?.nivel_acesso || '').trim().toLowerCase() === 'administrador');
    const [searchParams] = useSearchParams();
    const { data: productions, loading, reload: load, setData: setProductions } = useRealtimeEntity('Production', () => {
        perfMark('screen:producoes:fetch-start');
        return base44.entities.Production.list('-created_date', 500, {
            select: LIST_PROJECTIONS.Production,
        }).finally(() => perfMark('screen:producoes:fetch-end'));
    });
    const { data: containers, refresh: refreshContainers } = useRealtimeEntity('Container', () => base44.entities.Container.list('-created_date', 500, {
        select: LIST_PROJECTIONS.Container,
    }));
    const { data: stocks } = useRealtimeEntity('RawMaterialStock', () => base44.entities.RawMaterialStock.list('-created_date', 1000, {
        select: LIST_PROJECTIONS.RawMaterialStock,
    }));
    const { data: recipes } = useRecipes('-created_date', 500);
    const { data: transfers } = useRealtimeEntity('Transfer', () => base44.entities.Transfer.list('-created_date', 500));
    const { data: containerOrigins, refresh: refreshOrigins } = useRealtimeEntity('ContainerOrigin', () => base44.entities.ContainerOrigin.list('-created_date', 1000));
    const [search, setSearch] = useState(() => searchParams.get('product') || '');
    const debouncedSearch = useDebouncedValue(search, 300);
    const [page, setPage] = useState(1);
    const [clientFilter, setClientFilter] = useState('todos');
    const [statusFilter, setStatusFilter] = useState(() => searchParams.get('status') || 'todos');
    const [dateFrom, setDateFrom] = useState(() => searchParams.get('from') || '');
    const [dateTo, setDateTo] = useState(() => searchParams.get('to') || '');
    const [showView, setShowView] = useState(false);
    const [showEditPkg, setShowEditPkg] = useState(false);
    const [viewing, setViewing] = useState(null);
    const [viewContainers, setViewContainers] = useState([]);
    const [viewPackagingRows, setViewPackagingRows] = useState([]);
    const [editingPkg, setEditingPkg] = useState(null);
    const [pkgValue, setPkgValue] = useState('');
    const [editMisturador, setEditMisturador] = useState('');
    const [misturadoresList, setMisturadoresList] = useState([]);
    const [unitPrice, setUnitPrice] = useState('');
    const [clientOrder, setClientOrder] = useState('');
    const [cancelTarget, setCancelTarget] = useState(null);
    const [complementTarget, setComplementTarget] = useState(null);
    const [savingPkg, setSavingPkg] = useState(false);
    const [savingMp, setSavingMp] = useState(false);
    const [showQr, setShowQr] = useState(false);
    const [qrToken, setQrToken] = useState(null);
    const [qrLabel, setQrLabel] = useState('');
    const openViewRequestRef = useRef(0);
    // Corrige legado: OP Cancelado por CQ Reprovado → Finalizado (ex.: OP146).
    // A chave vive no módulo: reabrir a tela na mesma sessão não repete o reparo
    // enquanto o conjunto de OPs canceladas for o mesmo.
    useEffect(() => {
        if (!productions?.length)
            return;
        const key = `v2|${productions
            .filter((p) => p.status === 'Cancelado')
            .map((p) => p.id)
            .sort()
            .join('|')}`;
        if (!key || key === lastCqCancelHealKey)
            return;
        lastCqCancelHealKey = key;
        healProductionsCanceledByCqReject(base44.entities, productions)
            .then((count) => {
            if (count > 0)
                load?.();
        })
            .catch(() => {
            lastCqCancelHealKey = '';
        });
    }, [productions, load]);
    const { toast } = useToast();
    const navigate = useNavigate();
    const clearDateFilter = () => {
        setDateFrom('');
        setDateTo('');
    };
    const clientOptions = useMemo(() => {
        const set = new Set();
        (recipes || []).forEach(r => { if (r.client?.trim())
            set.add(r.client.trim()); });
        productions.forEach(p => { if (p.client?.trim())
            set.add(p.client.trim()); });
        return Array.from(set).sort((a, b) => a.localeCompare(b, i18n.language));
    }, [recipes, productions, i18n.language]);
    const hasActiveFilters = Boolean(search.trim()
        || dateFrom
        || dateTo
        || clientFilter !== 'todos'
        || statusFilter !== 'todos');
    // Textos de embalagem por OP (cache por objeto da OP, lazy): resolver containers/origens
    // custa O(containers x origens) por OP e era refeito a cada termo digitado.
    const packagingSearchTexts = useMemo(() => {
        const cache = new WeakMap();
        return (p) => {
            let texts = cache.get(p);
            if (!texts) {
                texts = [];
                for (const c of resolveProductionEnvaseContainers(containers, containerOrigins, p)) {
                    texts.push(c.container_number, formatContainerPackagingForProduction(c, p, containerOrigins));
                }
                texts.push(p.packaging_type, formatProductionListPackagingLabel(p, containers, containerOrigins, t));
                texts = texts.map((v) => (v || '').toLowerCase());
                cache.set(p, texts);
            }
            return texts;
        };
    }, [containers, containerOrigins, t]);
    const filtered = useMemo(() => productions.filter(p => {
        const q = debouncedSearch.toLowerCase();
        const matchSearch = !q || [p.op_number, p.misturador, p.product, p.client, p.lot, p.client_order].some(v => (v || '').toLowerCase().includes(q))
            || parseArr(p.raw_materials_used).some((m) => (m.lot || '').toLowerCase().includes(q))
            || packagingSearchTexts(p).some((text) => text.includes(q));
        const fabRaw = p.end_time || p.updated_date || null;
        const fabDate = fabRaw ? moment(fabRaw) : null;
        const matchFrom = !dateFrom || (fabDate && !fabDate.isBefore(moment(dateFrom, 'YYYY-MM-DD'), 'day'));
        const matchTo = !dateTo || (fabDate && !fabDate.isAfter(moment(dateTo, 'YYYY-MM-DD'), 'day'));
        const matchesClient = clientFilter === 'todos' || (p.client || '') === clientFilter;
        const matchStatus = statusFilter === 'todos'
            ? true
            : statusFilter === 'pendente_complemento'
                ? isComplementPending(p)
                : p.status === statusFilter;
        return matchSearch && matchFrom && matchTo && matchesClient && matchStatus;
    }), [productions, packagingSearchTexts, debouncedSearch, dateFrom, dateTo, clientFilter, statusFilter]);
    useEffect(() => {
        setPage(1);
    }, [debouncedSearch, dateFrom, dateTo, clientFilter, statusFilter]);
    const pagedFiltered = useMemo(() => {
        const start = (page - 1) * DEFAULT_PAGE_SIZE;
        return filtered.slice(start, start + DEFAULT_PAGE_SIZE);
    }, [filtered, page]);
    const footerStats = useMemo(() => {
        let activeOPs = 0;
        let finishedVolume = 0;
        for (const p of filtered) {
            if (!['Finalizado', 'Cancelado'].includes(p.status))
                activeOPs += 1;
            if (p.status === 'Finalizado') {
                finishedVolume += parseFloat(p.volume) || 0;
            }
        }
        return {
            totalOPs: filtered.length,
            activeOPs,
            finishedVolume,
        };
    }, [filtered]);
    const fmt = (n) => fmtNumber(n, { minimumFractionDigits: 0 }, i18n.language);
    const fmtMoney = (n) => fmtCurrency(n, 'BRL', i18n.language);
    const cancelandoRef = useRef(false);
    const savePkg = async () => {
        const price = parseFloat(unitPrice) || 0;
        const totalValue = price * (editingPkg.mass || 0);
        const updates = {
            packaging_type: pkgValue,
            packaging_info: pkgValue,
            unit_price: price,
            total_value: totalValue,
            misturador: editMisturador || null,
        };
        if (clientOrder.trim())
            updates.client_order = clientOrder.trim();
        setSavingPkg(true);
        const falhas = [];
        const anotarFalha = (oQue) => (err) => {
            console.error(`[Producoes] Falha ao atualizar ${oQue}:`, err);
            if (!falhas.includes(oQue))
                falhas.push(oQue);
        };
        try {
            await base44.entities.Production.update(editingPkg.id, updates);
            if (clientOrder.trim()) {
                const syncedClientOrder = clientOrder.trim();
                const opNum = editingPkg.op_number;
                if (editingPkg.order_id) {
                    await base44.entities.Order.update(editingPkg.order_id, { client_order: syncedClientOrder }).catch(anotarFalha('o pedido'));
                    // Propaga para todas as OPs do mesmo pedido (campo denormalizado)
                    await base44.entities.Production.updateMany({ order_id: editingPkg.order_id }, { client_order: syncedClientOrder }).catch(anotarFalha('as demais OPs do pedido'));
                }
                const allQR = await base44.entities.QualityResult.filter({ production_id: editingPkg.id });
                await Promise.all(allQR.map((qr) => base44.entities.QualityResult.update(qr.id, { op_number: opNum }).catch(anotarFalha('os resultados de CQ'))));
                const allC = containers.filter((c) => c.op_number === opNum);
                await Promise.all(allC.map((c) => base44.entities.Container.update(c.id, { op_number: opNum }).catch(anotarFalha('os vasilhames'))));
            }
            const syncedClientOrder = clientOrder.trim() || null;
            setProductions((prev) => prev.map((p) => {
                if (p.id === editingPkg.id)
                    return { ...p, ...updates };
                if (syncedClientOrder && editingPkg.order_id && p.order_id === editingPkg.order_id) {
                    return { ...p, client_order: syncedClientOrder };
                }
                return p;
            }));
            setShowEditPkg(false);
            if (falhas.length > 0) {
                toast({
                    title: `OP salva, mas não foi possível atualizar ${falhas.join(', ')}`,
                    description: 'Salve novamente para completar a atualização.',
                    variant: 'destructive',
                });
            }
            else {
                toast({ title: t('production.messages.updated') });
            }
        }
        catch (err) {
            toast({ title: t('production.messages.updateError'), description: err.message, variant: 'destructive' });
        }
        finally {
            setSavingPkg(false);
        }
    };
    const canCancel = (status) => ['Aguardando Início', 'Em Produção'].includes(status);
    const saveMpQuantities = async (updatedMps) => {
        if (!viewing || savingMp)
            return;
        if (updatedMps.some((m) => !m.stock_id)) {
            toast({
                title: t('production.messages.updateError'),
                description: t('production.newProduction.selectLot'),
                variant: 'destructive',
            });
            throw new Error('missing_lot');
        }
        // A diferença de estoque é calculada sobre as MPs da tela: elas precisam ser
        // as mesmas do banco, ou o saldo seria baixado ou devolvido duas vezes.
        try {
            const atual = await lerAtual(base44.entities, 'Production', viewing.id);
            if (atual.status !== viewing.status
                || !mesmasMateriasPrimas(atual.raw_materials_used, viewing.raw_materials_used)) {
                throw new Error('Esta OP foi alterada por outro usuário. Feche e abra novamente. Nada foi gravado.');
            }
        }
        catch (err) {
            toast({
                title: t('production.messages.updateError'),
                description: err?.message,
                variant: 'destructive',
            });
            throw err;
        }
        const oldMps = parseArr(viewing.raw_materials_used);
        const sumByStock = (list) => {
            const map = {};
            for (const mp of list) {
                if (!mp.stock_id)
                    continue;
                map[mp.stock_id] = (map[mp.stock_id] || 0) + (parseFloat(mp.qty_fiscal) || 0);
            }
            return map;
        };
        const oldByStock = sumByStock(oldMps);
        const newByStock = sumByStock(updatedMps);
        const stockIds = new Set([...Object.keys(oldByStock), ...Object.keys(newByStock)]);
        for (const stockId of stockIds) {
            const oldQty = oldByStock[stockId] || 0;
            const newQty = newByStock[stockId] || 0;
            const delta = newQty - oldQty;
            if (delta <= 0)
                continue;
            const stock = stocks.find((s) => s.id === stockId);
            const available = (stock?.current_stock || 0) + oldQty;
            if (newQty > available + 0.0005) {
                const mpLabel = updatedMps.find((m) => m.stock_id === stockId)
                    || oldMps.find((m) => m.stock_id === stockId);
                toast({
                    title: t('production.messages.mpStockInsufficient'),
                    description: t('production.messages.mpStockInsufficientDetail', {
                        mp: mpLabel?.mp_name || mpLabel?.mp_code || stockId,
                        lot: stock?.lot || mpLabel?.lot || t('common.notAvailable'),
                        available: fmt(available),
                        unit: stock?.unit || 'kg',
                    }),
                    variant: 'destructive',
                });
                throw new Error('insufficient_stock');
            }
        }
        setSavingMp(true);
        try {
            const deltas = [...stockIds]
                .map((stockId) => ({
                stockId,
                delta: (newByStock[stockId] || 0) - (oldByStock[stockId] || 0),
            }))
                .filter(({ delta }) => Math.abs(delta) >= 0.0005)
                // Baixas primeiro: são as que o banco pode recusar por falta de saldo.
                .sort((a, b) => b.delta - a.delta);
            const normalized = updatedMps.map((m) => {
                const stock = m.stock_id ? stocks.find((s) => s.id === m.stock_id) : null;
                return {
                    ...m,
                    stock_id: m.stock_id || null,
                    lot: stock?.lot || m.lot || '',
                    unit: stock?.unit || m.unit || 'kg',
                    density: stock?.density ?? m.density ?? null,
                    qty_fiscal: parseFloat(m.qty_fiscal) || 0,
                    qty_operational: parseFloat(m.qty_operational) || 0,
                };
            });
            await comCompensacao(async (compensacao) => {
                for (const { stockId, delta } of deltas) {
                    const qty = Math.abs(delta);
                    if (delta > 0) {
                        await deductStock(stockId, qty);
                        compensacao.registrar('baixa de matéria-prima', () => restoreStock(stockId, qty));
                    }
                    else {
                        await restoreStock(stockId, qty);
                        compensacao.registrar('devolução de matéria-prima', () => deductStock(stockId, qty));
                    }
                }
                await base44.entities.Production.update(viewing.id, {
                    raw_materials_used: normalized,
                });
            });
            let nextProduction = { ...viewing, raw_materials_used: normalized };
            let nextContainers = containers;
            let nextOrigins = containerOrigins;
            let volumeErr = null;
            if (viewing.fractional_supply) {
                const synced = await syncFractionalVolumesAfterMpChange({
                    entities: base44.entities,
                    production: nextProduction,
                    recipe: resolveProductionRecipe(viewing, recipes),
                    containers,
                    origins: containerOrigins,
                    transfers,
                    forcePackaging: true,
                }).catch((err) => {
                    console.error('[Producoes] Falha ao recalcular volume da OP:', err);
                    volumeErr = err;
                    return {};
                });
                nextProduction = synced.production || nextProduction;
                nextContainers = synced.containers || nextContainers;
                nextOrigins = synced.origins || nextOrigins;
            }
            setViewing(nextProduction);
            setProductions((prev) => prev.map((p) => (p.id === viewing.id ? { ...p, ...nextProduction } : p)));
            applyPackagingState(nextProduction, nextContainers, nextOrigins);
            load();
            if (volumeErr) {
                toast({
                    title: 'Matérias-primas salvas, mas o volume da OP não foi recalculado',
                    description: volumeErr?.message,
                    variant: 'destructive',
                });
            }
            else {
                toast({ title: t('production.messages.mpUpdated') });
            }
        }
        catch (err) {
            toast({
                title: t('production.messages.updateError'),
                description: err?.message,
                variant: 'destructive',
            });
            throw err;
        }
        finally {
            setSavingMp(false);
        }
    };
    const confirmCancel = async () => {
        if (!cancelTarget || cancelandoRef.current)
            return;
        cancelandoRef.current = true;
        try {
            // A listagem usa projeção sem raw_materials_used — buscar OP completa antes de devolver MP.
            const fullOp = await lerAtual(base44.entities, 'Production', cancelTarget.id);
            if (fullOp?.status === 'Cancelado') {
                toast({
                    title: t('production.cancel.error'),
                    description: t('production.cancel.alreadyCanceled', {
                        defaultValue: 'Esta OP já está cancelada.',
                    }),
                    variant: 'destructive',
                });
                setCancelTarget(null);
                load();
                return;
            }
            if (!canCancel(fullOp?.status)) {
                load();
                throw new Error(`A OP está em "${fullOp?.status}" e não pode mais ser cancelada. Nada foi gravado.`);
            }
            await comCompensacao(async (compensacao) => {
                // Cancela primeiro, e só se o status não mudou desde a leitura: duas
                // pessoas cancelando ao mesmo tempo não devolvem a MP duas vezes.
                const { modified } = await base44.entities.Production.updateMany({ id: cancelTarget.id, status: fullOp.status }, {
                    status: 'Cancelado',
                    end_time: fullOp.end_time || cancelTarget.end_time || new Date().toISOString(),
                });
                if (!modified) {
                    throw new Error('A OP foi alterada por outro usuário. Atualize a página. Nada foi gravado.');
                }
                compensacao.registrar('cancelamento da OP', () => base44.entities.Production.update(cancelTarget.id, {
                    status: fullOp.status,
                    end_time: fullOp.end_time || null,
                }));
                await restoreStockFromMaterials(fullOp.raw_materials_used, compensacao);
            });
            const orderId = fullOp.order_id || cancelTarget.order_id;
            if (orderId) {
                try {
                    await syncOrderFromProductions(orderId, base44.entities);
                }
                catch (_orderErr) {
                    toast({
                        title: t('production.cancel.success', { op: cancelTarget.op_number }),
                        description: t('production.cancel.orderSyncWarning', {
                            defaultValue: 'OP cancelada, mas o status do pedido pode precisar de atualização. Abra Pedidos para recalcular.',
                        }),
                        variant: 'destructive',
                    });
                    setCancelTarget(null);
                    load();
                    return;
                }
            }
            toast({ title: t('production.cancel.success', { op: cancelTarget.op_number }), description: t('production.cancel.successDetail') });
            setCancelTarget(null);
            load();
        }
        catch (err) {
            toast({
                title: t('production.cancel.error'),
                description: err?.message,
                variant: 'destructive',
            });
        }
        finally {
            cancelandoRef.current = false;
        }
    };
    const mergeEntitiesById = (base = [], extra = []) => {
        const map = new Map();
        for (const item of base) {
            if (item?.id)
                map.set(item.id, item);
        }
        for (const item of extra) {
            if (!item?.id)
                continue;
            map.set(item.id, { ...map.get(item.id), ...item });
        }
        return Array.from(map.values());
    };
    const applyPackagingState = (prod, containerList, originsList) => {
        const rows = packagingRowsForProduction(containerList, originsList, prod);
        setViewPackagingRows(rows);
        const uniqueContainers = [];
        const seen = new Set();
        for (const row of rows) {
            if (row.container?.id && !seen.has(row.container.id)) {
                seen.add(row.container.id);
                uniqueContainers.push(row.container);
            }
        }
        // Fallback to lot-based list when no origin rows yet
        setViewContainers(uniqueContainers.length
            ? uniqueContainers
            : containersOfProductionLot(containerList, prod));
        return rows;
    };
    const openView = async (p) => {
        const requestId = ++openViewRequestRef.current;
        // Limpa estado de embalagem da OP anterior ANTES de abrir o dialog,
        // senão packagingRows antigas escondem o botão "Relatório Fiscal dos Tanques".
        setViewing(p);
        applyPackagingState(p, containers, containerOrigins);
        setShowView(true);
        let full = p;
        try {
            // Projeção da lista omite raw_materials_used e outros campos do detalhe.
            full = await base44.entities.Production.get(p.id);
            if (openViewRequestRef.current !== requestId)
                return;
            setViewing(full);
        }
        catch (_err) {
            // Mantém o registro da lista se o get falhar.
        }
        let containerPool = containers || [];
        let originsPool = containerOrigins || [];
        let rows = applyPackagingState(full, containerPool, originsPool);
        // Lista global de containers é limitada (500). Se esta OP não veio na janela,
        // busca sob demanda para restaurar o relatório fiscal por tanque.
        if (rows.length === 0 && full?.id) {
            try {
                const fetched = [];
                const byProd = await base44.entities.Container.filter({ production_id: full.id }, '-created_date', 200);
                if (Array.isArray(byProd))
                    fetched.push(...byProd);
                if (full.op_number) {
                    const byOp = await base44.entities.Container.filter({ op_number: full.op_number }, '-created_date', 200);
                    if (Array.isArray(byOp))
                        fetched.push(...byOp);
                }
                if (full.lot) {
                    const byLot = await base44.entities.Container.filter({ lot: full.lot }, '-created_date', 200);
                    if (Array.isArray(byLot))
                        fetched.push(...byLot);
                }
                if (openViewRequestRef.current !== requestId)
                    return;
                if (fetched.length > 0) {
                    containerPool = mergeEntitiesById(containerPool, fetched);
                    const originLists = await Promise.all(fetched
                        .map((c) => c.id)
                        .filter(Boolean)
                        .slice(0, 50)
                        .map((id) => base44.entities.ContainerOrigin.filter({ container_id: id }).catch(() => [])));
                    if (openViewRequestRef.current !== requestId)
                        return;
                    originsPool = mergeEntitiesById(originsPool, originLists.flat().filter(Boolean));
                    applyPackagingState(full, containerPool, originsPool);
                }
            }
            catch (_err) {
                // Mantém o snapshot já aplicado da lista em memória.
            }
        }
    };
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden", children: [_jsxs("div", { className: "shrink-0 mb-4 flex items-center justify-between gap-4 flex-wrap", children: [_jsxs("div", { children: [_jsxs("h1", { className: "text-2xl font-bold", children: ["\uD83D\uDCCA ", t('production.title')] }), _jsx("p", { className: "text-sm text-muted-foreground", children: hasActiveFilters
                                    ? t('production.list.subtitleFiltered', { filtered: footerStats.totalOPs, total: productions.length })
                                    : t('production.list.subtitle', { count: productions.length }) })] }), _jsxs("div", { className: "bg-card rounded-xl shadow-sm border border-border px-3 py-2 flex items-end gap-2 flex-wrap", children: [_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('production.filters.dateFrom') }), _jsx(Input, { type: "date", value: dateFrom, onChange: e => setDateFrom(e.target.value), className: "h-8 text-xs mt-0.5 w-[140px]" })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('production.filters.dateTo') }), _jsx(Input, { type: "date", value: dateTo, onChange: e => setDateTo(e.target.value), className: "h-8 text-xs mt-0.5 w-[140px]" })] }), (dateFrom || dateTo) && (_jsx(Button, { size: "sm", variant: "outline", onClick: clearDateFilter, className: "h-8 text-xs", children: t('buttons.clear') }))] })] }), _jsxs("div", { className: "bg-card rounded-xl shadow-sm border border-border flex-1 min-h-0 flex flex-col overflow-hidden", children: [_jsxs("div", { className: "shrink-0 p-4 border-b border-border flex items-center gap-3 flex-wrap", children: [_jsxs("div", { className: "relative w-full max-w-md min-w-48", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { placeholder: t('production.list.searchPlaceholder'), value: search, onChange: e => setSearch(e.target.value), className: "pl-9" })] }), _jsxs(Select, { value: clientFilter, onValueChange: setClientFilter, children: [_jsx(SelectTrigger, { className: "w-48", children: _jsx(SelectValue, { placeholder: t('common.client') }) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "todos", children: t('production.list.allClients') }), clientOptions.map(c => _jsx(SelectItem, { value: c, children: c }, c))] })] }), _jsxs(Select, { value: statusFilter, onValueChange: setStatusFilter, children: [_jsx(SelectTrigger, { className: "w-44", children: _jsx(SelectValue, { placeholder: t('common.status') }) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "todos", children: t('common.all') }), _jsx(SelectItem, { value: "pendente_complemento", children: t('production.fractional.badgePending') }), _jsx(SelectItem, { value: "Aguardando In\u00EDcio", children: translateProductionStatus('Aguardando Início') }), _jsx(SelectItem, { value: "Em Produ\u00E7\u00E3o", children: translateProductionStatus('Em Produção') }), _jsx(SelectItem, { value: "Qualidade", children: translateProductionStatus('Qualidade') }), _jsx(SelectItem, { value: "Envase", children: translateProductionStatus('Envase') }), _jsx(SelectItem, { value: "Finalizado", children: translateProductionStatus('Finalizado') }), _jsx(SelectItem, { value: "Cancelado", children: translateProductionStatus('Cancelado') })] })] })] }), _jsx("div", { className: "flex-1 min-h-0 overflow-y-auto overflow-x-auto", children: loading && productions.length === 0 ? (_jsx("div", { className: "flex items-center justify-center h-32", children: _jsx("div", { className: "w-6 h-6 border-2 border-border border-t-[#2575D1] rounded-full animate-spin" }) })) : (_jsxs("table", { className: "w-full chemctrl-table", children: [_jsx("thead", { className: "sticky top-0 z-10", children: _jsxs("tr", { className: "border-b border-border", children: [_jsx("th", { className: "px-4 py-3 text-left", children: t('production.opNumber') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('production.fields.mixer', { defaultValue: 'Misturador' }) }), _jsx("th", { className: "px-4 py-3 text-left", children: t('production.list.manufacturing') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('common.product') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('common.client') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('common.lot') }), _jsx("th", { className: "px-4 py-3 text-right", children: t('production.packaging.volume') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('production.list.packagingCol') }), _jsx("th", { className: "px-4 py-3 text-center", children: t('production.list.stage') }), _jsx("th", { className: "px-4 py-3 text-center", children: t('production.list.billingSend') }), _jsx("th", { className: "px-4 py-3 text-center", children: t('common.actions') })] }) }), _jsx("tbody", { children: pagedFiltered.map(p => (_jsxs("tr", { className: "border-b border-border hover:bg-accent/30", children: [_jsx("td", { className: "px-4 py-2.5 font-semibold text-sm", style: { color: '#2575D1' }, children: p.op_number }), _jsx("td", { className: "px-4 py-2.5 text-sm whitespace-nowrap", children: p.misturador ? (_jsx("span", { className: `inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getMisturadorBadgeClasses(p.misturador)}`, children: p.misturador })) : (_jsx("span", { className: "text-muted-foreground", children: "-" })) }), _jsx("td", { className: "px-4 py-2.5 text-sm", children: p.end_time ? fmtDate(p.end_time, undefined, i18n.language) : t('common.notAvailable') }), _jsx("td", { className: "px-4 py-2.5 font-medium text-sm", children: p.product }), _jsx("td", { className: "px-4 py-2.5 text-sm text-muted-foreground", children: p.client }), _jsx("td", { className: "px-4 py-2.5 text-sm", children: p.lot }), _jsx("td", { className: "px-4 py-2.5 text-right font-medium text-sm", children: fmt(p.volume) }), _jsx("td", { className: "px-4 py-2.5 text-sm text-muted-foreground", children: formatProductionListPackagingLabel(p, containers, containerOrigins, t) }), _jsx("td", { className: "px-4 py-2.5 text-center", children: _jsx("div", { className: "flex items-center justify-center gap-1 flex-wrap", children: isComplementPending(p) ? (_jsx(FractionalBadge, { production: p })) : (_jsx(StatusBadge, { status: p.status })) }) }), _jsx("td", { className: "px-4 py-2.5 text-center", children: p.status === 'Cancelado' ? (_jsx("span", { className: "text-muted-foreground", children: "-" })) : (_jsx(InvoiceToggle, { invoiced: p.invoiced, onToggle: async () => {
                                                        const next = !p.invoiced;
                                                        setProductions((prev) => prev.map((item) => (item.id === p.id ? { ...item, invoiced: next } : item)));
                                                        try {
                                                            await base44.entities.Production.update(p.id, { invoiced: next });
                                                        }
                                                        catch {
                                                            setProductions((prev) => prev.map((item) => (item.id === p.id ? { ...item, invoiced: !next } : item)));
                                                            toast({
                                                                title: t('production.messages.updateError'),
                                                                variant: 'destructive',
                                                            });
                                                        }
                                                    } })) }), _jsx("td", { className: "px-4 py-2.5 text-center", children: _jsxs("div", { className: "flex items-center justify-center gap-1", children: [_jsx("button", { onClick: () => openView(p), className: "p-1 rounded hover:bg-muted", children: _jsx(Eye, { className: "w-3.5 h-3.5 text-muted-foreground" }) }), canEditOp && (_jsx("button", { onClick: () => { setEditingPkg(p); setPkgValue(p.packaging_info || p.packaging_type || ''); setUnitPrice(p.unit_price || ''); setClientOrder(p.client_order || ''); setEditMisturador(p.misturador || ''); setShowEditPkg(true); listMisturadoresAtivos(p.client).then(setMisturadoresList).catch(() => { }); }, className: "p-1 rounded hover:bg-muted", children: _jsx(Pencil, { className: "w-3.5 h-3.5 text-muted-foreground" }) })), canComplementLot && isComplementPending(p) && (_jsx("button", { onClick: () => setComplementTarget(p), className: "p-1 rounded hover:bg-amber-50", title: t('production.fractional.complementAction'), children: _jsx(PackagePlus, { className: "w-3.5 h-3.5 text-amber-600" }) })), canCancelOp && canCancel(p.status) && (_jsx("button", { onClick: () => setCancelTarget(p), className: "p-1 rounded hover:bg-red-50", title: t('production.actions.cancel'), children: _jsx(Ban, { className: "w-3.5 h-3.5 text-red-400" }) }))] }) })] }, p.id))) })] })) }), _jsx("div", { className: "shrink-0 px-4 border-t border-border", children: _jsx(ServerPaginationBar, { page: page, pageSize: DEFAULT_PAGE_SIZE, total: filtered.length, onPageChange: setPage, disabled: loading && productions.length === 0 }) }), _jsxs("div", { className: "shrink-0 px-4 py-3 border-t border-border flex items-center gap-6 text-xs text-muted-foreground flex-wrap", children: [_jsxs("span", { children: [t('production.list.totalOps'), ": ", _jsx("strong", { className: "text-foreground", children: footerStats.totalOPs })] }), _jsxs("span", { children: [t('production.list.activeOps'), ": ", _jsx("strong", { className: "text-foreground", children: footerStats.activeOPs })] }), _jsxs("span", { children: [t('production.list.finishedVolume'), ": ", _jsxs("strong", { className: "text-foreground", children: [fmt(footerStats.finishedVolume), " L"] })] })] })] }), _jsx(ProductionViewDialog, { production: viewing, containers: viewContainers, origins: containerOrigins, packagingRows: viewPackagingRows, stocks: stocks, recipes: recipes, transfers: transfers, productions: productions, open: showView, onOpenChange: (open) => {
                    setShowView(open);
                    if (!open) {
                        openViewRequestRef.current += 1;
                        setViewPackagingRows([]);
                        setViewContainers([]);
                    }
                }, canEditMp: isAdmin, savingMp: savingMp, onSaveMp: saveMpQuantities, onProductionHydrated: (full) => {
                    setViewing(full);
                    setProductions((prev) => prev.map((p) => (p.id === full.id ? { ...p, ...full } : p)));
                }, onGeneratePdf: async () => {
                    try {
                        // jsPDF + relatórios só são baixados quando o usuário pede o PDF.
                        const { generateProductionPDF } = await import('@industrializacao/lib/pdfReports');
                        generateProductionPDF(viewing, viewContainers, stocks, recipes, containerOrigins);
                    }
                    catch (err) {
                        toast({ title: t('production.messages.tanksPdfError'), description: err?.message, variant: 'destructive' });
                    }
                }, onGenerateTanksPdf: async (selected) => {
                    try {
                        const pdf = await import('@industrializacao/lib/pdfReports');
                        if (!selected || selected.length === 0) {
                            pdf.generateProductionOpFiscalPDF(viewing, stocks, recipes);
                            return;
                        }
                        const isOriginRows = Array.isArray(selected) && selected.length > 0 && selected[0]?.container;
                        const ok = isOriginRows
                            ? pdf.generateProductionOriginsPDF(viewing, selected, productions, stocks, recipes, viewPackagingRows)
                            : pdf.generateProductionTanksPDF(viewing, viewContainers, selected, stocks, recipes);
                        if (!ok) {
                            toast({
                                title: t('production.messages.tanksPdfError'),
                                description: t('production.messages.tanksPdfZeroNet'),
                                variant: 'destructive',
                            });
                        }
                    }
                    catch (err) {
                        toast({ title: t('production.messages.tanksPdfError'), description: err?.message, variant: 'destructive' });
                    }
                }, onShowQr: () => { setQrToken(viewing.public_token); setQrLabel(`${viewing.op_number} · ${viewing.product} · ${t('common.lot')} ${viewing.lot}`); setShowQr(true); } }), _jsx(Dialog, { open: showEditPkg, onOpenChange: setShowEditPkg, children: _jsxs(DialogContent, { className: "max-w-sm", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: t('production.list.editTitle', { op: editingPkg?.op_number }) }) }), _jsxs("div", { className: "grid gap-3", children: [_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('production.list.clientOrder') }), _jsx(Input, { value: clientOrder, onChange: e => setClientOrder(e.target.value), placeholder: t('production.list.clientOrderPlaceholder') })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('production.fields.mixer', { defaultValue: 'Misturador' }) }), _jsxs(Select, { value: editMisturador || '__none__', onValueChange: (v) => setEditMisturador(v === '__none__' ? '' : v), children: [_jsx(SelectTrigger, { className: "w-full", children: _jsx(SelectValue, { placeholder: t('production.mixerModal.placeholder', { defaultValue: 'Selecione o misturador...' }) }) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "__none__", children: t('common.notAvailable', { defaultValue: '-' }) }), editMisturador && !misturadoresList.includes(editMisturador) && (_jsx(SelectItem, { value: editMisturador, children: editMisturador })), misturadoresList.map((nome) => (_jsx(SelectItem, { value: nome, children: nome }, nome)))] })] })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('production.fields.packaging') }), _jsx(Input, { value: pkgValue, onChange: e => setPkgValue(e.target.value), placeholder: t('production.newProduction.packagingPlaceholder') })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('production.list.unitPriceBrl') }), _jsx(Input, { type: "number", step: "0.01", value: unitPrice, onChange: e => setUnitPrice(e.target.value), placeholder: "0.00" })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('production.list.totalValueAuto') }), _jsx(Input, { value: fmtMoney((parseFloat(unitPrice) || 0) * (editingPkg?.mass || 0)), readOnly: true, className: "bg-muted/50 font-semibold" }), _jsxs("p", { className: "text-xs text-muted-foreground mt-1", children: [fmt(editingPkg?.mass || 0), " kg \u00D7 ", fmtCurrency(parseFloat(unitPrice) || 0, 'BRL', i18n.language)] })] })] }), _jsxs("div", { className: "flex justify-end gap-2 mt-4", children: [_jsx(Button, { variant: "outline", onClick: () => setShowEditPkg(false), disabled: savingPkg, children: t('buttons.cancel') }), _jsx(Button, { onClick: savePkg, disabled: savingPkg, style: { background: '#2575D1', color: 'white' }, children: savingPkg ? _jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 mr-2 animate-spin" }), " ", t('common.saving')] }) : t('buttons.save') })] })] }) }), _jsx(QrCodeDialog, { open: showQr, onOpenChange: setShowQr, token: qrToken, lotLabel: qrLabel }), _jsx(ConfirmDialog, { open: !!cancelTarget, onOpenChange: (open) => { if (!open)
                    setCancelTarget(null); }, title: t('production.list.cancelTitle'), message: t('production.list.cancelMessage', { op: cancelTarget?.op_number }), onConfirm: confirmCancel, confirmLabel: t('production.list.cancelConfirmLabel'), confirmColor: "#DC2626" }), _jsx(ConfirmDialog, { open: !!complementTarget, onOpenChange: (open) => { if (!open)
                    setComplementTarget(null); }, title: t('production.fractional.complementConfirmTitle'), message: t('production.fractional.complementConfirmMessage'), onConfirm: () => {
                    if (complementTarget)
                        navigate(`/nova-producao?complement=${complementTarget.id}`);
                } })] }));
}
