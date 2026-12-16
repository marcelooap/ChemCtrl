/**
 * Corrige reatribuição do T504 (TANKA 32) que rotulou indevidamente
 * 4.756,259 L no lote OF-1442-26 (estoque item 249), já zerado pelo T122.
 *
 * Snapshot real antes do T504:
 *   OF-1504-26: 1.094,409 L
 *   OF-1515-26: 23.905,591 L
 *
 * Uso:
 *   node scripts/fix-t504-item249.mjs           # dry-run
 *   node scripts/fix-t504-item249.mjs --apply  # grava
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
  } catch {
    // ignore
  }
  return env;
}

const env = {
  ...loadEnv(resolve(".env")),
  ...loadEnv(resolve(".env.local")),
};
const url = (env.VITE_CHEMFLOW_SUPABASE_URL || env.VITE_SUPABASE_URL || "")
  .replace(/\/+$/, "")
  .replace(/\/rest\/v1$/i, "");
const key =
  env.VITE_CHEMFLOW_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
if (!url || !key) {
  console.error("Missing Supabase URL/key");
  process.exit(1);
}
const sb = createClient(url, key);
const APPLY = process.argv.includes("--apply");

const TARGET = {
  codigo: "T504",
  tanka: "TANKA 32",
  declaredLote: "OF-1504-26",
};

function roundVolume(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000) / 1000;
}

function roundMass(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000) / 1000;
}

function normPlaca(v) {
  return String(v || "")
    .trim()
    .toUpperCase();
}

/** Match flexível: tanka_codigo OU entrada_codigo contendo o nome da tanka. */
function matchesTanka(ref, tankaCodigo) {
  const c = normPlaca(tankaCodigo);
  if (!c || !ref) return false;
  if (normPlaca(ref.tanka_codigo) === c) return true;
  if (normPlaca(ref.placa) === c) return true;
  const entrada = normPlaca(ref.entrada_codigo);
  if (entrada === c) return true;
  // "TANKA 32 — Lote OF-xxxx" etc.
  if (entrada.startsWith(`${c} `) || entrada.startsWith(`${c}—`) || entrada.startsWith(`${c}-`)) {
    return true;
  }
  return false;
}

