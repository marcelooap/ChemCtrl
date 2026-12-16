import { parseArr } from '@industrializacao/lib/containerOrigins';
import {
  containerCoversTransferDestination,
  findMissingTransferDestinations,
} from '@industrializacao/lib/indTransferDestinationMatch';
import { chemflowSupabase } from '@/services/supabase/chemflow';
import { VASILHAMES_TABLE, VASILHAME_ORIGEM } from '@shared/services/vasilhamesMappers';

export {
  containerCoversTransferDestination,
  findMissingTransferDestinations,
} from '@industrializacao/lib/indTransferDestinationMatch';

const COVERAGE_SELECT =
  'id,placa,barril,numero_op,status,origem,validacao,created_at,data_saida,produto_nome';

const dayOf = (value) => {
  const raw = String(value || '').trim();
  return raw.length >= 10 ? raw.slice(0, 10) : '';
};

function originSlicesForDestination(transfer, destVolume, containersById) {
  const origins = parseArr(transfer?.origins || transfer?.origens);
  const totalUsed = origins.reduce(
    (sum, origin) => sum + (parseFloat(origin?.volume_used) || 0),
    0
  );
  if (!origins.length || totalUsed <= 0) {
    const first = origins[0] || {};
    const source = first.container_id ? containersById.get(first.container_id) : null;
    return [
      {
        production_id: source?.production_id || null,
        op_number: source?.op_number || first.op_number || null,
        lot: first.lot || source?.lot || null,
        volume: destVolume,
        initial_volume: destVolume,
      },
    ];
  }

  return origins
    .map((origin) => {
      const used = parseFloat(origin?.volume_used) || 0;
      if (used <= 0) return null;
      const source = origin.container_id ? containersById.get(origin.container_id) : null;
      const volume = destVolume * (used / totalUsed);
      return {
        production_id: source?.production_id || null,
        op_number: source?.op_number || origin.op_number || null,
        lot: origin.lot || source?.lot || null,
        volume,
        initial_volume: volume,
      };
    })
    .filter(Boolean);
}

async function loadCoverageContainers(fallback = []) {
  if (!chemflowSupabase) return fallback;
  const { data, error } = await chemflowSupabase
    .from(VASILHAMES_TABLE)
    .select(COVERAGE_SELECT)
    .eq('origem', VASILHAME_ORIGEM.INDUSTRIALIZACAO)
    .limit(5000);
  if (error) {
    console.warn('[indTransferDest] cobertura indisponível:', error.message);
    return fallback;
  }
  return data || fallback;
}

function destinationPayload(transfer, dest, slices, operatorName) {
  const transferDay =
    dayOf(transfer.date || transfer.data) ||
    dayOf(transfer.created_date || transfer.created_at);
  const lot =
    slices.find((slice) => String(slice.lot || '').trim())?.lot ||
    parseArr(transfer.origins || transfer.origens)[0]?.lot ||
    '';
  const productionId =
    slices.find((slice) => slice.production_id)?.production_id || '';
  const volume = parseFloat(dest.volume) || 0;
  const tare = parseFloat(dest.tare) || 0;
  const net = parseFloat(dest.net_weight ?? dest.mass) || 0;
  const gross = parseFloat(dest.gross_weight) || net + tare;

  return {
    production_id: productionId,
    op_number: transfer.transfer_number || transfer.codigo_transbordo || '',
    container_number: dest.placa || dest.container_number || '',
    barril_number: dest.barril || dest.barril_number || '',
    product: transfer.product || transfer.produto_nome || '',
    client: transfer.client || transfer.cliente_nome || '',
    lot,
    type: dest.packaging_type || dest.tipo_embalagem || '',
    volume,
    tare,
    net_weight: net,
    gross_weight: gross,
    seals: dest.seals || dest.lacres || '',
    sling: dest.sling || dest.eslinga || '',
    gps: dest.gps || '',
    min_test_date: dest.min_test_date || dest.menor_teste || '',
    operator: operatorName || transfer.operator || '',
    status: 'No Pátio',
    is_fractional: false,
    tipo_origem_cadastro: 'transbordo',
    validacao: 'VALIDADO',
    ...(transferDay ? { created_date: `${transferDay}T12:00:00.000Z` } : {}),
  };
}

/**
 * Recria vasilhames de destino que o transbordo registrou e que nunca
 * entraram no controle de Vasilhames. Idempotente: um destino coberto
 * não gera outra linha.
 */
export async function reconcileMissingIndTransferDestinations({
  transfers = [],
  containers = [],
  entities,
  operatorName = '',
} = {}) {
  if (!entities?.Container?.create) {
    return { created: 0, failed: 0 };
  }

  const coverage = await loadCoverageContainers(containers);
  const missing = findMissingTransferDestinations(transfers, coverage);
  if (!missing.length) return { created: 0, failed: 0 };

  const containersById = new Map();
  for (const container of containers || []) {
    if (container?.id) containersById.set(container.id, container);
  }

  const createdRows = [];
  let failed = 0;

  for (const { transfer, dest } of missing) {
    const already = [...coverage, ...createdRows].some((container) =>
      containerCoversTransferDestination(container, dest, transfer)
    );
    if (already) continue;

    const destVolume = parseFloat(dest.volume) || 0;
    const slices = originSlicesForDestination(transfer, destVolume, containersById);
    const payload = destinationPayload(transfer, dest, slices, operatorName);

    try {
      let created;
      try {
        created = await entities.Container.create(payload);
      } catch (createError) {
        if (!payload.created_date) throw createError;
        const { created_date: _ignored, ...withoutDate } = payload;
        created = await entities.Container.create(withoutDate);
      }
      if (!created?.id) {
        failed += 1;
        continue;
      }
      createdRows.push({
        ...created,
        placa: created.container_number || created.placa,
        barril: created.barril_number || created.barril,
        numero_op: created.op_number || created.numero_op,
        produto_nome: created.product || created.produto_nome,
        created_at: created.created_date || created.created_at,
        data_saida: created.departure_date || created.data_saida,
      });
      if (entities.ContainerOrigin?.create) {
        const { createOriginsFromSlices } = await import(
          '@industrializacao/lib/containerOrigins'
        );
        await createOriginsFromSlices(entities, created.id, slices, operatorName);
      }
    } catch (error) {
      failed += 1;
      console.error(
        '[indTransferDest] falha ao recriar destino',
        transfer?.transfer_number,
        dest?.placa,
        error?.message || error
      );
    }
  }

  return { created: createdRows.length, failed };
}
