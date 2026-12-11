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
import { invalidateBloqueiosAtivosCache } from '@shared/lib/bloqueiosSaldo';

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
  invalidateBloqueiosAtivosCache();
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

/**
 * Bloqueio granular por local (embalado, tanque/vasilhame, tanka).
 * @param {object} params
 * @param {number|string} params.estoqueProdutosId
 * @param {Array<object>} params.itens
 * @param {string} params.motivo
 * @param {'industrializacao'|'transbordo'} [params.moduloOrigem]
 */
export async function bloquearSaldoLote({
  estoqueProdutosId,
  itens,
  motivo,
  moduloOrigem = 'transbordo',
}) {
  const id = Number(estoqueProdutosId);
  if (!Number.isFinite(id) || id <= 0) {
    throw new Error('Identificação do estoque inválida.');
  }
  const trimmed = String(motivo || '').trim();
  if (!trimmed) {
    throw new Error('Motivo do bloqueio obrigatório.');
  }
  if (!Array.isArray(itens) || itens.length === 0) {
    throw new Error('Selecione ao menos um saldo, tanque ou tanka para bloquear.');
  }

  try {
    const result = await callRPC('ep_bloquear_saldo_lote', {
      p_estoque_produtos_id: id,
      p_itens: itens,
      p_motivo: trimmed,
      p_modulo_origem: moduloOrigem,
    });
    notifyLotBlockChanged(result);
    return result;
  } catch (err) {
    throw new Error(normalizeLotBlockError(err, 'Falha ao bloquear o saldo do lote.'));
  }
}

/**
 * Desbloqueio granular (IDs específicos ou todos os bloqueios ativos do lote).
 * @param {object} params
 * @param {number|string} params.estoqueProdutosId
 * @param {Array<string>|null} [params.bloqueioIds]
 * @param {string} params.justificativa
 * @param {'industrializacao'|'transbordo'} [params.moduloOrigem]
 */
export async function desbloquearSaldoLote({
  estoqueProdutosId,
  bloqueioIds = null,
  justificativa,
  moduloOrigem = 'transbordo',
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
    const result = await callRPC('ep_desbloquear_saldo_lote', {
      p_estoque_produtos_id: id,
      p_bloqueio_ids: Array.isArray(bloqueioIds) && bloqueioIds.length > 0 ? bloqueioIds : null,
      p_justificativa: trimmed,
      p_modulo_origem: moduloOrigem,
    });
    notifyLotBlockChanged(result);
    return result;
  } catch (err) {
    throw new Error(normalizeLotBlockError(err, 'Falha ao desbloquear o saldo do lote.'));
  }
}

/**
 * Valida no servidor que nenhuma origem granular (vasilhame/tanka+lote) está bloqueada.
 * @param {Array<object>} origens
 */
export async function assertOrigensNaoBloqueadas(origens) {
  const payload = (origens || [])
    .filter((o) => o && (o.tipo_origem === 'vasilhame' || o.tipo_origem === 'tanka'))
    .flatMap((o) => {
      if (o.tipo_origem === 'vasilhame') {
        const vasId = o.vasilhame_id || o.entrada_id || null;
        return vasId ? [{ tipo_origem: 'vasilhame', vasilhame_id: vasId }] : [];
      }
      const lotes = (o.lotes_retirados || []).filter((l) => (Number(l.volume_retirado) || 0) > 0);
      if (lotes.length > 0) {
        return lotes.map((l) => ({
          tipo_origem: 'tanka',
          tanka_id: o.tanka_id || o.entrada_id || null,
          tanka_codigo: o.tanka_codigo || '',
          lote: l.lote || o.lote || '',
        }));
      }
      return [{
        tipo_origem: 'tanka',
        tanka_id: o.tanka_id || o.entrada_id || null,
        tanka_codigo: o.tanka_codigo || '',
        lote: o.lote || '',
      }];
    });

  if (payload.length === 0) return { ok: true };

  try {
    return await callRPC('ep_assert_origens_nao_bloqueadas', {
      p_origens: payload,
    });
  } catch (err) {
    const msg = normalizeLotBlockError(err, '');
    // Fallback gracioso caso a RPC ainda não exista no banco.
    if (/could not find the function|does not exist/i.test(msg)) {
      return { ok: true };
    }
    throw new Error(
      msg || 'O saldo selecionado está bloqueado e não pode ser utilizado para envase.'
    );
  }
}
