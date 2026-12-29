/**
 * Helpers de destinos unitários (IBC / Bombona / Tambor).
 * Esses tipos passam a gerar registro em Vasilhames (não no Estoque).
 * Funções de estoque embalado legado são mantidas para compatibilidade.
 */

import {
  roundMass,
  roundVolume,
  parseDensidade,
  qtdEmbalagensFromVolume,
} from "@transbordo/lib/format";
import { calculateFIFOAllocation } from "@transbordo/lib/fifo";
import {
  getDominantLote,
  mergeComposicao,
} from "@transbordo/lib/vasilhameComposicao";
import { entities } from "@transbordo/services/entities";
import { relinkSaidasVasilhameIds } from "@transbordo/lib/vasilhameSaidaLink";
import {
  isDestinoEstoqueEmbalado,
  isVasilhameLegadoEmbalado,
  buildPlacaEmbalagens,
  getQuantidadeEmbalagensFromVasilhame,
  getVolumePorEmbalagemFromVasilhame,
  VOLUME_PADRAO_EMBALAGEM,
} from "@transbordo/lib/tiposEmbalagem";
import { resolveNomeProdutoVasilhame } from "@transbordo/lib/produtoNomeVasilhame";

export {
  TIPOS_EMBALAGEM_DESTINO,
  TIPOS_EMBALAGEM_ESTOQUE,
  TIPOS_NAO_VASILHAME,
  VOLUME_PADRAO_EMBALAGEM,
  isDestinoEstoqueEmbalado,
  isDestinoEmbalagemUnitaria,
  isVasilhameLegadoEmbalado,
  labelTipoEmbalagem,
  buildPlacaEmbalagens,
  getQuantidadeEmbalagensFromVasilhame,
  getVolumePorEmbalagemFromVasilhame,
} from "@transbordo/lib/tiposEmbalagem";


/** Chave estável para localizar/apagar estoque gerado por um transbordo. */
export function estoqueGrupoDoTransbordo(transbordoId) {
  return `TB:${transbordoId}`;
}

/**
 * Identifica estoque legado gerado por destino unitário de OP de transbordo (TB:uuid).
 * Entradas normais de recebimento embalado (ex.: One Way IBC, Tambor, Bombona) NÃO possuem
 * transbordo_id nem grupo_entrada "TB:" e NUNCA devem ser tratadas como estoque de transbordo.
 */
export function isEstoqueEmbalagemUnitaria(estoqueItem) {
  if (!estoqueItem?.embalado) return false;
  const lote = estoqueItem.lotes?.[0] || {};
  const grupo = String(estoqueItem.grupo_entrada || "");
  const isFromTransbordo =
    Boolean(estoqueItem.transbordo_id || lote.transbordo_id) ||
    grupo.startsWith("TB:");
  if (!isFromTransbordo) return false;

  const tipo = lote.tipo_embalagem || estoqueItem.tipo_embalagem || "";
  if (isDestinoEstoqueEmbalado(tipo) || isVasilhameLegadoEmbalado(tipo)) {
    return true;
  }
  // Estoque criado por OP de transbordo (TB:uuid) com qtd de embalagens
  if (
    Number(estoqueItem.quantidade_embalagens) > 0 ||
    Number(lote.quantidade_embalagens) > 0
  ) {
    return true;
  }
  return false;
}

const nullIfEmpty = (v) => (v === "" || v === undefined ? null : v);

/**
 * Resolve o estoque/entrada de origem predominante (FIFO) para copiar NF, datas e preço.
 */
function resolveOrigemEstoque(comp, origens, estoqueById) {
  const ranked = [...(comp || [])].sort(
    (a, b) => (b.quantidade_l || 0) - (a.quantidade_l || 0)
  );
  for (const c of ranked) {
    const o = origens[c.origem_index];
    if (!o?.entrada_id) continue;
    const est = estoqueById.get(o.entrada_id);
    if (est) return { origem: o, estoque: est };
  }
  for (const o of origens || []) {
    if (!o?.entrada_id) continue;
    const est = estoqueById.get(o.entrada_id);
    if (est) return { origem: o, estoque: est };
  }
  return { origem: origens?.[0] || null, estoque: null };
}

/**
 * Monta um único registro de estoque Embalado para o destino
 * (N tambores/IBCs = 1 linha com quantidade_embalagens = N).
 */
