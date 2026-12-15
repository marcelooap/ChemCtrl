import { estoqueIdsFromSaidaItem } from "@painel/lib/saidaEmbaladoLotes";
import {
  buildSaidaConvencionalEstoqueIndex,
  resolveEstoqueIdsFromSaidaConvencional,
} from "@transbordo/lib/estoqueSaldo";
import { formatEstoqueCodigo } from "@transbordo/lib/estoqueCodigo";
import {
  TIPO_CONVENCIONAL,
  TIPO_EMBALADO,
  isTanqueVazioItem,
} from "@transbordo/lib/saidaOrigem";

const WMS_ALERT_TITLE =
  "Status WMS pendente (NOK) — produto ainda não lançado; emissão de NF bloqueada";

/** Evento disparado ao alterar Status WMS no Estoque (para a Saída atualizar o alerta). */
export const ESTOQUE_STATUS_WMS_EVENT = "chemctrl:estoque-status-wms";

function sameId(a, b) {
  if (a == null || b == null) return false;
  return String(a) === String(b);
}

function buildEstoqueById(estoque = []) {
  const map = new Map();
  for (const row of estoque || []) {
    if (row?.id == null) continue;
    map.set(String(row.id), row);
  }
  return map;
}

/** Aplica patch de status_wms em uma lista de estoque (imutável). */
export function applyEstoqueStatusWmsPatch(estoque, id, statusWms) {
  if (!Array.isArray(estoque) || id == null) return estoque;
  let changed = false;
  const next = estoque.map((row) => {
    if (!sameId(row?.id, id)) return row;
    if (!!row.status_wms === !!statusWms) return row;
    changed = true;
    return { ...row, status_wms: !!statusWms };
  });
  return changed ? next : estoque;
}

function isTipoEmbaladoOuVasilhame(item) {
  const tipo = item?.tipo;
  return (
    tipo === TIPO_EMBALADO ||
    tipo === "embalado" ||
    tipo === TIPO_CONVENCIONAL ||
    tipo === "convencional"
  );
}

/**
 * Ids de estoque (entrada no estoque em transbordo) ligados a um item de saída
 * embalado ou vasilhame (convencional).
 */
export function resolveEstoqueIdsForSaidaItemWms(
  item,
  { vasilhames = [], transbordos = [], estoque = [], convencionalIndex = null } = {}
) {
  if (isTanqueVazioItem(item)) return [];
  if (!isTipoEmbaladoOuVasilhame(item)) return [];

  if (item.tipo === TIPO_EMBALADO || item.tipo === "embalado") {
    return estoqueIdsFromSaidaItem(item);
  }

  return resolveEstoqueIdsFromSaidaConvencional(
    [item],
    vasilhames,
    transbordos,
    estoque,
    convencionalIndex
  );
}

/**
 * Origens de estoque com Status WMS = NOK vinculadas ao item.
 * Em vasilhames com composição multi-lote, lista todos os lotes ainda pendentes
 * (não só o lote dominante exibido na coluna Lote).
 */
export function listSaidaItemWmsNokOrigins(
  item,
  {
    vasilhames = [],
    transbordos = [],
    estoque = [],
    estoqueById = null,
    convencionalIndex = null,
  } = {}
) {
  if (isTanqueVazioItem(item)) return [];
  const ids = resolveEstoqueIdsForSaidaItemWms(item, {
    vasilhames,
    transbordos,
    estoque,
    convencionalIndex,
  });
  if (ids.length === 0) return [];

  const byId = estoqueById || buildEstoqueById(estoque);
  const origins = [];
  const seen = new Set();
  for (const id of ids) {
    const row = byId.get(String(id));
    if (!row || row.status_wms) continue;
    const key = String(row.id);
    if (seen.has(key)) continue;
    seen.add(key);
    origins.push({
      id: row.id,
      lote: String(row.lote || "").trim(),
      codigo_estoque: row.codigo_estoque ?? null,
      produto_nome: row.produto_nome || "",
    });
  }
  return origins;
}

