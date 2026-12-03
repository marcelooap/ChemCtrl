/**
 * Bloqueio / desbloqueio permanente de lotes de estoque (MP + Armazenagem).
 * Mutações exclusivamente via RPC SECURITY DEFINER (Admin-only).
 */
import { callRPC } from '@industrializacao/api/rpcClient';
import { invalidate } from '@industrializacao/lib/queryCache';
import { emitEntityChange } from '@industrializacao/lib/entityEvents';
import {
  invalidateTransbordoWorkspaceCache,
  patchTransbordoWorkspaceEstoque,
} from '@transbordo/services/transbordoWorkspace';

const STOCK_ENTITY = 'RawMaterialStock';

/**
 * Normaliza mensagens de erro do PostgREST/Postgres.
 * @param {unknown} err
 * @param {string} fallback
 */
export function normalizeLotBlockError(err, fallback = 'Falha na operação de bloqueio.') {
  const raw = err?.message || err?.body || '';
  let message = typeof raw === 'string' ? raw : fallback;
  try {
    const parsed = JSON.parse(message);
    if (parsed?.message) message = parsed.message;
  } catch {
    // texto puro
  }
  message = message
    .replace(/^.*ERROR:\s*/i, '')
    .replace(/\s+CONTEXT:[\s\S]*$/i, '')
    .trim();
  return message || fallback;
}

/**
 * Propaga o status de bloqueio para a UI (Industrialização + Transbordo).
 * @param {object} result retorno de ep_bloquear_lote
 */
function notifyLotBlockChanged(result) {
  if (!result?.estoque_produtos_id) return;

  const bloqueado = Boolean(result.bloqueado);
  const patch = {
    bloqueado,
    bloqueio_motivo: bloqueado ? (result.motivo || null) : null,
    bloqueado_em: bloqueado ? (result.bloqueado_em || new Date().toISOString()) : null,
    bloqueado_por_id: bloqueado ? (result.usuario_id || null) : null,
    bloqueado_por_nome: bloqueado ? (result.usuario_nome || null) : null,
    estoque_produtos_id: result.estoque_produtos_id,
  };

  // Industrialização (RawMaterialStock)
  if (result.legacy_mp_id_text || result.origem === 'MATERIA_PRIMA') {
    const mpId = String(result.legacy_mp_id_text || '');
    if (mpId) {
      invalidate(STOCK_ENTITY);
      emitEntityChange(STOCK_ENTITY, {
        eventType: 'UPDATE',
        new: {
          id: mpId,
          entry_id: result.entry_id || undefined,
          ...patch,
        },
        old: null,
      });
    }
  }

  // Transbordo (workspace cache)
  const tbId = result.legacy_estoque_id
    ? String(result.legacy_estoque_id)
    : null;
  if (tbId) {
    patchTransbordoWorkspaceEstoque(tbId, patch);
  }
  invalidateTransbordoWorkspaceCache();
}

/**
 * @param {object} params
 * @param {number|string} params.estoqueProdutosId
 * @param {string} params.motivo
 * @param {'industrializacao'|'transbordo'} [params.moduloOrigem]
 */
export async function bloquearLote({
  estoqueProdutosId,
  motivo,
  moduloOrigem = 'industrializacao',
}) {
  const id = Number(estoqueProdutosId);
  if (!Number.isFinite(id) || id <= 0) {
    throw new Error('Identificação do estoque inválida.');
  }
  const trimmed = String(motivo || '').trim();
  if (!trimmed) {
    throw new Error('Motivo do bloqueio obrigatório.');
  }

  try {
    const result = await callRPC('ep_bloquear_lote', {
      p_estoque_produtos_id: id,
      p_bloquear: true,
      p_motivo: trimmed,
      p_modulo_origem: moduloOrigem,
    });
    notifyLotBlockChanged(result);
    return result;
  } catch (err) {
    throw new Error(normalizeLotBlockError(err, 'Falha ao bloquear o lote.'));
  }
}

/**
 * @param {object} params
 * @param {number|string} params.estoqueProdutosId
 * @param {string} params.justificativa
 * @param {'industrializacao'|'transbordo'} [params.moduloOrigem]
 */
export async function desbloquearLote({
  estoqueProdutosId,
  justificativa,
  moduloOrigem = 'industrializacao',
}) {
  const id = Number(estoqueProdutosId);
  if (!Number.isFinite(id) || id <= 0) {
    throw new Error('Identificação do estoque inválida.');
  }
  const trimmed = String(justificativa || '').trim();
  if (!trimmed) {
    throw new Error('Justificativa do desbloqueio obrigatória.');
  }

  try {
    const result = await callRPC('ep_bloquear_lote', {
      p_estoque_produtos_id: id,
      p_bloquear: false,
      p_motivo: trimmed,
      p_modulo_origem: moduloOrigem,
    });
    notifyLotBlockChanged(result);
    return result;
  } catch (err) {
    throw new Error(normalizeLotBlockError(err, 'Falha ao desbloquear o lote.'));
  }
}

/**
 * @param {number|string} estoqueProdutosId
 * @returns {Promise<Array<object>>}
 */
export async function listarBloqueiosLote(estoqueProdutosId) {
  const id = Number(estoqueProdutosId);
  if (!Number.isFinite(id) || id <= 0) return [];

  try {
    const result = await callRPC('ep_listar_bloqueios_lote', {
      p_estoque_produtos_id: id,
    });
    return Array.isArray(result) ? result : [];
  } catch (err) {
    console.warn('[lot-block] Falha ao listar histórico:', normalizeLotBlockError(err));
    return [];
  }
}

/**
 * Valida no servidor que nenhum dos lotes está bloqueado.
 * @param {Array<number|string|null|undefined>} estoqueProdutosIds
 */
export async function assertLotesDisponiveis(estoqueProdutosIds) {
  const ids = [...new Set(
    (estoqueProdutosIds || [])
      .map((x) => Number(x))
      .filter((n) => Number.isFinite(n) && n > 0)
  )];

  if (ids.length === 0) {
    return { ok: true, checked: 0 };
  }

  try {
    return await callRPC('ep_assert_lotes_disponiveis', {
      p_estoque_produtos_ids: ids,
    });
  } catch (err) {
    throw new Error(
      normalizeLotBlockError(
        err,
        'Este lote está bloqueado e não pode ser utilizado em uma operação de transbordo.'
      )
    );
  }
}