export function buildEstoqueEmbaladoFromDestino({
  payload,
  savedTransbordo,
  destino,
  destinoIndex,
  comp = [],
  origens = [],
  estoqueById = new Map(),
}) {
  const dens = parseDensidade(payload.densidade);
  const volumeTotal = roundVolume(destino.volume_total || destino.volume || 0);
  const volPorEmb = roundVolume(destino.volume_por_embalagem || 0);
  const qtdEmb =
    qtdEmbalagensFromVolume(volumeTotal, volPorEmb) ||
    Math.max(0, roundVolume(destino.quantidade_embalagens || 0));
  const pesoTotal =
    destino.peso_liquido != null && destino.peso_liquido !== ""
      ? roundMass(destino.peso_liquido)
      : dens > 0
        ? roundMass(volumeTotal * dens)
        : 0;
  const pesoPorEmbalagem =
    qtdEmb > 0 ? roundMass(pesoTotal / qtdEmb) : pesoTotal;

  const { origem, estoque: origemEstoque } = resolveOrigemEstoque(
    comp,
    origens,
    estoqueById
  );
  const origemLote = origemEstoque?.lotes?.[0] || null;
  const lote =
    getDominantLote(comp) ||
    origem?.lote ||
    origemEstoque?.lote ||
    "";

  const notaFiscal =
    origemEstoque?.nota_fiscal ||
    origemLote?.nota_fiscal ||
    null;
  const notaFiscalTroca =
    origemEstoque?.nota_fiscal_troca ||
    origemLote?.nota_fiscal_troca ||
    null;
  const preco =
    Number(origemEstoque?.preco_unitario) ||
    Number(origemLote?.preco_unitario) ||
    0;

  const entradaId = null; // não vincular à entrada de origem (evita sync/cascade misturar lotes)
  const lotePayload = {
    lote,
    quantidade: pesoTotal,
    unidade_medida: "kg",
    densidade: payload.densidade || origemEstoque?.densidade || "",
    embalado: true,
    peso_liquido: pesoPorEmbalagem,
    quantidade_embalagens: qtdEmb,
    nota_fiscal: notaFiscal,
    data_fabricacao:
      origemEstoque?.data_fabricacao || origemLote?.data_fabricacao || null,
    data_validade:
      origemLote?.validade_indeterminada ||
      origemEstoque?.lotes?.[0]?.validade_indeterminada
        ? null
        : origemEstoque?.data_validade || origemLote?.data_validade || null,
    validade_indeterminada: !!(
      origemLote?.validade_indeterminada ||
      origemEstoque?.lotes?.[0]?.validade_indeterminada
    ),
    preco_unitario: preco,
    produto_id: nullIfEmpty(payload.produto_id) || origemEstoque?.produto_id,
    produto_nome: payload.produto_nome || origemEstoque?.produto_nome || "",
    produto_codigo:
      payload.produto_codigo || origemEstoque?.produto_codigo || "",
    tipo_embalagem: destino.tipo_embalagem || "",
    volume_por_embalagem: roundVolume(destino.volume_por_embalagem || 0),
    volume_total: volumeTotal,
    transbordo_id: savedTransbordo.id,
    transbordo_codigo: savedTransbordo.codigo_transbordo || payload.codigo_transbordo || "",
    destino_index: destinoIndex,
    origem_estoque_id: origemEstoque?.id || origem?.entrada_id || null,
    ...(notaFiscalTroca != null ? { nota_fiscal_troca: notaFiscalTroca } : {}),
  };

  const record = {
    entrada_id: entradaId,
    entrada_codigo:
      origemEstoque?.entrada_codigo ||
      origem?.entrada_codigo ||
      savedTransbordo.codigo_transbordo ||
      "",
    grupo_entrada: estoqueGrupoDoTransbordo(savedTransbordo.id),
    cliente_id:
      nullIfEmpty(payload.cliente_id) ||
      nullIfEmpty(origemEstoque?.cliente_id),
    cliente_nome: payload.cliente_nome || origemEstoque?.cliente_nome || "",
    produto_id:
      nullIfEmpty(payload.produto_id) ||
      nullIfEmpty(origemEstoque?.produto_id),
    produto_nome: payload.produto_nome || origemEstoque?.produto_nome || "",
    produto_codigo:
      payload.produto_codigo || origemEstoque?.produto_codigo || "",
    nota_fiscal: notaFiscal,
    lote,
    densidade: payload.densidade || origemEstoque?.densidade || "",
    data_fabricacao: nullIfEmpty(
      origemEstoque?.data_fabricacao || origemLote?.data_fabricacao
    ),
    data_validade:
      origemLote?.validade_indeterminada ||
      origemEstoque?.validade_indeterminada ||
      origemEstoque?.lotes?.[0]?.validade_indeterminada
        ? null
        : nullIfEmpty(
            origemEstoque?.data_validade || origemLote?.data_validade
          ),
    validade_indeterminada: !!(
      origemLote?.validade_indeterminada ||
      origemEstoque?.validade_indeterminada ||
      origemEstoque?.lotes?.[0]?.validade_indeterminada
    ),
    saldo_inicial: pesoTotal,
    quantidade: pesoTotal,
    unidade_medida: "kg",
    saldo_final: pesoTotal,
    saldo_atual: pesoTotal,
    preco_unitario: preco,
    custo_total: roundMass(pesoTotal * preco),
    embalado: true,
    peso_liquido: pesoPorEmbalagem,
    quantidade_embalagens: qtdEmb,
    status_wms: origemEstoque?.status_wms || false,
    origem: origemEstoque?.origem || "transbordo",
    lotes: [lotePayload],
  };

  if (
    origemEstoque &&
    Object.prototype.hasOwnProperty.call(origemEstoque, "nota_fiscal_troca")
  ) {
    record.nota_fiscal_troca = notaFiscalTroca;
  }

  return record;
}

