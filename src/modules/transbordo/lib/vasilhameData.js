/**
 * Resolução da data de operação do vasilhame (data do transbordo).
 * Usada por Vasilhames e Filtração para manter a mesma fonte de verdade.
 */

/**
 * Data da operação (transbordo) que gerou o vasilhame; senão, a data de criação.
 * Ordem: transbordo_id → numero_op / composicao.transbordo_codigo → composicao.data → created_at.
 */
export function resolveVasilhameData(vasilhame, transbordos = []) {
  if (!vasilhame) return null;
  if (vasilhame.transbordo_id) {
    const linked = (transbordos || []).find((t) => t.id === vasilhame.transbordo_id);
    if (linked?.data) return linked.data;
  }
  const codigos = new Set(
    [
      vasilhame.numero_op,
      ...(Array.isArray(vasilhame.composicao)
        ? vasilhame.composicao.map((c) => c?.transbordo_codigo)
        : []),
    ]
      .map((c) => String(c || "").trim())
      .filter(Boolean)
  );
  const byCodigo = (transbordos || []).find((t) =>
    codigos.has(String(t.codigo_transbordo || "").trim())
  );
  if (byCodigo?.data) return byCodigo.data;
  const fromComp = (vasilhame.composicao || []).map((c) => c?.data).find(Boolean);
  return fromComp || vasilhame.created_at || vasilhame.created_date || null;
}
