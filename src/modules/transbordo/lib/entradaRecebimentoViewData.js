import {
  formatMass,
  formatVolume,
  formatDensidade,
  formatNum,
  formatQuantidade,
  roundMass,
  alignDestinosMassaToQuantidade,
} from "@transbordo/lib/format";
import { origemPertenceAEntrada } from "@transbordo/lib/entradaCodigo";
import { isDestinoEstoqueEmbalado } from "@transbordo/lib/tiposEmbalagem";
import {
  getQuantidadeNotaFiscal,
  loteToKg,
  kgToLoteUnidade,
} from "@transbordo/lib/conversao";
import { formatEtiquetaEmbalagemPlaca } from "@transbordo/lib/etiquetaConfig";
import { resolveTipoRecebimento } from "@transbordo/lib/tipoRecebimento";

export { alignDestinosMassaToQuantidade } from "@transbordo/lib/format";

function resolvePesoLiquidoVasilhame(lote) {
  if (lote?.peso_liquido != null && lote.peso_liquido !== "") {
    return Number(lote.peso_liquido);
  }
  const volume = Number(lote?.volume);
  const dens =
    parseFloat(String(lote?.densidade ?? "").replace(",", ".")) || 0;
  if (!(volume > 0) || !(dens > 0)) return null;
  return roundMass(volume * dens);
}

function resolvePesoBrutoVasilhame(lote, pesoLiquido) {
  if (lote?.peso_bruto != null && lote.peso_bruto !== "") {
    return Number(lote.peso_bruto);
  }
  const tara = Number(lote?.tara);
  const liquido =
    pesoLiquido != null && Number.isFinite(pesoLiquido)
      ? pesoLiquido
      : resolvePesoLiquidoVasilhame(lote);
  if (!(tara > 0) || liquido == null || !Number.isFinite(liquido)) return null;
  return roundMass(tara + liquido);
}

function vasilhamePertenceEntradaRecebimento(vasilhame, entrada, entradaId) {
  if (!vasilhame) return false;
  const code = String(entradaId || entrada?.id_entrada || "").trim().toUpperCase();
  if (code && /^E\d+$/i.test(code)) {
    const vCode = String(vasilhame.codigo || "").trim().toUpperCase();
    const vOp = String(vasilhame.numero_op || "").trim().toUpperCase();
    if (vCode === code || vOp === code) return true;
  }
  const entradaUuid = entrada?.id ? String(entrada.id) : "";
  return (vasilhame.composicao || []).some((item) => {
    if (entradaUuid && item?.entrada_id && String(item.entrada_id) === entradaUuid) {
      return true;
    }
    if (
      code &&
      /^E\d+$/i.test(code) &&
      item?.entrada_codigo &&
      String(item.entrada_codigo).trim().toUpperCase() === code
    ) {
      return true;
    }
    return false;
  });
}

function mergeLoteWithTank(lote, tank) {
  if (!tank) return lote;
  return {
    ...lote,
    placa: lote.placa || tank.placa || "",
    barril: lote.barril || tank.barril || "",
    volume:
      lote.volume != null && lote.volume !== "" ? lote.volume : tank.volume,
    tara: lote.tara != null && lote.tara !== "" ? lote.tara : tank.tara,
    peso_liquido:
      lote.peso_liquido != null && lote.peso_liquido !== ""
        ? lote.peso_liquido
        : tank.peso_liquido,
    peso_bruto:
      lote.peso_bruto != null && lote.peso_bruto !== ""
        ? lote.peso_bruto
        : tank.peso_bruto,
    lacres: String(lote.lacres || "").trim() || tank.lacres || "",
  };
}

