import { jsPDF } from "jspdf";
import { buildEntradaRecebimentoViewModel } from "@transbordo/lib/entradaRecebimentoViewData";
import {
  drawMainHeader,
  addInfoCards,
  drawSectionTitle,
  drawSoftTable,
  paintFooter,
  setPdfFooter,
} from "@transbordo/lib/pdfReportLayout";
import { drawOrgaoControladoBanner } from "@transbordo/lib/pdfOrgaoControladoBanner";

const TABLE_HEADER = { headerTone: "dark" };

export async function buildEntradaRecebimentoPdfDoc(input = {}) {
  const view = buildEntradaRecebimentoViewModel(input);
  if (!view) return null;

  const doc = new jsPDF({ format: "a4", orientation: "portrait", unit: "mm" });
  doc.setProperties({ title: view.pdfTitle });
  setPdfFooter(doc, { center: view.entradaId });

  let y = drawMainHeader(doc, {
    title: view.pdfTitle,
    subtitle: view.dataEntrada,
    badge: view.entradaId !== "-" ? view.entradaId : "",
  });

  y = addInfoCards(
    doc,
    y,
    [
      ["ID de Entrada", view.entradaId],
      ["Data de Entrada", view.dataEntrada],
    ],
    2
  );

  if (view.controle.banner) {
    y = await drawOrgaoControladoBanner(doc, y, view.controle.banner);
  }

  y = drawSectionTitle(doc, y, "Produtos Recebidos");
  const prodHeaders = ["Cód", "Produto", "Nota Fiscal", "Quantidade", "Unidade", "Lote"];
  const prodWidths = [16, 52, 28, 24, 22, 22];
  if (view.controle.mostrarPorProduto) {
    prodHeaders.push("Órgão");
    prodWidths[1] -= 8;
    prodWidths.push(26);
  }
  y = drawSoftTable(doc, y, {
    ...TABLE_HEADER,
    headers: prodHeaders,
    widths: prodWidths,
    rows: view.produtosRows.map((r) => {
      const row = [
        r.codigo,
        r.produto,
        r.notaFiscal,
        r.quantidade,
        r.unidade,
        r.lote,
      ];
      if (view.controle.mostrarPorProduto) row.push(r.orgaoLabel);
      return row;
    }),
  });

  y = drawSectionTitle(doc, y, "Controle de Qualidade");
  y = drawSoftTable(doc, y, {
    ...TABLE_HEADER,
    headers: ["Lote", "Fabricação", "Validade", "Dias p/ Vencer", "Densidade"],
    widths: [30, 30, 30, 32, 30],
    rows: view.qualidadeRows.map((r) => [
      r.lote,
      r.fabricacao,
      r.validade,
      r.diasParaVencer,
      r.densidade,
    ]),
  });

  if (view.embalados) {
    y = drawSectionTitle(doc, y, "Embalagens Recebidas");
    const embRows = view.embalados.rows.map((r) => [
      r.lote,
      r.tipoEmbalagem,
      r.quantidadeEmbalagens,
      r.pesoLiquido,
      r.localArmazenagem,
      r.qtdPaletes,
    ]);
    if (view.embalados.rows.length > 1) {
      embRows.push([
        "Total",
        "",
        view.embalados.totalEmbalagens,
        "",
        "",
        view.embalados.totalPaletes,
      ]);
    }
    y = drawSoftTable(doc, y, {
      ...TABLE_HEADER,
      headers: [
        "Lote",
        "Tipo de Embalagem",
        "Qtd. Emb.",
        "Peso Líq. / Emb.",
        "Local Armaz.",
        "Paletes",
      ],
      widths: [28, 42, 24, 34, 34, 20],
      rows: embRows,
    });
  }

  if (view.tanques) {
    y = drawSectionTitle(doc, y, "Tanques Recebidos");
    const tanqueRows = view.tanques.rows.map((r) => [
      r.tanque,
      r.volume,
      r.pesoLiquido,
      r.pesoBruto,
      r.lacres,
    ]);
    if (view.tanques.rows.length > 1) {
      tanqueRows.push([
        "Total",
        view.tanques.totalVolume,
        view.tanques.totalPesoLiquido,
        view.tanques.totalPesoBruto,
        "",
      ]);
    }
    y = drawSoftTable(doc, y, {
      ...TABLE_HEADER,
      headers: [
        "Nº do Tanque",
        "Volume (L)",
        "Peso Líq. (kg)",
        "Peso Bruto (kg)",
        "Lacres",
      ],
      widths: [40, 28, 32, 34, 48],
      rows: tanqueRows,
    });
  }

  if (view.pesagem) {
    const p = view.pesagem;
    y = drawSectionTitle(doc, y, "Pesagem");
    const pesHeaders = [
      "Ticket",
      "Peso Bruto (kg)",
      "Peso Líquido (kg)",
      "Tara (kg)",
    ];
    const pesWidths = [28, 34, 34, 30];
    const pesRow = [p.ticket || "—", p.pesoBruto, p.pesoLiquido, p.tara];
    if (p.showDiferencaCol) {
      pesHeaders.push("Diferença");
      pesWidths.push(30);
      pesRow.push(p.diferenca);
    }
    pesHeaders.push("Margem");
    pesWidths.push(34);
    pesRow.push(p.margem);

    y = drawSoftTable(doc, y, {
      ...TABLE_HEADER,
      headers: pesHeaders,
      widths: pesWidths,
      rows: [pesRow],
    });

    if (p.alertaNotaFiscal) {
      y = addInfoCards(
        doc,
        y,
        [
          [
            "Nota Fiscal",
            `Quantidade a ser considerada na Nota Fiscal: ${p.alertaNotaFiscal}`,
            2,
            true,
          ],
        ],
        2
      );
    }
  }

  if (view.transbordo) {
    y = drawSectionTitle(doc, y, "Transbordo");
    const rows = view.transbordo.rows.map((r) => [
      r.op,
      r.destino,
      r.volume,
      r.massa,
    ]);
    rows.push(["Total", "", view.transbordo.totalVolume, view.transbordo.totalMassa]);
    y = drawSoftTable(doc, y, {
      ...TABLE_HEADER,
      headers: ["OP", "Destino", "Volume (L)", "Massa (kg)"],
      widths: [28, 78, 34, 34],
      rows,
    });
  }

  paintFooter(doc);
  return { doc, view };
}

export async function downloadEntradaRecebimentoPdf(input = {}) {
  const built = await buildEntradaRecebimentoPdfDoc(input);
  if (!built) return;
  built.doc.save(built.view.fileName);
}
