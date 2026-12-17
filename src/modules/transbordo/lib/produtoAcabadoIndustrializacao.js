import { isProdutoAcabadoDaOrdem } from "@industrializacao/lib/paValidacaoOrdem";
import { normalizeProductMatchKey } from "@industrializacao/lib/recipeRevisions";
import { normProdutoKey } from "@transbordo/lib/cadastroProdutosCentral";
import {
  REDA_DESTINO_FRACIONADO_MP_PARA_PA,
  TANKA_MP_PARA_PA,
  normCodigoProduto,
} from "@transbordo/lib/produtoMatch";

const PA_FALLBACK = [
  ...TANKA_MP_PARA_PA.map((pair) => pair.pa),
  ...REDA_DESTINO_FRACIONADO_MP_PARA_PA.map((pair) => pair.pa),
];

function matchesKnownPa(codigo, nome) {
  const code = normCodigoProduto(codigo);
  const name = normalizeProductMatchKey(nome);
  return PA_FALLBACK.some((pa) => {
    if (code && (pa.codigos || []).some((c) => normCodigoProduto(c) === code)) {
      return true;
    }
    if (name && (pa.nomes || []).some((n) => normalizeProductMatchKey(n) === name)) {
      return true;
    }
    return false;
  });
}

function matchesRecipePa(codigo, nome, recipes) {
  const code = normCodigoProduto(codigo);
  const product = normProdutoKey(nome);
  if (!product) return false;
  return (recipes || []).some((recipe) => {
    const recipeName = normProdutoKey(recipe?.product_name);
    if (!recipeName || recipeName !== product) return false;
    if (!code) return true;
    const recipeCode = normCodigoProduto(recipe?.code);
    return !recipeCode || recipeCode === code;
  });
}

/**
 * Produto acabado da Industrialização (receita ou mapa MP→PA).
 * Esses saldos pertencem ao módulo Industrialização e não entram no Estoque convencional.
 */
export function isEstoqueProdutoAcabadoIndustrializacao(item, recipes = []) {
  const codigo = item?.produto_codigo || item?.codigo || "";
  const nome = item?.produto_nome || item?.produto || item?.nome || "";
  const cliente = item?.cliente_nome || item?.cliente || "";

  if (
    cliente &&
    isProdutoAcabadoDaOrdem({ codigo, nome, cliente }, recipes)
  ) {
    return true;
  }
  if (matchesRecipePa(codigo, nome, recipes)) return true;
  return matchesKnownPa(codigo, nome);
}