function buildTanquesRecebimento(
  lotes,
  { entrada = null, entradaId = null, vasilhames = [] } = {}
) {
  const tanksById = new Map(
    (vasilhames || []).filter((v) => v?.id != null).map((v) => [String(v.id), v])
  );
  const entradaTanks = (vasilhames || []).filter((v) =>
    vasilhamePertenceEntradaRecebimento(v, entrada, entradaId)
  );
  const usedTankIds = new Set();

  const vasilhameLotes = (lotes || [])
    .filter((l) => resolveTipoRecebimento(l) === "vasilhame")
    .map((l) => {
      let tank = l.vasilhame_id ? tanksById.get(String(l.vasilhame_id)) : null;
      if (!tank && !String(l.placa || "").trim()) {
        const loteCode = String(l.lote || "").trim().toLowerCase();
        tank =
          entradaTanks.find(
            (v) =>
              !usedTankIds.has(String(v.id)) &&
              loteCode &&
              String(v.lote || "").trim().toLowerCase() === loteCode
          ) ||
          entradaTanks.find((v) => !usedTankIds.has(String(v.id))) ||
          null;
      }
      if (tank?.id != null) usedTankIds.add(String(tank.id));
      return mergeLoteWithTank(l, tank);
    });

  // Fallback para entradas legadas sem tipo_recebimento='vasilhame', mas com tanque direto da entrada (codigo === E###)
  const fallbackCode = String(entradaId || entrada?.id_entrada || "")
    .trim()
    .toUpperCase();
  const directTanks =
    vasilhameLotes.length === 0 && /^E\d+$/i.test(fallbackCode)
      ? entradaTanks.filter(
          (v) =>
            String(v.codigo || "").trim().toUpperCase() === fallbackCode ||
            String(v.numero_op || "").trim().toUpperCase() === fallbackCode
        )
      : [];

  const sourceRows = vasilhameLotes.length > 0 ? vasilhameLotes : directTanks;
  if (sourceRows.length === 0) return null;

  let totalVolume = 0;
  let totalPesoLiquido = 0;
  let totalPesoBruto = 0;
  let hasPesoLiquido = false;
  let hasPesoBruto = false;

  const rows = sourceRows.map((l) => {
    const volumeNum = Number(l.volume);
    const pesoLiquidoNum = resolvePesoLiquidoVasilhame(l);
    const pesoBrutoNum = resolvePesoBrutoVasilhame(l, pesoLiquidoNum);

    if (Number.isFinite(volumeNum) && volumeNum > 0) totalVolume += volumeNum;
    if (pesoLiquidoNum != null && Number.isFinite(pesoLiquidoNum)) {
      totalPesoLiquido += pesoLiquidoNum;
      hasPesoLiquido = true;
    }
    if (pesoBrutoNum != null && Number.isFinite(pesoBrutoNum)) {
      totalPesoBruto += pesoBrutoNum;
      hasPesoBruto = true;
    }

    return {
      tanque: formatEtiquetaEmbalagemPlaca(l.placa, l.barril) || "-",
      volume: formatVolume(l.volume, { empty: "-" }),
      pesoLiquido: formatMass(pesoLiquidoNum, { empty: "-" }),
      pesoBruto: formatMass(pesoBrutoNum, { empty: "-" }),
      lacres: String(l.lacres || "").trim() || "-",
    };
  });

  return {
    rows,
    totalVolume: formatVolume(totalVolume, { empty: "-" }),
    totalPesoLiquido: hasPesoLiquido
      ? formatMass(totalPesoLiquido, { empty: "-" })
      : "-",
    totalPesoBruto: hasPesoBruto
      ? formatMass(totalPesoBruto, { empty: "-" })
      : "-",
  };
}

