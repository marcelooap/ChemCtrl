import {
  distributeByWeights,
  litrosFromMassaKg,
  roundQuantidade,
} from "@transbordo/lib/format";
import { resolveTipoRecebimento } from "@transbordo/lib/tipoRecebimento";

const LB_TO_KG = 0.453592;
export const GAL_TO_L = 3.78541;

/** Galões → litros (3 casas). */
export function galToLitros(gal) {
  const v = Number(gal) || 0;
  return v > 0 ? roundQuantidade(v * GAL_TO_L) : 0;
}

/** Litros → galões (3 casas). */
export function litrosToGal(litros) {
  const v = Number(litros) || 0;
  return v > 0 ? roundQuantidade(v / GAL_TO_L) : 0;
}

/**
 * Converte a quantidade do lote para a unidade operacional do estoque.
 *
 * - Embalado: usa a quantidade informada (sem densidade — costuma ser null).
 * - Granel em L/gal: converte por densidade; se densidade ausente, mantém o valor informado
 *   (evita zerar saldo).
 */
export const loteToKg = (lote) => {
  const lQtd = parseFloat(lote?.quantidade) || 0;
  if (lQtd <= 0) return 0;

  // Embalado: total já vem no campo quantidade (ex.: L ou kg do bloco)
  if (lote?.embalado) {
    return roundQuantidade(lQtd);
  }

  const lDens =
    parseFloat(String(lote?.densidade || "0").replace(",", ".")) || 0;
  const um = String(lote?.unidade_medida || "kg").trim().toLowerCase();

  switch (um) {
    case "l":
    case "lt":
    case "litro":
    case "litros":
      return lDens > 0 ? Math.round(lQtd * lDens) : Math.round(lQtd);
    case "lb":
    case "lbs":
    case "libra":
    case "libras":
      return Math.round(lQtd * LB_TO_KG);
    case "gal":
    case "gallon":
    case "gallons":
    case "galão":
    case "galoes":
    case "galões":
      return lDens > 0
        ? Math.round(lQtd * GAL_TO_L * lDens)
        : Math.round(lQtd * GAL_TO_L);
    default:
      return roundQuantidade(lQtd);
  }
};

/**
 * Volume operacional em litros a partir do lote declarado.
 * Para L/gal, preserva o valor informado (não faz round-trip via kg).
 */
export const loteToLitros = (lote) => {
  const lQtd = parseFloat(String(lote?.quantidade ?? "0").replace(",", ".")) || 0;
  if (lQtd <= 0) return 0;

  const lDens =
    parseFloat(String(lote?.densidade || "0").replace(",", ".")) || 0;
  const um = String(lote?.unidade_medida || "kg").trim().toLowerCase();

  switch (um) {
    case "l":
    case "lt":
    case "litro":
    case "litros":
      return roundQuantidade(lQtd);
    case "gal":
    case "gallon":
    case "gallons":
    case "galão":
    case "galoes":
    case "galões":
      return roundQuantidade(lQtd * GAL_TO_L);
    case "kg":
    case "kgs":
      return lDens > 0 ? litrosFromMassaKg(lQtd, lDens) : 0;
    case "lb":
    case "lbs": {
      const kg = roundQuantidade(lQtd * LB_TO_KG);
      return lDens > 0 ? litrosFromMassaKg(kg, lDens) : 0;
    }
    default:
      return roundQuantidade(lQtd);
  }
};

/**
 * Converte saldo de estoque (kg) → litros operacionais.
 * Se o lote original foi lançado em L/gal, usa o volume declarado (ou
 * proporcional ao saldo) para evitar perda de 1 L no round-trip L→kg→L.
 *
 * @param {number} saldoKg
 * @param {number} densidade
 * @param {object} [estoqueItem] — registro com `quantidade` e `lotes[]`
 */
export const saldoKgToLitros = (saldoKg, densidade, estoqueItem) => {
  const saldo = Number(saldoKg) || 0;
  if (saldo <= 0) return 0;

  const lote = estoqueItem?.lotes?.[0];
  const um = String(lote?.unidade_medida || "").trim().toLowerCase();
  if (lote && (um === "l" || um === "lt" || um === "litro" || um === "litros" || um === "gal")) {
    const declaredL = loteToLitros({
      ...lote,
      unidade_medida:
        um === "gal" ? "gal" : "L",
    });
    const originalKg =
      (Number(estoqueItem?.quantidade) || 0) > 0
        ? roundQuantidade(Number(estoqueItem.quantidade))
        : loteToKg(lote);
    if (declaredL > 0 && originalKg > 0) {
      // Saldo integral → volume declarado exato (ex.: 19.848,5 L)
      if (Math.abs(saldo - originalKg) < 0.5) return declaredL;
      return roundQuantidade((declaredL * saldo) / originalKg);
    }
  }

  return litrosFromMassaKg(saldo, densidade);
};

/** Unidade a gravar no estoque a partir do lote. */
export const loteUnidadeEstoque = (lote) => {
  if (lote?.embalado) {
    return lote.unidade_medida || "kg";
  }
  const um = String(lote?.unidade_medida || "kg").trim().toLowerCase();
  // Entrada em volume → estoque operacional em litros
  if (
    um === "l" ||
    um === "lt" ||
    um === "litro" ||
    um === "litros" ||
    um === "gal" ||
    um === "gallon" ||
    um === "gallons" ||
    um === "galão" ||
    um === "galoes" ||
    um === "galões"
  ) {
    return "L";
  }
  return "kg";
};

