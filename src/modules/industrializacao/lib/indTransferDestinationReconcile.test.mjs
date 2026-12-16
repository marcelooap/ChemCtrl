import assert from 'node:assert/strict';
import {
  containerCoversTransferDestination,
  findMissingTransferDestinations,
} from './indTransferDestinationMatch.js';

const tb102 = {
  id: 'tb-10-2',
  transfer_number: 'TB10-2',
  origem_modulo: 'INDUSTRIALIZACAO',
  validacao: 'VALIDADO',
  date: '2026-11-30',
  product: 'MULTITREAT DF 15918',
  client: 'CLARIANT',
  destinations: [
    { type: 'Transbordo', placa: '1513031005', barril: '807774-6', volume: 5000 },
    { type: 'Expedição', placa: 'EUW-5939', volume: 1000 },
  ],
};

const previousCycle = {
  id: 'old',
  container_number: '1513031005',
  barril_number: '807774-6',
  product: 'MULTITREAT DF 15918',
  op_number: 'TB49',
  status: 'Expedido',
  created_date: '2026-09-21',
  departure_date: '2026-09-30',
};

assert.equal(
  containerCoversTransferDestination(previousCycle, tb102.destinations[0], tb102),
  false
);

const missing = findMissingTransferDestinations([tb102], [previousCycle]);
assert.equal(missing.length, 1);
assert.equal(missing[0].dest.placa, '1513031005');

const sameOpDifferentBarrel = {
  id: 'tb86',
  container_number: '1513341007',
  barril_number: '807866-1',
  product: 'MULTITREAT DF 15918',
  op_number: 'TB86',
  status: 'Expedido',
  created_date: '2026-10-28',
  departure_date: '2026-11-17',
};
const tb86 = {
  transfer_number: 'TB86',
  origem_modulo: 'INDUSTRIALIZACAO',
  date: '2026-10-28',
  product: 'MULTITREAT DF 15918',
  destinations: [{ type: 'Transbordo', placa: '1513341007', barril: '', volume: 5000 }],
};
assert.equal(
  findMissingTransferDestinations([tb86], [sameOpDifferentBarrel]).length,
  0
);

const patio = {
  id: 'patio',
  container_number: '1513031005',
  barril_number: '807774-6',
  product: 'MULTITREAT DF 15918',
  op_number: 'OP344',
  status: 'No Pátio',
  created_date: '2026-11-20',
};
assert.equal(findMissingTransferDestinations([tb102], [patio]).length, 0);

const laterExit = {
  ...previousCycle,
  id: 'later',
  op_number: 'OP344',
  created_date: '2026-11-30',
  departure_date: '2026-12-05',
  status: 'Expedido',
};
assert.equal(findMissingTransferDestinations([tb102], [laterExit]).length, 0);

const pending = { ...tb102, validacao: 'PENDENTE' };
assert.equal(findMissingTransferDestinations([pending], []).length, 0);

console.log('indTransferDestinationReconcile.test.mjs ok');
