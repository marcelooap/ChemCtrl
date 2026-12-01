/**
 * Sincronização same-tab de t_saidas entre Solicitações e Agendamentos.
 *
 * Após gravar a saída, a listagem de Solicitações já recebe
 * `patchTransbordoWorkspaceSaida`. Agendamentos mantém estado local próprio
 * e só reagia ao Realtime (debounce + reload completo) — daí o atraso do
 * badge "Aguardando Informações".
 */

export const SAIDA_CHANGED_EVENT = 'chemctrl:saida-changed';

/**
 * Notifica telas montadas (ex.: Agendamentos) sobre create/update/delete.
 * @param {{ eventType?: 'INSERT'|'UPDATE'|'DELETE', saida?: object|null, old?: object|null }} detail
 */
export function emitSaidaChanged(detail = {}) {
  if (typeof window === 'undefined') return;
  const eventType = detail.eventType || (detail.saida?.id ? 'UPDATE' : 'UPDATE');
  window.dispatchEvent(
    new CustomEvent(SAIDA_CHANGED_EVENT, {
      detail: {
        eventType,
        saida: detail.saida || null,
        old: detail.old || null,
        at: Date.now(),
      },
    })
  );
}

/**
 * Aplica mudança de saída em uma lista imutável.
 * Se o payload de UPDATE omitir JSONB `itens`, não sobrescreve o array local.
 * @returns {{ next: object[], changed: boolean, needsFetchId: string|null }}
 */
export function applySaidaChangeToList(prev, change) {
  const list = Array.isArray(prev) ? prev : [];
  if (!change?.eventType) {
    return { next: list, changed: false, needsFetchId: null };
  }

  if (change.eventType === 'DELETE') {
    const deletedId = change.old?.id ?? change.saida?.id;
    if (deletedId == null) {
      return { next: list, changed: false, needsFetchId: null };
    }
    const idStr = String(deletedId);
    const next = list.filter((row) => String(row?.id) !== idStr);
    return {
      next,
      changed: next.length !== list.length,
      needsFetchId: null,
    };
  }

  const row = change.saida || change.new;
  if (!row?.id) {
    return { next: list, changed: false, needsFetchId: null };
  }

  const idStr = String(row.id);
  const idx = list.findIndex((s) => String(s?.id) === idStr);
  const itensOmitted = !Array.isArray(row.itens);

  if (idx === -1) {
    if (change.eventType === 'INSERT' || !itensOmitted) {
      return { next: [row, ...list], changed: true, needsFetchId: null };
    }
    // UPDATE fora do snapshot sem JSONB `itens` — busca a linha completa.
    return {
      next: list,
      changed: false,
      needsFetchId: idStr,
    };
  }

  if (itensOmitted) {
    const { itens: _ignored, ...rest } = row;
    const merged = { ...list[idx], ...rest };
    const next = [...list];
    next[idx] = merged;
    return { next, changed: true, needsFetchId: idStr };
  }

  const next = [...list];
  next[idx] = { ...list[idx], ...row };
  return { next, changed: true, needsFetchId: null };
}
