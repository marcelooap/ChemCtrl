/**
 * fetchPagedRanges deve devolver exatamente o mesmo que a paginação sequencial.
 * Executar: node src/shared/lib/fetchPagedRanges.test.mjs
 */
import assert from 'node:assert/strict';
import { fetchPagedRanges } from './fetchPagedRanges.js';

function makeSource(total) {
  const calls = [];
  const fetchPage = async (from, size) => {
    calls.push([from, size]);
    await new Promise((r) => setTimeout(r, 1));
    const rows = [];
    for (let i = from; i < Math.min(from + size, total); i += 1) rows.push(i);
    return rows;
  };
  return { fetchPage, calls };
}

async function sequential(total, batchSize, hardCap, start = 0) {
  const { fetchPage } = makeSource(total);
  const all = [];
  for (let from = start; all.length < hardCap; from += batchSize) {
    const size = Math.min(batchSize, hardCap - all.length);
    const rows = await fetchPage(from, size);
    all.push(...rows);
    if (rows.length < size) break;
  }
  return all;
}

const scenarios = [
  { total: 0, batchSize: 500, hardCap: 20000 },
  { total: 1, batchSize: 500, hardCap: 20000 },
  { total: 499, batchSize: 500, hardCap: 20000 },
  { total: 500, batchSize: 500, hardCap: 20000 },
  { total: 501, batchSize: 500, hardCap: 20000 },
  { total: 1500, batchSize: 500, hardCap: 20000 },
  { total: 1501, batchSize: 500, hardCap: 20000 },
  { total: 4321, batchSize: 500, hardCap: 20000 },
  { total: 4321, batchSize: 500, hardCap: 700 },
  { total: 4321, batchSize: 500, hardCap: 2000 },
  { total: 1000, batchSize: 1000, hardCap: Number.POSITIVE_INFINITY },
  { total: 2500, batchSize: 1000, hardCap: Number.POSITIVE_INFINITY },
  { total: 2000, batchSize: 500, hardCap: 20000, start: 500 },
];

for (const s of scenarios) {
  const expected = await sequential(s.total, s.batchSize, s.hardCap, s.start ?? 0);
  const { fetchPage, calls } = makeSource(s.total);
  const got = await fetchPagedRanges(fetchPage, {
    start: s.start ?? 0,
    batchSize: s.batchSize,
    hardCap: s.hardCap,
  });
  assert.deepEqual(got, expected, `rows divergem em ${JSON.stringify(s)}`);
  // 1ª página sempre sozinha: tabelas pequenas custam um único round-trip.
  if (s.total < s.batchSize) assert.equal(calls.length, 1);
}

// Abort entre ondas
{
  let aborted = false;
  const { fetchPage } = makeSource(5000);
  await assert.rejects(
    fetchPagedRanges(
      async (from, size) => {
        const rows = await fetchPage(from, size);
        aborted = true;
        return rows;
      },
      {
        batchSize: 500,
        hardCap: 20000,
        isAborted: () => aborted,
        onAborted: () => {
          throw new Error('abortado');
        },
      }
    ),
    /abortado/
  );
}

// Erro propaga
await assert.rejects(
  fetchPagedRanges(
    async (from) => {
      if (from > 0) throw new Error('falha');
      return new Array(500).fill(0);
    },
    { batchSize: 500, hardCap: 5000 }
  ),
  /falha/
);

console.log('fetchPagedRanges: ok');
