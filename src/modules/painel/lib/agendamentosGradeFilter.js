import { resolveSaidaItemLote } from '@transbordo/lib/saidaOrigem';
import { resolveVasilhameDaSaida } from '@transbordo/lib/vasilhameSaidaLink';

function normalizeText(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase();
}

function isBlankToken(value) {
  const text = String(value ?? '').trim();
  return !text || text === '—' || text === '-';
}

function textIncludesQuery(value, query) {
  if (isBlankToken(value)) return false;
  return normalizeText(value).includes(query);
}

/** Normaliza o texto digitado no campo Buscar. */
export function normalizeGradeSearch(query) {
  return normalizeText(query);
}

/**
 * Card da grade corresponde à busca por tanque (placa ou barril), produto, lote ou destino.
 * Usa o snapshot da saída e o cadastro vivo do vasilhame quando disponível.
 */
export function saidaMatchesGradeSearch(saida, query, vasilhames = []) {
  const q = normalizeGradeSearch(query);
  if (!q) return true;
  if (!saida) return false;

  if (textIncludesQuery(saida.destino, q)) return true;

  for (const item of saida.itens || []) {
    if (
      textIncludesQuery(item?.produto_nome, q) ||
      textIncludesQuery(item?.produto, q)
    ) {
      return true;
    }
    if (textIncludesQuery(item?.lote, q)) return true;
    if (
      textIncludesQuery(item?.vasilhame_placa, q) ||
      textIncludesQuery(item?.vasilhame_barril, q) ||
      textIncludesQuery(item?.container_number, q) ||
      textIncludesQuery(item?.placa, q) ||
      textIncludesQuery(item?.barril, q)
    ) {
      return true;
    }

    const vasilhame = resolveVasilhameDaSaida(item, vasilhames, {
      preferPatio: false,
    });
    if (vasilhame) {
      if (
        textIncludesQuery(vasilhame.placa, q) ||
        textIncludesQuery(vasilhame.container_number, q) ||
        textIncludesQuery(vasilhame.barril, q) ||
        textIncludesQuery(vasilhame.barril_number, q) ||
        textIncludesQuery(vasilhame.produto_nome, q) ||
        textIncludesQuery(vasilhame.lote, q)
      ) {
        return true;
      }
    }

    const lote = resolveSaidaItemLote(item, { vasilhame });
    if (textIncludesQuery(lote, q)) return true;
  }

  return false;
}

/** Cliente do booking/saída coincide com o filtro (id ou nome). */
export function bookingMatchesCliente(booking, saida, cliente) {
  if (!cliente || String(cliente.id) === 'all') return true;

  const selectedId = String(cliente.id || '').trim();
  const bookingId = String(booking?.cliente_id || saida?.cliente_id || '').trim();
  if (selectedId && bookingId && selectedId === bookingId) return true;

  const selectedNome = normalizeText(cliente.nome);
  const bookingNome = normalizeText(booking?.cliente_nome || saida?.cliente_nome);
  return Boolean(selectedNome && bookingNome && selectedNome === bookingNome);
}

/**
 * Combina busca textual e filtro de cliente.
 * Sem texto e sem cliente, o card permanece visível.
 */
export function bookingMatchesGradeFilter(
  booking,
  { query, cliente, saidasById, vasilhames } = {}
) {
  const saida = saidasById?.get?.(String(booking?.saida_id)) || null;
  if (!bookingMatchesCliente(booking, saida, cliente)) return false;
  if (!normalizeGradeSearch(query)) return true;
  return saidaMatchesGradeSearch(saida, query, vasilhames);
}
