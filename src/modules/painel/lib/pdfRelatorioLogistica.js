/**
 * Relatório gerencial de Logística em PDF (jsPDF + gráficos em alta resolução).
 * Reutiliza indicadores de `@painel/lib/dashboardLogisticaMetrics`.
 */

import { jsPDF } from 'jspdf';
import {
  M,
  BLUE,
  BLUE_DARK,
  BORDER,
  TEXT,
  MUTED,
  WHITE,
  drawMainHeader,
  drawSectionTitle,
  addInfoCards,
  drawSoftTable,
  setPdfFooter,
  paintFooter,
  ensurePdfSpace,
  setColor,
  setFill,
  setDraw,
} from '@transbordo/lib/pdfReportLayout';
import {
  renderDonutChart,
  renderJustificativasChart,
  renderMonthlyPerformanceChart,
} from '@painel/lib/pdfRelatorioLogisticaCharts';

const MONTH_FULL = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const META_PCT = 90;

const COLORS = {
  agendados: [29, 78, 216],
  encaixes: [124, 58, 237],
  noPrazo: [5, 150, 105],
  intertank: [245, 158, 11],
  cliente: [37, 99, 235],
  naoInformado: [148, 163, 184],
  adiantado: [13, 148, 136],
  tolerancia: [16, 185, 129],
};

function hexToRgb(hex) {
  const h = String(hex || '').replace('#', '');
  if (h.length !== 6) return BLUE;
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

function pageW(doc) {
  return doc.internal.pageSize.getWidth();
}

function contentW(doc) {
  return pageW(doc) - 2 * M;
}

function fmtPct(value) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  const n = Number(value);
  return `${Number.isInteger(n) ? n : n.toFixed(1).replace(/\.0$/, '')}%`;
}

function fmtNum(value) {
  return String(Math.round(Number(value) || 0));
}

function sanitizeFileNamePart(value) {
  return String(value || 'Todos')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'Todos';
}

/** Ex.: Logistica VIBRA ENERGIA Dezembro - 2026.pdf */
export function buildRelatorioLogisticaFilename({ clienteNome, month, year }) {
  const cliente = sanitizeFileNamePart(clienteNome || 'Todos os clientes');
  const mes =
    month == null || Number.isNaN(Number(month))
      ? 'Ano'
      : MONTH_FULL[Number(month)] || String(Number(month) + 1);
  return `Logistica ${cliente} ${mes} - ${year}.pdf`;
}

function periodLabel(month, year) {
  if (month == null || Number.isNaN(Number(month))) return `Ano ${year}`;
  return `${MONTH_FULL[Number(month)] || '—'} / ${year}`;
}

function drawCardShell(doc, x, y, w, h) {
  setFill(doc, WHITE);
  setDraw(doc, BORDER);
  doc.setLineWidth(0.25);
  doc.roundedRect(x, y, w, h, 2.5, 2.5, 'FD');
}

function drawUnavailable(doc, x, y, w, h) {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  setColor(doc, MUTED);
  doc.text('Gráfico indisponível neste navegador.', x + w / 2, y + h / 2, {
    align: 'center',
    baseline: 'middle',
  });
  setColor(doc, TEXT);
}

/** Seção com título, subtítulo opcional e gráfico (PNG alta resolução) dentro de card. */
function drawChartSection(doc, y, { title, subtitle, dataUrl, heightMm }) {
  const w = contentW(doc);
  const pad = 4;
  const cardH = heightMm + pad * 2;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  const subLines = subtitle
    ? doc.splitTextToSize(String(subtitle), w - 5)
    : [];
  const subBlockH = subLines.length > 0 ? subLines.length * 3.6 + 4 : 0;

  y = ensurePdfSpace(doc, y, cardH + 12 + subBlockH);
  y = drawSectionTitle(doc, y, title);

  if (subLines.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    setColor(doc, MUTED);
    // drawSectionTitle retorna ~4–5 mm abaixo da linha-base do título;
    // avançamos mais um pouco para não colidir com descendentes (p, g, j).
    doc.text(subLines, M + 5, y + 1.5);
    setColor(doc, TEXT);
    y += subBlockH;
  }

  drawCardShell(doc, M, y, w, cardH);
  if (dataUrl) {
    doc.addImage(
      dataUrl,
      'PNG',
      M + pad,
      y + pad,
      w - pad * 2,
      heightMm,
      undefined,
      'FAST'
    );
  } else {
    drawUnavailable(doc, M, y, w, cardH);
  }
  return y + cardH + 7;
}

