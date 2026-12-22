import { calcPackagingQty } from '@industrializacao/lib/stockUtils';
import { normProdutoKey } from '@transbordo/lib/cadastroProdutosCentral';

export const CONFERENCE_TOLERANCE = 0.01;

/** Aceita número ou texto com vírgula decimal (ex.: "12,5" ou "1.234,5"). */
export function parseLocaleNumber(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (raw == null) return null;
  const trimmed = String(raw).trim().replace(/\s/g, '');
  if (!trimmed || trimmed === ',' || trimmed === '.') return null;
  const normalized = trimmed.includes(',')
    ? trimmed.replace(/\./g, '').replace(',', '.')
    : trimmed;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

export function round3(n) {
  return Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
}

export function createEmptyMpItem() {
  return {
    mp_name: '',
    mp_code: '',
    client: '',
    lot: '',
    nota_fiscal: '',
    supplier: '',
    unit: 'kg',
    unit_price: '',
    entry_date: new Date().toISOString().split('T')[0],
    manufacture_date: '',
    expiry_date: '',
    initial_stock: '',
    current_stock: '',
    density: '',
    observations: '',
    tank_storage: false,
    tank_entries: [],
    packaging_type: '',
    packaging_capacity: '',
    packaging_quantity: 0,
    status_wms: false,
  };
}

export function parseJsonArray(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') {
    try {
      return JSON.parse(v);
    } catch {
      return [];
    }
  }
  return [];
}

function pendingTankVolume(tankName, pendingItems, productKey = '') {
  let volume = 0;
  (pendingItems || []).forEach((s) => {
    const balance = Number(s.current_stock);
    if (Number.isFinite(balance) && balance <= 0.001) return;
    if (!s.tank_storage) return;
    if (productKey && normProdutoKey(s.mp_name) !== productKey) return;
    parseJsonArray(s.tank_entries).forEach((te) => {
      if (sameTankName(te.tank_name, tankName) && te.volume) {
        volume += parseLocaleNumber(te.volume) || 0;
      }
    });
  });
  return volume;
}

