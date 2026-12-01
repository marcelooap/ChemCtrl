import { entities } from "@transbordo/services/entities";
import { loteQuantidadeEstoque, loteUnidadeEstoque } from "@transbordo/lib/conversao";
import { allocateEntradaCodigo } from "@transbordo/lib/allocateBusinessCodes";
import { normalizeLoteValidade } from "@transbordo/lib/entradaForm";
import { nullIfInvalidUuid } from "@transbordo/lib/persistTransbordo";

const nullIfEmpty = (v) => (v === "" || v === undefined ? null : v);

function todayISO() {
  const d = new Date();
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function isOrigemMp(origem) {
  const raw = String(origem || "").trim().toUpperCase();
  return raw === "MATERIA_PRIMA" || raw === "INDUSTRIALIZACAO";
}

/**
 * Cria entrada granel + linhas de estoque (mesmo contrato da tela Entradas).
 * @returns {Promise<{ savedEntrada: object, savedEstoques: object[], entrada_codigo: string }>}
 */
export async function createGranelEntrada({ data }) {
  const lotesNormalizados = (data.lotes || []).map((l) =>
    normalizeLoteValidade({
      ...l,
      produto_id: nullIfInvalidUuid(l.produto_id),
      data_fabricacao: nullIfEmpty(l.data_fabricacao),
      data_validade: nullIfEmpty(l.data_validade),
    })
  );
  const firstLote = lotesNormalizados[0] || {};
  const validadeIndeterminada =
    !!data.validade_indeterminada || !!firstLote.validade_indeterminada;
  const { validade_indeterminada: _omitFlag, ...dataRest } = data;

  const entradaPayload = {
    ...dataRest,
    data: data.data || todayISO(),
    cliente_id: nullIfInvalidUuid(data.cliente_id),
    produto_id: nullIfInvalidUuid(data.produto_id),
    data_fabricacao: nullIfEmpty(data.data_fabricacao),
    data_validade: validadeIndeterminada
      ? null
      : nullIfEmpty(data.data_validade),
    lotes: lotesNormalizados,
  };

  // Estoque unificado: se a MP já existe (mesmo NF/lote/qty), reusa — não gera outro E-code.
  if (isOrigemMp(data.origem) && lotesNormalizados.length > 0) {
    try {
      const { resolveEstoqueFromMpRows } = await import(
        "@industrializacao/lib/syncMpEntradaTransbordo"
      );
      const { base44 } = await import("@industrializacao/api/base44Client");
      const reused = [];
      for (const lote of lotesNormalizados) {
        const qty = Number(lote.quantidade) || 0;
        const query = {};
        if (lote.lote) query.lot = lote.lote;
        if (lote.produto_codigo) query.mp_code = lote.produto_codigo;
        if (lote.nota_fiscal) query.nota_fiscal = lote.nota_fiscal;
        const matches = Object.keys(query).length
          ? await base44.entities.RawMaterialStock.filter(query)
          : [];
        const hit = (matches || []).find((row) => {
          if (lote.lote && String(row.lot || "").trim() !== String(lote.lote).trim()) {
            return false;
          }
          if (
            lote.nota_fiscal &&
            String(row.nota_fiscal || "").trim() !== String(lote.nota_fiscal).trim()
          ) {
            return false;
          }
          return Math.abs((Number(row.initial_stock) || 0) - qty) < 0.051;
        });
        if (hit) reused.push(hit);
      }
      if (reused.length === lotesNormalizados.length) {
        return resolveEstoqueFromMpRows(reused);
      }
    } catch (err) {
      console.error("[createGranelEntrada] reuse MP:", err);
    }
  }

  const savedEntrada = await entities.entradas.create(entradaPayload);
  const linhasJaGravadas = await entities.estoque.filter({
    entrada_id: savedEntrada.id,
  });
  const entradaCodigo =
    linhasJaGravadas.find((row) => row?.entrada_codigo)?.entrada_codigo ||
    savedEntrada.id_entrada ||
    (await allocateEntradaCodigo((await entities.entradas.list())?.length || 0));
  const grupoId = data.grupo_entrada || `GRP-${Date.now()}`;

  const estoqueRecords = (entradaPayload.lotes || []).map((lote) => {
    const loteQtd = loteQuantidadeEstoque(lote);
    const lotePreco = lote.preco_unitario || data.preco_unitario || 0;
    return {
      entrada_id: savedEntrada.id,
      entrada_codigo: entradaCodigo,
      grupo_entrada: grupoId,
      cliente_id: nullIfInvalidUuid(data.cliente_id),
      cliente_nome: data.cliente_nome || "",
      produto_id: nullIfInvalidUuid(lote.produto_id || data.produto_id),
      produto_nome: lote.produto_nome || data.produto_nome,
      produto_codigo: lote.produto_codigo || data.produto_codigo,
      nota_fiscal: lote.nota_fiscal,
      lote: lote.lote,
      densidade: lote.densidade,
      data_fabricacao: nullIfEmpty(lote.data_fabricacao),
      data_validade: lote.validade_indeterminada
        ? null
        : nullIfEmpty(lote.data_validade),
      validade_indeterminada: !!lote.validade_indeterminada,
      saldo_inicial: loteQtd,
      quantidade: loteQtd,
      unidade_medida: loteUnidadeEstoque(lote),
      saldo_final: loteQtd,
      saldo_atual: loteQtd,
      preco_unitario: lotePreco,
      custo_total: loteQtd * lotePreco,
      embalado: false,
      peso_liquido: null,
      quantidade_embalagens: null,
      status_wms: data.status_wms || false,
      origem: data.origem || "convencional",
      granel_pesagem: data.granel_pesagem || false,
      granel_ticket: data.granel_ticket || null,
      granel_peso_bruto: data.granel_peso_bruto ?? null,
      granel_validacao_bruto: data.granel_validacao_bruto ?? null,
      granel_peso_liquido: data.granel_peso_liquido ?? null,
      granel_validacao_liquido: data.granel_validacao_liquido ?? null,
      granel_erro_admissivel: data.granel_erro_admissivel ?? null,
      granel_peso_minimo: data.granel_peso_minimo ?? null,
      granel_peso_maximo: data.granel_peso_maximo ?? null,
      granel_margem: data.granel_margem || null,
      lotes: [lote],
    };
  });

  const savedEstoques =
    linhasJaGravadas.length > 0
      ? linhasJaGravadas
      : estoqueRecords.length > 0
        ? await entities.estoque.bulkCreate(estoqueRecords)
        : [];

  if (savedEntrada?.id && savedEstoques.length > 0) {
    await entities.entradas.update(savedEntrada.id, {
      data: entradaPayload.data,
      cliente_id: entradaPayload.cliente_id,
      cliente_nome: data.cliente_nome || "",
      fornecedor: data.fornecedor ?? null,
      comunicacao_enviada: !!data.comunicacao_enviada,
      status_wms: !!data.status_wms,
      granel_pesagem: !!data.granel_pesagem,
      granel_ticket: data.granel_ticket || null,
      granel_peso_bruto: data.granel_peso_bruto ?? null,
      granel_validacao_bruto: data.granel_validacao_bruto ?? null,
      granel_peso_liquido: data.granel_peso_liquido ?? null,
      granel_validacao_liquido: data.granel_validacao_liquido ?? null,
      granel_erro_admissivel: data.granel_erro_admissivel ?? null,
      granel_peso_minimo: data.granel_peso_minimo ?? null,
      granel_peso_maximo: data.granel_peso_maximo ?? null,
      granel_margem: data.granel_margem || null,
    });
  }

  return {
    savedEntrada,
    savedEstoques,
    entrada_codigo: entradaCodigo,
  };
}