/** Rótulo curto de uma origem NOK (ex.: "BRAC904703 (#683)"). */
export function formatWmsNokOriginLabel(origin) {
  if (!origin) return "";
  const lote = String(origin.lote || "").trim();
  const codigo =
    origin.codigo_estoque != null && origin.codigo_estoque !== ""
      ? formatEstoqueCodigo(origin.codigo_estoque)
      : "";
  if (lote && codigo) return `${lote} (#${codigo})`;
  if (lote) return lote;
  if (codigo) return `#${codigo}`;
  return "estoque sem lote";
}

/** Texto do alerta com os lotes/códigos ainda NOK. */
export function formatWmsNokAlertMessage(origins = []) {
  const list = Array.isArray(origins) ? origins : [];
  if (list.length === 0) return WMS_ALERT_TITLE;
  const labels = list.map(formatWmsNokOriginLabel).filter(Boolean);
  if (labels.length === 0) return WMS_ALERT_TITLE;
  const detalhe =
    labels.length === 1
      ? `Origem pendente: ${labels[0]}`
      : `Origens pendentes: ${labels.join(", ")}`;
  return `${WMS_ALERT_TITLE}. ${detalhe}`;
}

/**
 * True quando algum estoque de origem do item está com Status WMS = NOK.
 * Sem vínculo resolvido, não sinaliza (evita falso positivo).
 */
export function isSaidaItemWmsNok(
  item,
  { vasilhames = [], transbordos = [], estoque = [], estoqueById = null, convencionalIndex = null } = {}
) {
  return listSaidaItemWmsNokOrigins(item, {
    vasilhames,
    transbordos,
    estoque,
    estoqueById,
    convencionalIndex,
  }).length > 0;
}

/** True se a saída tem ao menos um item embalado/vasilhame com WMS NOK. */
export function saidaTemItemWmsNok(
  saida,
  { vasilhames = [], transbordos = [], estoque = [], estoqueById = null, convencionalIndex = null } = {}
) {
  return (saida?.itens || []).some((item) =>
    isSaidaItemWmsNok(item, {
      vasilhames,
      transbordos,
      estoque,
      estoqueById,
      convencionalIndex,
    })
  );
}

/** Todas as origens NOK da saída (deduplicadas por id de estoque). */
export function listSaidaWmsNokOrigins(
  saida,
  { vasilhames = [], transbordos = [], estoque = [], estoqueById = null, convencionalIndex = null } = {}
) {
  const seen = new Set();
  const out = [];
  for (const item of saida?.itens || []) {
    for (const origin of listSaidaItemWmsNokOrigins(item, {
      vasilhames,
      transbordos,
      estoque,
      estoqueById,
      convencionalIndex,
    })) {
      const key = String(origin.id);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(origin);
    }
  }
  return out;
}

/**
 * Pré-calcula alerta WMS por saída (uma passada com índices compartilhados).
 * Retorna Map<saidaId, { nok: boolean, alert: string }>.
 */
export function buildSaidaWmsNokMetaById(
  saidas = [],
  { vasilhames = [], transbordos = [], estoque = [] } = {}
) {
  const meta = new Map();
  const list = Array.isArray(saidas) ? saidas : [];
  if (list.length === 0) return meta;

  const estoqueById = buildEstoqueById(estoque);
  const convencionalIndex = buildSaidaConvencionalEstoqueIndex(
    vasilhames,
    transbordos
  );
  const ctx = {
    vasilhames,
    transbordos,
    estoque,
    estoqueById,
    convencionalIndex,
  };

  for (const saida of list) {
    const id = saida?.id;
    if (id == null) continue;
    const origins = listSaidaWmsNokOrigins(saida, ctx);
    const nok = origins.length > 0;
    meta.set(String(id), {
      nok,
      alert: nok ? formatWmsNokAlertMessage(origins) : "",
    });
  }
  return meta;
}

export { WMS_ALERT_TITLE };
