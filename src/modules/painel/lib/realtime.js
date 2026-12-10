/**
 * Supabase Realtime — tabelas ChemFlow usadas pelo hub Painel e badges.
 *
 * Arquitetura:
 * - Um único canal compartilhado por tabela sobre o cliente chemflowSupabase.
 * - Reconexão com backoff exponencial + jitter e guarda contra evento CLOSED assíncrono.
 * - Refresh em foco/visibilidade SOMENTE quando o canal estiver degradado (error/disconnected).
 */

import {
  chemflowSupabase,
  isChemFlowConfigured,
} from '@/services/supabase/chemflow';

const tableCallbacks = new Map();     // tableName → Set<fn>
const tableChannels = new Map();      // tableName → RealtimeChannel
const tableStatus = new Map();        // tableName → 'connecting'|'connected'|'error'|'disconnected'
const reconnectTimers = new Map();    // tableName → timeoutId
const reconnectAttempts = new Map();  // tableName → number
const lastRefreshAt = new Map();      // tableName → timestamp

const BASE_RECONNECT_MS = 2000;
const MAX_RECONNECT_MS = 30000;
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
      // Guarda contra evento assíncrono (CLOSED) de canal já substituído ou desmontado.
      if (tableChannels.get(tableName) !== channel) {
        return;
      }

      if (status === 'SUBSCRIBED') {
        tableStatus.set(tableName, 'connected');
        reconnectAttempts.delete(tableName);
        const timer = reconnectTimers.get(tableName);
        if (timer) {
          clearTimeout(timer);
          reconnectTimers.delete(tableName);
        }
        lastRefreshAt.set(tableName, Date.now());
        dispatch(tableName, { eventType: 'REFRESH', reason: 'subscribed' });
        return;
      }

      if (
        status === 'CHANNEL_ERROR' ||
        status === 'TIMED_OUT' ||
        status === 'CLOSED'
      ) {
        const subs = tableCallbacks.get(tableName);
        if (!subs || subs.size === 0) {
          tableStatus.delete(tableName);
          return;
        }
        tableStatus.set(tableName, 'error');
        scheduleReconnect(tableName);
      }
    });

  tableChannels.set(tableName, channel);
}

function scheduleReconnect(tableName) {
  if (reconnectTimers.has(tableName)) return;

  const attempt = reconnectAttempts.get(tableName) || 0;
  reconnectAttempts.set(tableName, attempt + 1);
  const expDelay = Math.min(MAX_RECONNECT_MS, BASE_RECONNECT_MS * 2 ** Math.min(attempt, 4));
  const jitter = Math.floor(Math.random() * 600);

  const timer = setTimeout(() => {
    reconnectTimers.delete(tableName);
    const old = tableChannels.get(tableName);
    tableChannels.delete(tableName);
    if (old) {
      safeExecute(() => chemflowSupabase?.removeChannel(old));
    }

    const subscribers = tableCallbacks.get(tableName);
    if (subscribers && subscribers.size > 0) {
      createChannel(tableName);
    } else {
      tableStatus.delete(tableName);
      reconnectAttempts.delete(tableName);
    }
  }, expDelay + jitter);

  reconnectTimers.set(tableName, timer);
}

function refreshVisibleTables(reason) {
  const now = Date.now();
  if (now - lastFocusRefreshAt < 2000) return;
  lastFocusRefreshAt = now;

  tableStatus.forEach((status, tableName) => {
    // Canal conectado não dispara refetch em massa ao voltar à aba.
    if (status !== 'error' && status !== 'disconnected') return;
    scheduleReconnect(tableName);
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
    tableChannels.delete(tableName);
    tableStatus.delete(tableName);
    reconnectAttempts.delete(tableName);
    if (channel) {
      safeExecute(() => chemflowSupabase?.removeChannel(channel));
    }
    const timer = reconnectTimers.get(tableName);
    if (timer) {
      clearTimeout(timer);
      reconnectTimers.delete(tableName);
    }
  };
}

export const PAINEL_REALTIME_POLL_MS = 30_000;
