const IND_MP_GRUPO_PREFIX = "INDMP:";

export function entradaByIdMap(entradas) {
  const map = new Map();
  for (const entrada of entradas || []) {
    if (entrada?.id != null) map.set(String(entrada.id), entrada);
  }
  return map;
}

/**
 * Espelho de estoque_mp em t_estoque.
 * Pertence ao módulo Industrialização e não deve aparecer nas telas de estoque do Transbordo.
 */
function origemMateriaPrima(origem) {
  return origem === "industrializacao" || origem === "MATERIA_PRIMA";
}

export function isMateriaPrimaIndustrializacao(item, entrada) {
  if (origemMateriaPrima(item?.origem) || origemMateriaPrima(entrada?.origem)) {
    return true;
  }
  if (
    String(item?.grupo_entrada || "").startsWith(IND_MP_GRUPO_PREFIX) ||
    String(entrada?.grupo_entrada || "").startsWith(IND_MP_GRUPO_PREFIX)
  ) {
    return true;
  }
  const lotes = [
    ...(Array.isArray(item?.lotes) ? item.lotes : []),
    ...(Array.isArray(entrada?.lotes) ? entrada.lotes : []),
  ];
  return lotes.some((lote) => lote?.ind_mp_id);
}

/**
 * Coleta os IDs de entradas/estoques que pertencem a matérias-primas da
 * Industrialização (origem = MATERIA_PRIMA em 01_estoque_produtos).
 */
export function buildMateriaPrimaEstoqueIdSet(stocksInd = []) {
  const ids = new Set();
  for (const stock of stocksInd || []) {
    if (!stock) continue;
    if (stock.estoque_produtos_id != null) ids.add(String(stock.estoque_produtos_id));
    if (stock.legacy_estoque_id) ids.add(String(stock.legacy_estoque_id));
    if (stock.legacy_entrada_id) ids.add(String(stock.legacy_entrada_id));
    if (stock.id) ids.add(String(stock.id));
  }
  return ids;
}

/**
 * True quando toda a composição do vasilhame veio de entradas de matéria-prima
 * da Industrialização (ex.: transbordo interno de MP como DOWSIL 9902/9945).
 * Esses vasilhames não devem ser ofertados como produto acabado em saídas comuns.
 */
export function isVasilhameDeMateriaPrima(vasilhame, mpEstoqueIds) {
  if (!vasilhame || !mpEstoqueIds || mpEstoqueIds.size === 0) return false;
  const comp = Array.isArray(vasilhame.composicao) ? vasilhame.composicao : [];
  if (comp.length === 0) return false;
  return comp.every((entry) => {
    const estId = entry?.estoque_id != null ? String(entry.estoque_id) : "";
    const entId = entry?.entrada_id != null ? String(entry.entrada_id) : "";
    return (estId && mpEstoqueIds.has(estId)) || (entId && mpEstoqueIds.has(entId));
  });
}
