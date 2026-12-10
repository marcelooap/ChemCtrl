import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const text = fs.readFileSync(filePath, 'utf8');
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    env[key] = val;
  }
  return env;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...loadEnv(path.join(root, '.env')), ...process.env };
const url = env.VITE_CHEMFLOW_SUPABASE_URL || 'https://cpzibnwytukcgxeamfhp.supabase.co';
const key =
  env.VITE_CHEMFLOW_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNwemlibnd5dHVrY2d4ZWFtZmhwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE3NTcyMjksImV4cCI6MjA5NzMzMzIyOX0.28Y66Ba_u1GyQNnDpsdPXLiGHvcn_BkjGOyHsBPSqR0';

const headers = { apikey: key, Authorization: `Bearer ${key}` };

async function fetchAll(table) {
  const pageSize = 1000;
  let from = 0;
  const rows = [];
  for (;;) {
    const res = await fetch(`${url}/rest/v1/${table}?select=*&offset=${from}&limit=${pageSize}`, {
      headers,
    });
    if (!res.ok) {
      return { ok: false, status: res.status, error: await res.text(), rows: [] };
    }
    const batch = await res.json();
    rows.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }
  return { ok: true, status: 200, error: null, rows };
}

function formatCellValue(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') return JSON.stringify(val);
  return val;
}

function inferType(values) {
  const types = new Set();
  for (const v of values) {
    if (v === null || v === undefined || v === '') continue;
    if (Array.isArray(v)) types.add('array/json');
    else if (typeof v === 'object') types.add('object/json');
    else types.add(typeof v);
  }
  return types.size > 0 ? [...types].join(', ') : 'null/vazio';
}

function styleHeaderRow(row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E293B' },
  };
  row.alignment = { vertical: 'middle', horizontal: 'left' };
  row.height = 24;
}

function autoFitColumns(sheet, maxWidth = 48) {
  sheet.columns.forEach((col) => {
    let maxLen = String(col.header || '').length;
    col.eachCell({ includeEmpty: false }, (cell, rowNumber) => {
      if (rowNumber === 1) return;
      const len = String(cell.value ?? '').length;
      if (len > maxLen) maxLen = len;
    });
    col.width = Math.min(Math.max(maxLen + 3, 12), maxWidth);
  });
}

async function main() {
  const candidates = [
    { requested: 'ind_transbordo_ind', names: ['ind_transbordo_ind'] },
    { requested: 't_transbordo', names: ['t_transbordo', 't_transbordos'] },
  ];

  const results = [];
  for (const item of candidates) {
    let loaded = null;
    for (const name of item.names) {
      const res = await fetchAll(name);
      if (res.ok) {
        loaded = { tableName: name, requested: item.requested, rows: res.rows };
        break;
      }
    }
    if (!loaded) {
      console.error(`Tabela não encontrada: ${item.names.join(' / ')}`);
      process.exit(1);
    }
    results.push(loaded);
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ChemCtrl';
  workbook.created = new Date();

  const resumoSheet = workbook.addWorksheet('Resumo_Colunas', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  resumoSheet.columns = [
    { header: 'Tabela', key: 'tabela' },
    { header: 'Total Registros', key: 'total_registros' },
    { header: 'Coluna', key: 'coluna' },
    { header: 'Tipo Detectado', key: 'tipo' },
    { header: 'Preenchidos', key: 'preenchidos' },
    { header: 'Exemplo de Valor', key: 'exemplo' },
  ];
  styleHeaderRow(resumoSheet.getRow(1));

  for (const { tableName, rows } of results) {
    const colSet = new Set();
    for (const r of rows) {
      for (const k of Object.keys(r)) colSet.add(k);
    }
    const cols = [...colSet];

    for (const col of cols) {
      const vals = rows.map((r) => r[col]);
      const nonEmpty = vals.filter((v) => v !== null && v !== undefined && v !== '');
      const sample = nonEmpty.length > 0 ? formatCellValue(nonEmpty[0]) : '';
      resumoSheet.addRow({
        tabela: tableName,
        total_registros: rows.length,
        coluna: col,
        tipo: inferType(vals),
        preenchidos: `${nonEmpty.length}/${rows.length}`,
        exemplo: String(sample).slice(0, 120),
      });
    }

    const sheet = workbook.addWorksheet(tableName.slice(0, 31), {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    sheet.columns = cols.map((c) => ({ header: c, key: c }));
    styleHeaderRow(sheet.getRow(1));

    for (const r of rows) {
      const rowObj = {};
      for (const c of cols) {
        rowObj[c] = formatCellValue(r[c]);
      }
      sheet.addRow(rowObj);
    }

    if (cols.length > 0) {
      sheet.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: 1, column: cols.length },
      };
    }
    autoFitColumns(sheet);

    console.log(`${tableName}: ${rows.length} registros, ${cols.length} colunas`);
  }

  resumoSheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: 6 },
  };
  autoFitColumns(resumoSheet, 60);

  const outPath = path.join(root, 'transbordo_tabelas.xlsx');
  await workbook.xlsx.writeFile(outPath);
  console.log(`Arquivo gerado com sucesso: ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
