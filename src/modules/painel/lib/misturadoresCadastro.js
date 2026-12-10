/**
 * Cadastro de misturadores usados na produção (Industrialização).
 * Fonte: ind_misturadores — Painel → Configuração → Misturadores.
 */

import { entities } from '@transbordo/services/entities';

export const MISTURADOR_DIRETO = 'DIRETO';

export const MISTURADORES_FALLBACK = [
  'DIRETO',
  'A-11156-4',
  'B-11157-2',
  'C-07145-3',
  'D-TANKA 52',
  'E-TANKA53',
  'F-TANKA54',
];

const MISTURADOR_BADGE_MAP = {
  DIRETO:
    'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  'A-11156-4':
    'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
  'B-11157-2':
    'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  'C-07145-3':
    'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  'D-TANKA 52':
    'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800',
  'E-TANKA53':
    'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
  'F-TANKA54':
    'bg-cyan-100 text-cyan-800 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800',
};

const MISTURADOR_BADGE_PALETTE = [
  'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
  'bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800',
  'bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800',
  'bg-fuchsia-100 text-fuchsia-800 border-fuchsia-200 dark:bg-fuchsia-950/60 dark:text-fuchsia-300 dark:border-fuchsia-800',
  'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
  'bg-violet-100 text-violet-800 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800',
  'bg-lime-100 text-lime-800 border-lime-200 dark:bg-lime-950/60 dark:text-lime-300 dark:border-lime-800',
  'bg-pink-100 text-pink-800 border-pink-200 dark:bg-pink-950/60 dark:text-pink-300 dark:border-pink-800',
];

export function getMisturadorBadgeClasses(nome) {
  const normalized = normalizeMisturador(nome);
  if (!normalized) return MISTURADOR_BADGE_MAP.DIRETO;
  if (MISTURADOR_BADGE_MAP[normalized]) return MISTURADOR_BADGE_MAP[normalized];
  let hash = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (hash * 31 + normalized.charCodeAt(i)) >>> 0;
  }
  return MISTURADOR_BADGE_PALETTE[hash % MISTURADOR_BADGE_PALETTE.length];
}

function sortMisturadores(items, getName) {
  return [...(items || [])].sort((a, b) => {
    const na = normalizeMisturador(getName(a));
    const nb = normalizeMisturador(getName(b));
    if (na === MISTURADOR_DIRETO && nb !== MISTURADOR_DIRETO) return -1;
    if (nb === MISTURADOR_DIRETO && na !== MISTURADOR_DIRETO) return 1;
    return na.localeCompare(nb, 'pt-BR', { sensitivity: 'base' });
  });
}

const TABLE_MISSING_MESSAGE =
  'A tabela de misturadores ainda não existe no banco. Execute o script SQL 077_ind_misturadores.sql no Supabase e recarregue a página.';

export function normalizeMisturador(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

export function normalizeCliente(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, ' ');
}

export async function listClientesCadastrados() {
  try {
    const rows = (await entities.clientes.list('nome')) || [];
    const seen = new Set();
    const names = [];
    for (const row of rows) {
      const name = normalizeCliente(row?.nome);
      if (!name) continue;
      const key = name.toUpperCase();
      if (seen.has(key)) continue;
      seen.add(key);
      names.push(name);
    }
    return names.sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
  } catch {
    return [];
  }
}

function isTableMissingError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('pgrst205') ||
    msg.includes("could not find the table 'public.01_config_misturadores'") ||
    msg.includes("could not find the table 'public.ind_misturadores'") ||
    ((msg.includes('01_config_misturadores') || msg.includes('ind_misturadores')) &&
      (msg.includes('does not exist') ||
        msg.includes('schema cache') ||
        msg.includes('could not find') ||
        msg.includes('relation')))
  );
}

function isVirtual(rowOrId) {
  if (!rowOrId) return false;
  if (typeof rowOrId === 'string') return rowOrId.startsWith('virtual:');
  return Boolean(rowOrId._virtual) || String(rowOrId.id || '').startsWith('virtual:');
}

function virtualRow(nome, ativo = true) {
  return {
    id: `virtual:${nome}`,
    nome,
    ativo,
    _virtual: true,
  };
}

function fallbackRows() {
  return MISTURADORES_FALLBACK.map((nome) => virtualRow(normalizeMisturador(nome), true));
}

export async function listMisturadoresCadastro() {
  try {
    const rows = await entities.misturadores.list('nome');
    return sortMisturadores(rows, (r) => r.nome);
  } catch (err) {
    if (!isTableMissingError(err)) throw err;
    return sortMisturadores(fallbackRows(), (r) => r.nome);
  }
}

/**
 * Nomes dos misturadores ativos para o dropdown de início/edição de produção.
 * Regra de filtro por cliente:
 * - Se houver misturadores cadastrados para o cliente da OP, retorna somente eles.
 * - Caso contrário, retorna todos os misturadores sem cliente cadastrado.
 */
export async function listMisturadoresAtivos(clientName = null) {
  const rows = await listMisturadoresCadastro();
  const ativos = rows.filter((r) => r.ativo !== false && normalizeMisturador(r.nome));

  if (!ativos.length) {
    return sortMisturadores(MISTURADORES_FALLBACK.map(normalizeMisturador), (n) => n);
  }

  const targetClient = normalizeCliente(clientName).toUpperCase();
  if (targetClient) {
    const byClient = ativos.filter(
      (r) => normalizeCliente(r.cliente).toUpperCase() === targetClient
    );
    if (byClient.length > 0) {
      return sortMisturadores(
        byClient.map((r) => normalizeMisturador(r.nome)),
        (n) => n
      );
    }
    const withoutClient = ativos.filter((r) => !normalizeCliente(r.cliente));
    return sortMisturadores(
      withoutClient.map((r) => normalizeMisturador(r.nome)),
      (n) => n
    );
  }

  return sortMisturadores(
    ativos.map((r) => normalizeMisturador(r.nome)),
    (n) => n
  );
}

export async function createMisturador(nome, cliente = null) {
  const trimmed = normalizeMisturador(nome);
  if (!trimmed) throw new Error('Informe o nome do misturador.');
  const cleanCliente = normalizeCliente(cliente) || null;
  try {
    return await entities.misturadores.create({
      nome: trimmed,
      cliente: cleanCliente,
      ativo: true,
    });
  } catch (err) {
    if (isTableMissingError(err)) throw new Error(TABLE_MISSING_MESSAGE);
    throw err;
  }
}

export async function updateMisturador(id, payload) {
  if (isVirtual(id)) throw new Error(TABLE_MISSING_MESSAGE);
  const next = { ...payload };
  if (next.nome != null) next.nome = normalizeMisturador(next.nome);
  if ('cliente' in next) next.cliente = normalizeCliente(next.cliente) || null;
  try {
    return await entities.misturadores.update(id, next);
  } catch (err) {
    if (isTableMissingError(err)) throw new Error(TABLE_MISSING_MESSAGE);
    throw err;
  }
}

export async function deleteMisturador(id) {
  if (isVirtual(id)) throw new Error(TABLE_MISSING_MESSAGE);
  try {
    await entities.misturadores.delete(id);
    return true;
  } catch (err) {
    if (isTableMissingError(err)) throw new Error(TABLE_MISSING_MESSAGE);
    throw err;
  }
}
