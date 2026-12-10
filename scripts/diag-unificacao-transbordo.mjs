/**
 * Auditoria SOMENTE LEITURA (v2) — parseia JSON strings de ind_transbordo_ind,
 * inspeciona duplicidades TB10, classifica expedições, verifica FKs reversas e
 * analisa estruturas de origens/destinos de ambas as tabelas.
 */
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
    if (!res.ok) return { ok: false, status: res.status, error: await res.text(), rows: [] };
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
    try {
      const parsed = JSON.parse(v);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function norm(s) {
  return String(s ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function summarizeKeys(items) {
  const keyStats = {};
  for (const obj of items) {
    if (!obj || typeof obj !== 'object') continue;
    for (const [k, v] of Object.entries(obj)) {
      if (!keyStats[k]) keyStats[k] = { count: 0, nonEmpty: 0, types: new Set(), samples: [] };
      keyStats[k].count++;
      const empty = v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
      if (!empty) {
        keyStats[k].nonEmpty++;
        keyStats[k].types.add(Array.isArray(v) ? 'array' : typeof v);
        if (keyStats[k].samples.length < 3) {
          const s = typeof v === 'object' ? JSON.stringify(v).slice(0, 120) : String(v).slice(0, 80);
          if (!keyStats[k].samples.includes(s)) keyStats[k].samples.push(s);
        }
      }
    }
  }
  const out = {};
  for (const [k, st] of Object.entries(keyStats)) {
    out[k] = { count: st.count, nonEmpty: st.nonEmpty, types: [...st.types], samples: st.samples };
  }
  return out;
}

async function main() {
  const [indRes, tbRes, vasilhamesRes, estoqueRes, produtosRes, clientesRes, opsRes] = await Promise.all([
    fetchAll('ind_transbordo_ind'),
    fetchAll('t_transbordos'),
    fetchAll('01_vasilhames', 'id,origem,transbordo_id,placa,status'),
    fetchAll('01_estoque_produtos', 'id,origem,transbordo_id,validacao'),
    fetchAll('01_cadastro_produtos', 'id,codigo,produto,cliente_id,cliente_nome,densidade'),
    fetchAll('01_clientes', 'id,nome'),
    fetchAll('usuarios', 'id,nome,email'),
  ]);

  const ind = indRes.rows;
  const tb = tbRes.rows;
  const tbIdSet = new Set(tb.map((r) => String(r.id).toLowerCase()));
  const indIdSet = new Set(ind.map((r) => String(r.id).toLowerCase()));

  // 1. Inspect TB10 duplicates
  console.log('=== TB10 DUPLICATES IN IND_TRANSBORDO_IND ===');
  const tb10s = ind
    .filter((r) => String(r.transfer_number).trim() === 'TB10')
    .sort((a, b) => String(a.created_date).localeCompare(String(b.created_date)));
  for (const r of tb10s) {
    const dests = parseJsonArr(r.destinations);
    console.log({
      id: r.id,
      transfer_number: r.transfer_number,
      date: r.date,
      created_date: r.created_date,
      product: r.product,
      client: r.client,
      destTypes: dests.map((d) => d.type),
    });
  }

  // 2. Inspect ALL ind_transbordo_ind origins and destinations
  const allIndOrigs = [];
  const allIndDests = [];
  const destInnerTypes = {};
  const rowClasses = { only_transbordo: [], only_expedicao: [], mixed: [], empty_dest: [] };

  for (const r of ind) {
    const origs = parseJsonArr(r.origins);
    const dests = parseJsonArr(r.destinations);
    allIndOrigs.push(...origs);
    allIndDests.push(...dests);

    const types = new Set(dests.map((d) => String(d?.type ?? '(sem type)')));
    for (const d of dests) {
      const t = String(d?.type ?? '(sem type)');
      destInnerTypes[t] = (destInnerTypes[t] || 0) + 1;
    }
    const hasExp = [...types].some((t) => norm(t).includes('expedi'));
    const hasNonExp = [...types].some((t) => !norm(t).includes('expedi'));

    if (dests.length === 0) rowClasses.empty_dest.push(r);
    else if (hasExp && hasNonExp) rowClasses.mixed.push(r);
    else if (hasExp) rowClasses.only_expedicao.push(r);
    else rowClasses.only_transbordo.push(r);
  }

  console.log('\n=== IND_TRANSBORDO_IND CLASSIFICATION ===');
  console.log('origins typeof:', typeof ind[0]?.origins, 'destinations typeof:', typeof ind[0]?.destinations);
  console.log('destinations[].type counts:', destInnerTypes);
  console.log({
    only_transbordo: rowClasses.only_transbordo.length,
    only_expedicao: rowClasses.only_expedicao.length,
    mixed: rowClasses.mixed.length,
    empty_dest: rowClasses.empty_dest.length,
  });

  if (rowClasses.mixed.length > 0) {
    console.log('\n=== MIXED ROWS (BOTH TRANSBORDO AND EXPEDIÇÃO) ===');
    for (const r of rowClasses.mixed) {
      console.log({
        id: r.id,
        transfer_number: r.transfer_number,
        date: r.date,
        product: r.product,
        client: r.client,
        origins: parseJsonArr(r.origins),
        destinations: parseJsonArr(r.destinations),
      });
    }
  }

  if (rowClasses.empty_dest.length > 0) {
    console.log('\n=== EMPTY DEST ROWS ===');
    console.log(rowClasses.empty_dest.map((r) => ({ id: r.id, num: r.transfer_number, destinations: r.destinations })));
  }

  console.log('\n=== IND ORIGINS KEYS ===');
  console.log(JSON.stringify(summarizeKeys(allIndOrigs), null, 2));

  console.log('\n=== IND DESTINATIONS KEYS (TRANSBORDO) ===');
  const indTbDests = allIndDests.filter((d) => !norm(d?.type).includes('expedi'));
  console.log('count:', indTbDests.length);
  console.log(JSON.stringify(summarizeKeys(indTbDests), null, 2));

  console.log('\n=== IND DESTINATIONS KEYS (EXPEDIÇÃO) ===');
  const indExpDests = allIndDests.filter((d) => norm(d?.type).includes('expedi'));
  console.log('count:', indExpDests.length);
  console.log(JSON.stringify(summarizeKeys(indExpDests), null, 2));

  console.log('\n=== IND TOP-LEVEL NON-NULL COUNTS ===');
  for (const k of Object.keys(ind[0] || {})) {
    const n = ind.filter((r) => r[k] !== null && r[k] !== undefined && String(r[k]).trim() !== '').length;
    console.log(`  ${k}: ${n}/${ind.length}`);
  }

  // 3. Check t_transbordos origens & destinos keys
  const allTbOrigs = [];
  const allTbDests = [];
  const tbOrigTipos = {};
  const tbDestEmb = {};
  for (const r of tb) {
    for (const o of parseJsonArr(r.origens)) {
      allTbOrigs.push(o);
      tbOrigTipos[String(o?.tipo_origem ?? '(null)')] = (tbOrigTipos[String(o?.tipo_origem ?? '(null)')] || 0) + 1;
    }
    for (const d of parseJsonArr(r.destinos)) {
      allTbDests.push(d);
      tbDestEmb[String(d?.tipo_embalagem ?? '(null)')] = (tbDestEmb[String(d?.tipo_embalagem ?? '(null)')] || 0) + 1;
    }
  }
  console.log('\n=== T_TRANSBORDOS SUMMARY ===');
  console.log('origens.tipo_origem:', tbOrigTipos);
  console.log('destinos.tipo_embalagem:', tbDestEmb);
  console.log('origens keys:', JSON.stringify(summarizeKeys(allTbOrigs), null, 2));

  // 4. Reverse FK references
  const vas = vasilhamesRes.rows;
  const est = estoqueRes.rows;
  console.log('\n=== REVERSE FKS (transbordo_id) ===');
  console.log('01_vasilhames:', {
    total: vas.length,
    withTbId: vas.filter((v) => v.transbordo_id).length,
    inTb: vas.filter((v) => v.transbordo_id && tbIdSet.has(String(v.transbordo_id).toLowerCase())).length,
    inInd: vas.filter((v) => v.transbordo_id && indIdSet.has(String(v.transbordo_id).toLowerCase())).length,
    orphan: vas.filter((v) => v.transbordo_id && !tbIdSet.has(String(v.transbordo_id).toLowerCase()) && !indIdSet.has(String(v.transbordo_id).toLowerCase())).length,
  });
  console.log('01_estoque_produtos:', {
    total: est.length,
    withTbId: est.filter((e) => e.transbordo_id).length,
    inTb: est.filter((e) => e.transbordo_id && tbIdSet.has(String(e.transbordo_id).toLowerCase())).length,
    inInd: est.filter((e) => e.transbordo_id && indIdSet.has(String(e.transbordo_id).toLowerCase())).length,
    orphan: est.filter((e) => e.transbordo_id && !tbIdSet.has(String(e.transbordo_id).toLowerCase()) && !indIdSet.has(String(e.transbordo_id).toLowerCase())).length,
  });

  // 5. Inspect ambiguous products in 01_cadastro_produtos for ind_transbordo_ind
  console.log('\n=== AMBIGUOUS PRODUCTS IN 01_CADASTRO_PRODUTOS ===');
  for (const prodName of ['SISBRAX ACE 75', 'MULTITREAT DF 15918', 'SCW 17350']) {
    const hits = produtosRes.rows.filter((p) => norm(p.produto) === norm(prodName));
    console.log(prodName, hits);
  }

  // 6. Inspect 8 t_transbordos with cliente_id = null
  console.log('\n=== T_TRANSBORDOS WITH cliente_id = NULL ===');
  console.log(
    tb.filter((r) => !r.cliente_id).map((r) => ({
      id: r.id,
      codigo: r.codigo_transbordo,
      cliente_nome: r.cliente_nome,
      produto_nome: r.produto_nome,
    }))
  );

  // 7. Samples of IND transbordo and IND expedicao
  console.log('\n=== SAMPLE IND ONLY_TRANSBORDO ===');
  console.log(JSON.stringify(rowClasses.only_transbordo[0], null, 2));
  console.log('\n=== SAMPLE IND ONLY_EXPEDICAO ===');
  console.log(JSON.stringify(rowClasses.only_expedicao[0], null, 2));
  console.log('\n=== SAMPLE IND ONLY_EXPEDICAO (LAST) ===');
  console.log(JSON.stringify(rowClasses.only_expedicao[rowClasses.only_expedicao.length - 1], null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
