import { isMateriaPrimaIndustrializacao } from "@transbordo/lib/materiaPrimaIndustrializacao";
import { isEstoqueProdutoAcabadoIndustrializacao } from "@transbordo/lib/produtoAcabadoIndustrializacao";

/**
 * @typedef {Object} HomeEstoqueKpis
 * @property {number} totalEmEstoque
 * @property {number} custoTotalEstoque
 * @property {number} itensComSaldo
 * @property {number} itensWmsNok
 */

const getEstoqueSaldoPersistido = (item) =>
  Number(item?.saldo_final ?? item?.saldo_atual) || 0;

/**
 * KPIs de estoque da Home sobre o saldo_final persistido (visão resumida).
 * O recálculo FIFO completo fica na tela de Estoque.
 * @param {Array} estoque
 * @returns {HomeEstoqueKpis}
 */
export function computeHomeEstoqueKpis(estoque) {
  const estoqueOperacional = (estoque || []).filter(
    (e) =>
      !isMateriaPrimaIndustrializacao(e, null) &&
      !isEstoqueProdutoAcabadoIndustrializacao(e)
  );
  const totalEmEstoque = estoqueOperacional.reduce(
    (sum, e) => sum + getEstoqueSaldoPersistido(e),
    0
  );
  const custoTotalEstoque = estoqueOperacional.reduce(
    (sum, e) =>
      sum + getEstoqueSaldoPersistido(e) * (Number(e.preco_unitario) || 0),
    0
  );
  const itensComSaldo = estoqueOperacional.filter(
    (e) => getEstoqueSaldoPersistido(e) > 0
  ).length;
  const itensWmsNok = estoqueOperacional.filter((e) => !e.status_wms).length;

  return { totalEmEstoque, custoTotalEstoque, itensComSaldo, itensWmsNok };
}