/** Remove estoque gerado por um transbordo (edit/delete). */
export async function deleteEstoqueDoTransbordo(transbordoId, entitiesApi = entities) {
  if (!transbordoId) return;
  await entitiesApi.estoque.deleteMany({
    transbordo_id: transbordoId,
  });
}

/**
 * Massa/volume já convertido em Estoque Embalado a partir deste registro de origem.
 * Usado no saldo da tela para não duplicar inventário (origem + embalado).
 */
export function calcTransbordadoParaEmbalado(estoqueItem, transbordos = []) {
  const id = estoqueItem?.id;
  if (!id) return 0;

  let total = 0;
  for (const t of transbordos || []) {
    const origens = t.origens || [];
    const destinos = t.destinos || [];
    if (!origens.some((o) => o.entrada_id === id)) continue;
    if (!destinos.some((d) => isDestinoEstoqueEmbalado(d.tipo_embalagem))) {
      continue;
    }

    const dens = parseDensidade(t.densidade);
    const { destinoCompositions } = calculateFIFOAllocation(
      origens,
      destinos,
      dens
    );
    const emKg = (estoqueItem.unidade_medida || "kg") === "kg";

    destinos.forEach((d, i) => {
      if (!isDestinoEstoqueEmbalado(d.tipo_embalagem)) return;
      for (const c of destinoCompositions[i] || []) {
        const o = origens[c.origem_index];
        if (o?.entrada_id !== id) continue;
        if (emKg) {
          total +=
            dens > 0
              ? Number(c.quantidade_l || 0) * dens
              : Number(c.quantidade_kg || 0);
        } else {
          total += Number(c.quantidade_l || 0);
        }
      }
    });
  }

  return roundMass(total);
}

/**
 * Migra Tambor/IBC/Bombona ainda na tela de Vasilhames para Estoque Embalado.
 * Desativada: embalagens unitárias passam a permanecer em Vasilhames.
 */
export async function migrateVasilhamesEmbaladosParaEstoque() {
  return { migratedGroups: 0, deletedVasilhames: 0, skipped: true };
}

/**
 * Move bombonas/tambores/IBC do Estoque Embalado para a tela de Vasilhames
 * e remove os registros correspondentes do estoque.
 */
