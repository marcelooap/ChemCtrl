import i18n from '@/i18n';

const FILE_NAME = 'Receitas.xlsx';
const PRICE_FORMAT = '#,##0.0000';
const DENSITY_FORMAT = '#,##0.000';

/**
 * Exporta as receitas visíveis na listagem.
 * ExcelJS só é carregado no clique, para não entrar no bundle inicial.
 */
export async function exportReceitasToExcel(rows) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ChemCtrl';
  wb.created = new Date();

  const ws = wb.addWorksheet(i18n.t('recipes.title'), {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const headers = [
    i18n.t('recipes.table.id'),
    i18n.t('recipes.table.product'),
    i18n.t('recipes.table.client'),
    i18n.t('recipes.table.priceWithTax'),
    i18n.t('recipes.table.priceWithoutTax'),
    i18n.t('recipes.table.revision'),
    i18n.t('recipes.table.density'),
    i18n.t('recipes.table.createdBy'),
  ];

  ws.columns = [
    { header: headers[0], key: 'id', width: 12 },
    { header: headers[1], key: 'product', width: 36 },
    { header: headers[2], key: 'client', width: 28 },
    { header: headers[3], key: 'priceWithTax', width: 26 },
    { header: headers[4], key: 'priceWithoutTax', width: 26 },
    { header: headers[5], key: 'revision', width: 16 },
    { header: headers[6], key: 'density', width: 16 },
    { header: headers[7], key: 'createdBy', width: 22 },
  ];

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2575D1' } };
  headerRow.alignment = { vertical: 'middle', horizontal: 'left' };
  headerRow.height = 22;

  rows.forEach((item) => {
    const row = ws.addRow({
      id: item.id || '',
      product: item.product || '',
      client: item.client || '',
      priceWithTax: item.priceWithTax,
      priceWithoutTax: item.priceWithoutTax,
      revision: item.revision || '',
      density: item.density,
      createdBy: item.createdBy || '',
    });

    [4, 5].forEach((col) => {
      const cell = row.getCell(col);
      if (cell.value == null || cell.value === '') return;
      cell.numFmt = PRICE_FORMAT;
      cell.alignment = { horizontal: 'right' };
    });

    const densityCell = row.getCell(7);
    if (densityCell.value != null && densityCell.value !== '') {
      densityCell.numFmt = DENSITY_FORMAT;
      densityCell.alignment = { horizontal: 'right' };
    }
  });

  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: headers.length },
  };

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = FILE_NAME;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
