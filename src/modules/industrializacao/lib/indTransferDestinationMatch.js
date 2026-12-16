const parseArr = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const norm = (value) => String(value || '').trim().toLowerCase();

const dayOf = (value) => {
  const raw = String(value || '').trim();
  return raw.length >= 10 ? raw.slice(0, 10) : '';
};

const plateOf = (row) =>
  String(row?.container_number || row?.placa || '').trim();

const barrilOf = (row) =>
  String(row?.barril_number || row?.barril || '').trim();

const productOf = (row) =>
  String(row?.product || row?.produto_nome || '').trim();

const opOf = (row) =>
  String(row?.op_number || row?.numero_op || '').trim();

export function isIndustrialTransferDestination(dest, transfer) {
  const type = dest?.type || dest?.tipo || transfer?.destination_type || 'Transbordo';
  return !norm(type).startsWith('expedi');
}

function barrelsCompatible(destBarril, containerBarril) {
  const left = norm(destBarril);
  const right = norm(containerBarril);
  if (!left || !right) return true;
  return left === right;
}

function productsCompatible(container, transfer) {
  const left = norm(productOf(container));
  const right = norm(transfer?.product || transfer?.produto_nome);
  if (!left || !right) return true;
  return left === right;
}

/**
 * Um destino já está materializado quando existe vasilhame da mesma placa
 * com o código do transbordo, ou quando a unidade física ainda estava no
 * pátio / saiu depois da data do transbordo.
 * Barril divergente só é aceito quando o OP do vasilhame é o próprio registro,
 * porque o barril do destino histórico às vezes foi corrigido depois.
 */
export function containerCoversTransferDestination(container, dest, transfer) {
  if (!container || !dest || !transfer) return false;
  const placa = String(dest.placa || dest.plate || dest.container_number || '').trim();
  if (!placa || norm(plateOf(container)) !== norm(placa)) return false;
  if (!productsCompatible(container, transfer)) return false;

  const code = String(transfer.transfer_number || transfer.codigo_transbordo || '').trim();
  if (code && opOf(container) === code) return true;

  if (!barrelsCompatible(dest.barril || dest.barril_number, barrilOf(container))) {
    return false;
  }

  const transferDay =
    dayOf(transfer.date || transfer.data) ||
    dayOf(transfer.created_date || transfer.created_at);
  const createdDay = dayOf(container.created_date || container.created_at);
  const departedDay = dayOf(container.departure_date || container.data_saida);

  if (transferDay && createdDay && createdDay >= transferDay) return true;
  if (String(container.status || '') === 'No Pátio') return true;
  if (transferDay && departedDay && departedDay >= transferDay) return true;
  return false;
}

export function findMissingTransferDestinations(transfers = [], containers = []) {
  const missing = [];
  for (const transfer of transfers || []) {
    if (!transfer) continue;
    if (String(transfer.validacao || '').trim().toUpperCase() === 'PENDENTE') continue;
    if (
      transfer.origem_modulo &&
      String(transfer.origem_modulo).toUpperCase() !== 'INDUSTRIALIZACAO'
    ) {
      continue;
    }

    const dests = parseArr(transfer.destinations || transfer.destinos);
    for (const dest of dests) {
      if (!isIndustrialTransferDestination(dest, transfer)) continue;
      const placa = String(dest?.placa || dest?.plate || dest?.container_number || '').trim();
      const volume = parseFloat(dest?.volume) || 0;
      if (!placa || volume <= 0) continue;
      const covered = (containers || []).some((container) =>
        containerCoversTransferDestination(container, dest, transfer)
      );
      if (!covered) missing.push({ transfer, dest });
    }
  }
  return missing;
}
