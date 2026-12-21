/**
 * Carga da tela Ordem de Transbordo.
 *
 * O catálogo (clientes, produtos, receitas) libera o formulário.
 * Saldos operacionais entram em seguida: o histórico de vasilhames
 * continua completo porque o FIFO do embalado depende dele, mas os
 * containers da Industrialização vêm só do pátio.
 */
import { base44 } from "@industrializacao/api/base44Client";
import { LIST_PROJECTIONS } from "@shared/lib/pagination";
import { fetchPagedRanges } from "@shared/lib/fetchPagedRanges";
import {
  VALIDACAO_MODULO,
  listValidacoesUnificadas,
} from "@shared/services/validacaoUnificada";
import {
  presentIndTransferFromExpedicao,
  presentIndTransferFromTransbordo,
} from "@shared/services/transbordosMappers";
import { presentIndContainer } from "@shared/services/vasilhames";
import {
  chemflowSupabase,
  isChemFlowConfigured,
} from "@/services/supabase/chemflow";
import { entities } from "@transbordo/services/entities";
import { listProdutos } from "@transbordo/lib/cadastroProdutosCentral";
import { listTankas } from "@transbordo/lib/cadastroTankaCentral";
import { groupRecipeRows } from "@industrializacao/lib/recipeComposition";
import {
  buildMpProdutos,
  buildPaProdutos,
  filterProdutosArmazenagem,
} from "@painel/lib/recebimentoCatalog";

const RECIPE_SELECT =
  "id,created_date,updated_date,receita_id,revision_number,product_name,client,code,density,status,produto_acabado_id,materia_prima_id,mp_code,mp_name,mp_density,percentage,quantity_kg,controlado,orgao_regulamentador,linha_ordem";

const RECIPE_PAGE = 500;
const RECIPE_CAP = 20000;

/** Colunas usadas pelo saldo, FIFO e seleção de vasilhame nesta tela. */
const VASILHAME_ORDEM_SELECT =
  "id,id_registro,origem,tipo_origem_cadastro,numero_op,production_id,transbordo_id,placa,barril,tipo,produto_id,produto_nome,produto_codigo,cliente_id,cliente_nome,lote,densidade,volume,capacidade,tara,peso_liquido,peso_bruto,status,data_saida,fracionado,composicao,destino_index,original_package_qty,package_exits,validacao_meta,created_at,updated_at";

const CONTAINER_PATIO_SELECT =
  "id,id_registro,created_at,updated_at,origem,tipo_origem_cadastro,numero_op,production_id,placa,barril,produto_id,produto_nome,produto_codigo,cliente_id,cliente_nome,volume,capacidade,status,lote,densidade,peso_liquido,tipo,tara,composicao,original_package_qty,package_exits";

const CONTAINER_PAGE = 500;
const CONTAINER_CAP = 5000;

function isMissingColumnError(error) {
  const msg = String(error?.message || error || "");
  return /column|PGRST204|schema cache/i.test(msg);
}

async function fetchRecipePages(select) {
  return fetchPagedRanges(
    async (from, size) => {
      const { data, error } = await chemflowSupabase
        .from("01_receitas")
        .select(select)
        .order("created_date", { ascending: false })
        .order("id", { ascending: false })
        .range(from, from + size - 1);
      if (error) throw new Error(error.message || "Falha ao listar receitas");
      return data || [];
    },
    { batchSize: RECIPE_PAGE, hardCap: RECIPE_CAP }
  );
}

async function listRecipeRows() {
  if (!isChemFlowConfigured || !chemflowSupabase) {
    return base44.entities.Recipe.list("-created_date", 2000);
  }
  try {
    return await fetchRecipePages(RECIPE_SELECT);
  } catch (err) {
    if (!isMissingColumnError(err)) throw err;
    return fetchRecipePages("*");
  }
}

/**
 * Containers da Industrialização ainda no pátio.
 * Status nulo conta como pátio, igual ao mapper da entidade.
 */
