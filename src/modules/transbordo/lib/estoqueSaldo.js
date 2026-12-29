import {
  roundMass,
  parseDensidade,
  roundVolume,
  roundQuantidade,
  litrosFromMassaKg,
  massaKgFromLitrosOperacionais,
  TOLERANCIA_ALINHAMENTO_MASSA_KG,
} from "@transbordo/lib/format";
import {
  galToLitros,
  litrosToGal,
  loteToKg,
  loteToLitros,
  loteUnidadeEstoque,
  saldoKgToLitros,
} from "@transbordo/lib/conversao";
import {
  calculateFIFOAllocation,
  expandOrigensForFifo,
} from "@transbordo/lib/fifo";
import {
  computeTankaLotesDisponiveis,
  computeTankaRemainingByEstoqueId,
  computeTankaFifoVasilhameShares,
  tankaFifoDestinoShareKey,
} from "@transbordo/lib/tankaVolume";
import {
  isSaidaValidadaNoModulo,
  itemFoiBaixado,
  isTanqueVazioItem,
  resolveItemOrigem,
  ORIGEM_TRANSBORDO,
} from "@transbordo/lib/saidaOrigem";
import {
  estoqueIdsFromSaidaItem,
  quantidadeItemParaEstoque,
} from "@painel/lib/saidaEmbaladoLotes";
import { resolveTipoRecebimentoEstoque } from "@transbordo/lib/tipoRecebimento";
import { isVasilhameLegadoEmbalado } from "@transbordo/lib/tiposEmbalagem";
import { isEstoqueEmbalagemUnitaria } from "@transbordo/lib/transbordoEmbalado";
import {
  EMPTY_PLACA_KEY,
  getTransbordoIndex,
  getVasilhameIndex,
  placaBarrilKey,
} from "@transbordo/lib/transbordoIndexes";

/**
 * Quantidade original do registro de estoque (unidade operacional).
 * Entrada em L/gal → litros; demais → kg.
 */
export function getEstoqueQuantidade(estoqueItem) {
  const lote = estoqueItem?.lotes?.[0];
  const embalado = Boolean(estoqueItem?.embalado || lote?.embalado);

  if (isUnidadeVolumeEntrada(getEstoqueUnidadeEntrada(estoqueItem))) {
    const declaredL = loteToLitros(lote);
    const umOp = normalizeUnidadeEntrada(estoqueItem?.unidade_medida);
    const qtd = Number(estoqueItem?.saldo_inicial ?? estoqueItem?.quantidade) || 0;

    // Já migrado / persistido em litros. Se a coluna foi inteira, recupera
    // a fração ainda presente no lote da entrada (ex.: 19.849 → 19.848,5).
    if (umOp === "l" && qtd > 0) return quantidadeComDecimalDoLote(lote, qtd);
    // Persistido em galões → litros operacionais
    if (umOp === "gal" && qtd > 0) {
      const declaredGal = roundQuantidade(lote?.quantidade);
      const loteUm = normalizeUnidadeEntrada(lote?.unidade_medida || umOp);
      // buildEstoqueView grava o operacional em litros e, no embalado,
      // mantém unidade_medida = gal. Uma segunda chamada não pode converter
      // de novo (1134: 440 gal virava 1.665,58 na coluna Saldo Inicial).
      if (loteUm === "gal" && declaredGal > 0) {
        const declaredAsLitros = roundQuantidade(declaredGal * 3.78541);
        const tolerancia = Math.max(0.01, declaredAsLitros * 1e-4);
        if (
          Math.abs(qtd - declaredAsLitros) <= tolerancia &&
          Math.abs(qtd - declaredGal) > tolerancia
        ) {
          return qtd;
        }
      }
      const litros = roundQuantidade(qtd * 3.78541);
      const galTemFracao = Math.abs(declaredGal - Math.trunc(declaredGal)) > 1e-9;
      if (
        galTemFracao &&
        Math.abs(Math.round(declaredGal) - Math.round(qtd)) < 0.001
      ) {
        return roundQuantidade(declaredGal * 3.78541);
      }
      return litros;
    }
    // Legado (kg) ou embalado em L: volume declarado da entrada
    if (declaredL > 0) return declaredL;
    if (embalado && qtd > 0) return quantidadeComDecimalDoLote(lote, qtd);
  }

  const qtd = Number(estoqueItem?.saldo_inicial ?? estoqueItem?.quantidade) || 0;
  if (qtd > 0) return quantidadeComDecimalDoLote(lote, qtd);

  if (lote) {
    const fromLote = loteToKg({
      ...lote,
      embalado: lote.embalado ?? estoqueItem.embalado,
    });
    if (fromLote > 0) return fromLote;
  }
  return 0;
}

/** NF original — coluna ou lote embutido. */
export function getEstoqueNotaFiscal(estoqueItem) {
  const fromCol = estoqueItem?.nota_fiscal;
  if (fromCol != null && String(fromCol).trim() !== "") return String(fromCol);
  const fromLote = estoqueItem?.lotes?.[0]?.nota_fiscal;
  if (fromLote != null && String(fromLote).trim() !== "") return String(fromLote);
  return "";
}

/** Troca fiscal — coluna ou lote embutido (JSONB). */
export function getEstoqueNotaFiscalTroca(estoqueItem) {
  const fromCol = estoqueItem?.nota_fiscal_troca;
  if (fromCol != null && String(fromCol).trim() !== "") return String(fromCol);
  const fromLote = estoqueItem?.lotes?.[0]?.nota_fiscal_troca;
  if (fromLote != null && String(fromLote).trim() !== "") return String(fromLote);
  return "";
}

/** Hidrata campos fiscais a partir do lote quando a coluna vier vazia. */
export function hydrateEstoqueFiscal(estoqueItem) {
  if (!estoqueItem) return estoqueItem;
  return {
    ...estoqueItem,
    nota_fiscal: getEstoqueNotaFiscal(estoqueItem) || estoqueItem.nota_fiscal || null,
    nota_fiscal_troca:
      getEstoqueNotaFiscalTroca(estoqueItem) || estoqueItem.nota_fiscal_troca || null,
  };
}

/** Unidade a exibir/persistir, com correção para lotes embalados e entrada em volume. */
export function getEstoqueUnidade(estoqueItem) {
  const lote = estoqueItem?.lotes?.[0];
  if (estoqueItem?.embalado || lote?.embalado) {
    return loteUnidadeEstoque({
      ...lote,
      embalado: true,
      unidade_medida: lote?.unidade_medida || estoqueItem?.unidade_medida,
    });
  }
  if (isUnidadeVolumeEntrada(getEstoqueUnidadeEntrada(estoqueItem))) {
    return "L";
  }
  return estoqueItem?.unidade_medida || "kg";
}

/**
 * Unidade de medida informada na entrada do produto (lote).
 * Diferente da unidade operacional do saldo (geralmente kg no convencional).
 */
export function getEstoqueUnidadeEntrada(estoqueItem) {
  const fromLote = estoqueItem?.lotes?.[0]?.unidade_medida;
  if (fromLote != null && String(fromLote).trim() !== "") {
    return String(fromLote).trim();
  }
  return estoqueItem?.unidade_medida || "kg";
}

/** Normaliza unidade de entrada para comparação (l/lt/litros → l, etc.). */
export function normalizeUnidadeEntrada(unidade) {
  const u = String(unidade || "kg").trim().toLowerCase();
  if (u === "l" || u === "lt" || u === "litro" || u === "litros") return "l";
  if (u === "gal" || u === "gallon" || u === "gallons" || u === "galão" || u === "galoes" || u === "galões") {
    return "gal";
  }
  if (u === "lb" || u === "lbs" || u === "libra" || u === "libras") return "lb";
  if (u === "kg" || u === "kgs" || u === "quilo" || u === "quilos") return "kg";
  return u || "kg";
}

export function isUnidadeVolumeEntrada(unidade) {
  const u = normalizeUnidadeEntrada(unidade);
  return u === "l" || u === "gal";
}

export function isUnidadeMassaEntrada(unidade) {
  const u = normalizeUnidadeEntrada(unidade);
  return u === "kg" || u === "lb";
}

/** Estoque embalado: quantidade operacional segue a UOM da entrada (sem densidade). */
export function isEstoqueEmbalado(estoqueItem) {
  const tipo =
    estoqueItem?.tipo_recebimento || estoqueItem?.lotes?.[0]?.tipo_recebimento;
  return Boolean(
    estoqueItem?.embalado ||
      estoqueItem?.lotes?.[0]?.embalado ||
      tipo === "embalado"
  );
}

/** Embalado lançado em kg/lb: o campo `volume` do OP guarda a massa, não o litro. */
export function isEstoqueEmbaladoMassa(estoqueItem) {
  return (
    isEstoqueEmbalado(estoqueItem) &&
    isUnidadeMassaEntrada(getEstoqueUnidadeEntrada(estoqueItem))
  );
}

/**
 * Densidade para converter volume de tanque → massa operacional.
 * Ordem: override → vasilhame → estoque/lote → OPs ligados ao tanque.
 */
function resolveDensidadeParaMassa(
  estoqueItem,
  { densidade, vasilhame = null, transbordos = [] } = {}
) {
  const fromOpt = parseDensidade(densidade);
  if (fromOpt > 0) return fromOpt;
  const fromVas = parseDensidade(vasilhame?.densidade);
  if (fromVas > 0) return fromVas;
  const fromEst =
    parseDensidade(estoqueItem?.densidade) ||
    parseDensidade(estoqueItem?.lotes?.[0]?.densidade);
  if (fromEst > 0) return fromEst;
  if (!vasilhame) return 0;
  for (const t of findTransbordosForVasilhame(vasilhame, transbordos)) {
    const densT = parseDensidade(t?.densidade);
    if (densT > 0) return densT;
  }
  return 0;
}

/**
 * Fatia FIFO na unidade operacional do estoque.
 * Embalado em massa: `volume` já é kg/lb. Granel em massa: `volume` é litro
 * e `pesoLiq` é a massa (volume × densidade não pode voltar para a coluna).
 * Sem densidade, não promove litro a kg.
 */
export function quantidadeFifoOperacional(row, estoqueItem) {
  const vol = Number(row?.volume) || 0;
  const peso = Number(row?.pesoLiq) || 0;
  if (estoqueOperaEmLitros(estoqueItem)) return vol;
  if (isEstoqueEmbaladoMassa(estoqueItem)) return vol > 0 ? vol : peso;
  const dens = parseDensidade(
    row?.densidade ||
      estoqueItem?.densidade ||
      estoqueItem?.lotes?.[0]?.densidade
  );
  // Recupera massa canônica (917 L @ 1,09 → 1.000 kg, não 999,53).
  if (vol > 0 && dens > 0) {
    return massaKgFromLitrosOperacionais(vol, dens, peso);
  }
  if (peso > 0) return peso;
  return 0;
}

/**
 * Volume (L) e peso líquido para a tabela de destinos.
 * Embalado em kg: o número gravado em `volume` é a massa envasada;
 * o litro é derivado pela densidade. O peso gravado (volume × densidade)
 * não é o peso líquido.
 */
export function quantidadesDestinoParaExibicao(estoqueItem, row) {
  const vol = Number(row?.volume) || 0;
  const peso = Number(row?.pesoLiq) || 0;
  if (!isEstoqueEmbaladoMassa(estoqueItem)) {
    return { volumeL: vol, pesoKg: peso };
  }
  const kg = roundMass(vol > 0 ? vol : peso);
  const dens = parseDensidade(
    row?.densidade ||
      estoqueItem?.densidade ||
      estoqueItem?.lotes?.[0]?.densidade
  );
  return {
    volumeL: dens > 0 ? litrosFromMassaKg(kg, dens) : 0,
    pesoKg: kg,
  };
}

/**
 * Converte valor operacional para a unidade de medida da entrada.
 * Quando o estoque já opera em litros (entrada L/gal), não reconverte via kg.
 */
export function valorNaUnidadeEntrada(estoqueItem, valorOperacional) {
  const valor = Number(valorOperacional) || 0;
  if (valor <= 0) return 0;

  const um = normalizeUnidadeEntrada(getEstoqueUnidadeEntrada(estoqueItem));

  // Embalado ou operacional já em litros: valor já está na unidade de volume/entrada
  if (
    estoqueItem?.embalado ||
    estoqueItem?.lotes?.[0]?.embalado ||
    estoqueOperaEmLitros(estoqueItem)
  ) {
    if (um === "gal") {
      // Operacional interno em L → exibir galões
      const umOp = normalizeUnidadeEntrada(estoqueItem?.unidade_medida);
      if (umOp === "l" || estoqueOperaEmLitros(estoqueItem)) {
        return roundQuantidade(valor / 3.78541);
      }
    }
    return roundQuantidade(valor);
  }

  const dens =
    parseFloat(
      String(
        estoqueItem?.densidade ||
          estoqueItem?.lotes?.[0]?.densidade ||
          "0"
      ).replace(",", ".")
    ) || 0;

  switch (um) {
    case "l":
      return saldoKgToLitros(valor, dens, {
        ...estoqueItem,
        quantidade: getEstoqueQuantidade(estoqueItem),
      });
    case "gal": {
      const litros = saldoKgToLitros(valor, dens, {
        ...estoqueItem,
        quantidade: getEstoqueQuantidade(estoqueItem),
      });
      return roundQuantidade(litros / 3.78541);
    }
    case "lb":
      return Math.round(valor / 0.453592);
    case "kg":
    default:
      return roundQuantidade(valor);
  }
}

/** Quantidade inicial na unidade de medida da entrada. */
export function getEstoqueQuantidadeEntrada(estoqueItem) {
  return valorNaUnidadeEntrada(estoqueItem, getEstoqueQuantidade(estoqueItem));
}

/**
 * Saldo atual na unidade de medida da entrada.
 * Com entrada em L/gal o saldo operacional já está em litros.
 */
export function getEstoqueSaldoEntrada(estoqueItem) {
  return valorNaUnidadeEntrada(
    estoqueItem,
    Number(estoqueItem?.saldo_final ?? estoqueItem?.saldo_atual) || 0
  );
}

/**
 * Saldo já expedido na unidade de medida da entrada.
 * Calculado como inicial − atual na mesma unidade (evita round-trip assimétrico).
 */
export function getEstoqueExpedidoEntrada(estoqueItem) {
  const inicial = getEstoqueQuantidadeEntrada(estoqueItem);
  const atual = getEstoqueSaldoEntrada(estoqueItem);
  return Math.max(0, roundQuantidade(inicial - atual));
}

/**
 * Massa/volume já retirado via transbordo para um registro de estoque.
 * Em transbordos, `origem.entrada_id` aponta para `estoque.id`.
 * Usado só para disponibilidade de novo transbordo — não para saldo na tela.
 */
export function calcTransbordado(
  estoqueItem,
  transbordos,
  { excludeTransbordoId } = {}
) {
  const id = estoqueItem?.id;
  if (!id) return 0;
  const skipId = String(excludeTransbordoId || "").trim();

  return (transbordos || []).reduce((sum, t) => {
    if (skipId && String(t.id) === skipId) return sum;
    const dens =
      parseFloat(String(t.densidade || "0").replace(",", ".")) || 0;
    const matches = (t.origens || []).filter((o) =>
      origemMatchesEstoque(o, estoqueItem)
    );
    if (matches.length === 0) return sum;

    // Embalado e entrada em L/gal: volume_retirado já está na UOM da entrada
    if (estoqueOperaEmLitros(estoqueItem) || isEstoqueEmbalado(estoqueItem)) {
      return (
        sum + matches.reduce((s, o) => s + (Number(o.volume_retirado) || 0), 0)
      );
    }

    return (
      sum +
      matches.reduce((s, o) => {
        const vol = Number(o.volume_retirado) || 0;
        const stored = Number(o.massa_retirada) || 0;
        // Volume operacional × dens é a fonte de verdade; evita herdar
        // massa inteira legada (ex.: 16193 vs 16193,35 da entrada).
        const fromVol = dens > 0 && vol > 0 ? roundMass(vol * dens) : 0;
        return s + (fromVol > 0 ? fromVol : stored);
      }, 0)
    );
  }, 0);
}

/** Origem de OP vinculada a este registro de estoque (id do estoque). */
function idsEqual(a, b) {
  if (a == null || b == null || a === "" || b === "") return false;
  return String(a) === String(b);
}

function origemMatchesEstoque(origem, estoqueItem) {
  if (!estoqueItem?.id || !origem) return false;
  const estoqueId = estoqueItem.id;
  if (origem.estoque_id && idsEqual(origem.estoque_id, estoqueId)) return true;
  // Em transbordos, `origem.entrada_id` aponta para `estoque.id`
  // (exceto origem tanka: aí entrada_id é o isotanque — ver abaixo).
  if (
    (origem.tipo_origem || "") !== "tanka" &&
    origem.entrada_id &&
    idsEqual(origem.entrada_id, estoqueId)
  ) {
    return true;
  }
  return false;
}

/**
 * Ids gravados em composicao.estoque_id / entrada_id.
 * Em OPs com origem tanka, o FIFO costumava lastrear o id do isotanque
 * (não o id do estoque) — esses stamps não bloqueiam o saldo do lote.
 */
function collectComposicaoEstoqueStamps(composicao) {
  const stamps = new Set();
  for (const c of composicao || []) {
    if (c?.estoque_id != null && String(c.estoque_id).trim() !== "") {
      stamps.add(String(c.estoque_id));
    }
    if (c?.entrada_id != null && String(c.entrada_id).trim() !== "") {
      stamps.add(String(c.entrada_id));
    }
  }
  return stamps;
}

/**
 * Ids de tanka/isotanque usados como origem nas OPs que geraram o tanque.
 * Em OPs origem tanka, composicao.estoque_id costumava gravar esse id.
 * Usa índice por código/id — não varre todos os OPs a cada tanque.
 */
function collectTankaIdsForVasilhame(
  vasilhame,
  transbordos = [],
  saldoCtx = null
) {
  const vasId = vasilhame?.id != null ? String(vasilhame.id) : "";
  if (vasId && saldoCtx?.tankaIdsByVasilhameId?.has(vasId)) {
    return saldoCtx.tankaIdsByVasilhameId.get(vasId);
  }

  const composicao = Array.isArray(vasilhame?.composicao)
    ? vasilhame.composicao
    : [];
  const opCodes = new Set(
    composicao
      .map((c) => String(c?.transbordo_codigo || "").trim())
      .filter(Boolean)
  );
  const index = saldoCtx?.transbordoIndex || getTransbordoIndex(transbordos);
  const related = new Set();
  if (vasilhame?.transbordo_id) {
    const t = index.byId.get(vasilhame.transbordo_id);
    if (t) related.add(t);
  }
  for (const code of opCodes) {
    for (const t of index.byCodigo.get(code) || []) related.add(t);
  }

  const tankaIds = new Set();
  for (const t of related) {
    for (const o of t.origens || []) {
      if ((o?.tipo_origem || "") !== "tanka") continue;
      if (o.entrada_id != null && String(o.entrada_id).trim() !== "") {
        tankaIds.add(String(o.entrada_id));
      }
    }
  }

  if (vasId && saldoCtx?.tankaIdsByVasilhameId) {
    saldoCtx.tankaIdsByVasilhameId.set(vasId, tankaIds);
  }
  return tankaIds;
}

/**
 * Chaves `${tanka_id}|${codigo}` da tanka representada por um registro
 * Tankagem. Registros unificados de Tankagem não trazem placa/tanka_id no
 * topo — a identidade fica no destino Tankagem da OP de origem.
 * Só devolve a tanka quando o vínculo é inequívoco.
 */
function tankaKeysDoVasilhameTankagem(vasilhame, transbordos = [], saldoCtx = null) {
  const keys = [];
  if (!vasilhame || (vasilhame.tipo || "") !== "Tankagem") return keys;
  const index = saldoCtx?.transbordoIndex || getTransbordoIndex(transbordos);
  const t = vasilhame.transbordo_id
    ? index.byId.get(vasilhame.transbordo_id)
    : null;
  const payloadDests = vasilhame.validacao_meta?.transbordo_payload?.destinos;
  const destinos = (
    Array.isArray(t?.destinos) ? t.destinos : Array.isArray(payloadDests) ? payloadDests : []
  ).filter((d) => d?.tipo_embalagem === "Tankagem");
  if (destinos.length === 0) return keys;

  let matched = destinos;
  if (destinos.length > 1) {
    const vol = Number(vasilhame.volume) || 0;
    const sameVol = destinos.filter((d) => {
      const dv = Number(d.volume_total ?? d.volume) || 0;
      return vol > 0 && Math.abs(dv - vol) <= 1;
    });
    if (sameVol.length === 1) matched = sameVol;
  }
  // Ambíguo: marca todas as tankas da OP para não somar de novo a mesma tanka.
  for (const destino of matched) {
    const id = destino.tanka_id || "";
    const codigo = destino.tanka_codigo || destino.placa || "";
    if (!id && !codigo) continue;
    keys.push(`${id}|${normCodigo(codigo)}`);
  }
  return keys;
}

/**
 * True quando todos os stamps da composição são ids de tanka/isotanque
 * das OPs que geraram o tanque — não ids de registro de estoque.
 */
function compositionStampsAreOnlyTankaIds(vasilhame, transbordos = []) {
  const composicao = Array.isArray(vasilhame?.composicao)
    ? vasilhame.composicao
    : [];
  const stamps = collectComposicaoEstoqueStamps(composicao);
  if (stamps.size === 0) return false;

  const tankaIds = collectTankaIdsForVasilhame(vasilhame, transbordos);
  if (tankaIds.size === 0) return false;
  for (const s of stamps) {
    if (!tankaIds.has(s)) return false;
  }
  return true;
}

/**
 * Produto+cliente do tanque vs registro de estoque (código ou nome).
 * Usado no fallback de tanque com stamp só de tanka / sem stamp.
 */
function vasilhameMatchesEstoqueProdutoCliente(vasilhame, estoqueItem) {
  if (!vasilhame || !estoqueItem) return false;

  const clienteV = String(vasilhame.cliente_nome || "")
    .trim()
    .toLowerCase();
  const clienteE = String(estoqueItem.cliente_nome || "")
    .trim()
    .toLowerCase();
  if (!clienteV || !clienteE || clienteV !== clienteE) return false;

  const codV = String(vasilhame.produto_codigo || "").trim();
  const codE = String(estoqueItem.produto_codigo || "").trim();
  if (codV && codE && codV === codE) return true;

  const nomeV = String(vasilhame.produto_nome || "")
    .trim()
    .toLowerCase();
  const nomeE = String(estoqueItem.produto_nome || "")
    .trim()
    .toLowerCase();
  return Boolean(nomeV && nomeE && nomeV === nomeE);
}

/** Lote do cabeçalho ou de qualquer fatia da composição. */
function vasilhameMatchesEstoqueLote(vasilhame, loteEstoque) {
  if (!loteEstoque) return false;
  if (normLoteKey(vasilhame?.lote) === loteEstoque) return true;
  const composicao = Array.isArray(vasilhame?.composicao)
    ? vasilhame.composicao
    : [];
  return composicao.some((c) => normLoteKey(c?.lote) === loteEstoque);
}

