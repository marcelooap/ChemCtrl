import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useOutletContext } from 'react-router-dom';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { base44 } from '@industrializacao/api/base44Client';
import { useRealtimeEntity } from '@industrializacao/hooks/useRealtimeEntity';
import { useRecipes } from '@industrializacao/hooks/useRecipes';
import {
  salvarRevisaoReceita,
  parseRawMaterialsField,
} from '@industrializacao/lib/recipeComposition';
import { Plus, Search, Eye, EyeOff, Pencil, Trash2, X, FileText, FlaskConical, Loader2, Flame, GripVertical, Download } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Switch } from '@shared/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { useToast } from '@shared/components/ui/use-toast';
import { generateRecipePDF } from '@industrializacao/lib/pdfReports';
import Combobox from '@shared/components/ui/combobox';
import SimuladorReceita from '@industrializacao/components/receitas/SimuladorReceita';
import RecipeFdsSection, { RecipeFdsViewSection } from '@industrializacao/components/receitas/RecipeFdsSection';
import MpControlePopover from '@industrializacao/components/receitas/MpControlePopover';
import OrgaoRegulamentadorBadge from '@transbordo/components/cadastro/OrgaoRegulamentadorBadge';
import ConfirmDialog from '@industrializacao/components/ConfirmDialog';
import RevisionExpiryCell from '@industrializacao/components/RevisionExpiryCell';
import { fmtNumber, fmtCurrency, fmtVolume, fmtDate, todayDateInputValue } from '@/i18n/formatters';
import { canManageRecipeFds, canRemoveRecipeFds, canViewRecipeFds, hasPermission } from '@industrializacao/lib/permissions';
import { calcPriceWithoutTax } from '@industrializacao/lib/recipePricing';
import { exportReceitasToExcel } from '@industrializacao/lib/exportReceitasExcel';
import { uploadRecipeDocument, deleteRecipeDocument, copyRecipeDocument, getRecipeDocStorageUrl, validatePdfFile, DOC_TYPES } from '@industrializacao/api/storage';
import { useChemflowClientes } from '@transbordo/hooks/useChemflowCatalogs';
import { ensureClienteByNome } from '@transbordo/lib/ensureCliente';
import { useDebouncedValue } from '@industrializacao/hooks/useDebouncedValue';
import {
  formatRevisionLabel,
  getRevisionsForProduct,
  getLatestRecipeForProduct,
  getLatestRecipes,
  nextRevisionNumber,
  canDeleteRevision,
  getRevisionNumber,
} from '@industrializacao/lib/recipeRevisions';
import {
  loadProdutosIndustrializacao,
  buildIndMpSelectOptions,
} from '@industrializacao/lib/cadastroProdutosOptions';

const todayISO = () => new Date().toISOString().split('T')[0];
const DEFAULT_CREATED_BY = 'Marcelo Amaral';
const normalizeCreatedBy = (value) => (value || '').trim();
const resolveCreatedBy = (item) => item?.created_by || DEFAULT_CREATED_BY;