export async function migrateEstoqueEmbaladoParaVasilhames(entitiesApi = entities) {
  const [estoqueList, vasilhames, transbordos] = await Promise.all([
    entitiesApi.estoque.list(),
    entitiesApi.vasilhames.list(),
    entitiesApi.transbordos.list(),
  ]);

  const candidatos = (estoqueList || []).filter(isEstoqueEmbalagemUnitaria);
  if (candidatos.length === 0) {
    return { migrated: 0, deletedEstoque: 0 };
  }

  const transbordoById = new Map((transbordos || []).map((t) => [t.id, t]));
  const existingKeys = new Set(
    (vasilhames || []).map((v) => {
      const tid = v.transbordo_id || "";
      const di = v.destino_index ?? "";
      const tipo = v.tipo || "";
      return `${tid}|${di}|${tipo}|${v.placa || ""}`;
    })
  );

  const toCreate = [];
  const toDeleteIds = [];

  for (const e of candidatos) {
    const lote = e.lotes?.[0] || {};
    // Defesa em profundidade: jamais migrar/excluir entrada normal de recebimento.
    const transbordoIdGuard =
      e.transbordo_id ||
      lote.transbordo_id ||
      (String(e.grupo_entrada || "").startsWith("TB:")
        ? e.grupo_entrada.slice(3)
        : null);
    if (!transbordoIdGuard) continue;

    const tipo =
      lote.tipo_embalagem ||
      e.tipo_embalagem ||
      "Bombona de 200 L";
    const qtdEmb = Math.max(
      1,
      Math.round(
        Number(e.quantidade_embalagens) ||
          Number(lote.quantidade_embalagens) ||
          0
      ) || 1
    );
    const volPorEmb = roundVolume(
      lote.volume_por_embalagem ||
        VOLUME_PADRAO_EMBALAGEM[tipo] ||
        0
    );
    const dens =
      parseDensidade(e.densidade) ||
      parseDensidade(lote.densidade);
    const volumeTotal = roundVolume(
      lote.volume_total ||
        (volPorEmb > 0 ? qtdEmb * volPorEmb : 0) ||
        (dens > 0 ? (Number(e.quantidade) || 0) / dens : 0)
    );
    const pesoTotal =
      dens > 0
        ? roundMass(volumeTotal * dens)
        : roundMass(
            (Number(e.peso_liquido) || 0) * qtdEmb ||
              Number(e.quantidade) ||
              0
          );

    const transbordoId =
      lote.transbordo_id ||
      (String(e.grupo_entrada || "").startsWith("TB:")
        ? e.grupo_entrada.slice(3)
        : null);
    const transbordo = transbordoId
      ? transbordoById.get(transbordoId)
      : null;
    const codigo =
      lote.transbordo_codigo ||
      transbordo?.codigo_transbordo ||
      e.entrada_codigo ||
      "EMB";
    const destinoIndex =
      lote.destino_index != null ? lote.destino_index : null;
    const placa = buildPlacaEmbalagens(qtdEmb, tipo);
    const key = `${transbordoId || ""}|${destinoIndex ?? ""}|${tipo}|${placa}`;

    toDeleteIds.push(e.id);

    // Já existe vasilhame correspondente → só remove estoque
    if (existingKeys.has(key)) continue;
    const alreadySameOp = (vasilhames || []).some(
      (v) =>
        v.transbordo_id &&
        transbordoId &&
        v.transbordo_id === transbordoId &&
        (v.destino_index == null ||
          destinoIndex == null ||
          Number(v.destino_index) === Number(destinoIndex)) &&
        isDestinoEstoqueEmbalado(v.tipo || "")
    );
    if (alreadySameOp) continue;

    const pesoPorEmb =
      qtdEmb > 0 ? roundMass(pesoTotal / qtdEmb) : pesoTotal;

    toCreate.push({
      codigo,
      transbordo_id: nullIfEmpty(transbordoId),
      origem: "transbordo",
      numero_op: codigo,
      placa,
      barril: "",
      tipo,
      produto_id: nullIfEmpty(e.produto_id),
      produto_nome:
        resolveNomeProdutoVasilhame({
          produto_codigo: e.produto_codigo,
          produto_nome: e.produto_nome,
        }) ||
        e.produto_nome ||
        "",
      produto_codigo: e.produto_codigo || "",
      cliente_id: nullIfEmpty(e.cliente_id),
      cliente_nome: e.cliente_nome || "",
      lote: e.lote || lote.lote || "",
      densidade: e.densidade || lote.densidade || "",
      volume: volumeTotal,
      tara: 0,
      peso_liquido: pesoTotal,
      peso_bruto: pesoTotal,
      lacres: "",
      eslinga: "",
      gps: "",
      menor_teste: null,
      status: Number(e.saldo_final ?? e.saldo_atual) > 0 ? "No Pátio" : "Expedido",
      data_saida: Number(e.saldo_final ?? e.saldo_atual) > 0 ? null : null,
      responsavel: "",
      fracionado: false,
      composicao: [
        {
          lote: e.lote || lote.lote || "",
          quantidade_l: volumeTotal,
          quantidade_kg: pesoTotal,
          quantidade_embalagens: qtdEmb,
          volume_por_embalagem: volPorEmb || pesoPorEmb,
          peso_liquido_embalagem: pesoPorEmb,
          transbordo_codigo: codigo,
          data: null,
        },
      ],
      destino_index: destinoIndex,
    });
    existingKeys.add(key);
  }

  if (toCreate.length > 0) {
    await entitiesApi.vasilhames.bulkCreate(toCreate);
  }

  for (const id of toDeleteIds) {
    await entitiesApi.estoque.delete(id);
  }

  return {
    migrated: toCreate.length,
    deletedEstoque: toDeleteIds.length,
  };
}

/**
 * Volume efetivo por embalagem (L) para diferenciar unidades cheias de fracionadas
 * (ex.: 1.000 L vs 411 L em One Way (IBC) não devem ser mesclados em "02 x").
 */