/** True quando o lote foi editado manualmente na tela de Vasilhames (ex.: divergência de etiqueta). */
function vasilhameHasManualLote(vasilhame) {
  const composicao = Array.isArray(vasilhame?.composicao)
    ? vasilhame.composicao
    : [];
  return composicao.some((c) => c?.lote_manual === true);
}

/**
 * Tanque misto: há stamp de estoque real além de stamp de tanka/vazio.
 * Só nesse caso o fallback por lote é seguro sem claim (ex.: BACTIREP).
 * Em tanque só com stamp de tanka, lote compartilhado entre entradas
 * (ex.: METANOL Vibra E508+E514) exige claimVasilhameQtyAgainstPatio.
 */
function compositionHasMixedEstoqueAndTankaStamps(vasilhame, transbordos = []) {
  const composicao = Array.isArray(vasilhame?.composicao)
    ? vasilhame.composicao
    : [];
  const stamps = collectComposicaoEstoqueStamps(composicao);
  if (stamps.size === 0) return false;
  const tankaIds = collectTankaIdsForVasilhame(vasilhame, transbordos);
  if (tankaIds.size === 0) return false;
  let hasTanka = false;
  let hasNonTanka = false;
  for (const s of stamps) {
    if (tankaIds.has(s)) hasTanka = true;
    else hasNonTanka = true;
  }
  return hasTanka && hasNonTanka;
}

/**
 * Fatia atribuível por lote quando o stamp não é de outro estoque real.
 * Aceita: sem stamp, stamp deste estoque, ou stamp de tanka (legado).
 * Bloqueia: stamp de outro estoque (ex.: troca REP OF→OS).
 */
function composicaoSliceAttributableByLote(c, estoqueId, tankaIds) {
  const stampIds = [c?.estoque_id, c?.entrada_id]
    .filter((x) => x != null && String(x).trim() !== "")
    .map(String);
  if (stampIds.length === 0) return true;
  if (stampIds.some((id) => idsEqual(id, estoqueId))) return true;
  if (tankaIds.size > 0 && stampIds.every((id) => tankaIds.has(id))) {
    return true;
  }
  return false;
}

/**
 * Id de estoque lastreável na origem do OP.
 * Origem tanka usa entrada_id = isotanque — nunca promover a estoque_id.
 */
export function resolveEstoqueIdFromOrigemTransbordo(origem) {
  if (!origem) return null;
  if (origem.estoque_id != null && String(origem.estoque_id).trim() !== "") {
    return origem.estoque_id;
  }
  if ((origem.tipo_origem || "") === "tanka") return null;
  if (origem.entrada_id != null && String(origem.entrada_id).trim() !== "") {
    return origem.entrada_id;
  }
  return null;
}

function addInListOrder(target, candidates, order) {
  if (candidates.size === 0) return;
  const sorted =
    candidates.size === 1
      ? [...candidates]
      : [...candidates].sort((a, b) => order.get(a) - order.get(b));
  for (const t of sorted) if (!target.has(t.id)) target.set(t.id, t);
}

/**
 * Transbordos relacionados a um vasilhame (id, código OP ou placa/barril).
 * Usa índices memoizados — custo O(k) por chamada em vez de O(T).
 * Ordem preservada: vínculo direto (transbordo_id), depois casados por código
 * OP e por fim por placa/barril — cada grupo na ordem da lista original.
 */
export function findTransbordosForVasilhame(vasilhame, transbordos = []) {
  if (!vasilhame) return [];
  const index = getTransbordoIndex(transbordos);
  const byId = new Map();

  if (vasilhame.transbordo_id) {
    const t = index.byId.get(vasilhame.transbordo_id);
    if (t) byId.set(t.id, t);
  }

  const codigos = new Set(
    [
      vasilhame.numero_op,
      ...((vasilhame.composicao || []).map((c) => c.transbordo_codigo) || []),
    ].filter(Boolean)
  );
  const byCodigo = new Set();
  for (const codigo of codigos) {
    for (const t of index.byCodigo.get(codigo) || []) byCodigo.add(t);
  }
  addInListOrder(byId, byCodigo, index.order);

  const key = placaBarrilKey(vasilhame.placa, vasilhame.barril);
  if (key !== EMPTY_PLACA_KEY) {
    const byPlaca = new Set(index.byDestinoPlacaKey.get(key) || []);
    addInListOrder(byId, byPlaca, index.order);
  }

  return [...byId.values()];
}

function normCodigo(v) {
  return String(v || "")
    .trim()
    .toUpperCase();
}

/** Chaves que identificam uma embalagem de destino como possível origem futura. */
function collectEmbalagemKeysFromDestino(destino, transbordoId, vasilhames = []) {
  const keys = new Set();
  if (!destino) return keys;

  if (destino.tanka_id) keys.add(`tanka:${destino.tanka_id}`);
  const tankaCodigo = normCodigo(destino.tanka_codigo);
  if (tankaCodigo) keys.add(`tanka_codigo:${tankaCodigo}`);

  if (destino.vasilhame_existente_id) {
    keys.add(`vasilhame:${destino.vasilhame_existente_id}`);
  }

  const placa = destino.placa || destino.tanka_codigo || "";
  const barril = destino.barril || "";
  const pb = placaBarrilKey(placa, barril);
  if (pb !== "||") keys.add(`placa:${pb}`);

  if (transbordoId) {
    const doTransbordo =
      getVasilhameIndex(vasilhames).byTransbordoId.get(transbordoId) || [];
    doTransbordo.forEach((v) => {
      const vPb = placaBarrilKey(v.placa, v.barril);
      if (pb !== "||" && vPb === pb) {
        if (v.id) keys.add(`vasilhame:${v.id}`);
      } else if (
        destino.tipo_embalagem === "Tankagem" &&
        v.tipo === "Tankagem" &&
        tankaCodigo &&
        normCodigo(v.placa) === tankaCodigo
      ) {
        if (v.id) keys.add(`vasilhame:${v.id}`);
      }
    });
  }

  return keys;
}

/** Verifica se a origem de um transbordo consome alguma embalagem rastreada. */
function origemMatchesEmbalagemKeys(origem, keys, vasilhames = []) {
  if (!origem || !keys || keys.size === 0) return false;
  const tipo = origem.tipo_origem || "";

  if (tipo === "tanka") {
    if (origem.entrada_id && keys.has(`tanka:${origem.entrada_id}`)) return true;
    const codigo = normCodigo(
      origem.entrada_codigo || origem.tanka_codigo || ""
    );
    if (codigo && keys.has(`tanka_codigo:${codigo}`)) return true;
    return false;
  }

  if (tipo === "vasilhame") {
    if (origem.entrada_id && keys.has(`vasilhame:${origem.entrada_id}`)) {
      return true;
    }
    const v = getVasilhameIndex(vasilhames).byId.get(origem.entrada_id);
    if (v) {
      const pb = placaBarrilKey(v.placa, v.barril);
      if (pb !== "||" && keys.has(`placa:${pb}`)) return true;
      if (v.tipo === "Tankagem" && normCodigo(v.placa)) {
        if (keys.has(`tanka_codigo:${normCodigo(v.placa)}`)) return true;
      }
    }
    const codigo = normCodigo(origem.entrada_codigo || "");
    if (codigo) {
      // Labels do tipo "PLACA - Produto (N L)" — tenta placa no início
      const placaHint = codigo.split(/\s*[-–]\s*/)[0];
      if (placaHint && keys.has(`placa:${placaBarrilKey(placaHint, "")}`)) {
        return true;
      }
    }
    return false;
  }

  return false;
}