/**
 * Quantidade operacional a gravar no estoque a partir do lote.
 * Volume (L/gal) → litros; demais → kg.
 */
export const loteQuantidadeEstoque = (lote) => {
  if (lote?.embalado) {
    return roundQuantidade(parseFloat(lote?.quantidade) || 0);
  }
  const um = String(lote?.unidade_medida || "kg").trim().toLowerCase();
  if (
    um === "l" ||
    um === "lt" ||
    um === "litro" ||
    um === "litros" ||
    um === "gal" ||
    um === "gallon" ||
    um === "gallons" ||
    um === "galão" ||
    um === "galoes" ||
    um === "galões"
  ) {
    return loteToLitros(lote);
  }
  return loteToKg(lote);
};

/** Quantidade declarada (NF) do lote, antes do ajuste pela pesagem. */
export function getLoteQuantidadeDeclarada(lote) {
  if (lote?.quantidade_nf != null && lote.quantidade_nf !== "") {
    return lote.quantidade_nf;
  }
  if (lote?.quantidade_declarada != null && lote.quantidade_declarada !== "") {
    return lote.quantidade_declarada;
  }
  return lote?.quantidade;
}

function toFiniteNumber(value) {
  if (value == null || value === "") return null;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Quantidade da nota fiscal para exibição (comunicação / modal).
 * Dentro da margem: usa `quantidade` (mesma base da tabela/estoque).
 * Fora da margem: se a pesagem gravou o peso líquido em `quantidade`,
 * recupera a NF de `quantidade_declarada` / `quantidade_nf` ou da janela
 * de margem (kg e volume L/gal).
 */
export function getQuantidadeNotaFiscal(lote, entrada, { lotesCount = 1 } = {}) {
  const operacional = toFiniteNumber(lote?.quantidade);
  const candidates = [lote?.quantidade_declarada, lote?.quantidade_nf]
    .map(toFiniteNumber)
    .filter((n) => n != null);
  const margem = entrada?.granel_margem;
  const dentroMargem = margem === "dentro";
  const foraMargem = margem === "fora";

  // Dentro da margem a qty operacional é a da NF — não preferir
  // quantidade_declarada stale (ex.: soma de destinos / densidade antiga).
  if (dentroMargem && operacional != null) {
    return operacional;
  }

  const declaredDistinct = candidates.find(
    (n) => operacional == null || Math.abs(n - operacional) > 0.5
  );
  if (declaredDistinct != null) return declaredDistinct;

  if (foraMargem && lotesCount <= 1) {
    const um = String(lote?.unidade_medida || entrada?.unidade_medida || "kg")
      .trim()
      .toLowerCase();
    const min = Number(entrada.granel_peso_minimo);
    const err = Number(entrada.granel_erro_admissivel);
    if (Number.isFinite(min) && Number.isFinite(err)) {
      const nfKg = Math.round(min + err);
      if (nfKg > 0) {
        const nfNaUnidade = kgToLoteUnidade(
          nfKg,
          um || "kg",
          lote?.densidade || entrada?.densidade
        );
        if (
          nfNaUnidade > 0 &&
          (operacional == null || Math.abs(nfNaUnidade - operacional) > 0.5)
        ) {
          return nfNaUnidade;
        }
      }
    }
  }

  if (candidates.length > 0) return candidates[0];
  return operacional ?? toFiniteNumber(entrada?.quantidade);
}

/**
 * Converte massa em kg para a unidade de medida do lote.
 * kg → kg; L = kg / densidade; gal = kg / (densidade × 3,78541); lb = kg / 0,453592.
 */
export const kgToLoteUnidade = (kg, unidade, densidade) => {
  const massa = Math.round(Number(kg) || 0);
  if (massa <= 0) return 0;

  const dens =
    parseFloat(String(densidade || "0").replace(",", ".")) || 0;
  const um = String(unidade || "kg").trim().toLowerCase();

  switch (um) {
    case "l":
    case "lt":
    case "litro":
    case "litros":
      return dens > 0 ? Math.round(massa / dens) : massa;
    case "gal":
    case "gallon":
    case "gallons":
    case "galão":
    case "galoes":
    case "galões":
      return dens > 0
        ? Math.round(massa / (dens * GAL_TO_L))
        : Math.round(massa / GAL_TO_L);
    case "lb":
    case "lbs":
    case "libra":
    case "libras":
      return Math.round(massa / LB_TO_KG);
    default:
      return massa;
  }
};

/**
 * Pesagem granel fora da margem: a quantidade de cada lote granel passa a ser
 * o peso líquido, convertido para a UOM do lote. Vários lotes → rateio proporcional.
 */
export function applyPesoLiquidoForaMargem(lotes = [], pesoLiquidoKg) {
  const totalKg = Math.round(Number(pesoLiquidoKg) || 0);
  if (totalKg <= 0 || !lotes.length) return lotes;

  const granelIdx = [];
  const weights = [];
  lotes.forEach((l, i) => {
    if (resolveTipoRecebimento(l) !== "granel") return;
    granelIdx.push(i);
    weights.push(
      loteToKg({
        ...l,
        quantidade: getLoteQuantidadeDeclarada(l),
      })
    );
  });
  if (granelIdx.length === 0) return lotes;

  const portions = distributeByWeights(totalKg, weights);
  return lotes.map((l, i) => {
    const pos = granelIdx.indexOf(i);
    if (pos < 0) return l;
    const qtd = kgToLoteUnidade(
      portions[pos] || 0,
      l.unidade_medida,
      l.densidade
    );
    return { ...l, quantidade: String(qtd) };
  });
}
