import { parseArr } from '@industrializacao/lib/containerOrigins';

/** Limite operacional das listas de Industrialização (histórico completo). */
export const IND_OPERATIONAL_LIST_LIMIT = 5000;

const toDay = (v) => {
  if (!v) return null;
  const s = String(v);
  return s.length >= 10 ? s.slice(0, 10) : s;
};

const plateKey = (placa, barril) =>
  `${String(placa || '').trim().toLowerCase()}||${String(barril || '').trim().toLowerCase()}`;

const norm = (v) => String(v || '').trim().toLowerCase();

const dayNumber = (day) => {
  if (!day) return null;
  const t = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(t) ? t / 86400000 : null;
};

/**
 * Família de código histórico desambiguado.
 * TB10-2 pertence à família TB10; TB100 permanece TB100.
 */
export function transferCodeFamily(code) {
  const raw = String(code || '').trim().toUpperCase();
  const match = /^(TB\d+)(?:-\d+)?$/.exec(raw);
  return match ? match[1] : raw;
}

export function isSameTransferFamily(a, b) {
  const left = String(a || '').trim().toUpperCase();
  const right = String(b || '').trim().toUpperCase();
  if (!left || !right) return false;
  if (left === right) return true;
  const family = transferCodeFamily(left);
  return Boolean(family) && family === transferCodeFamily(right) && /^TB\d+$/.test(family);
}

function destPlate(dest) {
  return dest?.placa || dest?.plate || dest?.container_number || '';
}

function destBarril(dest) {
  return dest?.barril || dest?.barril_number || '';
}

export function isTransbordoDestination(dest, transfer) {
  const type = dest?.type || dest?.tipo || transfer?.destination_type || 'Transbordo';
  return !norm(type).startsWith('expedi');
}

function isTransbordoDest(dest, transfer) {
  return isTransbordoDestination(dest, transfer);
}

function productMatches(container, transfer) {
  const left = norm(container?.product || container?.produto_nome);
  const right = norm(transfer?.product || transfer?.produto_nome);
  if (!left || !right) return true;
  return left === right;
}

/**
 * Lookup O(1) amortizado por container — evita varrer todos os transbordos a cada linha da tabela.
 * Destinos históricos com código desambiguado (TB10-2) são ligados pela placa/data,
 * mesmo quando o vasilhame ainda guarda o código antigo TB10.
 */
export function createTransferRelationLookup(transfers = []) {
  const byTransferNumber = new Map();
  const byOriginContainerId = new Map();
  /** @type {Map<string, Array<{ transfer: object, trDay: string|null }>>} */
  const destByPlateKey = new Map();

  for (const tr of transfers) {
    const num = tr?.transfer_number;
    if (num) byTransferNumber.set(String(num), tr);

    for (const o of parseArr(tr.origins)) {
      if (o?.container_id) {
        byOriginContainerId.set(o.container_id, tr);
      }
    }

    const trDay = toDay(tr.date) || toDay(tr.created_date);
    for (const d of parseArr(tr.destinations)) {
      if (!isTransbordoDest(d, tr)) continue;
      const key = plateKey(destPlate(d), destBarril(d));
      if (key === '||') continue;
      const bucket = destByPlateKey.get(key) || [];
      bucket.push({ transfer: tr, trDay });
      destByPlateKey.set(key, bucket);
    }
  }

  const matchDestination = (container) => {
    const cn = String(container?.container_number || container?.placa || '').trim();
    if (!cn) return null;
    const key = plateKey(cn, container?.barril_number || container?.barril);
    const candidates = destByPlateKey.get(key);
    if (!candidates?.length) return null;

    const createdDay = toDay(container.created_date) || toDay(container.created_at);
    const departedDay = toDay(container.departure_date) || toDay(container.data_saida);
    const createdNum = dayNumber(createdDay);
    const op = String(container.op_number || container.numero_op || '').trim();

    const inDateWindow = ({ transfer, trDay }, maxDays) => {
      if (!productMatches(container, transfer)) return false;
      if (departedDay && trDay && trDay > departedDay) return false;
      if (createdNum != null && trDay) {
        const trNum = dayNumber(trDay);
        if (trNum != null && Math.abs(trNum - createdNum) > maxDays) return false;
      }
      return true;
    };

    let pool = candidates.filter((item) => inDateWindow(item, 2));

    if (op) {
      const familyPool = pool.filter(({ transfer }) =>
        isSameTransferFamily(op, transfer.transfer_number)
      );
      if (familyPool.length) {
        pool = familyPool;
      } else {
        // Código antigo (TB10) de um destino desambiguado (TB10-2):
        // a placa do destino prevalece mesmo se as datas divergirem.
        pool = candidates.filter(
          ({ transfer }) =>
            productMatches(container, transfer) &&
            isSameTransferFamily(op, transfer.transfer_number)
        );
      }
    }

    if (!pool.length) return null;

    pool.sort((a, b) => {
      if (createdNum == null) return 0;
      const da = dayNumber(a.trDay);
      const db = dayNumber(b.trDay);
      const sa = da == null ? Number.POSITIVE_INFINITY : Math.abs(da - createdNum);
      const sb = db == null ? Number.POSITIVE_INFINITY : Math.abs(db - createdNum);
      return sa - sb;
    });

    return { transfer: pool[0].transfer, role: 'destino' };
  };

  return (container) => {
    if (!container) return null;

    const destRel = matchDestination(container);
    if (destRel) return destRel;

    const op = container.op_number || container.numero_op;
    if (op) {
      const exact = byTransferNumber.get(String(op));
      if (exact) return { transfer: exact, role: 'destino' };
    }

    const originTr = byOriginContainerId.get(container.id);
    if (originTr) return { transfer: originTr, role: 'origem' };

    return null;
  };
}

/** Código exibido na lista: destino de transbordo usa o registro vigente (ex.: TB10-2). */
export function resolveContainerDisplayOp(container, transferRel) {
  if (transferRel?.role === 'destino' && transferRel.transfer?.transfer_number) {
    return String(transferRel.transfer.transfer_number);
  }
  return String(container?.op_number || container?.numero_op || '').trim();
}

/** Vasilhames criados/atualizados como destino de um transbordo específico. */
export function containersOfTransferDestination(containers, transfer, transfers = []) {
  if (!transfer) return [];
  const lookup = createTransferRelationLookup(
    transfers.length ? transfers : [transfer]
  );
  const code = String(transfer.transfer_number || '').trim();
  return (containers || []).filter((c) => {
    if (code && String(c.op_number || c.numero_op || '').trim() === code) return true;
    const rel = lookup(c);
    return rel?.role === 'destino' && String(rel.transfer?.id) === String(transfer.id);
  });
}