function parseDensidade(d) {
  if (d == null || d === "") return 0;
  if (typeof d === "number") return Number.isFinite(d) && d > 0 ? d : 0;
  let s = String(d).trim().replace(",", ".");
  const n = parseFloat(s);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function addLote(map, lote, volume) {
  const vol = roundVolume(volume);
  if (vol <= 0) return;
  const key = (lote || "").trim() || "—";
  map.set(key, roundVolume((map.get(key) || 0) + vol));
}

function subtractFifo(map, volume) {
  let remaining = roundVolume(volume);
  if (remaining <= 0) return;
  for (const [key, qty] of map) {
    if (remaining <= 0) break;
    const available = Math.max(0, roundVolume(qty));
    const take = Math.min(available, remaining);
    map.set(key, roundVolume(available - take));
    remaining = roundVolume(remaining - take);
  }
}

function subtractLote(map, lote, volume) {
  const vol = roundVolume(volume);
  if (vol <= 0) return;
  const key = (lote || "").trim() || "—";
  if (map.has(key)) {
    const available = Math.max(0, roundVolume(map.get(key) || 0));
    const take = Math.min(available, vol);
    map.set(key, roundVolume(available - take));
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
  if (lotes.length > 0) {
    for (const l of lotes) {
      const vol = roundVolume(l.volume_retirado);
      subtractLote(map, l.lote, vol);
      subtracted += vol;
    }
  }
  const volTotal = roundVolume(o.volume_retirado || 0);
  const leftover = roundVolume(volTotal - subtracted);
  if (leftover <= 0) return;
  if (lotes.length === 0 && (o.lote || "").trim()) {
    subtractLote(map, o.lote, leftover);
    return;
  }
  subtractFifo(map, leftover);
}

function applyTankaFill(map, t, tankaCodigo) {
  const destinos = t.destinos || [];
  const indices = [];
  destinos.forEach((d, i) => {
    if (d.tipo_embalagem === "Tankagem" && matchesTanka(d, tankaCodigo)) {
      indices.push(i);
    }
  });
  if (indices.length === 0) return;

  for (const i of indices) {
    const d = destinos[i];
    const comps = d.composicao || [];
    if (comps.length > 0) {
      for (const c of comps) {
        addLote(map, c.lote, c.quantidade_l);
      }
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
      if ((o.tipo_origem || "") !== "tanka") continue;
      if (!matchesTanka(o, tankaCodigo)) continue;
      applyOrigemSaida(map, o);
    }
  }

  return map;
}

function allocateStrictLotes(mapSnapshot, declaredLote, volume) {
  const map = new Map(mapSnapshot);
  const needed = roundVolume(volume);
  const slices = [];
  let remaining = needed;

  const declaredKey = (declaredLote || "").trim() || "—";
  const declaredAvail = Math.max(0, roundVolume(map.get(declaredKey) || 0));
  const takeDeclared = Math.min(declaredAvail, remaining);
  if (takeDeclared > 0) {
    slices.push({
      lote: declaredKey === "—" ? "" : declaredKey,
      volume_retirado: takeDeclared,
      saldo_disponivel: declaredAvail,
    });
    map.set(declaredKey, roundVolume(declaredAvail - takeDeclared));
    remaining = roundVolume(remaining - takeDeclared);
  }

  for (const [key, qty] of map) {
    if (remaining <= 0) break;
    if (key === declaredKey) continue;
    const available = Math.max(0, roundVolume(qty));
    if (!(available > 0)) continue;
    const take = Math.min(available, remaining);
    slices.push({
      lote: key === "—" ? "" : key,
      volume_retirado: take,
      saldo_disponivel: available,
    });
    map.set(key, roundVolume(available - take));
    remaining = roundVolume(remaining - take);
  }

  if (remaining > 0) {
    throw new Error(
      `Saldo insuficiente na tanka para reatribuir ${needed} L ` +
        `(faltam ${remaining} L após FIFO).`
    );
  }

  return slices;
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
  const destinoCompositions = destinos.map((d) => {
    const neededTotal = roundVolume(d.volume_total || d.volume || 0);
    let needed = neededTotal;
    const rawTakes = [];
    while (needed > 0 && origemIdx < origens.length) {
      const take = roundVolume(Math.min(needed, origemRemaining));
      if (take > 0) {
        rawTakes.push({
          lote: origens[origemIdx].lote || "",
          origem_index: origemIdx,
          take,
        });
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
      const diff = neededTotal - sumTakes;
      rawTakes[rawTakes.length - 1].take = Math.max(
        0,
        rawTakes[rawTakes.length - 1].take + diff
      );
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
  return { destinoCompositions };
}

function dominantLote(composicao = []) {
  let best = "";
  let bestVol = -1;
  for (const c of composicao) {
    const vol = roundVolume(c.quantidade_l || 0);
    const lote = String(c.lote || "").trim();
    if (!lote) continue;
    if (vol > bestVol) {
      bestVol = vol;
      best = lote;
    }
  }
  return best;
}

function placaKey(placa, barril) {
  return `${normPlaca(placa)}|${String(barril || "").trim().toUpperCase()}`;
}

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
  }
  return all;
}

const allTb = await loadAllTransbordos();
const tb = allTb.find((t) => t.codigo_transbordo === TARGET.codigo);
if (!tb) {
  console.error(`Transbordo ${TARGET.codigo} não encontrado`);
  process.exit(1);
}

const origem = (tb.origens || []).find(
  (o) => (o.tipo_origem || "") === "tanka" && matchesTanka(o, TARGET.tanka)
);
if (!origem) {
  console.error(`${TARGET.codigo}: origem tanka ${TARGET.tanka} não encontrada`);
  process.exit(1);
}

const vol = roundVolume(origem.volume_retirado || tb.volume_total || 0);
const snap = snapshotLotesBefore(allTb, TARGET.tanka, tb.created_at, tb.id);

console.log(`\n=== ${TARGET.codigo} ${TARGET.tanka}`);
console.log(
  "  camadas antes:",
  [...snap.entries()]
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${k}:${v}`)
    .join(", ")
);
console.log(
  "  OF-1442-26 (item 249) na tanka:",
  roundVolume(snap.get("OF-1442-26") || 0),
  "(deve ser 0)"
);

const slices = allocateStrictLotes(snap, TARGET.declaredLote, vol);
console.log("  lotes_retirados corrigidos:", JSON.stringify(slices, null, 2));

if (slices.some((s) => s.lote === "OF-1442-26")) {
  console.error("ABORT: alocação ainda inclui OF-1442-26");
  process.exit(1);
}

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

const nextOrigens = (tb.origens || []).map((o) =>
  o === origem ||
  (o.tipo_origem === origem.tipo_origem &&
    matchesTanka(o, TARGET.tanka) &&
    roundVolume(o.volume_retirado) === vol)
    ? nextOrigem
    : o
);

const origensFifo = expandOrigensForFifo(nextOrigens, dens);
const destinos = tb.destinos || [];
const { destinoCompositions } = calculateFIFOAllocation(
  origensFifo,
  destinos,
  dens
);

const nextDestinos = destinos.map((d, i) => {
  const comp = (destinoCompositions[i] || []).map((c) => ({
    ...c,
    transbordo_codigo: tb.codigo_transbordo,
    data: tb.data || null,
  }));
  return {
    ...d,
    composicao: comp,
    lote: dominantLote(comp) || d.lote || "",
  };
});

console.log("  destinos:");
for (const d of nextDestinos) {
  console.log(
    `    ${d.placa}: lote=${d.lote} |`,
    (d.composicao || []).map((c) => `${c.lote}:${c.quantidade_l}`).join(", ")
  );
}

const placas = nextDestinos
  .filter((d) => (d.tipo_embalagem || "") === "Vasilhame" && d.placa)
  .map((d) => d.placa);

const { data: vasilhames, error: vasErr } = await sb
  .from("t_vasilhames")
  .select("id,placa,barril,lote,composicao,volume,codigo,transbordo_id,status")
  .in("placa", placas);
if (vasErr) throw new Error(vasErr.message);

const vasByKey = new Map();
for (const v of vasilhames || []) {
  vasByKey.set(placaKey(v.placa, v.barril), v);
}

const vasUpdates = [];
for (const d of nextDestinos) {
  if ((d.tipo_embalagem || "") !== "Vasilhame" || !d.placa) continue;
  const key = placaKey(d.placa, d.barril);
  const vas = vasByKey.get(key);
  if (!vas) {
    console.warn(`  ⚠ vasilhame não encontrado: ${d.placa}`);
    continue;
  }
  const codigo = TARGET.codigo;
  const oldComp = Array.isArray(vas.composicao) ? vas.composicao : [];
  const kept = oldComp.filter(
    (c) => String(c.transbordo_codigo || "").trim() !== codigo
  );
  const added = (d.composicao || []).map((c) => ({
    lote: c.lote || "",
    quantidade_l: roundVolume(c.quantidade_l || 0),
    quantidade_kg: roundMass(c.quantidade_kg || 0),
    transbordo_codigo: codigo,
    data: c.data || null,
  }));
  const nextComp = [...kept, ...added].filter(
    (c) => roundVolume(c.quantidade_l || 0) > 0
  );
  const nextLote = dominantLote(nextComp) || vas.lote || "";
  vasUpdates.push({
    id: vas.id,
    placa: vas.placa,
    before: { lote: vas.lote, composicao: oldComp },
    after: { lote: nextLote, composicao: nextComp },
  });
}

const backup = {
  generated_at: new Date().toISOString(),
  reason: "Corrige T504: remove OF-1442-26 fantasma do item 249",
  before: {
    id: tb.id,
    origens: tb.origens,
    destinos: tb.destinos,
  },
  after: {
    slices,
    destinos: nextDestinos.map((d) => ({
      placa: d.placa,
      lote: d.lote,
      composicao: d.composicao,
    })),
  },
  vasilhames: vasUpdates,
};

const backupPath = resolve("scripts/fix-t504-item249-backup.json");
writeFileSync(backupPath, JSON.stringify(backup, null, 2));
console.log(`\nBackup: ${backupPath}`);

if (!APPLY) {
  console.log("\nDry-run OK. Rode com --apply para gravar.");
  process.exit(0);
}

console.log("\nAplicando...");

const { error: tbErr } = await sb
  .from("t_transbordos")
  .update({
    origens: nextOrigens,
    destinos: nextDestinos,
  })
  .eq("id", tb.id);
if (tbErr) {
  console.error("Falha ao atualizar T504:", tbErr.message);
  process.exit(1);
}
console.log("  ✓ T504 atualizado");

for (const u of vasUpdates) {
  const { error } = await sb
    .from("t_vasilhames")
    .update({
      lote: u.after.lote,
      composicao: u.after.composicao,
    })
    .eq("id", u.id);
  if (error) {
    console.error(`Falha vasilhame ${u.placa}:`, error.message);
    process.exit(1);
  }
  console.log(`  ✓ ${u.placa}: ${u.before.lote} → ${u.after.lote}`);
}

console.log("\nApply concluído.");
