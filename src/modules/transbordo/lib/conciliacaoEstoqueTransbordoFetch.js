import { entities } from "@transbordo/services/entities";
import { listAllAjustesManuais } from "@transbordo/lib/estoqueAjusteManual";
import { buildEstoqueView } from "@transbordo/lib/estoqueView";
import { loadTransbordoWorkspaceLists } from "@transbordo/services/transbordoWorkspace";
import { listRecipesGrouped } from "@industrializacao/hooks/useRecipes";

/**
 * Carrega o estoque operacional do Transbordo (mesmo critério da tela de Estoque)
 * para a conciliação ChemCtrl × Proteus.
 *
 * @returns {Promise<Array>}
 */
export async function fetchTransbordoStocksForConciliacao() {
  const [workspace, entradas, ajustes, recipes] = await Promise.all([
    loadTransbordoWorkspaceLists({ force: true }),
    entities.entradas.list().catch((err) => {
      console.warn("[Conciliação] Entradas Transbordo:", err);
      return [];
    }),
    // Sem os ajustes o saldo sai errado: a falha segue para a tela avisar.
    listAllAjustesManuais(),
    listRecipesGrouped().catch((err) => {
      console.warn("[Conciliação] Receitas Industrialização:", err);
      return [];
    }),
  ]);

  const view = await buildEstoqueView(workspace, entradas || [], {
    ajustes: ajustes || [],
    recipes: recipes || [],
  });

  return view?.estoque || [];
}
