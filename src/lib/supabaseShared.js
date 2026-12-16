/**
 * Cliente Supabase compartilhado (uma única instância GoTrue/Realtime).
 * Evita o warning "Multiple GoTrueClient instances" e 401 intermitentes.
 */
import { createClient } from '@supabase/supabase-js';
import { safeLocalStorage } from '@/lib/safeStorage';
import {
  assertSafeSupabaseRequestUrl,
  getPlatformSupabaseConfig,
} from '@/lib/supabaseConfig';

const platformConfig = getPlatformSupabaseConfig();
const supabaseUrl = platformConfig.ok ? platformConfig.url : '';
const supabaseAnonKey = platformConfig.ok ? platformConfig.anonKey : '';

export const isSupabaseConfigured = platformConfig.ok;
export const supabaseConfigError = platformConfig.error;

/** Injeta dinamicamente x-session-id em todas as chamadas REST do Supabase. */
export function sessionAwareFetch(input, init = {}) {
  assertSafeSupabaseRequestUrl(input);
  const sessionId = safeLocalStorage.getItem('chemctrl_session_id') || '';
  if (!sessionId) return fetch(input, init);
  const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
  if (!headers.has('x-session-id')) {
    headers.set('x-session-id', sessionId);
  }
  return fetch(input, { ...init, headers });
}

/** Cliente único da plataforma — persistSession false (auth própria via x-session-id). */
export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'chemctrl-shared-auth',
      },
      global: {
        fetch: sessionAwareFetch,
      },
      realtime: {
        params: { eventsPerSecond: 10 },
      },
    })
  : null;

export { supabaseUrl, supabaseAnonKey };
