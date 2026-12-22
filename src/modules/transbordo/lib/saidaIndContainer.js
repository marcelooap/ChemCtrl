import {
  getContainerPackageQty,
  isUnitPackagingType,
  formatAggregatedContainerLabel,
} from "@industrializacao/lib/packagingTypes";
import {
  calcSaidaQuantidadeTotal,
  TIPO_IND_VASILHAME,
} from "@transbordo/lib/saidaOrigem";
import { replacePlacaQuantidade } from "@transbordo/lib/tiposEmbalagem";
import {
  alignSaidaItemVolumeToVasilhame,
  refreshSaidaItemMassaFromVasilhame,
} from "@transbordo/lib/vasilhameComposicao";
import { containerAsVolumeSource } from "@transbordo/lib/containerVolumeSource";
import { entities } from "@transbordo/services/entities";
import {
  checklistItemContainerId,
  parseStoredChecklist,
  patchChecklistItemFromSaidaLinha,
  resolveChecklistPlacaBarril,
  withChecklistTanqueIdentificacao,
} from "@painel/lib/carregamentoChecklistConfig";
import { invalidateChemflowSaidasCache } from "@industrializacao/lib/chemflowSaidasCache";

export { containerAsVolumeSource } from "@transbordo/lib/containerVolumeSource";

function parseDensidade(value) {
  return parseFloat(String(value || "0").replace(",", ".")) || 0;
}

function round3(n) {
  return Math.round((Number(n) || 0) * 1000) / 1000;
}

function sameText(a, b) {
  return String(a ?? "").trim() === String(b ?? "").trim();
}

function isIndVasilhameItem(item) {
  const tipo = String(item?.tipo || "");
  return tipo === TIPO_IND_VASILHAME || tipo === "Vasilhame";
}

/**
 * IDs de containers da Industrialização referenciados nas saídas.
 */
export function collectContainerIdsFromSaidas(saidas = []) {
  const ids = new Set();
  for (const saida of saidas || []) {
    for (const item of saida.itens || []) {
      if (!isIndVasilhameItem(item) || !item?.container_id) continue;
      ids.add(String(item.container_id));
    }
  }
  return [...ids];
}

/**
 * Carrega containers referenciados pelas saídas (para heal de volume).
 * Usa busca em lote (getByIds) para evitar tempestade N+1 de requisições.
 */
export async function loadContainersForSaidas(saidas = [], containerApi) {
  if (!containerApi?.get && !containerApi?.getByIds) return [];
  const ids = collectContainerIdsFromSaidas(saidas);
  if (ids.length === 0) return [];
  if (typeof containerApi.getByIds === "function") {
    const rows = await containerApi.getByIds(ids).catch(() => []);
    return (rows || []).filter((row) => row?.id);
  }
  const rows = await Promise.all(
    ids.map((id) => containerApi.get(id).catch(() => null))
  );
  return rows.filter((row) => row?.id);
}

/**
 * Itens de saída (industrialização / vasilhame) vinculados a um container.
 */
export function collectIndVasilhameItemsForContainer(saidas = [], containerId) {
  if (!containerId) return [];
  const items = [];
  for (const saida of saidas || []) {
    for (const item of saida.itens || []) {
      if (
        item?.tipo === TIPO_IND_VASILHAME &&
        String(item.container_id || "") === String(containerId)
      ) {
        items.push({ saida, item });
      }
    }
  }
  return items;
}

