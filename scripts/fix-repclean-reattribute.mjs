/**
 * Reatribui lotes_retirados de uma origem tanka (REPCLEAN) com base no
 * snapshot FIFO real da tanka antes da operação, e propaga para
 * destinos.composicao + t_vasilhames.composicao.
 *
 * Mesma lógica de scripts/fix-t504-item249.mjs (matchesTanka flexível).
 *
 * Uso:
 *   # Automático: declarado primeiro, depois FIFO do snapshot
 *   node scripts/fix-repclean-reattribute.mjs T524 "TANKA 31" [--declared OF-xxxx-26]
 *
 *   # Explícito (valida contra o snapshot; --force ignora divergência)
 *   node scripts/fix-repclean-reattribute.mjs T525 "TANKA 32" \
 *     --slices "OF-1515-26:5000,OF-1513-26:20000"
 *   node scripts/fix-repclean-reattribute.mjs T477 "TANKA 32" \
 *     --slices "OF-1502-26:15000.409,OF-1504-26:4999.591"
 *
 *   Acrescente --apply para gravar (sem ele: dry-run + backup JSON).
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
      const k = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      env[k] = value;
    }
  } catch {
    // ignore
  }
  return env;
}

const env = { ...loadEnv(resolve(".env")), ...loadEnv(resolve(".env.local")) };
const url = (env.VITE_CHEMFLOW_SUPABASE_URL || env.VITE_SUPABASE_URL || "")
  .replace(/\/+$/, "")
  .replace(/\/rest\/v1$/i, "");
const key = env.VITE_CHEMFLOW_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
if (!url || !key) {
  console.error("Missing Supabase URL/key");
  process.exit(1);
}
const sb = createClient(url, key);

// ---- CLI ---------------------------------------------------------------
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};
/** Posicionais vêm antes da primeira opção (--...). */
const positional = args.slice(
  0,
  args.findIndex((a) => a.startsWith("--")) === -1
    ? args.length
    : args.findIndex((a) => a.startsWith("--"))
);
const APPLY = flag("--apply");
const FORCE = flag("--force");
const CODIGO = positional[0];
const TANKA = positional[1];
const DECLARED = opt("--declared");
const SLICES_ARG = opt("--slices");
if (!CODIGO || !TANKA) {
  console.error('Uso: node scripts/fix-repclean-reattribute.mjs T525 "TANKA 32" [--slices "L1:v,L2:v"] [--declared L] [--apply] [--force]');
  process.exit(1);
}

// ---- helpers -----------------------------------------------------------
const roundVolume = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : 0;
};
const roundMass = roundVolume;
const normPlaca = (v) => String(v || "").trim().toUpperCase();

function matchesTanka(ref, tankaCodigo) {
  const c = normPlaca(tankaCodigo);
  if (!c || !ref) return false;
  if (normPlaca(ref.tanka_codigo) === c) return true;
  if (normPlaca(ref.placa) === c) return true;
  const entrada = normPlaca(ref.entrada_codigo);
  if (entrada === c) return true;
  return (
    entrada.startsWith(`${c} `) ||
    entrada.startsWith(`${c}—`) ||
    entrada.startsWith(`${c}-`)
  );
}