function legendRowLines(doc, item, nameW) {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  return doc.splitTextToSize(String(item.name || '—'), nameW);
}

function measureDonutLegend(doc, items, width) {
  const nameW = width - 22;
  return (items || []).reduce(
    (acc, item) => acc + Math.max(6, legendRowLines(doc, item, nameW).length * 3.2 + 2.8),
    0
  );
}

/** Legenda em linhas: marcador, nome, quantidade (negrito) e percentual. */
function drawDonutLegend(doc, items, x, y, width) {
  const nameW = width - 22;
  let yy = y;
  (items || []).forEach((item, idx) => {
    const lines = legendRowLines(doc, item, nameW);
    const rowH = Math.max(6, lines.length * 3.2 + 2.8);
    const cy = yy + rowH / 2;

    if (idx > 0) {
      setDraw(doc, [241, 245, 249]);
      doc.setLineWidth(0.2);
      doc.line(x, yy, x + width, yy);
    }

    const rgb = Array.isArray(item.color) ? item.color : hexToRgb(item.color);
    setFill(doc, rgb);
    doc.roundedRect(x, cy - 1.3, 2.6, 2.6, 0.7, 0.7, 'F');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    setColor(doc, TEXT);
    const textTop = cy - ((lines.length - 1) * 3.2) / 2;
    lines.forEach((line, li) => {
      doc.text(line, x + 4.4, textTop + li * 3.2, { baseline: 'middle' });
    });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    setColor(doc, TEXT);
    doc.text(fmtNum(item.value), x + width - 10, cy, { align: 'right', baseline: 'middle' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    setColor(doc, MUTED);
    doc.text(fmtPct(item.percent), x + width, cy, { align: 'right', baseline: 'middle' });

    yy += rowH;
  });
  setColor(doc, TEXT);
  return yy;
}

function drawThreeDonuts(doc, y, groups) {
  const w = contentW(doc);
  const gap = 3.5;
  const colW = (w - gap * 2) / 3;
  const donutSize = 38;
  const innerPad = 4;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  const titleH = Math.max(
    ...groups.map((g) => doc.splitTextToSize(g.title, colW - innerPad * 2).length * 3.6)
  );
  const legendH = Math.max(
    ...groups.map((g) => measureDonutLegend(doc, g.slices, colW - innerPad * 2))
  );
  const cardH = innerPad + titleH + 3 + donutSize + 4 + legendH + innerPad;
  y = ensurePdfSpace(doc, y, cardH + 6);

  groups.forEach((group, idx) => {
    const x = M + idx * (colW + gap);
    drawCardShell(doc, x, y, colW, cardH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    setColor(doc, BLUE_DARK);
    const titleLines = doc.splitTextToSize(group.title, colW - innerPad * 2);
    doc.text(titleLines, x + innerPad, y + innerPad + 2.6);

    const donutY = y + innerPad + titleH + 3;
    const dataUrl = renderDonutChart(group.slices, {
      sizeMm: donutSize,
      centerLabel: group.centerLabel,
    });
    if (dataUrl) {
      doc.addImage(
        dataUrl,
        'PNG',
        x + (colW - donutSize) / 2,
        donutY,
        donutSize,
        donutSize,
        undefined,
        'FAST'
      );
    } else {
      drawUnavailable(doc, x, donutY, colW, donutSize);
    }

    drawDonutLegend(
      doc,
      group.slices,
      x + innerPad,
      donutY + donutSize + 4,
      colW - innerPad * 2
    );
  });

  setColor(doc, TEXT);
  return y + cardH + 6;
}

function startLandscapePage(doc, ctx) {
  doc.addPage('a4', 'landscape');
  setPdfFooter(doc, {
    left: 'ChemCtrl — Relatório de Desempenho Logístico',
    center: ctx.period,
  });
  // Header compacto landscape
  let y = 12;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  setColor(doc, MUTED);
  doc.text('ChemCtrl', M, y + 4);
  y += 8;
  doc.setFontSize(13);
  setColor(doc, BLUE_DARK);
  doc.text(ctx.continuedTitle, M, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  setColor(doc, MUTED);
  doc.text(ctx.subtitle, M, y);
  y += 4;
  setDraw(doc, BLUE);
  doc.setLineWidth(0.5);
  doc.line(M, y, pageW(doc) - M, y);
  setColor(doc, TEXT);
  return y + 6;
}

/**
 * @param {object} report resultado de computePainelLogisticaDashboard (+ pedidos enriquecidos)
 * @param {{ clienteNome?: string, generatedAt?: Date }} opts
 */
export function generateRelatorioLogisticaPdf(report, opts = {}) {
  const year = report?.year;
  const month = report?.month;
  const clienteNome =
    opts.clienteNome || report?.clienteNome || 'Todos os clientes';
  const period = periodLabel(month, year);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  setPdfFooter(doc, {
    left: 'ChemCtrl — Relatório de Desempenho Logístico',
    center: period,
  });

  let y = drawMainHeader(doc, {
    title: 'Relatório de Desempenho Logístico',
    subtitle: `${clienteNome} · ${period}`,
    badge: 'Logística',
    footerCenter: period,
    footerLeft: 'ChemCtrl — Relatório de Desempenho Logístico',
  });

  y = addInfoCards(doc, y, [
    ['Cliente', clienteNome, 2],
    ['Período', period, 1],
    ['Total carregamentos', fmtNum(report?.totals?.total), 1],
    ['No prazo', `${fmtNum(report?.totals?.pontuais)} (${fmtPct(report?.totals?.pontualidadePct)})`, 1],
    ['Atrasados', `${fmtNum(report?.totals?.atrasados)} (${fmtPct(report?.totals?.atrasoPct)})`, 1],
    ['Atraso INTK', fmtNum(report?.totals?.atrasosIntertank), 1],
    ['Atraso Cliente', fmtNum(report?.totals?.atrasosCliente), 1],
    [
      'Indicador Logística',
      fmtPct(report?.totals?.indicadorLogisticaPct),
      1,
    ],
  ], 3);

  y += 2;
  y = drawThreeDonuts(doc, y, [
    {
      title: 'Distribuição dos Agendamentos',
      centerLabel: 'carregamentos',
      slices: (report?.agendamentoDistribution || []).map((s) => ({
        ...s,
        color:
          s.key === 'agendados'
            ? COLORS.agendados
            : s.key === 'encaixes'
              ? COLORS.encaixes
              : hexToRgb(s.color),
      })),
    },
    {
      title: 'Classificação dos Carregamentos',
      centerLabel: 'carregamentos',
      slices: (report?.classificacaoDistribution || []).map((s) => ({
        ...s,
        color:
          s.key === 'no_prazo'
            ? COLORS.noPrazo
            : s.key === 'intertank'
              ? COLORS.intertank
              : s.key === 'cliente'
                ? COLORS.cliente
                : COLORS.naoInformado,
      })),
    },
    {
      title: 'Desempenho dos Carregamentos no Prazo',
      centerLabel: 'no prazo',
      slices: (report?.noPrazoDistribution || []).map((s) => ({
        ...s,
        color:
          s.key === 'adiantado' ? COLORS.adiantado : COLORS.tolerancia,
      })),
    },
  ]);

  // Página 2 — evolução mensal
  doc.addPage('a4', 'portrait');
  y = drawMainHeader(doc, {
    title: 'Evolução dos Indicadores',
    subtitle: `${clienteNome} · ${year}`,
    badge: 'Anual',
    footerCenter: period,
  });

  const chartW = contentW(doc) - 8;
  const barsH = 76;

  y = drawChartSection(doc, y, {
    title: 'Evolução Mensal – Desempenho de Atraso INTK',
    subtitle: `Percentual de carregamentos sem atraso INTK em ${year}`,
    dataUrl: renderMonthlyPerformanceChart(report?.monthlyDesempenhoIntk || [], {
      widthMm: chartW,
      heightMm: barsH,
      meta: META_PCT,
    }),
    heightMm: barsH,
  });

  y = drawChartSection(doc, y, {
    title: 'Evolução Mensal – Desempenho de Atraso Cliente',
    subtitle: `Percentual de carregamentos sem atraso Cliente em ${year}`,
    dataUrl: renderMonthlyPerformanceChart(report?.monthlyDesempenhoCliente || [], {
      widthMm: chartW,
      heightMm: barsH,
      meta: META_PCT,
    }),
    heightMm: barsH,
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  setColor(doc, MUTED);
  const formulaHint = doc.splitTextToSize(
    'Fórmula: % desempenho = ((elegíveis − atrasos da categoria) ÷ elegíveis) × 100. Meta: 90%. Meses sem movimentação não exibem percentual.',
    contentW(doc)
  );
  y = ensurePdfSpace(doc, y, formulaHint.length * 3.5 + 2);
  doc.text(formulaHint, M, y);
  setColor(doc, TEXT);

  // Página 3 — justificativas
  doc.addPage('a4', 'portrait');
  y = drawMainHeader(doc, {
    title: 'Análise das Justificativas',
    subtitle: `${clienteNome} · ${period}`,
    badge: 'Motivos',
    footerCenter: period,
  });

  const motivosIntk = report?.motivosIntk || [];
  const motivosCliente = report?.motivosCliente || [];
  const intkChart = renderJustificativasChart(motivosIntk, {
    widthMm: chartW,
    color: COLORS.intertank,
  });
  const clienteChart = renderJustificativasChart(motivosCliente, {
    widthMm: chartW,
    color: COLORS.cliente,
  });

  y = drawChartSection(doc, y, {
    title: 'Principais Justificativas – Atrasos INTK',
    subtitle: `${fmtNum(report?.totals?.atrasosIntertank)} carregamento(s) com atraso INTK · ordenado por ocorrências`,
    dataUrl: intkChart?.dataUrl,
    heightMm: intkChart?.heightMm || 14,
  });

  y = drawChartSection(doc, y, {
    title: 'Principais Justificativas – Atrasos Cliente',
    subtitle: `${fmtNum(report?.totals?.atrasosCliente)} carregamento(s) com atraso Cliente · ordenado por ocorrências`,
    dataUrl: clienteChart?.dataUrl,
    heightMm: clienteChart?.heightMm || 14,
  });

  // Tabelas em landscape
  const tableCtx = {
    period,
    subtitle: `${clienteNome} · ${period}`,
    continuedTitle: 'Detalhamento dos Carregamentos',
  };

  const headers = [
    'ID Saída',
    'Data Prog.',
    'Hora Prog.',
    'Pedido Cliente',
    'Data Carreg.',
    'Hora Carreg.',
    'Justificativa',
  ];
  const widths = [32, 30, 26, 48, 30, 26, 77];
  const aligns = ['left', 'center', 'center', 'left', 'center', 'center', 'left'];
  const landscapeW = () => pageW(doc) - 2 * M;

  const toRow = (r) => [
    r.saidaCodigo || '—',
    r.dataProgramadaLabel || '—',
    r.horaProgramada || '—',
    r.pedidoCliente || '—',
    r.dataCarregadaLabel || '—',
    r.horaCarregada || '—',
    r.justificativa || '—',
  ];

  const drawDetailTable = (title, rows, emptyText) => {
    y = startLandscapePage(doc, {
      ...tableCtx,
      continuedTitle: title,
    });
    drawSoftTable(doc, y, {
      headers,
      rows: (rows || []).map(toRow),
      widths,
      aligns,
      fontSize: 7.5,
      headerTone: 'dark',
      contentWidth: landscapeW(),
      emptyText,
      onPageBreak: (d) =>
        startLandscapePage(d, {
          ...tableCtx,
          continuedTitle: `${title} (cont.)`,
        }),
    });
  };

  drawDetailTable(
    'Detalhamento dos Carregamentos – Atraso INTK',
    report?.atrasosIntertankDetail,
    'Não houve carregamentos com atraso INTK no período selecionado.'
  );

  drawDetailTable(
    'Detalhamento dos Carregamentos – Atraso Cliente',
    report?.atrasosClienteDetail,
    'Não houve carregamentos com atraso Cliente no período selecionado.'
  );

  paintFooter(doc);
  return doc;
}

/**
 * Monta o PDF e dispara o download.
 */
export function downloadRelatorioLogisticaPdf(report, opts = {}) {
  const doc = generateRelatorioLogisticaPdf(report, opts);
  const filename = buildRelatorioLogisticaFilename({
    clienteNome: opts.clienteNome || report?.clienteNome,
    month: report?.month,
    year: report?.year,
  });
  doc.save(filename);
  return filename;
}
