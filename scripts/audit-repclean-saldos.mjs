/**
 * Auditoria completa REPCLEAN: entrada vs consumo rotulado por lote,
 * saldo tanque UI vs físico pátio, e overdraw por tanka.
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

function loadEnv(filePath) {
  const env = {};
  try {
    const raw = readFileSync(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      env[key] = value;
    }
  } catch {}
  return env;
}

const env = { ...loadEnv(resolve(".env")), ...loadEnv(resolve(".env.local")) };
const url = (env.VITE_CHEMFLOW_SUPABASE_URL || env.VITE_SUPABASE_URL || "")
  .replace(/\/+$/, "")
  .replace(/\/rest\/v1$/i, "");
const key = env.VITE_CHEMFLOW_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
const sb = createClient(url, key);

function roundVolume(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000) / 1000;
}

function norm(s) {
  return String(s || "").trim().toUpperCase();
}

function matchesTanka(ref, tankaCodigo) {
  const c = norm(tankaCodigo);
  if (!c || !ref) return false;
  if (norm(ref.tanka_codigo) === c) return true;
  if (norm(ref.placa) === c) return true;
  const entrada = norm(ref.entrada_codigo);
  if (entrada === c) return true;
  if (
    entrada.startsWith(`${c} `) ||
    entrada.startsWith(`${c}—`) ||
    entrada.startsWith(`${c}-`)
  ) {
    return true;
  }
  return false;
}

const { data: estoques, error: eEst } = await sb
  .from("estoque_produtos")
  .select(
    "id,legacy_estoque_id,codigo_estoque,lote,saldo_inicial,saldo_final,produto_codigo,produto_nome,id_entrada,densidade,tipo_recebimento,origem"
  )
  .ilike("produto_nome", "%REPCLEAN%")
  .eq("origem", "ARMAZENAGEM")
  .order("codigo_estoque");
if (eEst) throw new Error(eEst.message);

const allTb = [];
for (let offset = 0; offset < 8000; offset += 1000) {
  const { data, error } = await sb
    .from("t_transbordos")
    .select(
      "id,codigo_transbordo,data,created_at,origens,destinos,densidade,produto_nome"
    )
    .order("created_at", { ascending: true })
    .range(offset, offset + 999);
  if (error) throw new Error(error.message);
  if (!data?.length) break;
  allTb.push(...data);
  if (data.length < 1000) break;
}

const { data: vasilhames } = await sb
  .from("t_vasilhames")
  .select(
    "id,placa,barril,tipo,status,volume,lote,composicao,codigo,produto_nome,data_saida"
  )
  .ilike("produto_nome", "%REPCLEAN%")
  .limit(2000);

const patio = (vasilhames || []).filter(
  (v) =>
    (v.tipo || "") !== "Tankagem" &&
    (v.status || "No Pátio") === "No Pátio" &&
    (v.data_saida == null || String(v.data_saida).trim() === "")
);

function volLoteInVas(v, lote) {
  const comp = Array.isArray(v.composicao) ? v.composicao : [];
  const fromComp = comp
    .filter((c) => norm(c.lote) === norm(lote))
    .reduce((s, c) => s + Number(c.quantidade_l || 0), 0);
  if (fromComp > 0) return roundVolume(fromComp);
  if (norm(v.lote) === norm(lote)) return roundVolume(v.volume);
  return 0;
}

const loteReports = [];

for (const est of estoques || []) {
  const lote = est.lote;
  if (!lote) continue;
  const entrada = roundVolume(est.saldo_inicial);

  // Consumo rotulado em origens tanka
  let consumoTanka = 0;
  const consumoOps = [];
  for (const t of allTb) {
    for (const o of t.origens || []) {
      if ((o.tipo_origem || "") !== "tanka") continue;
      const slices =
        Array.isArray(o.lotes_retirados) && o.lotes_retirados.length
          ? o.lotes_retirados
          : [{ lote: o.lote, volume_retirado: o.volume_retirado }];
      for (const s of slices) {
        if (norm(s.lote) !== norm(lote)) continue;
        const vol = roundVolume(s.volume_retirado);
        consumoTanka = roundVolume(consumoTanka + vol);
        consumoOps.push({
          op: t.codigo_transbordo,
          tanka: o.tanka_codigo || o.entrada_codigo,
          vol,
        });
      }
    }
  }

  // Fill para tankagem
  let fillTanka = 0;
  const fillOps = [];
  for (const t of allTb) {
    const origHas =
      (t.origens || []).some((o) => norm(o.lote) === norm(lote)) ||
      (t.origens || []).some((o) =>
        (o.lotes_retirados || []).some((l) => norm(l.lote) === norm(lote))
      );
    for (const d of t.destinos || []) {
      if ((d.tipo_embalagem || "") !== "Tankagem") continue;
      const comps = d.composicao || [];
      let vol = 0;
      if (comps.length) {
        vol = comps
          .filter((c) => norm(c.lote) === norm(lote))
          .reduce((s, c) => s + Number(c.quantidade_l || 0), 0);
      } else if (norm(d.lote) === norm(lote) || origHas) {
        // se origem única do lote, atribui volume do destino
        const onlyThis = (t.origens || []).every(
          (o) =>
            norm(o.lote) === norm(lote) ||
            !(o.lote || "").trim() ||
            (o.lotes_retirados || []).every((l) => norm(l.lote) === norm(lote))
        );
        if (norm(d.lote) === norm(lote) || (origHas && onlyThis)) {
          vol = Number(d.volume || d.volume_total || 0);
        }
      }
      if (vol > 0) {
        fillTanka = roundVolume(fillTanka + vol);
        fillOps.push({
          op: t.codigo_transbordo,
          tanka: d.tanka_codigo || d.placa,
          vol: roundVolume(vol),
        });
      }
    }
  }

  const patioVol = roundVolume(
    patio.reduce((s, v) => s + volLoteInVas(v, lote), 0)
  );
  const patioCount = patio.filter((v) => volLoteInVas(v, lote) > 0).length;
  const patioPlacas = patio
    .filter((v) => volLoteInVas(v, lote) > 0)
    .map((v) => ({
      placa: v.placa,
      vol: volLoteInVas(v, lote),
      lote_campo: v.lote,
      op: v.codigo,
    }));

  const overdrawVsEntrada = roundVolume(Math.max(0, consumoTanka - entrada));
  const overdrawVsFill = roundVolume(Math.max(0, consumoTanka - fillTanka));

  loteReports.push({
    codigo_estoque: est.codigo_estoque,
    legacy_id: est.legacy_estoque_id,
    lote,
    entrada,
    saldo_final_db: est.saldo_final,
    fill_tanka: fillTanka,
    consumo_tanka_rotulado: consumoTanka,
    overdraw_vs_entrada: overdrawVsEntrada,
    overdraw_vs_fill: overdrawVsFill,
    patio_vol: patioVol,
    patio_count: patioCount,
    patio_placas: patioPlacas,
    fill_ops: fillOps,
    consumo_ops: consumoOps,
  });
}

const problems = loteReports.filter(
  (r) =>
    r.overdraw_vs_entrada > 0.001 ||
    r.overdraw_vs_fill > 0.001 ||
    (r.patio_count > 0 &&
      Math.abs(r.patio_vol - r.patio_count * 5000) > 1 &&
      r.codigo_estoque === 625)
);

// Focus items
const focus = loteReports.filter((r) =>
  [249, 625, 660, 578, 549, 531, 522, 514].includes(r.codigo_estoque)
);

// T525 detail
const t525 = allTb.find((t) => t.codigo_transbordo === "T525");
const t504 = allTb.find((t) => t.codigo_transbordo === "T504");
const t510 = allTb.find((t) => t.codigo_transbordo === "T510");

function summarizeOp(t) {
  if (!t) return null;
  return {
    id: t.id,
    data: t.data,
    created_at: t.created_at,
    origens: (t.origens || []).map((o) => ({
      tipo: o.tipo_origem,
      tanka: o.tanka_codigo || o.entrada_codigo,
      lote: o.lote,
      vol: o.volume_retirado,
      lotes_retirados: o.lotes_retirados,
    })),
    destinos: (t.destinos || []).map((d) => ({
      tipo: d.tipo_embalagem,
      placa: d.placa || d.tanka_codigo,
      lote: d.lote,
      vol: d.volume || d.volume_total,
      composicao: d.composicao,
    })),
  };
}

// Replay TANKA 32 layers around T504/T510/T525
function replayTanka(tanka, untilCodigoExclusive = null) {
  const map = new Map();
  const until = untilCodigoExclusive
    ? allTb.find((t) => t.codigo_transbordo === untilCodigoExclusive)
    : null;
  const untilMs = until ? new Date(until.created_at).getTime() : Infinity;

  const add = (lote, vol) => {
    const v = roundVolume(vol);
    if (v <= 0) return;
    const k = (lote || "").trim() || "—";
    map.set(k, roundVolume((map.get(k) || 0) + v));
  };
  const subFifo = (vol) => {
    let rem = roundVolume(vol);
    for (const [k, qty] of map) {
      if (rem <= 0) break;
      const avail = Math.max(0, roundVolume(qty));
      const take = Math.min(avail, rem);
      map.set(k, roundVolume(avail - take));
      rem = roundVolume(rem - take);
    }
  };
  const subLote = (lote, vol) => {
    const k = (lote || "").trim() || "—";
    const v = roundVolume(vol);
    if (map.has(k)) {
      const avail = Math.max(0, roundVolume(map.get(k) || 0));
      const take = Math.min(avail, v);
      map.set(k, roundVolume(avail - take));
      const left = roundVolume(v - take);
      if (left > 0) subFifo(left);
      return;
    }
    subFifo(v);
  };

  for (const t of allTb) {
    const ms = new Date(t.created_at || 0).getTime();
    if (ms >= untilMs) break;
    for (const d of t.destinos || []) {
      if ((d.tipo_embalagem || "") !== "Tankagem" || !matchesTanka(d, tanka))
        continue;
      const comps = d.composicao || [];
      if (comps.length) {
        for (const c of comps) add(c.lote, c.quantidade_l);
      } else {
        const origens = t.origens || [];
        const totalOrig = roundVolume(
          origens.reduce((s, o) => s + (o.volume_retirado || 0), 0)
        );
        const volDest = roundVolume(d.volume || d.volume_total || 0);
        if (!origens.length || totalOrig <= 0) add(d.lote, volDest);
        else {
          let rem = volDest;
          origens.forEach((o, oi) => {
            if (rem <= 0) return;
            const oVol = roundVolume(o.volume_retirado || 0);
            const share =
              oi === origens.length - 1
                ? rem
                : Math.min(rem, roundVolume((oVol / totalOrig) * volDest));
            add(o.lote, share);
            rem = roundVolume(rem - share);
          });
        }
      }
    }
    for (const o of t.origens || []) {
      if ((o.tipo_origem || "") !== "tanka" || !matchesTanka(o, tanka)) continue;
      const slices =
        Array.isArray(o.lotes_retirados) && o.lotes_retirados.length
          ? o.lotes_retirados
          : [{ lote: o.lote, volume_retirado: o.volume_retirado }];
      let sliced = 0;
      for (const s of slices) {
        subLote(s.lote, s.volume_retirado);
        sliced += roundVolume(s.volume_retirado);
      }
      const gap = roundVolume(roundVolume(o.volume_retirado) - sliced);
      if (gap > 0) subFifo(gap);
    }
  }
  return Object.fromEntries([...map.entries()].filter(([, v]) => v > 0));
}

const out = {
  generated_at: new Date().toISOString(),
  total_estoques: (estoques || []).length,
  problems_count: problems.length,
  focus,
  problems: problems.map((p) => ({
    codigo_estoque: p.codigo_estoque,
    lote: p.lote,
    entrada: p.entrada,
    fill_tanka: p.fill_tanka,
    consumo: p.consumo_tanka_rotulado,
    overdraw_vs_entrada: p.overdraw_vs_entrada,
    overdraw_vs_fill: p.overdraw_vs_fill,
    patio_vol: p.patio_vol,
    patio_count: p.patio_count,
    consumo_ops: p.consumo_ops,
  })),
  all_overdraws: loteReports
    .filter((r) => r.overdraw_vs_entrada > 0.001 || r.overdraw_vs_fill > 0.001)
    .map((r) => ({
      codigo: r.codigo_estoque,
      lote: r.lote,
      entrada: r.entrada,
      fill: r.fill_tanka,
      consumo: r.consumo_tanka_rotulado,
      od_entrada: r.overdraw_vs_entrada,
      od_fill: r.overdraw_vs_fill,
      ops: r.consumo_ops,
    })),
  T504: summarizeOp(t504),
  T510: summarizeOp(t510),
  T525: summarizeOp(t525),
  layers_before_T525: replayTanka("TANKA 32", "T525"),
  layers_before_T504: replayTanka("TANKA 32", "T504"),
  layers_before_T510: replayTanka("TANKA 32", "T510"),
  item625: loteReports.find((r) => r.codigo_estoque === 625),
  item660: loteReports.find((r) => r.codigo_estoque === 660),
};

writeFileSync(
  resolve("scripts/audit-repclean-saldos-out.json"),
  JSON.stringify(out, null, 2)
);

console.log(
  JSON.stringify(
    {
      problems_count: out.problems_count,
      all_overdraws: out.all_overdraws,
      item625: {
        lote: out.item625?.lote,
        entrada: out.item625?.entrada,
        fill: out.item625?.fill_tanka,
        consumo: out.item625?.consumo_tanka_rotulado,
        patio: out.item625?.patio_placas,
        patio_vol: out.item625?.patio_vol,
        od: out.item625?.overdraw_vs_entrada,
      },
      item660: {
        lote: out.item660?.lote,
        entrada: out.item660?.entrada,
        fill: out.item660?.fill_tanka,
        consumo: out.item660?.consumo_tanka_rotulado,
        patio_vol: out.item660?.patio_vol,
        od_entrada: out.item660?.overdraw_vs_entrada,
        od_fill: out.item660?.overdraw_vs_fill,
        consumo_ops: out.item660?.consumo_ops,
      },
      layers_before_T525: out.layers_before_T525,
      T525_origens: out.T525?.origens,
      T510: out.T510?.destinos || out.T510?.origens,
    },
    null,
    2
  )
);
