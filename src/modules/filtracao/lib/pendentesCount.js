import { entities } from '@transbordo/services/entities';
import {
  filtracaoTemSae,
  listFiltracoesOperacionais,
} from '@transbordo/lib/filtracao';

/**
 * Conta tanques de filtração ainda sem resultado SAE (aba Pendente).
 * Ignora cabeçalhos de validação, que não são tanques do pátio.
 */
export async function countFiltracaoPendentes() {
  const rows = await listFiltracoesOperacionais(entities, '-created_date');
  if (!Array.isArray(rows)) return 0;
  return rows.filter((row) => !filtracaoTemSae(row)).length;
}
