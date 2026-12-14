import { entities } from '@transbordo/services/entities';
import { filtracaoTemSae } from '@transbordo/lib/filtracao';

/**
 * Conta tanques de filtração ainda sem resultado SAE (aba Pendente).
 * Consulta leve — sem align/persist — para badge no hub do Painel.
 */
export async function countFiltracaoPendentes() {
  const rows = await entities.filtracoes.list('-created_date');
  if (!Array.isArray(rows)) return 0;
  return rows.filter((row) => !filtracaoTemSae(row)).length;
}
