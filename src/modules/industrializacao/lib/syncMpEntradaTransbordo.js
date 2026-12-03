import { entities } from "@transbordo/services/entities";
import { createEntradaCompleta } from "@transbordo/lib/createEntradaCompleta";
import { syncEntradaEstoqueCascade } from "@transbordo/lib/cascadeEntradaUpdate";
import {
  loteQuantidadeEstoque,
  loteUnidadeEstoque,
} from "@transbordo/lib/conversao";
import { base44 } from "@industrializacao/api/base44Client";
import { resolveMpControle } from "@industrializacao/lib/mpControle";
import {
  destinosFromTankEntries,
  normalizeLoteKey,
  parseTankEntries,
  pickValidacaoRowForEntrada,
} from "@industrializacao/lib/entradaDestinosMp";

export {
  destinosFromTankEntries,
  normalizeLoteKey,
  pickValidacaoRowForEntrada,
} from "@industrializacao/lib/entradaDestinosMp";

const LINK_PREFIX = "INDMP:";

async function estoqueUnificado() {
  return true;
}

const nullIfEmpty = (v) => (v === "" || v === undefined ? null : v);

function todayISO() {
  const d = new Date();
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export function mpEntradaGrupo(mpId) {
  return `${LINK_PREFIX}${mpId}`;
}

const GRANEL_PESAGEM_KEYS = [
  "granel_ticket",
  "granel_peso_bruto",
  "granel_validacao_bruto",
  "granel_peso_liquido",
  "granel_validacao_liquido",
  "granel_erro_admissivel",
  "granel_peso_minimo",
  "granel_peso_maximo",
  "granel_margem",
];

function hasPesagemInformada(source) {
  if (!source) return false;
  if (source.granel_pesagem) return true;
  return GRANEL_PESAGEM_KEYS.some((key) => {
    const value = source[key];
    return value != null && value !== "";
  });
}

/** Campos de pesagem do recebimento granel, prontos para gravar na entrada. */
export function granelPesagemFields(source) {
  if (!hasPesagemInformada(source)) return null;
  const fields = { granel_pesagem: true };
  for (const key of GRANEL_PESAGEM_KEYS) {
    const value = source[key];
    if (value != null && value !== "") fields[key] = value;
  }
  return fields;
}

function mpIdFromEntrada(entrada) {
  const grupo = String(entrada?.grupo_entrada || "");
  if (grupo.startsWith(LINK_PREFIX)) return grupo.slice(LINK_PREFIX.length);
  const lote = (entrada?.lotes || []).find((item) => item?.ind_mp_id);
  return lote?.ind_mp_id || null;
}

function parseIdList(value) {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function asPayload(value) {
  if (value == null) return null;
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return typeof value === "object" ? value : null;
}

function mpToLote(mp) {
  const packaging = String(mp?.packaging_type || "").toLowerCase();
  const embalado = packaging === "embalado";
  const qty = Number(mp?.initial_stock) || 0;
  const qtdNf = (() => {
    const nf = Number(mp?.quantidade_nf ?? mp?.quantidade_declarada);
    return Number.isFinite(nf) && nf > 0 ? nf : null;
  })();
  return {
    produto_nome: mp?.mp_name || "",
    produto_codigo: mp?.mp_code || "",
    nota_fiscal: mp?.nota_fiscal || "",
    lote: mp?.lot || "",
    densidade:
      mp?.density != null && mp.density !== "" ? String(mp.density) : "",
    quantidade: qty,
    ...(qtdNf != null
      ? { quantidade_nf: qtdNf, quantidade_declarada: qtdNf }
      : {}),
    unidade_medida: mp?.unit || "kg",
    data_fabricacao: nullIfEmpty(mp?.manufacture_date),
    data_validade: nullIfEmpty(mp?.expiry_date),
    preco_unitario: Number(mp?.unit_price) || 0,
    embalado,
    peso_liquido: embalado ? mp?.packaging_capacity || null : null,
    quantidade_embalagens: embalado ? mp?.packaging_quantity || null : null,
    tipo_recebimento:
      packaging === "embalado"
        ? "embalado"
        : packaging === "vasilhame"
          ? "vasilhame"
          : "granel",
    ind_mp_id: mp?.id || null,
  };
}

function sumLoteQuantidade(lotes) {
  return (lotes || []).reduce((sum, lote) => sum + (Number(lote?.quantidade) || 0), 0);
}

function sumLoteCusto(lotes) {
  return (lotes || []).reduce((sum, lote) => {
    const qty = Number(lote?.quantidade) || 0;
    const preco = Number(lote?.preco_unitario) || 0;
    return sum + qty * preco;
  }, 0);
}

function headerUnidade(lotes, fallback) {
  const units = [
    ...new Set((lotes || []).map((lote) => lote?.unidade_medida).filter(Boolean)),
  ];
  if (units.length === 1) return units[0];
  return fallback || units[0] || "kg";
}

/** Grupo compartilhado. Não usa INDMP:{id}, senão a primeira MP passaria a ser a entrada inteira. */
function mpGroupId(anchorId) {
  return `${LINK_PREFIX}G:${anchorId}`;
}

function mpToEntradaFields(mp) {
  const lote = mpToLote(mp);
  const qty = Number(lote.quantidade) || 0;
  const preco = Number(lote.preco_unitario) || 0;
  return {
    data: mp?.entry_date || todayISO(),
    cliente_id: null,
    cliente_nome: mp?.client || "",
    produto_id: null,
    produto_nome: lote.produto_nome,
    produto_codigo: lote.produto_codigo,
    nota_fiscal: lote.nota_fiscal,
    lote: lote.lote,
    densidade: lote.densidade,
    data_fabricacao: lote.data_fabricacao,
    data_validade: lote.data_validade,
    saldo_inicial: qty,
    quantidade: qty,
    unidade_medida: lote.unidade_medida,
    preco_unitario: preco,
    custo_total: qty * preco,
    saldo_final: Number(mp?.current_stock ?? qty) || 0,
    saldo_atual: Number(mp?.current_stock ?? qty) || 0,
    embalado: lote.embalado,
    peso_liquido: lote.peso_liquido,
    quantidade_embalagens: lote.quantidade_embalagens,
    status_wms: !!mp?.status_wms,
    fornecedor: nullIfEmpty(mp?.supplier),
    origem: "industrializacao",
    grupo_entrada: mpEntradaGrupo(mp.id),
    lotes: [lote],
    ...(granelPesagemFields(mp) || {}),
  };
}

function fieldsFromMpRows(mpRows) {
  const lotes = mpRows.map(mpToLote);
  const first = mpToEntradaFields(mpRows[0]);
  const saldo = mpRows.reduce(
    (sum, mp) => sum + (Number(mp?.current_stock ?? mp?.initial_stock) || 0),
    0
  );
  return {
    ...first,
    saldo_inicial: sumLoteQuantidade(lotes),
    quantidade: sumLoteQuantidade(lotes),
    custo_total: sumLoteCusto(lotes),
    saldo_final: saldo,
    saldo_atual: saldo,
    unidade_medida: headerUnidade(lotes, first.unidade_medida),
    grupo_entrada: mpGroupId(mpRows[0].id),
    lotes,
    origem: "industrializacao",
  };
}

function estoqueFromLote(lote, { entradaId, entradaCodigo, grupo, statusWms, clienteNome }) {
  const loteQtd = loteQuantidadeEstoque(lote);
  const lotePreco = Number(lote.preco_unitario) || 0;
  return {
    entrada_id: entradaId,
    entrada_codigo: entradaCodigo || null,
    grupo_entrada: grupo,
    cliente_id: null,
    cliente_nome: clienteNome || "",
    produto_id: null,
    produto_nome: lote.produto_nome || "",
    produto_codigo: lote.produto_codigo || "",
    nota_fiscal: lote.nota_fiscal || "",
    lote: lote.lote || "",
    densidade: lote.densidade || "",
    data_fabricacao: nullIfEmpty(lote.data_fabricacao),
    data_validade: nullIfEmpty(lote.data_validade),
    saldo_inicial: loteQtd,
    quantidade: loteQtd,
    unidade_medida: loteUnidadeEstoque(lote),
    saldo_final: loteQtd,
    saldo_atual: loteQtd,
    preco_unitario: lotePreco,
    custo_total: loteQtd * lotePreco,
    embalado: !!lote.embalado,
    peso_liquido: lote.peso_liquido ?? null,
    quantidade_embalagens: lote.quantidade_embalagens ?? null,
    status_wms: !!statusWms,
    origem: "industrializacao",
    lotes: [lote],
  };
}

function sortByCreated(rows) {
  return [...(rows || [])].sort((a, b) => {
    const da = new Date(a.created_at || a.created_date || 0).getTime();
    const db = new Date(b.created_at || b.created_date || 0).getTime();
    return da - db;
  });
}

async function findLinkedEntrada(mpId) {
  const byGrupo = await entities.entradas.filter({
    grupo_entrada: mpEntradaGrupo(mpId),
  });
  if (byGrupo[0]) return { entrada: byGrupo[0], scope: "entrada" };

  const industriais = await entities.entradas.filter({
    origem: "industrializacao",
  });
  const shared = (industriais || []).find((entrada) =>
    (entrada.lotes || []).some((lote) => lote?.ind_mp_id === mpId)
  );
  if (shared) return { entrada: shared, scope: "lote" };
  return null;
}

async function createEntradaFromMp(mp) {
  const data = mpToEntradaFields(mp);
  return createEntradaCompleta({ data, produtos: [] });
}

async function updateWholeEntrada(entrada, mp) {
  const fields = mpToEntradaFields(mp);
  await entities.entradas.update(entrada.id, fields);
  const existing = sortByCreated(
    await entities.estoque.filter({ entrada_id: entrada.id })
  );
  const codigo = existing[0]?.entrada_codigo || "";
  const estoqueRecords = fields.lotes.map((lote) =>
    estoqueFromLote(lote, {
      entradaId: entrada.id,
      entradaCodigo: codigo,
      grupo: fields.grupo_entrada,
      statusWms: fields.status_wms,
      clienteNome: fields.cliente_nome,
    })
  );
  await syncEntradaEstoqueCascade({
    entradaId: entrada.id,
    estoqueRecords,
  });
  return entrada;
}

async function updateLoteEntrada(entrada, mp) {
  const lote = mpToLote(mp);
  const lotes = (entrada.lotes || []).map((item) =>
    item?.ind_mp_id === mp.id ? { ...item, ...lote } : item
  );
  const first = lotes[0] || lote;
  await entities.entradas.update(entrada.id, {
    origem: "industrializacao",
    lotes,
    produto_nome: first.produto_nome || entrada.produto_nome,
    produto_codigo: first.produto_codigo || entrada.produto_codigo,
    cliente_nome: mp.client || entrada.cliente_nome,
    nota_fiscal: first.nota_fiscal ?? entrada.nota_fiscal,
    lote: first.lote ?? entrada.lote,
    densidade: first.densidade ?? entrada.densidade,
    quantidade: sumLoteQuantidade(lotes),
    unidade_medida: headerUnidade(lotes, first.unidade_medida || entrada.unidade_medida),
    data: mp.entry_date || entrada.data,
  });

  const estoques = sortByCreated(
    await entities.estoque.filter({ entrada_id: entrada.id })
  );
  const match =
    estoques.find((row) => row?.lotes?.[0]?.ind_mp_id === mp.id) || null;
  if (!match) return entrada;
  const patch = estoqueFromLote(lote, {
    entradaId: entrada.id,
    entradaCodigo: match.entrada_codigo,
    grupo: match.grupo_entrada || entrada.grupo_entrada,
    statusWms: mp.status_wms,
    clienteNome: mp.client || entrada.cliente_nome,
  });
  await entities.estoque.update(match.id, patch);
  return entrada;
}

function collectMpIdsFromEntrada(entrada) {
  const ids = new Set();
  const primary = mpIdFromEntrada(entrada);
  if (primary) ids.add(String(primary));
  for (const lote of entrada?.lotes || []) {
    if (lote?.ind_mp_id) ids.add(String(lote.ind_mp_id));
  }
  return [...ids];
}

async function loadMpRowsForEntrada(entrada) {
  const rows = [];
  const seen = new Set();
  const push = (row) => {
    if (!row?.id) return;
    const key = String(row.id);
    if (seen.has(key)) return;
    seen.add(key);
    rows.push(row);
  };

  for (const mpId of collectMpIdsFromEntrada(entrada)) {
    try {
      const row = await base44.entities.RawMaterialStock.get(mpId);
      push(row);
    } catch {
      /* MP ausente — tenta pelos demais vínculos */
    }
  }

  if (rows.length === 0) {
    const code = String(entrada?.id_entrada || "").trim();
    if (code) {
      try {
        const byEntry =
          (await base44.entities.RawMaterialStock.filter({ entry_id: code })) ||
          [];
        byEntry.forEach(push);
      } catch {
        /* sem vínculo por entry_id */
      }
    }
  }

  return rows;
}

async function destinosInformadosFromMpStock(entrada) {
  const fromEntrada = destinosFromTankEntries(entrada?.tank_entries);
  if (fromEntrada.length > 0) return fromEntrada;

  const mpRows = await loadMpRowsForEntrada(entrada);
  if (mpRows.length === 0) return [];

  const merged = [];
  for (const row of mpRows) {
    const entries = parseTankEntries(row.tank_entries);
    if (entries.length > 0) {
      merged.push(...entries);
      continue;
    }
    if (String(row.tank_name || "").trim()) {
      merged.push({
        tank_name: row.tank_name,
        volume: row.tank_volume,
        mass: row.tank_mass,
      });
    }
  }
  return destinosFromTankEntries(merged);
}

async function findValidacaoRow(entrada) {
  const mpIds = collectMpIdsFromEntrada(entrada);
  const entradaId = entrada?.id != null ? String(entrada.id) : "";

  // Vínculo direto gravado na efetivação — não depende da grafia do lote.
  if (entradaId) {
    const byEntrada =
      (await base44.entities.IndValidacao.filter({ entrada_id: entradaId })) ||
      [];
    const hit = pickValidacaoRowForEntrada(entrada, byEntrada, mpIds);
    if (hit) return hit;
  }

  const lote = entrada?.lote || entrada?.lotes?.[0]?.lote || "";
  let rows = [];
  if (lote) {
    rows = await base44.entities.IndValidacao.filter({
      lote,
      status: "validado",
    });
  }

  // Lote com espaços ("0591 / 26E") vs sem ("0591/26E"): busca por produto+cliente
  // e filtra com chave normalizada.
  const loteKey = normalizeLoteKey(lote);
  const exactMiss =
    !rows?.length ||
    !rows.some((row) => normalizeLoteKey(row?.lote) === loteKey);
  if (
    exactMiss &&
    loteKey &&
    entrada?.produto_codigo &&
    entrada?.cliente_nome
  ) {
    const byProd =
      (await base44.entities.IndValidacao.filter({
        produto_codigo: entrada.produto_codigo,
        cliente_nome: entrada.cliente_nome,
        status: "validado",
      })) || [];
    const byLoteNorm = byProd.filter(
      (row) => normalizeLoteKey(row?.lote) === loteKey
    );
    if (byLoteNorm.length > 0) rows = byLoteNorm;
  }

  return pickValidacaoRowForEntrada(entrada, rows || [], mpIds);
}

function destinosInformadosFromValidacao(row) {
  const transbordo = asPayload(row?.transbordo_payload);
  return Array.isArray(transbordo?.destinos) ? transbordo.destinos : [];
}

/**
 * Entradas de matéria-prima já gravadas sem a pesagem do recebimento granel.
 * Recupera os pesos na validação e grava na entrada e no estoque.
 */
export async function backfillEntradaPesagem(entrada, validacaoRow = undefined) {
  if (
    !entrada?.id ||
    (entrada.origem !== "industrializacao" && entrada.origem !== "MATERIA_PRIMA")
  ) {
    return entrada;
  }

  const row = validacaoRow === undefined ? await findValidacaoRow(entrada) : validacaoRow;
  const withNf = enrichLotesNfFromValidacao(entrada, row);
  const lotesChanged = withNf !== entrada;
  const pesagemMissing = !granelPesagemFields(entrada);
  const payload = asPayload(row?.entrada_payload);
  const pesagem = pesagemMissing ? granelPesagemFields(payload) : null;

  if (!lotesChanged && !pesagem) return entrada;

  const patch = {
    ...(pesagem || {}),
    ...(lotesChanged ? { lotes: withNf.lotes } : {}),
  };
  await entities.entradas.update(entrada.id, patch);

  if (pesagem) {
    const estoques = await entities.estoque.filter({ entrada_id: entrada.id });
    await Promise.all(
      (estoques || [])
        .filter((est) => est?.id && !granelPesagemFields(est))
        .map((est) => entities.estoque.update(est.id, pesagem))
    );
  }

  return { ...entrada, ...withNf, ...(pesagem || {}) };
}

/**
 * Controle (órgão regulamentador) de cada lote da entrada, definido nas
 * receitas da Industrialização. Mesma ordem de `entrada.lotes`.
 * Falhas aqui nunca bloqueiam a visualização.
 */
async function resolveControleLotes(entrada) {
  const lotes = Array.isArray(entrada?.lotes) && entrada.lotes.length
    ? entrada.lotes
    : [{
        produto_codigo: entrada?.produto_codigo,
        produto_nome: entrada?.produto_nome,
      }];
  try {
    const { listRecipesGrouped } = await import('@industrializacao/hooks/useRecipes');
    const recipes = await listRecipesGrouped('-created_date', 2000);
    return lotes.map((lote) =>
      resolveMpControle(recipes, {
        mpCode: lote?.produto_codigo,
        mpName: lote?.produto_nome,
        client: entrada?.cliente_nome,
      })
    );
  } catch (err) {
    console.error("[Entrada] controle de MP:", err);
    return lotes.map(() => null);
  }
}

/**
 * Restaura quantidade_nf / quantidade_declarada a partir do payload da validação
 * quando a entrada granel fora da margem ficou só com a qty operacional.
 * Não roda dentro da margem — evita gravar NF stale (ex.: soma de destinos)
 * por cima da quantidade correta da tabela/estoque.
 */
function enrichLotesNfFromValidacao(entrada, row) {
  const payload = asPayload(row?.entrada_payload);
  const margem = entrada?.granel_margem ?? payload?.granel_margem;
  if (margem !== "fora") return entrada;

  const srcLotes = Array.isArray(payload?.lotes) ? payload.lotes : [];
  const entradaLotes = Array.isArray(entrada?.lotes) ? entrada.lotes : [];
  if (!srcLotes.length || !entradaLotes.length) return entrada;

  let changed = false;
  const lotes = entradaLotes.map((lote, i) => {
    const src =
      srcLotes[i] ||
      srcLotes.find(
        (item) =>
          item?.lote &&
          lote?.lote &&
          String(item.lote).trim() === String(lote.lote).trim()
      ) ||
      null;
    if (!src) return lote;

    const nf =
      Number(src.quantidade_nf ?? src.quantidade_declarada) || null;
    if (!(nf > 0)) return lote;

    const operacional = Number(lote.quantidade) || 0;
    const atualNf = Number(lote.quantidade_nf ?? lote.quantidade_declarada);
    const precisa =
      !Number.isFinite(atualNf) ||
      atualNf <= 0 ||
      Math.abs(atualNf - operacional) <= 0.5;
    if (!precisa || Math.abs(nf - operacional) <= 0.5) return lote;

    changed = true;
    return {
      ...lote,
      quantidade_nf: nf,
      quantidade_declarada: nf,
    };
  });

  return changed ? { ...entrada, lotes } : entrada;
}

function pesagemFromValidacao(entrada, row) {
  const withNf = enrichLotesNfFromValidacao(entrada, row);
  if (granelPesagemFields(withNf)) return withNf;
  const payload = asPayload(row?.entrada_payload);
  const pesagem = granelPesagemFields(payload);
  if (!pesagem) return withNf;
  return { ...withNf, ...pesagem };
}

/**
 * Pesagem, destinos informados e controle de MP, para a visualização da entrada.
 * `persist: false` só enriquece em memória — usado no portal do cliente.
 *
 * Destinos: preferem tank_entries do estoque de MP desta entrada; só caem no
 * payload da validação quando a entrada ainda não tem tankas gravadas.
 */
export async function prepareEntradaView(entrada, { persist = true } = {}) {
  if (
    !entrada?.id ||
    (entrada.origem !== "industrializacao" && entrada.origem !== "MATERIA_PRIMA")
  ) {
    return { entrada, destinosInformados: [], controleLotes: [] };
  }
  const [row, controleLotes, destinosMp] = await Promise.all([
    findValidacaoRow(entrada),
    resolveControleLotes(entrada),
    destinosInformadosFromMpStock(entrada),
  ]);
  const enriched = persist
    ? await backfillEntradaPesagem(entrada, row)
    : pesagemFromValidacao(entrada, row);
  const destinosInformados =
    destinosMp.length > 0
      ? destinosMp
      : destinosInformadosFromValidacao(row);
  return {
    entrada: enriched,
    destinosInformados,
    controleLotes,
  };
}

async function alignEstoqueStatusWms(savedEstoques, mpRows) {
  const statusByMp = new Map(
    (mpRows || [])
      .filter((mp) => mp?.id)
      .map((mp) => [String(mp.id), !!mp.status_wms])
  );
  const updates = (savedEstoques || [])
    .map((row) => {
      const mpId = row?.lotes?.[0]?.ind_mp_id;
      if (!row?.id || !mpId || !statusByMp.has(String(mpId))) return null;
      const status = statusByMp.get(String(mpId));
      if (!!row.status_wms === status) return null;
      return entities.estoque.update(row.id, { status_wms: status });
    })
    .filter(Boolean);
  if (updates.length > 0) await Promise.all(updates);
}

/**
 * Espelha vários MPs lançados juntos (Adicionar MP) numa única entrada do Transbordo.
 * Cada MP continua um registro próprio no estoque de matéria-prima; aqui viram linhas da mesma entrada.
 */
async function gravarPesagemNoRecebimento(mpRows, entradaIdHint = null) {
  const pesagem = granelPesagemFields(mpRows?.[0]);
  if (!pesagem) return;

  const code = (mpRows || []).map((row) => row?.entry_id).find(Boolean);
  if (code) {
    const entradas = await entities.entradas.filter({ id_entrada: code });
    if (entradas?.[0]?.id) {
      await entities.entradas.update(entradas[0].id, pesagem);
      return;
    }
  }

  if (entradaIdHint) {
    await entities.entradas.update(entradaIdHint, pesagem);
  }
}

export async function createEntradaFromMpRows(mpRows, { entradaIdHint = null } = {}) {
  const rows = (mpRows || []).filter((mp) => mp?.id);
  if (rows.length === 0) return null;
  if (await estoqueUnificado()) {
    await gravarPesagemNoRecebimento(rows, entradaIdHint);
    return null;
  }
  if (rows.length === 1) return createEntradaFromMp(rows[0]);

  const created = await createEntradaCompleta({
    data: fieldsFromMpRows(rows),
    produtos: [],
  });
  await alignEstoqueStatusWms(created?.savedEstoques, rows);
  return created;
}

/**
 * Com estoque unificado a linha de MP JÁ É a entrada/estoque do Transbordo.
 * Resolve o shape esperado por swapGranelPlaceholders / persistTransbordo
 * sem chamar createGranelEntrada (que gerava id_entrada duplicado).
 */
export async function resolveEstoqueFromMpRows(mpRows) {
  const rows = (mpRows || []).filter((mp) => mp?.id);
  if (rows.length === 0) {
    return { savedEntrada: null, savedEstoques: [], entrada_codigo: null };
  }

  await gravarPesagemNoRecebimento(rows);

  const savedEstoques = [];
  for (const mp of rows) {
    let est = null;
    try {
      est = await entities.estoque.get(mp.id);
    } catch {
      est = null;
    }
    savedEstoques.push(
      est || {
        id: mp.id,
        entrada_id: null,
        entrada_codigo: mp.entry_id || null,
        produto_nome: mp.mp_name || "",
        produto_codigo: mp.mp_code || "",
        lote: mp.lot || "",
        nota_fiscal: mp.nota_fiscal || "",
        saldo_inicial: Number(mp.initial_stock) || 0,
        saldo_final: Number(mp.current_stock ?? mp.initial_stock) || 0,
        origem: "industrializacao",
        lotes: [mpToLote(mp)],
      }
    );
  }

  const first = savedEstoques[0];
  const entradaCodigo =
    first?.entrada_codigo || rows[0]?.entry_id || null;
  return {
    savedEntrada: {
      id: first?.entrada_id || null,
      id_entrada: entradaCodigo,
    },
    savedEstoques,
    entrada_codigo: entradaCodigo,
  };
}

/** Cria ou atualiza a entrada do Transbordo espelhada neste registro de MP. */
export async function upsertEntradaFromMp(mp) {
  if (!mp?.id) return null;
  if (await estoqueUnificado()) return null;
  const linked = await findLinkedEntrada(mp.id);
  if (!linked) return createEntradaFromMp(mp);
  if (linked.scope === "lote") return updateLoteEntrada(linked.entrada, mp);
  return updateWholeEntrada(linked.entrada, mp);
}

async function deleteEntradaRecord(entradaId) {
  await entities.estoque.deleteMany({ entrada_id: entradaId });
  await entities.entradas.delete(entradaId);
}

/** Remove a entrada (ou o lote) do Transbordo ligado a este MP. */
export async function deleteEntradaLinkedToMp(mpId) {
  if (!mpId) return;
  if (await estoqueUnificado()) return;
  const linked = await findLinkedEntrada(mpId);
  if (!linked) return;

  if (linked.scope === "entrada") {
    await deleteEntradaRecord(linked.entrada.id);
    return;
  }

  const lotes = (linked.entrada.lotes || []).filter(
    (lote) => lote?.ind_mp_id !== mpId
  );
  const estoques = await entities.estoque.filter({
    entrada_id: linked.entrada.id,
  });
  const match = (estoques || []).find(
    (row) => row?.lotes?.[0]?.ind_mp_id === mpId
  );
  if (match?.id) await entities.estoque.delete(match.id);

  if (lotes.length === 0) {
    await deleteEntradaRecord(linked.entrada.id);
    return;
  }

  const first = lotes[0];
  await entities.entradas.update(linked.entrada.id, {
    lotes,
    produto_nome: first.produto_nome || linked.entrada.produto_nome,
    produto_codigo: first.produto_codigo || linked.entrada.produto_codigo,
    nota_fiscal: first.nota_fiscal ?? linked.entrada.nota_fiscal,
    lote: first.lote ?? linked.entrada.lote,
    quantidade: sumLoteQuantidade(lotes),
    unidade_medida: headerUnidade(lotes, first.unidade_medida || linked.entrada.unidade_medida),
  });
}

/**
 * Amarra a entrada já criada na validação (granel) aos registros de MP.
 * Uma MP vira a entrada inteira; várias MPs ficam como lotes da mesma entrada.
 */
export async function linkExistingEntradaToMp(entradaId, mpRows) {
  if (!entradaId || !mpRows?.length) return null;
  if (await estoqueUnificado()) {
    const entrada = await entities.entradas.get(entradaId);
    if (!entrada) return null;
    const grupo =
      mpRows.length === 1 && mpRows[0]?.id ? mpEntradaGrupo(mpRows[0].id) : null;
    if (grupo) await entities.entradas.update(entradaId, { grupo_entrada: grupo });
    const estoques = sortByCreated(
      await entities.estoque.filter({ entrada_id: entradaId })
    );
    const updates = estoques.map((row, index) => ({
      id: row.id,
      ...(grupo ? { grupo_entrada: grupo } : {}),
      lotes: [
        {
          ...(row.lotes?.[0] || {}),
          ind_mp_id: mpRows[index]?.id || row.lotes?.[0]?.ind_mp_id || null,
        },
      ],
    }));
    if (updates.length > 0) await entities.estoque.bulkUpdate(updates);
    return entities.entradas.get(entradaId);
  }
  const entrada = await entities.entradas.get(entradaId);
  if (!entrada) return null;

  const baseLotes =
    Array.isArray(entrada.lotes) && entrada.lotes.length
      ? entrada.lotes
      : mpRows.map((mp) => mpToLote(mp));
  const lotes = baseLotes.map((lote, index) => ({
    ...lote,
    ind_mp_id: mpRows[index]?.id || lote?.ind_mp_id || null,
  }));

  const patch = {
    origem: "industrializacao",
    lotes,
  };
  if (mpRows.length === 1 && mpRows[0]?.id) {
    patch.grupo_entrada = mpEntradaGrupo(mpRows[0].id);
  }
  await entities.entradas.update(entradaId, patch);

  const estoques = sortByCreated(
    await entities.estoque.filter({ entrada_id: entradaId })
  );
  const updates = estoques.map((row, index) => ({
    id: row.id,
    origem: "industrializacao",
    ...(mpRows.length === 1 && mpRows[0]?.id
      ? { grupo_entrada: mpEntradaGrupo(mpRows[0].id) }
      : {}),
    lotes: [
      {
        ...(row.lotes?.[0] || lotes[index] || {}),
        ind_mp_id: mpRows[index]?.id || row.lotes?.[0]?.ind_mp_id || null,
      },
    ],
  }));
  if (updates.length > 0) await entities.estoque.bulkUpdate(updates);
  return entrada;
}
