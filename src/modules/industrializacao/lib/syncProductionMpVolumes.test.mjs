import assert from 'node:assert/strict';
import {
  calcProductionVolumeMetricsFromUsed,
  fractionalMetricsPatch,
  planFractionalPackagingSync,
} from './syncProductionMpVolumes.js';

const recipe = {
  raw_materials: [
    { mp_code: '017490', quantity_kg: 4050, percentage: 0 },
    { mp_code: '6602', quantity_kg: 50, percentage: 0 },
  ],
};

const production = {
  id: 'op379',
  op_number: 'OP379',
  volume: 5000,
  density: 0.82,
  mass: 4100,
  fractional_supply: true,
  volume_apontado: 2374.511,
  volume_pendente: 2625.489,
  complement_status: 'Pendente',
  raw_materials_used: [
    { mp_code: '017490', qty_operational: 715.376 },
    { mp_code: '6602', qty_operational: 2.46 },
  ],
};

const metrics = calcProductionVolumeMetricsFromUsed(production, recipe);
assert.equal(metrics.volume_apontado, 875.41);
assert.equal(metrics.volume_pendente, 4124.59);

const patch = fractionalMetricsPatch(production, metrics);
assert.equal(patch.volume_apontado, 875.41);
assert.equal(patch.volume_pendente, 4124.59);
assert.equal(patch.complement_status, undefined);

const container = {
  id: 'vas-1',
  production_id: 'op379',
  op_number: 'OP379',
  container_number: 'OEGU921053',
  volume: 2355,
  tare: 2600,
  status: 'No Pátio',
  type: 'Contentor',
};
const origin = {
  id: 'orig-1',
  container_id: 'vas-1',
  production_id: 'op379',
  op_number: 'OP379',
  volume: 2355,
  initial_volume: 2355,
};

const plan = planFractionalPackagingSync({
  production: { ...production, volume_pendente: 4124.59 },
  previousApontado: 2374.511,
  nextApontado: 875.41,
  containers: [container],
  origins: [origin],
  transfers: [],
  requireCloserToPrevious: true,
});
assert.equal(plan.length, 1);
assert.equal(plan[0].nextShare, 875.41);
assert.equal(plan[0].nextContainerVolume, 875.41);
assert.equal(plan[0].containerPatch.net_weight, Math.round(875.41 * 0.82));

const skippedTransfer = planFractionalPackagingSync({
  production,
  previousApontado: 2374.511,
  nextApontado: 875.41,
  containers: [container],
  origins: [origin],
  transfers: [{ origins: [{ container_id: 'vas-1', volume_used: 100 }] }],
});
assert.equal(skippedTransfer.length, 0);

const alreadyAligned = planFractionalPackagingSync({
  production: { ...production, volume_apontado: 875.41 },
  previousApontado: 875.41,
  nextApontado: 875.41,
  containers: [{ ...container, volume: 875.41 }],
  origins: [{ ...origin, volume: 875.41, initial_volume: 875.41 }],
});
assert.equal(alreadyAligned.length, 0);

console.log('syncProductionMpVolumes.test.mjs ok');
