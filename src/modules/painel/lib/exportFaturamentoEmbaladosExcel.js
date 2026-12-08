import i18n from '@/i18n';
import {
  REGISTRO_COM_MOVIMENTACAO,
  REGISTRO_SEM_MOVIMENTACAO,
  emptyFaturamentoTotals,
  filterFaturamentoRowsByMovimentacao,
  fromCents,
} from '@painel/lib/faturamentoEmbalados';

const COLORS = {
  brand: 'FF2575D1',
  brandDark: 'FF1B4F8A',
  ink: 'FF0F172A',
  muted: 'FF64748B',
  white: 'FFFFFFFF',
  soft: 'FFF1F5F9',
  softBlue: 'FFE8F1FB',
  orange: 'FFEA580C',
  orangeSoft: 'FFFFF7ED',
  sky: 'FF0284C7',
  skySoft: 'FFF0F9FF',
  green: 'FF059669',
  greenSoft: 'FFECFDF5',
  border: 'FFCBD5E1',
  zebra: 'FFF8FAFC',
};

function formatDateBR(iso) {
  const s = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '—';
  const [y, m, d] = s.split('-');
  return `${d}/${m}/${y}`;
}

function origemLabel(origem) {
  return i18n.t(`painel.faturamento.table.${origem === 'entrada' ? 'entrada' : origem === 'estoque' ? 'estoque' : 'saida'}`);
}

function formatProduto(row, dash = '—') {
  const codigo = String(row?.codigo || '').trim();
  const produto = String(row?.produto || '').trim();
  if (codigo && produto) return `${codigo} - ${produto}`;
  return produto || codigo || dash;
}

function moneyCell(centsOrNull) {
  if (centsOrNull == null) return null;
  return fromCents(centsOrNull);
}

function rateToNumber(value) {
  if (value == null || value === '') return null;
  const n = Number(String(value).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function applyMoneyFmt(cell) {
  if (cell.value == null || typeof cell.value !== 'number') return;
  cell.numFmt = '"R$"#,##0.00';
  cell.alignment = { horizontal: 'right', vertical: 'middle' };
}

function applyRateFmt(cell) {
  if (cell.value == null || typeof cell.value !== 'number') return;
  cell.numFmt = '"R$"#,##0.00####';
  cell.alignment = { horizontal: 'right', vertical: 'middle' };
}

function styleFill(cell, argb) {
  cell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb },
  };
}

function styleBorder(cell) {
  const border = { style: 'thin', color: { argb: COLORS.border } };
  cell.border = {
    top: border,
    left: border,
    bottom: border,
    right: border,
  };
}

function applyTableHeader(row, columnCount, fillArgb = COLORS.brand) {
  row.height = 24;
  for (let i = 1; i <= columnCount; i += 1) {
    const cell = row.getCell(i);
    cell.font = { bold: true, color: { argb: COLORS.white }, size: 10 };
    styleFill(cell, fillArgb);
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    styleBorder(cell);
  }
}

