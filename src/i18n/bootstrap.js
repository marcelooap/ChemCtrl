import { initI18n } from '@/i18n';

/**
 * Inicia o carregamento do idioma assim que este módulo é avaliado.
 * `main.jsx` o importa ANTES de `App`, então o download do JSON de tradução
 * corre em paralelo com a avaliação do restante do bundle de entrada, em vez
 * de começar só depois dela. A 1ª renderização continua aguardando esta promise
 * (sem flash de chaves de tradução).
 */
export const i18nReady = initI18n();
