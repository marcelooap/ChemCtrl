/**
 * Diagnóstico SOMENTE LEITURA das tabelas t_vasilhames, ind_lista_vasilhames
 * e ind_composicao_vasilhame para planejamento da unificação em 01_vasilhames.
 * Não realiza nenhuma escrita no banco.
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
const key = env.VITE_CHEMFLOW_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNwemlibnd5dHVrY2d4ZWFtZmhwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE3NTcyMjksImV4cCI6MjA5NzMzMzIyOX0.28Y66Ba_u1GyQNnDpsdPXLiGHvcn_BkjGOyHsBPSqR0';

const headers = { apikey: key, Authorization: `Bearer ${key}` };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function fetchAll(table) {
  const pageSize = 1000;
  let from = 0;
  const rows = [];
  for (;;) {
    const res = await fetch(`${url}/rest/v1/${table}?select=*&order=id.asc&offset=${from}&limit=${pageSize}`, { headers });
    if (!res.ok) {
      return { error: `${res.status}: ${await res.text()}`, rows: [] };
    }
    const batch = await res.json();
    rows.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }
  return { error: null, rows };
}

function countBy(rows, fn) {
  const m = {};
  for (const r of rows) {
    const k = String(fn(r) ?? '(null)');
    m[k] = (m[k] || 0) + 1;
  }
  return m;
}

async function main() {
  const [tVas, indVas, indComp, transb, prods] = await Promise.all([
    fetchAll('t_vasilhames'),
    fetchAll('ind_lista_vasilhames'),
    fetchAll('ind_composicao_vasilhame'),
    fetchAll('t_transbordos'),
    fetchAll('01_lista_producoes'),
  ]);

  if (tVas.error) console.error('ERRO t_vasilhames:', tVas.error);
  if (indVas.error) console.error('ERRO ind_lista_vasilhames:', indVas.error);
  if (indComp.error) console.error('ERRO ind_composicao_vasilhame:', indComp.error);

  const tv = tVas.rows;
  const iv = indVas.rows;
  const ic = indComp.rows;
  const tbById = new Map(transb.rows.map((r) => [String(r.id), r]));
  const prodById = new Map(prods.rows.map((r) => [String(r.id), r]));

  const tvIds = new Set(tv.map((r) => String(r.id).toLowerCase()));
  const ivIds = new Set(iv.map((r) => String(r.id).toLowerCase()));
  const idCollisions = [...tvIds].filter((id) => ivIds.has(id));

  const ivInvalidUuid = iv.filter((r) => !UUID_RE.test(String(r.id || '')));
  const icInvalidContainerUuid = ic.filter((r) => !UUID_RE.test(String(r.container_id || '')));
  const icOrphans = ic.filter((r) => !ivIds.has(String(r.container_id || '').toLowerCase()));

  // Grouping ind_composicao_vasilhame by container_id
  const compByContainer = new Map();
  for (const c of ic) {
    const cid = String(c.container_id || '').toLowerCase();
    const list = compByContainer.get(cid) || [];
    list.push(c);
    compByContainer.set(cid, list);
  }

  let multiOpContainers = 0;
  let dupOpInComp = 0;
  let volDivergences = 0;
  const volDivSamples = [];
  for (const v of iv) {
    const cid = String(v.id || '').toLowerCase();
    const comps = compByContainer.get(cid) || [];
    if (comps.length > 1) {
      const distinctOps = new Set(comps.map((c) => `${c.production_id || ''}|${c.op_number || ''}`));
      if (distinctOps.size > 1) multiOpContainers++;
      if (distinctOps.size < comps.length) dupOpInComp++;
    }
    if (comps.length > 0) {
      const sumVol = comps.reduce((s, c) => s + (Number(c.volume) || 0), 0);
      const cVol = Number(v.volume) || 0;
      if (Math.abs(sumVol - cVol) > 0.05) {
        volDivergences++;
        if (volDivSamples.length < 10) {
          volDivSamples.push({ id: v.id, op: v.op_number, placa: v.container_number, status: v.status, vol_container: cVol, soma_comp: Number(sumVol.toFixed(3)), qtd_comp: comps.length });
        }
      }
    }
  }

  // t_vasilhames composicao keys inspection
  const tvCompKeys = new Set();
  let tvWithComp = 0;
  let tvWithPkgExits = 0;
  let tvMissingNumeroOpWithTransbordo = 0;
  let tvOrphanTransbordo = 0;
  let tvSampleComp = null;
  for (const r of tv) {
    const comp = Array.isArray(r.composicao) ? r.composicao : [];
    if (comp.length > 0) {
      tvWithComp++;
      if (!tvSampleComp) tvSampleComp = comp[0];
      for (const item of comp) {
        if (item && typeof item === 'object') {
          Object.keys(item).forEach((k) => tvCompKeys.add(k));
        }
      }
    }
    if (Array.isArray(r.package_exits) && r.package_exits.length > 0) tvWithPkgExits++;
    if (r.transbordo_id && !r.numero_op) tvMissingNumeroOpWithTransbordo++;
    if (r.transbordo_id && !tbById.has(String(r.transbordo_id))) tvOrphanTransbordo++;
  }

  // ind_lista_vasilhames inspection
  let ivWithPkgExits = 0;
  let ivOrphanProd = 0;
  let ivWithoutComp = 0;
  for (const r of iv) {
    if (Array.isArray(r.package_exits) && r.package_exits.length > 0) ivWithPkgExits++;
    if (r.production_id && !prodById.has(String(r.production_id))) ivOrphanProd++;
    if (!compByContainer.has(String(r.id || '').toLowerCase())) ivWithoutComp++;
  }

  const report = {
    t_vasilhames: {
      total: tv.length,
      colunas_live: tv[0] ? Object.keys(tv[0]) : [],
      por_status: countBy(tv, (r) => r.status),
      por_origem: countBy(tv, (r) => r.origem),
      com_numero_op: tv.filter((r) => r.numero_op).length,
      com_transbordo_id: tv.filter((r) => r.transbordo_id).length,
      com_transbordo_id_sem_numero_op: tvMissingNumeroOpWithTransbordo,
      transbordo_id_orfao: tvOrphanTransbordo,
      com_placa: tv.filter((r) => r.placa).length,
      com_barril: tv.filter((r) => r.barril).length,
      com_composicao: tvWithComp,
      chaves_composicao: [...tvCompKeys],
      exemplo_composicao: tvSampleComp,
      com_package_exits: tvWithPkgExits,
      com_original_package_qty: tv.filter((r) => r.original_package_qty != null).length,
      soma_volume_total: Number(tv.reduce((s, r) => s + (Number(r.volume) || 0), 0).toFixed(3)),
      soma_volume_patio: Number(tv.filter((r) => r.status === 'No Pátio').reduce((s, r) => s + (Number(r.volume) || 0), 0).toFixed(3)),
    },
    ind_lista_vasilhames: {
      total: iv.length,
      colunas_live: iv[0] ? Object.keys(iv[0]) : [],
      por_status: countBy(iv, (r) => r.status),
      com_op_number: iv.filter((r) => r.op_number).length,
      com_production_id: iv.filter((r) => r.production_id).length,
      production_id_orfao: ivOrphanProd,
      com_placa: iv.filter((r) => r.container_number).length,
      com_barril: iv.filter((r) => r.barril_number).length,
      sem_composicao_em_ind_comp: ivWithoutComp,
      com_composicao_em_ind_comp: iv.length - ivWithoutComp,
      com_multiplas_ops: multiOpContainers,
      com_op_duplicada_em_comp: dupOpInComp,
      divergencia_volume_vs_comp: volDivergences,
      amostra_divergencia_volume: volDivSamples,
      com_package_exits: ivWithPkgExits,
      com_original_package_qty: iv.filter((r) => r.original_package_qty != null).length,
      ids_nao_uuid: ivInvalidUuid.length,
      amostra_ids_nao_uuid: ivInvalidUuid.slice(0, 5).map((r) => r.id),
      soma_volume_total: Number(iv.reduce((s, r) => s + (Number(r.volume) || 0), 0).toFixed(3)),
      soma_volume_patio: Number(iv.filter((r) => r.status === 'No Pátio').reduce((s, r) => s + (Number(r.volume) || 0), 0).toFixed(3)),
    },
    ind_composicao_vasilhame: {
      total: ic.length,
      colunas_live: ic[0] ? Object.keys(ic[0]) : [],
      orfaos_sem_vasilhame: icOrphans.length,
      container_id_nao_uuid: icInvalidContainerUuid.length,
      soma_volume: Number(ic.reduce((s, r) => s + (Number(r.volume) || 0), 0).toFixed(3)),
      soma_initial_volume: Number(ic.reduce((s, r) => s + (Number(r.initial_volume) || 0), 0).toFixed(3)),
    },
    colisoes_id_entre_t_e_ind: idCollisions.length,
  };

  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
