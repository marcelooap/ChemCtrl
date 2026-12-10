import { entities } from "@transbordo/services/entities";
import { loteQuantidadeEstoque, loteUnidadeEstoque } from "@transbordo/lib/conversao";
import { resolveTipoRecebimento } from "@transbordo/lib/tipoRecebimento";
import { syncVasilhamesFromEntradaLotes } from "@transbordo/lib/syncVasilhamesFromEntrada";
import { allocateEntradaCodigo } from "@transbordo/lib/allocateBusinessCodes";
import { normalizeLoteValidade } from "@transbordo/lib/entradaForm";

const nullIfEmpty = (v) => (v === "" || v === undefined ? null : v);

function todayISO() {
  const d = new Date();
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

/**
 * Cria entrada + estoque + vasilhames (mesmo contrato da tela Entradas).
 * Usado na efetivação de validações de recebimento (embalado/vasilhame).
 */
export async function createEntradaCompleta({ data, produtos = [] }) {
  const lotesNormalizados = (data.lotes || []).map((l) =>
    normalizeLoteValidade({
      ...l,
      produto_id: nullIfEmpty(l.produto_id),
      data_fabricacao: nullIfEmpty(l.data_fabricacao),
      data_validade: nullIfEmpty(l.data_validade),
    })
  );
  const firstLote = lotesNormalizados[0] || {};
  const validadeIndeterminada =
    !!data.validade_indeterminada || !!firstLote.validade_indeterminada;
  // Flag vive em lotes[] (jsonb). Não enviar coluna inexistente no insert.
  const { validade_indeterminada: _omitFlag, ...dataRest } = data;

  const entradaPayload = {
    ...dataRest,
    data: data.data || todayISO(),
    cliente_id: nullIfEmpty(data.cliente_id),
    produto_id: nullIfEmpty(data.produto_id),
    data_fabricacao: nullIfEmpty(data.data_fabricacao),
    data_validade: validadeIndeterminada
      ? null
      : nullIfEmpty(data.data_validade),
    lotes: lotesNormalizados,
  };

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
    const tipo = resolveTipoRecebimento(lote);
    return {
      entrada_id: savedEntrada.id,
      entrada_codigo: entradaCodigo,
      grupo_entrada: grupoId,
      cliente_id: nullIfEmpty(data.cliente_id),
      cliente_nome: data.cliente_nome || "",
      produto_id: nullIfEmpty(lote.produto_id || data.produto_id),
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
      embalado: tipo === "embalado",
      peso_liquido:
        tipo === "embalado" || tipo === "vasilhame"
          ? lote.peso_liquido || null
          : null,
      quantidade_embalagens:
        tipo === "embalado" ? lote.quantidade_embalagens || null : null,
      local_armazenagem:
        tipo === "embalado" ? lote.local_armazenagem || null : null,
      qtd_paletes: tipo === "embalado" ? lote.qtd_paletes ?? null : null,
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
      validacao: data.validacao === "PENDENTE" ? "PENDENTE" : "VALIDADO",
      lotes: [lote],
    };
  });

  const savedEstoques =
    linhasJaGravadas.length > 0
      ? linhasJaGravadas
      : estoqueRecords.length > 0
        ? await entities.estoque.bulkCreate(estoqueRecords)
        : [];

  await syncVasilhamesFromEntradaLotes({
    lotes: entradaPayload.lotes,
    savedEntrada,
    savedEstoques,
    entradaCodigo,
    clienteId: nullIfEmpty(data.cliente_id),
    clienteNome: data.cliente_nome || "",
    produtos,
  });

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
