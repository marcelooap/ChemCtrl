import { queryClientInstance } from '@/lib/query-client';
import { entities } from '@transbordo/services/entities';
import {
  hydrateEstoqueTankFields,
  invalidateSharedEstoqueRows,
  listEstoqueResumo,
} from '@transbordo/services/estoqueProdutos';
import { computeHomeEstoqueKpis } from '@transbordo/lib/homeEstoqueKpis';
import { getHomeTransbordosStartKey, toDateKey } from '@transbordo/lib/homePeriod';
import { TRANSBORDO_ORIGEM_MODULO } from '@shared/services/transbordos';

const CACHE_TTL_MS = 25_000;
/** Patches locais recentes (save do formulário) — cobrem lag de leitura no remount. */
const recentSaidaPatches = new Map();
const RECENT_SAIDA_PATCH_MS = 60_000;

/**
 * @template T
 * @typedef {{ data: T | null, expiresAt: number, promise: Promise<T> | null, seq: number }} ListCache
 */

function createListCache() {
  return { data: null, expiresAt: 0, promise: null, seq: 0 };
}

function resetListCache(entry) {
  entry.seq += 1;
  entry.data = null;
  entry.expiresAt = 0;
  entry.promise = null;
}

/** Workspace completo (4 listas, mesmo instante). Único snapshot exposto via peek. */
/** @type {ListCache<TransbordoWorkspaceData>} */
const cache = createListCache();

/** Listas sem saídas, para telas que não as utilizam (t_saidas é a maior lista). */
/** @type {ListCache<TransbordoWorkspaceCoreData>} */
const coreCache = createListCache();

/**
 * @typedef {Object} TransbordoWorkspaceData
 * @property {Array} transbordos
 * @property {Array} estoque
 * @property {Array} saidas
 * @property {Array} vasilhames
 */

/**
 * @typedef {Object} TransbordoWorkspaceCoreData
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

/** O estoque é hidratado com os vasilhames em memória (sem query extra). */
function hydrateCoreLists(vasilhames, transbordos, estoqueRaw) {
  const tanksById = new Map(
    (vasilhames || []).filter((v) => v?.id).map((v) => [v.id, v])
  );
  /** @type {TransbordoWorkspaceCoreData} */
  return {
    transbordos: transbordos || [],
    estoque: hydrateEstoqueTankFields(estoqueRaw || [], tanksById),
    vasilhames: vasilhames || [],
  };
}

async function fetchWorkspace() {
  const [vasilhames, transbordos, saidas, estoqueRaw] = await Promise.all([
    entities.vasilhames.list('-created_date'),
    entities.transbordos.list(),
    entities.saidas.list(),
    entities.estoque.list(null, { skipTankHydration: true }),
  ]);
  const core = hydrateCoreLists(vasilhames, transbordos, estoqueRaw);

  /** @type {TransbordoWorkspaceData} */
  return {
    transbordos: core.transbordos,
    estoque: core.estoque,
    saidas: saidas || [],
    vasilhames: core.vasilhames,
  };
}

async function fetchWorkspaceCore() {
  const [vasilhames, transbordos, estoqueRaw] = await Promise.all([
    entities.vasilhames.list('-created_date'),
    entities.transbordos.list(),
    entities.estoque.list(null, { skipTankHydration: true }),
  ]);
  return hydrateCoreLists(vasilhames, transbordos, estoqueRaw);
}

/**
 * Busca fresca gravada em `entry` só se nenhuma busca mais nova (ou invalidação)
 * tiver ocorrido nesse meio-tempo.
 */
function requestIntoCache(entry, fetcher, onStore) {
  const reqSeq = ++entry.seq;
  const request = fetcher()
    .then((data) => {
      if (reqSeq === entry.seq) {
        entry.data = data;
        entry.expiresAt = Date.now() + CACHE_TTL_MS;
        onStore?.(data);
      }
      return data;
    })
    .catch((err) => {
      if (reqSeq === entry.seq) {
        entry.data = null;
        entry.expiresAt = 0;
      }
      throw err;
    })
    .finally(() => {
      if (entry.promise === request) entry.promise = null;
    });

  entry.promise = request;
  return request;
}

/**
 * Carrega listas centrais do Transbordo reutilizando vasilhames entre estoque e pátio.
 * Cache curto evita refetch ao navegar entre telas do módulo.
 *
 * `includeSaidas: false` é para telas que não usam saídas: devolve transbordos,
 * estoque e vasilhames (o objeto pode conter `saidas` quando vier do workspace
 * completo, mas o chamador não deve depender disso).
 */
