/**
 * Recupera a aba quando um chunk com hash antigo some após um deploy.
 * O Vite troca os nomes dos arquivos a cada build; a sessão aberta ainda
 * pede o arquivo anterior e o import dinâmico falha.
 */
import { safeSessionStorage } from '@/lib/safeStorage';

export const STALE_MODULE_RELOAD_KEY = 'chemctrl_module_reload';

const STALE_MODULE_STABLE_MS = 8000;

/** Mensagens de falha de import dinâmico variam por navegador. */
export const DYNAMIC_IMPORT_FAILURE =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Loading chunk|Loading CSS chunk|Importing a module script failed|expected a JavaScript(?:-or-Wasm)? module|MIME type of ["']text\/html["']/i;

let recoveryStarted = false;
let installed = false;

export function isDynamicImportFailure(error) {
  const message = error?.message || String(error || '');
  return DYNAMIC_IMPORT_FAILURE.test(message);
}

export function hasAttemptedStaleModuleReload() {
  return safeSessionStorage.getItem(STALE_MODULE_RELOAD_KEY) === '1';
}

export function markStaleModuleReloadAttempt() {
  safeSessionStorage.setItem(STALE_MODULE_RELOAD_KEY, '1');
}

export function clearStaleModuleReloadFlag() {
  safeSessionStorage.removeItem(STALE_MODULE_RELOAD_KEY);
}

/**
 * Limpa caches do PWA e recarrega uma vez, para a aba pegar o index e os
 * chunks do deploy atual.
 */
export async function selfHealStaleCache() {
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
    const regs = (await navigator.serviceWorker?.getRegistrations?.()) || [];
    await Promise.all(regs.map((reg) => reg.unregister().catch(() => {})));
  } catch {
    /* segue para o reload mesmo assim */
  }
  window.location.reload();
}

/**
 * Inicia a recuperação se o erro for de chunk desatualizado.
 * @returns {Promise<boolean>} true quando o reload foi disparado
 */
export async function recoverFromStaleModule(error) {
  if (!isDynamicImportFailure(error)) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (hasAttemptedStaleModuleReload() || recoveryStarted) return false;

  recoveryStarted = true;
  markStaleModuleReloadAttempt();
  await selfHealStaleCache();
  return true;
}

/**
 * Escuta falhas de preload do Vite (imports dinâmicos de rota e de PDF)
 * e recarrega a aba uma única vez.
 */
export function installStaleModuleRecovery() {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  window.addEventListener('vite:preloadError', (event) => {
    const payload = /** @type {Event & { payload?: unknown }} */ (event).payload;
    void recoverFromStaleModule(payload);
  });

  window.addEventListener('unhandledrejection', (event) => {
    if (!isDynamicImportFailure(event?.reason)) return;
    void recoverFromStaleModule(event.reason);
  });

  // Depois que a aba estabiliza, libera uma nova recuperação para o próximo deploy.
  window.setTimeout(() => {
    if (!recoveryStarted) clearStaleModuleReloadFlag();
  }, STALE_MODULE_STABLE_MS);
}
