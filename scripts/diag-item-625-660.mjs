/**
 * Detalhe item 625 (OF-1504) e 660 (OF-1515) + T510/T525/T524 layers.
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
  if (!entrada) return false;
  return (
    entrada === c ||
    entrada.startsWith(`${c} `) ||
    entrada.startsWith(`${c}—`) ||
    entrada.startsWith(`${c}-`)
  );
}

const { data: focusEst } = await sb
  .from("estoque_produtos")
  .select("*")
  .in("codigo_estoque", [625, 660, 578, 251])
  .eq("origem", "ARMAZENAGEM");

const { data: vas } = await sb
  .from("t_vasilhames")
  .select("*")
  .ilike("produto_nome", "%REPCLEAN%");

const patio = (vas || []).filter(
  (v) =>
    (v.tipo || "") !== "Tankagem" &&
    (v.status || "No Pátio") === "No Pátio" &&
    (v.data_saida == null || String(v.data_saida).trim() === "")
);

const allTb = [];
for (let offset = 0; offset < 8000; offset += 1000) {
  const { data } = await sb
    .from("t_transbordos")
    .select("id,codigo_transbordo,data,created_at,origens,destinos,densidade,produto_nome")
    .order("created_at", { ascending: true })
    .range(offset, offset + 999);
  if (!data?.length) break;
  allTb.push(...data);
  if (data.length < 1000) break;
}

const ops = {};
for (const code of ["T449", "T477", "T486", "T498", "T504", "T510", "T518", "T524", "T525", "T526"]) {
  ops[code] = allTb.find((t) => t.codigo_transbordo === code) || null;
}

// Patio summary by lote label / composition
const patioByLote = {};
for (const v of patio) {
  const comp = Array.isArray(v.composicao) ? v.composicao : [];
  if (comp.length) {
    for (const c of comp) {
      const lote = (c.lote || "").trim() || "(vazio)";
      patioByLote[lote] = patioByLote[lote] || { vol: 0, placas: [] };
      patioByLote[lote].vol = roundVolume(
        patioByLote[lote].vol + Number(c.quantidade_l || 0)
      );
      patioByLote[lote].placas.push({
        placa: v.placa,
        vol: c.quantidade_l,
        status: v.status,
        lote_campo: v.lote,
        op: v.codigo_op || v.numero_op,
      });
    }
  } else {
    const lote = (v.lote || "").trim() || "(vazio)";
    patioByLote[lote] = patioByLote[lote] || { vol: 0, placas: [] };
    patioByLote[lote].vol = roundVolume(patioByLote[lote].vol + Number(v.volume || 0));
    patioByLote[lote].placas.push({
      placa: v.placa,
      vol: v.volume,
      status: v.status,
      lote_campo: v.lote,
      op: v.codigo_op || v.numero_op,
    });
  }
}

// Find estoque for OF-1513
const { data: est1513 } = await sb
  .from("estoque_produtos")
  .select("codigo_estoque,lote,saldo_inicial,saldo_final,id_entrada,legacy_estoque_id")
  .eq("lote", "OF-1513-26")
  .eq("origem", "ARMAZENAGEM");

// Replay layers before T525 / after T504 for tanka 32 and 31
function replay(tanka, untilCode) {
  const map = new Map();
  const until = allTb.find((t) => t.codigo_transbordo === untilCode);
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
    if (new Date(t.created_at || 0).getTime() >= untilMs) break;
    for (const d of t.destinos || []) {
      if ((d.tipo_embalagem || "") !== "Tankagem" || !matchesTanka(d, tanka)) continue;
      const comps = d.composicao || [];
      if (comps.length) for (const c of comps) add(c.lote, c.quantidade_l);
      else {
        const origens = t.origens || [];
        const totalOrig = roundVolume(origens.reduce((s, o) => s + (o.volume_retirado || 0), 0));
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

function summarize(t) {
  if (!t) return null;
  return {
    id: t.id,
    created_at: t.created_at,
    produto: t.produto_nome,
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

// OF-1504 consumption breakdown & remaining
const of1504Ops = [];
for (const t of allTb) {
  for (const o of t.origens || []) {
    if ((o.tipo_origem || "") !== "tanka") continue;
    const slices =
      Array.isArray(o.lotes_retirados) && o.lotes_retirados.length
        ? o.lotes_retirados
        : [{ lote: o.lote, volume_retirado: o.volume_retirado }];
    for (const s of slices) {
      if (norm(s.lote) !== "OF-1504-26") continue;
      of1504Ops.push({
        op: t.codigo_transbordo,
        tanka: o.tanka_codigo || o.entrada_codigo,
        vol: roundVolume(s.volume_retirado),
      });
    }
  }
}

const out = {
  focusEst: (focusEst || []).map((e) => ({
    codigo: e.codigo_estoque,
    lote: e.lote,
    saldo_inicial: e.saldo_inicial,
    saldo_final: e.saldo_final,
    entrada: e.id_entrada,
    legacy: e.legacy_estoque_id,
  })),
  est1513,
  patioByLote,
  patio_total_vol: roundVolume(patio.reduce((s, v) => s + Number(v.volume || 0), 0)),
  patio_count: patio.length,
  of1504_consumo_ops: of1504Ops,
  of1504_consumo_total: roundVolume(of1504Ops.reduce((s, x) => s + x.vol, 0)),
  layers_t32_before_T525: replay("TANKA 32", "T525"),
  layers_t31_before_T524: replay("TANKA 31", "T524"),
  layers_t32_before_T477: replay("TANKA 32", "T477"),
  T510: summarize(ops.T510),
  T524: summarize(ops.T524),
  T525: summarize(ops.T525),
  T477: summarize(ops.T477),
  T486: summarize(ops.T486),
  T518: summarize(ops.T518),
};

writeFileSync(resolve("scripts/diag-item-625-660-out.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify({
  focusEst: out.focusEst,
  est1513: out.est1513,
  patio_count: out.patio_count,
  patio_total_vol: out.patio_total_vol,
  patioByLote: Object.fromEntries(
    Object.entries(out.patioByLote).map(([k, v]) => [
      k,
      { vol: v.vol, n: v.placas.length, placas: v.placas.map((p) => `${p.placa}:${p.vol}`) },
    ])
  ),
  of1504_consumo_ops: out.of1504_consumo_ops,
  of1504_consumo_total: out.of1504_consumo_total,
  layers_t32_before_T525: out.layers_t32_before_T525,
  layers_t31_before_T524: out.layers_t31_before_T524,
  layers_t32_before_T477: out.layers_t32_before_T477,
  T525: out.T525?.origens,
  T524: out.T524?.origens,
  T510_destinos: out.T510?.destinos,
  T510_origens: out.T510?.origens,
}, null, 2));
