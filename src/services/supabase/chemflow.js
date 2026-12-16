import {
  supabase as sharedSupabase,
  supabaseUrl as sharedUrl,
  supabaseAnonKey as sharedKey,
  sessionAwareFetch,
} from '@/lib/supabaseShared';
import { createClient } from '@supabase/supabase-js';
import {
  getChemflowSupabaseConfig,
  normalizeSupabaseUrl,
} from '@/lib/supabaseConfig';

const chemflowConfig = getChemflowSupabaseConfig();
const chemflowSupabaseUrl = chemflowConfig.ok ? chemflowConfig.url : '';
const chemflowSupabaseAnonKey = chemflowConfig.ok ? chemflowConfig.anonKey : '';

const sameProject =
  chemflowConfig.ok &&
  normalizeSupabaseUrl(chemflowSupabaseUrl) === normalizeSupabaseUrl(sharedUrl) &&
  chemflowSupabaseAnonKey === sharedKey;

export const isChemFlowConfigured = chemflowConfig.ok;

export const CHEMFLOW_CONFIG_ERROR =
  chemflowConfig.error?.message ||
  'ChemFlow: credenciais do Supabase de testes indisponíveis. A main-teste não utiliza o banco de produção.';

/**
 * Se for o mesmo projeto autorizado da plataforma, reutiliza a instância compartilhada.
 * Só cria um segundo cliente quando VITE_CHEMFLOW_* aponta para outro projeto de testes.
 */
export const chemflowSupabase = !isChemFlowConfigured
  ? null
  : sameProject
    ? sharedSupabase
    : createClient(chemflowSupabaseUrl, chemflowSupabaseAnonKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: 'chemflow-auth',
        },
        global: {
          fetch: sessionAwareFetch,
        },
        realtime: {
          params: { eventsPerSecond: 0 },
        },
      });

export { chemflowSupabaseUrl, chemflowSupabaseAnonKey };