function unitVolumeKeyOfUnitario(row) {
  const vol = roundVolume(row?.volume || 0);
  const qtd = Math.max(1, getQuantidadeEmbalagensFromVasilhame(row) || 1);
  if (vol > 0) return String(roundVolume(vol / qtd));
  const volEmb = roundVolume(getVolumePorEmbalagemFromVasilhame(row) || 0);
  return volEmb > 0 ? String(volEmb) : "";
}

/**
 * Mescla N registros unitários do mesmo tipo e mesmo volume por unidade em 1 linha agregada
 * (ex.: 3× "01 x Bombonas" de 200 L → "03 x Bombonas de 200 L").
 * Unidades com volumes distintos (ex.: 1.000 L + 411 L) permanecem em linhas separadas.
 */
export function consolidateUnitarioVasilhameRecords(records = []) {
  const others = [];
  const byTipo = new Map();

  for (const row of records || []) {
    if (!isDestinoEstoqueEmbalado(row?.tipo || "")) {
      others.push(row);
      continue;
    }
    const tipo = String(row.tipo || "").trim();
    if (!tipo) {
      others.push(row);
      continue;
    }
    const key = `${tipo}|${unitVolumeKeyOfUnitario(row)}`;

    const existing = byTipo.get(key);
    if (!existing) {
      byTipo.set(key, {
        ...row,
        composicao: Array.isArray(row.composicao) ? [...row.composicao] : [],
      });
      continue;
    }

    const qtdAcc = getQuantidadeEmbalagensFromVasilhame(existing);
    const qtdAdd = getQuantidadeEmbalagensFromVasilhame(row);
    const qtdNova = Math.max(0, qtdAcc) + Math.max(0, qtdAdd);
    const volNova = roundVolume((existing.volume || 0) + (row.volume || 0));
    const pesoNova = roundMass(
      (existing.peso_liquido || 0) + (row.peso_liquido || 0)
    );
    const volPorEmb =
      getVolumePorEmbalagemFromVasilhame(existing) ||
      getVolumePorEmbalagemFromVasilhame(row) ||
      VOLUME_PADRAO_EMBALAGEM[existing.tipo] ||
      0;
    const composicaoMerged = mergeComposicao(
      existing.composicao,
      row.composicao || []
    );
    const composicao =
      composicaoMerged.length > 0
        ? composicaoMerged.map((c, i) =>
            i === 0
              ? {
                  ...c,
                  quantidade_embalagens: qtdNova,
                  volume_por_embalagem: volPorEmb || c.volume_por_embalagem,
                  ...(composicaoMerged.length === 1
                    ? {
                        quantidade_l: volNova,
                        quantidade_kg: pesoNova,
                      }
                    : {}),
                }
              : c
          )
        : [
            {
              lote: existing.lote || row.lote || "",
              quantidade_l: volNova,
              quantidade_kg: pesoNova,
              quantidade_embalagens: qtdNova,
              volume_por_embalagem: volPorEmb,
              transbordo_codigo:
                existing.numero_op || existing.codigo || row.numero_op || "",
              data: null,
            },
          ];

    byTipo.set(key, {
      ...existing,
      volume: volNova,
      peso_liquido: pesoNova,
      peso_bruto: roundMass((existing.tara || 0) + pesoNova),
      placa: buildPlacaEmbalagens(qtdNova || 1, existing.tipo),
      composicao,
      lote: getDominantLote(composicao) || existing.lote || row.lote || "",
      barril: "",
    });
  }

  return [...others, ...byTipo.values()];
}

function opKeyOfUnitario(v) {
  return (
    v?.transbordo_id ||
    String(v?.numero_op || "").trim() ||
    String(v?.codigo || "").trim() ||
    ""
  );
}

function statusKeyOfUnitario(v) {
  const status = (v?.status || "No Pátio").trim() || "No Pátio";
  const dataSaida = v?.data_saida ? String(v.data_saida).slice(0, 10) : "";
  // Expedidos no mesmo dia do mesmo OP unificam juntos; No Pátio sem data_saida.
  return `${status}|${dataSaida}`;
}

/**
 * Volume/peso efetivos para consolidação (Expedido com volume zerado
 * usa composição ou qtd × volume por embalagem).
 */
