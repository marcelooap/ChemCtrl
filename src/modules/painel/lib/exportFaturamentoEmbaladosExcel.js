import i18n from '@/i18n';
import {
  ORIGEM_ENTRADA,
  ORIGEM_ESTOQUE,
  emptyFaturamentoTotals,
  fromCents,
} from '@painel/lib/faturamentoEmbalados';

function formatDateBR(iso) {
  const s = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '—';
  const [y, m, d] = s.split('-');
  return `${d}/${m}/${y}`;
}

function origemLabel(origem) {
  if (origem === ORIGEM_ENTRADA) {
    return i18n.t('painel.faturamento.table.entrada');
  }
  if (origem === ORIGEM_ESTOQUE) {
    return i18n.t('painel.faturamento.table.estoque');
  }
  return i18n.t('painel.faturamento.table.saida');
}

function moneyCell(centsOrNull) {
  if (centsOrNull == null) return null;
  return fromCents(centsOrNull);
}

function applyHeaderStyle(row, columnCount) {
  row.height = 22;
  for (let i = 1; i <= columnCount; i += 1) {
    const cell = row.getCell(i);
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF2575D1' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  }
}

function applyMoneyFmt(cell) {
  if (cell.value == null || typeof cell.value !== 'number') return;
  cell.numFmt = '"R$"#,##0.00';
  cell.alignment = { horizontal: 'right' };
}

/**
 * Exporta apuração de faturamento embalados (resumo dos cards + tabela).
 * ExcelJS é carregado sob demanda.
 */
export async function exportFaturamentoEmbaladosExcel({
  rows = [],
  totals,
  dateFrom,
  dateTo,
} = {}) {
  const ExcelJS = (await import('exceljs')).default;
  const safe = { ...emptyFaturamentoTotals(), ...(totals || {}) };
  const dash = i18n.t('painel.faturamento.table.dash');
  const t = i18n.t.bind(i18n);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'ChemCtrl';
  wb.created = new Date();

  const ws = wb.addWorksheet(t('painel.faturamento.export.sheetName'), {
    properties: { defaultColWidth: 16 },
  });

  // —— Período ——
  ws.addRow([
    t('painel.faturamento.export.period'),
    `${formatDateBR(dateFrom)} — ${formatDateBR(dateTo)}`,
  ]);
  ws.getRow(1).font = { bold: true, size: 12 };
  ws.addRow([]);

  // —— Resumo dos cards ——
  ws.addRow([t('painel.faturamento.export.summaryTitle')]);
  ws.getRow(3).font = { bold: true, size: 11 };
  ws.addRow([]);

  const summaryRows = [
    [t('painel.faturamento.kpis.movimentacao'), fromCents(safe.movimentacaoCents)],
    [
      `  ${t('painel.faturamento.kpis.movIbc')}`,
      fromCents(safe.movIbcCents),
    ],
    [
      `  ${t('painel.faturamento.kpis.movPalete')}`,
      fromCents(safe.movPaleteCents),
    ],
    [t('painel.faturamento.kpis.armazenagem'), fromCents(safe.armazenagemCents)],
    [
      `  ${t('painel.faturamento.kpis.armazenagemPatio')}`,
      fromCents(safe.armazenagemPatioCents),
    ],
    [
      `  ${t('painel.faturamento.kpis.armazenagemTenda')}`,
      fromCents(safe.armazenagemTendaCents),
    ],
    [t('painel.faturamento.kpis.total'), fromCents(safe.totalCents)],
  ];

  for (const [label, value] of summaryRows) {
    const row = ws.addRow([label, value]);
    applyMoneyFmt(row.getCell(2));
    if (
      label === t('painel.faturamento.kpis.movimentacao') ||
      label === t('painel.faturamento.kpis.armazenagem') ||
      label === t('painel.faturamento.kpis.total')
    ) {
      row.font = { bold: true };
    }
  }

  ws.addRow([]);
  ws.addRow([]);

  // —— Tabela de registros ——
  const tableTitleRow = ws.addRow([t('painel.faturamento.table.title')]);
  tableTitleRow.font = { bold: true, size: 11 };
  ws.addRow([]);

  const headers = [
    t('painel.faturamento.table.id'),
    t('painel.faturamento.table.data'),
    t('painel.faturamento.table.origem'),
    t('painel.faturamento.table.cod'),
    t('painel.faturamento.table.produto'),
    t('painel.faturamento.table.lote'),
    t('painel.faturamento.table.cliente'),
    t('painel.faturamento.table.local'),
    t('painel.faturamento.table.movimentacao'),
    t('painel.faturamento.table.armazenagem'),
    t('painel.faturamento.table.total'),
  ];

  const headerRow = ws.addRow(headers);
  applyHeaderStyle(headerRow, headers.length);

  const moneyCols = [9, 10, 11];

  for (const r of rows) {
    const dataRow = ws.addRow([
      r.id || dash,
      formatDateBR(r.data),
      origemLabel(r.origem),
      r.codigo || dash,
      r.produto || dash,
      r.lote || dash,
      r.cliente || dash,
      r.local || dash,
      moneyCell(r.movimentacaoCents),
      moneyCell(r.armazenagemCents),
      moneyCell(r.total != null ? r.totalCents : null),
    ]);

    for (const col of moneyCols) {
      applyMoneyFmt(dataRow.getCell(col));
    }
  }

  ws.getColumn(1).width = 14;
  ws.getColumn(2).width = 12;
  ws.getColumn(3).width = 12;
  ws.getColumn(4).width = 12;
  ws.getColumn(5).width = 36;
  ws.getColumn(6).width = 14;
  ws.getColumn(7).width = 28;
  ws.getColumn(8).width = 16;
  ws.getColumn(9).width = 14;
  ws.getColumn(10).width = 14;
  ws.getColumn(11).width = 14;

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
