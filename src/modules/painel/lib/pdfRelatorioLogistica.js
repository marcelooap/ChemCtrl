/**
 * Relatório gerencial de Logística em PDF (jsPDF + gráficos vetoriais).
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
  BG_SOFT,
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

const MONTH_FILE = [
  'Janeiro',
  'Fevereiro',
  'Marco',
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
  tolerancia: [5, 150, 105],
  bar: [37, 117, 209],
  meta: [220, 38, 38],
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

function sanitizeFilePart(value) {
  return String(value || 'Todos')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'Todos';
}

export function buildRelatorioLogisticaFilename({ clienteNome, month, year }) {
  const cliente = sanitizeFilePart(clienteNome || 'Todos');
  const mes =
    month == null || Number.isNaN(Number(month))
      ? 'Ano'
      : MONTH_FILE[Number(month)] || String(Number(month) + 1).padStart(2, '0');
  return `Relatorio_Logistica_${cliente}_${mes}_${year}.pdf`;
}

function formatGeneratedAt(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${mi}`;
}

function periodLabel(month, year) {
  if (month == null || Number.isNaN(Number(month))) return `Ano ${year}`;
  return `${MONTH_FULL[Number(month)] || '—'} / ${year}`;
}

function drawLegend(doc, items, x, y, { maxWidth = 70 } = {}) {
  let yy = y;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  for (const item of items) {
    const rgb = Array.isArray(item.color) ? item.color : hexToRgb(item.color);
    setFill(doc, rgb);
    doc.circle(x + 1.6, yy + 1.2, 1.4, 'F');
    setColor(doc, TEXT);
    const label = `${item.name}: ${fmtNum(item.value)} (${fmtPct(item.percent)})`;
    const lines = doc.splitTextToSize(label, maxWidth - 6);
    doc.text(lines, x + 5, yy + 2.2);
    yy += Math.max(5.2, lines.length * 3.6 + 1.2);
  }
  setColor(doc, TEXT);
  return yy;
}

function drawPieChart(doc, cx, cy, radius, slices) {
  const total = slices.reduce((acc, s) => acc + (Number(s.value) || 0), 0);
  if (!(total > 0)) {
    setDraw(doc, BORDER);
    doc.setLineWidth(0.4);
    doc.circle(cx, cy, radius, 'S');
    doc.setFontSize(8);
    setColor(doc, MUTED);
    doc.text('Sem dados', cx, cy, { align: 'center', baseline: 'middle' });
    setColor(doc, TEXT);
    return;
  }

  let angle = -Math.PI / 2;
  for (const slice of slices) {
    const value = Number(slice.value) || 0;
    if (!(value > 0)) continue;
    const sweep = (value / total) * Math.PI * 2;
    const end = angle + sweep;
    const rgb = Array.isArray(slice.color) ? slice.color : hexToRgb(slice.color);
    const steps = Math.max(10, Math.ceil((sweep / (Math.PI * 2)) * 56));
    setFill(doc, rgb);
    setDraw(doc, WHITE);
    doc.setLineWidth(0.2);
    for (let i = 0; i < steps; i += 1) {
      const a0 = angle + (sweep * i) / steps;
      const a1 = angle + (sweep * (i + 1)) / steps;
      doc.triangle(
        cx,
        cy,
        cx + Math.cos(a0) * radius,
        cy + Math.sin(a0) * radius,
        cx + Math.cos(a1) * radius,
        cy + Math.sin(a1) * radius,
        'FD'
      );
    }
    angle = end;
  }
  setDraw(doc, WHITE);
  doc.setLineWidth(0.5);
  doc.circle(cx, cy, radius, 'S');
}

function drawVerticalBarsWithMeta(doc, x, y, w, h, series, { meta = META_PCT } = {}) {
  setDraw(doc, BORDER);
  doc.setLineWidth(0.25);
  doc.rect(x, y, w, h, 'S');

  const padL = 10;
  const padR = 4;
  const padT = 6;
  const padB = 14;
  const plotX = x + padL;
  const plotY = y + padT;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const n = series.length || 12;
  const gap = 2.2;
  const barW = Math.max(4, (plotW - gap * (n - 1)) / n);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  setColor(doc, MUTED);
  [0, 25, 50, 75, 100].forEach((tick) => {
    const yy = plotY + plotH - (tick / 100) * plotH;
    setDraw(doc, BORDER);
    doc.setLineWidth(0.15);
    doc.line(plotX, yy, plotX + plotW, yy);
    doc.text(String(tick), plotX - 2, yy + 1, { align: 'right' });
  });

  // Meta 90%
  const metaY = plotY + plotH - (meta / 100) * plotH;
  setDraw(doc, COLORS.meta);
  doc.setLineWidth(0.45);
  doc.setLineDashPattern([1.4, 1.2], 0);
  doc.line(plotX, metaY, plotX + plotW, metaY);
  doc.setLineDashPattern([], 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  setColor(doc, COLORS.meta);
  doc.text(`Meta: ${meta}%`, plotX + plotW, metaY - 1.5, { align: 'right' });

  series.forEach((item, i) => {
    const bx = plotX + i * (barW + gap);
    const labelX = bx + barW / 2;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    setColor(doc, MUTED);
    doc.text(String(item.monthLabel || ''), labelX, y + h - 3.5, {
      align: 'center',
    });

    if (item.value == null || !(item.total > 0)) return;

    const barH = (Number(item.value) / 100) * plotH;
    const by = plotY + plotH - barH;
    setFill(doc, COLORS.bar);
    doc.roundedRect(bx, by, barW, Math.max(0.8, barH), 0.6, 0.6, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.8);
    setColor(doc, TEXT);
    const label = fmtPct(item.value);
    if (barH > 8) {
      doc.text(label, labelX, by + 4, { align: 'center' });
    } else {
      doc.text(label, labelX, by - 1.2, { align: 'center' });
    }
  });

  setColor(doc, TEXT);
}

function drawHorizontalBars(doc, x, y, w, h, items) {
  setDraw(doc, BORDER);
  doc.setLineWidth(0.25);
  doc.rect(x, y, w, h, 'S');

  if (!items.length) {
    doc.setFontSize(8);
    setColor(doc, MUTED);
    doc.text('Sem justificativas no período.', x + w / 2, y + h / 2, {
      align: 'center',
      baseline: 'middle',
    });
    setColor(doc, TEXT);
    return;
  }

  const padL = 58;
  const padR = 14;
  const padT = 6;
  const padB = 6;
  const plotX = x + padL;
  const plotW = w - padL - padR;
  const rowH = (h - padT - padB) / items.length;
  const maxVal = Math.max(...items.map((i) => Number(i.count) || 0), 1);

  items.forEach((item, idx) => {
    const cy = y + padT + idx * rowH + rowH / 2;
    const barH = Math.min(7, rowH * 0.55);
    const barW = ((Number(item.count) || 0) / maxVal) * plotW;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    setColor(doc, TEXT);
    const label = String(item.label || item.motivo || '—');
    const lines = doc.splitTextToSize(label, padL - 4);
    const textBlock = lines.slice(0, 2);
    const textY = cy - ((textBlock.length - 1) * 2.6) / 2;
    textBlock.forEach((line, li) => {
      doc.text(line, x + 2, textY + li * 2.6, { baseline: 'middle' });
    });

    setFill(doc, COLORS.bar);
    doc.roundedRect(plotX, cy - barH / 2, Math.max(1.2, barW), barH, 0.7, 0.7, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    setColor(doc, TEXT);
    doc.text(fmtNum(item.count), plotX + Math.max(1.2, barW) + 2, cy, {
      baseline: 'middle',
    });
  });

  setColor(doc, TEXT);
}

function drawChartCard(doc, y, title, drawBody, { height = 72 } = {}) {
  const w = contentW(doc);
  y = ensurePdfSpace(doc, y, height + 14);
  y = drawSectionTitle(doc, y, title);
  const cardY = y;
  setFill(doc, WHITE);
  setDraw(doc, BORDER);
  doc.setLineWidth(0.25);
  doc.roundedRect(M, cardY, w, height, 2.5, 2.5, 'FD');
  drawBody(M + 3, cardY + 3, w - 6, height - 6);
  return cardY + height + 6;
}

function drawThreePies(doc, y, groups) {
  const w = contentW(doc);
  const cardH = 78;
  y = ensurePdfSpace(doc, y, cardH + 8);
  const colW = (w - 6) / 3;

  groups.forEach((group, idx) => {
    const x = M + idx * (colW + 3);
    setFill(doc, WHITE);
    setDraw(doc, BORDER);
    doc.roundedRect(x, y, colW, cardH, 2.5, 2.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    setColor(doc, BLUE_DARK);
    const titleLines = doc.splitTextToSize(group.title, colW - 6);
    doc.text(titleLines, x + 3, y + 6);

    const slices = (group.slices || []).filter((s) => (s.value || 0) > 0);
    const pieCy = y + 38;
    const pieCx = x + colW * 0.34;
    drawPieChart(doc, pieCx, pieCy, 16, slices.length ? slices : group.slices || []);
    drawLegend(doc, group.slices || [], x + colW * 0.55, y + 20, {
      maxWidth: colW * 0.42,
    });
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
  const generatedAt = opts.generatedAt || new Date();
  const period = periodLabel(month, year);
  const generatedLabel = formatGeneratedAt(generatedAt);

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
    ['Emissão', generatedLabel, 1],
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
  y = drawThreePies(doc, y, [
    {
      title: 'Distribuição dos Agendamentos',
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

  y = drawChartCard(
    doc,
    y,
    'Evolução Mensal – Desempenho de Atraso INTK',
    (x, yy, ww, hh) => {
      drawVerticalBarsWithMeta(doc, x, yy, ww, hh, report?.monthlyDesempenhoIntk || []);
    },
    { height: 88 }
  );

  y = drawChartCard(
    doc,
    y,
    'Evolução Mensal – Desempenho de Atraso Cliente',
    (x, yy, ww, hh) => {
      drawVerticalBarsWithMeta(
        doc,
        x,
        yy,
        ww,
        hh,
        report?.monthlyDesempenhoCliente || []
      );
    },
    { height: 88 }
  );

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
  const intkH = Math.max(42, Math.min(110, 16 + motivosIntk.length * 8));
  const cliH = Math.max(42, Math.min(110, 16 + motivosCliente.length * 8));

  y = drawChartCard(
    doc,
    y,
    'Principais Justificativas – Atrasos INTK',
    (x, yy, ww, hh) => {
      drawHorizontalBars(doc, x, yy, ww, hh, motivosIntk);
    },
    { height: intkH }
  );

  y = drawChartCard(
    doc,
    y,
    'Principais Justificativas – Atrasos Cliente',
    (x, yy, ww, hh) => {
      drawHorizontalBars(doc, x, yy, ww, hh, motivosCliente);
    },
    { height: cliH }
  );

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