function unitarioTotalsForMerge(v) {
  let volume = roundVolume(v?.volume || 0);
  let peso = roundMass(v?.peso_liquido || 0);
  const qtd = Math.max(1, getQuantidadeEmbalagensFromVasilhame(v) || 1);
  const volPorEmb =
    getVolumePorEmbalagemFromVasilhame(v) ||
    VOLUME_PADRAO_EMBALAGEM[v?.tipo] ||
    0;

  if (volume <= 0) {
    const fromComp = (v?.composicao || []).reduce(
      (s, c) => s + (Number(c.quantidade_l) || 0),
      0
    );
    if (fromComp > 0) volume = roundVolume(fromComp);
    else if (volPorEmb > 0) volume = roundVolume(qtd * volPorEmb);
  }
  if (peso <= 0) {
    const fromComp = (v?.composicao || []).reduce(
      (s, c) => s + (Number(c.quantidade_kg) || 0),
      0
    );
    if (fromComp > 0) peso = roundMass(fromComp);
    else {
      const dens = parseDensidade(v?.densidade);
      if (dens > 0 && volume > 0) peso = roundMass(volume * dens);
    }
  }

  return {
    ...v,
    volume,
    peso_liquido: peso,
    peso_bruto: roundMass((Number(v?.tara) || 0) + peso),
    composicao:
      Array.isArray(v?.composicao) && v.composicao.length > 0
        ? v.composicao.map((c, i) =>
            i === 0
              ? {
                  ...c,
                  quantidade_embalagens:
                    Number(c.quantidade_embalagens) > 0
                      ? c.quantidade_embalagens
                      : qtd,
                  volume_por_embalagem:
                    Number(c.volume_por_embalagem) > 0
                      ? c.volume_por_embalagem
                      : volPorEmb,
                  quantidade_l: Number(c.quantidade_l) > 0 ? c.quantidade_l : volume,
                  quantidade_kg:
                    Number(c.quantidade_kg) > 0 ? c.quantidade_kg : peso,
                }
              : c
          )
        : [
            {
              lote: v?.lote || "",
              quantidade_l: volume,
              quantidade_kg: peso,
              quantidade_embalagens: qtd,
              volume_por_embalagem: volPorEmb,
              transbordo_codigo: v?.numero_op || v?.codigo || "",
              data: null,
            },
          ],
  };
}

/**
 * Consolida no banco bombonas/IBC/tambores duplicados do mesmo OP + tipo
 * (No Pátio e Expedido). Legado: N linhas "01 x …" → 1 linha "0N x …".
 */
