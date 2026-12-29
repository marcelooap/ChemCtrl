// Configuração central de Rate Limiting do ChemCtrl.
// Único arquivo de knobs — ajuste os valores aqui para afinar limites em produção.
// Os valores de login/público têm espelho em src/sql/migration_rate_limiting_helpers.sql
// (a fonte de verdade de segurança é sempre o servidor; o cliente só evita chamadas óbvias).

export type RateLimitKind = 'login' | 'read' | 'write' | 'upload' | 'download' | 'public' | 'bypass';

export type UserRole = 'administrador' | 'supervisor' | 'operacional';

// ---------------------------------------------------------------------------
// Login (força bruta) — espelha LOGIN_MAX_ATTEMPTS/LOGIN_WINDOW na migration SQL
// ---------------------------------------------------------------------------
export const LOGIN_MAX_ATTEMPTS = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_RETRY_AFTER_SEC = 15 * 60;

// ---------------------------------------------------------------------------
// Token Bucket — leitura (reads), por perfil.
// `limit` = tokens renovados por minuto (regime permanente).
// `burst` = tokens disponíveis de imediato, sem esperar refill (evita bloqueio artificial).
// ---------------------------------------------------------------------------
// Burst precisa caber o fan-out de uma tela (várias entidades em paralelo) +
// navegação rápida entre páginas, sem bloquear artificialmente o uso normal.
export const READ_LIMITS_BY_ROLE: Record<UserRole, { limit: number; burst: number }> = {
  administrador: { limit: 300, burst: 80 },
  supervisor: { limit: 220, burst: 60 },
  operacional: { limit: 180, burst: 50 },
};
export const DEFAULT_ROLE: UserRole = 'operacional';

// ---------------------------------------------------------------------------
// Token Bucket — escrita (INSERT/UPDATE/DELETE e RPCs que alteram dados)
// Burst precisa caber fluxos sequenciais legítimos (ex.: transbordo tanque → N
// contentores: Transfer + origens + N×Container/Origin). Abaixo disso o cliente
// bloqueava no meio e um retry gerava registro duplicado.
// ---------------------------------------------------------------------------
export const WRITE_LIMIT = 30;
export const WRITE_WINDOW_MS = 60_000;
export const WRITE_BURST = 40;

/** Tempo máximo aguardando refill do bucket antes de falhar com 429 (ms). */
export const TOKEN_WAIT_MAX_MS = 45_000;

// Upload — bucket próprio (mais restritivo, upload é pesado)
export const UPLOAD_LIMIT = 5;
export const UPLOAD_WINDOW_MS = 60_000;
export const UPLOAD_BURST = 2;

// Download — PDFs, COA, SDS, arquivos assinados do Storage
export const DOWNLOAD_LIMIT = 30;
export const DOWNLOAD_WINDOW_MS = 60_000;
export const DOWNLOAD_BURST = 10;

// APIs públicas (consulta pública via QR Code, sem autenticação)
export const PUBLIC_LIMIT = 30;
export const PUBLIC_WINDOW_MS = 60_000;
export const PUBLIC_BURST = 10;

// ---------------------------------------------------------------------------
// Concorrência e resiliência
// ---------------------------------------------------------------------------
export const MAX_CONCURRENT_REQUESTS = 6;

export const CIRCUIT_BREAKER_FAILURE_THRESHOLD = 5;
export const CIRCUIT_BREAKER_WINDOW_MS = 30_000;
export const CIRCUIT_BREAKER_COOLDOWN_MS = 5_000;

export const BACKOFF_BASE_MS = 1_000;
export const BACKOFF_MAX_MS = 8_000;
export const BACKOFF_MAX_RETRIES = 3;

// ---------------------------------------------------------------------------
// Cache — TTL por entidade (ms). 0 = nunca cachear (dados "quentes"/saldos).
// Entidades não listadas usam CACHE_TTL_DEFAULT.
// ---------------------------------------------------------------------------
export const CACHE_TTL_BY_ENTITY: Record<string, number> = {
  // Catálogos e configurações (mudam raramente; invalidados em mutações/Realtime)
  Recipe: 5 * 60_000,
  Usuario: 5 * 60_000,
  Client: 5 * 60_000,
  Tank: 5 * 60_000,
  QualityTest: 5 * 60_000,
  QualityParameter: 5 * 60_000,
  SafetyDataSheet: 5 * 60_000,
  Perfil: 10 * 60_000,
  PerfilPermissao: 10 * 60_000,
  Mixer: 10 * 60_000,
  ChecklistTemplate: 10 * 60_000,
  // Operacional quente
  Production: 15_000,
  Order: 15_000,
  Container: 15_000,
  Transfer: 15_000,
  // Saldos e filas críticas — nunca servir snapshot stale
  RawMaterialStock: 0,
  StockMovement: 0,
  ProductionChecklist: 0,
};
export const CACHE_TTL_DEFAULT = 20_000;
export const CACHE_TTL_PUBLIC = 15_000;

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------
export const SEARCH_DEBOUNCE_MS = 400;

