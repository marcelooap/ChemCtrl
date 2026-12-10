import { base44 } from "@industrializacao/api/base44Client";
import { callRPC } from "@industrializacao/api/rpcClient";
import { ensureClienteByNome } from "@transbordo/lib/ensureCliente";
import { listTankas } from "@transbordo/lib/cadastroTankaCentral";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PAGE_SIZE = 1000;
const FALLBACK_MAX_PAGES = 3;
const CACHE_TTL_MS = 10 * 60 * 1000;

/** Fontes principais de nomes de clientes da Industrialização (fallback se RPC não existir). */
const IND_CLIENT_FALLBACK_SOURCES = [
  ["Recipe", "client"],
  ["RawMaterialStock", "client"],
  ["Order", "client"],
  ["Production", "client"],
];

let cachedClients = null;
let cachedAt = 0;
let inFlightPromise = null;
let rpcUnavailable = false;

function isUuid(value) {
  return UUID_RE.test(String(value || ""));
}

async function collectColumn(entity, column) {
  const names = [];
  let previousFirstId = null;
  for (let page = 0; page < FALLBACK_MAX_PAGES; page += 1) {
    const rows = await entity.list("-created_date", PAGE_SIZE, {
      select: `id,${column}`,
      offset: page * PAGE_SIZE,
    });
    const list = Array.isArray(rows) ? rows : [];
    if (list.length === 0) break;
    const firstId = list[0]?.id ?? null;
    if (page > 0 && firstId && firstId === previousFirstId) break;
    previousFirstId = firstId;
    for (const row of list) {
      if (row?.[column]) names.push(row[column]);
    }
    if (list.length < PAGE_SIZE) break;
  }
  return names;
}

export function invalidateIndClientNamesCache() {
  cachedClients = null;
  cachedAt = 0;
}

/**
 * Nomes de cliente usados no módulo Industrialização.
 * Prioriza RPC `get_distinct_ind_clients` (1 query agregada no PostgreSQL) com
 * cache de 10 min e deduplicação em voo; cai em fallback enxuto se a RPC não existir.
 */
export async function listNomesClientesIndustrializacao({ force = false } = {}) {
  const now = Date.now();
  if (!force && cachedClients && now - cachedAt < CACHE_TTL_MS) {
    return cachedClients;
  }
  if (!force && inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    if (!rpcUnavailable) {
      try {
        const rpcData = await callRPC("get_distinct_ind_clients", {});
        if (Array.isArray(rpcData)) {
          const unique = [
            ...new Set(
              rpcData
                .map((row) =>
                  typeof row === "string"
                    ? row
                    : row?.cliente_nome || row?.client || row?.nome || ""
                )
                .map((v) => String(v || "").trim())
                .filter(Boolean)
            ),
          ];
          cachedClients = unique;
          cachedAt = Date.now();
          return unique;
        }
      } catch (err) {
        const msg = String(err?.message || "");
        if (
          err?.status === 404 ||
          msg.includes("PGRST202") ||
          msg.includes("Could not find the function")
        ) {
          rpcUnavailable = true;
        }
      }
    }

    const [lists, tankas] = await Promise.all([
      Promise.all(
        IND_CLIENT_FALLBACK_SOURCES.map(async ([entityName, column]) => {
          const entity = base44.entities?.[entityName];
          if (!entity?.list) return [];
          try {
            return await collectColumn(entity, column);
          } catch (err) {
            console.warn(
              `[saidaClientes] Falha ao ler ${entityName}.${column}:`,
              err?.message || err
            );
            return [];
          }
        })
      ),
      listTankas({ select: "id, cliente_nome" })
        .then((rows) =>
          (rows || []).map((t) => t.cliente_nome).filter(Boolean)
        )
        .catch((err) => {
          console.warn(
            "[saidaClientes] Falha ao ler cadastro_tanka.cliente_nome:",
            err?.message || err
          );
          return [];
        }),
    ]);

    const unique = [
      ...new Set(
        [...lists.flat(), ...tankas]
          .map((v) => String(v || "").trim())
          .filter(Boolean)
      ),
    ];
    cachedClients = unique;
    cachedAt = Date.now();
    return unique;
  })().finally(() => {
    inFlightPromise = null;
  });

  return inFlightPromise;
}

/**
 * Cliente só da Industrialização entra na lista com id temporário.
 * Na gravação, reutiliza ou cria o registro em `t_clientes` para respeitar a FK.
 */
export async function persistClienteSelecionado(clienteId, clienteNome) {
  const nome = String(clienteNome || "").trim();
  if (isUuid(clienteId)) return { id: clienteId, nome };
  const ensured = await ensureClienteByNome(nome);
  if (!ensured?.id) return { id: null, nome };
  invalidateIndClientNamesCache();
  return { id: ensured.id, nome: ensured.nome || nome };
}