const newMpRowKey = () => `mp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
const emptyMP = () => ({ mp_code: '', mp_name: '', mp_density: 1, percentage: 0, quantity_kg: 0, controlado: false, orgao_regulamentador: null, _key: newMpRowKey() });
/** Órgão só é mantido quando a MP é controlada (evita dado órfão ao desmarcar). */
const normalizeMpControle = (m) => (
  m.controlado
    ? { ...m, controlado: true, orgao_regulamentador: m.orgao_regulamentador || null }
    : { ...m, controlado: false, orgao_regulamentador: null }
);
const withMpRowKeys = (list) => (list || []).map((m) => (m?._key ? m : { ...m, _key: newMpRowKey() }));
const stripMpRowKeys = (list) => (list || []).map(({ _key, ...rest }) => rest);

function ViewRecipeBody({ viewing, calcCapacidade, generateRecipePDF, onClose, canViewFds, hideMpNames, onToggleHideMpNames }) {
  const { t } = useTranslation();
  const cap = calcCapacidade(viewing);
  const priceFmt = { minimumFractionDigits: 4, maximumFractionDigits: 4 };
  return (
    <div>
      <div className="grid grid-cols-3 gap-4 text-sm mb-4">
        <div><p className="text-xs text-muted-foreground">{t('recipes.view.productCode')}</p><p className="font-medium">{viewing.code || t('common.notAvailable')}</p></div>
        <div><p className="text-xs text-muted-foreground">{t('recipes.view.client')}</p><p className="font-bold">{viewing.client}</p></div>
        <div><p className="text-xs text-muted-foreground">{t('recipes.view.priceWithTax')}</p><p className="font-bold">{hideMpNames ? '*****' : fmtCurrency(viewing.price || 0, 'BRL', undefined, priceFmt)}</p></div>
        <div><p className="text-xs text-muted-foreground">{t('recipes.view.priceWithoutTax')}</p><p className="font-bold">{hideMpNames ? '*****' : fmtCurrency(calcPriceWithoutTax(viewing.price), 'BRL', undefined, priceFmt)}</p></div>
        <div><p className="text-xs text-muted-foreground">{t('recipes.view.productDensity')}</p><p className="font-medium">{viewing.density} g/mL</p></div>
        <div><p className="text-xs text-muted-foreground">{t('recipes.view.revision')}</p><p className="font-medium">{viewing.revision}</p></div>
        <div><p className="text-xs text-muted-foreground">{t('recipes.view.revisionDate')}</p><p className="font-medium">{viewing.revision_date ? fmtDate(viewing.revision_date) : t('common.notAvailable')}</p></div>
        <div>
          <p className="text-xs text-muted-foreground">{t('recipes.view.needsN2')}</p>
          <p className="font-medium inline-flex items-center gap-1.5">
            {viewing.necessita_n2 ? t('common.yes') : t('common.no')}
            {viewing.necessita_n2 && (
              <Flame className="w-3.5 h-3.5 text-red-500" aria-hidden />
            )}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{t('recipes.table.createdBy')}</p>
          <p className="font-medium">{resolveCreatedBy(viewing)}</p>
        </div>
      </div>
      <div className="flex items-center gap-1.5 mb-2">
        <h4 className="text-sm font-semibold">{t('recipes.view.rawMaterials')}</h4>
        <button
          type="button"
          onClick={onToggleHideMpNames}
          className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
          title={hideMpNames ? t('recipes.view.showMpNames') : t('recipes.view.hideMpNames')}
          aria-label={hideMpNames ? t('recipes.view.showMpNames') : t('recipes.view.hideMpNames')}
        >
          {hideMpNames ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
      <table className="w-full text-sm border rounded-lg overflow-hidden">
        <thead><tr className="bg-muted/50 text-xs font-semibold text-muted-foreground">
          <th className="px-3 py-2 text-center w-14">{t('recipes.view.seq')}</th>
          <th className="px-3 py-2 text-left">{t('recipes.view.mpCode')}</th>
          <th className="px-3 py-2 text-left">{t('recipes.view.mpName')}</th>
          <th className="px-3 py-2 text-right">{t('recipes.view.mpDensity')}</th>
          <th className="px-3 py-2 text-right">{t('recipes.view.percentMass')}</th>
          <th className="px-3 py-2 text-right">{t('recipes.view.quantityKg')}</th>
          <th className="px-3 py-2 text-left">{t('recipes.view.mpControl')}</th>
        </tr></thead>
        <tbody>
          {(viewing.raw_materials || []).map((m, i) => (
            <tr key={i} className="border-t">
              <td className="px-3 py-2 text-center text-xs font-semibold text-muted-foreground tabular-nums">
                {t('recipes.view.seqOrdinal', { n: i + 1 })}
              </td>
              <td className="px-3 py-2 font-mono text-xs" style={{ color: '#2575D1' }}>{m.mp_code}</td>
              <td className="px-3 py-2">{hideMpNames ? '*******' : m.mp_name}</td>
              <td className="px-3 py-2 text-right">{m.mp_density}</td>
              <td className="px-3 py-2 text-right">{(m.percentage || 0).toFixed(2)}%</td>
              <td className="px-3 py-2 text-right font-medium">{fmtNumber(m.quantity_kg || 0)}</td>
              <td className="px-3 py-2">
                <OrgaoRegulamentadorBadge compact controlado={m.controlado} orgao={m.orgao_regulamentador} />
              </td>
            </tr>
          ))}
          <tr className="border-t bg-muted/50 font-bold">
            <td colSpan={4} className="px-3 py-2">{t('common.totals')}</td>
            <td className="px-3 py-2 text-right">{(viewing.raw_materials || []).reduce((s, m) => s + (m.percentage || 0), 0).toFixed(2)}%</td>
            <td className="px-3 py-2 text-right">{fmtNumber((viewing.raw_materials || []).reduce((s, m) => s + (m.quantity_kg || 0), 0))} {t('common.units.kg')}</td>
            <td />
          </tr>
        </tbody>
      </table>
      <RecipeFdsViewSection
        fdsUrl={viewing.fds_url}
        fdsFilename={viewing.fds_filename}
        canView={canViewFds}
      />
      {cap && (
        <div className="flex items-center gap-6 bg-blue-50 border border-blue-100 rounded-lg px-4 py-3 mt-4">
          <div>
            <p className="text-xs text-blue-500 font-medium uppercase tracking-wide">{t('recipes.view.productionCapacity')}</p>
            <p className="text-xl font-bold text-blue-800">
              {hideMpNames ? '*******' : (cap.volume > 0 ? fmtVolume(cap.volume, 'L') : t('common.notAvailable'))}
            </p>
          </div>
          <div className="border-l border-blue-200 pl-6">
            <p className="text-xs text-blue-500 font-medium uppercase tracking-wide">{t('recipes.view.limitingMp')}</p>
            <p className="text-sm font-bold text-red-600">{hideMpNames ? '*******' : (cap.limitante || t('common.notAvailable'))}</p>
          </div>
        </div>
      )}
      <div className="flex justify-between mt-4">
        <Button variant="outline" onClick={() => generateRecipePDF(viewing, { hideMpNames })} className="gap-2">
          <FileText className="w-4 h-4" /> {t('buttons.generatePdf')}
        </Button>
        <Button variant="outline" onClick={onClose}>{t('buttons.close')}</Button>
      </div>
    </div>
  );
}
const emptyRecipe = () => ({
  product_name: '',
  client: '',
  code: '',
  price: 0,
  density: '',
  revision_number: 1,
  revision: 'Revisão 01',
  revision_date: new Date().toISOString().split('T')[0],
  necessita_n2: false,
  raw_materials: [emptyMP()],
});

export default function Receitas() {
  const { t } = useTranslation();
  const { user } = useOutletContext();
  const currentUserName = user?.nome_completo || user?.nome || user?.full_name || '';
  const canCreate = hasPermission(user, 'recipes.create');
  const canEdit = hasPermission(user, 'recipes.edit');
  const canDelete = hasPermission(user, 'recipes.delete');
  const canManageFds = canManageRecipeFds(user);
  const canRemoveFds = canRemoveRecipeFds(user);
  const canViewFds = canViewRecipeFds(user);
  const { data: recipes, loading, reload: load } = useRecipes('-created_date', 2000);
  const { data: stocks } = useRealtimeEntity('RawMaterialStock', () => base44.entities.RawMaterialStock.list('-created_date', 500), []);
  const { data: productions } = useRealtimeEntity('Production', () => base44.entities.Production.list('-created_date', 500), []);
  const backfillCreatedByRef = useRef(false);

  /** One-time backfill: Resp. Cadastro = Marcelo Amaral for existing recipes */
  useEffect(() => {
    if (loading || backfillCreatedByRef.current || recipes.length === 0) return;

    const toUpdate = recipes.filter(
      (row) => row.id && normalizeCreatedBy(row.created_by) !== DEFAULT_CREATED_BY,
    );
    backfillCreatedByRef.current = true;
    if (toUpdate.length === 0) return;

    (async () => {
      try {
        for (const row of toUpdate) {
          try {
            await base44.entities.Recipe.update(row.id, { created_by: DEFAULT_CREATED_BY });
          } catch {
            // ignore row-level failures (e.g. column not migrated yet)
          }
        }
        load();
      } catch {
        backfillCreatedByRef.current = false;
      }
    })();
  }, [loading, recipes, load]);

  const convertToKg = (value, unit, density) => {
    const d = density || 1;
    switch (unit) {
      case 'kg':  return value;
      case 'L':   return value * d;
      case 'gal': return value * 3.78541 * d;
      case 'lb':  return value * 0.453592;
      default:    return value;
    }
  };

  const stockByMPCode = useMemo(() => {
    const map = {};
    stocks.forEach((s) => {
      const key = (s.mp_code || '').trim().toLowerCase();
      if (!key) return;
      const kg = convertToKg(s.current_stock || 0, s.unit, s.density || 1);
      map[key] = (map[key] || 0) + kg;
    });
    return map;
  }, [stocks]);

  const calcCapacidade = (recipe) => {
    if (!recipe) return null;
    const mps = recipe.raw_materials || [];
    const density = parseFloat(recipe.density) || 1;
    // Para cada MP calcula quantos kg consigo produzir (total massa) com o estoque disponível
    // massa_total = volume * density, portanto volume = massa_total / density
    // mp_kg_needed = massa_total * (pct/100)
    // max_massa_por_mp = estoque_mp_kg / (pct/100)
    let limitante = null;
    let maxMassaKg = Infinity;

    mps.forEach((m) => {
      const pct = (m.percentage || 0) / 100;
      if (pct <= 0) return;
      const key = (m.mp_code || '').trim().toLowerCase();
      const estoqueKg = key ? (stockByMPCode[key] || 0) : 0;
      const massaMaxima = estoqueKg / pct;
      if (massaMaxima < maxMassaKg) {
        maxMassaKg = massaMaxima;
        limitante = m.mp_name;
      }
    });

    if (maxMassaKg === Infinity || maxMassaKg <= 0) return { volume: 0, limitante: limitante || '—' };
    const volume = maxMassaKg / density;
    return { volume, limitante };
  };
  const [search, setSearch] = useState('');
  const [exporting, setExporting] = useState(false);
  const debouncedSearch = useDebouncedValue(search);

  // Numeração RC estável por produto (não por linha), já que cada produto agora
  // pode ter múltiplas revisões; usa a data de criação da 1ª revisão do produto.
  const regNumMap = useMemo(() => {
    const fromDb = new Map();
    recipes.forEach((r) => {
      const name = r.product_name;
      const n = Number(r.registro);
      if (!name || !Number.isFinite(n) || n <= 0) return;
      const prev = fromDb.get(name);
      if (prev == null || n < prev) fromDb.set(name, n);
    });
    if (fromDb.size > 0) {
      const map = {};
      fromDb.forEach((n, name) => { map[name] = n; });
      return map;
    }

    const firstSeen = new Map();
    recipes.forEach((r) => {
      const name = r.product_name;
      const createdAt = new Date(r.created_date).getTime();
      if (!firstSeen.has(name) || createdAt < firstSeen.get(name)) firstSeen.set(name, createdAt);
    });
    const orderedNames = Array.from(firstSeen.entries()).sort((a, b) => a[1] - b[1]).map(([name]) => name);
    const map = {};
    orderedNames.forEach((name, i) => { map[name] = i + 1; });
    return map;
  }, [recipes]);

  /** Uma linha por produto (sempre a revisão mais recente) — usada na listagem. */
  const latestRecipes = useMemo(() => getLatestRecipes(recipes), [recipes]);

  const { data: clientesCatalog = [] } = useChemflowClientes();

  const clientOptions = useMemo(() => {
    const set = new Set();
    clientesCatalog.forEach(c => { if (c?.nome?.trim()) set.add(c.nome.trim()); });
    recipes.forEach(r => { if (r.client?.trim()) set.add(r.client.trim()); });
    stocks.forEach(s => { if (s.client?.trim()) set.add(s.client.trim()); });
    return Array.from(set)
      .sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }))
      .map(v => ({ value: v, label: v }));
  }, [clientesCatalog, recipes, stocks]);

  const [catalogProdutos, setCatalogProdutos] = useState([]);

  useEffect(() => {
    let cancelled = false;
    loadProdutosIndustrializacao()
      .then((rows) => {
        if (!cancelled) setCatalogProdutos(rows || []);
      })
      .catch(() => {
        if (!cancelled) setCatalogProdutos([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const [showForm, setShowForm] = useState(false);
  const [showView, setShowView] = useState(false);
  const [showSimulador, setShowSimulador] = useState(false);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [hideMpNames, setHideMpNames] = useState(false);
  const [form, setForm] = useState(() => emptyRecipe());
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteRevisionTarget, setDeleteRevisionTarget] = useState(null);
  const [renewTarget, setRenewTarget] = useState(null);
  const [isNewRevision, setIsNewRevision] = useState(false);
  const [pendingFdsFile, setPendingFdsFile] = useState(null);
  const { toast } = useToast();

  const editRevisions = useMemo(
    () => (editing ? getRevisionsForProduct(recipes, editing.product_name) : []),
    [recipes, editing?.product_name],
  );
  const viewRevisions = useMemo(
    () => (viewing ? getRevisionsForProduct(recipes, viewing.product_name) : []),
    [recipes, viewing?.product_name],
  );
  const nextRevNum = useMemo(
    () => (editing ? nextRevisionNumber(recipes, editing.product_name) : 1),
    [recipes, editing?.product_name],
  );
  const displayRevisionNumber = !editing ? 1 : (isNewRevision ? nextRevNum : getRevisionNumber(editing));
  const displayRevisionLabel = formatRevisionLabel(displayRevisionNumber);
  const displayRevisionDate = (!editing || isNewRevision) ? todayISO() : (editing.revision_date || todayISO());

  const mpCodeOptions = useMemo(() => {
    const fromCatalog = buildIndMpSelectOptions({
      produtos: catalogProdutos,
      clienteNome: form.client,
    });
    // Transição: códigos ainda só em receitas/estoque do cliente
    const seen = new Set(fromCatalog.map((o) => String(o.value).toLowerCase()));
    const clientKey = (form.client || '').trim().toLowerCase();
    const extras = [];
    const upsertExtra = (client, mp_code, mp_name, mp_density, controle = null) => {
      const code = (mp_code || '').trim();
      if (!code) return;
      if (clientKey && (client || '').trim().toLowerCase() !== clientKey) return;
      const key = code.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      extras.push({
        value: code,
        label: mp_name ? `${code} — ${mp_name}` : code,
        item: {
          mp_code: code,
          mp_name: mp_name || '',
          mp_density:
            mp_density != null && mp_density !== '' ? Number(mp_density) : null,
          controlado: Boolean(controle?.controlado && controle?.orgao_regulamentador),
          orgao_regulamentador: controle?.controlado
            ? controle.orgao_regulamentador || null
            : null,
        },
      });
    };
    recipes.forEach((r) => {
      (r.raw_materials || []).forEach((mp) =>
        upsertExtra(r.client, mp.mp_code, mp.mp_name, mp.mp_density, mp)
      );
    });
    stocks.forEach((s) =>
      upsertExtra(s.client, s.mp_code, s.mp_name, s.density)
    );
    return [...fromCatalog, ...extras].sort((a, b) =>
      String(a.value).localeCompare(String(b.value), 'pt-BR')
    );
  }, [catalogProdutos, form.client, recipes, stocks]);

  const handleClientChange = (nextClient) => {
    const clientKey = (nextClient || '').trim().toLowerCase();
    setForm((prev) => {
      const allowed = new Set(
        buildIndMpSelectOptions({
          produtos: catalogProdutos,
          clienteNome: nextClient,
        }).map((o) => String(o.value).toLowerCase())
      );
      // Mantém códigos ainda válidos no fallback receita/estoque do novo cliente
      recipes.forEach((r) => {
        if ((r.client || '').trim().toLowerCase() !== clientKey) return;
        (r.raw_materials || []).forEach((mp) => {
          const c = (mp.mp_code || '').trim().toLowerCase();
          if (c) allowed.add(c);
        });
      });
      stocks.forEach((s) => {
        if ((s.client || '').trim().toLowerCase() !== clientKey) return;
        const c = (s.mp_code || '').trim().toLowerCase();
        if (c) allowed.add(c);
      });
      const raw_materials = (prev.raw_materials || []).map((mp) => {
        const code = (mp.mp_code || '').trim().toLowerCase();
        if (!code || !clientKey || allowed.has(code)) return mp;
        return {
          ...mp,
          mp_code: '',
          mp_name: '',
          mp_density: 1,
          controlado: false,
          orgao_regulamentador: null,
        };
      });
      return { ...prev, client: nextClient, raw_materials };
    });
  };

  const filtered = latestRecipes.filter(r => {
    const q = debouncedSearch.toLowerCase();
    if (!q) return true;
    const headerHit = [r.product_name, r.client, r.code, r.created_by].some(v => (v || '').toLowerCase().includes(q));
    if (headerHit) return true;
    return (r.raw_materials || []).some((mp) =>
      [mp.mp_code, mp.mp_name].some((v) => (v || '').toLowerCase().includes(q))
    );
  }).sort((a, b) => {
    const ra = regNumMap[a.product_name] || Number.MAX_SAFE_INTEGER;
    const rb = regNumMap[b.product_name] || Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    return String(a.product_name || '').localeCompare(String(b.product_name || ''), 'pt-BR');
  });

  const mpLineCount = filtered.reduce(
    (sum, recipe) => sum + (Array.isArray(recipe.raw_materials) ? recipe.raw_materials.length : 0),
    0,
  );

  const handleExportExcel = async () => {
    if (!filtered.length) {
      toast({ title: t('recipes.messages.noItemsExport'), variant: 'destructive' });
      return;
    }
    setExporting(true);
    try {
      await exportReceitasToExcel(filtered.map((r) => {
        const hasPrice = Boolean(Number(r.price));
        const densityNum = r.density === '' || r.density == null ? null : Number(r.density);
        return {
          id: `RC${String(regNumMap[r.product_name] || 0).padStart(2, '0')}`,
          product: r.product_name || '',
          client: r.client || '',
          priceWithTax: hasPrice ? Number(r.price) : null,
          priceWithoutTax: hasPrice ? calcPriceWithoutTax(r.price) : null,
          revision: r.revision || '',
          density: Number.isFinite(densityNum) ? densityNum : null,
          createdBy: resolveCreatedBy(r),
        };
      }));
      toast({ title: t('success.exported') });
    } catch (err) {
      toast({ title: t('errors.exportFailed'), description: err?.message, variant: 'destructive' });
    } finally {
      setExporting(false);
    }
  };

  const openNew = () => {
    setEditing(null);
    setIsNewRevision(false);
    setPendingFdsFile(null);
    setForm({ ...emptyRecipe(), revision_number: 1, revision: formatRevisionLabel(1), revision_date: todayISO(), raw_materials: [emptyMP()] });
    setShowForm(true);
  };

  const switchEditRevision = (row) => {
    if (!row) return;
    setPendingFdsFile(null);
    setIsNewRevision(false);
    const parsed = withMpRowKeys(parseRawMaterialsField(row.raw_materials));
    setEditing(row);
    setForm({ ...row, necessita_n2: Boolean(row.necessita_n2), raw_materials: parsed.length ? parsed : [emptyMP()] });
  };

  const openEdit = (r) => {
    const latest = getLatestRecipeForProduct(recipes, r.product_name) || r;
    switchEditRevision(latest);
    setShowForm(true);
  };

  const loadViewRevision = (row) => {
    const parsed = parseRawMaterialsField(row.raw_materials);
    setViewing({ ...row, raw_materials: parsed });
    setHideMpNames(false);
  };

  const openView = (r) => {
    const latest = getLatestRecipeForProduct(recipes, r.product_name) || r;
    loadViewRevision(latest);
    setShowView(true);
  };

  // Cálculo de quantidade em massa: 5000 L × densidade PA × %m/m
  const calcQty = (pct) => 5000 * (parseFloat(form.density) || 1) * ((pct || 0) / 100);

  const updateMP = (idx, field, val) => {
    const mps = [...form.raw_materials];
    mps[idx] = { ...mps[idx], [field]: val };
    if (field === 'percentage' || field === 'mp_density') {
      mps[idx].quantity_kg = calcQty(mps[idx].percentage || 0);
    }
    setForm({ ...form, raw_materials: mps });
  };

  const applyMpCatalogFields = (row, match) => {
    if (!match) return row;
    return {
      ...row,
      mp_code: match.mp_code || row.mp_code,
      mp_name: match.mp_name || row.mp_name,
      mp_density: match.mp_density != null ? match.mp_density : row.mp_density,
      ...(match.controlado
        ? { controlado: true, orgao_regulamentador: match.orgao_regulamentador || null }
        : {}),
    };
  };

  const updateMPControle = (idx, controle) => {
    setForm((prev) => {
      const mps = [...prev.raw_materials];
      mps[idx] = { ...mps[idx], ...controle };
      return { ...prev, raw_materials: mps };
    });
  };

  const handleMpCodeChange = (idx, code) => {
    updateMP(idx, 'mp_code', code);
  };

  const handleMpCodeSelect = (idx, selected) => {
    if (!selected) return;
    const match = {
      mp_code: selected.mp_code || selected.codigo || selected.value || '',
      mp_name: selected.mp_name || selected.produto || '',
      mp_density: selected.mp_density ?? (
        selected.densidade && selected.densidade !== '-'
          ? Number(String(selected.densidade).replace(',', '.'))
          : null
      ),
      controlado: Boolean(selected.controlado),
      orgao_regulamentador: selected.orgao_regulamentador || null,
      ...(selected.item && typeof selected.item === 'object' && !selected.mp_code
        ? {
            mp_code: selected.item.codigo || selected.item.mp_code,
            mp_name: selected.item.produto || selected.item.mp_name,
            mp_density:
              selected.item.mp_density ??
              (selected.item.densidade && selected.item.densidade !== '-'
                ? Number(String(selected.item.densidade).replace(',', '.'))
                : null),
            controlado: Boolean(selected.item.controlado),
            orgao_regulamentador: selected.item.orgao_regulamentador || null,
          }
        : {}),
    };
    setForm((prev) => {
      const mps = [...prev.raw_materials];
      mps[idx] = applyMpCatalogFields({ ...mps[idx] }, match);
      return { ...prev, raw_materials: mps };
    });
  };

  const addMP = () => setForm({ ...form, raw_materials: [...form.raw_materials, emptyMP()] });
  const removeMP = (idx) => setForm({ ...form, raw_materials: form.raw_materials.filter((_, i) => i !== idx) });

  const reorderMP = (from, to) => {
    if (from === to) return;
    setForm((prev) => {
      const mps = [...prev.raw_materials];
      const [moved] = mps.splice(from, 1);
      mps.splice(to, 0, moved);
      return { ...prev, raw_materials: mps };
    });
  };

  const handleMpDragEnd = (result) => {
    if (!result.destination) return;
    reorderMP(result.source.index, result.destination.index);
  };

  const totalPct = form.raw_materials.reduce((s, m) => s + (m.percentage || 0), 0);
  const totalKg = form.raw_materials.reduce((s, m) => s + (m.quantity_kg || 0), 0);

  const handleFdsMetadataChange = (metadata) => {
    setForm((prev) => ({ ...prev, ...metadata }));
    if (editing) setEditing((prev) => ({ ...prev, ...metadata }));
  };

  const save = async () => {
    if (!form.product_name) { toast({ title: t('recipes.messages.productRequired'), variant: 'destructive' }); return; }
    const codes = form.raw_materials.map(m => (m.mp_code || '').trim()).filter(Boolean);
    const dupCode = codes.find((c, i) => codes.indexOf(c) !== i);
    if (dupCode) { toast({ title: t('recipes.messages.duplicateMpCode', { code: dupCode }), description: t('recipes.messages.duplicateMpDesc'), variant: 'destructive' }); return; }

    const mpWithoutOrgan = form.raw_materials.find((m) => m.controlado && !m.orgao_regulamentador);
    if (mpWithoutOrgan) {
      toast({
        title: t('recipes.messages.mpOrganRequired', { mp: mpWithoutOrgan.mp_code || mpWithoutOrgan.mp_name || '-' }),
        variant: 'destructive',
      });
      return;
    }

    // Nova receita OU nova revisão sempre resultam em um novo registro (nunca sobrescrevem).
    const isCreatingRow = !editing || isNewRevision;

    if (pendingFdsFile && isCreatingRow) {
      const validation = await validatePdfFile(pendingFdsFile);
      if (!validation.valid) {
        toast({ title: t('recipes.fds.errors.title'), description: t(`recipes.fds.errors.${validation.error}`), variant: 'destructive' });
        return;
      }
    }

    if (form.client?.trim()) {
      ensureClienteByNome(form.client.trim()).catch(() => {});
    }

    const mps = stripMpRowKeys(
      form.raw_materials.map((m) => normalizeMpControle({ ...m, quantity_kg: calcQty(m.percentage || 0) }))
    );
    const { id: _formId, fds_url, fds_filename, fds_uploaded_at, fds_uploaded_by, revision, revision_date, revision_number, validity_days: _validityDays, ...recipeData } = form;

    let revisionMeta;
    if (!editing) {
      revisionMeta = { revision_number: 1, revision: formatRevisionLabel(1), revision_date: todayISO() };
    } else if (isNewRevision) {
      const nextNum = nextRevisionNumber(recipes, editing.product_name);
      revisionMeta = { revision_number: nextNum, revision: formatRevisionLabel(nextNum), revision_date: todayISO() };
    } else {
      revisionMeta = {
        revision_number: getRevisionNumber(editing),
        revision: editing.revision || formatRevisionLabel(1),
        revision_date: editing.revision_date || todayISO(),
      };
    }

    const data = {
      ...recipeData,
      ...revisionMeta,
      necessita_n2: Boolean(form.necessita_n2),
      raw_materials: mps,
    };

    if (editing && !isNewRevision) {
      data.created_by = editing.created_by || DEFAULT_CREATED_BY;
    } else {
      data.created_by = currentUserName || DEFAULT_CREATED_BY;
      data.created_by_id = user?.id || null;
    }

    setSaving(true);
    try {
      const mode = !editing ? 'create' : isNewRevision ? 'new_revision' : 'replace';
      const header = {
        code: data.code || '',
        product_name: data.product_name,
        client: data.client || '',
        density: data.density,
        price: data.price,
        revision: data.revision,
        revision_date: data.revision_date,
        necessita_n2: Boolean(data.necessita_n2),
        created_by: data.created_by || '',
        created_by_id: data.created_by_id || '',
      };

      let anchorId = editing?.id || null;
      const saved = await salvarRevisaoReceita({
        receitaId: editing?.receita_id || (!editing ? null : editing.id),
        revisionNumber: data.revision_number || 1,
        header,
        rawMaterials: mps,
        mode,
      });
      anchorId = saved?.anchor_id || anchorId;

      if (pendingFdsFile && anchorId) {
        const path = await uploadRecipeDocument(anchorId, DOC_TYPES.SDS, pendingFdsFile);
        await base44.entities.Recipe.update(anchorId, {
          fds_url: path,
          fds_filename: pendingFdsFile.name,
          fds_uploaded_at: new Date().toISOString(),
          fds_uploaded_by: user?.nome || user?.full_name || user?.id || '',
        });
        setPendingFdsFile(null);
      } else if (isNewRevision && editing?.fds_url && anchorId && anchorId !== editing.id) {
        try {
          await copyRecipeDocument(editing.id, anchorId, DOC_TYPES.SDS);
          await base44.entities.Recipe.update(anchorId, {
            fds_url: getRecipeDocStorageUrl(anchorId, DOC_TYPES.SDS),
            fds_filename: editing.fds_filename || null,
            fds_uploaded_at: new Date().toISOString(),
            fds_uploaded_by: user?.nome || user?.full_name || user?.id || '',
          });
        } catch {
          // Não bloqueia a criação da revisão; o usuário pode reanexar o FDS depois.
        }
      }

      setShowForm(false);
      setIsNewRevision(false);
      load();
      toast({ title: editing && !isNewRevision ? t('success.updated') : t('success.created') });
    } catch (err) {
      toast({ title: t('errors.saveFailed'), description: err.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const remove = (r) => setDeleteTarget(r);
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      if (deleteTarget.fds_url) {
        await deleteRecipeDocument(deleteTarget.id, DOC_TYPES.SDS).catch(() => {});
      }
      const receitaId = deleteTarget.receita_id || deleteTarget.id;
      if (deleteTarget.receita_id || deleteTarget._line_ids?.length > 1) {
        try {
          await base44.entities.Recipe.deleteMany({ receita_id: receitaId });
        } catch {
          await base44.entities.Recipe.delete(deleteTarget.id);
        }
      } else {
        await base44.entities.Recipe.delete(deleteTarget.id);
      }
      setDeleteTarget(null);
      load();
      toast({ title: t('success.deleted') });
    } catch (err) {
      toast({ title: t('errors.saveFailed'), description: err.message, variant: 'destructive' });
    }
  };

  const requestDeleteRevision = () => {
    if (!editing || !canDeleteRevision(editing, recipes)) return;
    setDeleteRevisionTarget(editing);
  };

  const confirmRenewRevision = async () => {
    if (!renewTarget?.id) return;
    const revision_date = todayDateInputValue();
    const receitaId = renewTarget.receita_id || renewTarget.id;
    const rev = getRevisionNumber(renewTarget);
    const lineIds = renewTarget._line_ids?.length
      ? renewTarget._line_ids
      : [renewTarget.id];
    await Promise.all(
      lineIds.map((id) => base44.entities.Recipe.update(id, { revision_date }))
    );
    // Também propaga se existirem linhas irmãs carregadas
    const siblings = (recipes || []).filter(
      (r) =>
        (r.receita_id || r.id) === receitaId && getRevisionNumber(r) === rev
    );
    if (siblings.length && !renewTarget._line_ids?.length) {
      await Promise.all(
        siblings.map((r) => base44.entities.Recipe.update(r.id, { revision_date }))
      );
    }
    setEditing((prev) => (
      prev?.id === renewTarget.id && !isNewRevision ? { ...prev, revision_date } : prev
    ));
    setViewing((prev) => (prev?.id === renewTarget.id ? { ...prev, revision_date } : prev));
    toast({ title: t('common.revisionExpiry.renewed') });
  };

  const confirmDeleteRevision = async () => {
    if (!deleteRevisionTarget) return;
    const lineIds = deleteRevisionTarget._line_ids || [deleteRevisionTarget.id];
    const inUse = productions.some(
      (p) => p.recipe_id && lineIds.map(String).includes(String(p.recipe_id))
    );
    if (inUse) {
      toast({ title: t('recipes.messages.revisionInUse'), variant: 'destructive' });
      setDeleteRevisionTarget(null);
      return;
    }
    try {
      if (deleteRevisionTarget.fds_url) {
        await deleteRecipeDocument(deleteRevisionTarget.id, DOC_TYPES.SDS).catch(() => {});
      }
      const receitaId = deleteRevisionTarget.receita_id || deleteRevisionTarget.id;
      const rev = getRevisionNumber(deleteRevisionTarget);
      if (deleteRevisionTarget.receita_id) {
        await base44.entities.Recipe.deleteMany({
          receita_id: receitaId,
          revision_number: rev,
        });
      } else {
        await base44.entities.Recipe.delete(deleteRevisionTarget.id);
      }
      setDeleteRevisionTarget(null);
      setShowForm(false);
      load();
      toast({ title: t('success.deleted') });
    } catch (err) {
      toast({ title: t('errors.saveFailed'), description: err.message, variant: 'destructive' });
    }
  };

  const { avgPriceWithTax, avgPriceWithoutTax, recipesWithPriceCount } = useMemo(() => {
    const withPrice = latestRecipes.filter((r) => Number(r.price) > 0);
    if (!withPrice.length) {
      return { avgPriceWithTax: 0, avgPriceWithoutTax: 0, recipesWithPriceCount: 0 };
    }
    const sumWithTax = withPrice.reduce((s, r) => s + Number(r.price), 0);
    const avgWithTax = sumWithTax / withPrice.length;
    return {
      avgPriceWithTax: avgWithTax,
      avgPriceWithoutTax: calcPriceWithoutTax(avgWithTax),
      recipesWithPriceCount: withPrice.length,
    };
  }, [latestRecipes]);

  const recipesWithFdsCount = useMemo(
    () => latestRecipes.filter((r) => r.fds_url).length,
    [latestRecipes],
  );

  const priceFmt = { minimumFractionDigits: 4, maximumFractionDigits: 4 };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="shrink-0 flex items-center justify-between mb-4">
        <div>
          <h1 className="text-2xl font-bold">🧪 {t('recipes.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('recipes.subtitle', { count: latestRecipes.length, lines: mpLineCount })}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          <Button
            onClick={handleExportExcel}
            disabled={exporting || loading}
            className="bg-green-600 text-white hover:bg-green-700"
          >
            {exporting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Download className="w-4 h-4 mr-2" />}
            {t('recipes.exportExcel')}
          </Button>
          <Button onClick={() => setShowSimulador(true)} style={{ background: '#1a5fb4' }} className="text-white hover:opacity-90">
            <FlaskConical className="w-4 h-4 mr-2" /> {t('recipes.simulateVolume')}
          </Button>
          {canCreate && (
          <Button onClick={openNew} style={{ background: '#2575D1' }} className="text-white hover:opacity-90">
            <Plus className="w-4 h-4 mr-2" /> {t('recipes.newRecipe')}
          </Button>
          )}
        </div>
      </div>

      <div className="bg-card rounded-xl shadow-sm border border-border flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="shrink-0 p-4 border-b border-border">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input placeholder={t('recipes.searchPlaceholder')} value={search} onChange={e => setSearch(e.target.value)} className="pl-9" />
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto">
          {loading ? (
            <div className="flex items-center justify-center h-32"><div className="w-6 h-6 border-2 border-border border-t-[#2575D1] rounded-full animate-spin" /></div>
          ) : (
            <table className="w-full chemctrl-table">
              <thead className="sticky top-0 z-10 bg-card">
                <tr className="border-b border-border">
                  <th className="px-4 py-3 text-left">{t('recipes.table.id')}</th>
                  <th className="px-4 py-3 text-left">{t('recipes.table.product')}</th>
                  <th className="px-4 py-3 text-left">{t('recipes.table.client')}</th>
                  <th className="px-4 py-3 text-center">{t('recipes.table.priceWithTax')}</th>
                  <th className="px-4 py-3 text-center">{t('recipes.table.priceWithoutTax')}</th>
                  <th className="px-4 py-3 text-left">{t('recipes.table.revision')}</th>
                  <th className="px-4 py-3 text-left whitespace-nowrap">{t('recipes.table.revisionDate')}</th>
                  <th className="px-4 py-3 text-left whitespace-nowrap">{t('common.revisionExpiry.column')}</th>
                  <th className="px-4 py-3 text-left">{t('recipes.table.createdBy')}</th>
                  <th className="px-4 py-3 text-center">{t('recipes.table.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r, index) => (
                  <tr
                    key={r.id || r.product_name}
                    className={`border-b border-border hover:bg-accent/30 ${index % 2 === 1 ? 'bg-muted/40' : ''}`}
                  >
                    <td className="px-4 py-2.5 font-semibold text-sm" style={{ color: '#2575D1' }}>RC{String(regNumMap[r.product_name] || 0).padStart(2, '0')}</td>
                    <td className="px-4 py-2.5 font-medium text-sm">
                      <span className="inline-flex items-center gap-1.5">
                        {r.product_name}
                        {r.necessita_n2 && (
                          <Flame
                            className="w-3.5 h-3.5 shrink-0 text-red-500"
                            title={t('recipes.table.needsN2')}
                            aria-label={t('recipes.table.needsN2')}
                          />
                        )}
                        {r.fds_url && (
                          <FileText
                            className="w-3.5 h-3.5 shrink-0 text-muted-foreground"
                            title={t('recipes.table.fdsAttached')}
                            aria-label={t('recipes.table.fdsAttached')}
                          />
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-sm text-muted-foreground">{r.client}</td>
                    <td className="px-4 py-2.5 text-center text-sm">
                      <span className="inline-flex items-center justify-center text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300">
                        {Number(r.price) ? Number(r.price).toFixed(4) : '-'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-center text-sm">
                      <span className="inline-flex items-center justify-center text-xs font-semibold px-2.5 py-1 rounded-full bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-300">
                        {Number(r.price) ? calcPriceWithoutTax(r.price).toFixed(4) : '-'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-sm">{r.revision}</td>
                    <td className="px-4 py-2.5 text-sm whitespace-nowrap">{r.revision_date ? fmtDate(r.revision_date) : t('common.notAvailable')}</td>
                    <td className="px-4 py-2.5">
                      <RevisionExpiryCell
                        revisionDate={r.revision_date}
                        onRenew={canEdit ? () => setRenewTarget(r) : undefined}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-sm text-muted-foreground whitespace-nowrap">{resolveCreatedBy(r)}</td>
                    <td className="px-4 py-2.5 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button onClick={() => openView(r)} className="p-1 rounded hover:bg-muted" aria-label={t('buttons.view')}><Eye className="w-3.5 h-3.5 text-muted-foreground" /></button>
                        {canEdit && <button onClick={() => openEdit(r)} className="p-1 rounded hover:bg-muted" aria-label={t('buttons.edit')}><Pencil className="w-3.5 h-3.5 text-muted-foreground" /></button>}
                        {canDelete && getRevisionsForProduct(recipes, r.product_name).length <= 1 && (
                          <button onClick={() => remove(r)} className="p-1 rounded hover:bg-muted" aria-label={t('buttons.delete')}><Trash2 className="w-3.5 h-3.5 text-red-400" /></button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="shrink-0 px-4 py-3 border-t border-border flex items-center gap-6 text-xs text-muted-foreground flex-wrap">
          <span>{t('recipes.footer.registered')}: {latestRecipes.length}</span>
          <span>{t('recipes.footer.avgPriceWithTax')}: <strong>{fmtCurrency(avgPriceWithTax, 'BRL', undefined, priceFmt)}/{t('common.units.kg')}</strong></span>
          <span>{t('recipes.footer.avgPriceWithoutTax')}: <strong>{fmtCurrency(avgPriceWithoutTax, 'BRL', undefined, priceFmt)}/{t('common.units.kg')}</strong></span>
          <span>{t('recipes.footer.withPrice')}: {recipesWithPriceCount}</span>
          <span>{t('recipes.footer.withFds', { count: recipesWithFdsCount })}</span>
        </div>
      </div>

      <SimuladorReceita recipes={recipes} open={showSimulador} onOpenChange={setShowSimulador} />

      {/* Form Dialog */}
      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-visible flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 flex-wrap">
              <span>{editing ? t('recipes.editRecipe', { product: editing.product_name }) : t('recipes.newRecipe')}</span>
              {editing && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300">
                  {formatRevisionLabel(getRevisionNumber(editing))}
                </span>
              )}
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 overflow-y-auto min-h-0 pr-1" style={{ maxHeight: 'calc(90vh - 8rem)' }}>
            {editing && (
              <div className="flex items-end gap-3">
                <div className="flex-1">
                  <label className="text-xs font-medium text-muted-foreground">{t('recipes.form.revisionSelect')}</label>
                  <Select
                    value={editing.id}
                    onValueChange={(id) => {
                      const target = recipes.find((r) => r.id === id);
                      if (target) switchEditRevision(target);
                    }}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {editRevisions.map((rev) => (
                        <SelectItem key={rev.id} value={rev.id}>
                          {formatRevisionLabel(getRevisionNumber(rev))} · {rev.revision_date ? fmtDate(rev.revision_date) : t('common.notAvailable')}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {canDelete && canDeleteRevision(editing, recipes) && (
                  <Button variant="outline" onClick={requestDeleteRevision} className="gap-1.5 text-red-600 border-red-200 hover:bg-red-50 shrink-0">
                    <Trash2 className="w-3.5 h-3.5" /> {t('recipes.form.deleteRevision')}
                  </Button>
                )}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-xs font-medium text-muted-foreground">{t('recipes.form.productName')} *</label><Input value={form.product_name} onChange={e => setForm({ ...form, product_name: e.target.value })} /></div>
              <div><label className="text-xs font-medium text-muted-foreground">{t('recipes.form.client')}</label><Combobox value={form.client} onValueChange={handleClientChange} options={clientOptions} placeholder={t('recipes.form.clientPlaceholder')} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div><label className="text-xs font-medium text-muted-foreground">{t('recipes.form.productCode')}</label><Input value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} /></div>
              <div><label className="text-xs font-medium text-muted-foreground">{t('recipes.form.priceWithTax')}</label><Input type="number" step="0.0001" value={form.price} onChange={e => setForm({ ...form, price: parseFloat(e.target.value) || 0 })} /></div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">{t('recipes.form.priceWithoutTax')}</label>
                <Input type="number" step="0.0001" value={calcPriceWithoutTax(form.price).toFixed(4)} readOnly tabIndex={-1} className="bg-muted/50" />
              </div>
              <div><label className="text-xs font-medium text-muted-foreground">{t('recipes.form.productDensity')}</label><Input type="number" step="0.001" value={form.density} onChange={e => {
    const raw = e.target.value;
    const parsed = parseFloat(raw);
    const newDensity = isNaN(parsed) ? 0 : parsed;
    setForm({ ...form, density: raw === '' ? '' : newDensity, raw_materials: form.raw_materials.map(m => ({ ...m, quantity_kg: 5000 * (newDensity || 1) * ((m.percentage || 0) / 100) })) });
  }} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-xs font-medium text-muted-foreground">{t('recipes.form.revision')}</label><Input value={displayRevisionLabel} readOnly tabIndex={-1} className="bg-muted/50" /></div>
              <div><label className="text-xs font-medium text-muted-foreground">{t('recipes.form.revisionDate')}</label><Input type="date" value={displayRevisionDate} readOnly tabIndex={-1} className="bg-muted/50" /></div>
            </div>

            <div className="flex items-center justify-between gap-3 p-4 border rounded-lg bg-muted/30">
              <div>
                <p className="text-sm font-medium inline-flex items-center gap-1.5">
                  {t('recipes.form.needsN2')}
                  {form.necessita_n2 && <Flame className="w-3.5 h-3.5 text-red-500" aria-hidden />}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">{t('recipes.form.needsN2Hint')}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-muted-foreground">{form.necessita_n2 ? t('common.yes') : t('common.no')}</span>
                <Switch
                  checked={Boolean(form.necessita_n2)}
                  onCheckedChange={(checked) => setForm({ ...form, necessita_n2: checked })}
                  aria-label={t('recipes.form.needsN2')}
                />
              </div>
            </div>

            {editing && (
              <div className="flex items-center justify-between gap-3 p-4 border rounded-lg bg-muted/30">
                <div>
                  <p className="text-sm font-medium">{t('recipes.form.newRevision')}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {isNewRevision
                      ? t('recipes.form.newRevisionPreview', { revision: formatRevisionLabel(nextRevNum), date: todayISO() })
                      : t('recipes.form.newRevisionHint')}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs text-muted-foreground">{isNewRevision ? t('common.yes') : t('common.no')}</span>
                  <Switch
                    checked={isNewRevision}
                    onCheckedChange={(checked) => { setIsNewRevision(checked); setPendingFdsFile(null); }}
                    aria-label={t('recipes.form.newRevision')}
                  />
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-semibold">{t('recipes.form.rawMaterials')}</h3>
                <Button variant="outline" size="sm" onClick={addMP}><Plus className="w-3 h-3 mr-1" /> {t('recipes.form.addMp')}</Button>
              </div>
              <p className="text-xs text-muted-foreground mb-2">{t('recipes.form.seqDragHint')}</p>
              <div className="border rounded-lg overflow-x-auto">
                <DragDropContext onDragEnd={handleMpDragEnd}>
                  <table className="w-full text-sm table-fixed">
                    <colgroup>
                      <col className="w-14" />
                      <col className="w-[9.5rem]" />
                      <col />
                      <col className="w-[4.75rem]" />
                      <col className="w-[4.75rem]" />
                      <col className="w-[5.5rem]" />
                      <col className="w-14" />
                    </colgroup>
                    <thead><tr className="bg-muted/50 text-xs font-semibold text-muted-foreground">
                      <th className="px-1 py-2 text-center">{t('recipes.form.seq')}</th>
                      <th className="px-2 py-2 text-left">{t('recipes.form.mpCode')}</th>
                      <th className="px-2 py-2 text-left">{t('recipes.form.mpName')}</th>
                      <th className="px-1 py-2 text-right leading-tight">{t('recipes.form.density')}</th>
                      <th className="px-1 py-2 text-right">{t('recipes.form.percentMass')}</th>
                      <th className="px-2 py-2 text-right">{t('recipes.form.quantityKg')}</th>
                      <th className="px-1 py-2"></th>
                    </tr></thead>
                    <Droppable droppableId="recipe-raw-materials">
                      {(dropProvided) => (
                        <tbody ref={dropProvided.innerRef} {...dropProvided.droppableProps}>
                          {form.raw_materials.map((m, idx) => (
                            <Draggable key={m._key} draggableId={m._key} index={idx}>
                              {(dragProvided, snapshot) => (
                                <tr
                                  ref={dragProvided.innerRef}
                                  {...dragProvided.draggableProps}
                                  className={`border-t bg-card ${snapshot.isDragging ? 'shadow-md ring-1 ring-primary/30' : ''}`}
                                  style={dragProvided.draggableProps.style}
                                >
                                  <td className="px-0.5 py-1 align-middle">
                                    <div className="flex items-center justify-center gap-0.5">
                                      <button
                                        type="button"
                                        className="p-1 rounded text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing"
                                        aria-label={t('recipes.form.seqReorder')}
                                        title={t('recipes.form.seqReorder')}
                                        {...dragProvided.dragHandleProps}
                                      >
                                        <GripVertical className="w-3.5 h-3.5" />
                                      </button>
                                      <span className="text-xs font-semibold text-muted-foreground tabular-nums min-w-[1.25rem] text-center">
                                        {t('recipes.view.seqOrdinal', { n: idx + 1 })}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="px-1.5 py-1 align-top relative overflow-visible">
                                    <Combobox
                                      value={m.mp_code}
                                      onValueChange={(v) => handleMpCodeChange(idx, v)}
                                      onSelect={(item) => handleMpCodeSelect(idx, item)}
                                      options={mpCodeOptions}
                                      placeholder={t('recipes.form.mpCodePlaceholder')}
                                      inputClassName="h-8 text-xs pr-8 w-full"
                                    />
                                  </td>
                                  <td className="px-1.5 py-1">
                                    <Input
                                      value={m.mp_name}
                                      onChange={e => updateMP(idx, 'mp_name', e.target.value)}
                                      className="h-8 text-xs w-full min-w-0"
                                      placeholder={t('recipes.form.mpNamePlaceholder')}
                                    />
                                  </td>
                                  <td className="px-1 py-1">
                                    <Input
                                      type="number"
                                      step="0.001"
                                      value={m.mp_density}
                                      onChange={e => updateMP(idx, 'mp_density', parseFloat(e.target.value) || 0)}
                                      className="h-8 text-xs text-right w-full px-1.5"
                                    />
                                  </td>
                                  <td className="px-1 py-1">
                                    <Input
                                      type="number"
                                      step="0.01"
                                      value={m.percentage}
                                      onChange={e => updateMP(idx, 'percentage', parseFloat(e.target.value) || 0)}
                                      className="h-8 text-xs text-right w-full px-1.5"
                                    />
                                  </td>
                                  <td className="px-1.5 py-1 text-right text-xs font-medium text-muted-foreground tabular-nums whitespace-nowrap">
                                    {calcQty(m.percentage || 0).toFixed(3)}
                                  </td>
                                  <td className="px-0.5 py-1 text-center">
                                    <div className="flex items-center justify-center gap-0.5">
                                      <MpControlePopover
                                        controlado={m.controlado}
                                        orgao={m.orgao_regulamentador}
                                        onChange={(controle) => updateMPControle(idx, controle)}
                                      />
                                      <button type="button" onClick={() => removeMP(idx)} className="p-1 hover:bg-muted rounded" aria-label={t('buttons.delete')}>
                                        <X className="w-3 h-3 text-red-400" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Draggable>
                          ))}
                          {dropProvided.placeholder}
                        </tbody>
                      )}
                    </Droppable>
                    <tbody>
                      <tr className="border-t bg-muted/50">
                        <td colSpan={4} className="px-3 py-2 text-xs font-bold" style={{ color: '#2575D1' }}>{t('common.totals').toUpperCase()}</td>
                        <td className="px-1 py-2 text-right text-xs font-bold tabular-nums" style={{ color: totalPct === 100 ? '#10B981' : '#EF4444' }}>{totalPct.toFixed(2)} %</td>
                        <td className="px-1.5 py-2 text-right text-xs font-bold tabular-nums" style={{ color: '#2575D1' }}>{totalKg.toFixed(3)} {t('common.units.kg')}</td>
                        <td></td>
                      </tr>
                    </tbody>
                  </table>
                </DragDropContext>
              </div>
            </div>

            {(() => {
              const fdsMode = (editing && !isNewRevision) ? 'edit' : 'create';
              const fdsRecipeId = fdsMode === 'edit' ? editing.id : null;
              const showFds = canManageFds || (fdsMode === 'edit' && form.fds_url && canViewFds);
              if (!showFds) return null;
              return (
                <div>
                  {isNewRevision && editing?.fds_url && (
                    <p className="text-xs text-muted-foreground mb-2">
                      {t('recipes.fds.carriesOverHint', { filename: editing.fds_filename || '' })}
                    </p>
                  )}
                  <RecipeFdsSection
                    recipeId={fdsRecipeId}
                    fdsUrl={fdsMode === 'edit' ? form.fds_url : null}
                    fdsFilename={fdsMode === 'edit' ? form.fds_filename : null}
                    fdsUploadedAt={fdsMode === 'edit' ? form.fds_uploaded_at : null}
                    canManage={canManageFds}
                    canRemove={canRemoveFds}
                    canView={canViewFds}
                    uploadedBy={user?.nome || user?.full_name || user?.id || ''}
                    onMetadataChange={handleFdsMetadataChange}
                    pendingFile={pendingFdsFile}
                    onPendingFileChange={setPendingFdsFile}
                    mode={fdsMode}
                  />
                </div>
              );
            })()}
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <Button variant="outline" onClick={() => setShowForm(false)} disabled={saving}>{t('buttons.cancel')}</Button>
            <Button onClick={save} disabled={saving} style={{ background: '#2575D1' }} className="text-white">
              {saving
                ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> {t('common.saving')}</>
                : editing
                  ? (isNewRevision ? t('recipes.form.saveNewRevision') : t('recipes.form.saveChanges'))
                  : t('recipes.form.register')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* View Dialog */}
      <Dialog open={showView} onOpenChange={setShowView}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="inline-flex items-center gap-1.5 flex-wrap">
              🧪 {viewing?.product_name}
              {viewing?.necessita_n2 && (
                <Flame className="w-4 h-4 text-red-500" title={t('recipes.table.needsN2')} aria-label={t('recipes.table.needsN2')} />
              )}
              {viewing && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300">
                  {formatRevisionLabel(getRevisionNumber(viewing))}
                </span>
              )}
            </DialogTitle>
          </DialogHeader>
          {viewing && viewRevisions.length > 0 && (
            <div className="max-w-xs">
              <label className="text-xs font-medium text-muted-foreground">{t('recipes.form.revisionSelect')}</label>
              <Select
                value={viewing.id}
                onValueChange={(id) => {
                  const target = recipes.find((r) => r.id === id);
                  if (target) loadViewRevision(target);
                }}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {viewRevisions.map((rev) => (
                    <SelectItem key={rev.id} value={rev.id}>
                      {formatRevisionLabel(getRevisionNumber(rev))} · {rev.revision_date ? fmtDate(rev.revision_date) : t('common.notAvailable')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {viewing && (
            <ViewRecipeBody
              viewing={viewing}
              calcCapacidade={calcCapacidade}
              generateRecipePDF={generateRecipePDF}
              onClose={() => setShowView(false)}
              canViewFds={canViewFds}
              hideMpNames={hideMpNames}
              onToggleHideMpNames={() => setHideMpNames((prev) => !prev)}
            />
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!renewTarget}
        onOpenChange={(open) => { if (!open) setRenewTarget(null); }}
        title={t('common.revisionExpiry.confirmRecipe.title')}
        message={t('common.revisionExpiry.confirmRecipe.message')}
        onConfirm={confirmRenewRevision}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
        title={t('recipes.deleteConfirm.title')}
        message={t('recipes.deleteConfirm.message')}
        onConfirm={confirmDelete}
        confirmLabel={t('buttons.delete')}
        confirmColor="#DC2626"
      />

      <ConfirmDialog
        open={!!deleteRevisionTarget}
        onOpenChange={(open) => { if (!open) setDeleteRevisionTarget(null); }}
        title={t('recipes.deleteRevisionConfirm.title')}
        message={t('recipes.deleteRevisionConfirm.message', {
          revision: deleteRevisionTarget ? formatRevisionLabel(getRevisionNumber(deleteRevisionTarget)) : '',
        })}
        onConfirm={confirmDeleteRevision}
        confirmLabel={t('recipes.form.deleteRevision')}
        confirmColor="#DC2626"
      />
    </div>
  );
}