function normTankName(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

function sameTankName(a, b) {
  const left = normTankName(a);
  const right = normTankName(b);
  return Boolean(left && right && left === right);
}

function sumStockTankVolume(tankName, stockEntries, excludeStockId, productKey = '') {
  let volume = 0;
  (stockEntries || []).forEach((s) => {
    if (excludeStockId && s.id === excludeStockId) return;
    const balance = Number(s.current_stock);
    if (Number.isFinite(balance) && balance <= 0.001) return;
    if (!s.tank_storage) return;
    if (productKey && normProdutoKey(s.mp_name) !== productKey) return;
    const entries = parseJsonArray(s.tank_entries);
    if (entries.length) {
      entries.forEach((te) => {
        if (sameTankName(te.tank_name, tankName) && te.volume) {
          volume += Number(te.volume) || 0;
        }
      });
    } else if (sameTankName(s.tank_name, tankName) && s.tank_volume) {
      volume += Number(s.tank_volume) || 0;
    }
  });
  return volume;
}

/**
 * Volume atual da tanka.
 * Com `productName` (formulário MP): soma só o estoque do mesmo produto —
 * não mistura PA/outro MP (ex.: ACE 75 com glacial).
 * Sem produto: usa containers No Pátio do produto vigente (regra Tankagem).
 */
export function computeTankCurrentVolume(
  tankName,
  stockEntries,
  containers,
  excludeStockId,
  pendingItems = [],
  productName = '',
) {
  if (!tankName) return 0;

  const productKey = normProdutoKey(productName);
  const extra = pendingTankVolume(tankName, pendingItems, productKey);

  // Formulário de estoque MP: a fonte de verdade é o próprio estoque do produto.
  if (productKey) {
    return round3(sumStockTankVolume(tankName, stockEntries, excludeStockId, productKey) + extra);
  }

  const tankContainers = (containers || []).filter((c) => {
    const isTank = (c.type || '').toLowerCase().includes('tank');
    const status = String(c.status || '')
      .trim()
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return (
      isTank &&
      status === 'NO PATIO' &&
      sameTankName(c.container_number, tankName)
    );
  });

  if (tankContainers.length > 0) {
    let latestDate = 0;
    let latestProduct = '';
    tankContainers.forEach((c) => {
      const d = new Date(c.created_date || 0).getTime();
      if (d > latestDate) {
        latestDate = d;
        latestProduct = c.product || latestProduct;
      }
    });
    const latestKey = normProdutoKey(latestProduct);
    const volume = tankContainers.reduce((sum, c) => {
      if (!(c.volume > 0)) return sum;
      if (latestKey && normProdutoKey(c.product) !== latestKey) return sum;
      return sum + (Number(c.volume) || 0);
    }, 0);
    return round3(volume + extra);
  }

  return round3(sumStockTankVolume(tankName, stockEntries, excludeStockId) + extra);
}

export function buildMpStockPayload(form, { isEditing } = {}) {
  const initialStock = parseFloat(form.initial_stock) || 0;
  const packagingCapacity = parseFloat(form.packaging_capacity) || 0;
  const stockForPackaging = isEditing ? (parseFloat(form.current_stock) || 0) : initialStock;
  return {
    ...form,
    nota_fiscal: (form.nota_fiscal || '').trim(),
    unit_price: parseFloat(form.unit_price) || 0,
    initial_stock: initialStock,
    current_stock: isEditing ? (parseFloat(form.current_stock) || 0) : initialStock,
    density: parseLocaleNumber(form.density) || 0,
    entry_date: form.entry_date || null,
    packaging_capacity: packagingCapacity,
    packaging_quantity: calcPackagingQty(stockForPackaging, packagingCapacity),
    status_wms: isEditing ? !!form.status_wms : false,
    tank_entries: form.tank_storage
      ? (form.tank_entries || []).filter((te) => te.tank_name).map((te) => {
          const volume = parseLocaleNumber(te.volume) || 0;
          const density = parseLocaleNumber(form.density);
          return {
            tank_name: te.tank_name,
            volume,
            mass: density ? round3(density * volume) : (parseLocaleNumber(te.mass) || 0),
          };
        })
      : [],
  };
}

export function getTankConference(form) {
  const usesVolume = (form.unit || '').toLowerCase() === 'l';
  const conferenceUnit = usesVolume ? 'L' : 'kg';
  const initialStockQty = parseFloat(form.initial_stock) || 0;
  const tankConferenceTotal = (form.tank_entries || []).reduce((sum, entry) => {
    if (usesVolume) return sum + (parseLocaleNumber(entry.volume) || 0);
    return sum + (parseLocaleNumber(entry.mass) || 0);
  }, 0);
  const tankConferenceDiff = tankConferenceTotal - initialStockQty;
  const tankConferenceStatus =
    Math.abs(tankConferenceDiff) <= CONFERENCE_TOLERANCE
      ? 'match'
      : tankConferenceDiff > 0
        ? 'over'
        : 'under';
  return {
    usesVolume,
    conferenceUnit,
    initialStockQty,
    tankConferenceTotal,
    tankConferenceDiff,
    tankConferenceStatus,
  };
}

export function validateMpStockForm(form, { t, fmtNumber, index } = {}) {
  const at = index != null ? { index } : null;
  if (!form.mp_name) {
    return {
      title: at
        ? t('rawMaterialStock.messages.mpRequiredAt', at)
        : t('rawMaterialStock.messages.mpRequired'),
    };
  }

  const unit = String(form.unit || '').trim().toLowerCase();
  const needsDensity = unit === 'l' || unit === 'gal';
  const density = parseLocaleNumber(form.density) || 0;
  if (needsDensity && !(density > 0)) {
    return {
      title: at
        ? t('rawMaterialStock.messages.densityRequiredAt', at)
        : t('rawMaterialStock.messages.densityRequired'),
    };
  }
  if (density > 0 && (density < 0.1 || density > 20)) {
    return {
      title: at
        ? t('rawMaterialStock.messages.densityInvalidAt', at)
        : t('rawMaterialStock.messages.densityInvalid'),
    };
  }

  if (!form.tank_storage) return null;

  const data = buildMpStockPayload(form, { isEditing: false });
  const { usesVolume, conferenceUnit, initialStockQty } = getTankConference(form);
  const allocated = (data.tank_entries || []).reduce((sum, entry) => {
    if (usesVolume) return sum + (entry.volume || 0);
    return sum + (entry.mass || 0);
  }, 0);

  if (allocated - initialStockQty <= CONFERENCE_TOLERANCE) return null;

  return {
    title: at
      ? t('rawMaterialStock.messages.tankConferenceExceededAt', at)
      : t('rawMaterialStock.messages.tankConferenceExceeded'),
    description: t('rawMaterialStock.messages.tankConferenceExceededDetail', {
      allocated: fmtNumber(allocated),
      initialStock: fmtNumber(initialStockQty),
      unit: conferenceUnit,
    }),
  };
}