export const RATE_LIMIT_MESSAGES = {
  login: 'Muitas tentativas de login. Aguarde alguns minutos antes de tentar novamente.',
  api: 'Muitas requisições. Aguarde alguns segundos.',
  serviceUnavailable: 'O sistema está momentaneamente indisponível. Tentando novamente em instantes...',
};

// ---------------------------------------------------------------------------
// Classificação de RPCs conhecidas (src/api/rpcClient.js).
// O que não estiver listado só é leitura se o nome indicar (RPC_READ_PREFIX);
// o resto é gravação e nunca é repetido automaticamente.
// ---------------------------------------------------------------------------

/** RPCs que nunca podem ser bloqueadas pelo cliente (logout precisa sempre funcionar). */
export const RPC_BYPASS = new Set<string>(['destroy_session']);

export const RPC_LOGIN = new Set<string>([
  'login_user',
  'confirm_ordem_transbordo_operator',
]);

export const RPC_PUBLIC = new Set<string>([
  'get_public_lot_info',
  'get_public_coa_data',
  'get_public_sds_path',
  'get_public_raw_material_info',
  'get_public_produto_info',
  'get_public_produto_sds_path',
  'get_public_entrada_info',
]);

export const RPC_WRITE = new Set<string>([
  'create_profile',
  'update_profile_meta',
  'replace_profile_permissions',
  'replace_user_permissions',
  'grant_default_user_permissions',
  'duplicate_profile',
  'delete_profile',
  'update_user_language',
  'submit_operational_checklist',
  'reconcile_stuck_envase_productions',
  'deduct_raw_material_stock',
  'restore_raw_material_stock',
  'deduct_raw_material_stock_batch',
  'adjust_raw_material_stock',
  't_ajustar_saldo_estoque',
  'ep_bloquear_lote',
  'ep_assert_lotes_disponiveis',
  'persist_transbordo_create',
  'optimistic_update_estoque_mp',
  'optimistic_update_row',
  'allocate_op_number',
  'allocate_mp_entry_id',
  'allocate_tb_number',
  'allocate_transbordo_codigo',
  'allocate_expedicao_codigo',
  'allocate_entrada_codigo',
  'next_entrada_id',
  'allocate_saida_codigo',
  'allocate_filtro_codigos',
  'cadastro_produtos_registrar_uso',
  'cadastro_produtos_promover_ids',
  'receitas_salvar_revisao',
  'resultados_cq_salvar',
  'inventario_salvar',
  'ep_bloquear_saldo_lote',
  'ep_desbloquear_saldo_lote',
  'cadastro_analises_salvar',
  'replace_profile_modules',
  'heal_cq_rejected_canceled_productions',
]);

/**
 * Só estes prefixos são tratados como leitura (e, portanto, repetidos em erro
 * 5xx/429). RPC nova que não se encaixe aqui é considerada gravação: repetir
 * uma gravação sozinho pode duplicar o movimento.
 */
const RPC_READ_PREFIX =
  /^(get_|list_|validate_|dashboard_|ep_listar_|ep_assert_)/;

export function classifyRpc(functionName: string): RateLimitKind {
  if (RPC_BYPASS.has(functionName)) return 'bypass';
  if (RPC_LOGIN.has(functionName)) return 'login';
  if (RPC_PUBLIC.has(functionName)) return 'public';
  if (RPC_WRITE.has(functionName)) return 'write';
  return RPC_READ_PREFIX.test(functionName) ? 'read' : 'write';
}

/**
 * Lê o perfil do usuário autenticado diretamente do localStorage.
 * Não depende de React/Context — usado por módulos utilitários fora de componentes.
 *
 * Prioriza nivel_acesso/nivel e slug/id canônicos. Não usa perfil.nome — nomes
 * customizados ("TI", "Qualidade") classificavam admin como operacional e
 * aplicavam o bucket mais restritivo indevidamente.
 */
export function getCurrentUserRole(): UserRole {
  try {
    const raw = localStorage.getItem('chemctrl_session');
    if (!raw) return DEFAULT_ROLE;
    const parsed = JSON.parse(raw);

    const nivel = String(parsed?.nivel_acesso || parsed?.nivel || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (nivel.startsWith('admin')) return 'administrador';
    if (nivel.startsWith('supervisor')) return 'supervisor';

    const slug = String(parsed?.perfil?.slug || '').toLowerCase();
    const perfilId = String(parsed?.perfil?.id || '');
    if (slug === 'administrador' || perfilId === 'perfil_administrador') {
      return 'administrador';
    }
    if (slug === 'supervisor' || perfilId === 'perfil_supervisor') {
      return 'supervisor';
    }

    return DEFAULT_ROLE;
  } catch {
    return DEFAULT_ROLE;
  }
}

export function getCacheTtlForEntity(entityName?: string): number {
  if (!entityName) return CACHE_TTL_DEFAULT;
  if (entityName in CACHE_TTL_BY_ENTITY) return CACHE_TTL_BY_ENTITY[entityName];
  return CACHE_TTL_DEFAULT;
}
