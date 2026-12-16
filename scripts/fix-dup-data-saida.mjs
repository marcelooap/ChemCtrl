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

const FIXES = [
  {
    placa: "31376-6",
    saidaId: "0658f1ff-cbea-4d1b-826e-63c9c1e3750d",
    saidaCodigo: "S043",
    wrongVasilhameId: "5d720dac-b42c-46a1-9d64-c787cf75ce63", // T384 (2026-11-12)
    correctVasilhameId: "927e73d5-2c8a-45d2-b0ed-1297d6148dd7", // T048 (2026-10-15)
  },
  {
    placa: "29242-1",
    saidaId: "bf239f9d-2b15-46f6-9904-fdd76f6f61bd",
    saidaCodigo: "S052",
    wrongVasilhameId: "7564ef90-2e38-400d-bd49-bc4cf6634141", // T461 (2026-11-23)
    correctVasilhameId: "06b52c98-5c29-4c6b-b6ae-c1df10b69ac6", // T048 (2026-10-15)
  },
  {
    placa: "30077-3",
    saidaId: "0979f1a5-4875-4f2c-acba-e7029e58ab37",
    saidaCodigo: "S019",
    wrongVasilhameId: "caee2263-1d4b-48cd-823d-e51a61e19d07", // T518 (2026-11-27)
    correctVasilhameId: "71c678d4-8af5-4018-a2fc-9834d9bf16f1", // T026 (2026-10-09)
  },
  {
    placa: "29965-7",
    saidaId: "24a4319f-c001-432f-853f-3c6908f5a54a",
    saidaCodigo: "S020",
    wrongVasilhameId: "98e62ad3-7cda-40f7-8380-44bc432b3ace", // T518 (2026-11-27)
    correctVasilhameId: "0b364fd1-96e7-410a-9bb1-46df8527933c", // T026 (2026-10-09)
  },
];

for (const fix of FIXES) {
  // 1) Corrigir vasilhame_id no item da saída antiga
  const { data: saida, error: sErr } = await sb
    .from("t_saidas")
    .select("id,codigo,itens")
    .eq("id", fix.saidaId)
    .single();
  if (sErr) throw new Error(`Falha ao ler saída ${fix.saidaCodigo}: ${sErr.message}`);

  let changed = false;
  const nextItens = (saida.itens || []).map((it) => {
    if (String(it?.vasilhame_id || "") === fix.wrongVasilhameId) {
      changed = true;
      return { ...it, vasilhame_id: fix.correctVasilhameId };
    }
    return it;
  });

  if (changed) {
    const { error: uErr } = await sb
      .from("t_saidas")
      .update({ itens: nextItens })
      .eq("id", fix.saidaId);
    if (uErr) throw new Error(`Falha ao atualizar saída ${fix.saidaCodigo}: ${uErr.message}`);
    console.log(`[OK] Saída ${fix.saidaCodigo} (${fix.placa}): vasilhame_id corrigido para ${fix.correctVasilhameId}`);
  } else {
    console.log(`[SKIP] Saída ${fix.saidaCodigo} (${fix.placa}) já não apontava para ${fix.wrongVasilhameId}`);
  }

  // 2) Restaurar vasilhame do 2º envase para No Pátio e data_saida = null
  const { error: vErr } = await sb
    .from("t_vasilhames")
    .update({ status: "No Pátio", data_saida: null })
    .eq("id", fix.wrongVasilhameId);
  if (vErr) throw new Error(`Falha ao restaurar vasilhame ${fix.wrongVasilhameId}: ${vErr.message}`);
  console.log(`[OK] Vasilhame ${fix.wrongVasilhameId} (${fix.placa}): status="No Pátio", data_saida=null`);
}
