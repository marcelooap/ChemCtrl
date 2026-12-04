/**
 * Adapta Container (Industrialização) ao shape de volume usado nas saídas
 * (alignSaidaItemVolumeToVasilhame / refreshSaidaItemMassaFromVasilhame).
 */
export function containerAsVolumeSource(container) {
  if (!container) return null;
  const volume = Number(container.volume) || 0;
  const net = Number(container.peso_liquido ?? container.net_weight) || 0;
  const gross = Number(container.peso_bruto ?? container.gross_weight) || 0;
  return {
    ...container,
    id: container.id,
    volume,
    densidade: container.densidade ?? container.density ?? "",
    peso_liquido: net,
    peso_bruto: gross,
    placa: container.placa ?? container.container_number ?? "",
    barril: container.barril ?? container.barril_number ?? "",
    lote: container.lote ?? container.lot ?? "",
    capacidade: container.capacidade,
  };
}
