import { queryClientInstance } from '@/lib/query-client';
import { entities } from '@transbordo/services/entities';
import {
  hydrateEstoqueTankFields,
  invalidateSharedEstoqueRows,
} from '@transbordo/services/estoqueProdutos';

const CACHE_TTL_MS = 25_000;
/** Patches locais recentes (save do formulário) — cobrem lag de leitura no remount. */
const recentSaidaPatches = new Map();
const RECENT_SAIDA_PATCH_MS = 60_000;

/** @type {{ data: TransbordoWorkspaceData | null, expiresAt: number, promise: Promise<any> | null, seq: number }} */
const cache = {
  data: null,
  expiresAt: 0,
  promise: null,
  seq: 0,
};

/**
 * @typedef {Object} TransbordoWorkspaceData
 * @property {Array} transbordos
 * @property {Array} estoque
 * @property {Array} saidas
 * @property {Array} vasilhames
 */

/**
 * @typedef {Object} TransbordoHomeData
 * @property {Array} transbordos
 * @property {Array} estoque
 * @property {Array} vasilhames
 */

/**
 * Colunas dos KPIs da Home. origens/destinos (JSONB, ~85% do payload) ficam
 * de fora e são buscados só para as linhas do dia (resumo De→Para).
 */
const HOME_TRANSBORDOS_SELECT =
  'id,created_at,origem_modulo,codigo_transbordo,data,produto_nome,cliente_nome,volume_total,operadores';
const HOME_ROTAS_DIA_SELECT = 'id,origens,destinos';
/** Projeção enxuta cabe em uma página do PostgREST (db-max-rows = 1000). */
const HOME_TRANSBORDOS_BATCH_SIZE = 1000;

function todayDateKey(ref = new Date()) {
  const m = String(ref.getMonth() + 1).padStart(2, '0');
  const d = String(ref.getDate()).padStart(2, '0');
  return `${ref.getFullYear()}-${m}-${d}`;
}

async function fetchWorkspace() {
  // As 4 listas em paralelo: o estoque é hidratado com os vasilhames em memória
  // (antes esperava a lista de vasilhames terminar para só então ser buscado).
  const [vasilhames, transbordos, saidas, estoqueRaw] = await Promise.all([
    entities.vasilhames.list('-created_date'),
    entities.transbordos.list(),
    entities.saidas.list(),
    entities.estoque.list(null, { skipTankHydration: true }),
  ]);
  const tanksById = new Map(
    (vasilhames || []).filter((v) => v?.id).map((v) => [v.id, v])
  );
  const estoque = hydrateEstoqueTankFields(estoqueRaw || [], tanksById);

  /** @type {TransbordoWorkspaceData} */
  return {
    transbordos: transbordos || [],
    estoque,
    saidas: saidas || [],
    vasilhames: vasilhames || [],
  };
}

/**
 * Carrega listas centrais do Transbordo reutilizando vasilhames entre estoque e pátio.
 * Cache curto evita refetch ao navegar entre telas do módulo.
 */
export async function loadTransbordoWorkspaceLists({ force = false } = {}) {
  const now = Date.now();
  if (!force && cache.data && now < cache.expiresAt) {
    return cache.data;
  }
  // Quando force=false, deduplica busca já em andamento; quando force=true,
  // inicia uma busca fresca para nunca devolver snapshot anterior a uma mutação.
  if (!force && cache.promise) {
    return cache.promise;
  }

  const reqSeq = ++cache.seq;
  const request = fetchWorkspace()
    .then((data) => {
      if (reqSeq === cache.seq) {
        cache.data = data;
        cache.expiresAt = Date.now() + CACHE_TTL_MS;
        queryClientInstance.setQueryData(TRANSBORDO_WORKSPACE_QUERY_KEY, data);
      }
      return data;
    })
    .catch((err) => {
      if (reqSeq === cache.seq) {
        cache.data = null;
        cache.expiresAt = 0;
      }
      throw err;
    })
    .finally(() => {
      if (cache.promise === request) cache.promise = null;
    });

  cache.promise = request;
  return request;
}

/**
 * Último snapshot conhecido (mesmo que expirado), sem disparar rede.
 * Permite pintar a tela imediatamente e revalidar em segundo plano.
 * @returns {TransbordoWorkspaceData | null}
 */
export function peekTransbordoWorkspaceLists() {
  return cache.data;
}

/**
 * Núcleo da Home (transbordos + fracionados): sem saídas e com
 * origens/destinos apenas dos transbordos do dia.
 * @returns {Promise<{ transbordos: Array, vasilhames: Array }>}
 */
export async function loadTransbordoHomeCore() {
  const [transbordos, rotasDoDia, vasilhames] = await Promise.all([
    entities.transbordos.list('-created_date', {
      select: HOME_TRANSBORDOS_SELECT,
      batchSize: HOME_TRANSBORDOS_BATCH_SIZE,
    }),
    entities.transbordos.list('-created_date', {
      select: HOME_ROTAS_DIA_SELECT,
      query: { data: todayDateKey() },
    }),
    // Só fracionados no pátio — evita baixar o inventário completo de tanques.
    entities.vasilhames.filter({ fracionado: true, status: 'No Pátio' }),
  ]);

  const rotasById = new Map((rotasDoDia || []).map((r) => [String(r.id), r]));
  return {
    transbordos: (transbordos || []).map((t) => {
      const rotas = rotasById.get(String(t.id));
      return rotas ? { ...t, origens: rotas.origens, destinos: rotas.destinos } : t;
    }),
    vasilhames: vasilhames || [],
  };
}

