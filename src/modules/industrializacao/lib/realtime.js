/**
 * Supabase Realtime subscription manager — ChemCtrl
 *
 * Arquitetura:
 * - Reutiliza o cliente Supabase compartilhado (WebSocket único por usuário).
 * - Um único canal por tabela compartilhado entre componentes (sob demanda).
 * - Reconexão com backoff exponencial + jitter e guarda contra evento CLOSED assíncrono.
 * - Refresh em foco/visibilidade SOMENTE quando o canal estiver degradado (error/disconnected).
 * - Mapeamento lógico → físico para getRealtimeStatus consistente com fallbacks.
 */

import { createClient } from '@supabase/supabase-js';
import {
  supabase as sharedSupabase,
  isSupabaseConfigured as isSharedSupabaseConfigured,
} from '@/lib/supabaseShared';
import {
  supabaseUrl,
  supabaseAnonKey,
  entityTableMap,
  getEntityTableName,
} from '@industrializacao/api/supabaseClient';
import { getSessionId } from '@industrializacao/api/rpcClient';
import { normalizeMateriaPrimaRealtimePayload } from '@transbordo/services/estoqueProdutos';
import {
  normalizeContainerRealtimePayload,
  normalizeContainerOriginRealtimePayload,
} from '@shared/services/vasilhames';
import {
  normalizeTransferRealtimePayload,
  normalizeExpedicaoRealtimePayload,
} from '@shared/services/transbordos';

/** Normalizadores por entidade — raw postgres_changes → shape da API da tela. */
const ENTITY_REALTIME_NORMALIZERS = {
  RawMaterialStock: normalizeMateriaPrimaRealtimePayload,
  Container: normalizeContainerRealtimePayload,
  ContainerOrigin: normalizeContainerOriginRealtimePayload,
  Transfer: normalizeTransferRealtimePayload,
  Expedicao: normalizeExpedicaoRealtimePayload,
};

function safeExecute(callback) {
  try {
    callback();
  } catch (_err) {
    // Isola falhas de callback local para não derrubar o canal Realtime.
  }
}

// ─────────────────────────────────────────────
// Singleton Supabase Realtime Client (WebSocket único)
// ─────────────────────────────────────────────

let fallbackWS = null;

function getSupabase() {
  if (isSharedSupabaseConfigured && sharedSupabase) {
    return sharedSupabase;
  }
  if (!isSharedSupabaseConfigured || !supabaseUrl || !supabaseAnonKey) {
    return null;
  }
  if (fallbackWS) {
    return fallbackWS;
  }
  const sessionId = getSessionId();
  fallbackWS = createClient(supabaseUrl, supabaseAnonKey, {
    realtime: {
      params: { eventsPerSecond: 10 },
      timeout: 30000,
    },
    auth: { persistSession: false },
    global: {
      headers: sessionId ? { 'x-session-id': sessionId } : {},
    },
  });
  return fallbackWS;
}

// ─────────────────────────────────────────────
// Estados internos
// ─────────────────────────────────────────────

const tableCallbacks = new Map();       // tableName → Set<fn>
const tableChannels = new Map();        // tableName → RealtimeChannel
const tableStatus = new Map();          // tableName → 'connecting'|'connected'|'error'|'disconnected'
const reconnectTimers = new Map();      // tableName → timeoutId
const reconnectAttempts = new Map();    // tableName → number
const lastRefreshAt = new Map();        // tableName → timestamp
const entityPhysicalTable = new Map();  // entityName → physicalTableName

const BASE_RECONNECT_MS = 2000;
const MAX_RECONNECT_MS = 30000;
let lastFocusRefreshAt = 0;

// ─────────────────────────────────────────────
// Reset client (login/logout)
// ─────────────────────────────────────────────

