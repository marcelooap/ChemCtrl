/**
 * Trava de segurança para gravações em massa (updateMany/deleteMany).
 *
 * Os montadores de filtro ignoram chaves com valor vazio. Numa leitura isso só
 * traz linhas a mais; numa alteração ou exclusão, atinge registros que o
 * chamador não pediu. Por isso a gravação é recusada quando falta um critério.
 */
function valorDeFiltroValido(value) {
  if (value === undefined || value === null || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') {
    const operadores = Object.values(value);
    return operadores.length > 0 && operadores.every(valorDeFiltroValido);
  }
  return true;
}

export function assertBulkFilter(query, context = 'gravação em massa') {
  const entries = Object.entries(query || {});
  if (entries.length === 0) {
    throw new Error(`[${context}] Operação recusada: nenhum filtro informado.`);
  }
  const invalidos = entries
    .filter(([, value]) => !valorDeFiltroValido(value))
    .map(([key]) => key);
  if (invalidos.length > 0) {
    throw new Error(
      `[${context}] Operação recusada: filtro sem valor (${invalidos.join(', ')}).`
    );
  }
  return query;
}
