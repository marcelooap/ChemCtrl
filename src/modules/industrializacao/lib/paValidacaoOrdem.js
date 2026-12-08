import { normProdutoKey } from "@transbordo/lib/cadastroProdutosCentral";
import { normCodigoProduto } from "@transbordo/lib/produtoMatch";
import { parseDensidade, roundMass, roundVolume } from "@transbordo/lib/format";

/** Código com/sem zero à esquerda representa o mesmo PA somente no mesmo cliente e nome. */
export function isProdutoAcabadoDaOrdem({ codigo, nome, cliente }, receitas = []) {
  const code = normCodigoProduto(codigo);
  const product = normProdutoKey(nome);
  const client = normProdutoKey(cliente);
  return Boolean(code && product && client && receitas.some((receita) =>
    normCodigoProduto(receita.code) === code &&
    normProdutoKey(receita.product_name) === product &&
    normProdutoKey(receita.client) === client
  ));
}

export function isValidacaoPaGranel(tipo, payload) {
  return tipo === "granel_transbordo" &&
    payload?.produto_acabado_industrializacao === true;
}

/** Uma ficha por tanka da OT, sem alterar fichas de produções anteriores. */
export function buildVasilhamesTankagemPa(validacao, payload, operatorName = "") {
  const byTank = new Map();
  const density = parseDensidade(payload?.densidade);
  for (const destino of payload?.destinos || []) {
    if (destino?.tipo_embalagem !== "Tankagem") continue;
    const name = String(destino.tanka_codigo || destino.placa || "").trim();
    const volume = roundVolume(destino.volume_total || destino.volume || 0);
    if (!name || volume <= 0) {
      throw new Error("Informe a tanka e o volume de cada destino de Tankagem.");
    }

    const key = normProdutoKey(name);
    const previous = byTank.get(key);
    const net = roundMass(destino.peso_liquido ?? volume * density);
    const tare = roundMass(destino.tara || 0);
    const lotes = new Set([
      ...(previous?.lot ? previous.lot.split(" / ") : []),
      ...(destino.composicao || []).map((item) => item.lote).filter(Boolean),
      ...[destino.lote || validacao.lote].filter(Boolean),
    ]);

    byTank.set(key, {
      op_number: `OT-${validacao.numero}`,
      container_number: previous?.container_number || name,
      barril_number: destino.barril || previous?.barril_number || "-",
      product: validacao.produto_nome || payload.produto_nome || "",
      client: validacao.cliente_nome || payload.cliente_nome || "",
      lot: [...lotes].join(" / "),
      type: "Tankagem",
      volume: roundVolume((previous?.volume || 0) + volume),
      initial_volume: roundVolume((previous?.initial_volume || 0) + volume),
      tare: tare || previous?.tare || 0,
      net_weight: roundMass((previous?.net_weight || 0) + net),
      gross_weight: roundMass((previous?.net_weight || 0) + net + (tare || previous?.tare || 0)),
      seals: destino.lacres || previous?.seals || "-",
      sling: destino.eslinga || previous?.sling || "-",
      gps: destino.gps || previous?.gps || "-",
      min_test_date: destino.menor_teste || previous?.min_test_date || null,
      operator: payload.operadores?.join(", ") || operatorName,
      status: "No Pátio",
      is_fractional: false,
    });
  }
  return [...byTank.values()];
}

/** O checkpoint da validação e a chave OT + tanka permitem retomar sem somar o volume novamente. */
export async function saveVasilhamesTankagemPa(containerEntity, rows) {
  if (!rows.length) return;
  const existing = await containerEntity.filter({ op_number: rows[0].op_number });
  const savedTanks = new Set(existing.map((row) => normProdutoKey(row.container_number)));
  const missing = rows.filter((row) => !savedTanks.has(normProdutoKey(row.container_number)));
  if (!missing.length) return;

  const recent = await containerEntity.list("-created_date", 1000);
  const maxRegId = recent.reduce((max, row) => Math.max(max, Number(row.registration_id) || 0), 0);
  await containerEntity.bulkCreate(missing.map((row, i) => ({
    ...row,
    registration_id: maxRegId + i + 1,
  })));
}
