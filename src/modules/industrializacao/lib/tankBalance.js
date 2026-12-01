/**
 * Saldo físico de uma tanka + origens (estoque MP ou produções).
 *
 * Prioridade do volume:
 * 1) Produções (containers com OP) do produto vigente
 * 2) Estoque MP do produto vigente — prevalece sobre Container sync inflado
 * 3) Containers sync (sem OP), só se não houver estoque MP
 */
import { normProdutoKey } from '@transbordo/lib/cadastroProdutosCentral';

const parseArr = (val) => {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  try {
    const parsed = typeof val === 'string' ? JSON.parse(val) : val;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const normTankName = (value) =>
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();

function isTankType(type) {
  return String(type || '')
    .toLowerCase()
    .includes('tank');
}

function isNoPatio(status) {
  return (
    String(status || '')
      .trim()
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') === 'NO PATIO'
  );
}

function toTime(value) {
  const t = new Date(value || 0).getTime();
  return Number.isFinite(t) ? t : 0;
}

/**
 * @returns {{
 *   volume: number,
 *   product: string,
 *   lot: string,
 *   products: string[],
 *   source: 'production'|'stock'|'container'|null,
 *   origins: Array<{
 *     type: 'stock'|'production',
 *     label: string,
 *     entry_id?: string,
 *     op_number?: string,
 *     lot: string,
 *     product: string,
 *     volume: number,
 *     date?: string|null,
 *   }>,
 * }}
 */
export function buildTankBalance(
  tankName,
  stockEntries = [],
  containers = [],
  containerOrigins = [],
) {
  const tankKey = normTankName(tankName);
  if (!tankKey) {
    return {
      volume: 0,
      product: '',
      lot: '',
      products: [],
      source: null,
      origins: [],
    };
  }

  const tankContainers = (containers || []).filter(
    (c) =>
      isTankType(c.type) &&
      isNoPatio(c.status) &&
      normTankName(c.container_number) === tankKey,
  );

  /** @type {Array<{type:'stock', entry_id:string, lot:string, product:string, volume:number, date:string|null, label:string}>} */
  const stockOrigins = [];
  (stockEntries || []).forEach((s) => {
    // Sem saldo no estoque MP → não compõe a tanka (ex.: E519 esgotado).
    const balance = Number(s.current_stock);
    if (Number.isFinite(balance) && balance <= 0.001) return;

    const product = String(s.mp_name || '').trim();
    const lot = String(s.lot || '').trim();
    const entryId = String(s.entry_id || '').trim();
    const date = s.created_date || s.entry_date || null;
    const entries = parseArr(s.tank_entries);
    // Considera tank_entries mesmo se tank_storage estiver inconsistente.
    if (entries.length) {
      entries.forEach((te) => {
        if (normTankName(te.tank_name) !== tankKey) return;
        const volume = Number(te.volume) || 0;
        if (!(volume > 0)) return;
        stockOrigins.push({
          type: 'stock',
          entry_id: entryId,
          lot,
          product,
          volume,
          date,
          label: entryId || lot || product || '—',
        });
      });
      return;
    }
    if (!s?.tank_storage) return;
    if (normTankName(s.tank_name) === tankKey) {
      const volume = Number(s.tank_volume) || 0;
      if (!(volume > 0)) return;
      stockOrigins.push({
        type: 'stock',
        entry_id: entryId,
        lot,
        product,
        volume,
        date,
        label: entryId || lot || product || '—',
      });
    }
  });

  const originsByContainer = new Map();
  (containerOrigins || []).forEach((o) => {
    const cid = o?.container_id;
    if (!cid) return;
    if (!originsByContainer.has(cid)) originsByContainer.set(cid, []);
    originsByContainer.get(cid).push(o);
  });

  /** @type {Array<{type:'production', op_number:string, lot:string, product:string, volume:number, date:string|null, label:string, container_id:string}>} */
  const productionOrigins = [];
  /** Containers sync (sem OP) — só fallback. */
  const syncContainers = [];

  tankContainers.forEach((c) => {
    const volume = Number(c.volume) || 0;
    if (!(volume > 0)) return;
    const product = String(c.product || '').trim();
    const lot = String(c.lot || '').trim();
    const op = String(c.op_number || '').trim();
    const date = c.created_date || c.created_at || null;
    const linked = originsByContainer.get(c.id) || [];

    if (op || linked.some((o) => o.op_number || o.production_id)) {
      if (linked.length > 0) {
        linked.forEach((o) => {
          const ov = Number(o.volume) || 0;
          if (!(ov > 0)) return;
          const oOp = String(o.op_number || op || '').trim();
          productionOrigins.push({
            type: 'production',
            op_number: oOp,
            lot: String(o.lot || lot || '').trim(),
            product,
            volume: ov,
            date: o.created_date || date,
            label: oOp || String(o.lot || lot || '—'),
            container_id: c.id,
          });
        });
      } else {
        productionOrigins.push({
          type: 'production',
          op_number: op,
          lot,
          product,
          volume,
          date,
          label: op || lot || product || '—',
          container_id: c.id,
        });
      }
      return;
    }

    syncContainers.push({
      product,
      lot,
      volume,
      date,
      id: c.id,
    });
  });

  const pickLatestProduct = (rows) => {
    let best = null;
    let bestDate = -1;
    rows.forEach((row) => {
      const d = toTime(row.date);
      if (d >= bestDate && row.product) {
        bestDate = d;
        best = row.product;
      }
    });
    return best || '';
  };

  // 1) Produção (PA com OP) — ex.: ACE 75
  if (productionOrigins.length > 0) {
    const product = pickLatestProduct(productionOrigins);
    const productKey = normProdutoKey(product);
    const origins = productionOrigins.filter(
      (o) => !productKey || normProdutoKey(o.product) === productKey,
    );
    const volume = origins.reduce((s, o) => s + (Number(o.volume) || 0), 0);
    const latest = origins.reduce(
      (acc, o) => (toTime(o.date) >= toTime(acc?.date) ? o : acc),
      origins[0],
    );
    return {
      volume,
      product,
      lot: latest?.lot || '',
      products: product ? [product] : [],
      source: 'production',
      origins,
    };
  }

  // 2) Estoque MP — ex.: glacial E732 + E730 (ignora Container sync inflado)
  if (stockOrigins.length > 0) {
    const product = pickLatestProduct(stockOrigins);
    const productKey = normProdutoKey(product);
    const origins = stockOrigins.filter(
      (o) => !productKey || normProdutoKey(o.product) === productKey,
    );
    const volume = origins.reduce((s, o) => s + (Number(o.volume) || 0), 0);
    const latest = origins.reduce(
      (acc, o) => (toTime(o.date) >= toTime(acc?.date) ? o : acc),
      origins[0],
    );
    return {
      volume,
      product,
      lot: latest?.lot || '',
      products: product ? [product] : [],
      source: 'stock',
      origins,
    };
  }

  // 3) Fallback: containers sync sem OP
  if (syncContainers.length > 0) {
    const product = pickLatestProduct(syncContainers);
    const productKey = normProdutoKey(product);
    const matched = syncContainers.filter(
      (o) => !productKey || normProdutoKey(o.product) === productKey,
    );
    const volume = matched.reduce((s, o) => s + (Number(o.volume) || 0), 0);
    const latest = matched.reduce(
      (acc, o) => (toTime(o.date) >= toTime(acc?.date) ? o : acc),
      matched[0],
    );
    return {
      volume,
      product,
      lot: latest?.lot || '',
      products: product ? [product] : [],
      source: 'container',
      origins: matched.map((o) => ({
        type: 'production',
        op_number: '',
        lot: o.lot,
        product: o.product,
        volume: o.volume,
        date: o.date,
        label: o.lot || o.product || '—',
      })),
    };
  }

  return {
    volume: 0,
    product: '',
    lot: '',
    products: [],
    source: null,
    origins: [],
  };
}