async function syncChecklistMetricsForContainerSaidaUpdates(
  saidaUpdates,
  containerSource
) {
  const sourceContainerId = String(containerSource?.id || "");
  if (!saidaUpdates?.length && !sourceContainerId) return;
  const bySaidaId = new Map(
    (saidaUpdates || [])
      .filter((u) => u?.id)
      .map((u) => [String(u.id), u])
  );
  let bookings = [];
  try {
    bookings =
      (await entities.agendamentosCarregamento.list(null, {
        select: "id,saida_id,checklist_respostas",
      })) || [];
  } catch (err) {
    console.error(
      "[Ind] Falha ao listar agendamentos para sync do checklist:",
      err
    );
    return;
  }

  const bookingUpdates = [];
  for (const booking of bookings) {
    const update = bySaidaId.get(String(booking?.saida_id || ""));
    const parsed = parseStoredChecklist(booking.checklist_respostas);
    if (!parsed.items?.length) continue;

    const linhaByContainer = new Map();
    for (const linha of update?.itens || []) {
      if (linha?.container_id) {
        linhaByContainer.set(String(linha.container_id), linha);
      }
    }

    let changed = false;
    const items = parsed.items.map((it) => {
      const itemContainerId = checklistItemContainerId(it);
      const linha = itemContainerId
        ? linhaByContainer.get(itemContainerId)
        : null;
      const matchesSource =
        Boolean(sourceContainerId) && itemContainerId === sourceContainerId;
      if (!linha && !matchesSource) return it;

      let next;
      if (linha) {
        next = patchChecklistItemFromSaidaLinha(it, linha, containerSource);
      } else {
        const { placa, barril } = resolveChecklistPlacaBarril(it, containerSource);
        next = withChecklistTanqueIdentificacao(it, placa, barril);
      }
      if (
        next.quantidade !== it.quantidade ||
        Number(next.peso_liquido) !== Number(it.peso_liquido) ||
        Number(next.volume_solicitado) !== Number(it.volume_solicitado) ||
        Number(next.peso_bruto) !== Number(it.peso_bruto) ||
        !sameText(next.lote, it.lote) ||
        !sameText(next.vasilhame_placa, it.vasilhame_placa) ||
        !sameText(next.vasilhame_barril, it.vasilhame_barril) ||
        next.label !== it.label
      ) {
        changed = true;
      }
      return next;
    });
    if (!changed) continue;

    bookingUpdates.push({
      id: booking.id,
      checklist_respostas: {
        ...parsed,
        version: 2,
        items,
        saved_at: new Date().toISOString(),
      },
    });
  }

  if (bookingUpdates.length > 0) {
    await entities.agendamentosCarregamento.bulkUpdate(bookingUpdates);
  }
}

function placaSaidaDoContainer(item, placa) {
  const live = String(placa || "").trim();
  const qtd = Number(item?.quantidade_embalagens) || 0;
  const tipo = item?.container_type || item?.tipo_embalagem || "";
  if (qtd > 0 && isUnitPackagingType(tipo)) {
    return replacePlacaQuantidade(live, qtd, tipo);
  }
  return live;
}

/**
 * Propaga placa/barril editados no container da Industrialização para saídas
 * abertas e para o checklist de carregamento. Não altera saídas já enviadas
 * ao fiscal.
 */
export async function syncSaidaPlacaDoContainer(containerId, container) {
  if (!containerId || !container) return [];
  const source = containerAsVolumeSource(container);
  if (!source) return [];
  const nextPlaca = String(source.placa || "").trim();
  const nextBarril = String(source.barril || "").trim();

  const saidas = await entities.saidas.list();
  const updates = [];
  for (const saida of saidas || []) {
    if (saida?.enviado_ao_fiscal || saida?.status === "enviado_fiscal") {
      continue;
    }
    let changed = false;
    const itens = (saida.itens || []).map((item) => {
      if (item?.tipo !== TIPO_IND_VASILHAME) return item;
      if (String(item?.container_id || "") !== String(containerId)) {
        return item;
      }
      const placa = placaSaidaDoContainer(item, nextPlaca);
      if (
        sameText(item.vasilhame_placa, placa) &&
        sameText(item.vasilhame_barril, nextBarril)
      ) {
        return item;
      }
      changed = true;
      return {
        ...item,
        vasilhame_placa: placa,
        vasilhame_barril: nextBarril,
      };
    });
    if (changed) updates.push({ id: saida.id, itens });
  }

  if (updates.length === 0) {
    // A saída pode já estar alinhada, mas o snapshot do checklist ainda
    // guarda o barril antigo — reconcilia mesmo sem alteração de itens.
    try {
      await syncChecklistMetricsForContainerSaidaUpdates([], source);
    } catch (err) {
      console.error(
        "[Ind] Falha ao sincronizar checklist após ajuste de placa/barril:",
        err
      );
    }
    return [];
  }

  await entities.saidas.bulkUpdate(updates);
  invalidateChemflowSaidasCache();
  try {
    await syncChecklistMetricsForContainerSaidaUpdates(updates, source);
  } catch (err) {
    console.error(
      "[Ind] Falha ao sincronizar checklist após ajuste de placa/barril:",
      err
    );
  }
  return updates;
}

