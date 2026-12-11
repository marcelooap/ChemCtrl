/**
 * Alocação atômica de códigos de negócio via RPC/sequence no banco.
 *
 * Padrão global unificado (migration 087):
 *   - 01_transbordos (Industrialização + Transbordo): sequência global `T###`
 *     calculada exclusivamente sobre códigos `^T[0-9]+$` (preservando históricos `TBxx`).
 *   - 01_expedicao: sequência própria `EXP###` para novas expedições.
 */
import { callRPC } from '@industrializacao/api/rpcClient';
import {
  computeNextGlobalTCode,
  computeNextExpedicaoCode,
} from '@shared/services/transbordosMappers';

async function callAllocate(fn, params = {}) {
  const result = await callRPC(fn, params);
  if (typeof result === 'string' && result.trim()) return result.trim();
  if (Array.isArray(result)) return result;
  if (result && typeof result === 'object') {
    const first = Object.values(result)[0];
    if (typeof first === 'string') return first.trim();
    if (Array.isArray(first)) return first;
  }
  return result;
}

export async function allocateTransbordoCodigo(fallbackList = []) {
  try {
    const code = await callAllocate('allocate_transbordo_codigo');
    if (typeof code === 'string' && code) return code;
  } catch {
    // fallback determinístico ignorando TBxx
  }
  return computeNextGlobalTCode(fallbackList);
}

export async function allocateExpedicaoCodigo(fallbackList = []) {
  try {
    const code = await callAllocate('allocate_expedicao_codigo');
    if (typeof code === 'string' && code) return code;
  } catch {
    // fallback determinístico
  }
  return computeNextExpedicaoCode(fallbackList);
}

/**
 * Mantido por compatibilidade com chamadas legadas: todo novo transbordo,
 * inclusive da Industrialização, agora utiliza a sequência global `T###`.
 */
export async function allocateTbNumber(fallbackListOrCount = []) {
  return allocateTransbordoCodigo(
    Array.isArray(fallbackListOrCount) ? fallbackListOrCount : []
  );
}

export async function allocateEntradaCodigo(fallbackListOrCount = 0) {
  try {
    const code = await callAllocate('next_entrada_id');
    if (typeof code === 'string' && /^E[1-9]\d*$/i.test(code.trim())) {
      return code.trim().toUpperCase();
    }
  } catch {
    // tenta RPC legado antes do fallback local
  }
  try {
    const code = await callAllocate('allocate_entrada_codigo');
    if (typeof code === 'string' && code) return code;
  } catch {
    // fallback determinístico baseado no maior número existente
  }
  if (Array.isArray(fallbackListOrCount)) {
    const nums = fallbackListOrCount
      .map((e) => e?.id_entrada || e?.entrada_codigo || '')
      .map((c) => {
        const m = String(c).trim().toUpperCase().match(/^E(\d+)$/);
        return m ? parseInt(m[1], 10) : NaN;
      })
      .filter((n) => !Number.isNaN(n));
    const max = nums.length > 0 ? Math.max(...nums) : 0;
    return `E${max + 1}`;
  }
  return `E${(Number(fallbackListOrCount) || 0) + 1}`;
}

export async function allocateSaidaCodigo(fallbackList = []) {
  try {
    const code = await callAllocate('allocate_saida_codigo');
    if (typeof code === 'string' && code) return code;
  } catch {
    // fallback
  }
  const existing = (fallbackList || [])
    .map((s) => s.codigo || s.codigo_saida)
    .filter(Boolean)
    .map((c) => parseInt(String(c).replace(/\D/g, ''), 10))
    .filter((n) => !Number.isNaN(n));
  const max = existing.length > 0 ? Math.max(...existing) : 0;
  return `S${String(max + 1).padStart(3, '0')}`;
}

export async function allocateFiltroCodigos(quantidade, fallbackExistentes = []) {
  const qtd = Math.max(0, Math.round(Number(quantidade) || 0));
  if (qtd === 0) return [];
  try {
    const codes = await callAllocate('allocate_filtro_codigos', { p_count: qtd });
    if (Array.isArray(codes) && codes.length > 0) return codes.map(String);
  } catch {
    // fallback
  }
  const nums = (fallbackExistentes || [])
    .map((e) => e.codigo)
    .filter(Boolean)
    .map((c) => parseInt(String(c).replace(/\D/g, ''), 10))
    .filter((n) => !Number.isNaN(n));
  let max = nums.length > 0 ? Math.max(...nums) : 0;
  const codigos = [];
  for (let i = 0; i < qtd; i++) {
    max += 1;
    codigos.push(`F${String(max).padStart(3, '0')}`);
  }
  return codigos;
}