export function resetRealtimeClient() {
  const client = (isSharedSupabaseConfigured && sharedSupabase) || fallbackWS;
  tableChannels.forEach((channel) => {
    safeExecute(() => {
      client?.removeChannel(channel);
    });
  });

  tableCallbacks.clear();
  tableChannels.clear();
  tableStatus.clear();
  lastRefreshAt.clear();
  reconnectAttempts.clear();

  reconnectTimers.forEach((timer) => {
    clearTimeout(timer);
  });
  reconnectTimers.clear();

  fallbackWS = null;
}

// ─────────────────────────────────────────────
// Status
// ─────────────────────────────────────────────

export function getRealtimeStatus(entityName) {
  const tableName = entityPhysicalTable.get(entityName) || entityTableMap[entityName];
  return tableName ? (tableStatus.get(tableName) || 'disconnected') : 'disconnected';
}

/** Retorna apenas os canais atualmente ativos (evita monitorar 18 canais ociosos). */
export function getActiveRealtimeStatuses() {
  const result = {};
  tableStatus.forEach((status, tableName) => {
    result[tableName] = status;
  });
  return result;
}

export function isAllConnected() {
  if (tableStatus.size === 0) return false;
  for (const status of tableStatus.values()) {
    if (status !== 'connected') return false;
  }
  return true;
}

// ─────────────────────────────────────────────
// Payload handling
// ─────────────────────────────────────────────

function dispatchToCallbacks(tableName, payload) {
  const callbacks = tableCallbacks.get(tableName);
  if (!callbacks) return;
  callbacks.forEach((callback) => {
    safeExecute(() => {
      callback(payload);
    });
  });
}

function normalizePayload(payload) {
  const { eventType, new: newRecord, old: oldRecord } = payload;

  if (
    eventType === 'INSERT' &&
    (!newRecord || Object.keys(newRecord).length <= 1)
  ) {
    return { eventType: 'REFRESH' };
  }

  if (
    eventType === 'UPDATE' &&
    (!newRecord || Object.keys(newRecord).length <= 1)
  ) {
    return { eventType: 'REFRESH' };
  }

  if (eventType === 'DELETE' && (!oldRecord || !oldRecord.id)) {
    return { eventType: 'REFRESH' };
  }

  return { eventType, new: newRecord, old: oldRecord };
}

// ─────────────────────────────────────────────
// Channel creation
// ─────────────────────────────────────────────