function applyDataRowStyle(row, columnCount, zebra) {
  row.height = 20;
  for (let i = 1; i <= columnCount; i += 1) {
    const cell = row.getCell(i);
    cell.font = { size: 10, color: { argb: COLORS.ink } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    if (zebra) styleFill(cell, COLORS.zebra);
    styleBorder(cell);
  }
}

function hideGridLines(ws, extraView = {}) {
  ws.views = [{ showGridLines: false, ...extraView }];
}

function fillMergedRange(ws, rowNumber, fromCol, toCol, fillArgb) {
  for (let c = fromCol; c <= toCol; c += 1) {
    const cell = ws.getCell(rowNumber, c);
    styleFill(cell, fillArgb);
    styleBorder(cell);
  }
}

/** Banner do Resumo — largura exatamente das 2 colunas da tabela. */
function writeBanner(ws, title, subtitle) {
  ws.mergeCells(1, 1, 1, 2);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { bold: true, size: 16, color: { argb: COLORS.white } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
  fillMergedRange(ws, 1, 1, 2, COLORS.brand);
  ws.getRow(1).height = 32;

  ws.mergeCells(2, 1, 2, 2);
  const subCell = ws.getCell(2, 1);
  subCell.value = subtitle;
  subCell.font = { size: 10, color: { argb: COLORS.white } };
  subCell.alignment = { vertical: 'middle', horizontal: 'center' };
  fillMergedRange(ws, 2, 1, 2, COLORS.brandDark);
  ws.getRow(2).height = 22;
}

/** Título de seção — merge só nas 2 colunas da tabela. */
function writeSectionTitle(ws, rowNumber, text, fillArgb = COLORS.softBlue) {
  ws.mergeCells(rowNumber, 1, rowNumber, 2);
  const cell = ws.getCell(rowNumber, 1);
  cell.value = text;
  cell.font = { bold: true, size: 11, color: { argb: COLORS.ink } };
  cell.alignment = { vertical: 'middle', horizontal: 'center' };
  fillMergedRange(ws, rowNumber, 1, 2, fillArgb);
  ws.getRow(rowNumber).height = 24;
  return rowNumber + 1;
}

function writeKvRow(ws, rowNumber, label, value, opts = {}) {
  const { bold = false, money = false, rate = false, labelFill = null, valueFill = null } =
    opts;
  const labelCell = ws.getCell(rowNumber, 1);
  const valueCell = ws.getCell(rowNumber, 2);
  labelCell.value = label;
  valueCell.value = value;
  labelCell.font = {
    bold,
    size: 10,
    color: { argb: COLORS.ink },
  };
  valueCell.font = {
    bold,
    size: 10,
    color: { argb: COLORS.ink },
  };
  labelCell.alignment = { vertical: 'middle', horizontal: 'center' };
  valueCell.alignment = { vertical: 'middle', horizontal: 'center' };
  if (labelFill) styleFill(labelCell, labelFill);
  if (valueFill) styleFill(valueCell, valueFill);
  styleBorder(labelCell);
  styleBorder(valueCell);
  if (money) applyMoneyFmt(valueCell);
  if (rate) applyRateFmt(valueCell);
  // Mantém centralizado mesmo após formatação monetária
  valueCell.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(rowNumber).height = 22;
  return rowNumber + 1;
}

function sortRowsByData(rows) {
  return [...rows].sort((a, b) => {
    const d = String(b.data || '').localeCompare(String(a.data || ''));
    if (d !== 0) return d;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

function buildMovimentacaoHeaders(t) {
  return [
    t('painel.faturamento.table.id'),
    t('painel.faturamento.table.dataRegistro'),
    t('painel.faturamento.table.origem'),
    t('painel.faturamento.table.produto'),
    t('painel.faturamento.table.lote'),
    t('painel.faturamento.table.quantidade'),
    t('painel.faturamento.table.cliente'),
    t('painel.faturamento.table.local'),
    t('painel.faturamento.table.paletes'),
    t('painel.faturamento.table.movimentacao'),
    t('painel.faturamento.table.colunaEntrada'),
    t('painel.faturamento.table.diasPatio'),
    t('painel.faturamento.table.armazenagem'),
    t('painel.faturamento.table.total'),
  ];
}

function buildEstoqueHeaders(t) {
  return [
    t('painel.faturamento.table.id'),
    t('painel.faturamento.table.dataRegistro'),
    t('painel.faturamento.table.origem'),
    t('painel.faturamento.table.produto'),
    t('painel.faturamento.table.lote'),
    t('painel.faturamento.table.quantidade'),
    t('painel.faturamento.table.cliente'),
    t('painel.faturamento.table.local'),
    t('painel.faturamento.table.paletes'),
    t('painel.faturamento.table.movimentacao'),
    t('painel.faturamento.table.diasPatio'),
    t('painel.faturamento.table.armazenagem'),
    t('painel.faturamento.table.total'),
  ];
}

function writeRecordsSheet({
  wb,
  sheetName,
  headers,
  rows,
  dash,
  includeDataEntrada,
  headerColor,
}) {
  const ws = wb.addWorksheet(sheetName, {
    properties: { defaultColWidth: 14 },
  });
  hideGridLines(ws, { state: 'frozen', ySplit: 1 });

  // Somente a tabela — cabeçalho na linha 1
  const headerRowIndex = 1;
  const headerRow = ws.getRow(headerRowIndex);
  headers.forEach((h, i) => {
    headerRow.getCell(i + 1).value = h;
  });
  applyTableHeader(headerRow, headers.length, headerColor);

  const quantidadeCol = 6;
  const moneyCols = includeDataEntrada ? [10, 13, 14] : [10, 12, 13];

  sortRowsByData(rows).forEach((r, idx) => {
    const values = includeDataEntrada
      ? [
          r.id || dash,
          formatDateBR(r.data),
          origemLabel(r.origem),
          formatProduto(r, dash),
          r.lote || dash,
          r.quantidade ?? dash,
          r.cliente || dash,
          r.local || dash,
          r.paletes ?? dash,
          moneyCell(r.movimentacaoCents),
          formatDateBR(r.dataEntrada),
          r.diasPatio ?? dash,
          moneyCell(r.armazenagemCents),
          moneyCell(r.total != null ? r.totalCents : null),
        ]
      : [
          r.id || dash,
          formatDateBR(r.data),
          origemLabel(r.origem),
          formatProduto(r, dash),
          r.lote || dash,
          r.quantidade ?? dash,
          r.cliente || dash,
          r.local || dash,
          r.paletes ?? dash,
          moneyCell(r.movimentacaoCents),
          r.diasPatio ?? dash,
          moneyCell(r.armazenagemCents),
          moneyCell(r.total != null ? r.totalCents : null),
        ];

    const dataRow = ws.getRow(headerRowIndex + 1 + idx);
    values.forEach((v, i) => {
      dataRow.getCell(i + 1).value = v;
    });
    applyDataRowStyle(dataRow, headers.length, idx % 2 === 1);

    const qtdCell = dataRow.getCell(quantidadeCol);
    if (typeof qtdCell.value === 'number') {
      qtdCell.numFmt = `#,##0.###${r.unidade ? ` "${r.unidade}"` : ''}`;
    }
    for (const col of moneyCols) {
      applyMoneyFmt(dataRow.getCell(col));
    }
    // Tudo centralizado (cabeçalho + dados)
    for (let c = 1; c <= headers.length; c += 1) {
      dataRow.getCell(c).alignment = {
        horizontal: 'center',
        vertical: 'middle',
        wrapText: true,
      };
    }
  });

  if (rows.length === 0) {
    const emptyRow = ws.getRow(headerRowIndex + 1);
    ws.mergeCells(headerRowIndex + 1, 1, headerRowIndex + 1, headers.length);
    emptyRow.getCell(1).value = i18n.t('painel.faturamento.table.empty');
    emptyRow.getCell(1).font = { italic: true, color: { argb: COLORS.muted } };
    emptyRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    emptyRow.height = 28;
  }

  const widths = includeDataEntrada
    ? [14, 14, 12, 42, 14, 14, 26, 12, 10, 16, 14, 12, 16, 14]
    : [14, 14, 12, 42, 14, 14, 26, 12, 10, 16, 12, 16, 14];
  widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  return ws;
}

function writeResumoSheet({
  wb,
  totals,
  tarifa,
  dateFrom,
  dateTo,
  clienteNome,
}) {
  const t = i18n.t.bind(i18n);
  const safe = { ...emptyFaturamentoTotals(), ...(totals || {}) };
  const ws = wb.addWorksheet(t('painel.faturamento.export.sheetResumo'), {
    properties: { defaultColWidth: 28 },
  });
  hideGridLines(ws);

  const periodLabel = `${formatDateBR(dateFrom)} — ${formatDateBR(dateTo)}`;
  writeBanner(
    ws,
    t('painel.faturamento.export.resumoTitle'),
    `${t('painel.faturamento.export.period')}: ${periodLabel}`
  );

  let row = 4;
  row = writeSectionTitle(
    ws,
    row,
    t('painel.faturamento.export.contextTitle'),
    COLORS.soft
  );
  row = writeKvRow(ws, row, t('painel.faturamento.export.period'), periodLabel);
  row = writeKvRow(
    ws,
    row,
    t('painel.faturamento.filters.cliente'),
    clienteNome || t('painel.faturamento.filters.clienteAll')
  );
  row += 1;

  row = writeSectionTitle(
    ws,
    row,
    t('painel.faturamento.export.tarifasTitle'),
    COLORS.orangeSoft
  );
  row = writeKvRow(
    ws,
    row,
    t('painel.faturamento.export.tarifaMovimentacao'),
    rateToNumber(tarifa?.movimentacao_palete),
    { rate: true, valueFill: COLORS.orangeSoft }
  );
  row = writeKvRow(
    ws,
    row,
    t('painel.faturamento.export.tarifaPatio'),
    rateToNumber(tarifa?.armazenagem_patio),
    { rate: true, valueFill: COLORS.orangeSoft }
  );
  row = writeKvRow(
    ws,
    row,
    t('painel.faturamento.export.tarifaTenda'),
    rateToNumber(tarifa?.armazenagem_tenda),
    { rate: true, valueFill: COLORS.orangeSoft }
  );
  row += 1;

  row = writeSectionTitle(
    ws,
    row,
    t('painel.faturamento.export.totaisTitle'),
    COLORS.skySoft
  );
  row = writeKvRow(
    ws,
    row,
    t('painel.faturamento.kpis.movimentacao'),
    fromCents(safe.movimentacaoCents),
    { bold: true, money: true, labelFill: COLORS.skySoft, valueFill: COLORS.skySoft }
  );
  row = writeKvRow(
    ws,
    row,
    t('painel.faturamento.kpis.movIbc'),
    fromCents(safe.movIbcCents),
    { money: true }
  );
  row = writeKvRow(
    ws,
    row,
    t('painel.faturamento.kpis.movPalete'),
    fromCents(safe.movPaleteCents),
    { money: true }
  );
  row = writeKvRow(
    ws,
    row,
    t('painel.faturamento.kpis.armazenagem'),
    fromCents(safe.armazenagemCents),
    { bold: true, money: true, labelFill: COLORS.skySoft, valueFill: COLORS.skySoft }
  );
  row = writeKvRow(
    ws,
    row,
    t('painel.faturamento.kpis.armazenagemPatio'),
    fromCents(safe.armazenagemPatioCents),
    { money: true }
  );
  row = writeKvRow(
    ws,
    row,
    t('painel.faturamento.kpis.armazenagemTenda'),
    fromCents(safe.armazenagemTendaCents),
    { money: true }
  );
  row = writeKvRow(
    ws,
    row,
    t('painel.faturamento.kpis.total'),
    fromCents(safe.totalCents),
    {
      bold: true,
      money: true,
      labelFill: COLORS.greenSoft,
      valueFill: COLORS.greenSoft,
    }
  );

  // Destaque visual do total
  const totalLabel = ws.getCell(row - 1, 1);
  const totalValue = ws.getCell(row - 1, 2);
  totalLabel.font = { bold: true, size: 12, color: { argb: COLORS.green } };
  totalValue.font = { bold: true, size: 12, color: { argb: COLORS.green } };

  ws.getColumn(1).width = 36;
  ws.getColumn(2).width = 22;

  return ws;
}

/**
 * Exporta faturamento embalados em 3 abas:
 * Resumo | Entrada e Saída | Estoque
 */
export async function exportFaturamentoEmbaladosExcel({
  rows = [],
  totals,
  dateFrom,
  dateTo,
  tarifa = null,
  clienteNome = '',
} = {}) {
  const ExcelJS = (await import('exceljs')).default;
  const t = i18n.t.bind(i18n);
  const dash = t('painel.faturamento.table.dash');

  const movRows = filterFaturamentoRowsByMovimentacao(
    rows,
    REGISTRO_COM_MOVIMENTACAO
  );
  const estoqueRows = filterFaturamentoRowsByMovimentacao(
    rows,
    REGISTRO_SEM_MOVIMENTACAO
  );

  const wb = new ExcelJS.Workbook();
  wb.creator = 'ChemCtrl';
  wb.created = new Date();

  writeResumoSheet({
    wb,
    totals,
    tarifa,
    dateFrom,
    dateTo,
    clienteNome,
  });

  writeRecordsSheet({
    wb,
    sheetName: t('painel.faturamento.export.sheetEntradaSaida'),
    headers: buildMovimentacaoHeaders(t),
    rows: movRows,
    dash,
    includeDataEntrada: true,
    headerColor: COLORS.brand,
  });

  writeRecordsSheet({
    wb,
    sheetName: t('painel.faturamento.export.sheetEstoque'),
    headers: buildEstoqueHeaders(t),
    rows: estoqueRows,
    dash,
    includeDataEntrada: false,
    headerColor: COLORS.sky,
  });

  const fileName = 'Faturamento Embalado.xlsx';
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);

  return fileName;
}
