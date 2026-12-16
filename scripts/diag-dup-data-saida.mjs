import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

function loadEnv(filePath) {
  const env = {};
  try {
    for (const line of readFileSync(filePath, "utf8").split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const i = t.indexOf("=");
      if (i < 0) continue;
      let k = t.slice(0, i).trim();
      let v = t.slice(i + 1).trim();
      if (
        (v.startsWith('"') && v.endsWith('"')) ||
        (v.startsWith("'") && v.endsWith("'"))
      ) {
        v = v.slice(1, -1);
      }
      env[k] = v;
    }
  } catch {}
  return env;
}

const env = { ...loadEnv(resolve(".env")), ...loadEnv(resolve(".env.local")) };
const url = (env.VITE_CHEMFLOW_SUPABASE_URL || "")
  .replace(/\/+$/, "")
  .replace(/\/rest\/v1$/i, "");
const sb = createClient(url, env.VITE_CHEMFLOW_SUPABASE_ANON_KEY);

async function fetchAll(table, select = "*") {
  const rows = [];
  const pageSize = 1000;
  let from = 0;
  while (true) {
    const { data, error } = await sb
      .from(table)
      .select(select)
      .range(from, from + pageSize - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return rows;
}

const [vasilhames, transbordos, saidas] = await Promise.all([
  fetchAll(
    "t_vasilhames",
    "id,placa,barril,tipo,status,volume,peso_liquido,lote,numero_op,transbordo_id,data_saida,created_at,updated_at,produto_nome,cliente_nome"
  ),
  fetchAll("t_transbordos", "id,codigo_transbordo,data,created_at"),
  fetchAll("t_saidas", "*"),
]);

const tbById = new Map(transbordos.map((t) => [String(t.id), t]));
const tbByCode = new Map(transbordos.map((t) => [String(t.codigo_transbordo || ""), t]));

const saidasByVid = new Map();
for (const s of saidas) {
  const itens = Array.isArray(s.itens) ? s.itens : [];
  for (const it of itens) {
    const vid = it?.vasilhame_id ? String(it.vasilhame_id) : "";
    if (!vid) continue;
    if (!saidasByVid.has(vid)) saidasByVid.set(vid, []);
    saidasByVid.get(vid).push({
      saida_id: s.id,
      codigo: s.codigo,
      data_programada: s.data_programada,
      status: s.status,
      vasilhame_placa: it?.vasilhame_placa,
      lote: it?.lote,
      volume_solicitado: it?.volume_solicitado,
    });
  }
}

console.log("=== TODOS OS VASILHAMES COM data_saida < tb_data (saída anterior ao envase!) ===");
const anomalies = [];
for (const v of vasilhames) {
  if (!v.data_saida) continue;
  const ds = String(v.data_saida).slice(0, 10);
  const tb = tbById.get(String(v.transbordo_id || "")) || tbByCode.get(String(v.numero_op || ""));
  const tbData = tb?.data ? String(tb.data).slice(0, 10) : null;
  if (tbData && ds < tbData) {
    const linked = saidasByVid.get(String(v.id)) || [];
    anomalies.push({ v, tbData, ds, linked });
  }
}

console.log(`Total encontrados: ${anomalies.length}`);
for (const { v, tbData, ds, linked } of anomalies) {
  const siblings = vasilhames.filter(
    (x) =>
      x.id !== v.id &&
      String(x.placa || "").trim().toUpperCase() === String(v.placa || "").trim().toUpperCase() &&
      String(v.placa || "").trim() !== ""
  );
  console.log(`\n- Placa ${v.placa} | OP ${v.numero_op} | id=${v.id} | tb_data=${tbData} | data_saida=${ds} | status=${v.status} | vol=${v.volume} | prod=${v.produto_nome}`);
  console.log(`  Saídas vinculadas por vid:`, linked);
  console.log(
    `  Outros registros da mesma placa:`,
    siblings.map((s) => {
      const stb = tbById.get(String(s.transbordo_id || "")) || tbByCode.get(String(s.numero_op || ""));
      return {
        id: s.id,
        op: s.numero_op,
        tb_data: stb?.data,
        lote: s.lote,
        status: s.status,
        data_saida: s.data_saida,
        saidas: (saidasByVid.get(String(s.id)) || []).map((x) => x.codigo),
      };
    })
  );
}