export async function loadTransbordoWorkspaceLists({ force = false, includeSaidas = true } = {}) {
  if (!includeSaidas) return loadTransbordoWorkspaceCore({ force });

  const now = Date.now();
  if (!force && cache.data && now < cache.expiresAt) {
    return cache.data;
  }
  // Quando force=false, deduplica busca já em andamento; quando force=true,
  // inicia uma busca fresca para nunca devolver snapshot anterior a uma mutação.
  if (!force && cache.promise) {
    return cache.promise;
  }

  return requestIntoCache(cache, fetchWorkspace, (data) => {
    queryClientInstance.setQueryData(TRANSBORDO_WORKSPACE_QUERY_KEY, data);
    // O snapshot completo também serve às telas sem saídas, salvo se houver
    // releitura própria em voo (pode ser posterior a uma gravação).
    if (!coreCache.promise) {
      coreCache.data = data;
      coreCache.expiresAt = cache.expiresAt;
    }
  });
}

async function loadTransbordoWorkspaceCore({ force }) {
  const now = Date.now();
  if (!force) {
    if (cache.data && now < cache.expiresAt) return cache.data;
    if (coreCache.data && now < coreCache.expiresAt) return coreCache.data;
    if (cache.promise) return cache.promise;
    if (coreCache.promise) return coreCache.promise;
  }
  return requestIntoCache(coreCache, fetchWorkspaceCore);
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
 * Núcleo da Home (transbordos + fracionados): sem saídas, só os transbordos do
 * período dos indicadores (com origens/destinos apenas os do dia) e a contagem
 * total de convencionais feita no banco.
 * @returns {Promise<{ transbordos: Array, transbordosConvencionaisTotal: number, vasilhames: Array }>}
 */
export async function loadTransbordoHomeCore() {
  const now = new Date();
  const [transbordos, rotasDoDia, transbordosConvencionaisTotal, vasilhames] =
    await Promise.all([
      entities.transbordos.list('-created_date', {
        select: HOME_TRANSBORDOS_SELECT,
        batchSize: HOME_TRANSBORDOS_BATCH_SIZE,
        query: { data: { $gte: getHomeTransbordosStartKey(now) } },
      }),
      entities.transbordos.list('-created_date', {
        select: HOME_ROTAS_DIA_SELECT,
        query: { data: toDateKey(now) },
      }),
      entities.transbordos.count({
        excludeOrigemModulo: TRANSBORDO_ORIGEM_MODULO.INDUSTRIALIZACAO,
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
    transbordosConvencionaisTotal,
    vasilhames: vasilhames || [],
  };
}

/**
 * KPIs de estoque da Home: lê só as colunas do resumo (sem JSONB nem lotes)
 * e devolve os quatro totais, sem manter as linhas em cache.
 * @returns {Promise<import('@transbordo/lib/homeEstoqueKpis').HomeEstoqueKpis>}
 */
export async function loadTransbordoHomeEstoqueKpis() {
  return computeHomeEstoqueKpis(await listEstoqueResumo());
}

/** Invalida cache após gravações (create/update/delete). */
export function invalidateTransbordoWorkspaceCache() {
  invalidateSharedEstoqueRows();
  resetListCache(cache);
  resetListCache(coreCache);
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
  const idStr = String(id);
  if (cache.data?.estoque) {
    cache.data = {
      ...cache.data,
      estoque: patchRowsById(cache.data.estoque, idStr, patch),
    };
  }
  if (coreCache.data?.estoque) {
    coreCache.data = {
      ...coreCache.data,
      estoque: patchRowsById(coreCache.data.estoque, idStr, patch),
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
  const idStr = String(id);
  if (coreCache.data?.vasilhames) {
    coreCache.data = {
      ...coreCache.data,
      vasilhames: patchRowsById(coreCache.data.vasilhames, idStr, patch),
    };
    coreCache.expiresAt = Date.now() + CACHE_TTL_MS;
  }
  if (!cache.data?.vasilhames) return;
  cache.data = {
    ...cache.data,
    vasilhames: patchRowsById(cache.data.vasilhames, idStr, patch),
  };
  cache.expiresAt = Date.now() + CACHE_TTL_MS;
  queryClientInstance.setQueryData(TRANSBORDO_WORKSPACE_QUERY_KEY, cache.data);
}

function patchRowsById(rows, idStr, patch) {
  return rows.map((row) => (String(row?.id) === idStr ? { ...row, ...patch } : row));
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
