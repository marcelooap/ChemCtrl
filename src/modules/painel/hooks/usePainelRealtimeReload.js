/**
 * usePainelRealtimeReload — sincroniza telas agregadas do hub Painel.
 *
 * Estratégia (sem polling excessivo / sem F5):
 * - Assina tabelas ChemFlow + entidades Ind relevantes à tela.
 * - Debounce + coalescência de refetch silencioso.
 * - Invalida queryCache das entidades Ind antes do reload (evita snapshot TTL).
 * - Poll 30s somente se algum canal estiver degradado (igual useRealtimeEntity).
 * - Reconexão / SUBSCRIBED / foco degradado disparam REFRESH via managers.
 */

import { useEffect, useRef } from 'react';
import { invalidate } from '@industrializacao/lib/queryCache';
import { invalidateEntityTableCache } from '@transbordo/services/entities';
import { invalidateTransbordoWorkspaceCache } from '@transbordo/services/transbordoWorkspace';
import {
  subscribeToTable,
  getRealtimeStatus,
} from '@industrializacao/lib/realtime';
import {
  subscribePainelTable,
  getPainelTableStatus,
  PAINEL_REALTIME_POLL_MS,
} from '@painel/lib/realtime';

const HEALTHY = 'connected';
const WORKSPACE_TABLES = new Set([
  '01_vasilhames',
  '01_transbordos',
  '01_expedicao',
  't_saidas',
  '01_estoque_produtos',
]);

function stableKey(list) {
  return (list || []).slice().sort().join('|');
}

/**
 * @param {{
 *   tables?: string[],
 *   entities?: string[],
 *   onReload: (opts?: { silent?: boolean }) => unknown,
 *   debounceMs?: number,
 *   enabled?: boolean,
 * }} options
 */
export function usePainelRealtimeReload({
  tables = [],
  entities = [],
  onReload,
  debounceMs = 800,
  enabled = true,
} = {}) {
  const onReloadRef = useRef(onReload);
  onReloadRef.current = onReload;

  const tablesKey = stableKey(tables);
  const entitiesKey = stableKey(entities);

  useEffect(() => {
    if (!enabled) return undefined;
    if (!tablesKey && !entitiesKey) return undefined;

    const tableList = tablesKey ? tablesKey.split('|').filter(Boolean) : [];
    const entityList = entitiesKey ? entitiesKey.split('|').filter(Boolean) : [];

    let debounceTimer = null;
    let inFlight = false;
    let queued = false;
    let cancelled = false;
    const pendingSources = new Set();
    // SUBSCRIBED dispara REFRESH em cada canal; nas telas com 5–7 tabelas
    // isso dobrava o fan-out de queries logo após o load inicial.
    const mountedAt = Date.now();
    const SKIP_SUBSCRIBED_MS = 2500;

    const runReload = async () => {
      if (cancelled) return;
      if (inFlight) {
        queued = true;
        return;
      }
      inFlight = true;
      const changedSources = new Set(pendingSources);
      pendingSources.clear();
      try {
        // Invalida apenas as entidades/tabelas afetadas (ou todas em REFRESH global)
        const isGlobalRefresh = changedSources.size === 0 || changedSources.has('*');
        const entitiesToInvalidate = isGlobalRefresh
          ? entityList
          : entityList.filter((e) => changedSources.has(e));
        for (const entityName of entitiesToInvalidate) {
          invalidate(entityName);
        }
        const tablesToInvalidate = isGlobalRefresh
          ? tableList
          : tableList.filter((t) => changedSources.has(t));
        let touchWorkspace = false;
        for (const tableName of tablesToInvalidate) {
          invalidateEntityTableCache(tableName);
          if (WORKSPACE_TABLES.has(tableName)) touchWorkspace = true;
        }
        if (touchWorkspace || (isGlobalRefresh && tableList.some((t) => WORKSPACE_TABLES.has(t)))) {
          invalidateTransbordoWorkspaceCache();
        }
        await onReloadRef.current?.({ silent: true, changedSources });
      } catch (err) {
        console.error('[PainelRealtime] reload:', err);
      } finally {
        inFlight = false;
        if (queued && !cancelled) {
          queued = false;
          schedule(null, '*');
        }
      }
    };

    const schedule = (payload, sourceName = '*') => {
      if (cancelled) return;
      // Ignora REFRESH de 1ª assinatura (ChemFlow: reason=subscribed; Ind: sem reason).
      if (
        payload?.eventType === 'REFRESH' &&
        Date.now() - mountedAt < SKIP_SUBSCRIBED_MS &&
        (payload?.reason === 'subscribed' || payload?.reason == null)
      ) {
        return;
      }
      pendingSources.add(sourceName);
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(runReload, debounceMs);
    };

    const unsubscribers = [
      ...tableList.map((tableName) =>
        subscribePainelTable(tableName, (payload) => schedule(payload, tableName))
      ),
      ...entityList.map((entityName) =>
        subscribeToTable(entityName, (payload) => schedule(payload, entityName))
      ),
    ];

    const pollTimer = setInterval(() => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;

      const tablesOk =
        tableList.length === 0 ||
        tableList.every((t) => getPainelTableStatus(t) === HEALTHY);
      const entitiesOk =
        entityList.length === 0 ||
        entityList.every((e) => getRealtimeStatus(e) === HEALTHY);

      if (tablesOk && entitiesOk) return;

      // Evita poll enquanto ainda está "connecting" na 1ª assinatura.
      const anyHardFail =
        tableList.some((t) => {
          const s = getPainelTableStatus(t);
          return s === 'error' || s === 'disconnected';
        }) ||
        entityList.some((e) => {
          const s = getRealtimeStatus(e);
          return s === 'error' || s === 'disconnected';
        });

      if (!anyHardFail) return;
      schedule();
    }, PAINEL_REALTIME_POLL_MS);

    return () => {
      cancelled = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(pollTimer);
      unsubscribers.forEach((unsub) => {
        try {
          unsub();
        } catch {
          /* ignore */
        }
      });
    };
  }, [enabled, debounceMs, tablesKey, entitiesKey]);
}
