/**
 * Helpers da tela Filtração — registros espelhados de vasilhames
 * de produtos marcados como filtrados.
 * Apenas embalagens do tipo "Vasilhame" (não Tankagem / IBC / etc.).
 */

import { roundVolume } from "@transbordo/lib/format";
import { getDominantLote, placaKey } from "@transbordo/lib/vasilhameComposicao";
import { resolveVasilhameExpedidoDisplay } from "@transbordo/lib/vasilhamePatio";
import { resolveVasilhameData } from "@transbordo/lib/vasilhameData";
import { isCabecalhoValidacaoVasilhame } from "@shared/services/validacaoUnificadaRules";

export const PARTICULA_TAMANHOS = [
  { key: "particulas_6", label: "6 μm", short: "6", max: 1950 },
  { key: "particulas_14", label: "14 μm", short: "14", max: 346 },
  { key: "particulas_21", label: "21 μm", short: "21", max: 61.2 },
  { key: "particulas_38", label: "38 μm", short: "38", max: 10.6 },
  { key: "particulas_70", label: "70 μm", short: "70", max: 1.6 },
];

/**
 * Limites superiores de contagem por tamanho de partícula e classe SAE (AS4059).
 * Gaps da tabela impressa são preenchidos de forma contínua: se a contagem
 * ultrapassa o teto da classe N, cai na classe N+1.
 */
export const SAE_LIMITES_POR_PARTICULA = {
  particulas_6: { 4: 521.3, 5: 973, 6: 1950, 7: 3890, 8: 7790, 9: 15600, 10: 31100 },
  particulas_14: { 4: 92.7, 5: 173, 6: 346, 7: 692, 8: 1390, 9: 2770, 10: 5540 },
  particulas_21: { 4: 16.5, 5: 30.6, 6: 61.2, 7: 122, 8: 245, 9: 490, 10: 980 },
  particulas_38: { 4: 2.99, 5: 5.3, 6: 10.6, 7: 21.2, 8: 42.4, 9: 84.8, 10: 170 },
  particulas_70: { 4: 0.3, 5: 0.8, 6: 1.6, 7: 3.2, 8: 6.4, 9: 12.8, 10: 25.6 },
};

export const SAE_CLASSES = [4, 5, 6, 7, 8, 9, 10];

/** Contagens em formato PT-BR (ex.: 10.000 ou 13,547). */
export function formatParticulaCount(v) {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
}

/**
 * SAE de um tamanho de partícula a partir da contagem.
 * Retorna null se a contagem estiver vazia/inválida.
 * Contagens acima do teto SAE 10 ainda retornam 10 (pior classe da tabela).
 */
export function calcSaePorParticula(particulaKey, contagem) {
  if (contagem === null || contagem === undefined || contagem === "") return null;
  const n = Number(contagem);
  if (!Number.isFinite(n) || n < 0) return null;

  const limites = SAE_LIMITES_POR_PARTICULA[particulaKey];
  if (!limites) return null;

  for (const sae of SAE_CLASSES) {
    if (n <= limites[sae]) return sae;
  }
  return 10;
}

/**
 * SAE final = maior SAE entre os tamanhos informados.
 * Retorna null se nenhuma partícula tiver contagem válida.
 */
export function calcSaeFinal(particulas = {}) {
  let max = null;
  for (const { key } of PARTICULA_TAMANHOS) {
    const sae = calcSaePorParticula(key, particulas[key]);
    if (sae == null) continue;
    if (max == null || sae > max) max = sae;
  }
  return max;
}

