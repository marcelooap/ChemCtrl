/**
 * 09 — IND secondary: movimentos_mp, transferencias_ind
 * Uso: node database/migration/09_ind_secondary.mjs
 */
import { getClients } from './lib/client.mjs';
import { fetchAllRows } from './lib/paginate.mjs';
import { upsertBatch } from './lib/upsert.mjs';
import { buildIdMap, loadMap } from './lib/id-map.mjs';
import { transformIndRow } from './lib/remap.mjs';

async function main() {
  console.log('=== 09 ind secondary ===');
  const { source, target } = getClients();

  // movimentos_mp (ind_retornos_perdas) — FK stock_id → estoque_mp
  {
    const rows = await fetchAllRows(source, 'ind_retornos_perdas');
    console.log(`origem ind_retornos_perdas: ${rows.length}`);
    const idMap = buildIdMap(
      'movimentos_mp',
      rows.map((r) => r.id)
    );
    const estoqueMap = loadMap('estoque_mp');
    const mapped = rows.map((row) =>
      transformIndRow(row, {
        idMap,
        context: 'movimentos_mp',
        fks: [{ map: estoqueMap, fields: ['stock_id'], required: false }],
      })
    );
    await upsertBatch(target, 'movimentos_mp', mapped, {
      onConflict: 'id',
      ignoreDuplicates: true,
    });
  }

  // transferencias_ind (ind_transbordo_ind)
  {
    const rows = await fetchAllRows(source, 'ind_transbordo_ind');
    console.log(`origem ind_transbordo_ind: ${rows.length}`);
    const idMap = buildIdMap(
      'transferencias_ind',
      rows.map((r) => r.id)
    );
    const mapped = rows.map((row) =>
      transformIndRow(row, { idMap, context: 'transferencias_ind' })
    );
    await upsertBatch(target, 'transferencias_ind', mapped, {
      onConflict: 'id',
      ignoreDuplicates: true,
    });
  }

  console.log('09 OK.');
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