function buildEmbaladosRecebimento(lotes, { entrada = null } = {}) {
  const embaladoLotes = (lotes || []).filter(
    (l) => resolveTipoRecebimento(l) === "embalado"
  );
  if (embaladoLotes.length === 0) return null;

  let totalEmbalagens = 0;
  let hasTotalEmbalagens = false;
  let totalPaletes = 0;
  let hasTotalPaletes = false;

  const rows = embaladoLotes.map((l) => {
    const tipoEmbalagem =
      String(l.tipo_embalagem || entrada?.tipo_embalagem || "").trim() || "-";
    const qtdEmbRaw =
      l.quantidade_embalagens ?? entrada?.quantidade_embalagens ?? null;
    const qtdEmbNum =
      qtdEmbRaw != null && qtdEmbRaw !== "" ? Number(qtdEmbRaw) : NaN;
    if (Number.isFinite(qtdEmbNum) && qtdEmbNum > 0) {
      totalEmbalagens += qtdEmbNum;
      hasTotalEmbalagens = true;
    }

    const pesoLiqRaw =
      l.peso_liquido ??
      l.capacidade_embalagem ??
      entrada?.peso_liquido ??
      entrada?.capacidade_embalagem ??
      null;
    const pesoLiqNum =
      pesoLiqRaw != null && pesoLiqRaw !== "" ? Number(pesoLiqRaw) : NaN;
    const unidade = String(
      l.unidade_medida || entrada?.unidade_medida || ""
    ).trim();
    const pesoLiquidoFmt = Number.isFinite(pesoLiqNum)
      ? `${formatQuantidade(pesoLiqNum, { empty: "-" })}${unidade ? ` ${unidade}` : ""}`
      : "-";

    const localArmazenagem =
      String(l.local_armazenagem || entrada?.local_armazenagem || "").trim() ||
      "-";

    const paletesRaw = l.qtd_paletes ?? entrada?.qtd_paletes ?? null;
    const paletesNum =
      paletesRaw != null && paletesRaw !== "" ? Number(paletesRaw) : NaN;
    if (Number.isFinite(paletesNum) && paletesNum >= 0) {
      totalPaletes += paletesNum;
      hasTotalPaletes = true;
    }

    return {
      lote: l.lote || "-",
      tipoEmbalagem,
      quantidadeEmbalagens: Number.isFinite(qtdEmbNum)
        ? formatQuantidade(qtdEmbNum, { empty: "-" })
        : "-",
      pesoLiquido: pesoLiquidoFmt,
      localArmazenagem,
      qtdPaletes: Number.isFinite(paletesNum) ? formatNum(paletesNum, 0) : "-",
    };
  });

  return {
    rows,
    totalEmbalagens: hasTotalEmbalagens
      ? formatQuantidade(totalEmbalagens, { empty: "-" })
      : "-",
    totalPaletes: hasTotalPaletes ? formatNum(totalPaletes, 0) : "-",
  };
}

export function formatDateEntrada(dateStr) {
  if (!dateStr) return "-";
  const raw = String(dateStr);
  const d = raw.includes("T")
    ? new Date(raw)
    : new Date(`${raw.slice(0, 10)}T00:00:00`);
  if (isNaN(d)) return dateStr;
  return d.toLocaleDateString("pt-BR");
}

