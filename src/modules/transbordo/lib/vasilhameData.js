/**
 * Resolução da data de operação do vasilhame (data do transbordo).
 * Usada por Vasilhames e Filtração para manter a mesma fonte de verdade.
 */

import { parseDensidade, roundMass, roundVolume } from "@transbordo/lib/format";

const MASS_KEYS = new Set(["tara", "peso_liquido", "peso_bruto", "capacidade"]);
const DATE_KEYS = new Set(["menor_teste", "data_saida"]);

function isBlank(value) {
  return value == null || value === "";
}

function fieldChanged(key, prev, next) {
  if (key === "composicao" || key === "package_exits") {
    return JSON.stringify(prev ?? null) !== JSON.stringify(next ?? null);
  }
  if (key === "fracionado") return Boolean(prev) !== Boolean(next);
  if (key === "densidade") {
    const a = parseDensidade(prev);
    const b = parseDensidade(next);
    if (a > 0 || b > 0) return Math.abs(a - b) > 1e-6;
  }
  if (key === "volume") {
    return Math.abs(roundVolume(prev || 0) - roundVolume(next || 0)) >= 0.0005;
  }
  if (MASS_KEYS.has(key)) {
    return Math.abs(roundMass(prev || 0) - roundMass(next || 0)) >= 0.0005;
  }
  if (DATE_KEYS.has(key)) {
    const a = isBlank(prev) ? "" : String(prev).slice(0, 10);
    const b = isBlank(next) ? "" : String(next).slice(0, 10);
    return a !== b;
  }
  const a = isBlank(prev) ? "" : String(prev);
  const b = isBlank(next) ? "" : String(next);
  return a !== b;
}

/**
 * Mantém só colunas que realmente mudaram.
 * Um save de lacre não regrava volume, composição nem densidade equivalente
 * (`1,070` e `1.07`), o que encurta o UPDATE e evita sync de saída/estoque.
 */
export function pickChangedVasilhameFields(original, payload) {
  const src = payload && typeof payload === "object" ? payload : {};
  const base = original && typeof original === "object" ? original : {};
  const out = {};
  for (const [key, value] of Object.entries(src)) {
    if (key === "lotes") continue;
    if (!fieldChanged(key, base[key], value)) continue;
    out[key] = value;
  }
  return out;
}

/**
 * Data da operação (transbordo) que gerou o vasilhame; senão, a data de criação.
 * Ordem: transbordo_id → numero_op / composicao.transbordo_codigo → composicao.data → created_at.
 */
export function resolveVasilhameData(vasilhame, transbordos = []) {
  if (!vasilhame) return null;
  if (vasilhame.transbordo_id) {
    const linked = (transbordos || []).find((t) => t.id === vasilhame.transbordo_id);
    if (linked?.data) return linked.data;
  }
  const codigos = new Set(
    [
      vasilhame.numero_op,
      ...(Array.isArray(vasilhame.composicao)
        ? vasilhame.composicao.map((c) => c?.transbordo_codigo)
        : []),
    ]
      .map((c) => String(c || "").trim())
      .filter(Boolean)
  );
  const byCodigo = (transbordos || []).find((t) =>
    codigos.has(String(t.codigo_transbordo || "").trim())
  );
  if (byCodigo?.data) return byCodigo.data;
  const fromComp = (vasilhame.composicao || []).map((c) => c?.data).find(Boolean);
  return fromComp || vasilhame.created_at || vasilhame.created_date || null;
}
