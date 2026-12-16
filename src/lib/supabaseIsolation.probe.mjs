/**
 * Probe de isolamento usado pelos testes da FASE 1.
 * Não imprime chaves e não deve alcançar o Supabase de produção.
 */
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
register(pathToFileURL(resolve(root, 'src/lib/supabaseIsolation.loader.mjs')).href);

const requested = [];
globalThis.fetch = async (input) => {
  const url = typeof input === 'string' ? input : input?.url || '';
  requested.push(url);
  return new Response(JSON.stringify({ message: 'stub' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json' },
  });
};

const scenario = process.env.CHEMCTRL_ISOLATION_SCENARIO || 'missing';

function summarizeError(error) {
  return {
    name: error?.name || 'Error',
    code: error?.code || null,
    message: error?.message || String(error),
  };
}

async function capture(fn) {
  try {
    const value = await fn();
    return { ok: true, value };
  } catch (error) {
    return { ok: false, error: summarizeError(error) };
  }
}

const { getPlatformSupabaseConfig, getChemflowSupabaseConfig } = await import('./supabaseConfig.js');
const shared = await import('./supabaseShared.js');
const chemflow = await import('../services/supabase/chemflow.js');
const rpc = await import('../modules/industrializacao/api/rpcClient.js');
const storage = await import('../modules/industrializacao/api/storage.js');
const publicApi = await import('../modules/industrializacao/api/publicApi.js');
const realtime = await import('../modules/industrializacao/lib/realtime.js');

const platform = getPlatformSupabaseConfig();
const chemflowConfig = getChemflowSupabaseConfig();

const results = {
  scenario,
  platformOk: platform.ok,
  platformCode: platform.error?.code || null,
  platformUrl: platform.url,
  chemflowOk: chemflowConfig.ok,
  chemflowCode: chemflowConfig.error?.code || null,
  sharedConfigured: shared.isSupabaseConfigured,
  sharedClient: Boolean(shared.supabase),
  sharedUrl: shared.supabaseUrl,
  chemflowConfigured: chemflow.isChemFlowConfigured,
  chemflowClient: Boolean(chemflow.chemflowSupabase),
  chemflowUrl: chemflow.chemflowSupabaseUrl,
  rpc: await capture(() => rpc.callRPC('login_user', { p_username: 'probe', p_password: 'probe' })),
  storage: await capture(() => storage.getSignedFileUrl('documentos-tecnicos/manual/guia-uso-chemctrl.pdf')),
  publicQuery: await capture(() => publicApi.fetchPublicLotInfo('probe-token')),
  publicStorage: await capture(() => publicApi.fetchPublicSdsSignedUrl('probe-token')),
};

realtime.subscribeToTable('Production', () => {});
results.realtimeStatus = realtime.getRealtimeStatus?.('Production') || null;
results.requestedHosts = requested.map((url) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
});
results.requestedCount = requested.length;

process.stdout.write(JSON.stringify(results));
process.exit(0);