/** Dias restantes até a validade (negativo se já vencido). Sem validade → "-". */
export function formatDiasParaVencer(dateStr, { indeterminada = false } = {}) {
  if (indeterminada || !dateStr) return "-";
  const raw = String(dateStr).trim();
  if (!raw) return "-";
  const expiry = raw.includes("T")
    ? new Date(raw)
    : new Date(`${raw.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(expiry.getTime())) return "-";
  expiry.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return String(
    Math.round((expiry.getTime() - today.getTime()) / 86_400_000)
  );
}

export function resolveProdutoCadastro(lote, produtosById) {
  if (!lote) return null;
  if (lote.produto_id && produtosById.has(lote.produto_id)) {
    return produtosById.get(lote.produto_id);
  }
  const codigo = String(lote.produto_codigo || "").trim();
  const nome = String(lote.produto_nome || "").trim();
  return (
    [...produtosById.values()].find((p) => {
      if (codigo && String(p.codigo || "").trim() === codigo) return true;
      if (nome && String(p.produto || "").trim() === nome) return true;
      return false;
    }) || null
  );
}

export function resolveDensidade(lote, produtosById) {
  const produto = resolveProdutoCadastro(lote, produtosById);
  if (
    produto?.densidade_tabelada &&
    produto.densidade != null &&
    produto.densidade !== ""
  ) {
    return produto.densidade;
  }
  return lote.densidade;
}

export function resolveControleProduto(lote, produtosById) {
  const produto = resolveProdutoCadastro(lote, produtosById);
  const controlado = Boolean(produto?.controlado);
  const orgao = controlado ? produto?.orgao_regulamentador || null : null;
  return { controlado: controlado && Boolean(orgao), orgao };
}

export function formatDestinoRecebimento(d) {
  if (d.tipo_embalagem === "Tankagem") {
    return d.tanka_codigo || "Tankagem";
  }

  const isVasilhame =
    d.tipo_embalagem === "Vasilhame" || d.placa || d.barril;

  if (isVasilhame && (d.placa || d.barril)) {
    return formatEtiquetaEmbalagemPlaca(d.placa, d.barril) || "-";
  }

  if (isDestinoEstoqueEmbalado(d.tipo_embalagem)) {
    const qtd = Number(d.quantidade_embalagens) || 0;
    return qtd > 0 ? `${d.tipo_embalagem} (${qtd})` : d.tipo_embalagem;
  }

  return d.tipo_embalagem || d.tanka_codigo || "-";
}

function destinoVolume(d) {
  if (d.tipo_embalagem === "Tankagem") return Number(d.volume) || 0;
  return Number(d.volume_total ?? d.volume) || 0;
}

function destinoMassa(d, densidade) {
  if (d.peso_liquido != null && d.peso_liquido !== "") {
    return Number(d.peso_liquido) || 0;
  }
  const dens = Number(densidade) || 0;
  if (!(dens > 0)) return 0;
  return roundMass(destinoVolume(d) * dens);
}

/**
 * Quantidade informada da entrada em kg (mesma base da tabela de produtos).
 */
function resolveQuantidadeInformadaKg(entrada, lotes, lotesCount) {
  return roundMass(
    (lotes || []).reduce((sum, l) => {
      const qNf = getQuantidadeNotaFiscal(l, entrada, { lotesCount });
      const q =
        qNf != null && qNf !== ""
          ? qNf
          : l?.quantidade_declarada ?? l?.quantidade;
      return sum + loteToKg({ ...l, quantidade: q });
    }, 0)
  );
}

function buildProdutosById(produtos) {
  const map = new Map();
  (produtos || []).forEach((p) => map.set(p.id, p));
  return map;
}

function buildLotes(entrada) {
  if (!entrada) return [];
  if (entrada.lotes?.length > 0) return entrada.lotes;
  return [
    {
      produto_id: entrada.produto_id,
      produto_nome: entrada.produto_nome,
      produto_codigo: entrada.produto_codigo,
      nota_fiscal: entrada.nota_fiscal,
      lote: entrada.lote,
      quantidade: entrada.quantidade,
      quantidade_declarada: entrada.quantidade_declarada,
      unidade_medida: entrada.unidade_medida,
      data_fabricacao: entrada.data_fabricacao,
      data_validade: entrada.data_validade,
      densidade: entrada.densidade,
      tipo_recebimento: entrada.tipo_recebimento,
      embalado: entrada.embalado,
      tipo_embalagem: entrada.tipo_embalagem,
      quantidade_embalagens: entrada.quantidade_embalagens,
      capacidade_embalagem: entrada.capacidade_embalagem,
      local_armazenagem: entrada.local_armazenagem,
      qtd_paletes: entrada.qtd_paletes,
      vasilhame_id: entrada.vasilhame_id,
      placa: entrada.placa,
      barril: entrada.barril,
      volume: entrada.volume,
      tara: entrada.tara,
      peso_liquido: entrada.peso_liquido,
      peso_bruto: entrada.peso_bruto,
      lacres: entrada.lacres,
    },
  ];
}

function buildOrigemIds(entrada, estoque) {
  if (!entrada) return new Set();
  const ids = new Set([entrada.id]);
  (estoque || []).forEach((row) => {
    if (String(row.grupo_entrada || "").startsWith("TB")) return;
    if (row.entrada_id === entrada.id) ids.add(row.id);
  });
  return ids;
}

function buildDestinosList({
  entrada,
  entradaId,
  transbordos,
  origemIds,
  destinosInformados,
}) {
  if (!entrada) return [];
  const codigoRef = String(entradaId || "").trim().toUpperCase();

  const relacionados = (transbordos || []).filter((t) =>
    (t.origens || []).some((o) =>
      origemPertenceAEntrada(o, origemIds, codigoRef)
    )
  );

  const fromOperacao = relacionados.flatMap((t) =>
    (t.destinos || []).map((d) => {
      const volume = destinoVolume(d);
      const massa = destinoMassa(d, t.densidade);
      return {
        codigo: t.codigo_transbordo || "—",
        destino: formatDestinoRecebimento(d),
        volume,
        massa,
      };
    })
  );
  if (fromOperacao.length > 0) return fromOperacao;

  return (destinosInformados || []).map((d) => ({
    codigo: "—",
    destino: formatDestinoRecebimento(d),
    volume: destinoVolume(d),
    massa: destinoMassa(d, entrada?.densidade),
  }));
}

function buildDadosDiferencaPesagem({
  entrada,
  hasPesagem,
  pesoLiquido,
  lotes,
  lotesCount,
  produtosById,
  foraMargem,
}) {
  if (!entrada || !hasPesagem || !Number.isFinite(pesoLiquido) || pesoLiquido <= 0) {
    return null;
  }

  const firstLote = lotes[0] || {};
  const densidadeVal = resolveDensidade(firstLote, produtosById);
  const dens = parseFloat(String(densidadeVal || "").replace(",", ".")) || 0;
  const unidadeMedida = firstLote.unidade_medida || entrada.unidade_medida || "kg";

  const totalNfDeclarado = lotes.reduce((sum, l) => {
    const qNf = getQuantidadeNotaFiscal(l, entrada, { lotesCount });
    return sum + (parseFloat(String(qNf || "0").replace(",", ".")) || 0);
  }, 0);

  const totalNfKg = lotes.reduce((sum, l) => {
    const qNf = getQuantidadeNotaFiscal(l, entrada, { lotesCount });
    return sum + loteToKg({ ...l, quantidade: qNf });
  }, 0);

  const qtdRealUnidade =
    lotesCount === 1
      ? kgToLoteUnidade(pesoLiquido, unidadeMedida, dens)
      : lotes.reduce((sum, l) => {
          const lDens = resolveDensidade(l, produtosById);
          const lDensNum =
            parseFloat(String(lDens || "").replace(",", ".")) || 0;
          const lKg =
            totalNfKg > 0
              ? (pesoLiquido *
                  loteToKg({
                    ...l,
                    quantidade: getQuantidadeNotaFiscal(l, entrada, { lotesCount }),
                  })) /
                totalNfKg
              : pesoLiquido / lotesCount;
          return sum + kgToLoteUnidade(lKg, l.unidade_medida || unidadeMedida, lDensNum);
        }, 0);

  const difKg = pesoLiquido - totalNfKg;
  const difUnidade = qtdRealUnidade - totalNfDeclarado;
  const temDiferenca = foraMargem && Math.abs(difKg) >= 1;

  let diferencaFmt = null;
  if (temDiferenca) {
    const sign = difKg > 0 ? "+" : "";
    diferencaFmt =
      unidadeMedida.toLowerCase() === "kg"
        ? `${sign}${formatMass(difKg)} kg`
        : `${sign}${formatNum(difUnidade, 0)} ${unidadeMedida} (${sign}${formatMass(difKg)} kg)`;
  }

  return {
    unidadeMedida,
    qtdRealUnidade,
    temDiferenca,
    difKg,
    difUnidade,
    diferencaFmt,
    alertaNfFmt: temDiferenca
      ? `${formatNum(qtdRealUnidade, 0)} ${unidadeMedida}`
      : null,
  };
}

/**
 * Mesmos dados e formatação do modal ComunicacaoRecebimentoDialog (visualização de entradas).
 */
export function buildEntradaRecebimentoViewModel({
  entrada,
  entradaId,
  produtos = [],
  transbordos = [],
  estoque = [],
  vasilhames = [],
  destinosInformados = [],
  controleLotes = [],
} = {}) {
  if (!entrada) return null;

  const produtosById = buildProdutosById(produtos);
  const lotes = buildLotes(entrada);
  const lotesCount = lotes.length;

  const lotesControle = lotes.map((l, i) => {
    const doCadastro = resolveControleProduto(l, produtosById);
    if (doCadastro.controlado) return doCadastro;
    const externo = controleLotes[i];
    return externo?.controlado && externo.orgao_regulamentador
      ? { controlado: true, orgao: externo.orgao_regulamentador }
      : doCadastro;
  });

  const orgaos = [
    ...new Set(
      lotesControle.filter((c) => c.controlado && c.orgao).map((c) => c.orgao)
    ),
  ];
  const algumControlado = lotesControle.some((c) => c.controlado);
  const todosControlados =
    lotesControle.length > 0 && lotesControle.every((c) => c.controlado);
  const orgaoTexto = orgaos.join(" / ");
  const bannerLabel = todosControlados
    ? "Todos os produtos desta entrada são controlados"
    : "Contém produto(s) controlado(s) nesta entrada";
  const mostrarPorProduto = algumControlado && !todosControlados;

  const origemIds = buildOrigemIds(entrada, estoque);
  const quantidadeInformadaKg = resolveQuantidadeInformadaKg(
    entrada,
    lotes,
    lotesCount
  );

  const hasPesagem =
    Boolean(entrada.granel_pesagem) ||
    entrada.granel_peso_bruto != null ||
    entrada.granel_peso_liquido != null;

  const pesoBruto = Number(entrada.granel_peso_bruto);
  const pesoLiquido = Number(entrada.granel_peso_liquido);
  const pesosInformados =
    entrada.granel_peso_bruto != null &&
    entrada.granel_peso_bruto !== "" &&
    entrada.granel_peso_liquido != null &&
    entrada.granel_peso_liquido !== "";
  const diferenca =
    pesosInformados && Number.isFinite(pesoBruto) && Number.isFinite(pesoLiquido)
      ? pesoBruto - pesoLiquido
      : null;
  const dentroMargem = entrada.granel_margem === "dentro";
  const foraMargem = entrada.granel_margem === "fora";

  // Fora da margem: quantidade operacional = peso líquido (não a NF).
  const quantidadeAlvoKg =
    foraMargem && Number.isFinite(pesoLiquido) && pesoLiquido > 0
      ? roundMass(pesoLiquido)
      : quantidadeInformadaKg;

  // Comunicação: massa dos destinos deve reconciliar com a quantidade recebida
  // (tabela/estoque), não com NF stale nem residual de densidade antiga.
  const destinosList = alignDestinosMassaToQuantidade(
    buildDestinosList({
      entrada,
      entradaId,
      transbordos,
      origemIds,
      destinosInformados,
    }),
    quantidadeAlvoKg,
    { force: true }
  );

  const transbordoTotais = destinosList.reduce(
    (acc, d) => ({
      volume: acc.volume + (d.volume || 0),
      massa: acc.massa + (d.massa || 0),
    }),
    { volume: 0, massa: 0 }
  );
  // Garante total de massa idêntico à quantidade operacional.
  if (quantidadeAlvoKg > 0 && destinosList.length > 0) {
    transbordoTotais.massa = quantidadeAlvoKg;
  }

  const dadosDiferencaPesagem = buildDadosDiferencaPesagem({
    entrada,
    hasPesagem,
    pesoLiquido,
    lotes,
    lotesCount,
    produtosById,
    foraMargem,
  });

  const refId = String(entradaId || "-").trim() || "-";

  return {
    entradaId: refId,
    pdfTitle: `Recebimento ${refId}`,
    fileName: `${String(refId).replace(/[\\/:*?"<>|]+/g, "_")}.pdf`,
    dataEntrada: formatDateEntrada(
      entrada.data || entrada.created_date || entrada.created_at
    ),
    controle: {
      algumControlado,
      mostrarPorProduto,
      banner: algumControlado
        ? { orgao: orgaoTexto, label: bannerLabel }
        : null,
    },
    lotesControle,
    produtosRows: lotes.map((l, i) => {
      const controle = lotesControle[i] || {};
      return {
        codigo: l.produto_codigo || "-",
        produto: l.produto_nome || "-",
        notaFiscal: l.nota_fiscal || entrada.nota_fiscal || "-",
        quantidade: formatQuantidade(
          getQuantidadeNotaFiscal(l, entrada, { lotesCount }),
          { empty: "-" }
        ),
        unidade: l.unidade_medida || "-",
        lote: l.lote || "-",
        controle,
        orgaoLabel:
          controle.controlado && controle.orgao ? String(controle.orgao) : "-",
      };
    }),
    qualidadeRows: lotes.map((l) => ({
      lote: l.lote || "-",
      fabricacao: formatDateEntrada(l.data_fabricacao),
      validade: l.validade_indeterminada
        ? "Indeterminado"
        : formatDateEntrada(l.data_validade),
      diasParaVencer: formatDiasParaVencer(l.data_validade, {
        indeterminada: !!l.validade_indeterminada,
      }),
      densidade: formatDensidade(resolveDensidade(l, produtosById)),
    })),
    tanques: buildTanquesRecebimento(lotes, {
      entrada,
      entradaId: refId,
      vasilhames,
    }),
    embalados: buildEmbaladosRecebimento(lotes, { entrada }),
    pesagem: hasPesagem
      ? {
          ticket: entrada.granel_ticket
            ? String(entrada.granel_ticket).trim()
            : "—",
          pesoBruto: formatMass(entrada.granel_peso_bruto, { empty: "-" }),
          pesoLiquido: formatMass(entrada.granel_peso_liquido, { empty: "-" }),
          tara: diferenca == null ? "-" : formatMass(diferenca, { empty: "-" }),
          showDiferencaCol: Boolean(dadosDiferencaPesagem?.temDiferenca),
          diferenca: dadosDiferencaPesagem?.diferencaFmt || "-",
          margem: entrada.granel_margem
            ? dentroMargem
              ? "Dentro da margem"
              : "Fora da margem"
            : "—",
          alertaNotaFiscal: dadosDiferencaPesagem?.temDiferenca
            ? dadosDiferencaPesagem.alertaNfFmt
            : null,
          dentroMargem,
          foraMargem,
          dadosDiferencaPesagem,
        }
      : null,
    transbordo:
      destinosList.length > 0
        ? {
            rows: destinosList.map((d) => ({
              op: d.codigo,
              destino: d.destino,
              volume: formatVolume(d.volume, { empty: "-" }),
              massa: formatMass(d.massa, { empty: "-" }),
            })),
            totalVolume: formatVolume(transbordoTotais.volume, { empty: "-" }),
            totalMassa: formatMass(transbordoTotais.massa, { empty: "-" }),
          }
        : null,
  };
}