function createChannel(tableName) {
  const supabase = getSupabase();
  if (!supabase) {
    tableStatus.set(tableName, 'error');
    return;
  }
  tableStatus.set(tableName, 'connecting');

  const channel = supabase
    .channel(`chemctrl-${tableName}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: tableName },
      (payload) => {
        lastRefreshAt.set(tableName, Date.now());
        dispatchToCallbacks(tableName, normalizePayload(payload));
      }
    )
    .subscribe((status) => {
      // Guarda contra evento assíncrono (ex.: CLOSED) de canal já substituído ou desmontado.
      if (tableChannels.get(tableName) !== channel) {
        return;
      }

      if (status === 'SUBSCRIBED') {
        tableStatus.set(tableName, 'connected');
        reconnectAttempts.delete(tableName);
        lastRefreshAt.set(tableName, Date.now());

        const timer = reconnectTimers.get(tableName);
        if (timer) {
          clearTimeout(timer);
          reconnectTimers.delete(tableName);
        }

        dispatchToCallbacks(tableName, {
          eventType: 'REFRESH',
          reason: 'subscribed',
        });
        return;
      }

      if (
        status === 'CHANNEL_ERROR' ||
        status === 'TIMED_OUT' ||
        status === 'CLOSED'
      ) {
        // Se não há mais inscritos, apenas descarta sem recriar entrada zumbi.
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

// ─────────────────────────────────────────────
// Reconnect com backoff exponencial + jitter
// ─────────────────────────────────────────────

function scheduleReconnect(tableName) {
  if (reconnectTimers.has(tableName)) return;

  const attempt = reconnectAttempts.get(tableName) || 0;
  reconnectAttempts.set(tableName, attempt + 1);
  const expDelay = Math.min(MAX_RECONNECT_MS, BASE_RECONNECT_MS * 2 ** Math.min(attempt, 4));
  const jitter = Math.floor(Math.random() * 600);

  const timer = setTimeout(() => {
    reconnectTimers.delete(tableName);

    const oldChannel = tableChannels.get(tableName);
    tableChannels.delete(tableName);
    if (oldChannel) {
      safeExecute(() => {
        getSupabase().removeChannel(oldChannel);
      });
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

// ─────────────────────────────────────────────
// Visibility refresh (somente quando canal estiver degradado)
// ─────────────────────────────────────────────

function refreshVisibleTables({ reason } = {}) {
  const now = Date.now();
  if (now - lastFocusRefreshAt < 2000) return;
  lastFocusRefreshAt = now;

  tableStatus.forEach((status, tableName) => {
    // Canal saudável recebe eventos em tempo real — não dispara refetch em massa na troca de aba.
    if (status !== 'error' && status !== 'disconnected') return;
    scheduleReconnect(tableName);
    lastRefreshAt.set(tableName, now);
    dispatchToCallbacks(tableName, {
      eventType: 'REFRESH',
      reason: reason || 'visibility',
    });
  });
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      refreshVisibleTables({ reason: 'visibilitychange' });
    }
  });

  window.addEventListener('focus', () => {
    if (document.visibilityState !== 'visible') return;
    refreshVisibleTables({ reason: 'focus' });
  });
}

// ─────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────

export function subscribeToTable(entityName, callback) {
  let cancelled = false;
  let activeTableName = null;

  const normalize = ENTITY_REALTIME_NORMALIZERS[entityName];
  const entityCallback = normalize
    ? (payload) => {
        const next = normalize(payload);
        if (!next) return;
        callback(next);
      }
    : callback;

  const detach = (tableName) => {
    if (!tableName) return;
    const callbacks = tableCallbacks.get(tableName);
    if (!callbacks) return;
    callbacks.delete(entityCallback);
    if (callbacks.size === 0) {
      tableCallbacks.delete(tableName);
      const channel = tableChannels.get(tableName);
      // Remove do mapa ANTES de chamar removeChannel para ignorar CLOSED assíncrono
      tableChannels.delete(tableName);
      tableStatus.delete(tableName);
      reconnectAttempts.delete(tableName);
      if (channel) {
        safeExecute(() => {
          getSupabase().removeChannel(channel);
        });
      }
      const timer = reconnectTimers.get(tableName);
      if (timer) {
        clearTimeout(timer);
        reconnectTimers.delete(tableName);
      }
    }
  };

  const attach = (tableName) => {
    if (cancelled || !tableName) return;
    activeTableName = tableName;
    entityPhysicalTable.set(entityName, tableName);
    if (!tableCallbacks.has(tableName)) {
      tableCallbacks.set(tableName, new Set());
    }
    tableCallbacks.get(tableName).add(entityCallback);
    if (!tableChannels.has(tableName)) {
      createChannel(tableName);
    }
  };

  getEntityTableName(entityName)
    .then(attach)
    .catch(() => {
      attach(entityTableMap[entityName]);
    });

  return () => {
    cancelled = true;
    detach(activeTableName);
  };
}

export function subscribeAllTables(onChangeCallback) {
  const skipRealtime = new Set(['Perfil', 'PerfilPermissao', 'Tank', 'QualityAnalysis']);

  const unsubscribers = Object.keys(entityTableMap)
    .filter((entityName) => !skipRealtime.has(entityName))
    .map((entityName) =>
      subscribeToTable(entityName, (payload) => {
        if (onChangeCallback) {
          onChangeCallback(entityName, payload);
        }
      })
    );

  return () => {
    unsubscribers.forEach((unsubscribe) => unsubscribe());
  };
}
