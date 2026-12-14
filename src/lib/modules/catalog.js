/**
 * Catálogo genérico de módulos de aplicativo (shells).
 * Escala para futuros módulos (comercial, logística, etc.) sem ifs espalhados.
 */

export const MODULE_IDS = Object.freeze({
  INDUSTRIALIZACAO: 'industrializacao',
  TRANSBORDO: 'transbordo',
  FILTRACAO: 'filtracao',
});

/** @typedef {{ id: string, route: string, routePrefixes: string[], accent: string, icon: string, titleKey: string, descriptionKey: string }} AppModule */

/** @type {AppModule[]} */
export const APP_MODULES = [
  {
    id: MODULE_IDS.INDUSTRIALIZACAO,
    route: '/',
    routePrefixes: [],
    accent: '#2575D1',
    icon: 'Factory',
    titleKey: 'moduleSelection.modules.industrializacao.title',
    descriptionKey: 'moduleSelection.modules.industrializacao.description',
  },
  {
    id: MODULE_IDS.TRANSBORDO,
    route: '/chemflow',
    routePrefixes: ['/chemflow'],
    accent: '#0D9488',
    icon: 'ArrowRightLeft',
    titleKey: 'moduleSelection.modules.transbordo.title',
    descriptionKey: 'moduleSelection.modules.transbordo.description',
  },
  {
    id: MODULE_IDS.FILTRACAO,
    route: '/filtracao',
    routePrefixes: ['/filtracao'],
    accent: '#EA580C',
    icon: 'Filter',
    titleKey: 'moduleSelection.modules.filtracao.title',
    descriptionKey: 'moduleSelection.modules.filtracao.description',
  },
];

export function getModuleById(moduleId) {
  return APP_MODULES.find((m) => m.id === moduleId) || null;
}

/** Rótulo curto no topo (barra do terminal/clima). */
export function getModuleHeaderLabel(pathname) {
  const mod = getModuleByRoute(pathname);
  if (!mod) return null;
  if (mod.id === MODULE_IDS.TRANSBORDO) return 'Convencional';
  if (mod.id === MODULE_IDS.INDUSTRIALIZACAO) return 'Industrialização';
  if (mod.id === MODULE_IDS.FILTRACAO) return 'Filtração';
  return null;
}

export function getModuleByRoute(pathname) {
  if (!pathname) return null;
  if (pathname === '/' || pathname === '') {
    return getModuleById(MODULE_IDS.INDUSTRIALIZACAO);
  }
  const sorted = [...APP_MODULES]
    .filter((m) => m.routePrefixes.length > 0)
    .sort((a, b) => (b.routePrefixes[0]?.length || 0) - (a.routePrefixes[0]?.length || 0));
  for (const mod of sorted) {
    if (mod.routePrefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
      return mod;
    }
  }
  // Rotas raiz do ChemCtrl (industrialização) — exclui shells de outros módulos
  if (
    !pathname.startsWith('/chemflow')
    && !pathname.startsWith('/filtracao')
    && !pathname.startsWith('/painel')
    && !pathname.startsWith('/selecionar-modulo')
    && !pathname.startsWith('/login')
  ) {
    return getModuleById(MODULE_IDS.INDUSTRIALIZACAO);
  }
  return null;
}