function parseValidacaoMeta(meta) {
  if (meta && typeof meta === "object") return meta;
  if (typeof meta !== "string") return null;
  try {
    const value = JSON.parse(meta);
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

/**
 * Cabeçalho de validação que não é tanque do pátio.
 * O primeiro destino de um OP pode guardar o carimbo de validação na própria
 * linha do tanque; validado e com placa, esse registro é o tanque operacional.
 * Ficam de fora o cabeçalho histórico/restaurado, a validação pendente e o
 * cabeçalho sem placa nem barril.
 */
export function isCabecalhoValidacaoNaoOperacional(vasilhame) {
  if (!isCabecalhoValidacaoVasilhame(vasilhame)) return false;
  const meta = parseValidacaoMeta(vasilhame?.validacao_meta);
  if (meta?.cabecalho_historico === true || meta?.restaurado === true) return true;
  if (String(vasilhame?.validacao || "").trim().toUpperCase() === "PENDENTE") {
    return true;
  }
  const temIdentificacao = Boolean(
    String(vasilhame?.placa || "").trim() || String(vasilhame?.barril || "").trim()
  );
  return !temIdentificacao;
}

/**
 * Filtração só registra tipo Vasilhame.
 * Tanque fracionado fica de fora até ser completado (tag removida em Vasilhames).
 * Tanque com filtracao_omitida (excluído na tela de Filtração) não é recriado pelo sync.
 * Cabeçalho de validação não operacional fica de fora — mesmo com tipo Vasilhame.
 */
export function isFiltracaoElegivel(vasilhame) {
  return (
    (vasilhame?.tipo || "") === "Vasilhame" &&
    vasilhame?.fracionado !== true &&
    vasilhame?.filtracao_omitida !== true &&
    String(vasilhame?.validacao || "").trim().toUpperCase() !== "PENDENTE" &&
    !isCabecalhoValidacaoNaoOperacional(vasilhame)
  );
}

/** Filtração espelhada de cabeçalho de validação — não é tanque do pátio. */
export function filtracaoDeCabecalhoValidacao(filtracao, vasilhame) {
  if (!filtracao?.vasilhame_id || !vasilhame) return false;
  return isCabecalhoValidacaoNaoOperacional(vasilhame);
}

/**
 * Lista operacional + cabeçalhos ocultos da lista do pátio.
 * Sem isso, a Filtração continua exibindo o espelho de um cabeçalho histórico.
 */
export async function mapVasilhamesDasFiltracoes(
  entities,
  filtracoes = [],
  vasilhames = null
) {
  const vasList = Array.isArray(vasilhames)
    ? vasilhames
    : await entities.vasilhames.list();
  const vasById = new Map(
    (vasList || []).filter((v) => v?.id).map((v) => [v.id, v])
  );
  const missingIds = [
    ...new Set(
      (filtracoes || [])
        .map((f) => f?.vasilhame_id)
        .filter((id) => id && !vasById.has(id))
    ),
  ];
  if (missingIds.length > 0 && entities?.vasilhames?.getByIds) {
    try {
      const extras = await entities.vasilhames.getByIds(missingIds);
      for (const row of extras || []) {
        if (row?.id) vasById.set(row.id, row);
      }
    } catch (err) {
      console.error(
        "[Filtração] Falha ao localizar tanques das filtrações:",
        err
      );
    }
  }
  return vasById;
}

/** Remove da lista as filtrações ligadas a cabeçalho de validação. */
export function filtrarFiltracoesOperacionais(filtracoes = [], vasById) {
  return (filtracoes || []).filter((filtracao) => {
    const vasilhame = vasById?.get?.(filtracao?.vasilhame_id);
    return !filtracaoDeCabecalhoValidacao(filtracao, vasilhame);
  });
}

async function removerFiltracoesDeCabecalho(entities, ids = []) {
  const unique = [...new Set((ids || []).filter(Boolean))];
  if (unique.length === 0 || !entities?.filtracoes?.delete) return;
  const CHUNK = 6;
  for (let i = 0; i < unique.length; i += CHUNK) {
    const slice = unique.slice(i, i + CHUNK);
    await Promise.all(slice.map((id) => entities.filtracoes.delete(id)));
  }
}

let recuperacaoFiltracoesEmAndamento = null;

/**
 * Recupera filtrações de tanques operacionais que carregam o carimbo de validação
 * e foram ignorados enquanto esse carimbo era tratado como cabeçalho.
 * Só produtos marcados como filtrados; respeita omissão e fracionado.
 */
async function recuperarFiltracoesDeTanquesValidados(
  entitiesApi,
  vasilhames,
  filtracoes
) {
  if (!entitiesApi?.filtracoes?.bulkCreate || !entitiesApi?.produtos?.list) return [];
  const existentes = new Set(
    (filtracoes || []).map((f) => f?.vasilhame_id).filter(Boolean)
  );
  const vistos = new Set();
  const candidatos = (vasilhames || []).filter((vasilhame) => {
    if (!vasilhame?.id || vistos.has(vasilhame.id)) return false;
    vistos.add(vasilhame.id);
    return (
      isCabecalhoValidacaoVasilhame(vasilhame) &&
      isFiltracaoElegivel(vasilhame) &&
      vasilhame.filtracao_omitida !== true &&
      Boolean(vasilhame.produto_id) &&
      !existentes.has(vasilhame.id)
    );
  });
  if (candidatos.length === 0) return [];

  const produtos = await entitiesApi.produtos.list();
  const filtrados = new Set(
    (produtos || []).filter((p) => p?.filtrado).map((p) => String(p.id))
  );
  const pendentes = candidatos.filter((v) => filtrados.has(String(v.produto_id)));
  if (pendentes.length === 0) return [];

  const atuais = await entitiesApi.filtracoes.list("-created_date");
  for (const row of atuais || []) {
    if (row?.vasilhame_id) existentes.add(row.vasilhame_id);
  }
  const faltantes = pendentes.filter((v) => !existentes.has(v.id));
  if (faltantes.length === 0) return [];

  let filtro = null;
  try {
    filtro = await getFiltroEmUso(entitiesApi);
  } catch {
    filtro = null;
  }
  const payloads = faltantes.map((vasilhame) => {
    const payload = buildFiltracaoFromVasilhame(vasilhame, {
      codigo: vasilhame.codigo || vasilhame.numero_op || "",
      transbordo_id: vasilhame.transbordo_id,
      filtro_id: filtro?.id ?? null,
      filtro_codigo: filtro?.codigo ?? "",
    });
    const volume = volumeExibidoDoVasilhame(vasilhame);
    if (volume > 0) payload.volume = volume;
    return payload;
  });
  const created = await entitiesApi.filtracoes.bulkCreate(payloads);
  return Array.isArray(created) ? created : [];
}

async function recuperarFiltracoesAusentes(entitiesApi, vasilhames, filtracoes) {
  if (recuperacaoFiltracoesEmAndamento) {
    const emAndamento = await recuperacaoFiltracoesEmAndamento.catch(() => []);
    const existentes = new Set(
      (filtracoes || []).map((f) => f?.vasilhame_id).filter(Boolean)
    );
    return (emAndamento || []).filter((row) => row?.vasilhame_id && !existentes.has(row.vasilhame_id));
  }
  recuperacaoFiltracoesEmAndamento = recuperarFiltracoesDeTanquesValidados(
    entitiesApi,
    vasilhames,
    filtracoes
  ).finally(() => {
    recuperacaoFiltracoesEmAndamento = null;
  });
  try {
    return await recuperacaoFiltracoesEmAndamento;
  } catch (err) {
    console.error(
      "[Filtração] Falha ao recuperar tanques validados na Filtração:",
      err
    );
    return [];
  }
}

/**
 * Lista de filtrações só com tanques operacionais.
 * Usada na Home e no badge de pendentes, sem reescrever volume.
 */
export async function listFiltracoesOperacionais(
  entitiesApi,
  sort = "-created_date"
) {
  let filtracoes = await entitiesApi.filtracoes.list(sort);
  const vasList = await entitiesApi.vasilhames.list();
  const vasById = await mapVasilhamesDasFiltracoes(entitiesApi, filtracoes, vasList);
  const recuperadas = await recuperarFiltracoesAusentes(entitiesApi, vasList, filtracoes);
  if (recuperadas.length > 0) {
    filtracoes = [...recuperadas, ...(filtracoes || [])];
  }
  return filtrarFiltracoesOperacionais(filtracoes, vasById);
}

function isMissingFiltracaoOmitidaColumn(err) {
  return /filtracao_omitida/i.test(String(err?.message || err || ""));
}

/**
 * Marca o vasilhame para não voltar automaticamente à Filtração após exclusão.
 * Sem coluna no banco (migração pendente), falha de forma silenciosa e controlada.
 */
export async function markFiltracaoOmitida(entitiesApi, vasilhameId) {
  if (!vasilhameId || !entitiesApi?.vasilhames?.update) return false;
  try {
    await entitiesApi.vasilhames.update(vasilhameId, { filtracao_omitida: true });
    return true;
  } catch (err) {
    if (isMissingFiltracaoOmitidaColumn(err)) {
      console.warn(
        "[Filtração] Coluna filtracao_omitida ausente — execute sql/100_01_vasilhames_filtracao_omitida.sql"
      );
      return false;
    }
    throw err;
  }
}

/** Reabilita sync automático (ex.: botão Enviar para Filtração). */
export async function clearFiltracaoOmitida(entitiesApi, vasilhameId) {
  if (!vasilhameId || !entitiesApi?.vasilhames?.update) return false;
  try {
    await entitiesApi.vasilhames.update(vasilhameId, { filtracao_omitida: false });
    return true;
  } catch (err) {
    if (isMissingFiltracaoOmitidaColumn(err)) return false;
    throw err;
  }
}

/** Monta payload de filtração a partir de um vasilhame persistido. */
export function buildFiltracaoFromVasilhame(vasilhame, extras = {}) {
  return {
    vasilhame_id: vasilhame.id,
    transbordo_id: vasilhame.transbordo_id || extras.transbordo_id || null,
    codigo: vasilhame.codigo || extras.codigo || "",
    placa: vasilhame.placa || "",
    barril: vasilhame.barril || "",
    produto_id: vasilhame.produto_id || null,
    produto_codigo: vasilhame.produto_codigo || "",
    produto_nome: vasilhame.produto_nome || "",
    cliente_id: vasilhame.cliente_id || null,
    cliente_nome: vasilhame.cliente_nome || "",
    lote: vasilhame.lote || "",
    composicao: vasilhame.composicao || [],
    volume: vasilhame.volume || 0,
    filtro_id: extras.filtro_id ?? null,
    filtro_codigo: extras.filtro_codigo ?? "",
    sae: extras.sae ?? null,
    particulas_6: extras.particulas_6 ?? null,
    particulas_14: extras.particulas_14 ?? null,
    particulas_21: extras.particulas_21 ?? null,
    particulas_38: extras.particulas_38 ?? null,
    particulas_70: extras.particulas_70 ?? null,
    ...(extras.resultado_lancado_em
      ? { resultado_lancado_em: extras.resultado_lancado_em }
      : {}),
  };
}

/** Busca o cartucho com status Em uso (no máximo um esperado). */
export async function getFiltroEmUso(entities) {
  const list = await entities.elementos_filtrantes.filter({ status: "Em uso" });
  return list[0] || null;
}

/**
 * Coloca um elemento Em uso.
 * O que estava Em uso passa automaticamente para Descartado.
 * Filtrações pendentes de análise acompanham o novo cartucho.
 */
export async function promoverFiltroEmUso(entities, elementoId, elementosAtuais = []) {
  if (!elementoId) return null;
  const lista =
    elementosAtuais.length > 0
      ? elementosAtuais
      : await entities.elementos_filtrantes.list();
  const anteriores = lista.filter(
    (e) => e.status === "Em uso" && e.id !== elementoId
  );
  await Promise.all(
    anteriores.map((e) =>
      entities.elementos_filtrantes.update(e.id, { status: "Descartado" })
    )
  );
  const promoted = await entities.elementos_filtrantes.update(elementoId, {
    status: "Em uso",
  });
  const atual = lista.find((e) => e.id === elementoId);
  const filtro = {
    id: promoted?.id || elementoId,
    codigo: promoted?.codigo || atual?.codigo || "",
  };
  try {
    await vincularFiltroPendenteAoFiltroEmUso(entities, filtro);
  } catch (err) {
    console.error(
      "[Filtração] Falha ao atualizar filtro dos pendentes de análise:",
      err
    );
  }
  return promoted;
}

export const STATUS_ELEMENTO = ["Em uso", "Almoxarifado", "Descartado"];

export function statusElementoBadgeClass(status) {
  if (status === "Em uso") return "bg-green-100 text-green-800";
  if (status === "Descartado") return "bg-red-100 text-red-800";
  return "bg-slate-100 text-slate-700";
}

/** Próximos códigos F00N — síncrono só para preview UI. */
export function generateProximosCodigosFiltro(existentes, quantidade) {
  const nums = (existentes || [])
    .map((e) => e.codigo)
    .filter(Boolean)
    .map((c) => parseInt(String(c).replace(/\D/g, ""), 10))
    .filter((n) => !Number.isNaN(n));
  let max = nums.length > 0 ? Math.max(...nums) : 0;
  const qtd = Math.max(0, Math.round(Number(quantidade) || 0));
  const codigos = [];
  for (let i = 0; i < qtd; i++) {
    max += 1;
    codigos.push(`F${String(max).padStart(3, "0")}`);
  }
  return codigos;
}

/** Alocação atômica via sequence (preferida na criação). */
export async function allocateProximosCodigosFiltro(existentes, quantidade) {
  const { allocateFiltroCodigos } = await import("@transbordo/lib/allocateBusinessCodes");
  return allocateFiltroCodigos(quantidade, existentes);
}

/** Soma volumes das filtrações vinculadas a cada cartucho. */
export function volumeTotalPorFiltro(filtracoes = []) {
  const map = new Map();
  for (const f of filtracoes) {
    if (!f.filtro_id) continue;
    map.set(f.filtro_id, (map.get(f.filtro_id) || 0) + (Number(f.volume) || 0));
  }
  return map;
}

/** SAE informado — o tanque deixa de estar pendente de resultado. */
export function filtracaoTemSae(filtracao) {
  return filtracao?.sae !== null && filtracao?.sae !== undefined && filtracao?.sae !== "";
}

function filtroPendentePatch(filtracao, filtro) {
  if (!filtracao?.id || !filtro?.id || filtracaoTemSae(filtracao)) return null;
  const codigo = filtro.codigo || "";
  if (
    filtracao.filtro_id === filtro.id &&
    String(filtracao.filtro_codigo || "") === String(codigo)
  ) {
    return null;
  }
  return { id: filtracao.id, filtro_id: filtro.id, filtro_codigo: codigo };
}

/** Espelha o cartucho Em uso só nas filtrações ainda sem SAE. */
export function aplicarFiltroEmUsoNasPendentes(filtracoes = [], filtro) {
  if (!filtro?.id) return filtracoes || [];
  return (filtracoes || []).map((filtracao) => {
    const patch = filtroPendentePatch(filtracao, filtro);
    if (!patch) return filtracao;
    return {
      ...filtracao,
      filtro_id: patch.filtro_id,
      filtro_codigo: patch.filtro_codigo,
    };
  });
}

/**
 * Grava o filtro Em uso nas filtrações pendentes de análise.
 * Tanques já analisados mantêm o cartucho histórico.
 */
export async function vincularFiltroPendenteAoFiltroEmUso(
  entities,
  filtro,
  { filtracoes = null, persist = true } = {}
) {
  const list = filtracoes || (await entities.filtracoes.list("-created_date"));
  const rows = aplicarFiltroEmUsoNasPendentes(list, filtro);
  const patches = [];
  for (const filtracao of list || []) {
    const patch = filtroPendentePatch(filtracao, filtro);
    if (patch) patches.push(patch);
  }
  if (persist && patches.length > 0 && entities?.filtracoes) {
    if (entities.filtracoes.bulkUpdate) {
      await entities.filtracoes.bulkUpdate(patches);
    } else {
      await Promise.all(
        patches.map(({ id, ...changes }) => entities.filtracoes.update(id, changes))
      );
    }
  }
  return { rows, patches };
}

/**
 * Instante do último lançamento de resultado SAE.
 * Sem a coluna dedicada, usa a última alteração da linha.
 */
export function filtracaoResultadoLancadoEm(filtracao) {
  const raw =
    filtracao?.resultado_lancado_em ||
    filtracao?.updated_at ||
    filtracao?.created_at ||
    filtracao?.created_date ||
    null;
  const time = raw ? new Date(raw).getTime() : 0;
  return Number.isFinite(time) ? time : 0;
}

/** Mais recente primeiro. Empate preserva a ordem original. */
export function compareFiltracaoPorResultado(a, b) {
  return filtracaoResultadoLancadoEm(b) - filtracaoResultadoLancadoEm(a);
}

function composicaoSignature(composicao) {
  return (composicao || [])
    .map((c) => {
      const lote = String(c?.lote || "").trim();
      const litros = roundVolume(c?.quantidade_l || 0);
      const op = String(c?.transbordo_codigo || "").trim();
      return `${lote}|${litros}|${op}`;
    })
    .sort()
    .join(";");
}

function sameVolume(a, b) {
  return Math.abs(roundVolume(a) - roundVolume(b)) < 0.0005;
}

/** Itens de saída convencional agrupados pelo vasilhame, como na grade de Vasilhames. */
export function indexSaidaItemsByVasilhame(saidas = []) {
  const map = new Map();
  for (const saida of saidas || []) {
    for (const item of saida?.itens || []) {
      if (item?.tipo !== "convencional" || !item.vasilhame_id) continue;
      const list = map.get(item.vasilhame_id) || [];
      list.push({ saida, item });
      map.set(item.vasilhame_id, list);
    }
  }
  return map;
}

/**
 * Volume exibido na grade de Vasilhames para o tanque ligado à filtração.
 * Expedido zera o cadastro; a grade recupera o conteúdo (saída, composição ou OP).
 * Devolve 0 quando não há conteúdo recuperável — o espelho não deve apagar o volume.
 */
export function volumeExibidoDoVasilhame(vasilhame, ctx = {}) {
  if (!vasilhame) return 0;
  const display = resolveVasilhameExpedidoDisplay(vasilhame, {
    linkedItems: ctx.linkedItems || [],
    transbordos: ctx.transbordos || [],
  });
  return roundVolume(display?.volume || 0);
}

function sameText(a, b) {
  return String(a ?? "").trim() === String(b ?? "").trim();
}

/**
 * Identidade comercial gravada no vasilhame (só deste tanque).
 * Sem produto no tanque, não apaga o que já está na filtração.
 */
function produtoSnapshotPatch(filtracao, vasilhame) {
  const produtoId = vasilhame?.produto_id || null;
  const produtoCodigo = vasilhame?.produto_codigo || "";
  const produtoNome = String(vasilhame?.produto_nome || "").trim();
  if (!produtoId && !produtoNome && !String(produtoCodigo).trim()) return {};

  const patch = {};
  if (!sameText(filtracao?.produto_id, produtoId)) patch.produto_id = produtoId;
  if (!sameText(filtracao?.produto_codigo, produtoCodigo)) {
    patch.produto_codigo = produtoCodigo;
  }
  if (!sameText(filtracao?.produto_nome, produtoNome)) {
    patch.produto_nome = produtoNome;
  }
  return patch;
}

/** Nº placa e nº barril deste tanque. Placa vazia não apaga a filtração. */
function identificacaoSnapshotPatch(filtracao, vasilhame) {
  const patch = {};
  const placa = String(vasilhame?.placa || "").trim();
  const barril = String(vasilhame?.barril || "").trim();
  if (placa && !sameText(filtracao?.placa, placa)) patch.placa = placa;
  if (!sameText(filtracao?.barril, barril)) patch.barril = barril;
  return patch;
}

/**
 * Ajusta produto, placa, barril, volume, composição e lote da filtração ao vasilhame.
 * Não mexe em SAE, partículas ou filtro.
 * Produto, placa e barril acompanham o tanque mesmo quando o volume exibido é zero.
 */
export function mirrorFiltracaoFromVasilhame(filtracao, vasilhame, ctx = {}) {
  if (!filtracao || !vasilhame) return { row: filtracao, patch: null };

  const patch = {
    ...produtoSnapshotPatch(filtracao, vasilhame),
    ...identificacaoSnapshotPatch(filtracao, vasilhame),
  };

  const volume = volumeExibidoDoVasilhame(vasilhame, ctx);
  if (volume > 0) {
    const composicao =
      Array.isArray(vasilhame.composicao) && vasilhame.composicao.length > 0
        ? vasilhame.composicao
        : filtracao.composicao || [];
    const lote =
      getDominantLote(composicao) || vasilhame.lote || filtracao.lote || "";

    if (!sameVolume(filtracao.volume, volume)) patch.volume = volume;
    if (composicaoSignature(filtracao.composicao) !== composicaoSignature(composicao)) {
      patch.composicao = composicao;
    }
    if (lote && String(lote) !== String(filtracao.lote || "")) patch.lote = lote;
  }

  if (Object.keys(patch).length === 0) return { row: filtracao, patch: null };

  return {
    row: { ...filtracao, ...patch },
    patch: { id: filtracao.id, ...patch },
  };
}

/**
 * Reescreve filtrações cujo produto, placa, barril ou volume ficou para trás do tanque.
 */
export async function alignFiltracoesComVasilhames(
  entities,
  {
    vasilhames = null,
    filtracoes = null,
    saidas = null,
    transbordos = null,
    persist = true,
  } = {}
) {
  const [vasList, filList, saidaList, transList] = await Promise.all([
    vasilhames ? Promise.resolve(vasilhames) : entities.vasilhames.list(),
    filtracoes ? Promise.resolve(filtracoes) : entities.filtracoes.list("-created_date"),
    saidas ? Promise.resolve(saidas) : entities.saidas.list("-created_date").catch(() => []),
    transbordos ? Promise.resolve(transbordos) : entities.transbordos.list().catch(() => []),
  ]);

  const vasById = await mapVasilhamesDasFiltracoes(entities, filList, vasList);
  const recuperadas = persist
    ? await recuperarFiltracoesAusentes(entities, vasList, filList)
    : [];
  const filListCompleta =
    recuperadas.length > 0 ? [...recuperadas, ...(filList || [])] : filList || [];
  const saidaByVas = indexSaidaItemsByVasilhame(saidaList);
  const rows = [];
  const patches = [];
  const cabecalhoIds = [];

  for (const filtracao of filListCompleta) {
    const vasilhame = vasById.get(filtracao.vasilhame_id);
    if (filtracaoDeCabecalhoValidacao(filtracao, vasilhame)) {
      if (filtracao?.id) cabecalhoIds.push(filtracao.id);
      continue;
    }
    const mirrored = mirrorFiltracaoFromVasilhame(filtracao, vasilhame, {
      linkedItems: saidaByVas.get(filtracao.vasilhame_id) || [],
      transbordos: transList || [],
    });
    if (vasilhame?.fracionado === true) continue;
    rows.push({
      ...mirrored.row,
      // Mesma regra da tela de Vasilhames: data do transbordo (não created_at da filtração)
      data_operacao:
        resolveVasilhameData(vasilhame, transList) ||
        mirrored.row?.created_at ||
        mirrored.row?.created_date ||
        null,
    });
    if (mirrored.patch) patches.push(mirrored.patch);
  }

  if (persist && cabecalhoIds.length > 0) {
    try {
      await removerFiltracoesDeCabecalho(entities, cabecalhoIds);
    } catch (err) {
      console.error(
        "[Filtração] Falha ao remover espelhos de cabeçalho de validação:",
        err
      );
    }
  }

  if (persist && patches.length > 0) {
    try {
      await entities.filtracoes.bulkUpdate(patches);
    } catch (err) {
      console.error("[Transbordo] Falha ao alinhar volume das filtrações:", err);
    }
  }

  return { rows, patches, removedCabecalhos: cabecalhoIds };
}

/** Campos espelhados do vasilhame (sem sobrescrever SAE/partículas). */
export function syncFiltracaoFromVasilhame(vasilhame, ctx = {}) {
  const volume = volumeExibidoDoVasilhame(vasilhame, ctx);
  return {
    codigo: vasilhame.codigo || "",
    placa: vasilhame.placa || "",
    barril: vasilhame.barril || "",
    produto_id: vasilhame.produto_id || null,
    produto_codigo: vasilhame.produto_codigo || "",
    produto_nome: vasilhame.produto_nome || "",
    cliente_id: vasilhame.cliente_id || null,
    cliente_nome: vasilhame.cliente_nome || "",
    lote: getDominantLote(vasilhame.composicao) || vasilhame.lote || "",
    composicao: vasilhame.composicao || [],
    volume: volume > 0 ? volume : vasilhame.volume || 0,
  };
}

/**
 * Extrai SAE / partículas / filtro já lançados.
 * Usado para não voltar o tanque a "Pendente" ao reeditar o OP.
 */
export function extractFiltracaoAnalise(filtracao) {
  if (!filtracao) return null;
  const hasSae = filtracaoTemSae(filtracao);
  const hasParticulas = PARTICULA_TAMANHOS.some((p) => {
    const v = filtracao[p.key];
    return v !== null && v !== undefined && v !== "";
  });
  const hasFiltro = !!(filtracao.filtro_id || String(filtracao.filtro_codigo || "").trim());
  if (!hasSae && !hasParticulas && !hasFiltro) return null;

  const analise = {
    sae: filtracao.sae ?? null,
    particulas_6: filtracao.particulas_6 ?? null,
    particulas_14: filtracao.particulas_14 ?? null,
    particulas_21: filtracao.particulas_21 ?? null,
    particulas_38: filtracao.particulas_38 ?? null,
    particulas_70: filtracao.particulas_70 ?? null,
  };
  // Só devolve filtro se já havia vínculo — evita apagar o "Em uso" no recreate.
  if (filtracao.filtro_id) {
    analise.filtro_id = filtracao.filtro_id;
    analise.filtro_codigo = filtracao.filtro_codigo || "";
  }
  if (filtracao.resultado_lancado_em) {
    analise.resultado_lancado_em = filtracao.resultado_lancado_em;
  }
  return analise;
}

/**
 * Snapshot das análises antes de apagar/recriar tanques do OP.
 * Indexa por placa+barril e guarda ordem para fallback se a placa mudar.
 */
export async function snapshotFiltracaoAnalises(
  entitiesApi,
  { vasilhameIds = [], transbordoId = null } = {}
) {
  const byKey = new Map();
  const ordered = [];
  const seen = new Set();

  const add = (filtracao) => {
    if (!filtracao?.id || seen.has(filtracao.id)) return;
    seen.add(filtracao.id);
    const analise = extractFiltracaoAnalise(filtracao);
    if (!analise) return;
    const key = placaKey(filtracao.placa, filtracao.barril);
    byKey.set(key, analise);
    ordered.push({ key, analise });
  };

  if (transbordoId) {
    const byTb = await entitiesApi.filtracoes.filter({
      transbordo_id: transbordoId,
    });
    for (const row of byTb || []) add(row);
  }

  for (const id of vasilhameIds || []) {
    if (!id) continue;
    const list = await entitiesApi.filtracoes.filter({ vasilhame_id: id });
    for (const row of list || []) add(row);
  }

  return { byKey, ordered };
}

/**
 * Consome análise preservada do snapshot (placa+barril, senão próxima na ordem).
 */
export function takePreservedFiltracaoAnalise(preservadas, vasilhame) {
  if (!preservadas?.byKey) return {};
  const key = placaKey(vasilhame?.placa, vasilhame?.barril);
  if (preservadas.byKey.has(key)) {
    const analise = preservadas.byKey.get(key);
    preservadas.byKey.delete(key);
    preservadas.ordered = (preservadas.ordered || []).filter((o) => o.key !== key);
    return analise || {};
  }
  if (preservadas.ordered?.length) {
    const next = preservadas.ordered.shift();
    if (next?.key) preservadas.byKey.delete(next.key);
    return next?.analise || {};
  }
  return {};
}

/**
 * Confirma se o tanque foi excluído da Filtração (flag pode faltar no objeto em memória).
 */
async function resolveFiltracaoOmitida(entities, vasilhame) {
  if (vasilhame?.filtracao_omitida === true) return true;
  if (vasilhame?.filtracao_omitida === false) return false;
  if (!vasilhame?.id || !entities?.vasilhames?.get) return false;
  try {
    const fresh = await entities.vasilhames.get(vasilhame.id);
    return fresh?.filtracao_omitida === true;
  } catch (err) {
    if (isMissingFiltracaoOmitidaColumn(err)) return false;
    throw err;
  }
}

/**
 * Cria ou atualiza registro de filtração ligado a um vasilhame.
 * Ignora Tankagem, outros tipos, tanque fracionado e tanque omitido na Filtração.
 * Em update, nunca sobrescreve SAE / partículas.
 * Pendente de análise acompanha o filtro Em uso informado em extras.
 * Analisada mantém o filtro já lançado.
 */
export async function upsertFiltracaoForVasilhame(entities, vasilhame, extras = {}) {
  if (!vasilhame?.id || !isFiltracaoElegivel(vasilhame)) return null;
  const existing = await entities.filtracoes.filter({ vasilhame_id: vasilhame.id });
  if (existing.length > 0) {
    const patch = syncFiltracaoFromVasilhame(vasilhame);
    if (!filtracaoTemSae(existing[0]) && extras.filtro_id) {
      patch.filtro_id = extras.filtro_id;
      patch.filtro_codigo = extras.filtro_codigo || "";
    } else if (!existing[0].filtro_id && extras.filtro_id) {
      patch.filtro_id = extras.filtro_id;
      patch.filtro_codigo = extras.filtro_codigo || "";
    }
    return entities.filtracoes.update(existing[0].id, patch);
  }
  // Antes de recriar, confirma omissão (listagens sem a coluna chegam com undefined).
  if (await resolveFiltracaoOmitida(entities, vasilhame)) return null;
  return entities.filtracoes.create(
    buildFiltracaoFromVasilhame(vasilhame, extras)
  );
}

/**
 * Envio pontual de um tanque para a tela de Filtração.
 * Independente da flag `filtrado` do produto — correção operacional
 * (ex.: produto marcado depois do transbordo).
 * Respeita elegibilidade: tipo Vasilhame e não fracionado.
 *
 * @returns {{ ok: boolean, status: string, filtracao: object|null }}
 */
export async function enviarVasilhameParaFiltracao(entitiesApi, vasilhame) {
  if (!vasilhame?.id) {
    return { ok: false, status: "invalid", filtracao: null };
  }
  if ((vasilhame.tipo || "") !== "Vasilhame") {
    return { ok: false, status: "tipo_invalido", filtracao: null };
  }
  if (vasilhame.fracionado === true) {
    return { ok: false, status: "fracionado", filtracao: null };
  }
  if (
    isCabecalhoValidacaoNaoOperacional(vasilhame) ||
    String(vasilhame.validacao || "").trim().toUpperCase() === "PENDENTE"
  ) {
    return { ok: false, status: "cabecalho_validacao", filtracao: null };
  }

  const existing = await entitiesApi.filtracoes.filter({
    vasilhame_id: vasilhame.id,
  });
  if (existing.length > 0) {
    return { ok: true, status: "already_exists", filtracao: existing[0] };
  }

  // Exclusão anterior na Filtração não bloqueia reenvio manual.
  await clearFiltracaoOmitida(entitiesApi, vasilhame.id);

  const filtro = await getFiltroEmUso(entitiesApi);
  const created = await entitiesApi.filtracoes.create(
    buildFiltracaoFromVasilhame(vasilhame, {
      codigo: vasilhame.codigo,
      transbordo_id: vasilhame.transbordo_id,
      filtro_id: filtro?.id ?? null,
      filtro_codigo: filtro?.codigo ?? "",
    })
  );
  return { ok: true, status: "created", filtracao: created };
}