/**
 * Estoque da Home: saldo_final persistido (sem recálculo FIFO / sem tank hydration).
 * @returns {Promise<Array>}
 */
export async function loadTransbordoHomeEstoque() {
  const estoque = await entities.estoque.list(null, {
    skipTankHydration: true,
  });
  return estoque || [];
}

/**
 * Payload completo da Home (compat / prefetch).
 * @returns {Promise<TransbordoHomeData>}
 */
export async function loadTransbordoHomeData() {
  const [core, estoque] = await Promise.all([
    loadTransbordoHomeCore(),
    loadTransbordoHomeEstoque(),
  ]);
  return {
    transbordos: core.transbordos,
    vasilhames: core.vasilhames,
    estoque,
  };
}

/** Invalida cache após gravações (create/update/delete). */
export function invalidateTransbordoWorkspaceCache() {
  invalidateSharedEstoqueRows();
  cache.seq += 1;
  cache.data = null;
  cache.expiresAt = 0;
  cache.promise = null;
  recentSaidaPatches.clear();
  queryClientInstance.invalidateQueries({
    queryKey: TRANSBORDO_WORKSPACE_QUERY_KEY,
  });
  queryClientInstance.invalidateQueries({
    queryKey: TRANSBORDO_HOME_QUERY_KEY,
  });
}

/**
 * Atualiza um registro de estoque no snapshot em memória (ex.: Status WMS).
 * Evita que a tela de Saída continue alertando NOK após marcar OK no Estoque,
 * enquanto o TTL do cache ainda estiver válido.
 */
export function patchTransbordoWorkspaceEstoque(id, patch) {
  if (id == null || !patch || typeof patch !== "object") {
    queryClientInstance.invalidateQueries({
      queryKey: TRANSBORDO_WORKSPACE_QUERY_KEY,
    });
    return;
  }
  if (cache.data?.estoque) {
    const idStr = String(id);
    cache.data = {
      ...cache.data,
      estoque: cache.data.estoque.map((row) =>
        String(row?.id) === idStr ? { ...row, ...patch } : row
      ),
    };
  }
  queryClientInstance.invalidateQueries({
    queryKey: TRANSBORDO_WORKSPACE_QUERY_KEY,
  });
}

/**
 * Atualiza/insere uma saída no snapshot do workspace (ex.: Pedido Cliente).
 * Evita listagem stale por até o TTL de 45s após salvar no formulário.
 */
export function patchTransbordoWorkspaceSaida(saida) {
  if (!saida?.id) {
    queryClientInstance.invalidateQueries({
      queryKey: TRANSBORDO_WORKSPACE_QUERY_KEY,
    });
    return;
  }
  const idStr = String(saida.id);
  let merged = saida;
  if (cache.data?.saidas) {
    const idx = cache.data.saidas.findIndex((row) => String(row?.id) === idStr);
    const nextSaidas = [...cache.data.saidas];
    if (idx === -1) {
      nextSaidas.unshift(saida);
    } else {
      merged = { ...nextSaidas[idx], ...saida };
      nextSaidas[idx] = merged;
    }
    cache.data = {
      ...cache.data,
      saidas: nextSaidas,
    };
    // Renova TTL para a listagem reaproveitar o patch ao remontar.
    cache.expiresAt = Date.now() + CACHE_TTL_MS;
  }
  recentSaidaPatches.set(idStr, { saida: merged, at: Date.now() });
  queryClientInstance.invalidateQueries({
    queryKey: TRANSBORDO_WORKSPACE_QUERY_KEY,
  });
}

/**
 * Atualiza um vasilhame no snapshot em memória sem invalidar o workspace.
 * O save do formulário não pode disparar um refetch + heal de todo o pátio.
 */
export function patchTransbordoWorkspaceVasilhame(id, patch) {
  if (id == null || !patch || typeof patch !== "object") return;
  if (!cache.data?.vasilhames) return;
  const idStr = String(id);
  cache.data = {
    ...cache.data,
    vasilhames: cache.data.vasilhames.map((row) =>
      String(row?.id) === idStr ? { ...row, ...patch } : row
    ),
  };
  cache.expiresAt = Date.now() + CACHE_TTL_MS;
  queryClientInstance.setQueryData(TRANSBORDO_WORKSPACE_QUERY_KEY, cache.data);
}

/**
 * Saídas patchadas localmente nos últimos `maxAgeMs` (default 60s).
 * Usado por Agendamentos para não sobrescrever o save com list atrasado.
 * @returns {Map<string, object>}
 */
export function getRecentSaidaPatches(maxAgeMs = RECENT_SAIDA_PATCH_MS) {
  const now = Date.now();
  const out = new Map();
  for (const [id, entry] of recentSaidaPatches) {
    if (!entry?.saida || now - entry.at > maxAgeMs) {
      recentSaidaPatches.delete(id);
      continue;
    }
    out.set(id, entry.saida);
  }
  return out;
}

export const TRANSBORDO_WORKSPACE_QUERY_KEY = ['transbordo', 'workspace'];
export const TRANSBORDO_HOME_QUERY_KEY = ['transbordo', 'home'];
