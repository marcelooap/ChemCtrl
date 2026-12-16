import assert from 'node:assert/strict';
import {
  createTransferRelationLookup,
  containersOfTransferDestination,
  isSameTransferFamily,
  resolveContainerDisplayOp,
  transferCodeFamily,
} from './containerTransferIndex.js';

assert.equal(transferCodeFamily('TB10-2'), 'TB10');
assert.equal(transferCodeFamily('TB10'), 'TB10');
assert.equal(transferCodeFamily('TB100'), 'TB100');
assert.equal(isSameTransferFamily('TB10', 'TB10-2'), true);
assert.equal(isSameTransferFamily('TB10', 'TB100'), false);

const tb10 = {
  id: 'tb-10',
  transfer_number: 'TB10',
  product: 'PRODUTO A',
  date: '2026-06-01',
  destinations: [{ type: 'Transbordo', placa: 'TK-01', barril: '' }],
  origins: [],
};
const tb10b = {
  id: 'tb-10-2',
  transfer_number: 'TB10-2',
  product: 'PRODUTO A',
  date: '2026-08-12',
  destinations: [{ type: 'Transbordo', placa: 'TK-22', barril: '1' }],
  origins: [],
};

const destTb10 = {
  id: 'c-10',
  op_number: 'TB10',
  container_number: 'TK-01',
  barril_number: '',
  product: 'PRODUTO A',
  created_date: '2026-06-01',
};
const destTb102 = {
  id: 'c-10-2',
  op_number: 'TB10',
  container_number: 'TK-22',
  barril_number: '1',
  product: 'PRODUTO A',
  created_date: '2026-08-12',
};

const lookup = createTransferRelationLookup([tb10, tb10b]);

const rel10 = lookup(destTb10);
assert.equal(rel10?.transfer?.transfer_number, 'TB10');
assert.equal(resolveContainerDisplayOp(destTb10, rel10), 'TB10');

const rel102 = lookup(destTb102);
assert.equal(rel102?.role, 'destino');
assert.equal(rel102?.transfer?.transfer_number, 'TB10-2');
assert.equal(resolveContainerDisplayOp(destTb102, rel102), 'TB10-2');

const dests = containersOfTransferDestination(
  [destTb10, destTb102],
  tb10b,
  [tb10, tb10b]
);
assert.deepEqual(dests.map((c) => c.id), ['c-10-2']);

const destLate = {
  ...destTb102,
  id: 'c-10-2-late',
  created_date: '2026-09-01',
};
const relLate = lookup(destLate);
assert.equal(relLate?.transfer?.transfer_number, 'TB10-2');

console.log('containerTransferIndex.test.mjs ok');