/**
 * Propaga volume/peso do container (Industrialização) para saídas abertas
 * desse tanque (solicitação de saída / checklist).
 * Não altera saídas já enviadas ao fiscal.
 *
 * Cobre o caso típico: tanque solicitado com volume parcial (ex.: 4.648 L)
 * e depois completado para 5.000 L — a linha pendente acompanha o tanque.
 */
export async function syncSaidaVolumeDoContainer(
  containerId,
  container,
  { previousVolume } = {}
) {
  if (!containerId || !container) return [];
  const source = containerAsVolumeSource(container);
  if (!source) return [];

  const saidas = await entities.saidas.list();
  const updates = [];
  const alignOpts = { previousVolume };
  for (const saida of saidas || []) {
    if (saida?.enviado_ao_fiscal || saida?.status === "enviado_fiscal") {
      continue;
    }
    let changed = false;
    const itens = (saida.itens || []).map((item) => {
      if (item?.tipo !== TIPO_IND_VASILHAME) return item;
      if (String(item?.container_id || "") !== String(containerId)) {
        return item;
      }
      let next = alignSaidaItemVolumeToVasilhame(
        item,
        source,
        [],
        alignOpts
      );
      next = refreshSaidaItemMassaFromVasilhame(next, source, []);
      if (next !== item) changed = true;
      return next;
    });
    if (!changed) continue;
    const quantidade_total = calcSaidaQuantidadeTotal(itens, {
      containersById: new Map([[String(containerId), source]]),
    });
    updates.push({ id: saida.id, itens, quantidade_total });
  }

  if (updates.length === 0) return [];
  await entities.saidas.bulkUpdate(updates);
  invalidateChemflowSaidasCache();
  try {
    await syncChecklistMetricsForContainerSaidaUpdates(updates, source);
  } catch (err) {
    console.error(
      "[Ind] Falha ao sincronizar checklist após ajuste de volume do container:",
      err
    );
  }
  return updates;
}

/**
 * Monta patch para devolver o container ao pátio com volume/peso/embalagens restaurados.
 * Usa snapshot da saída (volume_disponivel) quando existir — idempotente.
 */
export function buildContainerYardRestorePatch(container, linkedItems = []) {
  if (!container) return null;

  let volTaken = 0;
  let pesoTaken = 0;
  let qtdEmbTaken = 0;
  let volumeDisponivel = null;

  for (const row of linkedItems) {
    const item = row?.item || row;
    if (!item) continue;
    volTaken += Number(item.volume_solicitado) || 0;
    pesoTaken +=
      Number(item.peso_liquido) || Number(item.quantidade_solicitada) || 0;
    qtdEmbTaken += Math.max(0, Math.round(Number(item.quantidade_embalagens) || 0));
    if (
      volumeDisponivel == null &&
      item.volume_disponivel != null &&
      Number(item.volume_disponivel) > 0
    ) {
      volumeDisponivel = Number(item.volume_disponivel);
    }
  }

  const currentVol = Number(container.volume) || 0;
  const newVol = round3(
    volumeDisponivel != null && volumeDisponivel > 0
      ? volumeDisponivel
      : currentVol + volTaken
  );

  const dens = parseDensidade(container.density);
  const currentNet = Number(container.net_weight) || 0;
  const newNet = round3(
    dens > 0 ? newVol * dens : Math.max(0, currentNet + pesoTaken)
  );
  const tare = Number(container.tare) || 0;

  const patch = {
    status: "No Pátio",
    departure_date: null,
    volume: newVol,
    net_weight: newNet,
    gross_weight: round3(tare + newNet),
  };

  if (isUnitPackagingType(container.type) && qtdEmbTaken > 0) {
    const qtdAtual = getContainerPackageQty(container);
    const qtdNova = Math.max(1, qtdAtual + qtdEmbTaken);
    patch.container_number = formatAggregatedContainerLabel(
      qtdNova,
      container.type
    );
  }

  return patch;
}
