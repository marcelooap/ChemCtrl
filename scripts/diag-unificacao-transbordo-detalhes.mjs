import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const text = fs.readFileSync(filePath, 'utf8');
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    env[key] = val;
  }
  return env;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...loadEnv(path.join(root, '.env')), ...process.env };
const url = env.VITE_CHEMFLOW_SUPABASE_URL || 'https://cpzibnwytukcgxeamfhp.supabase.co';
const key =
  env.VITE_CHEMFLOW_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNwemlibnd5dHVrY2d4ZWFtZmhwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE3NTcyMjksImV4cCI6MjA5NzMzMzIyOX0.28Y66Ba_u1GyQNnDpsdPXLiGHvcn_BkjGOyHsBPSqR0';
const headers = { apikey: key, Authorization: `Bearer ${key}` };

async function fetchAll(table, select = '*') {
  const pageSize = 1000;
  let from = 0;
  const rows = [];
  for (;;) {
    const res = await fetch(`${url}/rest/v1/${encodeURIComponent(table)}?select=${encodeURIComponent(select)}&offset=${from}&limit=${pageSize}`, { headers });
    if (!res.ok) return { ok: false, error: await res.text(), rows: [] };
    const batch = await res.json();
    rows.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }
  return { ok: true, rows };
}

function parseJsonArr(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string' && v.trim()) {
    try { return JSON.parse(v); } catch { return []; }
  }
  return [];
}

async function main() {
  const [indRes, tbRes, clientesRes, vasRes, filtRes] = await Promise.all([
    fetchAll('ind_transbordo_ind'),
    fetchAll('t_transbordos'),
    fetchAll('01_clientes', 'id,nome'),
    fetchAll('01_vasilhames', 'id,origem,numero_op,transbordo_id'),
    fetchAll('t_filtracoes', 'id,transbordo_id,codigo'),
  ]);

  const ind = indRes.rows;
  const tb = tbRes.rows;

  // 1. ARKEMA COATEX in 01_clientes
  console.log('01_clientes matching ARKEMA:', clientesRes.rows.filter((c) => /arkema/i.test(c.nome)));
  console.log('All 01_clientes:', clientesRes.rows.map((c) => `${c.nome} (${c.id})`));

  // 2. Check all 72 Expedições: destinations length, date range, transfer_numbers
  const indExp = [];
  const indTb = [];
  for (const r of ind) {
    const dests = parseJsonArr(r.destinations);
    const isExp = dests.some((d) => String(d?.type || '').toLowerCase().includes('expedi'));
    if (isExp) indExp.push({ ...r, _dests: dests, _origs: parseJsonArr(r.origins) });
    else indTb.push({ ...r, _dests: dests, _origs: parseJsonArr(r.origins) });
  }
  console.log('\nIND Expedições count:', indExp.length);
  console.log('IND Expedições dests.length distribution:', indExp.reduce((m, r) => { m[r._dests.length] = (m[r._dests.length] || 0) + 1; return m; }, {}));
  console.log('IND Expedições origs.length distribution:', indExp.reduce((m, r) => { m[r._origs.length] = (m[r._origs.length] || 0) + 1; return m; }, {}));
  console.log('IND Transbordos count:', indTb.length);
  console.log('IND Transbordos dests.length distribution:', indTb.reduce((m, r) => { m[r._dests.length] = (m[r._dests.length] || 0) + 1; return m; }, {}));
  console.log('IND Transbordos origs.length distribution:', indTb.reduce((m, r) => { m[r._origs.length] = (m[r._origs.length] || 0) + 1; return m; }, {}));

  // Check duplicate codes within IND Transbordos and within IND Expedições
  const countMap = (arr) => {
    const m = {};
    for (const r of arr) m[r.transfer_number] = (m[r.transfer_number] || 0) + 1;
    return Object.entries(m).filter(([, n]) => n > 1);
  };
  console.log('IND Transbordo dup codes:', countMap(indTb));
  console.log('IND Expedicao dup codes:', countMap(indExp));

  // Check 01_vasilhames with numero_op starting with TB
  const vasTb = vasRes.rows.filter((v) => /^TB/i.test(String(v.numero_op || '')));
  console.log('\n01_vasilhames with numero_op TB*:', vasTb.length);
  console.log('  distinct numero_op TB*:', [...new Set(vasTb.map((v) => v.numero_op))].sort());
  const vasTb10 = vasTb.filter((v) => String(v.numero_op).toUpperCase() === 'TB10');
  console.log('  01_vasilhames with numero_op = TB10:', vasTb10.length, vasTb10.slice(0, 6));

  // Check t_filtracoes referencing t_transbordos
  const tbIdSet = new Set(tb.map((r) => r.id));
  const filtWithTb = filtRes.rows.filter((f) => f.transbordo_id);
  console.log('\nt_filtracoes:', {
    total: filtRes.rows.length,
    withTbId: filtWithTb.length,
    inTb: filtWithTb.filter((f) => tbIdSet.has(f.transbordo_id)).length,
    orphan: filtWithTb.filter((f) => !tbIdSet.has(f.transbordo_id)).length,
  });

  // Check t_transbordos.densidade non-standard values
  const badDens = tb.filter((r) => {
    const s = String(r.densidade ?? '').trim();
    if (!s) return false;
    return !/^\d+(\.\d+)?$/.test(s);
  });
  console.log('\nt_transbordos non-dot-numeric densidade:', badDens.length, badDens.slice(0, 10).map((r) => ({ cod: r.codigo_transbordo, dens: r.densidade })));

  // Check ind_transbordo_ind origins container_id against 01_vasilhames.id
  const vasIdSet = new Set(vasRes.rows.map((v) => v.id));
  let origMatchedVas = 0, origUnmatchedVas = 0;
  for (const r of ind) {
    for (const o of parseJsonArr(r.origins)) {
      if (vasIdSet.has(o.container_id)) origMatchedVas++;
      else origUnmatchedVas++;
    }
  }
  console.log('\nind origins container_id -> 01_vasilhames.id:', { matched: origMatchedVas, unmatched: origUnmatchedVas });

  // Check ind_transbordo_ind date values (any time component?)
  const nonMidnight = ind.filter((r) => r.date && !String(r.date).includes('T00:00:00'));
  console.log('ind non-midnight dates:', nonMidnight.length);

  // Check t_transbordos data values (any null?)
  console.log('tb null data:', tb.filter((r) => !r.data).length);
  console.log('ind null date:', ind.filter((r) => !r.date).length);

  // Check if any ind_transbordo_ind.destinations has net_weight vs mass mismatch
  let massMismatch = 0;
  for (const r of ind) {
    for (const d of parseJsonArr(r.destinations)) {
      if (Number(d.mass || 0) !== Number(d.net_weight || 0) && Number(d.net_weight || 0) !== 0) massMismatch++;
    }
  }
  console.log('ind dest mass vs net_weight mismatch (when net_weight!=0):', massMismatch);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
