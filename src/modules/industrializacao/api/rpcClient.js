// Self-contained RPC + session client — does NOT import from supabaseClient.js
// (avoids stale Vite module cache issues during migration)
import { rateLimitedFetch } from '@industrializacao/lib/rateLimitedFetch';
import { classifyRpc } from '@industrializacao/lib/rateLimitConfig';
import { HttpError, parseRetryAfterHeader, parseRetryAfterFromBody } from '@industrializacao/lib/HttpError';
import { safeLocalStorage } from '@/lib/safeStorage';
import { assertPlatformSupabaseConfig, getPlatformSupabaseConfig } from '@/lib/supabaseConfig';

const platformConfig = getPlatformSupabaseConfig();
const supabaseUrl = platformConfig.ok ? platformConfig.url : '';
const supabaseAnonKey = platformConfig.ok ? platformConfig.anonKey : '';
const restUrl = supabaseUrl ? `${supabaseUrl}/rest/v1` : '';

export const getSessionId = () => safeLocalStorage.getItem('chemctrl_session_id') || '';
export const setSessionId = (id) => {
  if (id) safeLocalStorage.setItem('chemctrl_session_id', id);
  else safeLocalStorage.removeItem('chemctrl_session_id');
};
export const clearSessionId = () => safeLocalStorage.removeItem('chemctrl_session_id');

const getHeaders = (extra = {}) => {
  assertPlatformSupabaseConfig();
  const sessionId = getSessionId();
  return {
    'apikey': supabaseAnonKey,
    'Authorization': `Bearer ${supabaseAnonKey}`,
    'Content-Type': 'application/json',
    ...(sessionId ? { 'x-session-id': sessionId } : {}),
    ...extra,
  };
};

export const callRPC = async (functionName, params = {}) => {
  assertPlatformSupabaseConfig();
  const kind = classifyRpc(functionName);
  const resp = await rateLimitedFetch(`${restUrl}/rpc/${functionName}`, {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(params),
  }, { kind, silent429: kind === 'login' });
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new HttpError(resp.status, text || `HTTP ${resp.status}`, {
      retryAfterSec: parseRetryAfterHeader(resp) ?? parseRetryAfterFromBody(text),
      endpoint: functionName,
    });
  }
  const text = await resp.text();
  if (!text) return null;
  try { return JSON.parse(text); } catch { return text; }
};
