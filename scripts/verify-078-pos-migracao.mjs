import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const env = {};
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '');
  }
  return env;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...loadEnv(path.join(root, '.env')), ...process.env };
const headers = {
  apikey: env.VITE_CHEMFLOW_SUPABASE_ANON_KEY,
  Authorization: `Bearer ${env.VITE_CHEMFLOW_SUPABASE_ANON_KEY}`,
};

async function main() {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const r = await fetch(
      `${env.VITE_CHEMFLOW_SUPABASE_URL}/rest/v1/estoque_produtos?select=*&order=id.asc&offset=${from}&limit=1000`,
      { headers }
    );
    if (!r.ok) throw new Error(`PostgREST ${r.status}: ${await r.text()}`);
    const b = await r.json();
    rows.push(...b);
    if (b.length < 1000) break;
  }

  const cols = Object.keys(rows[0] || {});
  let neg = 0;
  let over = 0;
  let divFinal = 0;
  let divBaixado = 0;
  let badTipo = 0;
  let tanqueMpCount = 0;
  let sumIni = 0;
  let sumEmb = 0;
  let sumTanq = 0;
  let sumTanka = 0;
  let sumFinal = 0;
  let sumBaix = 0;

  for (const r of rows) {
    const si = Number(r.saldo_inicial || 0);
    const se = Number(r.saldo_embalado || 0);
    const st = Number(r.saldo_tanque || 0);
    const stk = Number(r.saldo_tanka || 0);
    const sf = Number(r.saldo_final || 0);
    const sb = Number(r.saldo_baixado || 0);
    sumIni += si;
    sumEmb += se;
    sumTanq += st;
    sumTanka += stk;
    sumFinal += sf;
    sumBaix += sb;
    if (se < 0 || st < 0 || stk < 0 || sf < 0) neg += 1;
    if (se + st + stk > si + 0.001) over += 1;
    if (Math.abs(sf - (se + st + stk)) > 0.001) divFinal += 1;
    if (Math.abs(sb - Math.max(0, si - sf)) > 0.001) divBaixado += 1;
    if (r.tipo_recebimento && !['EMBALADO', 'GRANEL', 'VASILHAME'].includes(r.tipo_recebimento)) {
      badTipo += 1;
    }
    if (r.tanque_mp != null && !(Array.isArray(r.tanque_mp) && r.tanque_mp.length === 0)) {
      tanqueMpCount += 1;
    }
  }

  console.log(
    JSON.stringify(
      {
        total_registros: rows.length,
        total_colunas: cols.length,
        colunas_1_a_12: cols.slice(0, 12),
        colunas_ultimas_8: cols.slice(-8),
        integridade: { neg, over, divFinal, divBaixado, badTipo },
        tanque_mp_preenchidos: tanqueMpCount,
        somas: {
          saldo_inicial: +sumIni.toFixed(3),
          saldo_embalado: +sumEmb.toFixed(3),
          saldo_tanque: +sumTanq.toFixed(3),
          saldo_tanka: +sumTanka.toFixed(3),
          saldo_final: +sumFinal.toFixed(3),
          saldo_baixado: +sumBaix.toFixed(3),
        },
      },
      null,
      2
    )
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
