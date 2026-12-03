/**
 * Destinos de recebimento MP por entrada.
 * Isolado para evitar misturar tankas de outro E### com o mesmo lote/cliente.
 */

function parseIdList(value) {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function asPayload(value) {
  if (value == null) return null;
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return typeof value === "object" ? value : null;
}

/** Normaliza lote para comparação (ex.: "0591 / 26E" ≡ "0591/26E"). */
export function normalizeLoteKey(lote) {
  return String(lote || "")
    .trim()
    .replace(/\s*\/\s*/g, "/")
    .replace(/\s+/g, " ")
    .toUpperCase();
}

function notaFiscalFromValidacao(row) {
  const payload = asPayload(row?.entrada_payload);
  return String(
    payload?.nota_fiscal ||
      payload?.lotes?.[0]?.nota_fiscal ||
      row?.nota_fiscal ||
      ""
  ).trim();
}

function notaFiscalFromEntrada(entrada) {
  return String(
    entrada?.nota_fiscal || entrada?.lotes?.[0]?.nota_fiscal || ""
  ).trim();
}

export function parseTankEntries(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * tank_entries do estoque de MP → destinos no formato do modal de recebimento.
 */
export function destinosFromTankEntries(tankEntries) {
  const byTank = new Map();
  for (const entry of parseTankEntries(tankEntries)) {
    const tanka = String(entry?.tank_name || "").trim();
    const volume = Number(entry?.volume) || 0;
    if (!tanka || !(volume > 0)) continue;
    const prev = byTank.get(tanka) || { volume: 0, massa: 0 };
    byTank.set(tanka, {
      volume: prev.volume + volume,
      massa: prev.massa + (Number(entry?.mass) || 0),
    });
  }
  return Array.from(byTank.entries()).map(([tanka_codigo, totals]) => ({
    tipo_embalagem: "Tankagem",
    tanka_codigo,
    volume: totals.volume,
    volume_total: totals.volume,
    peso_liquido: totals.massa > 0 ? totals.massa : null,
  }));
}

function validacaoQuantidade(row) {
  const direct = Number(row?.quantidade);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const payload = asPayload(row?.entrada_payload);
  const fromPayload = Number(payload?.quantidade);
  if (Number.isFinite(fromPayload) && fromPayload > 0) return fromPayload;
  const lotes = Array.isArray(payload?.lotes) ? payload.lotes : [];
  const fromLotes = lotes.reduce(
    (sum, lote) => sum + (Number(lote?.quantidade) || 0),
    0
  );
  return fromLotes > 0 ? fromLotes : 0;
}

/**
 * Escolhe a validação desta entrada sem herdar destinos de outro recebimento
 * com o mesmo lote/produto/cliente (ex.: E740 vs E737).
 */
export function pickValidacaoRowForEntrada(entrada, rows = [], mpIds = []) {
  const list = Array.isArray(rows) ? rows.filter(Boolean) : [];
  if (list.length === 0) return null;

  const mpIdSet = new Set((mpIds || []).map(String).filter(Boolean));
  const entradaId = entrada?.id != null ? String(entrada.id) : "";
  const qty =
    Number(entrada?.quantidade) ||
    Number(entrada?.saldo_inicial) ||
    (entrada?.lotes || []).reduce(
      (sum, lote) => sum + (Number(lote?.quantidade) || 0),
      0
    ) ||
    0;

  if (entradaId) {
    const byEntrada = list.find(
      (row) => String(row?.entrada_id || "") === entradaId
    );
    if (byEntrada) return byEntrada;
  }

  if (mpIdSet.size > 0) {
    const byMp = list.find((row) =>
      parseIdList(row?.estoque_mp_ids).some((id) => mpIdSet.has(String(id)))
    );
    if (byMp) return byMp;
  }

  const nf = notaFiscalFromEntrada(entrada);
  if (nf) {
    const byNf = list.filter((row) => notaFiscalFromValidacao(row) === nf);
    if (byNf.length === 1) return byNf[0];
  }

  const loteKey = normalizeLoteKey(
    entrada?.lote || entrada?.lotes?.[0]?.lote || ""
  );
  const byLoteNorm =
    loteKey.length > 0
      ? list.filter((row) => normalizeLoteKey(row?.lote) === loteKey)
      : list;

  if (qty > 0) {
    const pool = byLoteNorm.length > 0 ? byLoteNorm : list;
    const byQty = pool.filter(
      (row) => Math.abs(validacaoQuantidade(row) - qty) < 1
    );
    if (byQty.length === 1) return byQty[0];
  }

  if (byLoteNorm.length === 1) return byLoteNorm[0];

  const byProdCliente = list.filter(
    (row) =>
      row?.produto_codigo &&
      entrada?.produto_codigo &&
      row.produto_codigo === entrada.produto_codigo &&
      row.cliente_nome === entrada.cliente_nome
  );
  // Só aceita produto+cliente quando o match é único — senão mistura destinos.
  if (byProdCliente.length === 1) return byProdCliente[0];
  if (list.length === 1) return list[0];
  return null;
}
