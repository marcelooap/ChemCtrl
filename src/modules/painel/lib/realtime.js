/**
 * Supabase Realtime — tabelas ChemFlow usadas pelo hub Painel.
 *
 * Espelha o gerenciador da Industrialização (canal compartilhado, reconexão,
 * refresh em foco quando degradado), mas usa o cliente ChemFlow/shared e
 * assina só as tabelas pedidas pela tela — sem RealtimeProvider global.
 */

import {
  chemflowSupabase,
  isChemFlowConfigured,
} from '@/services/supabase/chemflow';

const tableCallbacks = new Map(); // tableName → Set<fn>
const tableChannels = new Map();
const tableStatus = new Map();
const reconnectTimers = new Map();
const lastRefreshAt = new Map();

const RECONNECT_DELAY_MS = 2000;
const STALE_REFRESH_MS = 60_000;
let lastFocusRefreshAt = 0;

function safeExecute(callback) {
  try {
    callback();
  } catch {
    /* handler isolado — não derruba o canal */
  }
}

function dispatch(tableName, payload) {
  const callbacks = tableCallbacks.get(tableName);
  if (!callbacks) return;
  callbacks.forEach((cb) => safeExecute(() => cb(payload)));
}

function createChannel(tableName) {
  if (!isChemFlowConfigured || !chemflowSupabase) {
    tableStatus.set(tableName, 'error');
    return;
  }

  tableStatus.set(tableName, 'connecting');

  const channel = chemflowSupabase
    .channel(`painel-rt-${tableName}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: tableName },
      (payload) => {
        lastRefreshAt.set(tableName, Date.now());
        dispatch(tableName, {
          eventType: payload?.eventType,
          new: payload?.new || null,
          old: payload?.old || null,
        });
      }
    )
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        tableStatus.set(tableName, 'connected');
        const timer = reconnectTimers.get(tableName);
        if (timer) {
          clearTimeout(timer);
          reconnectTimers.delete(tableName);
        }
        lastRefreshAt.set(tableName, Date.now());
        // Reconexão / primeira assinatura: força refetch nas telas.
        dispatch(tableName, { eventType: 'REFRESH', reason: 'subscribed' });
        return;
      }

      if (
        status === 'CHANNEL_ERROR' ||
        status === 'TIMED_OUT' ||
        status === 'CLOSED'
      ) {
        tableStatus.set(tableName, 'error');
        scheduleReconnect(tableName);
      }
    });

  tableChannels.set(tableName, channel);
}

function scheduleReconnect(tableName) {
  if (reconnectTimers.has(tableName)) return;

  const timer = setTimeout(() => {
    reconnectTimers.delete(tableName);
    const old = tableChannels.get(tableName);
    if (old) {
      safeExecute(() => chemflowSupabase?.removeChannel(old));
    }
    tableChannels.delete(tableName);

    const subscribers = tableCallbacks.get(tableName);
    if (subscribers && subscribers.size > 0) {
      createChannel(tableName);
    }
  }, RECONNECT_DELAY_MS);

  reconnectTimers.set(tableName, timer);
}

function shouldRefreshTable(tableName) {
  const status = tableStatus.get(tableName);
  if (status === 'error' || status === 'disconnected') return true;
  const last = lastRefreshAt.get(tableName) || 0;
  return Date.now() - last > STALE_REFRESH_MS;
}

function refreshVisibleTables(reason) {
  const now = Date.now();
  if (now - lastFocusRefreshAt < 1500) return;
  lastFocusRefreshAt = now;

  tableStatus.forEach((status, tableName) => {
    if (status === 'error' || status === 'disconnected') {
      scheduleReconnect(tableName);
    }
    if (!shouldRefreshTable(tableName)) return;
    lastRefreshAt.set(tableName, now);
    dispatch(tableName, { eventType: 'REFRESH', reason: reason || 'visibility' });
  });
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      refreshVisibleTables('visibilitychange');
    }
  });
  window.addEventListener('focus', () => {
    if (document.visibilityState !== 'visible') return;
    refreshVisibleTables('focus');
  });
}

export function getPainelTableStatus(tableName) {
  return tableStatus.get(tableName) || 'disconnected';
}

/**
 * Assina postgres_changes de uma tabela ChemFlow (canal compartilhado).
 * @returns {() => void}
 */
export function subscribePainelTable(tableName, callback) {
  if (!tableName || typeof callback !== 'function') return () => {};

  if (!tableCallbacks.has(tableName)) {
    tableCallbacks.set(tableName, new Set());
  }
  tableCallbacks.get(tableName).add(callback);

  if (!tableChannels.has(tableName)) {
    createChannel(tableName);
  }

  return () => {
    const callbacks = tableCallbacks.get(tableName);
    if (!callbacks) return;
    callbacks.delete(callback);
    if (callbacks.size > 0) return;

    tableCallbacks.delete(tableName);
    const channel = tableChannels.get(tableName);
    if (channel) {
      safeExecute(() => chemflowSupabase?.removeChannel(channel));
    }
    tableChannels.delete(tableName);
    tableStatus.delete(tableName);
    const timer = reconnectTimers.get(tableName);
    if (timer) {
      clearTimeout(timer);
      reconnectTimers.delete(tableName);
    }
  };
}

export const PAINEL_REALTIME_POLL_MS = 30_000;
