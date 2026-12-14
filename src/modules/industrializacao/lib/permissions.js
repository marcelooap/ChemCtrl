import i18n from '@/i18n';
import { ROLE_KEYS } from '@/i18n/domainMaps';
import {
  APP_MODULE_IDS,
  getDefaultRouteFromPermissions,
  getKeysForAppModule,
  getLegacyPermissionsForUser,
  getScreenViewKeys,
  getSectionKeyForPath,
  getViewPermissionForPath,
  MODULE_ACCESS_KEYS,
  permissionKey,
  RBAC_ADMIN_SLUG,
  SECTION_ACCESS_KEYS,
} from '@industrializacao/lib/rbac/permissionCatalog';

function normalizeNivel(user) {
  return (user?.nivel || user?.nivel_acesso || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function resolvePermissions(user) {
  if (!user) return [];
  const base = Array.isArray(user.permissions) && user.permissions.length > 0
    ? user.permissions
    : getLegacyPermissionsForUser(user);
  return augmentFiltracaoPermissions(
    augmentTransbordoPermissions(
      augmentConfiguracaoPermissions(
        augmentProgrammingPermissions(
          augmentLogisticaPermissions(augmentQualityAnalysesPermissions(base))
        )
      ),
      user
    ),
    user
  );
}

/**
 * Bridge: usuários com acesso ao módulo Transbordo (`module.transbordo` ou
 * `user.modules` contendo `transbordo`) mas sem nenhuma chave granular `tb_*`
 * no snapshot da sessão/perfil recebem as permissões do catálogo do Transbordo
 * (respeitando perfis de visualização). Quando já existe qualquer chave `tb_*`,
 * respeita exatamente a configuração granular do usuário.
 */
export function augmentTransbordoPermissions(permissions, user) {
  const set = new Set(permissions || []);
  const transbordoKeys = getKeysForAppModule(APP_MODULE_IDS.TRANSBORDO);
  const transbordoScreenKeys = transbordoKeys.filter((k) => k !== MODULE_ACCESS_KEYS.transbordo);

  if (transbordoScreenKeys.some((k) => set.has(k))) {
    return Array.from(set);
  }

  const userModules = Array.isArray(user?.modules) ? user.modules : [];
  const hasTransbordoModule =
    set.has(MODULE_ACCESS_KEYS.transbordo) ||
    userModules.includes(APP_MODULE_IDS.TRANSBORDO) ||
    (user && user.tipo !== 'externo' && user.modules == null && isAdminUser(user));

  if (!hasTransbordoModule) return Array.from(set);

  const keysToGrant =
    normalizeNivel(user) === 'visualizacao'
      ? [MODULE_ACCESS_KEYS.transbordo, ...getScreenViewKeys(APP_MODULE_IDS.TRANSBORDO)]
      : transbordoKeys;

  for (const key of keysToGrant) {
    set.add(key);
  }
  return Array.from(set);
}

/**
 * Bridge: usuários com acesso ao módulo Filtração (`module.filtracao` ou
 * `user.modules` contendo `filtracao`) mas sem chave granular `tb_filtracao.*`
 * recebem as permissões do catálogo da Filtração.
 */
export function augmentFiltracaoPermissions(permissions, user) {
  const set = new Set(permissions || []);
  const filtracaoKeys = getKeysForAppModule(APP_MODULE_IDS.FILTRACAO);
  const filtracaoScreenKeys = filtracaoKeys.filter((k) => k !== MODULE_ACCESS_KEYS.filtracao);

  const userModules = Array.isArray(user?.modules) ? user.modules : [];
  // Compat: sessão/RPC antigo pode listar só `transbordo` após o split do módulo.
  const hasFiltracaoModule =
    set.has(MODULE_ACCESS_KEYS.filtracao) ||
    userModules.includes(APP_MODULE_IDS.FILTRACAO) ||
    userModules.includes(APP_MODULE_IDS.TRANSBORDO) ||
    (user && user.tipo !== 'externo' && user.modules == null && isAdminUser(user));

  if (!filtracaoScreenKeys.some((k) => set.has(k)) && hasFiltracaoModule) {
    const keysToGrant =
      normalizeNivel(user) === 'visualizacao'
        ? [MODULE_ACCESS_KEYS.filtracao, ...getScreenViewKeys(APP_MODULE_IDS.FILTRACAO)]
        : filtracaoKeys;

    for (const key of keysToGrant) {
      set.add(key);
    }
  }

  // Home/Insumos herdam o acesso operacional de Filtração (telas do mesmo módulo).
  if (set.has('tb_filtracao.view')) set.add('tb_filtracao_home.view');
  for (const action of ['view', 'create', 'edit', 'delete']) {
    if (set.has(`tb_filtracao.${action}`)) set.add(`tb_insumos.${action}`);
  }

  return Array.from(set);
}

/** Bridge: Programação herda o acesso de Pedidos até os perfis serem re-semeados. */
export function augmentProgrammingPermissions(permissions) {
  const set = new Set(permissions || []);
  if (set.has('orders.view')) set.add('programming.view');
  if (set.has('orders.create')) set.add('programming.create');
  if (set.has('orders.edit')) set.add('programming.edit');
  if (set.has('orders.delete')) set.add('programming.delete');
  return Array.from(set);
}

/** Bridge: Lista de Ensaios inherits Cadastro CQ access until profiles are re-seeded. */
export function augmentQualityAnalysesPermissions(permissions) {
  const set = new Set(permissions || []);
  if (set.has('quality_tests.view')) set.add('quality_analyses.view');
  if (set.has('quality_tests.register_test') || set.has('quality_tests.edit')) {
    set.add('quality_analyses.create');
    set.add('quality_analyses.edit');
  }
  if (set.has('quality_tests.delete')) set.add('quality_analyses.delete');
  return Array.from(set);
}

/** Bridge: subitens de Logística herdam o acesso antigo da tela única. */
export function augmentLogisticaPermissions(permissions) {
  const set = new Set(permissions || []);
  if (set.has('painel_logistica.view')) {
    set.add('painel_logistica_agendamentos.view');
    set.add('painel_logistica_carregamentos.view');
    set.add('painel_logistica_recebimento.view');
    set.add('painel_logistica_recebimento.create');
    set.add(SECTION_ACCESS_KEYS.logistica);
  }
  return Array.from(set);
}

/**
 * Bridge: hub Configuração + novos cadastros herdam acesso de qualquer tela
 * já liberada no grupo (perfis antigos sem as chaves novas).
 */
export function augmentConfiguracaoPermissions(permissions) {
  const set = new Set(permissions || []);
  const configViews = [
    'painel_config_operadores.view',
    'painel_config_etiquetas.view',
    'painel_config_checklist_expedicao.view',
    'painel_config_destino_carregamentos.view',
    'painel_config_justificativas_atraso.view',
    'painel_config_misturadores.view',
  ];
  const hasAnyConfig = configViews.some((k) => set.has(k));
  if (hasAnyConfig || set.has(SECTION_ACCESS_KEYS.configuracao)) {
    set.add('painel_configuracao.view');
  }
  // Novos cadastros: quem já editava checklist/operadores no grupo recebe acesso.
  if (
    set.has('painel_config_operadores.view') ||
    set.has('painel_config_checklist_expedicao.view') ||
    set.has(SECTION_ACCESS_KEYS.configuracao)
  ) {
    set.add('painel_config_destino_carregamentos.view');
    set.add('painel_config_destino_carregamentos.create');
    set.add('painel_config_destino_carregamentos.edit');
    set.add('painel_config_destino_carregamentos.delete');
    set.add('painel_config_justificativas_atraso.view');
    set.add('painel_config_justificativas_atraso.create');
    set.add('painel_config_justificativas_atraso.edit');
    set.add('painel_config_justificativas_atraso.delete');
    set.add('painel_config_misturadores.view');
    set.add('painel_config_misturadores.create');
    set.add('painel_config_misturadores.edit');
    set.add('painel_config_misturadores.delete');
  }
  return Array.from(set);
}

export function hasPermission(user, key) {
  return resolvePermissions(user).includes(key);
}

export function canAccessRoute(user, path) {
  if (!user) return false;
  if (
    path === '/acesso-negado'
    || path.startsWith('/acesso-negado')
    || path === '/chemflow/acesso-negado'
    || path.endsWith('/acesso-negado')
  ) {
    return true;
  }
  // Portal do cliente externo: consulta, sem entrada no catálogo de permissões internas.
  if (path === '/clientes/entradas' || path === '/clientes/filtracao') {
    return user.tipo === 'externo';
  }
  if (
    (path === '/painel/home' || path === '/painel' || path === '/painel/')
    && user.tipo !== 'externo'
  ) {
    return true;
  }
  const viewKey = getViewPermissionForPath(path);
  if (!viewKey) {
    return false;
  }
  if (!hasPermission(user, viewKey)) return false;

  // Exige chave de seção quando a página pertence a um grupo da sidebar.
  // Pré-requisito: migration_section_permissions.sql aplicada e sessões sincronizadas.
  const sectionKey = getSectionKeyForPath(path);
  if (sectionKey && !hasPermission(user, sectionKey)) {
    return false;
  }

  return true;
}

/** Verifica se o usuário tem acesso a uma seção (grupo da sidebar). */
export function hasSectionAccess(user, sectionKey) {
  if (!sectionKey) return true;
  return hasPermission(user, sectionKey);
}

export function hasModuleAccess(user, appModuleId) {
  const key = MODULE_ACCESS_KEYS[appModuleId];
  if (!key) return false;
  return hasPermission(user, key);
}

export function isReadOnly(user, path) {
  if (!user) return true;
  const viewKey = getViewPermissionForPath(path);
  if (!viewKey) return true;
  if (!hasPermission(user, viewKey)) return true;

  const resourceId = viewKey.replace(/\.view$/, '');
  const writeCandidates = [
    'create', 'edit', 'delete', 'create_op', 'edit_op',
    'register_test', 'release_production', 'issue_coa',
    'approve', 'manage_fds', 'complement', 'cancel', 'finish',
  ];
  return !writeCandidates.some((action) => hasPermission(user, permissionKey(resourceId, action)));
}

export function canUseClientFilter(user) {
  if (!user || user.tipo === 'externo') return false;
  return hasPermission(user, 'orders.view')
    || hasPermission(user, 'client_stock.view')
    || hasPermission(user, 'dashboard.view')
    || normalizeNivel(user) === 'administrador'
    || normalizeNivel(user) === 'supervisor'
    || normalizeNivel(user) === 'visualizacao';
}

export function getUserClient(user) {
  if (user?.tipo === 'externo') return user?.cliente || null;
  return null;
}

/** Comparação segura de cliente (case-insensitive, ignora espaços). */
export function matchesClient(item, client) {
  if (!client) return true;
  const itemClient = (item?.client || '').trim().toLowerCase();
  const target = (client || '').trim().toLowerCase();
  return Boolean(itemClient && target && itemClient === target);
}

function foldClientName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

/** Nomes de cliente iguais, ignorando acento, caixa e espaços nas pontas. */
export function sameClientName(a, b) {
  const left = foldClientName(a);
  const right = foldClientName(b);
  return Boolean(left && right && left === right);
}

export function getDefaultRoute(user, appModuleId = APP_MODULE_IDS.INDUSTRIALIZACAO) {
  if (!user) return '/login';
  return getDefaultRouteFromPermissions(resolvePermissions(user), user, appModuleId);
}

export function getRoleLabel(user) {
  if (!user) return '';
  if (user.perfil?.nome) return user.perfil.nome;
  if (user.tipo === 'externo') {
    return i18n.t('users.roles.externalClient');
  }
  const role = user.nivel_acesso || user.nivel || '';
  const key = ROLE_KEYS[role];
  if (key) return i18n.t(key);
  return role;
}

/** Administrador do sistema (perfil slug/id ou nível legado). */
export function isAdminUser(user) {
  if (!user) return false;
  const perfil = user.perfil;
  if (perfil?.slug === RBAC_ADMIN_SLUG || perfil?.id === 'perfil_administrador') {
    return true;
  }
  return normalizeNivel(user) === 'administrador';
}

export function getNivelOptionsForTipo(tipo) {
  if (tipo === 'externo') {
    return ['Visualização'];
  }
  return ['Administrador', 'Supervisor', 'Operacional', 'Visualização'];
}

export function canManageRecipeFds(user) {
  return hasPermission(user, 'recipes.manage_fds');
}

export function canRemoveRecipeFds(user) {
  return hasPermission(user, 'recipes.remove_fds');
}

export function canViewRecipeFds(user) {
  return hasPermission(user, 'recipes.view') || hasPermission(user, 'recipes.manage_fds');
}