async function listPatioContainers() {
  const fromEntity = async () => {
    const rows = await base44.entities.Container.list("-created_date", 2000);
    return (rows || []).filter((c) => (c.status || "No Pátio") === "No Pátio");
  };

  if (!isChemFlowConfigured || !chemflowSupabase) {
    return fromEntity().catch(() => []);
  }

  try {
    const rows = await fetchPagedRanges(
      async (from, size) => {
        const { data, error } = await chemflowSupabase
          .from("01_vasilhames")
          .select(CONTAINER_PATIO_SELECT)
          .eq("origem", "INDUSTRIALIZACAO")
          .neq("validacao", "PENDENTE")
          .or('status.is.null,status.eq."No Pátio"')
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, from + size - 1);
        if (error) throw new Error(error.message || "Falha ao listar containers do pátio");
        return data || [];
      },
      { batchSize: CONTAINER_PAGE, hardCap: CONTAINER_CAP }
    );
    return rows.map(presentIndContainer);
  } catch (err) {
    console.error("[OrdemTransbordo] patio containers:", err);
    return fromEntity().catch(() => []);
  }
}

function sortTransfersDesc(items) {
  return [...items].sort((a, b) =>
    String(b?.created_date || b?.date || "").localeCompare(
      String(a?.created_date || a?.date || "")
    )
  );
}

/**
 * Transferências da Industrialização a partir dos transbordos já carregados
 * e das expedições. Evita reler `01_transbordos` só para o modal.
 */
export function buildIndTransfers(transbordos = [], expedicoes = []) {
  const transfers = (transbordos || [])
    .filter(
      (row) =>
        String(row?.origem_modulo || "").toUpperCase() === "INDUSTRIALIZACAO"
    )
    .map(presentIndTransferFromTransbordo)
    .filter(Boolean);

  const expedicoesInd = (expedicoes || [])
    .filter(
      (row) =>
        String(row?.origem_modulo || "INDUSTRIALIZACAO").toUpperCase() ===
        "INDUSTRIALIZACAO"
    )
    .map(presentIndTransferFromExpedicao)
    .filter(Boolean);

  return sortTransfersDesc([...transfers, ...expedicoesInd]);
}

export async function loadOrdemTransbordoPendentes() {
  const [valsTb, valsInd] = await Promise.all([
    listValidacoesUnificadas({
      modulo: VALIDACAO_MODULO.TRANSBORDO,
      onlyPending: true,
    }).catch(() => []),
    listValidacoesUnificadas({
      modulo: VALIDACAO_MODULO.INDUSTRIALIZACAO,
      onlyPending: true,
    }).catch(() => []),
  ]);
  return { valsTb: valsTb || [], valsInd: valsInd || [] };
}

/** Catálogo que libera data, origem, cliente e produto. */
export async function loadOrdemTransbordoCatalog() {
  const [produtos, clientes, recipeRows, stocks] = await Promise.all([
    listProdutos(),
    entities.clientes.list("nome", { select: "id,nome" }),
    listRecipeRows(),
    base44.entities.RawMaterialStock.list("-created_date", 2000),
  ]);

  const recipes = groupRecipeRows(recipeRows || []);
  const produtosCatalog = produtos || [];

  return {
    produtosTb: filterProdutosArmazenagem(produtosCatalog),
    clientes: clientes || [],
    recipes,
    stocks: stocks || [],
    produtosMp: buildMpProdutos(recipes, stocks || [], produtosCatalog),
    produtosPa: buildPaProdutos(recipes, produtosCatalog),
  };
}

/**
 * Saldos da ordem. Vasilhames de transbordo vêm com histórico completo
 * (FIFO do embalado). Containers entram só os que estão no pátio.
 */
export async function loadOrdemTransbordoSaldos() {
  const [transbordos, estoque, tankas, vasilhames, containers] = await Promise.all([
    entities.transbordos.list("-created_date"),
    entities.estoque.list("-created_date", { skipTankHydration: true }),
    listTankas(),
    entities.vasilhames.list("-created_date", { select: VASILHAME_ORDEM_SELECT }),
    listPatioContainers(),
  ]);

  return {
    transbordos: transbordos || [],
    estoque: estoque || [],
    tankas: tankas || [],
    vasilhames: vasilhames || [],
    containers: containers || [],
  };
}

/** Produções e expedições usadas pelo modal de envase e pelo editor da ordem. */
export async function loadOrdemTransbordoModalData(transbordos = []) {
  const [productions, expedicoes] = await Promise.all([
    base44.entities.Production.list("-created_date", 500, {
      select: LIST_PROJECTIONS.Production,
    }).catch(() =>
      base44.entities.Production.list("-created_date", 500).catch(() => [])
    ),
    entities.expedicoes.list("-created_at", 500).catch(() => []),
  ]);

  return {
    productions: productions || [],
    transfers: buildIndTransfers(transbordos, expedicoes || []),
  };
}