function parseDensidade(d) {
  if (d == null || d === "") return 0;
  if (typeof d === "number") return Number.isFinite(d) && d > 0 ? d : 0;
  const n = parseFloat(String(d).trim().replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

const loteKey = (l) => (l || "").trim() || "—";

function addLote(map, lote, volume) {
  const vol = roundVolume(volume);
  if (vol <= 0) return;
  const k = loteKey(lote);
  map.set(k, roundVolume((map.get(k) || 0) + vol));
}

function subtractFifo(map, volume) {
  let remaining = roundVolume(volume);
  for (const [k, qty] of map) {
    if (remaining <= 0) break;
    const available = Math.max(0, roundVolume(qty));
    const take = Math.min(available, remaining);
    map.set(k, roundVolume(available - take));
    remaining = roundVolume(remaining - take);
  }
}

function subtractLote(map, lote, volume) {
  const vol = roundVolume(volume);
  if (vol <= 0) return;
  const k = loteKey(lote);
  if (map.has(k)) {
    const available = Math.max(0, roundVolume(map.get(k) || 0));
    const take = Math.min(available, vol);
    map.set(k, roundVolume(available - take));
    const leftover = roundVolume(vol - take);
    if (leftover > 0) subtractFifo(map, leftover);
    return;
  }
  subtractFifo(map, vol);
}

function applyOrigemSaida(map, o) {
  const lotes = (o.lotes_retirados || []).filter(
    (l) => roundVolume(l.volume_retirado || 0) > 0
  );
  let subtracted = 0;
  for (const l of lotes) {
    const vol = roundVolume(l.volume_retirado);
    subtractLote(map, l.lote, vol);
    subtracted += vol;
  }
  const leftover = roundVolume(roundVolume(o.volume_retirado || 0) - subtracted);
  if (leftover <= 0) return;
  if (lotes.length === 0 && (o.lote || "").trim()) {
    subtractLote(map, o.lote, leftover);
    return;
  }
  subtractFifo(map, leftover);
}

function applyTankaFill(map, t, tankaCodigo) {
  const destinos = t.destinos || [];
  for (const d of destinos) {
    if (d.tipo_embalagem !== "Tankagem" || !matchesTanka(d, tankaCodigo)) continue;
    const comps = d.composicao || [];
    if (comps.length > 0) {
      for (const c of comps) addLote(map, c.lote, c.quantidade_l);
      continue;
    }
    const volDest = roundVolume(d.volume_total || d.volume || 0);
    const origens = t.origens || [];
    const totalOrig = roundVolume(
      origens.reduce((s, o) => s + (o.volume_retirado || 0), 0)
    );
    if (origens.length === 0 || totalOrig <= 0) {
      addLote(map, d.lote || "", volDest);
      continue;
    }
    let remaining = volDest;
    origens.forEach((o, oi) => {
      if (remaining <= 0) return;
      const oVol = roundVolume(o.volume_retirado || 0);
      const share =
        oi === origens.length - 1
          ? remaining
          : Math.min(remaining, roundVolume((oVol / totalOrig) * volDest));
      addLote(map, o.lote, share);
      remaining = roundVolume(remaining - share);
    });
  }
}

function snapshotLotesBefore(transbordos, tankaCodigo, beforeCreatedAt, excludeId) {
  const map = new Map();
  const beforeMs = new Date(beforeCreatedAt || 0).getTime();
  for (const t of transbordos) {
    if (excludeId && t.id === excludeId) continue;
    const ms = new Date(t.created_at || t.data || 0).getTime();
    if (Number.isFinite(beforeMs) && ms >= beforeMs) continue;
    applyTankaFill(map, t, tankaCodigo);
    for (const o of t.origens || []) {
      if ((o.tipo_origem || "") !== "tanka" || !matchesTanka(o, tankaCodigo)) continue;
      applyOrigemSaida(map, o);
    }
  }
  return map;
}

/** Declarado primeiro (se informado), depois FIFO por ordem de camada. */
function allocateFromSnapshot(snapshot, declaredLote, volume) {
  const map = new Map(snapshot);
  const needed = roundVolume(volume);
  const slices = [];
  let remaining = needed;
  const take = (k) => {
    const available = Math.max(0, roundVolume(map.get(k) || 0));
    const t = Math.min(available, remaining);
    if (t <= 0) return;
    slices.push({
      lote: k === "—" ? "" : k,
      volume_retirado: t,
      saldo_disponivel: available,
    });
    map.set(k, roundVolume(available - t));
    remaining = roundVolume(remaining - t);
  };
  if ((declaredLote || "").trim()) take(loteKey(declaredLote));
  for (const [k] of map) {
    if (remaining <= 0) break;
    take(k);
  }
  if (remaining > 0) {
    throw new Error(
      `Saldo insuficiente na tanka para reatribuir ${needed} L (faltam ${remaining} L).`
    );
  }
  return slices;
}

/** Slices explícitos, validados contra o snapshot. */
function explicitSlices(snapshot, spec, volume) {
  const slices = spec.split(",").map((p) => {
    const [lote, vol] = p.split(":");
    return { lote: lote.trim(), volume_retirado: roundVolume(vol) };
  });
  const sum = roundVolume(slices.reduce((s, x) => s + x.volume_retirado, 0));
  if (Math.abs(sum - roundVolume(volume)) > 0.0005) {
    throw new Error(`Σ slices (${sum}) ≠ volume da origem (${roundVolume(volume)})`);
  }
  return slices.map((s) => {
    const avail = Math.max(0, roundVolume(snapshot.get(loteKey(s.lote)) || 0));
    if (s.volume_retirado > avail + 0.0005) {
      const msg = `Lote ${s.lote}: pede ${s.volume_retirado} L, snapshot tem ${avail} L`;
      if (!FORCE) throw new Error(`${msg} (use --force para ignorar)`);
      console.warn(`  ⚠ ${msg} — ignorado por --force`);
    }
    return { ...s, saldo_disponivel: avail };
  });
}

function expandOrigensForFifo(origens, dens) {
  const result = [];
  for (const o of origens || []) {
    const lotes = (o.lotes_retirados || []).filter(
      (l) => roundVolume(l.volume_retirado || 0) > 0
    );
    if (lotes.length === 0) {
      result.push(o);
      continue;
    }
    for (const l of lotes) {
      const vol = roundVolume(l.volume_retirado);
      result.push({
        ...o,
        lote: l.lote || "",
        volume_retirado: vol,
        massa_retirada: dens > 0 ? roundMass(vol * dens) : 0,
        lotes_retirados: undefined,
      });
    }
  }
  return result;
}

function calculateFIFOAllocation(origens, destinos, dens) {
  let origemIdx = 0;
  let origemRemaining = roundVolume(origens[0]?.volume_retirado || 0);
  return destinos.map((d) => {
    const neededTotal = roundVolume(d.volume_total || d.volume || 0);
    let needed = neededTotal;
    const rawTakes = [];
    while (needed > 0 && origemIdx < origens.length) {
      const take = roundVolume(Math.min(needed, origemRemaining));
      if (take > 0) {
        rawTakes.push({ lote: origens[origemIdx].lote || "", origem_index: origemIdx, take });
      }
      needed = roundVolume(needed - take);
      origemRemaining = roundVolume(origemRemaining - take);
      if (origemRemaining <= 0) {
        origemIdx++;
        origemRemaining = roundVolume(origens[origemIdx]?.volume_retirado || 0);
      }
    }
    const sumTakes = rawTakes.reduce((s, t) => s + t.take, 0);
    if (rawTakes.length > 0 && sumTakes !== neededTotal) {
      const last = rawTakes[rawTakes.length - 1];
      last.take = Math.max(0, last.take + (neededTotal - sumTakes));
    }
    return rawTakes.map((t) => ({
      lote: t.lote,
      origem_index: t.origem_index,
      quantidade_l: t.take,
      quantidade_kg: dens > 0 ? roundMass(t.take * dens) : 0,
      transbordo_codigo: null,
      data: null,
    }));
  });
}

function dominantLote(composicao = []) {
  let best = "";
  let bestVol = -1;
  for (const c of composicao) {
    const vol = roundVolume(c.quantidade_l || 0);
    const lote = String(c.lote || "").trim();
    if (lote && vol > bestVol) {
      bestVol = vol;
      best = lote;
    }
  }
  return best;
}

const placaKey = (placa, barril) =>
  `${normPlaca(placa)}|${String(barril || "").trim().toUpperCase()}`;

async function loadAllTransbordos() {
  const all = [];
  for (let offset = 0; offset < 8000; offset += 1000) {
    const { data, error } = await sb
      .from("t_transbordos")
      .select(
        "id,codigo_transbordo,data,created_at,origens,destinos,volume_total,densidade,produto_nome,massa_total"
      )
      .order("created_at", { ascending: true })
      .range(offset, offset + 999);
    if (error) throw new Error(error.message);
    if (!data?.length) break;
    all.push(...data);
    if (data.length < 1000) break;
  }
  return all;
}

// ---- main --------------------------------------------------------------
const allTb = await loadAllTransbordos();
const tb = allTb.find((t) => t.codigo_transbordo === CODIGO);
if (!tb) {
  console.error(`Transbordo ${CODIGO} não encontrado`);
  process.exit(1);
}

const origemIdx = (tb.origens || []).findIndex(
  (o) => (o.tipo_origem || "") === "tanka" && matchesTanka(o, TANKA)
);
if (origemIdx < 0) {
  console.error(`${CODIGO}: origem tanka ${TANKA} não encontrada`);
  process.exit(1);
}
const origem = tb.origens[origemIdx];
const vol = roundVolume(origem.volume_retirado || 0);
const snap = snapshotLotesBefore(allTb, TANKA, tb.created_at, tb.id);

console.log(`\n=== ${CODIGO} ${TANKA} (${vol} L, lote declarado: ${origem.lote || "—"})`);
console.log(
  "  camadas antes:",
  [...snap.entries()].filter(([, v]) => v > 0).map(([k, v]) => `${k}:${v}`).join(", ") || "(vazia)"
);
console.log(
  "  lotes_retirados atuais:",
  (origem.lotes_retirados || []).map((l) => `${l.lote}:${l.volume_retirado}`).join(", ") || "(nenhum)"
);

const slices = SLICES_ARG
  ? explicitSlices(snap, SLICES_ARG, vol)
  : allocateFromSnapshot(snap, DECLARED, vol);
console.log("  lotes_retirados novos:", slices.map((s) => `${s.lote}:${s.volume_retirado}`).join(", "));

const dens = parseDensidade(tb.densidade) || 1.07;
const nextOrigem = {
  ...origem,
  lote: slices[0]?.lote || origem.lote || "",
  volume_retirado: vol,
  lotes_retirados: slices,
  lotes_disponiveis: slices.map((s) => ({
    lote: s.lote,
    quantidade_l: s.saldo_disponivel,
    saldo_disponivel: s.saldo_disponivel,
  })),
  massa_retirada: roundMass(vol * dens),
};
const nextOrigens = tb.origens.map((o, i) => (i === origemIdx ? nextOrigem : o));

const destinos = tb.destinos || [];
const compositions = calculateFIFOAllocation(
  expandOrigensForFifo(nextOrigens, dens),
  destinos,
  dens
);
const nextDestinos = destinos.map((d, i) => {
  const comp = (compositions[i] || []).map((c) => ({
    ...c,
    transbordo_codigo: tb.codigo_transbordo,
    data: tb.data || null,
  }));
  return { ...d, composicao: comp, lote: dominantLote(comp) || d.lote || "" };
});

console.log("  destinos:");
for (const d of nextDestinos) {
  console.log(
    `    ${d.tipo_embalagem} ${d.placa || d.tanka_codigo}: lote=${d.lote} |`,
    (d.composicao || []).map((c) => `${c.lote}:${c.quantidade_l}`).join(", ")
  );
}

const placas = nextDestinos
  .filter((d) => d.tipo_embalagem === "Vasilhame" && d.placa)
  .map((d) => d.placa);
const { data: vasilhames, error: vasErr } = placas.length
  ? await sb
      .from("t_vasilhames")
      .select("id,placa,barril,lote,composicao,volume,codigo,transbordo_id,status")
      .in("placa", placas)
  : { data: [], error: null };
if (vasErr) throw new Error(vasErr.message);

const vasByKey = new Map();
for (const v of vasilhames || []) vasByKey.set(placaKey(v.placa, v.barril), v);

const vasUpdates = [];
for (const d of nextDestinos) {
  if (d.tipo_embalagem !== "Vasilhame" || !d.placa) continue;
  const vas = vasByKey.get(placaKey(d.placa, d.barril));
  if (!vas) {
    console.warn(`  ⚠ vasilhame não encontrado: ${d.placa}`);
    continue;
  }
  const oldComp = Array.isArray(vas.composicao) ? vas.composicao : [];
  const kept = oldComp.filter((c) => String(c.transbordo_codigo || "").trim() !== CODIGO);
  const added = (d.composicao || []).map((c) => ({
    lote: c.lote || "",
    quantidade_l: roundVolume(c.quantidade_l || 0),
    quantidade_kg: roundMass(c.quantidade_kg || 0),
    transbordo_codigo: CODIGO,
    data: c.data || null,
  }));
  const nextComp = [...kept, ...added].filter((c) => roundVolume(c.quantidade_l || 0) > 0);
  vasUpdates.push({
    id: vas.id,
    placa: vas.placa,
    before: { lote: vas.lote, composicao: oldComp },
    after: { lote: dominantLote(nextComp) || vas.lote || "", composicao: nextComp },
  });
}
for (const u of vasUpdates) {
  console.log(
    `    vas ${u.placa}: ${u.before.lote} → ${u.after.lote} |`,
    u.after.composicao.map((c) => `${c.lote}:${c.quantidade_l}`).join(", ")
  );
}

const backupPath = resolve(`scripts/fix-repclean-${CODIGO}-backup.json`);
writeFileSync(
  backupPath,
  JSON.stringify(
    {
      generated_at: new Date().toISOString(),
      reason: `Reatribui ${CODIGO} (${TANKA}) pelo snapshot FIFO real`,
      before: { id: tb.id, origens: tb.origens, destinos: tb.destinos },
      after: { slices, destinos: nextDestinos.map((d) => ({ placa: d.placa, lote: d.lote, composicao: d.composicao })) },
      vasilhames: vasUpdates,
    },
    null,
    2
  )
);
console.log(`\nBackup: ${backupPath}`);

if (!APPLY) {
  console.log("\nDry-run OK. Rode com --apply para gravar.");
  process.exit(0);
}

console.log("\nAplicando...");
const { error: tbErr } = await sb
  .from("t_transbordos")
  .update({ origens: nextOrigens, destinos: nextDestinos })
  .eq("id", tb.id);
if (tbErr) {
  console.error(`Falha ao atualizar ${CODIGO}:`, tbErr.message);
  process.exit(1);
}
console.log(`  ✓ ${CODIGO} atualizado`);

for (const u of vasUpdates) {
  const { error } = await sb
    .from("t_vasilhames")
    .update({ lote: u.after.lote, composicao: u.after.composicao })
    .eq("id", u.id);
  if (error) {
    console.error(`Falha vasilhame ${u.placa}:`, error.message);
    process.exit(1);
  }
  console.log(`  ✓ ${u.placa}: ${u.before.lote} → ${u.after.lote}`);
}
console.log("\nApply concluído.");