export async function consolidateUnitarioVasilhamesDuplicados(entitiesApi = entities) {
  const list = await entitiesApi.vasilhames.list();
  const candidatos = (list || []).filter((v) =>
    isDestinoEstoqueEmbalado(v.tipo || "")
  );

  const groups = new Map();
  for (const v of candidatos) {
    const op = opKeyOfUnitario(v);
    if (!op) continue;
    const key = `${op}|${String(v.tipo || "").trim()}|${unitVolumeKeyOfUnitario(v)}|${statusKeyOfUnitario(v)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(v);
  }

  let mergedGroups = 0;
  let deleted = 0;
  const replacements = [];
  const details = [];

  for (const [, group] of groups) {
    if (group.length <= 1) continue;

    const sorted = [...group].sort((a, b) => {
      const da = new Date(a.created_at || a.created_date || 0).getTime();
      const db = new Date(b.created_at || b.created_date || 0).getTime();
      if (da !== db) return da - db;
      return String(a.id).localeCompare(String(b.id));
    });
    const [primary, ...others] = sorted;
    const prepared = sorted.map(unitarioTotalsForMerge);
    const consolidated = consolidateUnitarioVasilhameRecords(prepared)[0];
    if (!consolidated) continue;

    const qtd = getQuantidadeEmbalagensFromVasilhame(consolidated);
    const volPorEmb = getVolumePorEmbalagemFromVasilhame(consolidated);
    const status = primary.status || "No Pátio";
    const dataSaida =
      primary.data_saida ||
      others.find((o) => o.data_saida)?.data_saida ||
      null;

    const consolidatedComp = consolidated.composicao || [];
    await entitiesApi.vasilhames.update(primary.id, {
      volume: consolidated.volume,
      peso_liquido: consolidated.peso_liquido,
      peso_bruto: consolidated.peso_bruto,
      placa: buildPlacaEmbalagens(qtd || 1, primary.tipo),
      barril: "",
      lote: consolidated.lote || primary.lote || "",
      status,
      data_saida: dataSaida,
      composicao: consolidatedComp.map((c, i) =>
        i === 0
          ? {
              ...c,
              quantidade_embalagens: qtd,
              volume_por_embalagem: volPorEmb || c.volume_por_embalagem,
              ...(consolidatedComp.length === 1
                ? {
                    quantidade_l: consolidated.volume,
                    quantidade_kg: consolidated.peso_liquido,
                  }
                : {}),
            }
          : c
      ),
    });

    for (const o of others) {
      replacements.push({ from: o.id, to: primary.id });
      await entitiesApi.vasilhames.delete(o.id);
      deleted += 1;
    }
    mergedGroups += 1;
    details.push({
      keepId: primary.id,
      op: opKeyOfUnitario(primary),
      tipo: primary.tipo,
      status,
      qtd,
      volume: consolidated.volume,
      removed: others.length,
    });
  }

  if (replacements.length > 0) {
    await relinkSaidasVasilhameIds(replacements, entitiesApi);
  }

  return { mergedGroups, deleted, details };
}

/**
 * Desfaz consolidação indevida de destinos unitários com volumes distintos
 * (ex.: 1.000 L + 411 L do mesmo OP que haviam sido mesclados em 1 linha "02 x").
 * Idempotente: atua apenas quando há 1 registro No Pátio para 2+ grupos de volume no OP.
 */
export async function splitConsolidatedUnitarioVasilhames(
  vasilhames = [],
  transbordos = [],
  entitiesApi = entities
) {
  let updated = 0;
  let created = 0;

  for (const t of transbordos || []) {
    const destinos = Array.isArray(t?.destinos) ? t.destinos : [];
    if (destinos.length < 2) continue;

    // Agrupa destinos unitários do OP por tipo
    const destinosByTipo = new Map();
    destinos.forEach((d, idx) => {
      const tipo = String(d?.tipo_embalagem || "").trim();
      if (!isDestinoEstoqueEmbalado(tipo)) return;
      if (!destinosByTipo.has(tipo)) destinosByTipo.set(tipo, []);
      destinosByTipo.get(tipo).push({ destino: d, destinoIndex: idx });
    });

    for (const [tipo, entries] of destinosByTipo) {
      if (entries.length < 2) continue;

      const dens = parseDensidade(t.densidade);
      // Agrupa por volume por embalagem (igual a consolidateUnitarioVasilhameRecords)
      const expectedGroups = [];
      const groupMap = new Map();
      for (const { destino: d, destinoIndex } of entries) {
        const vol = roundVolume(d.volume_total || d.volume || 0);
        if (vol <= 0) continue;
        const volPorEmb = roundVolume(
          d.volume_por_embalagem || VOLUME_PADRAO_EMBALAGEM[tipo] || 0
        );
        const qtd =
          qtdEmbalagensFromVolume(vol, volPorEmb) ||
          Math.max(1, Math.ceil(Number(d.quantidade_embalagens) || 1));
        const peso =
          d.peso_liquido != null && d.peso_liquido !== ""
            ? roundMass(d.peso_liquido)
            : dens > 0
              ? roundMass(vol * dens)
              : 0;
        const unitVolKey = String(roundVolume(vol / Math.max(1, qtd)));
        if (!groupMap.has(unitVolKey)) {
          const item = {
            destinoIndex,
            qtd,
            volume: vol,
            peso_liquido: peso,
            volPorEmb,
            lote: d.lote || "",
          };
          groupMap.set(unitVolKey, item);
          expectedGroups.push(item);
        } else {
          const acc = groupMap.get(unitVolKey);
          acc.qtd += qtd;
          acc.volume = roundVolume(acc.volume + vol);
          acc.peso_liquido = roundMass(acc.peso_liquido + peso);
        }
      }

      if (expectedGroups.length < 2) continue;

      const codigo = String(t.codigo_transbordo || "").trim();
      const matching = (vasilhames || []).filter((v) => {
        if (String(v.tipo || "").trim() !== tipo) return false;
        if (t.id && v.transbordo_id && String(v.transbordo_id) === String(t.id)) {
          return true;
        }
        return Boolean(
          codigo &&
            (String(v.numero_op || "").trim() === codigo ||
              String(v.codigo || "").trim() === codigo)
        );
      });

      // Só atua quando existe exatamente 1 registro No Pátio (mesclado indevidamente).
      if (matching.length !== 1) continue;
      const primary = matching[0];
      if ((primary.status || "No Pátio") !== "No Pátio" || primary.data_saida) {
        continue;
      }

      const [firstGroup, ...extraGroups] = expectedGroups;
      const baseLote = primary.lote || firstGroup.lote || "";
      const baseComp0 =
        Array.isArray(primary.composicao) && primary.composicao.length > 0
          ? primary.composicao[0]
          : {};

      const buildComp = (grp) => [
        {
          ...baseComp0,
          lote: grp.lote || baseLote,
          quantidade_l: grp.volume,
          quantidade_kg: grp.peso_liquido,
          quantidade_embalagens: grp.qtd,
          volume_por_embalagem: grp.volPorEmb || baseComp0.volume_por_embalagem || 0,
          transbordo_codigo: codigo || primary.numero_op || primary.codigo || "",
          data: baseComp0.data ?? t.data ?? null,
        },
      ];

      await entitiesApi.vasilhames.update(primary.id, {
        placa: buildPlacaEmbalagens(firstGroup.qtd || 1, tipo),
        barril: "",
        volume: firstGroup.volume,
        peso_liquido: firstGroup.peso_liquido,
        peso_bruto: roundMass((Number(primary.tara) || 0) + firstGroup.peso_liquido),
        destino_index: firstGroup.destinoIndex,
        composicao: buildComp(firstGroup),
      });
      updated += 1;

      const toCreate = extraGroups.map((grp) => ({
        codigo: primary.codigo || codigo,
        transbordo_id: primary.transbordo_id || t.id || null,
        origem: primary.origem || "transbordo",
        numero_op: primary.numero_op || codigo,
        placa: buildPlacaEmbalagens(grp.qtd || 1, tipo),
        barril: "",
        tipo,
        produto_id: primary.produto_id || null,
        produto_nome:
          resolveNomeProdutoVasilhame({
            produto_codigo: primary.produto_codigo || t.produto_codigo,
            produto_nome: primary.produto_nome || t.produto_nome,
          }) ||
          primary.produto_nome ||
          t.produto_nome ||
          "",
        produto_codigo: primary.produto_codigo || t.produto_codigo || "",
        cliente_id: primary.cliente_id || null,
        cliente_nome: primary.cliente_nome || t.cliente_nome || "",
        lote: grp.lote || baseLote,
        densidade: primary.densidade || t.densidade || "",
        volume: grp.volume,
        tara: 0,
        peso_liquido: grp.peso_liquido,
        peso_bruto: grp.peso_liquido,
        lacres: "",
        eslinga: "",
        gps: "",
        menor_teste: null,
        observacao: primary.observacao || "",
        status: "No Pátio",
        responsavel: primary.responsavel || "",
        fracionado: false,
        composicao: buildComp(grp),
        destino_index: grp.destinoIndex,
      }));

      if (toCreate.length > 0) {
        await entitiesApi.vasilhames.bulkCreate(toCreate);
        created += toCreate.length;
      }
    }
  }

  return { updated, created };
}

/**
 * Normaliza bombona/tambor/IBC já registrados:
 * - Nº Barril vazio (exibe "—")
 * - Placa no padrão "04 x Bombonas de 200 L"
 */
export async function normalizeBarrilEmbalagensUnitarias(entitiesApi = entities) {
  const list = await entitiesApi.vasilhames.list();
  const toFix = [];

  for (const v of list || []) {
    if (!isDestinoEstoqueEmbalado(v.tipo || "")) continue;

    const qtd = getQuantidadeEmbalagensFromVasilhame(v);
    const placaEsperada = buildPlacaEmbalagens(
      qtd > 0 ? qtd : 1,
      v.tipo
    );

    const barrilSujo =
      v.barril != null && String(v.barril).trim() !== "";
    const placaErrada = String(v.placa || "") !== placaEsperada;

    if (!barrilSujo && !placaErrada) continue;

    toFix.push({
      id: v.id,
      ...(barrilSujo ? { barril: "" } : {}),
      ...(placaErrada ? { placa: placaEsperada } : {}),
    });
  }

  if (toFix.length === 0) {
    return { updated: 0 };
  }

  await entitiesApi.vasilhames.bulkUpdate(toFix);
  return { updated: toFix.length };
}

/**
 * Vasilhames criados pela tela de Entrada usavam "E003-V1".
 * Normaliza para somente o ID da entrada: "E003".
 */
export async function normalizeCodigoVasilhamesEntrada() {
  const list = await entities.vasilhames.list();
  const toFix = [];

  for (const v of list || []) {
    const codigo = String(v.codigo || "").trim();
    const m = codigo.match(/^(E\d+)-V\d+$/i);
    if (!m) continue;
    // Preferencialmente origem manual (entrada) ou composição com entrada_id
    const fromEntrada =
      v.origem === "manual" ||
      (v.composicao || []).some((c) => c.entrada_id || c.entrada_codigo);
    if (!fromEntrada && v.origem === "transbordo") continue;

    toFix.push({ id: v.id, codigo: m[1].toUpperCase() });
  }

  if (toFix.length === 0) return { updated: 0 };
  await entities.vasilhames.bulkUpdate(toFix);
  return { updated: toFix.length };
}