/** Extrai só o código da origem (ex.: "TANKA 04"), sem produto/volume. */
function stripOrigemCodigoLimpo(codigo) {
  const raw = String(codigo || "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
  if (!raw) return "";
  const sep = raw.indexOf(" - ");
  if (sep > 0) return raw.slice(0, sep).trim();
  return raw;
}

function labelOrigemTransbordo(origem, vasilhames = []) {
  if (!origem) return "—";
  const tipo = origem.tipo_origem || "";
  if (tipo === "tanka") {
    if (origem.tanka_codigo) return String(origem.tanka_codigo).trim();
    return stripOrigemCodigoLimpo(origem.entrada_codigo) || "Tanka";
  }
  if (tipo === "vasilhame" && origem.entrada_id) {
    const v = getVasilhameIndex(vasilhames).byId.get(origem.entrada_id);
    if (v) {
      return [v.placa, v.barril].filter(Boolean).join(" / ") || v.codigo || "Vasilhame";
    }
  }
  if (origem.entrada_codigo) {
    return stripOrigemCodigoLimpo(origem.entrada_codigo) || origem.entrada_codigo;
  }
  return tipo || "—";
}

function labelDestinoTransbordo(destino) {
  if (!destino) return "—";
  const placaBarril = [destino.placa, destino.barril].filter(Boolean).join(" / ");
  if (placaBarril) return placaBarril;
  if (destino.tanka_codigo) return destino.tanka_codigo;
  if (destino.tipo_embalagem) {
    const qtd = Number(destino.quantidade_embalagens) || 0;
    return qtd > 0
      ? `${destino.tipo_embalagem} (${qtd})`
      : destino.tipo_embalagem;
  }
  return "—";
}

/**
 * Destinos de transbordo que receberam volume deste estoque via FIFO.
 * Não lista todos os destinos do OP — só as embalagens alocadas a esta origem,
 * com volume/peso da fração FIFO (não o volume total do destino).
 *
 * Com `saldoCtx`, reusa cache por estoque e só varre OPs indexados pela origem
 * (em vez de todos os transbordos a cada linha da tela).
 */
export function listDestinosFifoForEstoque(
  estoqueItem,
  transbordos = [],
  saldoCtx = null
) {
  const id = estoqueItem?.id;
  if (!id) return [];

  const idKey = String(id);
  if (saldoCtx?.fifoByEstoqueId?.has(idKey)) {
    return saldoCtx.fifoByEstoqueId.get(idKey);
  }

  const indexed =
    saldoCtx?.transbordoIndex?.byOrigemEstoqueId?.get(idKey) || null;
  // Índice presente e vazio → este estoque não é origem de nenhum OP.
  const candidates =
    indexed != null ? indexed : Array.isArray(transbordos) ? transbordos : [];

  const rows = [];

  for (const t of candidates) {
    const origens = t.origens || [];
    const destinos = t.destinos || [];
    const matchOrigem = (o) => origemMatchesEstoque(o, estoqueItem);
    if (!origens.some(matchOrigem)) continue;
    if (destinos.length === 0) continue;

    const dens = parseDensidade(t.densidade);
    const origensFifo = expandOrigensForFifo(origens, dens);

    const matchingOrigemIdx = new Set();
    origensFifo.forEach((o, idx) => {
      if (origemMatchesEstoque(o, estoqueItem)) matchingOrigemIdx.add(idx);
    });
    if (matchingOrigemIdx.size === 0) continue;

    const { destinoCompositions } = calculateFIFOAllocation(
      origensFifo,
      destinos,
      dens
    );

    destinos.forEach((d, idx) => {
      const fromThis = (destinoCompositions[idx] || []).filter((c) =>
        matchingOrigemIdx.has(c.origem_index)
      );
      if (fromThis.length === 0) return;

      const volume = roundVolume(
        fromThis.reduce((s, c) => s + (Number(c.quantidade_l) || 0), 0)
      );
      if (volume <= 0) return;

      let pesoLiq = roundMass(
        fromThis.reduce((s, c) => s + (Number(c.quantidade_kg) || 0), 0)
      );
      // Embalado em kg/lb: quantidade_l já é a massa. quantidade_kg do FIFO
      // pode ter sido volume × densidade (kg tratado como litro).
      if (isEstoqueEmbaladoMassa(estoqueItem)) {
        pesoLiq = roundMass(volume);
      } else if (dens > 0 && volume > 0) {
        pesoLiq = massaKgFromLitrosOperacionais(volume, dens, pesoLiq);
      }

      rows.push({
        key: `${t.id}-${idx}`,
        transbordoId: t.id,
        codigo: t.codigo_transbordo || "—",
        data: t.data,
        densidade: dens || null,
        destino:
          [d.placa, d.barril].filter(Boolean).join(" / ") ||
          d.tanka_codigo ||
          (d.tipo_embalagem
            ? Number(d.quantidade_embalagens) > 0
              ? `${d.tipo_embalagem} (${d.quantidade_embalagens})`
              : d.tipo_embalagem
            : "—"),
        tipo: d.tipo_embalagem || (d.tanka_codigo ? "Tanka" : "—"),
        volume,
        pesoLiq,
        rawDestino: d,
      });
    });
  }

  const sorted = rows.sort((a, b) => {
    const da = new Date(a.data || 0).getTime();
    const db = new Date(b.data || 0).getTime();
    if (da !== db) return da - db;
    return String(a.codigo).localeCompare(String(b.codigo));
  });

  if (saldoCtx?.fifoByEstoqueId) {
    saldoCtx.fifoByEstoqueId.set(idKey, sorted);
  }
  return sorted;
}

/**
 * Índice: chave de embalagem de origem → OPs que a consomem.
 * Permite expandir a cadeia FIFO sem varrer todos os transbordos a cada passo.
 */
function buildOrigemEmbalagemIndex(transbordos = [], vasilhames = []) {
  const map = new Map();
  const vasIdx = getVasilhameIndex(vasilhames);
  const push = (key, t) => {
    if (!key || !t?.id) return;
    const list = map.get(key);
    if (!list) {
      map.set(key, [t]);
      return;
    }
    if (list[list.length - 1] !== t) list.push(t);
  };

  for (const t of transbordos || []) {
    for (const o of t.origens || []) {
      const tipo = o?.tipo_origem || "";
      if (tipo === "tanka") {
        if (o.entrada_id) push(`tanka:${o.entrada_id}`, t);
        const codigo = normCodigo(o.entrada_codigo || o.tanka_codigo || "");
        if (codigo) push(`tanka_codigo:${codigo}`, t);
        continue;
      }
      if (tipo === "vasilhame") {
        if (o.entrada_id) {
          push(`vasilhame:${o.entrada_id}`, t);
          const v = vasIdx.byId.get(o.entrada_id);
          if (v) {
            const pb = placaBarrilKey(v.placa, v.barril);
            if (pb !== EMPTY_PLACA_KEY) push(`placa:${pb}`, t);
            if (v.tipo === "Tankagem") {
              const tankaCodigo = normCodigo(v.placa);
              if (tankaCodigo) push(`tanka_codigo:${tankaCodigo}`, t);
            }
          }
        }
        const codigo = normCodigo(o.entrada_codigo || "");
        if (codigo) {
          const placaHint = codigo.split(/\s*[-–]\s*/)[0];
          if (placaHint) push(`placa:${placaBarrilKey(placaHint, "")}`, t);
        }
      }
    }
  }
  return map;
}

function collectCandidateTransbordosForKeys(keys, origemEmbalagemIndex) {
  const set = new Set();
  if (!origemEmbalagemIndex || !keys) return set;
  for (const k of keys) {
    for (const t of origemEmbalagemIndex.get(k) || []) {
      if (t?.id) set.add(t);
    }
  }
  return set;
}

/**
 * Histórico de re-transbordos encadeados: embalagens pelas quais
 * o produto deste estoque/lote passou após o destino inicial
 * (ex.: tanka → vasilhame).
 *
 * Importante: origem em tanka compartilhada só encadeia quando o lote
 * retirado coincide com o lote deste estoque — evita listar envases
 * de outro lote que saiu do mesmo isotanque.
 *
 * Com `saldoCtx`, reusa FIFO/cache e só visita OPs candidatos pelas chaves
 * de embalagem rastreadas (não todos os transbordos a cada expansão).
 */
export function listHistoricoTransbordosEncadeados(
  estoqueItem,
  transbordos = [],
  vasilhames = [],
  saldoCtx = null
) {
  const id = estoqueItem?.id;
  if (!id) return [];

  const idKey = String(id);
  if (saldoCtx?.chainByEstoqueId?.has(idKey)) {
    return saldoCtx.chainByEstoqueId.get(idKey);
  }

  const trackedLotes = new Set();
  const loteEstoque = normLoteKey(estoqueItem?.lote);
  if (loteEstoque) trackedLotes.add(loteEstoque);

  // Só rastreia destinos que o FIFO atribuiu a este estoque
  const firstDestinos = listDestinosFifoForEstoque(
    estoqueItem,
    transbordos,
    saldoCtx
  );
  const firstIds = new Set(firstDestinos.map((r) => r.transbordoId).filter(Boolean));

  const trackedKeys = new Set();
  /** @type {Map<string, number>} tanka key → instante do 1º fill deste estoque */
  const tankaFillSince = new Map();
  firstDestinos.forEach((row) => {
    if (!row.rawDestino) return;
    collectEmbalagemKeysFromDestino(
      row.rawDestino,
      row.transbordoId,
      vasilhames
    ).forEach((k) => trackedKeys.add(k));

    // Dreno de tanka só encadeia se for DEPOIS do fill deste estoque.
    // Sem isso, E632 (T410) herdava envases Expedido de E508 (T293/T296)
    // na mesma tanka/lote e zerava o saldo indevidamente.
    const d = row.rawDestino;
    if (d?.tipo_embalagem !== "Tankagem") return;
    const fillMs = (() => {
      const ms = new Date(row.data || 0).getTime();
      return Number.isFinite(ms) ? ms : 0;
    })();
    const keys = [];
    if (d.tanka_id) keys.push(`tanka:${d.tanka_id}`);
    const codigo = normCodigo(d.tanka_codigo);
    if (codigo) keys.push(`tanka_codigo:${codigo}`);
    for (const k of keys) {
      const prev = tankaFillSince.get(k);
      if (prev == null || fillMs < prev) tankaFillSince.set(k, fillMs);
    }
  });

  if (trackedKeys.size === 0) {
    if (saldoCtx?.chainByEstoqueId) saldoCtx.chainByEstoqueId.set(idKey, []);
    return [];
  }

  // Teto do histórico = volume que este estoque enviou nos destinos FIFO.
  // Sem isso, irmãs do mesmo lote (METANOL 630) listavam 76k L com entrada 47k L.
  const fillBudgetL = roundVolume(
    firstDestinos.reduce((s, r) => s + (Number(r.volume) || 0), 0)
  );
  let usedHistL = 0;

  const origemEmbalagemIndex =
    saldoCtx?.origemEmbalagemIndex ||
    buildOrigemEmbalagemIndex(transbordos, vasilhames);

  const visited = new Set(firstIds);
  const rows = [];
  /** Chaves ainda não usadas para buscar candidatos. */
  let frontierKeys = [...trackedKeys];

  while (frontierKeys.length > 0) {
    const candidates = collectCandidateTransbordosForKeys(
      frontierKeys,
      origemEmbalagemIndex
    );
    frontierKeys = [];
    const newKeys = [];

    for (const t of candidates) {
      if (!t?.id || visited.has(t.id)) continue;

      const origens = t.origens || [];
      const destinos = t.destinos || [];
      if (destinos.length === 0) continue;

      const hasKeyMatch = origens.some((o) =>
        origemMatchesEmbalagemKeys(o, trackedKeys, vasilhames)
      );
      if (!hasKeyMatch) continue;

      const dens = parseDensidade(t.densidade);
      const origensFifo = expandOrigensForFifo(origens, dens);
      const opMs = (() => {
        const raw = t.created_at || t.created_date || t.data;
        const ms = new Date(raw || 0).getTime();
        return Number.isFinite(ms) ? ms : 0;
      })();

      const matchingOrigemIdx = new Set();
      /** Volume FIFO real deste estoque por destino (tanka misturada). */
      const fifoVolByDestinoIdx = new Map();
      /** OP tem mapa FIFO tanka→pátio (mesmo que a fatia deste estoque seja 0). */
      let opHasTankaFifoShares = false;
      // Shares são por destino (já agregam todas as origens tanka). Popular
      // uma vez — somar dentro do loop de origens duplicava o volume no
      // histórico (ALCOOL ANIDRO 523/571: 5.000 L → 10.000 L).
      if (saldoCtx?.tankaFifoSharesByDestinoKey) {
        destinos.forEach((d, di) => {
          if (!d || d.tipo_embalagem === "Tankagem") return;
          const key = tankaFifoDestinoShareKey(t.id, d, di);
          const byEst = key
            ? saldoCtx.tankaFifoSharesByDestinoKey.get(key)
            : null;
          if (!byEst || byEst.size === 0) return;
          opHasTankaFifoShares = true;
          let vol = 0;
          for (const [estId, v] of byEst) {
            if (idsEqual(estId, id)) vol += Number(v) || 0;
          }
          if (vol > 0) {
            fifoVolByDestinoIdx.set(di, roundVolume(vol));
          }
        });
      }
      const fifoHitThisEstoque = fifoVolByDestinoIdx.size > 0;
      origensFifo.forEach((o, idx) => {
        if (!origemMatchesEmbalagemKeys(o, trackedKeys, vasilhames)) return;
        if (
          (o.tipo_origem || "") === "tanka" &&
          !origemTankaAposFillDesteEstoque(o, opMs, tankaFillSince)
        ) {
          return;
        }
        // Tanka: fatia FIFO manda. Lote sozinho herdava o envase inteiro das
        // irmãs (E707 1.094 kg → histórico 44.000 L da TANKA 19).
        if ((o.tipo_origem || "") === "tanka") {
          const loteOk = origemCarregaLoteRastreado(o, trackedLotes);
          if (fifoHitThisEstoque) {
            matchingOrigemIdx.add(idx);
            return;
          }
          // Há dono FIFO neste OP, mas não é este estoque → não listar.
          if (opHasTankaFifoShares) return;
          // Legado sem mapa FIFO: só então cai no lote.
          if (!loteOk) return;
          matchingOrigemIdx.add(idx);
          return;
        }
        if (!origemCarregaLoteRastreado(o, trackedLotes)) return;
        matchingOrigemIdx.add(idx);
      });
      if (matchingOrigemIdx.size === 0) continue;

      visited.add(t.id);

      const matchingOrigens = origensFifo.filter((_, idx) =>
        matchingOrigemIdx.has(idx)
      );
      // Fatias FIFO da mesma tanka geravam "TANKA 19, TANKA 19".
      const origemLabel = [
        ...new Set(
          matchingOrigens
            .map((o) => labelOrigemTransbordo(o, vasilhames))
            .filter(Boolean)
        ),
      ].join(", ");

      const { destinoCompositions } = calculateFIFOAllocation(
        origensFifo,
        destinos,
        dens
      );

      destinos.forEach((d, idx) => {
        // Preferir volume FIFO real da tanka quando disponível (lote declarado
        // pode ser de outro estoque na mistura).
        const fifoVol = fifoVolByDestinoIdx.get(idx);
        let volume;
        if (fifoVol != null && fifoVol > 0) {
          volume = fifoVol;
        } else if (opHasTankaFifoShares) {
          // Destino deste OP tem dono FIFO — sem fatia deste estoque, omitir.
          return;
        } else {
          const fromThis = (destinoCompositions[idx] || []).filter((c) =>
            matchingOrigemIdx.has(c.origem_index)
          );
          if (fromThis.length === 0) return;
          volume = roundVolume(
            fromThis.reduce((s, c) => s + (Number(c.quantidade_l) || 0), 0)
          );
        }
        if (volume <= 0) return;

        // Segurança: nunca exibir mais que o volume físico do destino.
        const destVol = roundVolume(d.volume_total || d.volume || 0);
        if (destVol > 0 && volume > destVol) volume = destVol;

        // Não atribuir mais litros do que este estoque enviou no fill FIFO.
        if (fillBudgetL > 0) {
          const remaining = roundVolume(fillBudgetL - usedHistL);
          if (remaining <= 0) return;
          if (volume > remaining) volume = remaining;
        }

        const fromThis = (destinoCompositions[idx] || []).filter((c) =>
          matchingOrigemIdx.has(c.origem_index)
        );

        let pesoLiq = roundMass(
          fromThis.reduce((s, c) => s + (Number(c.quantidade_kg) || 0), 0)
        );
        if (isEstoqueEmbaladoMassa(estoqueItem)) {
          pesoLiq = roundMass(volume);
        } else if (dens > 0 && volume > 0) {
          pesoLiq = massaKgFromLitrosOperacionais(volume, dens, pesoLiq);
        }

        usedHistL = roundVolume(usedHistL + volume);

        rows.push({
          key: `${t.id}-${idx}`,
          transbordoId: t.id,
          codigo: t.codigo_transbordo || "—",
          data: t.data,
          densidade: dens || null,
          origem: origemLabel || "—",
          destino: labelDestinoTransbordo(d),
          tipo: d.tipo_embalagem || (d.tanka_codigo ? "Tanka" : "—"),
          volume,
          pesoLiq,
          rawDestino: d,
        });

        // Só continua o rastro pelas embalagens que receberam este lote
        collectEmbalagemKeysFromDestino(d, t.id, vasilhames).forEach((k) => {
          if (trackedKeys.has(k)) return;
          trackedKeys.add(k);
          newKeys.push(k);
        });
      });
    }

    frontierKeys = newKeys;
  }

  const sorted = rows.sort((a, b) => {
    const da = new Date(a.data || 0).getTime();
    const db = new Date(b.data || 0).getTime();
    if (da !== db) return da - db;
    return String(a.codigo).localeCompare(String(b.codigo));
  });

  if (saldoCtx?.chainByEstoqueId) {
    saldoCtx.chainByEstoqueId.set(idKey, sorted);
  }
  return sorted;
}

function normLoteKey(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

/** Lotes do cabeçalho + fatias de composição do vasilhame. */
function collectVasilhameLoteKeys(vasilhame) {
  const lotes = new Set();
  const header = normLoteKey(vasilhame?.lote);
  if (header) lotes.add(header);
  for (const c of Array.isArray(vasilhame?.composicao) ? vasilhame.composicao : []) {
    const lote = normLoteKey(c?.lote);
    if (lote) lotes.add(lote);
  }
  return lotes;
}

/**
 * Índice id→lote das entradas de estoque (para validar FIFO tanka×rótulo).
 * @param {Array} estoques
 */
function buildEstoqueLoteById(estoques = []) {
  /** @type {Map<string, string>} */
  const map = new Map();
  for (const e of estoques || []) {
    if (!e?.id) continue;
    const lote = normLoteKey(e.lote || e.lotes?.[0]?.lote);
    if (lote) map.set(String(e.id), lote);
  }
  return map;
}

/**
 * True se alguma fatia FIFO tanka→pátio pertence a entrada cujo lote
 * aparece no tanque. Sem índice de lotes, assume consistente (bloqueio legado).
 * False = mapa FIFO inconsistente com o rótulo (ex.: 335 reivindicando T220
 * rotulado 2606180624) — o dono do rótulo deve prevalecer.
 */
function tankaFifoHasOwnerMatchingTankLote(vasilhame, saldoCtx) {
  if (!vasilhame?.id || !saldoCtx?.tankaFifoSharesByVasilhameId) return false;
  const byEst = saldoCtx.tankaFifoSharesByVasilhameId.get(vasilhame.id);
  if (!byEst || byEst.size === 0) return false;

  const loteById = saldoCtx.estoqueLoteById;
  // Sem índice: mantém bloqueio FIFO legado (METANOL / irmãs).
  if (!loteById || loteById.size === 0) return true;

  const tankLotes = collectVasilhameLoteKeys(vasilhame);
  if (tankLotes.size === 0) return true;

  let matched = false;
  let mismatched = false;
  let unknown = false;
  for (const [estId, vol] of byEst) {
    if (!(Number(vol) > 0)) continue;
    const ownerLote = loteById.get(String(estId));
    if (ownerLote == null) {
      unknown = true;
      continue;
    }
    if (tankLotes.has(ownerLote)) matched = true;
    else mismatched = true;
  }
  if (matched) return true;
  // Donos conhecidos com lote diferente do tanque → FIFO inconsistente.
  if (mismatched) return false;
  // Índice parcial só com donos desconhecidos → deixa o rótulo prevalecer.
  if (unknown) return false;
  return true;
}

/**
 * Saída de tanka só pertence a este estoque se ocorrer no/após o fill FIFO.
 */
function origemTankaAposFillDesteEstoque(origem, opMs, tankaFillSince) {
  if (!origem || !tankaFillSince || tankaFillSince.size === 0) return true;
  const keys = [];
  if (origem.entrada_id) keys.push(`tanka:${origem.entrada_id}`);
  const codigo = normCodigo(origem.tanka_codigo || "");
  if (codigo) keys.push(`tanka_codigo:${codigo}`);
  const fromLabel = normCodigo(
    String(origem.entrada_codigo || "").split(/\s*[-–]\s*/)[0]
  );
  if (fromLabel) keys.push(`tanka_codigo:${fromLabel}`);

  let earliest = null;
  for (const k of keys) {
    if (!tankaFillSince.has(k)) continue;
    const ms = tankaFillSince.get(k);
    if (earliest == null || ms < earliest) earliest = ms;
  }
  if (earliest == null) return true;
  return opMs >= earliest;
}

/**
 * Origem em vasilhame específico: a embalagem já foi filtrada pelo FIFO.
 * Origem em tanka: só conta se o lote retirado for o do estoque visualizado.
 */
function origemCarregaLoteRastreado(origem, trackedLotes) {
  if (!origem) return false;
  const tipo = origem.tipo_origem || "";

  // Embalagem unitária já rastreada por identidade — não exige lote
  if (tipo !== "tanka") return true;

  // Sem lote no estoque: não dá para distinguir misturas na tanka
  if (!trackedLotes || trackedLotes.size === 0) return false;

  // Após expandOrigensForFifo cada fatia traz o lote específico em `lote`
  const lote = normLoteKey(origem.lote);
  if (lote) return trackedLotes.has(lote);

  const lotesRet = (origem.lotes_retirados || []).filter(
    (l) => roundVolume(l.volume_retirado || 0) > 0
  );
  if (lotesRet.length > 0) {
    return lotesRet.some((l) => trackedLotes.has(normLoteKey(l.lote)));
  }

  return false;
}

/**
 * Frações do conteúdo do vasilhame atribuídas a cada estoque de origem.
 * Retorna Map<estoqueId, weight> com soma ≈ 1.
 *
 * Prefere a composição do próprio vasilhame (FIFO por destino). Fallback:
 * origens do OP (legado). Inclui vínculo de entrada direta.
 */
export function getEstoqueWeightsForVasilhame(vasilhame, transbordos = [], estoqueItem = null) {
  const weights = new Map();
  const related = findTransbordosForVasilhame(vasilhame, transbordos);
  const composicao = Array.isArray(vasilhame?.composicao)
    ? vasilhame.composicao
    : [];

  // 0) Composição lastreada pelo id do estoque (preferencial)
  if (composicao.length > 0) {
    for (const c of composicao) {
      const estoqueKey = c.estoque_id || c.entrada_id || null;
      if (!estoqueKey) continue;
      const qtd =
        Number(c.quantidade_l) ||
        Number(c.quantidade_kg) ||
        0;
      if (qtd <= 0) continue;
      const key =
        estoqueItem && idsEqual(estoqueKey, estoqueItem.id)
          ? estoqueItem.id
          : estoqueKey;
      weights.set(key, (weights.get(key) || 0) + qtd);
    }
    const totalStamped = [...weights.values()].reduce((a, b) => a + b, 0);
    if (totalStamped > 0) {
      for (const [id, m] of weights) {
        weights.set(id, m / totalStamped);
      }
      // Stamp de tanka/isotanque (origem tanka) não é id de estoque — não
      // retornar cedo com weight=0 para o estoque real; cai no matching por OP.
      const tankaIds = collectTankaIdsForVasilhame(vasilhame, transbordos);
      const stampKeys = [...weights.keys()].map(String);
      const stampsOnlyTanka =
        tankaIds.size > 0 && stampKeys.every((k) => tankaIds.has(k));
      const matchesThis =
        !!estoqueItem?.id &&
        stampKeys.some((k) => idsEqual(k, estoqueItem.id));
      if (!stampsOnlyTanka || matchesThis) {
        return weights;
      }
      weights.clear();
    }
  }

  // 1) Composição do destino: atribui só as origens que realmente alimentaram este tanque
  if (composicao.length > 0 && related.length > 0) {
    for (const t of related) {
      const origens = t.origens || [];
      for (const c of composicao) {
        let o = null;
        const idx = Number(c.origem_index);
        if (Number.isInteger(idx) && idx >= 0 && origens[idx]) {
          o = origens[idx];
        }
        // Prioriza vínculo por id do estoque antes do lote — edição manual de lote
        // na tela de Vasilhames não pode redirecionar a baixa para outra origem do OP.
        if (!o && (c.estoque_id || c.entrada_id)) {
          o = origens.find(
            (x) =>
              (x.estoque_id &&
                (idsEqual(x.estoque_id, c.estoque_id) ||
                  idsEqual(x.estoque_id, c.entrada_id))) ||
              ((x.tipo_origem || "") !== "tanka" &&
                (idsEqual(x.entrada_id, c.estoque_id) ||
                  idsEqual(x.entrada_id, c.entrada_id)))
          );
        }
        if (!o && (c.lote || "").trim()) {
          const loteKey = String(c.lote).trim();
          o = origens.find((x) => String(x.lote || "").trim() === loteKey);
        }
        if (!o?.entrada_id) continue;
        const qtd =
          Number(c.quantidade_l) ||
          Number(c.quantidade_kg) ||
          0;
        if (qtd <= 0) continue;
        const key =
          estoqueItem && origemMatchesEstoque(o, estoqueItem)
            ? estoqueItem.id
            : o.entrada_id;
        weights.set(key, (weights.get(key) || 0) + qtd);
      }
    }
  }

  // 2) Fallback legado: todas as origens do OP (pode diluir multi-origem)
  if ([...weights.values()].reduce((a, b) => a + b, 0) <= 0) {
    related.forEach((t) => {
      (t.origens || []).forEach((o) => {
        if (!o.entrada_id) return;
        const dens =
          parseFloat(String(t.densidade || "0").replace(",", ".")) || 0;
        const vol = Number(o.volume_retirado) || 0;
        const massa =
          Number(o.massa_retirada) ||
          (dens > 0 ? vol * dens : 0) ||
          vol ||
          0;
        const key =
          estoqueItem && origemMatchesEstoque(o, estoqueItem)
            ? estoqueItem.id
            : o.entrada_id;
        weights.set(key, (weights.get(key) || 0) + massa);
      });
    });
  }

  const total = [...weights.values()].reduce((a, b) => a + b, 0);
  if (total <= 0) {
    const ids = new Set();
    related.forEach((t) =>
      (t.origens || []).forEach((o) => {
        if (o.entrada_id) ids.add(o.entrada_id);
      })
    );
    if (ids.size === 0) {
      if (estoqueItem && isVasilhameFromEntradaDireta(vasilhame, estoqueItem)) {
        weights.set(estoqueItem.id, 1);
      }
      return weights;
    }
    const w = 1 / ids.size;
    ids.forEach((id) => weights.set(id, w));
    return weights;
  }

  for (const [id, m] of weights) {
    weights.set(id, m / total);
  }
  return weights;
}

/** Tanque criado na própria entrada (sem transbordo intermediário). */
export function isVasilhameFromEntradaDireta(vasilhame, estoqueItem) {
  if (!vasilhame?.id || !estoqueItem?.id) return false;

  const lote = estoqueItem.lotes?.[0];
  const composicao = Array.isArray(vasilhame.composicao)
    ? vasilhame.composicao
    : [];
  const estoqueIds = composicao.map((c) => c?.estoque_id).filter(Boolean);

  // Dois lotes da mesma entrada geram dois tanques. A composição já aponta
  // o estoque de cada um; o irmão não entra no local deste saldo.
  if (estoqueIds.length > 0) {
    return estoqueIds.some((id) => idsEqual(id, estoqueItem.id));
  }

  if (lote?.vasilhame_id && idsEqual(lote.vasilhame_id, vasilhame.id)) {
    return true;
  }

  const tipo =
    lote?.tipo_recebimento || estoqueItem.tipo_recebimento || "";
  if (tipo !== "vasilhame") return false;

  const entradaId = estoqueItem.entrada_id;
  if (
    entradaId &&
    composicao.some((c) => c?.entrada_id && idsEqual(c.entrada_id, entradaId))
  ) {
    return true;
  }

  return false;
}

/**
 * Quantidade já baixada por saídas de embalado (enviadas ao fiscal).
 * Em saídas, `item.entrada_id` aponta para `estoque.id`.
 */
export function calcSaidasEmbalado(estoqueItem, saidas) {
  const id = estoqueItem?.id;
  if (!id) return 0;

  return (saidas || []).reduce((sum, saida) => {
    if (!isSaidaValidadaNoModulo(saida, ORIGEM_TRANSBORDO)) return sum;
    return (
      sum +
      (saida.itens || []).reduce((s, item) => {
        if (item.validado === false) return s;
        if (item.tipo !== "embalado") return s;
        return s + quantidadeItemParaEstoque(item, id);
      }, 0)
    );
  }, 0);
}

/** Ids de vasilhame com saída convencional validada no fiscal. */
function buildFiscalVasilhameIds(saidas) {
  const fiscalVasilhameIds = new Set();
  (saidas || []).forEach((saida) => {
    if (!isSaidaValidadaNoModulo(saida, ORIGEM_TRANSBORDO)) return;
    (saida.itens || []).forEach((item) => {
      if (item.validado === false) return;
      if (item.tipo === "convencional" && item.vasilhame_id) {
        fiscalVasilhameIds.add(item.vasilhame_id);
      }
    });
  });
  return fiscalVasilhameIds;
}

/**
 * Peso deste estoque no vasilhame (0..1). Usado para saber se a saída fiscal
 * já cobre a baixa — após troca de lote o Map pode guardar id em outro tipo.
 */
function weightForEstoqueInVasilhame(vasilhame, transbordos, estoqueItem) {
  if (!vasilhame || !estoqueItem?.id) return 0;
  const weights = getEstoqueWeightsForVasilhame(
    vasilhame,
    transbordos,
    estoqueItem
  );
  let w = Number(weights.get(estoqueItem.id)) || 0;
  if (w > 0) return w;
  for (const [k, weight] of weights) {
    if (!idsEqual(k, estoqueItem.id)) continue;
    w = Number(weight) || 0;
    break;
  }
  return w;
}

/** Saída fiscal já debita este estoque neste tanque — não baixar de novo no pátio. */
function fiscalJaDebitaEstoque(vasilhame, transbordos, estoqueItem) {
  return weightForEstoqueInVasilhame(vasilhame, transbordos, estoqueItem) > 0;
}

function buildEmbaladoByEstoqueId(saidas) {
  const index = new Map();
  (saidas || []).forEach((saida) => {
    if (!isSaidaValidadaNoModulo(saida, ORIGEM_TRANSBORDO)) return;
    (saida.itens || []).forEach((item) => {
      if (item.validado === false) return;
      if (item.tipo !== "embalado") return;
      const ids = estoqueIdsFromSaidaItem(item);
      ids.forEach((estoqueId) => {
        const id = String(estoqueId);
        const entry = index.get(id) || { litros: 0, massa: 0 };
        const qtd = quantidadeItemParaEstoque(item, estoqueId);
        entry.litros += qtd;
        entry.massa += qtd;
        index.set(id, entry);
      });
    });
  });
  return index;
}

/**
 * Índices reutilizáveis para calcular saldo de muitos itens sem varrer
 * saídas/vasilhames/OPs a cada linha da tela de Estoque.
 *
 * Inclui cache de FIFO/cadeia por estoque e índice de origens de embalagem
 * para a expansão encadeada — sem isso, ~N itens × 3 passagens × T OPs
 * trava o carregamento da grade.
 */
function buildVasilhamePatioBuckets(vasilhames = []) {
  const noPatio = [];
  const expedidos = [];
  /** @type {Map<string, object[]>} */
  const byEstoqueStamp = new Map();
  /** @type {Map<string, object[]>} */
  const tankagemByCodigo = new Map();

  for (const v of vasilhames || []) {
    if (!v) continue;
    // Inline (evita depender da ordem de hoisting de isVasilhameExpedido).
    const expedido =
      v.status === "Expedido" ||
      (v.data_saida != null && String(v.data_saida).trim() !== "");
    if (expedido) {
      expedidos.push(v);
      continue;
    }
    if ((v.status || "No Pátio") !== "No Pátio") continue;
    noPatio.push(v);
    for (const stamp of collectComposicaoEstoqueStamps(v.composicao)) {
      const list = byEstoqueStamp.get(stamp);
      if (!list) byEstoqueStamp.set(stamp, [v]);
      else list.push(v);
    }
    if ((v.tipo || "") === "Tankagem") {
      const codigo = normCodigo(v.placa || v.tanka || "");
      if (codigo) {
        const list = tankagemByCodigo.get(codigo);
        if (!list) tankagemByCodigo.set(codigo, [v]);
        else list.push(v);
      }
    }
  }
  return { noPatio, expedidos, byEstoqueStamp, tankagemByCodigo };
}

/**
 * Indexa shares FIFO tanka→pátio por vasilhame_id (e por placa) para lookup O(1).
 * @returns {{
 *   byDestinoKey: Map<string, Map<string, number>>,
 *   byVasilhameId: Map<string, Map<string, number>>,
 * }}
 */
function indexTankaFifoVasilhameShares(transbordos = [], vasilhames = []) {
  const byDestinoKey = computeTankaFifoVasilhameShares(transbordos);
  /** @type {Map<string, Map<string, number>>} */
  const byVasilhameId = new Map();
  const transbordoById = getTransbordoIndex(transbordos).byId;
  const vasIdx = getVasilhameIndex(vasilhames);

  const mergeInto = (vasId, estMap) => {
    if (!vasId || !estMap) return;
    let target = byVasilhameId.get(vasId);
    if (!target) {
      target = new Map();
      byVasilhameId.set(vasId, target);
    }
    for (const [estId, vol] of estMap) {
      target.set(estId, roundVolume((target.get(estId) || 0) + (Number(vol) || 0)));
    }
  };

  for (const [destinoKey, estMap] of byDestinoKey) {
    const parts = String(destinoKey).split("|");
    const transbordoId = parts[0] || "";
    const vasExistenteId = parts[1] || "";
    const placa = parts[2] || "";
    const barril = parts[3] || "";
    const destinoIdxRaw = parts[4];
    // Evita somar a mesma fatia 2× no mesmo tanque (resolved + placa).
    const mergedVasIds = new Set();
    const mergeOnce = (vasId) => {
      if (!vasId || mergedVasIds.has(vasId)) return;
      mergedVasIds.add(vasId);
      mergeInto(vasId, estMap);
    };

    // Id gravado no destino (pode estar stale após recriar o tanque).
    if (vasExistenteId) mergeOnce(vasExistenteId);

    const t = transbordoById.get(transbordoId);
    const destino = t
      ? destinoIdxRaw !== undefined && destinoIdxRaw !== ""
        ? (t.destinos || [])[Number(destinoIdxRaw)]
        : (t.destinos || []).find(
            (d, di) => tankaFifoDestinoShareKey(t.id, d, di) === destinoKey
          )
      : null;
    const resolved = destino
      ? resolveVasilhameFromDestino(destino, t, vasilhames)
      : null;
    if (resolved?.id) mergeOnce(resolved.id);

    // Placa/barril: garante lookup mesmo com vasilhame_existente_id vazio
    // ou divergente (METANOL Vibra T550 — Saldo Tanque split entre irmãs).
    // O rótulo de uma embalagem unitária pode se repetir em várias OPs.
    if (placa && !isVasilhameLegadoEmbalado(destino?.tipo_embalagem)) {
      const pb = placaBarrilKey(placa, barril);
      if (pb !== EMPTY_PLACA_KEY) {
        for (const v of vasIdx.byPlacaKey.get(pb) || []) {
          if (v?.id) mergeOnce(v.id);
        }
      }
      // normPlaca no key pode diferir de placaBarrilKey — tenta match frouxo.
      const placaNorm = normCodigo(placa);
      if (placaNorm) {
        for (const v of vasilhames || []) {
          if (!v?.id) continue;
          if (normCodigo(v.placa || "") !== placaNorm) continue;
          if (barril && String(v.barril || "").trim() !== String(barril).trim()) {
            continue;
          }
          mergeOnce(v.id);
        }
      }
    }
  }

  return { byDestinoKey, byVasilhameId };
}

export function createEstoqueSaldoContext(
  transbordos = [],
  saidas = [],
  vasilhames = [],
  ajustes = [],
  estoques = []
) {
  const transbordoIndex = getTransbordoIndex(transbordos);
  const patioBuckets = buildVasilhamePatioBuckets(vasilhames);
  const tankaFifoShares = indexTankaFifoVasilhameShares(transbordos, vasilhames);
  return {
    transbordos,
    saidas,
    vasilhames,
    ajustes,
    ajustesByEstoqueId: indexAjustesByEstoqueId(ajustes),
    estoqueLoteById: buildEstoqueLoteById(estoques),
    vasilhameById: new Map((vasilhames || []).map((v) => [v.id, v])),
    fiscalVasilhameIds: buildFiscalVasilhameIds(saidas),
    embaladoByEstoqueId: buildEmbaladoByEstoqueId(saidas),
    transbordoIndex,
    origemEmbalagemIndex: buildOrigemEmbalagemIndex(transbordos, vasilhames),
    vasilhamesNoPatio: patioBuckets.noPatio,
    vasilhamesExpedidos: patioBuckets.expedidos,
    vasilhamesByEstoqueStamp: patioBuckets.byEstoqueStamp,
    tankagemByCodigo: patioBuckets.tankagemByCodigo,
    tankaFifoSharesByDestinoKey: tankaFifoShares.byDestinoKey,
    tankaFifoSharesByVasilhameId: tankaFifoShares.byVasilhameId,
    /** @type {Map<string, Array>} */
    fifoByEstoqueId: new Map(),
    /** @type {Map<string, Array>} */
    chainByEstoqueId: new Map(),
    /** @type {Map<string, Set<string>>} */
    tankaIdsByVasilhameId: new Map(),
    /**
     * Litros já atribuídos a cada vasilhame No Pátio neste ctx.
     * Evita que entradas irmãs (mesmo produto/cliente) somem o tanque
     * inteiro mais de uma vez no consolidado de Saldo Tanque.
     * @type {Map<string, number>}
     */
    claimedLitersByVasilhameId: new Map(),
    /**
     * Litros já atribuídos por vasilhame+lote (`vasId|loteKey`).
     * Em tanque misto, preserva a fatia de cada lote na composição
     * (TEG Vibra 10764-5: 4031 + 470,258 + 42,742).
     * @type {Map<string, number>}
     */
    claimedLitersByVasilhameLote: new Map(),
  };
}

/** Indexa Σ quantidade_signed do ledger por estoque_id. */
export function indexAjustesByEstoqueId(ajustes = []) {
  /** @type {Map<string, { total: number, embalado: number, tanque: number, tanka: number }>} */
  const map = new Map();
  for (const a of ajustes || []) {
    const id = String(a?.estoque_id || "");
    if (!id) continue;
    let entry = map.get(id);
    if (!entry) {
      entry = { total: 0, embalado: 0, tanque: 0, tanka: 0 };
      map.set(id, entry);
    }
    const signed = Number(a.quantidade_signed) || 0;
    entry.total = roundQuantidade(entry.total + signed);
    if (a.tipo_local === "embalado") {
      entry.embalado = roundQuantidade(entry.embalado + signed);
    } else if (a.tipo_local === "tanque") {
      entry.tanque = roundQuantidade(entry.tanque + signed);
    } else if (a.tipo_local === "tanka") {
      entry.tanka = roundQuantidade(entry.tanka + signed);
    }
  }
  return map;
}

/** Δ de ajuste manual embalado (ledger) na UOM do estoque. */
function ajusteEmbaladoFromContext(ctx, estoqueItem) {
  const id = estoqueItem?.id;
  if (!id || !ctx?.ajustesByEstoqueId) return 0;
  return Number(ctx.ajustesByEstoqueId.get(String(id))?.embalado) || 0;
}

function saidasEmbaladoFromContext(ctx, estoqueItem) {
  const id = estoqueItem?.id;
  if (!id || !ctx?.embaladoByEstoqueId) return null;
  const entry = ctx.embaladoByEstoqueId.get(String(id));
  if (!entry) return 0;
  return estoqueOperaEmLitros(estoqueItem) ? entry.litros : entry.massa;
}

export function mapEstoqueListWithSaldo(
  estoqueList,
  transbordos,
  saidas,
  vasilhames = []
) {
  const ctx = createEstoqueSaldoContext(
    transbordos,
    saidas,
    vasilhames,
    [],
    estoqueList
  );
  return (estoqueList || []).map((item) => {
    const saldo_final = computeEstoqueSaldo(item, transbordos, saidas, vasilhames, ctx);
    return {
      ...item,
      saldo_final,
      saldo_atual: saldo_final,
      expedido: Math.max(
        0,
        (Number(item?.saldo_inicial ?? item?.quantidade) || 0) - saldo_final
      ),
    };
  });
}

/**
 * Massa/volume já baixado por saídas convencionais fiscais
 * cujos vasilhames se originaram deste estoque (via transbordo ou entrada direta).
 *
 * Se o tanque ainda está No Pátio com conteúdo, a baixa fiscal não consumiu o
 * físico — não debita (evita saldo errado quando a saída fiscal existe mas o
 * vasilhame foi mantido/restaurado no pátio).
 */
export function calcSaidasConvencional(
  estoqueItem,
  saidas,
  vasilhames = [],
  transbordos = [],
  saldoCtx = null
) {
  const id = estoqueItem?.id;
  if (!id) return 0;

  const vasilhameById =
    saldoCtx?.vasilhameById ?? getVasilhameIndex(vasilhames).byId;

  /**
   * Cap restante por vasilhame_id (conteúdo atribuível a este estoque).
   * Evita double-count quando o mesmo tanque aparece em 2 saídas —
   * ex.: IDOS 143 id 652, placa 13062-3 em S354 (T522) e S020 legado
   * apontando o mesmo id → debitava 3.000 L em vez de 1.500 L.
   * Saídas parciais legítimas do mesmo tanque ainda somam até o teto.
   */
  const remainingByVas = new Map();
  let total = 0;

  for (const saida of saidas || []) {
    if (!isSaidaValidadaNoModulo(saida, ORIGEM_TRANSBORDO)) continue;
    for (const item of saida.itens || []) {
      if (item.validado === false) continue;
      if (item.tipo !== "convencional" || !item.vasilhame_id) continue;
      const v = vasilhameById.get(item.vasilhame_id);
      if (!v) continue;
      // Tanque ainda no pátio com volume/peso → conteúdo não saiu de fato
      const aindaNoPatio =
        (v.status || "No Pátio") === "No Pátio" &&
        (v.data_saida == null || String(v.data_saida).trim() === "") &&
        ((Number(v.volume) || 0) > 0 || (Number(v.peso_liquido) || 0) > 0);
      if (aindaNoPatio) continue;

      const w = weightForEstoqueInVasilhame(v, transbordos, estoqueItem);
      if (w <= 0) continue;
      // Baixa na UOM do estoque: L/gal → volume; kg/lb → massa.
      // Embalado em kg NÃO pode preferir volume_solicitado (litros do tanque),
      // senão 1500 L vira "1500 kg" e o saldo fica inflado (ex.: 8250−4500=3750).
      let qtd = 0;
      if (estoqueOperaEmLitros(estoqueItem)) {
        qtd =
          Number(item.volume_solicitado) ||
          Number(item.quantidade_solicitada) ||
          0;
      } else if (isEstoqueEmbaladoMassa(estoqueItem)) {
        qtd =
          Number(item.quantidade_solicitada) ||
          Number(item.peso_liquido) ||
          0;
        const vol = Number(item.volume_solicitado) || 0;
        const dens = resolveDensidadeParaMassa(estoqueItem, {
          vasilhame: v,
          transbordos,
        });
        // Volume × dens canônico: 917 L @ 1,09 → 1.000 kg (não 999,53).
        if (vol > 0 && dens > 0) {
          qtd = massaKgFromLitrosOperacionais(vol, dens, qtd);
        }
      } else {
        qtd =
          Number(item.quantidade_solicitada) ||
          Number(item.peso_liquido) ||
          0;
      }

      let contrib = qtd * w;
      if (!(contrib > 0)) continue;

      const vasKey = String(item.vasilhame_id);
      if (!remainingByVas.has(vasKey)) {
        const tankFull = resolveQuantidadeVasilhameParaBaixa(
          estoqueItem,
          v,
          transbordos
        );
        // Teto = fatia deste estoque no tanque (volume/massa × peso).
        remainingByVas.set(
          vasKey,
          tankFull > 0 ? tankFull * w : contrib
        );
      }
      const remaining = remainingByVas.get(vasKey) || 0;
      if (!(remaining > 0)) continue;
      if (contrib > remaining) contrib = remaining;
      remainingByVas.set(vasKey, remaining - contrib);
      total += contrib;
    }
  }

  return estoqueOperaEmLitros(estoqueItem)
    ? roundVolume(total)
    : roundQuantidade(total);
}

/** Vasilhame marcado como expedido (saída registrada no pátio). */
export function isVasilhameExpedido(vasilhame) {
  if (!vasilhame) return false;
  if (vasilhame.status === "Expedido") return true;
  const data = vasilhame.data_saida;
  return data != null && String(data).trim() !== "";
}

/** Estoque operacional em litros (entrada/embalado em L ou gal). */
export function estoqueOperaEmLitros(estoqueItem) {
  return isUnidadeVolumeEntrada(getEstoqueUnidadeEntrada(estoqueItem));
}

/**
 * Volume (L) do conteúdo do vasilhame para baixa de estoque em litros.
 * Preferência: volume atual → composição → volume do OP.
 * Não usa peso÷densidade (gera distorção, ex.: 500 kg / 0,4 = 1.250 L).
 */
export function resolveVolumeVasilhameParaBaixa(vasilhame, transbordos = []) {
  if (!vasilhame) return 0;

  const vol = Number(vasilhame.volume) || 0;
  if (vol > 0) return vol;

  const fromComp = (vasilhame.composicao || []).reduce(
    (s, c) => s + (Number(c.quantidade_l) || 0),
    0
  );
  if (fromComp > 0) return fromComp;

  const related = findTransbordosForVasilhame(vasilhame, transbordos);
  let fromOp = 0;
  for (const t of related) {
    for (const d of t.destinos || []) {
      const sameId =
        d.vasilhame_existente_id &&
        d.vasilhame_existente_id === vasilhame.id;
      const samePlaca =
        placaBarrilKey(d.placa || d.tanka_codigo, d.barril) ===
          placaBarrilKey(vasilhame.placa, vasilhame.barril) &&
        placaBarrilKey(vasilhame.placa, vasilhame.barril) !== "||";
      if (!sameId && !samePlaca) continue;
      fromOp += Number(d.volume_total || d.volume) || 0;
    }
  }
  return fromOp > 0 ? fromOp : 0;
}

/**
 * Placas quase iguais (diferença de 1 dígito) — cobre typo OP vs cadastro
 * (ex.: destino `0326905002` vs vasilhame `032690502` no T296/METANOL).
 */
function placasQuaseIguais(a, b) {
  const da = String(a || "").replace(/\D/g, "");
  const db = String(b || "").replace(/\D/g, "");
  if (!da || !db) return false;
  if (da === db) return true;
  if (Math.abs(da.length - db.length) !== 1) return false;
  const longer = da.length > db.length ? da : db;
  const shorter = da.length > db.length ? db : da;
  for (let i = 0; i < longer.length; i += 1) {
    if (longer.slice(0, i) + longer.slice(i + 1) === shorter) return true;
  }
  return false;
}

function vasilhameMatchesTransbordo(v, transbordo) {
  if (!v || !transbordo) return false;
  if (transbordo.id && v.transbordo_id && v.transbordo_id === transbordo.id) {
    return true;
  }
  const code = String(transbordo.codigo_transbordo || "").trim();
  if (!code) return false;
  return (
    String(v.numero_op || "").trim() === code ||
    String(v.codigo || "").trim() === code
  );
}

/** Localiza o vasilhame gerado/associado a um destino de OP. */
function resolveVasilhameFromDestino(destino, transbordo, vasilhames = []) {
  if (!destino) return null;
  const index = getVasilhameIndex(vasilhames);

  if (destino.vasilhame_existente_id) {
    const byId = index.byId.get(destino.vasilhame_existente_id);
    if (byId) return byId;
  }

  const key = placaBarrilKey(destino.placa || destino.tanka_codigo, destino.barril);
  const sameOp = transbordo?.id
    ? index.byTransbordoId.get(transbordo.id) || []
    : [];
  if (isVasilhameLegadoEmbalado(destino.tipo_embalagem)) {
    const destinoIndex = transbordo?.destinos?.indexOf(destino) ?? -1;
    const candidates = (sameOp.length > 0
      ? sameOp
      : (vasilhames || []).filter(
          (v) => !v.transbordo_id && vasilhameMatchesTransbordo(v, transbordo)
        )
    ).filter((v) => v.tipo === destino.tipo_embalagem);
    if (destinoIndex >= 0) {
      const byIndex = candidates.find(
        (v) => String(v.destino_index) === String(destinoIndex)
      );
      if (byIndex) return byIndex;
    }

    // Legado sem índice: só usa um vínculo inequívoco dentro da própria OP.
    const legacy = candidates.filter(
      (v) =>
        (destinoIndex < 0 || v.destino_index == null) &&
        (key === EMPTY_PLACA_KEY || placaBarrilKey(v.placa, v.barril) === key)
    );
    if (legacy.length !== 1) return null;
    if (key !== EMPTY_PLACA_KEY) return legacy[0];
    const sameType = (transbordo?.destinos || []).filter(
      (d) => d?.tipo_embalagem === destino.tipo_embalagem
    );
    return sameType.length === 1 ? legacy[0] : null;
  }

  if (key !== EMPTY_PLACA_KEY) {
    const byPlaca = (index.byPlacaKey.get(key) || []).find((v) => {
      if (transbordo?.id && v.transbordo_id && v.transbordo_id !== transbordo.id) {
        return false;
      }
      return true;
    });
    if (byPlaca) return byPlaca;
  }

  if (transbordo?.id) {
    const byOpExact = sameOp.find(
      (v) => key === EMPTY_PLACA_KEY || placaBarrilKey(v.placa, v.barril) === key
    );
    if (byOpExact) return byOpExact;
  }

  // Fallback: typo de placa no destino vs cadastro, preferindo o mesmo OP.
  // Só varre candidatos do OP (não a lista inteira de vasilhames) — no caminho
  // quente da grade isso era O(V) por destino × item e travava o carregamento.
  const placaDest = destino.placa || destino.tanka_codigo || "";
  if (!placaDest) return null;
  const fuzzySameOp = sameOp.find((v) => placasQuaseIguais(placaDest, v.placa));
  if (fuzzySameOp) return fuzzySameOp;

  // Sem vínculo por transbordo_id: tenta casar por código OP (conjunto pequeno).
  if (transbordo && sameOp.length === 0) {
    const list = Array.isArray(vasilhames) ? vasilhames : [];
    return (
      list.find(
        (v) =>
          vasilhameMatchesTransbordo(v, transbordo) &&
          placasQuaseIguais(placaDest, v.placa)
      ) || null
    );
  }
  return null;
}

/**
 * Litros retirados deste estoque (origem do OP) vinculados ao vasilhame.
 */
export function resolveVolumeRetiradoEstoqueParaVasilhame(
  estoqueId,
  vasilhame,
  transbordos = [],
  estoqueItem = null
) {
  if (!estoqueId || !vasilhame) return 0;
  const related = findTransbordosForVasilhame(vasilhame, transbordos);
  let total = 0;
  for (const t of related) {
    for (const o of t.origens || []) {
      const match = estoqueItem
        ? origemMatchesEstoque(o, estoqueItem)
        : o.entrada_id === estoqueId;
      if (!match) continue;
      total += Number(o.volume_retirado) || 0;
    }
  }
  return total;
}

/**
 * Massa do conteúdo do vasilhame para baixa de estoque.
 * Se o volume já foi zerado (saída fiscal), usa composição ou destino do OP.
 * Se peso_liquido foi gravado igual ao volume (L copiado como kg) e há
 * densidade ≠ 1, reconverte volume × densidade.
 */
export function resolveMassaVasilhameParaBaixa(vasilhame, transbordos = []) {
  if (!vasilhame) return 0;

  let dens =
    parseFloat(String(vasilhame.densidade || "0").replace(",", ".")) || 0;
  const vol = Number(vasilhame.volume) || 0;
  const peso = Number(vasilhame.peso_liquido) || 0;

  const related = findTransbordosForVasilhame(vasilhame, transbordos);
  if (dens <= 0) {
    for (const t of related) {
      const densT =
        parseFloat(String(t.densidade || "0").replace(",", ".")) || 0;
      if (densT > 0) {
        dens = densT;
        break;
      }
    }
  }

  // Volume operacional × dens com recuperação do saldo inteiro
  // (917 L @ 1,09 → 1.000 kg; peso residual 999,53 também recupera).
  if (vol > 0 && dens > 0 && dens < 20) {
    return massaKgFromLitrosOperacionais(vol, dens, peso);
  }
  if (peso > 0) return peso;

  const fromComp = (vasilhame.composicao || []).reduce(
    (s, c) => s + (Number(c.quantidade_kg) || 0),
    0
  );
  if (fromComp > 0) return fromComp;

  const fromCompL = (vasilhame.composicao || []).reduce(
    (s, c) => s + (Number(c.quantidade_l) || 0),
    0
  );
  if (fromCompL > 0 && dens > 0) {
    return massaKgFromLitrosOperacionais(fromCompL, dens, fromComp);
  }

  let fromOp = 0;
  for (const t of related) {
    const densT =
      parseFloat(String(t.densidade || "0").replace(",", ".")) || dens;
    for (const d of t.destinos || []) {
      const sameId =
        d.vasilhame_existente_id &&
        d.vasilhame_existente_id === vasilhame.id;
      const samePlaca =
        placaBarrilKey(d.placa || d.tanka_codigo, d.barril) ===
          placaBarrilKey(vasilhame.placa, vasilhame.barril) &&
        placaBarrilKey(vasilhame.placa, vasilhame.barril) !== "||";
      if (!sameId && !samePlaca) continue;
      const pesoDest = Number(d.peso_liquido) || 0;
      const volDest = Number(d.volume_total || d.volume) || 0;
      if (volDest > 0 && densT > 0) {
        fromOp += massaKgFromLitrosOperacionais(volDest, densT, pesoDest);
        continue;
      }
      if (pesoDest > 0) fromOp += pesoDest;
    }
  }
  return fromOp;
}

/**
 * Quantidade a baixar do estoque na unidade operacional do registro.
 * - Entrada em L/gal: volume do tanque/embalagem.
 * - Embalado unitário (IBC/bombona/tambor) em kg/lb: o "volume" já é a UOM.
 * - Tanque clássico / tankagem com estoque em massa: sempre kg (L × densidade).
 */
export function resolveQuantidadeVasilhameParaBaixa(
  estoqueItem,
  vasilhame,
  transbordos = []
) {
  const unitario = isVasilhameLegadoEmbalado(vasilhame?.tipo || "");
  if (estoqueOperaEmLitros(estoqueItem) || (isEstoqueEmbalado(estoqueItem) && unitario)) {
    const vol = resolveVolumeVasilhameParaBaixa(vasilhame, transbordos);
    if (vol > 0) return vol;
    // Fallback legado quando só havia massa gravada
    if (isEstoqueEmbaladoMassa(estoqueItem)) {
      return resolveMassaVasilhameParaBaixa(vasilhame, transbordos);
    }
    return vol;
  }
  return resolveMassaVasilhameParaBaixa(vasilhame, transbordos);
}

/**
 * Quantidade já baixada porque o vasilhame de origem foi expedido no pátio.
 * Em estoque com entrada em L/gal ou Embalado: percorre os OPs e soma
 * volume_retirado (já na UOM da entrada) proporcional aos destinos expedidos —
 * nunca peso÷densidade / volume×densidade.
 */
export function calcVasilhamesExpedidosPatio(
  estoqueItem,
  vasilhames = [],
  transbordos = [],
  saidas = [],
  saldoCtx = null
) {
  const id = estoqueItem?.id;
  if (!id) return 0;

  const fiscalVasilhameIds =
    saldoCtx?.fiscalVasilhameIds ?? buildFiscalVasilhameIds(saidas);

  // Sempre baixa via FIFO/cadeia/composição. O ramo só-massa falhava quando
  // composicao.estoque_id era id de tanka (origem isotanque): weight=0 e o
  // granel em kg não debitava envases já Expedido (METANOL E508 / id 419).
  const usaQtdOrigemOp = true;

  if (usaQtdOrigemOp) {
    let total = 0;
    const countedDirect = new Set();
    const vasilhameById = getVasilhameIndex(vasilhames).byId;

    const debitaExpedidoSeCaber = (vasId, volBruto) => {
      if (!(volBruto > 0) || countedDirect.has(vasId)) return;
      const v = vasilhameById.get(vasId);
      if (!v || !isVasilhameExpedido(v)) return;
      if (
        fiscalVasilhameIds.has(v.id) &&
        fiscalJaDebitaEstoque(v, transbordos, estoqueItem)
      ) {
        return;
      }

      // Composição lastreada por id manda: após troca de lote REP (OF→OS),
      // a fatia FIFO do OP pode apontar um tanque que já não carrega este estoque.
      // Stamps que são só id de tanka (origem isotanque) não bloqueiam.
      const composicao = Array.isArray(v.composicao) ? v.composicao : [];
      const hasStamps = collectComposicaoEstoqueStamps(composicao).size > 0;
      let qtd = volBruto;
      if (hasStamps) {
        const compOpts = composicaoOptsForVasilhame(
          estoqueItem,
          v,
          transbordos
        );
        const fromComp = composicao.reduce((s, c) => {
          if (
            !idsEqual(c.estoque_id, id) &&
            !idsEqual(c.entrada_id, id)
          ) {
            return s;
          }
          return s + quantidadeComposicaoOperacional(c, estoqueItem, compOpts);
        }, 0);
        if (fromComp > 0) {
          qtd = fromComp;
        } else if (
          compositionHasMixedEstoqueAndTankaStamps(v, transbordos)
        ) {
          // Mesma regra do Saldo Tanque: lote+tanka só em tanque misto.
          const loteEstoque = normLoteKey(
            estoqueItem.lote || estoqueItem.lotes?.[0]?.lote
          );
          const tankaIds = collectTankaIdsForVasilhame(v, transbordos);
          const fromLote = loteEstoque
            ? composicao.reduce((s, c) => {
                if (normLoteKey(c.lote) !== loteEstoque) return s;
                if (!composicaoSliceAttributableByLote(c, id, tankaIds)) {
                  return s;
                }
                return (
                  s + quantidadeComposicaoOperacional(c, estoqueItem, compOpts)
                );
              }, 0)
            : 0;
          if (fromLote > 0) {
            qtd = fromLote;
          } else if (vasilhameHasManualLote(v)) {
            // Lote renomeado manualmente na tela de Vasilhames: mantém a fatia
            // vinculada por id via FIFO/cadeia em vez de pular a baixa.
            qtd = volBruto;
          } else {
            return;
          }
        } else if (compositionStampsAreOnlyTankaIds(v, transbordos)) {
          // Stamp só de tanka: mantém a fatia FIFO/cadeia (volBruto).
          // Não redistribuir por lote entre entradas irmãs.
          qtd = volBruto;
        } else {
          // Stamp de outro estoque real (ex.: troca REP) — não debita.
          return;
        }
      }

      const tankCap = resolveQuantidadeVasilhameParaBaixa(
        estoqueItem,
        v,
        transbordos
      );
      if (tankCap > 0 && qtd > tankCap) qtd = tankCap;

      total += qtd;
      countedDirect.add(vasId);
    };

    // 1) Destinos FIFO deste estoque (mesma base da tela DESTINOS).
    // Nunca ratear origemVol por todos os destinos do OP — isso debitava
    // tanque expedido de outro lote no mesmo OP (ex.: 9.000 → 8.333,333).
    const fifoRows = listDestinosFifoForEstoque(
      estoqueItem,
      transbordos,
      saldoCtx
    );
    const fatiasFifo = indexFatiasEstoquePorVasilhame(
      fifoRows,
      transbordos,
      vasilhames,
      estoqueItem
    );
    for (const [vasId, vol] of fatiasFifo) {
      debitaExpedidoSeCaber(vasId, vol);
    }

    // 2) Produto que passou por tanka (ou outro vasilhame) antes do envase.
    // A baixa usa o lote do transbordo, não o lote atual do tanque: um
    // lote_manual (ex.: OF-1417-26 renomeado para OS-1831-26) não pode
    // esconder o volume já expedido.
    const chainRows = listHistoricoTransbordosEncadeados(
      estoqueItem,
      transbordos,
      vasilhames,
      saldoCtx
    );
    const fatias = indexFatiasEstoquePorVasilhame(
      chainRows,
      transbordos,
      vasilhames,
      estoqueItem
    );
    for (const [vasId, vol] of fatias) {
      debitaExpedidoSeCaber(vasId, vol);
    }

    // 3) Entrada direta / composição em tanque expedido ainda não coberto
    const expedidosList = saldoCtx?.vasilhamesExpedidos || vasilhames || [];
    for (const v of expedidosList) {
      if (countedDirect.has(v.id)) continue;
      if (!isVasilhameExpedido(v)) continue;
      if (
        fiscalVasilhameIds.has(v.id) &&
        fiscalJaDebitaEstoque(v, transbordos, estoqueItem)
      ) {
        continue;
      }

      const composicao = Array.isArray(v.composicao) ? v.composicao : [];
      const compOpts = composicaoOptsForVasilhame(
        estoqueItem,
        v,
        transbordos
      );
      const fromComp = composicao.reduce((s, c) => {
        if (
          !idsEqual(c.estoque_id, id) &&
          !idsEqual(c.entrada_id, id)
        ) {
          return s;
        }
        return s + quantidadeComposicaoOperacional(c, estoqueItem, compOpts);
      }, 0);
      if (fromComp > 0) {
        debitaExpedidoSeCaber(v.id, fromComp);
        continue;
      }

      if (!isVasilhameFromEntradaDireta(v, estoqueItem)) continue;
      debitaExpedidoSeCaber(
        v.id,
        resolveQuantidadeVasilhameParaBaixa(estoqueItem, v, transbordos)
      );
    }

    return isEstoqueEmbalado(estoqueItem) &&
      isUnidadeMassaEntrada(getEstoqueUnidadeEntrada(estoqueItem))
      ? roundMass(total)
      : roundVolume(total);
  }

  return (vasilhames || []).reduce((sum, v) => {
    if (!isVasilhameExpedido(v)) return sum;
    // Massa: se a fiscal já aponta peso para este estoque, deixa o convencional.
    // Sem peso (troca de lote / vínculo perdido), ainda baixa pelo fallback OP.
    const w = weightForEstoqueInVasilhame(v, transbordos, estoqueItem);
    if (fiscalVasilhameIds.has(v.id) && w > 0) return sum;
    if (w <= 0) return sum;

    const qtd = resolveMassaVasilhameParaBaixa(v, transbordos);
    return sum + qtd * w;
  }, 0);
}

/**
 * Coleta os IDs reais de estoque de origem de um vasilhame (por id, nunca só por lote):
 * 1) composição lastreada (`estoque_id`/`entrada_id`), descartando ids de tanka
 * 2) origens diretas do OP (`getEstoqueWeightsForVasilhame`), descartando ids de tanka
 * 3) cadeia FIFO tanka → vasilhame (`tankaFifoByVasId`)
 * 4) entrada direta (`isVasilhameFromEntradaDireta`)
 */
function collectEstoqueIdsForVasilhame(
  vasilhame,
  transbordos = [],
  estoqueList = [],
  tankaFifoByVasId = null
) {
  const ids = new Set();
  if (!vasilhame) return ids;

  const tankaIds = collectTankaIdsForVasilhame(vasilhame, transbordos);
  const addIfEstoqueId = (rawId) => {
    if (rawId == null || String(rawId).trim() === "") return;
    if (tankaIds.has(String(rawId))) return;
    ids.add(rawId);
  };

  for (const c of Array.isArray(vasilhame.composicao) ? vasilhame.composicao : []) {
    if (c?.estoque_id) addIfEstoqueId(c.estoque_id);
    if (c?.entrada_id) addIfEstoqueId(c.entrada_id);
  }

  const weights = getEstoqueWeightsForVasilhame(vasilhame, transbordos);
  weights.forEach((w, estoqueId) => {
    if (w > 0) addIfEstoqueId(estoqueId);
  });

  if (vasilhame.id && tankaFifoByVasId) {
    const byEst = tankaFifoByVasId.get(vasilhame.id);
    if (byEst) {
      for (const [estoqueId, vol] of byEst) {
        if (Number(vol) > 0) addIfEstoqueId(estoqueId);
      }
    }
  }

  (estoqueList || []).forEach((e) => {
    if (isVasilhameFromEntradaDireta(vasilhame, e)) ids.add(e.id);
  });

  return ids;
}

/** Estoque IDs de origem afetados por um vasilhame (OP, cadeia tanka ou entrada direta). */
export function resolveEstoqueIdsFromVasilhame(
  vasilhame,
  transbordos = [],
  estoqueList = []
) {
  if (!vasilhame) return [];
  const tankaFifoByVasId =
    transbordos && transbordos.length > 0
      ? indexTankaFifoVasilhameShares(transbordos, [vasilhame]).byVasilhameId
      : null;
  return [
    ...collectEstoqueIdsForVasilhame(
      vasilhame,
      transbordos,
      estoqueList,
      tankaFifoByVasId
    ),
  ];
}

function isTipoSaidaEmbalado(tipo) {
  return String(tipo || "").trim().toLowerCase() === "embalado";
}

function sameLoteText(a, b) {
  const left = String(a || "").trim().toLowerCase();
  const right = String(b || "").trim().toLowerCase();
  return Boolean(left) && left === right;
}

function sameProdutoSaidaEstoque(item, estoqueItem) {
  if (
    item?.produto_id &&
    estoqueItem?.produto_id &&
    String(item.produto_id) === String(estoqueItem.produto_id)
  ) {
    return true;
  }
  if (
    item?.produto_codigo &&
    estoqueItem?.produto_codigo &&
    String(item.produto_codigo).trim() ===
      String(estoqueItem.produto_codigo).trim()
  ) {
    return true;
  }
  if (
    item?.produto_nome &&
    estoqueItem?.produto_nome &&
    String(item.produto_nome).trim().toLowerCase() ===
      String(estoqueItem.produto_nome).trim().toLowerCase()
  ) {
    return true;
  }
  return false;
}

/**
 * Lista saídas que efetivamente baixaram o estoque
 * (embalado direto + convencional via vasilhame/transbordo).
 * Alinha com o saldo: só itens baixados (`itemFoiBaixado`).
 * Saída ainda Pendente na lista (outros itens aguardando) mantém o
 * registro dos itens já validados; some só ao desvalidar o item/módulo.
 */
export function listSaidasHistoricoForEstoque(
  estoqueItem,
  saidas = [],
  vasilhames = [],
  transbordos = []
) {
  const id = estoqueItem?.id;
  if (!id) return [];

  const vasilhameById = new Map((vasilhames || []).map((v) => [v.id, v]));
  let tankaFifoByVasId = null;
  const getTankaFifoByVasId = () => {
    if (!tankaFifoByVasId) {
      tankaFifoByVasId = indexTankaFifoVasilhameShares(
        transbordos,
        vasilhames
      ).byVasilhameId;
    }
    return tankaFifoByVasId;
  };
  const estoqueEmbalado =
    Boolean(estoqueItem?.embalado || estoqueItem?.lotes?.[0]?.embalado) ||
    resolveTipoRecebimentoEstoque(estoqueItem) === "embalado";
  const rows = [];

  (saidas || []).forEach((saida) => {
    (saida.itens || []).forEach((item, idx) => {
      // Mesmo critério de calcSaidasEmbalado / baixa fiscal: só o que debitou.
      // Saída pendente/desvalidada não aparece; volta ao validar de novo.
      if (!isSaidaValidadaNoModulo(saida, resolveItemOrigem(item))) return;
      if (item.validado === false) return;
      if (!itemFoiBaixado(item, saida)) return;

      let quantidade = 0;
      let unidade = "kg";
      let linked = false;
      const tipoEmbalado = isTipoSaidaEmbalado(item.tipo);

      if (tipoEmbalado) {
        const qtdEstoque = quantidadeItemParaEstoque(item, id);
        if (qtdEstoque > 0) {
          linked = true;
          quantidade = qtdEstoque;
          unidade = estoqueItem.unidade_medida || item.unidade || "kg";
        } else if (
          estoqueEmbalado &&
          sameLoteText(item.lote, estoqueItem.lote) &&
          sameProdutoSaidaEstoque(item, estoqueItem) &&
          // Fallback só quando a saída não aponta nenhum estoque físico.
          estoqueIdsFromSaidaItem({ ...item, tipo: "embalado" }).length === 0
        ) {
          linked = true;
          quantidade =
            item.quantidade_carregada != null &&
            item.quantidade_carregada !== ""
              ? Number(item.quantidade_carregada) || 0
              : Number(item.quantidade_solicitada) || 0;
          unidade = item.unidade || estoqueItem.unidade_medida || "kg";
        }
      } else if (item.tipo === "convencional" && item.vasilhame_id) {
        const v = vasilhameById.get(item.vasilhame_id);
        if (v) {
          // Item já baixado conta mesmo com a saída ainda Pendente na lista
          // (outros itens aguardando validação).
          let w = weightForEstoqueInVasilhame(v, transbordos, estoqueItem);
          // Origem via tanka: resolve participação pela cadeia FIFO por id do estoque.
          if (w <= 0) {
            const byEst = getTankaFifoByVasId().get(v.id);
            if (byEst && byEst.size > 0) {
              let mine = 0;
              let totalShare = 0;
              for (const [estId, vol] of byEst) {
                const n = Number(vol) || 0;
                if (!(n > 0)) continue;
                totalShare += n;
                if (idsEqual(estId, id)) mine += n;
              }
              if (mine > 0 && totalShare > 0) {
                w = mine / totalShare;
              }
            }
          }
          if (w > 0) {
            linked = true;
            const massa =
              Number(item.quantidade_solicitada) ||
              Number(item.peso_liquido) ||
              0;
            quantidade = roundMass(massa * w);
            unidade = "kg";
          }
        }
      }

      if (!linked) return;

      const vasilhameLabel = tipoEmbalado
        ? "Embalado"
        : `${item.vasilhame_placa || vasilhameById.get(item.vasilhame_id)?.placa || "—"} - ${
            item.vasilhame_barril ||
            vasilhameById.get(item.vasilhame_id)?.barril ||
            "—"
          }`;

      const vasilhameRef = item.vasilhame_id
        ? vasilhameById.get(item.vasilhame_id)
        : null;

      rows.push({
        key: `${saida.id}-${idx}`,
        codigo: saida.codigo || "—",
        data:
          saida.data_solicitacao ||
          saida.data_programada ||
          saida.created_at ||
          saida.created_date,
        tipo: tipoEmbalado ? "embalado" : item.tipo || "—",
        lote: item.lote || estoqueItem.lote || "—",
        vasilhame: vasilhameLabel,
        vasilhame_id: item.vasilhame_id || null,
        placa:
          item.vasilhame_placa ||
          vasilhameRef?.placa ||
          "",
        barril:
          item.vasilhame_barril ||
          vasilhameRef?.barril ||
          "",
        quantidade,
        unidade,
        status: "Validado",
        enviadoEm: saida.enviado_fiscal_data,
        responsavel:
          saida.enviado_fiscal_usuario ||
          saida.usuario_responsavel ||
          saida.usuario_criador ||
          "—",
        enviado_ao_fiscal: true,
      });
    });
  });

  return rows.sort(
    (a, b) => new Date(b.data || 0) - new Date(a.data || 0)
  );
}

/**
 * Índices reutilizáveis para resolver estoque de itens convencionais em lote
 * (evita remontar Map + FIFO tanka a cada item/saída).
 */
export function buildSaidaConvencionalEstoqueIndex(
  vasilhames = [],
  transbordos = []
) {
  const vasilhameById = new Map(
    (vasilhames || [])
      .filter((v) => v?.id != null)
      .map((v) => [String(v.id), v])
  );
  const tankaFifoByVasId =
    transbordos && transbordos.length > 0
      ? indexTankaFifoVasilhameShares(transbordos, vasilhames).byVasilhameId
      : null;
  return { vasilhameById, tankaFifoByVasId };
}

/** Estoque IDs afetados por itens convencionais de uma saída (OP, cadeia tanka ou entrada direta). */
export function resolveEstoqueIdsFromSaidaConvencional(
  itens = [],
  vasilhames = [],
  transbordos = [],
  estoqueList = [],
  index = null
) {
  const { vasilhameById, tankaFifoByVasId } =
    index?.vasilhameById != null
      ? index
      : buildSaidaConvencionalEstoqueIndex(vasilhames, transbordos);
  const ids = new Set();
  itens.forEach((item) => {
    if (isTanqueVazioItem(item)) return;
    if (item.tipo !== "convencional" || !item.vasilhame_id) return;
    const v = vasilhameById.get(String(item.vasilhame_id));
    if (!v) return;

    collectEstoqueIdsForVasilhame(
      v,
      transbordos,
      estoqueList,
      tankaFifoByVasId
    ).forEach((estoqueId) => ids.add(estoqueId));
  });
  return [...ids];
}

/**
 * Saldo atual na tela de Estoque.
 *
 * Regras de negócio:
 * - Na entrada: saldo = quantidade recebida
 * - Transbordo (OP) NÃO reduz o saldo (movimento interno granel → vasilhame)
 * - Embalado: reduz na UOM da entrada quando o vasilhame destino é expedido
 *   ou quando há saída embalado enviada ao fiscal (sem conversão por densidade)
 * - Convencional: reduz quando o vasilhame é expedido
 *   (Registrar Saída no pátio ou saída enviada ao fiscal)
 */
export function computeEstoqueSaldo(
  estoqueItem,
  transbordos,
  saidas,
  vasilhames = [],
  saldoCtx = null
) {
  return computeEstoqueSaldoDetalhe(
    estoqueItem,
    transbordos,
    saidas,
    vasilhames,
    saldoCtx
  ).saldo;
}

/**
 * Mesmo cálculo de `computeEstoqueSaldo`, informando também quanto saiu além
 * do recebido. O saldo continua limitado a zero; `excedente` existe para a
 * tela avisar em vez de esconder a divergência.
 * @returns {{ saldo: number, excedente: number }}
 */
export function computeEstoqueSaldoDetalhe(
  estoqueItem,
  transbordos,
  saidas,
  vasilhames = [],
  saldoCtx = null
) {
  const quantidade = getEstoqueQuantidade(estoqueItem);
  const saidoEmb = saldoCtx
    ? saidasEmbaladoFromContext(saldoCtx, estoqueItem) ?? 0
    : calcSaidasEmbalado(estoqueItem, saidas);
  const saidoConv = calcSaidasConvencional(
    estoqueItem,
    saidas,
    vasilhames,
    transbordos,
    saldoCtx
  );
  const saidoPatio = calcVasilhamesExpedidosPatio(
    estoqueItem,
    vasilhames,
    transbordos,
    saidas,
    saldoCtx
  );
  // Ajuste manual embalado: ledger (não altera saldo_inicial da entrada).
  const ajusteEmb = ajusteEmbaladoFromContext(saldoCtx, estoqueItem);
  const saidoTotal = saidoEmb + saidoConv + saidoPatio;
  const bruto = quantidade - saidoTotal + ajusteEmb;
  const arredondado = estoqueOperaEmLitros(estoqueItem)
    ? roundVolume(bruto)
    : roundQuantidade(bruto);
  const saldo = Math.max(0, arredondado);
  const excedente =
    -arredondado > TOLERANCIA_ALINHAMENTO_MASSA_KG ? -arredondado : 0;
  // Residual clássico L×dens após baixa do saldo inteiro
  // (ex.: 1.000 − 999,53 = 0,47 kg). Não zera parcial legítimo (saída inteira).
  if (
    !estoqueOperaEmLitros(estoqueItem) &&
    saldo > 0 &&
    saldo <= TOLERANCIA_ALINHAMENTO_MASSA_KG &&
    saidoTotal > 0 &&
    Math.abs(quantidade - Math.round(quantidade)) < 1e-6 &&
    Math.abs(saidoTotal - Math.round(quantidade)) <=
      TOLERANCIA_ALINHAMENTO_MASSA_KG + 1e-9 &&
    Math.abs(saidoTotal - Math.round(saidoTotal)) > 1e-6
  ) {
    return { saldo: 0, excedente: 0 };
  }
  return { saldo, excedente };
}

/**
 * Itens convencionais de saídas validadas cujo vasilhame não existe mais.
 * O cálculo depende do vasilhame para achar o lote; sem ele a baixa não é
 * descontada e o saldo volta a subir.
 */
export function listSaidasSemVasilhame(saidas = [], vasilhames = []) {
  const ids = new Set((vasilhames || []).map((v) => String(v?.id)));
  const out = [];
  for (const saida of saidas || []) {
    if (!isSaidaValidadaNoModulo(saida, ORIGEM_TRANSBORDO)) continue;
    for (const item of saida.itens || []) {
      if (item?.validado === false || item?.tipo !== "convencional") continue;
      if (!item.vasilhame_id || ids.has(String(item.vasilhame_id))) continue;
      out.push({
        saida_id: saida.id,
        saida_codigo: saida.codigo || "",
        vasilhame_id: item.vasilhame_id,
        placa: item.vasilhame_placa || "",
        lote: item.lote || "",
      });
    }
  }
  return out;
}

/**
 * Ordem em que os lotes reivindicam o conteúdo de um tanque compartilhado:
 * entradas mais antigas primeiro. Tela e gravação precisam usar a mesma.
 */
export function compareOrdemReivindicacao(a, b) {
  const ca = Number(a?.codigo_estoque) || 0;
  const cb = Number(b?.codigo_estoque) || 0;
  if (ca !== cb) return ca - cb;
  return String(a?.id || "").localeCompare(String(b?.id || ""));
}

function produtoReivindicacaoKey(row) {
  return String(row?.produto_codigo || row?.produto_nome || row?.produto_id || "")
    .trim()
    .toUpperCase();
}

/**
 * Quanto ainda pode ser retirado em um novo transbordo (kg/L conforme unidade).
 * Independente do saldo da tela de Estoque.
 * Em edição, passe `excludeTransbordoId` para não subtrair a própria OP.
 */
export function computeDisponivelTransbordo(
  estoqueItem,
  transbordos,
  { excludeTransbordoId } = {}
) {
  const tipoRecebimento =
    estoqueItem?.lotes?.[0]?.tipo_recebimento ||
    estoqueItem?.tipo_recebimento;
  // Entrada já em tanque não é origem granel de OP
  if (tipoRecebimento === "vasilhame") return 0;
  if (estoqueItem?.embalado || estoqueItem?.lotes?.[0]?.embalado) return 0;

  const quantidade = getEstoqueQuantidade(estoqueItem);
  const transbordado = calcTransbordado(estoqueItem, transbordos, {
    excludeTransbordoId,
  });
  return Math.max(0, quantidade - transbordado);
}

/** Converte litros (ledger tanka) para a unidade operacional do estoque. */
function litrosParaQuantidadeOperacional(estoqueItem, litros, densOverride = 0) {
  const vol = roundVolume(litros);
  if (vol <= 0) return 0;
  if (estoqueOperaEmLitros(estoqueItem)) return vol;
  // Embalado em massa no ledger de tanka unitária: "volume" já é kg/lb.
  // Litros reais de tankagem clássica caem no ramo de densidade abaixo.
  const dens =
    parseDensidade(densOverride) ||
    parseDensidade(estoqueItem?.densidade) ||
    parseDensidade(estoqueItem?.lotes?.[0]?.densidade);
  if (dens > 0) return massaKgFromLitrosOperacionais(vol, dens);
  // Sem densidade: não promover litro a kg/lb
  return 0;
}

/**
 * Quantidade de uma fatia de composição na UOM operacional do estoque.
 * - Entrada em L/gal → quantidade_l
 * - Embalado unitário em massa (`volumeIsMass`) → quantidade_l já é kg/lb
 * - Tanque clássico / tankagem / granel → quantidade_kg ou L × densidade
 *   (nunca L cru — embalado→tanque grava litros físicos em quantidade_l)
 *
 * @param {object} [opts]
 * @param {number} [opts.densidade] Densidade do tanque/OP quando o estoque não tem.
 * @param {boolean} [opts.volumeIsMass] true = quantidade_l é massa (IBC/bombona/tambor).
 *   false = quantidade_l é litro físico (tanque clássico / tankagem).
 *   omitido + embalado massa = legado (trata qL como massa).
 */
function quantidadeComposicaoOperacional(c, estoqueItem, opts = {}) {
  if (!c) return 0;
  const qL = Number(c.quantidade_l) || 0;
  const qKg = Number(c.quantidade_kg) || 0;
  if (estoqueOperaEmLitros(estoqueItem)) return qL;

  const volumeIsMass =
    opts.volumeIsMass === true ||
    (opts.volumeIsMass == null && isEstoqueEmbaladoMassa(estoqueItem));

  if (volumeIsMass) {
    // IBC/bombona/tambor: quantidade_l já é a massa; quantidade_kg pode ter dens indevida
    return qL > 0 ? qL : qKg;
  }

  // Tanque clássico / tankagem: quantidade_l é litro físico (persistTransbordo).
  const dens = resolveDensidadeParaMassa(estoqueItem, {
    densidade: opts.densidade,
  });

  // Recupera massa do saldo (917 L @ 1,09 → 1.000 kg, não 999,53 do L×dens).
  if (qL > 0 && dens > 0 && dens < 20) {
    return massaKgFromLitrosOperacionais(qL, dens, qKg);
  }
  if (qKg > 0) return roundMass(qKg);
  // Sem densidade: não promover litro a kg
  return 0;
}

/** Opções de composição conforme o tipo físico do vasilhame. */
function composicaoOptsForVasilhame(estoqueItem, vasilhame, transbordos = []) {
  const tipo = vasilhame?.tipo || "";
  const unitario = isVasilhameLegadoEmbalado(tipo);
  return {
    densidade: resolveDensidadeParaMassa(estoqueItem, {
      vasilhame,
      transbordos,
    }),
    // Só unitários embalados tratam quantidade_l como massa.
    // Tanque clássico / tankagem: litros físicos → converter.
    volumeIsMass: isEstoqueEmbaladoMassa(estoqueItem) && unitario,
  };
}

function roundOp(estoqueItem, value) {
  return estoqueOperaEmLitros(estoqueItem)
    ? roundVolume(value)
    : roundQuantidade(value);
}

/** Se a coluna foi gravada inteira, recupera a fração ainda presente no lote da entrada. */
function quantidadeComDecimalDoLote(lote, quantidadeColuna) {
  const coluna = roundQuantidade(quantidadeColuna);
  const informada = roundQuantidade(lote?.quantidade);
  if (!(informada > 0)) return coluna;
  const temFracao = Math.abs(informada - Math.trunc(informada)) > 1e-9;
  if (!temFracao) return coluna;
  if (coluna <= 0) return informada;
  if (Math.abs(Math.round(informada) - Math.round(coluna)) < 0.001) return informada;
  if (Math.abs(informada - coluna) < 1) return informada;
  return coluna;
}

/** Chaves de identificação de um vasilhame no pátio (para cruzar com FIFO/cadeia). */
function collectVasilhameKeys(vasilhame) {
  const keys = new Set();
  if (!vasilhame) return keys;
  if (vasilhame.id) keys.add(`vasilhame:${vasilhame.id}`);
  const pb = placaBarrilKey(vasilhame.placa, vasilhame.barril);
  if (pb !== "||") keys.add(`placa:${pb}`);
  if (vasilhame.tipo === "Tankagem") {
    const codigo = normCodigo(vasilhame.placa || vasilhame.tanka || "");
    if (codigo) keys.add(`tanka_codigo:${codigo}`);
    if (vasilhame.tanka_id) keys.add(`tanka:${vasilhame.tanka_id}`);
  }
  return keys;
}

/**
 * Volume deste estoque em cada vasilhame, pela fatia FIFO/cadeia.
 * Ignora o lote reescrito no cadastro do tanque.
 */
function indexFatiasEstoquePorVasilhame(
  rows,
  transbordos = [],
  vasilhames = [],
  estoqueItem = null
) {
  const map = new Map();
  const transbordoById = getTransbordoIndex(transbordos).byId;
  for (const row of rows || []) {
    const destino = row?.rawDestino;
    if (!destino || destino.tipo_embalagem === "Tankagem") continue;
    const qtd = quantidadeFifoOperacional(row, estoqueItem);
    if (qtd <= 0) continue;
    const transbordo = transbordoById.get(row.transbordoId) || {
      id: row.transbordoId,
    };
    const vasilhame = resolveVasilhameFromDestino(destino, transbordo, vasilhames);
    if (!vasilhame?.id) continue;
    map.set(vasilhame.id, (map.get(vasilhame.id) || 0) + qtd);
  }
  return map;
}

/**
 * Quantidade deste registro de estoque ainda presente em um vasilhame No Pátio.
 * Prioridade: composicao.estoque_id → fatia FIFO/cadeia → vínculo OP/produto.
 * A fatia da cadeia prevalece sobre o volume cheio do tanque quando o
 * vasilhame mistura outros lotes.
 *
 * @param {object} [saldoCtx] Com claimedLitersByVasilhameId, libera fallback
 *   por lote em tanque só com stamp de tanka (anti double-count entre irmãs).
 */
/** True se existe outra entrada de estoque com o mesmo lote neste ctx. */
function estoqueLoteTemIrmas(saldoCtx, estoqueId, loteEstoque) {
  if (!loteEstoque || !saldoCtx?.estoqueLoteById?.size) return false;
  for (const [estId, lote] of saldoCtx.estoqueLoteById) {
    if (lote !== loteEstoque) continue;
    if (idsEqual(estId, estoqueId)) continue;
    return true;
  }
  return false;
}

/**
 * Fatia FIFO real tanka→pátio deste estoque neste vasilhame (litros/UOM op).
 * Preferencial sobre rótulo de lote da OP quando a tanka estava misturada.
 */
function tankaFifoShareOperacional(estoqueItem, vasilhame, saldoCtx) {
  if (!estoqueItem?.id || !vasilhame?.id || !saldoCtx?.tankaFifoSharesByVasilhameId) {
    return 0;
  }
  const byEst = saldoCtx.tankaFifoSharesByVasilhameId.get(vasilhame.id);
  if (!byEst || byEst.size === 0) return 0;
  let litros = 0;
  for (const [estId, vol] of byEst) {
    if (idsEqual(estId, estoqueItem.id)) litros += Number(vol) || 0;
  }
  if (!(litros > 0)) return 0;
  let qtd = litrosParaQuantidadeOperacional(estoqueItem, litros);
  // Nunca creditir mais que a quantidade de entrada (662: FIFO fantasma 2.376).
  const entrada = getEstoqueQuantidade(estoqueItem);
  if (entrada > 0 && qtd > entrada) qtd = entrada;
  return qtd;
}

/**
 * True se este vasilhame tem qualquer share FIFO de tanka (dono conhecido).
 * Usado para bloquear fallback por lote que roubaria fatia de outro estoque.
 */
function vasilhameHasTankaFifoShares(vasilhame, saldoCtx) {
  if (!vasilhame?.id || !saldoCtx?.tankaFifoSharesByVasilhameId) return false;
  const byEst = saldoCtx.tankaFifoSharesByVasilhameId.get(vasilhame.id);
  if (!byEst || byEst.size === 0) return false;
  for (const vol of byEst.values()) {
    if ((Number(vol) || 0) > 0) return true;
  }
  return false;
}

function resolveQuantidadeEstoqueNoVasilhame(
  estoqueItem,
  vasilhame,
  transbordos,
  trackedKeys,
  fatiaPorVasilhame = null,
  saldoCtx = null
) {
  if (!estoqueItem?.id || !vasilhame) return 0;

  const estoqueId = estoqueItem.id;
  const composicao = Array.isArray(vasilhame.composicao)
    ? vasilhame.composicao
    : [];

  const compOpts = composicaoOptsForVasilhame(
    estoqueItem,
    vasilhame,
    transbordos
  );
  const sumComp = (pred) =>
    composicao.reduce((s, c) => {
      if (!pred(c)) return s;
      return s + quantidadeComposicaoOperacional(c, estoqueItem, compOpts);
    }, 0);

  const capToTankPhysical = (qty, fromEstoqueId = 0) => {
    if (!(qty > 0)) return 0;
    const tankCap = resolveQuantidadeVasilhameParaBaixa(
      estoqueItem,
      vasilhame,
      transbordos
    );
    if (!(tankCap > 0) || qty <= tankCap) return roundOp(estoqueItem, qty);
    // Composição/lote_manual pode ficar acima do volume do tanque após troca
    // de lote REP (OF→OS). Rateia a fatia deste estoque pelo físico real.
    const totalComp = roundOp(estoqueItem, sumComp(() => true));
    if (totalComp > tankCap && fromEstoqueId > 0) {
      return roundOp(estoqueItem, (fromEstoqueId * tankCap) / totalComp);
    }
    return roundOp(estoqueItem, tankCap);
  };

  const loteEstoque = normLoteKey(
    estoqueItem.lote || estoqueItem.lotes?.[0]?.lote
  );
  const loteCompativel =
    !loteEstoque || vasilhameMatchesEstoqueLote(vasilhame, loteEstoque);
  // Edição manual de lote na tela de Vasilhames (ex.: etiqueta divergente)
  // não pode romper o vínculo por id da cadeia FIFO/OP com o estoque de origem.
  const loteCompativelPorId =
    loteCompativel || vasilhameHasManualLote(vasilhame);

  const estoqueStamps = collectComposicaoEstoqueStamps(composicao);
  const hasEstoqueStamps = estoqueStamps.size > 0;
  const byEstoqueId = roundOp(
    estoqueItem,
    sumComp(
      (c) =>
        idsEqual(c.estoque_id, estoqueId) || idsEqual(c.entrada_id, estoqueId)
    )
  );
  if (byEstoqueId > 0) return capToTankPhysical(byEstoqueId, byEstoqueId);

  const tankaIds = collectTankaIdsForVasilhame(
    vasilhame,
    transbordos,
    saldoCtx
  );

  // Fatia de composição por lote (stamp null / próprio / tanka).
  // - Dono FIFO de OUTRO lote (TEG Vibra 370/T481): composição/rótulo manda.
  // - Irmãs do MESMO lote (METANOL E677/E718): FIFO manda — senão a antiga
  //   reparte o pátio (10.080 + 6.947) e o detalhe "No Pátio" não bate.
  if (loteEstoque && composicao.length > 0) {
    const byLoteComp = roundOp(
      estoqueItem,
      sumComp(
        (c) =>
          normLoteKey(c.lote) === loteEstoque &&
          composicaoSliceAttributableByLote(c, estoqueId, tankaIds)
      )
    );
    if (byLoteComp > 0) {
      const fifoShareLote = tankaFifoShareOperacional(
        estoqueItem,
        vasilhame,
        saldoCtx
      );
      let hasForeignLoteFifoOwner = false;
      let hasSiblingFifoOwner = false;
      const fifoByEst = saldoCtx?.tankaFifoSharesByVasilhameId?.get(
        vasilhame.id
      );
      if (fifoByEst && saldoCtx?.estoqueLoteById) {
        for (const [estId, vol] of fifoByEst) {
          if (!(Number(vol) > 0)) continue;
          if (idsEqual(estId, estoqueId)) continue;
          const ownerLote = saldoCtx.estoqueLoteById.get(String(estId));
          if (ownerLote === loteEstoque) hasSiblingFifoOwner = true;
          else if (ownerLote != null) hasForeignLoteFifoOwner = true;
        }
      }
      if (vasilhameHasTankaFifoShares(vasilhame, saldoCtx)) {
        if (
          fifoShareLote > 0 &&
          loteCompativel &&
          (!hasForeignLoteFifoOwner || hasSiblingFifoOwner)
        ) {
          return capToTankPhysical(fifoShareLote, fifoShareLote);
        }
        // Outro estoque (mesmo lote) é dono FIFO → não reivindicar por rótulo.
        if (
          hasSiblingFifoOwner ||
          (!hasForeignLoteFifoOwner &&
            tankaFifoHasOwnerMatchingTankLote(vasilhame, saldoCtx))
        ) {
          return 0;
        }
        // FIFO inconsistente com o rótulo → composição/lote.
      } else if (
        tankaIds.size > 0 &&
        byEstoqueId <= 0 &&
        estoqueLoteTemIrmas(saldoCtx, estoqueId, loteEstoque)
      ) {
        // Origem tanka + irmãs do mesmo lote sem mapa FIFO resolvido:
        // não repartir o pátio por rótulo (630/662 roubando T550 do 678).
        return 0;
      }
      return capToTankPhysical(byLoteComp, byLoteComp);
    }
  }

  // FIFO real da tanka prevalece sobre rótulo — mas só se o lote do tanque
  // for compatível com esta entrada (evita 335 roubar T220 rotulado 2606180624),
  // exceto quando o lote foi editado manualmente na tela de Vasilhames.
  const fifoShare = tankaFifoShareOperacional(estoqueItem, vasilhame, saldoCtx);
  if (fifoShare > 0 && loteCompativelPorId) {
    return capToTankPhysical(fifoShare, fifoShare);
  }
  // Outro estoque é dono FIFO consistente com o lote do tanque → não cair
  // no fallback. Se o mapa FIFO só aponta entradas de outro lote, o rótulo
  // físico manda (fallthrough para o dono do lote).
  if (vasilhameHasTankaFifoShares(vasilhame, saldoCtx)) {
    if (tankaFifoHasOwnerMatchingTankLote(vasilhame, saldoCtx)) return 0;
    if (!loteCompativelPorId) return 0;
  }

  // Tanque misto (ex.: 700,2 L stamp tanka OF-1428 + 799,8 L stamp estoque OF-1393):
  // a fatia com stamp de tanka/sem lastro ainda pertence a este lote e deve
  // entrar no Saldo Tanque. Sem isso, só a fatia lastreada aparece (799,8 de 1500).
  const mixedTankaEstoque = compositionHasMixedEstoqueAndTankaStamps(
    vasilhame,
    transbordos
  );
  if (loteEstoque && mixedTankaEstoque) {
    const byLoteTanka = roundOp(
      estoqueItem,
      sumComp(
        (c) =>
          normLoteKey(c.lote) === loteEstoque &&
          composicaoSliceAttributableByLote(c, estoqueId, tankaIds)
      )
    );
    if (byLoteTanka > 0) return capToTankPhysical(byLoteTanka, byLoteTanka);
  }

  // Stamps de outro estoque (ex.: troca REP OF→OS) bloqueiam fatia antiga.
  // Stamps que são só id de tanka (bug de lastro em origem tanka) NÃO bloqueiam:
  // o volume ainda é deste lote via cadeia FIFO entrada→tanka→tanque.
  // Se já havia fatia atribuível por lote acima, não chegamos aqui.
  const tankaStampsOnly =
    hasEstoqueStamps &&
    compositionStampsAreOnlyTankaIds(vasilhame, transbordos);
  const hasForeignEstoqueStamp = [...estoqueStamps].some((s) => {
    if (idsEqual(s, estoqueId)) return false;
    return Boolean(saldoCtx?.estoqueLoteById?.has(String(s)));
  });
  if (hasEstoqueStamps && !tankaStampsOnly) {
    // Stamp conhecido de outra entrada de estoque → bloqueia.
    // Stamp desconhecido (tanka não indexada) + lote compatível → segue
    // para o dono do rótulo (O-39 T220).
    if (hasForeignEstoqueStamp || !loteCompativel) return 0;
  }

  const fatia = Number(fatiaPorVasilhame?.get(vasilhame.id)) || 0;
  if (fatia > 0) return capToTankPhysical(fatia);

  // Fallback por lote/produto fica no residual pós-tanka em
  // computeEstoqueQuantidadesPorLocal (evita E508 saldo 0 / E514
  // reivindicarem o pátio inteiro antes do dono real — METANOL Vibra).

  const vKeys = collectVasilhameKeys(vasilhame);
  const linkedByTrack = [...vKeys].some((k) => trackedKeys.has(k));
  const linkedDirect = isVasilhameFromEntradaDireta(vasilhame, estoqueItem);
  const weights = getEstoqueWeightsForVasilhame(
    vasilhame,
    transbordos,
    estoqueItem
  );
  let share = Number(weights.get(estoqueId)) || 0;
  if (share <= 0) {
    for (const [k, w] of weights) {
      if (idsEqual(k, estoqueId)) {
        share = Number(w) || 0;
        break;
      }
    }
  }

  const related = findTransbordosForVasilhame(vasilhame, transbordos);
  const linkedByOp = related.some((t) =>
    (t.origens || []).some((o) => origemMatchesEstoque(o, estoqueItem))
  );

  // Vínculo preferencial por id (composicao/OP). Lote só entra no fallback tanka.
  const linked =
    linkedByTrack || linkedDirect || share > 0 || linkedByOp;

  if (linked) {
    // O rastro só diz que o tanque participou da cadeia. Sem fatia nem
    // participação, o volume cheio inclui lotes de outros estoques.
    if (linkedByTrack && share <= 0 && !linkedDirect && !linkedByOp) return 0;

    const qtdTotal = resolveQuantidadeVasilhameParaBaixa(
      estoqueItem,
      vasilhame,
      transbordos
    );
    if (share > 0 && share < 0.999) {
      return roundOp(estoqueItem, qtdTotal * share);
    }
    return roundOp(estoqueItem, qtdTotal);
  }

  // Sem stamp de outra entrada + lote compatível + FIFO inconsistente/ausente:
  // dono do rótulo recupera o volume (O-39 T220 → 336 com saldo livro 0).
  // Com irmãs do mesmo lote + origem tanka, não reivindicar sem FIFO próprio.
  if (
    loteEstoque &&
    loteCompativel &&
    !hasForeignEstoqueStamp &&
    !tankaFifoHasOwnerMatchingTankLote(vasilhame, saldoCtx)
  ) {
    if (
      tankaStampsOnly &&
      estoqueLoteTemIrmas(saldoCtx, estoqueId, loteEstoque)
    ) {
      return 0;
    }
    return roundOp(
      estoqueItem,
      resolveQuantidadeVasilhameParaBaixa(estoqueItem, vasilhame, transbordos)
    );
  }

  return 0;
}

/**
 * Limita a fatia operacional ao restante físico do tanque neste ctx.
 * Converte para litros no mapa compartilhado para entradas L e kg coexistirem.
 */
function claimVasilhameQtyAgainstPatio(
  estoqueItem,
  vasilhame,
  qtdOp,
  transbordos,
  saldoCtx
) {
  const qty = Number(qtdOp) || 0;
  if (!(qty > 0) || !vasilhame?.id || !saldoCtx?.claimedLitersByVasilhameId) {
    return qty;
  }

  const volCapL = resolveVolumeVasilhameParaBaixa(vasilhame, transbordos);
  if (!(volCapL > 0)) return qty;

  const dens = resolveDensidadeParaMassa(estoqueItem, {
    vasilhame,
    transbordos,
  });
  let qtyL;
  if (estoqueOperaEmLitros(estoqueItem)) {
    qtyL = qty;
  } else if (dens > 0) {
    qtyL = qty / dens;
  } else {
    // Sem densidade não dá para conciliar massa×volume entre entradas.
    return qty;
  }

  const loteKey = normLoteKey(
    estoqueItem.lote || estoqueItem.lotes?.[0]?.lote
  );
  const composicao = Array.isArray(vasilhame.composicao)
    ? vasilhame.composicao
    : [];
  let sliceCapL = volCapL;
  if (loteKey && composicao.length > 0) {
    let mySlice = 0;
    for (const c of composicao) {
      const vol = Number(c.quantidade_l) || 0;
      if (!(vol > 0)) continue;
      if (normLoteKey(c.lote) === loteKey) mySlice += vol;
    }
    // Tanque misto: cada lote só pode reivindicar a própria fatia da
    // composição (não o residual físico deixado por irmã do mesmo lote).
    if (mySlice > 0) sliceCapL = mySlice;
  }

  if (!saldoCtx.claimedLitersByVasilhameLote) {
    saldoCtx.claimedLitersByVasilhameLote = new Map();
  }
  const loteClaimKey = `${vasilhame.id}|${loteKey || ""}`;
  const alreadyMine =
    Number(saldoCtx.claimedLitersByVasilhameLote.get(loteClaimKey)) || 0;
  const already =
    Number(saldoCtx.claimedLitersByVasilhameId.get(vasilhame.id)) || 0;
  const remainingMine = Math.max(0, sliceCapL - alreadyMine);
  const remainingPhysical = Math.max(0, volCapL - already);
  const remainingL = Math.min(remainingMine, remainingPhysical);
  if (!(remainingL > 0)) return 0;

  const takeL = Math.min(qtyL, remainingL);
  if (!(takeL > 0)) return 0;

  saldoCtx.claimedLitersByVasilhameId.set(vasilhame.id, already + takeL);
  saldoCtx.claimedLitersByVasilhameLote.set(loteClaimKey, alreadyMine + takeL);

  if (estoqueOperaEmLitros(estoqueItem)) {
    return roundOp(estoqueItem, takeL);
  }
  // Preferir a massa pedida quando o saque cobre o volume operacional inteiro.
  return roundOp(
    estoqueItem,
    massaKgFromLitrosOperacionais(takeL, dens, qty)
  );
}

/**
 * Quantidades ainda no pátio, por tipo de armazenamento, na UOM da entrada.
 * Todo vínculo é lastreado pelo id do registro de estoque (FIFO + cadeia + composicao.estoque_id).
 *
 * Embalado (`patio`) recebe:
 * - entrada registrada como embalado que ainda não foi para tanque/tanka; e
 * - destinos unitários de transbordo (bombona / tambor / IBC), que continuam
 *   na tela de Vasilhames mas contabilizam na coluna Embalado do Estoque.
 * Envase integral para um único local absorve a fração de arredondamento.
 *
 * @param {object} estoqueItem
 * @param {object} deps
 * @param {Array} [deps.transbordos]
 * @param {Array} [deps.vasilhames]
 * @param {Array} [deps.saidas]
 * @param {number} [deps.saldo] Saldo operacional já calculado para o item
 *   (evita recomputar `computeEstoqueSaldo` quando a tela já o possui).
 * @param {object} [deps.saldoCtx] Contexto de `createEstoqueSaldoContext`.
 * @param {boolean} [deps.incluirPatioOperacional] Inclui `patioOperacional`
 *   (pátio na unidade operacional, sem o arredondamento da UOM de entrada).
 */
export function computeEstoqueQuantidadesPorLocal(
  estoqueItem,
  {
    transbordos = [],
    vasilhames = [],
    saidas = [],
    saldo,
    saldoCtx = null,
    incluirPatioOperacional = false,
  } = {}
) {
  const empty = {
    vasilhames: 0,
    tankas: 0,
    patio: 0,
    total: 0,
    unidade: getEstoqueUnidadeEntrada(estoqueItem),
  };
  if (!estoqueItem?.id) return empty;

  // Reusa FIFO/cadeia já calculados no saldo do mesmo item (cache do ctx).
  const fifoRows = listDestinosFifoForEstoque(
    estoqueItem,
    transbordos,
    saldoCtx
  );
  const chainRows = listHistoricoTransbordosEncadeados(
    estoqueItem,
    transbordos,
    vasilhames,
    saldoCtx
  );
  const trackedKeys = new Set();
  for (const row of [...fifoRows, ...chainRows]) {
    if (!row?.rawDestino) continue;
    collectEmbalagemKeysFromDestino(
      row.rawDestino,
      row.transbordoId,
      vasilhames
    ).forEach((k) => trackedKeys.add(k));
  }
  const fatias = indexFatiasEstoquePorVasilhame(
    [...fifoRows, ...chainRows],
    transbordos,
    vasilhames,
    estoqueItem
  );

  let qtyVasilhamesOp = 0;
  let qtyTankasOp = 0;
  let qtyPatioOp = 0;
  const tankasContadasViaVasilhame = new Set();
  /** Tankas já cobertas por um registro Tankagem contado no pátio. */
  const tankasJaCobertas = new Set();
  const vasilhamesContados = new Set();

  // Candidatos: fatias FIFO/cadeia + stamps de composição + chaves rastreadas.
  // Evita O(V) completo por linha da grade (~383 × todos os tanques).
  const vasIdx = getVasilhameIndex(vasilhames);
  const vasilhameById = saldoCtx?.vasilhameById || vasIdx.byId;
  /** @type {Map<string, object>} */
  const candidateVas = new Map();
  const addCandidate = (v) => {
    if (!v?.id || isVasilhameExpedido(v)) return;
    if ((v.status || "No Pátio") !== "No Pátio") return;
    candidateVas.set(v.id, v);
  };
  for (const vasId of fatias.keys()) {
    addCandidate(vasilhameById.get(vasId));
  }
  // Shares FIFO tanka→pátio deste estoque (mesmo com lote declarado diferente).
  if (saldoCtx?.tankaFifoSharesByVasilhameId) {
    for (const [vasId, byEst] of saldoCtx.tankaFifoSharesByVasilhameId) {
      let mine = 0;
      for (const [estId, vol] of byEst) {
        if (idsEqual(estId, estoqueItem.id)) mine += Number(vol) || 0;
      }
      if (mine > 0) addCandidate(vasilhameById.get(vasId));
    }
  }
  for (const v of saldoCtx?.vasilhamesByEstoqueStamp?.get(String(estoqueItem.id)) || []) {
    addCandidate(v);
  }
  for (const k of trackedKeys) {
    if (k.startsWith("vasilhame:")) {
      addCandidate(vasilhameById.get(k.slice("vasilhame:".length)));
    } else if (k.startsWith("placa:")) {
      const placaKey = k.slice("placa:".length);
      for (const v of vasIdx.byPlacaKey.get(placaKey) || []) addCandidate(v);
    } else if (k.startsWith("tanka_codigo:")) {
      const codigo = k.slice("tanka_codigo:".length);
      const indexed = saldoCtx?.tankagemByCodigo?.get(codigo);
      if (indexed) {
        for (const v of indexed) addCandidate(v);
      } else {
        for (const v of saldoCtx?.vasilhamesNoPatio || vasilhames || []) {
          if (
            v?.tipo === "Tankagem" &&
            normCodigo(v.placa || v.tanka || "") === codigo
          ) {
            addCandidate(v);
          }
        }
      }
    }
  }
  const loteVasId = estoqueItem?.lotes?.[0]?.vasilhame_id;
  if (loteVasId) addCandidate(vasilhameById.get(loteVasId));

  // No Pátio do mesmo produto/cliente/lote (unitários e tanque clássico):
  // origem tanka frequentemente grava composição sem estoque_id — sem este
  // passo ficam de fora de candidateVas quando só há stamps/FIFO de outra
  // entrada, e Saldo Embalado/Tanque zera (O-39 335 / TEG Vibra 370 T481).
  const loteEstoquePhysEarly = normLoteKey(
    estoqueItem.lote || estoqueItem.lotes?.[0]?.lote
  );
  if (loteEstoquePhysEarly && saldoCtx?.vasilhamesNoPatio) {
    for (const v of saldoCtx.vasilhamesNoPatio) {
      if ((v?.tipo || "") === "Tankagem") continue;
      if (!vasilhameMatchesEstoqueProdutoCliente(v, estoqueItem)) continue;
      if (!vasilhameMatchesEstoqueLote(v, loteEstoquePhysEarly)) continue;
      addCandidate(v);
    }
  }

  // Sem rastro FIFO e sem stamp: fallback legado (entrada direta / OP).
  const patioList =
    candidateVas.size > 0
      ? candidateVas.values()
      : saldoCtx?.vasilhamesNoPatio || vasilhames || [];

  // Orçamento do saldo operacional: não reivindicar litros além do que
  // esta entrada ainda pode carregar (evita E508 saldo 0 esgotar o pátio).
  const saldoOpBudget = Number.isFinite(saldo)
    ? Number(saldo)
    : computeEstoqueSaldo(
        estoqueItem,
        transbordos,
        saidas,
        vasilhames,
        saldoCtx
      );

  // Pátio físico lastreado (FIFO tanka→vasilhame ou stamp de composição)
  // prevalece sobre o saldo-livro quando o tanque ainda está No Pátio.
  // Sem isso, entradas com saldo_final=0 (baixa fiscal precoce) “somem”
  // da coluna Tanque enquanto o vasilhame continua no pátio — gap
  // REPCLEAN 125.000 L vs ~120.585 L.
  let physicalPatioMine = 0;
  /** Só FIFO/stamp — pode justificar locais > quantidade de entrada (O-39). */
  let physicalLastreado = 0;
  /** @type {Set<string>} */
  const physicalCountedVasIds = new Set();
  if (saldoCtx?.tankaFifoSharesByVasilhameId) {
    for (const [vasId, byEst] of saldoCtx.tankaFifoSharesByVasilhameId) {
      const v = vasilhameById.get(vasId);
      if (!v || isVasilhameExpedido(v)) continue;
      if ((v.status || "No Pátio") !== "No Pátio") continue;
      // FIFO inconsistente com o rótulo do tanque: não inflar o orçamento,
      // exceto quando o lote foi renomeado manualmente na tela de Vasilhames.
      if (
        loteEstoquePhysEarly &&
        !vasilhameHasManualLote(v) &&
        !vasilhameMatchesEstoqueLote(v, loteEstoquePhysEarly)
      ) {
        continue;
      }
      let hasMine = false;
      for (const [estId, vol] of byEst) {
        if (idsEqual(estId, estoqueItem.id) && (Number(vol) || 0) > 0) {
          hasMine = true;
          break;
        }
      }
      if (!hasMine) continue;
      // Usa resolve (composição/lote) em vez do share FIFO bruto — o dreno
      // antigo da tanka pode creditar outra entrada enquanto o tanque no
      // pátio carrega o lote desta (TEG Vibra 370 / T481).
      const qtdPhys = resolveQuantidadeEstoqueNoVasilhame(
        estoqueItem,
        v,
        transbordos,
        trackedKeys,
        fatias,
        saldoCtx
      );
      if (!(qtdPhys > 0)) continue;
      physicalPatioMine += qtdPhys;
      physicalLastreado += qtdPhys;
      physicalCountedVasIds.add(vasId);
    }
  }
  for (const v of saldoCtx?.vasilhamesByEstoqueStamp?.get(String(estoqueItem.id)) || []) {
    if (!v || isVasilhameExpedido(v)) continue;
    if ((v.status || "No Pátio") !== "No Pátio") continue;
    if ((v.tipo || "") === "Tankagem") continue;
    // Já contado no bloco FIFO acima — não duplicar o teto.
    if (tankaFifoShareOperacional(estoqueItem, v, saldoCtx) > 0) continue;
    if (v.id) physicalCountedVasIds.add(v.id);
    const qtdStamp = resolveQuantidadeEstoqueNoVasilhame(
      estoqueItem,
      v,
      transbordos,
      trackedKeys,
      fatias,
      saldoCtx
    );
    physicalPatioMine += qtdStamp;
    physicalLastreado += qtdStamp;
  }
  // Dono do rótulo de lote quando o FIFO tanka está inconsistente (saldo
  // livro 0 / stamp só de tanka): inclui o tanque/unitário no orçamento físico.
  // Unitários (Bombona/IBC/Tambor) também entram — senão tanques esgotam
  // roomOp e Embalado fica "—" com bombonas No Pátio do mesmo lote.
  const loteEstoquePhys = loteEstoquePhysEarly;
  if (loteEstoquePhys && saldoCtx?.vasilhamesNoPatio) {
    for (const v of saldoCtx.vasilhamesNoPatio) {
      if (!v?.id || physicalCountedVasIds.has(v.id)) continue;
      if (isVasilhameExpedido(v)) continue;
      if ((v.status || "No Pátio") !== "No Pátio") continue;
      if ((v.tipo || "") === "Tankagem") continue;
      if (!vasilhameMatchesEstoqueProdutoCliente(v, estoqueItem)) continue;
      if (!vasilhameMatchesEstoqueLote(v, loteEstoquePhys)) continue;
      const qtdPhys = resolveQuantidadeEstoqueNoVasilhame(
        estoqueItem,
        v,
        transbordos,
        trackedKeys,
        fatias,
        saldoCtx
      );
      if (!(qtdPhys > 0)) continue;
      physicalCountedVasIds.add(v.id);
      physicalPatioMine += qtdPhys;
      // Sem irmãs do mesmo lote (O-39): lote lastreia o orçamento acima da
      // entrada. Com irmãs (METANOL): não justifica estourar a entrada.
      if (
        !estoqueLoteTemIrmas(saldoCtx, estoqueItem.id, loteEstoquePhys)
      ) {
        physicalLastreado += qtdPhys;
      }
    }
  }
  physicalPatioMine = roundOp(estoqueItem, physicalPatioMine);
  physicalLastreado = roundOp(estoqueItem, physicalLastreado);
  const qtyEntradaOp = getEstoqueQuantidade(estoqueItem);
  const hasIrmasMesmoLote = estoqueLoteTemIrmas(
    saldoCtx,
    estoqueItem.id,
    loteEstoquePhysEarly
  );

  // Entre irmãs do mesmo lote: orçamento = livro + FIFO/stamp (não lote-only).
  // Evita 662 inflar Tanque com pátio da irmã (2.376 > 1.094).
  const roomPhysical = hasIrmasMesmoLote
    ? physicalLastreado
    : physicalPatioMine;
  let roomOp = Math.max(
    0,
    Number(saldoOpBudget) || 0,
    roomPhysical
  );
  if (qtyEntradaOp > 0) {
    roomOp = Math.min(roomOp, qtyEntradaOp);
  }

  for (const v of patioList) {
    if (!v || isVasilhameExpedido(v)) continue;
    if ((v.status || "No Pátio") !== "No Pátio") continue;
    if (!(roomOp > 0)) break;

    const qtdRaw = resolveQuantidadeEstoqueNoVasilhame(
      estoqueItem,
      v,
      transbordos,
      trackedKeys,
      fatias,
      saldoCtx
    );
    if (!(qtdRaw > 0)) continue;
    const qtdLimited = Math.min(qtdRaw, roomOp);
    const qtd = claimVasilhameQtyAgainstPatio(
      estoqueItem,
      v,
      qtdLimited,
      transbordos,
      saldoCtx
    );
    if (qtd <= 0) continue;

    vasilhamesContados.add(v.id);
    roomOp = Math.max(0, roundOp(estoqueItem, roomOp - qtd));
    const tipo = v.tipo || "";
    if (tipo === "Tankagem") {
      qtyTankasOp += qtd;
      const key = `${v.tanka_id || v.id || ""}|${normCodigo(v.placa || v.tanka || "")}`;
      tankasContadasViaVasilhame.add(key);
      for (const k of tankaKeysDoVasilhameTankagem(v, transbordos, saldoCtx)) {
        tankasJaCobertas.add(k);
      }
    } else if (isVasilhameLegadoEmbalado(tipo)) {
      // Bombona / tambor / IBC: permanecem em Vasilhames, mas no Estoque
      // entram na coluna Embalado (não em Saldo Tanque).
      qtyPatioOp += qtd;
    } else {
      // Tanque clássico (tipo Vasilhame) → coluna Saldo Tanque
      qtyVasilhamesOp += qtd;
    }
  }

  // Garante fatias FIFO/cadeia cujo destino ainda não entrou pelo vínculo do vasilhame
  const transbordoById = getTransbordoIndex(transbordos).byId;
  const loteEstoqueFifo = normLoteKey(
    estoqueItem.lote || estoqueItem.lotes?.[0]?.lote
  );
  for (const row of [...fifoRows, ...chainRows]) {
    const d = row?.rawDestino;
    if (!d || d.tipo_embalagem === "Tankagem") continue;
    const t = transbordoById.get(row.transbordoId) || {
      id: row.transbordoId,
    };
    const v = resolveVasilhameFromDestino(d, t, vasilhames);
    if (!v || vasilhamesContados.has(v.id)) continue;
    if (isVasilhameExpedido(v)) continue;
    if ((v.status || "No Pátio") !== "No Pátio") continue;

    // Rótulo físico do tanque manda sobre fatia FIFO de outro lote
    // (O-39: 335 não reivindica T220 rotulado 2606180624), exceto quando
    // o lote foi renomeado manualmente na tela de Vasilhames.
    if (
      loteEstoqueFifo &&
      !vasilhameHasManualLote(v) &&
      !vasilhameMatchesEstoqueLote(v, loteEstoqueFifo)
    ) {
      continue;
    }

    // Mesma regra da composição: stamps de outro estoque (REP) bloqueiam a
    // fatia antiga. Stamps que são só id de tanka não bloqueiam.
    const compV = Array.isArray(v.composicao) ? v.composicao : [];
    const stamped = collectComposicaoEstoqueStamps(compV).size > 0;
    const matchesThis = compV.some(
      (c) =>
        idsEqual(c.estoque_id, estoqueItem.id) ||
        idsEqual(c.entrada_id, estoqueItem.id)
    );
    if (
      stamped &&
      !matchesThis &&
      !compositionStampsAreOnlyTankaIds(v, transbordos)
    ) {
      // Stamp desconhecido (tanka) + lote já validado acima: não bloqueia.
      const hasForeignEstoqueStamp = [...collectComposicaoEstoqueStamps(compV)].some(
        (s) => {
          if (idsEqual(s, estoqueItem.id)) return false;
          return Boolean(saldoCtx?.estoqueLoteById?.has(String(s)));
        }
      );
      if (hasForeignEstoqueStamp) continue;
      if (!compositionStampsAreOnlyTankaIds(v, transbordos)) {
        // Mantém bloqueio legado quando não há índice de lotes.
        if (!saldoCtx?.estoqueLoteById?.size) continue;
      }
    }

    if (!(roomOp > 0)) break;
    const qtdFifoRaw = quantidadeFifoOperacional(row, estoqueItem);
    if (!(qtdFifoRaw > 0)) continue;
    const qtdFifoLimited = Math.min(qtdFifoRaw, roomOp);
    const qtdFifo = claimVasilhameQtyAgainstPatio(
      estoqueItem,
      v,
      qtdFifoLimited,
      transbordos,
      saldoCtx
    );
    if (qtdFifo <= 0) continue;

    vasilhamesContados.add(v.id);
    roomOp = Math.max(0, roundOp(estoqueItem, roomOp - qtdFifo));
    if (isVasilhameLegadoEmbalado(d.tipo_embalagem || v.tipo || "")) {
      qtyPatioOp += qtdFifo;
    } else {
      qtyVasilhamesOp += qtdFifo;
    }
  }

  const tankaKeys = new Map();
  for (const row of [...fifoRows, ...chainRows]) {
    const d = row?.rawDestino;
    if (!d || d.tipo_embalagem !== "Tankagem") continue;
    const id = d.tanka_id || "";
    const codigo = d.tanka_codigo || d.placa || "";
    const key = `${id}|${normCodigo(codigo)}`;
    if (!tankaKeys.has(key)) {
      tankaKeys.set(key, { id, codigo, enviado: 0 });
    }
    const entry = tankaKeys.get(key);
    entry.enviado += Number(row.volume) || 0;
  }

  const loteEstoque = normLoteKey(
    estoqueItem.lote || estoqueItem.lotes?.[0]?.lote
  );
  // Residual físico desta entrada ainda na tanka. O orçamento acima só
  // cobre o pátio (tanques/unitários); quando o livro já foi baixado por
  // uma saída do pátio (1114: tanque expedido e reenvasado em T740), os
  // tanques No Pátio esgotam roomOp e a tanka desta entrada ficava "—".
  const residualTankaLitros = ({ id, codigo, enviado }) => {
    // Preferir residual lastreado pelo id deste estoque (FIFO por origem).
    // Matching só por lote reivindicava refill de entrada irmã (E632) no
    // estoque já drenado (E508) — Saldo Tanka fantasma ~36.272 kg.
    const byEstoque = computeTankaRemainingByEstoqueId({
      isotanqueId: id || null,
      tankaCodigo: codigo,
      transbordos,
    });
    let litros = 0;
    for (const [estoqueId, vol] of byEstoque) {
      if (idsEqual(estoqueId, estoqueItem.id)) {
        litros += Number(vol) || 0;
      }
    }

    // Legado: fills sem id de estoque resolvível → cai no saldo por lote.
    if (!(litros > 0) && byEstoque.size === 0) {
      const lotes = computeTankaLotesDisponiveis({
        isotanqueId: id || null,
        tankaCodigo: codigo,
        transbordos,
      });
      for (const l of lotes) {
        const loteL = normLoteKey(l.lote);
        if (loteEstoque && loteL && loteL !== loteEstoque) continue;
        litros += Number(l.quantidade_l) || 0;
      }
    }

    if (enviado > 0) litros = Math.min(litros, enviado);
    return litros;
  };

  let tankaPendenteOp = 0;
  for (const [key, entry] of tankaKeys) {
    if (tankasContadasViaVasilhame.has(key)) continue;
    entry.litros = residualTankaLitros(entry);
    if (tankasJaCobertas.has(key)) continue;
    tankaPendenteOp += litrosParaQuantidadeOperacional(
      estoqueItem,
      entry.litros
    );
  }
  tankaPendenteOp = roundOp(estoqueItem, tankaPendenteOp);
  if (tankaPendenteOp > roomOp) {
    const alocadoOp = qtyVasilhamesOp + qtyTankasOp + qtyPatioOp;
    const tetoRestanteOp =
      qtyEntradaOp > 0
        ? Math.max(0, roundOp(estoqueItem, qtyEntradaOp - alocadoOp))
        : tankaPendenteOp;
    roomOp = Math.max(roomOp, Math.min(tetoRestanteOp, tankaPendenteOp));
  }

  for (const [key, entry] of tankaKeys) {
    if (tankasContadasViaVasilhame.has(key) || tankasJaCobertas.has(key)) continue;
    if (!(roomOp > 0)) break;

    const litros = entry.litros;
    const qtdTankaRaw = litrosParaQuantidadeOperacional(estoqueItem, litros);
    if (!(qtdTankaRaw > 0)) continue;
    const qtdTanka = Math.min(qtdTankaRaw, roomOp);
    qtyTankasOp += qtdTanka;
    roomOp = Math.max(0, roundOp(estoqueItem, roomOp - qtdTanka));
  }

  // Residual do saldo ainda sem local: tanques/unitários No Pátio do mesmo
  // produto/cliente/lote sem stamp de outro estoque (METANOL Vibra T465/T424
  // com composição sem estoque_id). Só após tanka — assim E632 fica com o
  // pátio e entradas irmãs com saldo só em tanka não roubam os litros.
  // Ignora residual de arredondamento (ex.: E514 1,7 kg após tanka) para
  // não fragmentar tanques inteiros do dono real.
  // Não reivindicar tanque cujo dono FIFO de tanka já é outro estoque.
  // Unitários (Bombona/IBC/Tambor) vão para Embalado, não Saldo Tanque.
  const residualMinOp = estoqueOperaEmLitros(estoqueItem) ? 1 : 10;
  if (
    roomOp >= residualMinOp &&
    loteEstoque &&
    saldoCtx?.claimedLitersByVasilhameId
  ) {
    for (const v of saldoCtx.vasilhamesNoPatio || []) {
      if (!(roomOp > 0)) break;
      if (!v?.id || vasilhamesContados.has(v.id)) continue;
      if (isVasilhameExpedido(v)) continue;
      if ((v.status || "No Pátio") !== "No Pátio") continue;
      if ((v.tipo || "") === "Tankagem") continue;
      const unitario = isVasilhameLegadoEmbalado(v.tipo);
      // A fatia rastreada do unitário já foi considerada antes do fallback.
      // Uma entrada irmã não pode reivindicar a embalagem inteira pelo lote.
      if (unitario && tankaFifoHasOwnerMatchingTankLote(v, saldoCtx)) continue;
      if (!unitario && vasilhameHasTankaFifoShares(v, saldoCtx)) {
        // Dono FIFO conhecido: só a fatia deste estoque (nunca o tanque cheio).
        // Exige lote compatível — senão 356 (FIFO) roubava tanques T481
        // rotulados com o lote do 370 (TEG Vibra).
        const mine = tankaFifoShareOperacional(estoqueItem, v, saldoCtx);
        const loteOk =
          !loteEstoque ||
          vasilhameHasManualLote(v) ||
          vasilhameMatchesEstoqueLote(v, loteEstoque);
        if (mine > 0 && loteOk) {
          const qtdLimited = Math.min(mine, roomOp);
          const qtd = claimVasilhameQtyAgainstPatio(
            estoqueItem,
            v,
            qtdLimited,
            transbordos,
            saldoCtx
          );
          if (qtd <= 0) continue;
          vasilhamesContados.add(v.id);
          qtyVasilhamesOp += qtd;
          roomOp = Math.max(0, roundOp(estoqueItem, roomOp - qtd));
          continue;
        }
        // Sem fatia própria (ou FIFO vs lote inconsistente): bloqueia só se
        // o FIFO for consistente com o lote do tanque. Se inconsistente
        // (O-39 T220 / TEG 370), cai no matching por lote abaixo.
        if (tankaFifoHasOwnerMatchingTankLote(v, saldoCtx)) continue;
      }
      if (!vasilhameMatchesEstoqueProdutoCliente(v, estoqueItem)) continue;
      if (!vasilhameMatchesEstoqueLote(v, loteEstoque)) continue;
      const stamps = collectComposicaoEstoqueStamps(v.composicao);
      if (
        stamps.size > 0 &&
        !compositionStampsAreOnlyTankaIds(v, transbordos) &&
        ![...stamps].some((s) => idsEqual(s, estoqueItem.id))
      ) {
        continue;
      }
      // Irmãs + stamp só de tanka: sem FIFO próprio não reivindica tanque cheio
      // (630 com histórico todo Expedido ainda mostrava Tanque 10.080).
      if (
        !unitario &&
        compositionStampsAreOnlyTankaIds(v, transbordos) &&
        estoqueLoteTemIrmas(saldoCtx, estoqueItem.id, loteEstoque) &&
        !(tankaFifoShareOperacional(estoqueItem, v, saldoCtx) > 0)
      ) {
        continue;
      }

      const qtdRaw = resolveQuantidadeVasilhameParaBaixa(
        estoqueItem,
        v,
        transbordos
      );
      if (!(qtdRaw > 0)) continue;
      const qtdLimited = Math.min(qtdRaw, roomOp);
      const qtd = claimVasilhameQtyAgainstPatio(
        estoqueItem,
        v,
        qtdLimited,
        transbordos,
        saldoCtx
      );
      if (qtd <= 0) continue;

      vasilhamesContados.add(v.id);
      if (unitario) {
        qtyPatioOp += qtd;
      } else {
        qtyVasilhamesOp += qtd;
      }
      roomOp = Math.max(0, roundOp(estoqueItem, roomOp - qtd));
    }
  }

  const saldoOp = saldoOpBudget;

  // Volume do tanque em litros não pode aparecer como kg. Quando a quantidade
  // rastreada passa do saldo (ex.: 4.000 L de uma entrada de 3.320 kg), converte
  // pela densidade ou limita ao saldo — o tanque não contém mais do que a entrada.
  let densLocal =
    parseDensidade(
      estoqueItem?.densidade || estoqueItem?.lotes?.[0]?.densidade
    ) ||
    parseDensidade(fifoRows[0]?.densidade) ||
    parseDensidade(chainRows[0]?.densidade);
  if (!(densLocal > 0)) {
    for (const v of vasilhames || []) {
      if (!vasilhamesContados.has(v?.id)) continue;
      const densV = parseDensidade(v.densidade);
      if (densV > 0) {
        densLocal = densV;
        break;
      }
    }
  }

  const capQtyMassToSaldo = (qty) => {
    if (estoqueOperaEmLitros(estoqueItem) || !(qty > saldoOp + 0.5)) return qty;
    const kg = densLocal > 0 && densLocal < 20 ? roundMass(qty * densLocal) : 0;
    // Caso clássico: qty veio em litros (ex.: 4.000) → converte se L×dens
    // cabe no saldo livro.
    if (kg > 0 && kg < qty - 0.5 && kg <= saldoOp + 0.5) return kg;
    // Pátio físico lastreado acima do livro (saldo 0 com tanque No Pátio):
    // não zerar a coluna — o orçamento physicalPatioMine prevalece.
    if (physicalPatioMine > saldoOp + 0.5) {
      return Math.min(qty, physicalPatioMine);
    }
    return saldoOp;
  };
  qtyVasilhamesOp = capQtyMassToSaldo(qtyVasilhamesOp);
  qtyPatioOp = capQtyMassToSaldo(qtyPatioOp);
  qtyTankasOp = capQtyMassToSaldo(qtyTankasOp);

  // Embalado = entrada embalada residual + destinos unitários (bombona/tambor/IBC).
  // Envase integral em um único local absorve a fração de arredondamento.
  const tipoRecebimento = resolveTipoRecebimentoEstoque(estoqueItem);
  const entradaEmbalado = tipoRecebimento === "embalado";
  const alocado = qtyVasilhamesOp + qtyTankasOp + qtyPatioOp;
  const diff = roundOp(estoqueItem, saldoOp - alocado);
  const diffAbs = Math.abs(diff);
  const envaseIntegral =
    alocado > 0 &&
    saldoOp > 0 &&
    (estoqueOperaEmLitros(estoqueItem) ? diffAbs <= 0.001 : diffAbs <= 1);

  if (envaseIntegral) {
    const buckets = [
      {
        qty: qtyPatioOp,
        set: (v) => {
          qtyPatioOp = v;
        },
      },
      {
        qty: qtyVasilhamesOp,
        set: (v) => {
          qtyVasilhamesOp = v;
        },
      },
      {
        qty: qtyTankasOp,
        set: (v) => {
          qtyTankasOp = v;
        },
      },
    ];
    const active = buckets.filter((b) => b.qty > 0);
    if (active.length === 1) {
      active[0].set(roundOp(estoqueItem, saldoOp));
      for (const b of buckets) {
        if (b !== active[0]) b.set(0);
      }
    } else if (active.length > 1) {
      active.sort((a, b) => b.qty - a.qty);
      const top = active[0];
      top.set(Math.max(0, roundOp(estoqueItem, top.qty + diff)));
    }
  } else if (diff > 0) {
    // Não reinjetar residual L×dens no Embalado após consumo quase total
    // (ex.: 0,47 kg de 1.000 kg @ 1,09). Entrada pequena genuína (0,47
    // recebidos e intactos) continua aparecendo.
    const qtdOrigOp = getEstoqueQuantidade(estoqueItem);
    const residualArredondamento =
      !estoqueOperaEmLitros(estoqueItem) &&
      diff <= TOLERANCIA_ALINHAMENTO_MASSA_KG &&
      alocado <= 0 &&
      qtdOrigOp > TOLERANCIA_ALINHAMENTO_MASSA_KG &&
      saldoOp <= TOLERANCIA_ALINHAMENTO_MASSA_KG &&
      saldoOp + TOLERANCIA_ALINHAMENTO_MASSA_KG < qtdOrigOp;
    if (entradaEmbalado && !residualArredondamento) {
      // Entrada embalada ainda sem tanque/tanka/unitário vinculado.
      qtyPatioOp += diff;
    }
    // Não reinjetar residual em Saldo Tanque. Tanques No Pátio já foram
    // somados acima (composição / entrada direta / OP). Diff positivo após
    // expedição (ex.: troca de lote REP OF→OS) era estoque fantasma — o
    // tanque expedido não pode voltar a aparecer na coluna Saldo Tanque.
  } else if (diff < 0) {
    // Saldo menor que o alocado (ex.: ajuste manual embalado −1 L):
    // em litros o envaseIntegral só absorve ≤0,001 — sem este ramo o
    // pátio ficava inchado e a grade ignorava o ledger.
    // Quando o pátio físico (tanques + Bombona/IBC) já supera o livro,
    // não sacrificar Embalado para fechar o gap — o orçamento físico manda
    // (O-39: 2 tanques 3900 + bombona 182 com saldo livro 3724).
    let remaining = roundOp(estoqueItem, -diff);
    if (physicalPatioMine > saldoOp + 0.5) {
      remaining = 0;
    }
    if ((qtyPatioOp > 0 || entradaEmbalado) && remaining > 0) {
      const take = Math.min(qtyPatioOp, remaining);
      qtyPatioOp = Math.max(0, roundOp(estoqueItem, qtyPatioOp - take));
      remaining = roundOp(estoqueItem, remaining - take);
    }
  }

  qtyVasilhamesOp = roundOp(estoqueItem, qtyVasilhamesOp);
  qtyTankasOp = roundOp(estoqueItem, qtyTankasOp);
  qtyPatioOp = roundOp(estoqueItem, qtyPatioOp);

  // Ruído de ponto flutuante L↔kg (ex.: 0,001 kg na bombona após claim
  // parcial) não deve aparecer como Embalado quando tanque/tanka já carregam
  // o saldo. Absorve no bucket dominante.
  const ruidoEmbalado = estoqueOperaEmLitros(estoqueItem) ? 0.001 : 0.001;
  if (
    qtyPatioOp > 0 &&
    qtyPatioOp <= ruidoEmbalado + 1e-9 &&
    (qtyVasilhamesOp > ruidoEmbalado || qtyTankasOp > ruidoEmbalado)
  ) {
    if (qtyVasilhamesOp >= qtyTankasOp) {
      qtyVasilhamesOp = roundOp(estoqueItem, qtyVasilhamesOp + qtyPatioOp);
    } else {
      qtyTankasOp = roundOp(estoqueItem, qtyTankasOp + qtyPatioOp);
    }
    qtyPatioOp = 0;
  }

  // Alinha Saldo Tanque ao peso No Pátio do histórico FIFO desta entrada
  // (678: grade 17.025,624 vs histórico 17.027,208).
  if (hasIrmasMesmoLote && chainRows.length > 0) {
    let hasFifoPatio = false;
    if (saldoCtx?.tankaFifoSharesByVasilhameId) {
      for (const [, byEst] of saldoCtx.tankaFifoSharesByVasilhameId) {
        for (const [estId, vol] of byEst) {
          if (idsEqual(estId, estoqueItem.id) && (Number(vol) || 0) > 0) {
            hasFifoPatio = true;
            break;
          }
        }
        if (hasFifoPatio) break;
      }
    }
    if (hasFifoPatio) {
      let histNoPatioOp = 0;
      for (const row of chainRows) {
        const d = row?.rawDestino;
        if (!d || d.tipo_embalagem === "Tankagem") continue;
        if (isVasilhameLegadoEmbalado(d.tipo_embalagem || "")) continue;
        const t = transbordoById.get(row.transbordoId) || {
          id: row.transbordoId,
        };
        const v = resolveVasilhameFromDestino(d, t, vasilhames);
        if (!v || isVasilhameExpedido(v)) continue;
        if ((v.status || "No Pátio") !== "No Pátio") continue;
        const q = quantidadeFifoOperacional(row, estoqueItem);
        if (q > 0) histNoPatioOp += q;
      }
      histNoPatioOp = roundOp(estoqueItem, histNoPatioOp);
      if (histNoPatioOp > 0) {
        qtyVasilhamesOp =
          qtyEntradaOp > 0
            ? Math.min(histNoPatioOp, qtyEntradaOp)
            : histNoPatioOp;
      }
    }
  }

  // Teto duro FINAL (após envaseIntegral): locais ≤ quantidade de entrada.
  // Garante 662 Tanque ≤ 1.094 mesmo se claim/FIFO inflarem antes.
  {
    const somaLocais = qtyVasilhamesOp + qtyTankasOp + qtyPatioOp;
    if (qtyEntradaOp > 0 && somaLocais > qtyEntradaOp + 1e-6) {
      const scale = qtyEntradaOp / somaLocais;
      qtyVasilhamesOp = roundOp(estoqueItem, qtyVasilhamesOp * scale);
      qtyTankasOp = roundOp(estoqueItem, qtyTankasOp * scale);
      qtyPatioOp = roundOp(estoqueItem, qtyPatioOp * scale);
    }
  }

  const qtyVasilhamesEntrada = valorNaUnidadeEntrada(
    estoqueItem,
    qtyVasilhamesOp
  );
  const qtyTankasEntrada = valorNaUnidadeEntrada(estoqueItem, qtyTankasOp);
  const qtyPatioEntrada = valorNaUnidadeEntrada(estoqueItem, qtyPatioOp);

  return {
    vasilhames: qtyVasilhamesEntrada,
    tankas: qtyTankasEntrada,
    patio: qtyPatioEntrada,
    // Saldo Atual na tela = embalado + tanque + tanka (já na UOM da entrada).
    total: somaLocaisEstoque({
      patio: qtyPatioEntrada,
      vasilhames: qtyVasilhamesEntrada,
      tankas: qtyTankasEntrada,
    }),
    unidade: getEstoqueUnidadeEntrada(estoqueItem),
    ...(incluirPatioOperacional ? { patioOperacional: qtyPatioOp } : {}),
  };
}

/** Registro lido do banco cujas colunas de saldo estão gravadas em galões. */
export function isEstoquePersistidoEmGal(estoqueItem) {
  if (normalizeUnidadeEntrada(estoqueItem?.unidade_medida) !== "gal") return false;
  if (normalizeUnidadeEntrada(getEstoqueUnidadeEntrada(estoqueItem)) !== "gal") {
    return false;
  }
  const qtd = Number(estoqueItem?.saldo_inicial ?? estoqueItem?.quantidade) || 0;
  if (!(qtd > 0)) return true;
  // Visões em memória podem manter unidade gal com valores já em litros.
  return Math.abs(getEstoqueQuantidade(estoqueItem) - qtd) > 0.0005;
}

/**
 * Saldo gravado no banco convertido para a unidade operacional.
 * Embalado em gal fica persistido em galões; o cálculo interno usa litros.
 * Usar somente com registros carregados diretamente do estoque.
 */
export function getEstoqueSaldoOperacionalPersistido(estoqueItem) {
  const saldo = estoqueItem?.saldo_atual;
  if (!Number.isFinite(saldo) || !isEstoquePersistidoEmGal(estoqueItem)) {
    return saldo;
  }
  const inicial = Number(estoqueItem?.saldo_inicial ?? estoqueItem?.quantidade) || 0;
  if (inicial > 0 && Math.abs(saldo - inicial) < 0.0005) {
    return getEstoqueQuantidade(estoqueItem);
  }
  return galToLitros(saldo);
}

/** Distribuição por local a partir de um registro de estoque lido do banco. */
export function computeEstoqueLocaisPersistidos(
  estoqueItem,
  { transbordos = [], vasilhames = [] } = {}
) {
  return computeEstoqueQuantidadesPorLocal(estoqueItem, {
    transbordos,
    vasilhames,
    saldo: getEstoqueSaldoOperacionalPersistido(estoqueItem),
    incluirPatioOperacional: true,
  });
}

/**
 * Saldo disponível do pátio (UOM de entrada) → litros operacionais para gal.
 * Preserva os litros exatos quando o saldo livre é o pátio inteiro.
 */
export function saldoPatioGalEmLitros(locais, saldoLivre) {
  const livre = Number(saldoLivre) || 0;
  if (!(livre > 0)) return 0;
  const patio = Number(locais?.patio) || 0;
  const patioL = Number(locais?.patioOperacional) || 0;
  if (patioL > 0 && Math.abs(livre - patio) < 0.0005) return roundVolume(patioL);
  return galToLitros(livre);
}

/** Saldo do lote embalado (UOM de entrada) → volume operacional em L. */
export function embaladoSaldoToLitros(saldo, unidade, dens, saldoLitrosGal = 0) {
  if (normalizeUnidadeEntrada(unidade) === "gal" && Number(saldoLitrosGal) > 0) {
    return roundVolume(saldoLitrosGal);
  }
  return roundVolume(
    loteToLitros({
      quantidade: saldo,
      unidade_medida: unidade || "kg",
      densidade: dens,
    })
  );
}

/**
 * Soma das colunas físicas (embalado/pátio + tanque + tanka) na UOM da entrada.
 * É a definição de Saldo Atual na grade de Estoque.
 */
export function somaLocaisEstoque(locais) {
  if (!locais) return 0;
  return roundQuantidade(
    (Number(locais.patio) || 0) +
      (Number(locais.vasilhames) || 0) +
      (Number(locais.tankas) || 0)
  );
}

/** Indica se o vasilhame contém produto deste registro de estoque. */
export function isVasilhameLinkedToEstoque(
  vasilhame,
  estoqueItem,
  { transbordos = [], vasilhames = [] } = {}
) {
  if (!vasilhame || !estoqueItem?.id) return false;
  if ((vasilhame.tipo || "") === "Tankagem") return false;

  const fifoRows = listDestinosFifoForEstoque(estoqueItem, transbordos);
  const chainRows = listHistoricoTransbordosEncadeados(
    estoqueItem,
    transbordos,
    vasilhames
  );
  const trackedKeys = new Set();
  for (const row of [...fifoRows, ...chainRows]) {
    if (!row?.rawDestino) continue;
    collectEmbalagemKeysFromDestino(
      row.rawDestino,
      row.transbordoId,
      vasilhames
    ).forEach((k) => trackedKeys.add(k));
  }

  const fatias = indexFatiasEstoquePorVasilhame(
    [...fifoRows, ...chainRows],
    transbordos,
    vasilhames,
    estoqueItem
  );

  return (
    resolveQuantidadeEstoqueNoVasilhame(
      estoqueItem,
      vasilhame,
      transbordos,
      trackedKeys,
      fatias
    ) > 0
  );
}

/** Tankas (isotanques) que receberam produto deste registro de estoque. */
export function listTankaIdsLinkedToEstoque(
  estoqueItem,
  { transbordos = [], vasilhames = [] } = {}
) {
  const ids = new Set();
  const codigos = new Set();
  if (!estoqueItem?.id) return { ids, codigos };

  const rows = [
    ...listDestinosFifoForEstoque(estoqueItem, transbordos),
    ...listHistoricoTransbordosEncadeados(
      estoqueItem,
      transbordos,
      vasilhames
    ),
  ];
  for (const row of rows) {
    const d = row?.rawDestino;
    if (!d || d.tipo_embalagem !== "Tankagem") continue;
    if (d.tanka_id) ids.add(d.tanka_id);
    const codigo = normCodigo(d.tanka_codigo || d.placa || "");
    if (codigo) codigos.add(codigo);
  }
  return { ids, codigos };
}

/** Reparte `total` entre as modalidades conforme `locais`, com soma exata. */
function distribuirSaldoPorModalidade(total, locais) {
  if (total <= 0) return { saldo_embalado: 0, saldo_tanque: 0, saldo_tanka: 0 };
  const emb = Math.max(0, Number(locais?.patio) || 0);
  const tq = Math.max(0, Number(locais?.vasilhames) || 0);
  const tk = Math.max(0, Number(locais?.tankas) || 0);
  const sumLoc = emb + tq + tk;
  if (!(sumLoc > 0)) return null;

  const scale = Math.abs(sumLoc - total) > 0.001 ? total / sumLoc : 1;
  let saldo_embalado = roundQuantidade(emb * scale);
  let saldo_tanque = roundQuantidade(tq * scale);
  let saldo_tanka = roundQuantidade(tk * scale);
  const residual = roundQuantidade(total - (saldo_embalado + saldo_tanque + saldo_tanka));
  if (residual !== 0) {
    if (saldo_tanka >= saldo_tanque && saldo_tanka >= saldo_embalado) {
      saldo_tanka = Math.max(0, roundQuantidade(saldo_tanka + residual));
    } else if (saldo_tanque >= saldo_embalado) {
      saldo_tanque = Math.max(0, roundQuantidade(saldo_tanque + residual));
    } else {
      saldo_embalado = Math.max(0, roundQuantidade(saldo_embalado + residual));
    }
  }
  return { saldo_embalado, saldo_tanque, saldo_tanka };
}

/**
 * Recalcula e persiste saldo_atual dos registros de estoque informados.
 * Se `estoqueIds` for omitido/vazio, recalcula todos.
 */
export async function syncEstoqueSaldos(estoqueIds, options = {}) {
  const [
    { entities },
    { hydrateEstoqueTankFields, resolveModalidadeSaldos, ESTOQUE_CONFLITO },
    { listAllAjustesManuais },
  ] = await Promise.all([
      import("@transbordo/services/entities"),
      import("@transbordo/services/estoqueProdutos"),
      import("@transbordo/lib/estoqueAjusteManual"),
    ]);

  let allEstoque = options.allEstoque;
  let allTransbordos = options.allTransbordos;
  let allSaidas = options.allSaidas;
  let allVasilhames = options.allVasilhames;
  let ajustesManuais = options.ajustesManuais;

  if (
    !allEstoque ||
    !allTransbordos ||
    !allSaidas ||
    !allVasilhames ||
    ajustesManuais == null
  ) {
    const [estRaw, trans, saics, vascs, ajRows] = await Promise.all([
      allEstoque
        ? Promise.resolve(allEstoque)
        : entities.estoque.list(null, { skipTankHydration: true }),
      allTransbordos ? Promise.resolve(allTransbordos) : entities.transbordos.list(),
      allSaidas ? Promise.resolve(allSaidas) : entities.saidas.list(),
      allVasilhames ? Promise.resolve(allVasilhames) : entities.vasilhames.list(),
      ajustesManuais != null
        ? Promise.resolve(ajustesManuais)
        : listAllAjustesManuais(),
    ]);
    allVasilhames = vascs || [];
    allTransbordos = trans || [];
    allSaidas = saics || [];
    ajustesManuais = ajRows || [];
    if (!allEstoque) {
      const tanksById = new Map(
        allVasilhames.filter((v) => v?.id).map((v) => [v.id, v])
      );
      allEstoque = hydrateEstoqueTankFields(estRaw || [], tanksById);
    }
  }

  const idSet =
    estoqueIds && estoqueIds.length > 0
      ? new Set(estoqueIds.filter(Boolean))
      : null;

  const targets = idSet
    ? allEstoque.filter((e) => idSet.has(e.id))
    : allEstoque;

  // Pré-indexa O(1) uma única vez (evita O(N * M) no cálculo de saldo).
  const saldoCtx = createEstoqueSaldoContext(
    allTransbordos,
    allSaidas,
    allVasilhames,
    ajustesManuais || [],
    allEstoque
  );

  // Lotes do mesmo produto disputam o conteúdo dos tanques. Calcular só os
  // solicitados daria a eles litros que pertencem a um lote mais antigo.
  const targetIds = new Set(targets.map((e) => e.id));
  const produtosAlvo = new Set(targets.map(produtoReivindicacaoKey));
  const ordenados = allEstoque
    .filter(
      (e) =>
        targetIds.has(e.id) ||
        (produtosAlvo.has(produtoReivindicacaoKey(e)) &&
          !isEstoqueEmbalagemUnitaria(e))
    )
    .sort(compareOrdemReivindicacao);

  const updates = [];
  const saldoPorId = new Map();
  for (const item of ordenados) {
    const saldo_inicial = getEstoqueQuantidade(item);
    const unidade_medida = getEstoqueUnidade(item);
    const saldo_final = computeEstoqueSaldo(
      item,
      allTransbordos,
      allSaidas,
      allVasilhames,
      saldoCtx
    );

    // Calcula distribuição física por local garantindo soma exata === saldo_final.
    // Também registra em saldoCtx o que este lote ocupa nos tanques.
    const locais =
      saldo_final > 0
        ? computeEstoqueQuantidadesPorLocal(item, {
            transbordos: allTransbordos,
            vasilhames: allVasilhames,
            saidas: allSaidas,
            saldo: saldo_final,
            saldoCtx,
          })
        : null;
    if (!targetIds.has(item.id)) continue;
    const split = distribuirSaldoPorModalidade(saldo_final, locais);
    const hasLocais = split != null;
    const { saldo_embalado = 0, saldo_tanque = 0, saldo_tanka = 0 } = split || {};

    // Embalado em gal: colunas do banco ficam em galões (mesma UOM de saldo_inicial).
    const persisteEmGal = normalizeUnidadeEntrada(unidade_medida) === "gal";
    let saldoFinalPersistido = persisteEmGal ? litrosToGal(saldo_final) : saldo_final;
    if (persisteEmGal && isEstoquePersistidoEmGal(item)) {
      const inicialGal = Number(item.saldo_inicial ?? item.quantidade) || 0;
      if (
        inicialGal > 0 &&
        saldoFinalPersistido > inicialGal &&
        saldoFinalPersistido - inicialGal <= 0.002
      ) {
        saldoFinalPersistido = inicialGal;
      }
    }
    // Sem local físico identificado: segue o tipo de recebimento do lote, a
    // mesma regra usada quando a entrada é criada.
    const splitPersistido =
      (persisteEmGal
        ? distribuirSaldoPorModalidade(saldoFinalPersistido, locais)
        : split) ||
      resolveModalidadeSaldos({
        origem: item.origem || "ARMAZENAGEM",
        tipoRecebimento: item.tipo_recebimento,
        vasilhameId: item.vasilhame_id,
        tankStorage: item.tank_storage,
        tanqueMp: item.tanque_mp,
        saldoFinal: saldoFinalPersistido,
      });

    const patch = { id: item.id, saldo_final: saldoFinalPersistido };
    if (splitPersistido) Object.assign(patch, splitPersistido);
    if ((Number(item.saldo_inicial ?? item.quantidade) || 0) <= 0 && saldo_inicial > 0) {
      patch.saldo_inicial = persisteEmGal ? litrosToGal(saldo_inicial) : saldo_inicial;
    }
    if (item.unidade_medida !== unidade_medida) {
      patch.unidade_medida = unidade_medida;
    }
    const splitChanged =
      splitPersistido != null &&
      Object.entries(splitPersistido).some(
        ([coluna, valor]) => Math.abs((Number(item[coluna]) || 0) - valor) > 0.001
      );
    if (
      Math.abs((Number(item.saldo_final ?? item.saldo_atual) || 0) - saldoFinalPersistido) > 0.001 ||
      splitChanged ||
      patch.saldo_inicial != null ||
      patch.unidade_medida != null
    ) {
      updates.push(patch);
    }
    saldoPorId.set(item.id, {
      ...item,
      saldo_inicial,
      quantidade: saldo_inicial,
      unidade_medida,
      saldo_final,
      saldo_atual: saldo_final,
      ...(hasLocais ? { saldo_embalado, saldo_tanque, saldo_tanka } : {}),
      expedido: Math.max(0, saldo_inicial - saldo_final),
    });
  }
  const withSaldo = targets.map((item) => saldoPorId.get(item.id));

  if (updates.length > 0) {
    // Só grava sobre a versão usada no cálculo. Se outro usuário mexeu no lote
    // nesse intervalo, relê tudo e recalcula em vez de sobrescrever.
    const expectedUpdatedAtById = new Map(
      targets.filter((e) => e?.updated_at).map((e) => [e.id, e.updated_at])
    );
    try {
      await entities.estoque.bulkUpdate(updates, { expectedUpdatedAtById });
    } catch (err) {
      const tentativa = Number(options.tentativa) || 1;
      if (err?.code !== ESTOQUE_CONFLITO || tentativa >= 3) throw err;
      const refeitos = await syncEstoqueSaldos(err.ids, {
        tentativa: tentativa + 1,
      });
      const refeitosPorId = new Map(refeitos.map((e) => [e.id, e]));
      return withSaldo.map((e) => refeitosPorId.get(e.id) || e);
    }
  }

  return withSaldo;
}
