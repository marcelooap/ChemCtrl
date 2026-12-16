/**
 * Gera ChemCtrl_Estrutura_Supabase.xlsx
 * Uma aba por tabela; linha 1 = nomes das colunas na horizontal. Nada mais.
 *
 * Fonte: Postgres (DATABASE_URL) se disponível; senão DDL dos módulos do app.
 * Somente leitura. Não acessa registros.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'ChemCtrl_Estrutura_Supabase.xlsx');

function loadEnv(filePath) {
  const env = {};
  try {
    const text = fs.readFileSync(filePath, 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      env[key] = value;
    }
  } catch {
    /* ignore */
  }
  return env;
}

const env = {
  ...loadEnv(path.join(root, '.env')),
  ...loadEnv(path.join(root, '.env.local')),
  ...process.env,
};

const databaseUrl =
  env.DATABASE_URL ||
  env.CHEMFLOW_DATABASE_URL ||
  env.SUPABASE_DB_URL ||
  env.SUPABASE_DATABASE_URL ||
  env.POSTGRES_URL ||
  env.DIRECT_URL;

function toSheetName(tableName, used) {
  let base = String(tableName)
    .replace(/[\\/?*[\]]/g, '_')
    .slice(0, 31);
  if (!base) base = 'sheet';
  let name = base;
  let i = 2;
  while (used.has(name.toLowerCase())) {
    const suffix = `_${i}`;
    name = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    i += 1;
  }
  used.add(name.toLowerCase());
  return name;
}

async function loadFromPostgres(url) {
  const { default: pg } = await import('pg');
  const client = new pg.Client({
    connectionString: url,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  const { rows } = await client.query(`
    SELECT c.table_name, c.column_name
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema
     AND t.table_name = c.table_name
    WHERE c.table_schema = 'public'
      AND t.table_type = 'BASE TABLE'
    ORDER BY c.table_name, c.ordinal_position
  `);
  await client.end();

  const tables = new Map();
  for (const row of rows) {
    if (!tables.has(row.table_name)) tables.set(row.table_name, []);
    tables.get(row.table_name).push(row.column_name);
  }
  return tables;
}

function stripSqlComments(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/--[^\n]*/g, '');
}

function splitTopLevel(body) {
  const parts = [];
  let current = '';
  let depth = 0;
  let inSingle = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (inSingle) {
      current += ch;
      if (ch === "'" && body[i + 1] === "'") {
        current += body[++i];
        continue;
      }
      if (ch === "'") inSingle = false;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      current += ch;
      continue;
    }
    if (ch === '(') {
      depth += 1;
      current += ch;
      continue;
    }
    if (ch === ')') {
      depth -= 1;
      current += ch;
      continue;
    }
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function extractColumnName(colDef) {
  const trimmed = colDef.trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  if (
    upper.startsWith('CONSTRAINT') ||
    upper.startsWith('PRIMARY KEY') ||
    upper.startsWith('UNIQUE') ||
    upper.startsWith('CHECK') ||
    upper.startsWith('FOREIGN KEY') ||
    upper.startsWith('EXCLUDE') ||
    upper.startsWith('LIKE ')
  ) {
    return null;
  }
  const m = trimmed.match(/^"([^"]+)"|^([A-Za-z_][A-Za-z0-9_]*)/);
  return m ? m[1] || m[2] : null;
}

function walkSqlFiles(dir, files = []) {
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkSqlFiles(full, files);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.sql')) {
      files.push(full);
    }
  }
  return files;
}

function loadFromSqlFiles() {
  const dirs = [path.join(root, 'src', 'modules')];
  const files = dirs
    .flatMap((d) => walkSqlFiles(d))
    .filter((f) => {
      const base = path.basename(f).toLowerCase();
      if (base.includes('rollback')) return false;
      if (base.includes('seed')) return false;
      if (base.includes('proposal')) return false;
      if (f.includes(`${path.sep}audit${path.sep}`)) return false;
      if (base.includes('id_mapping')) return false;
      return true;
    })
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  /** @type {Map<string, string[]>} */
  const tables = new Map();
  /** @type {Map<string, Set<string>>} */
  const colSets = new Map();

  function ensureTable(name) {
    if (!tables.has(name)) {
      tables.set(name, []);
      colSets.set(name, new Set());
    }
  }

  function addColumn(table, column) {
    ensureTable(table);
    const set = colSets.get(table);
    if (set.has(column)) return;
    set.add(column);
    tables.get(table).push(column);
  }

  function renameTable(from, to) {
    if (!tables.has(from)) {
      ensureTable(to);
      return;
    }
    const fromCols = tables.get(from) || [];
    tables.delete(from);
    colSets.delete(from);
    ensureTable(to);
    for (const col of fromCols) addColumn(to, col);
  }

  /** @type {{type:string, file:string, a?:string, b?:string, body?:string}[]} */
  const ops = [];

  for (const file of files) {
    const raw = fs.readFileSync(file, 'utf8');
    const sql = stripSqlComments(raw);

    // Identificadores: "01_transbordos" | tabela_normal
    const ident = String.raw`(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_]*))`;
    const createRe = new RegExp(
      String.raw`CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?${ident}\s*\(`,
      'gi'
    );
    let match;
    while ((match = createRe.exec(sql)) !== null) {
      const table = (match[1] || match[2] || '').replace(/"/g, '');
      if (!table) continue;
      const start = match.index + match[0].length;
      let depth = 1;
      let i = start;
      let inSingle = false;
      for (; i < sql.length; i++) {
        const ch = sql[i];
        if (inSingle) {
          if (ch === "'" && sql[i + 1] === "'") {
            i += 1;
            continue;
          }
          if (ch === "'") inSingle = false;
          continue;
        }
        if (ch === "'") {
          inSingle = true;
          continue;
        }
        if (ch === '(') depth += 1;
        else if (ch === ')') {
          depth -= 1;
          if (depth === 0) break;
        }
      }
      ops.push({ type: 'create', file, a: table, body: sql.slice(start, i) });
    }

    const addColRe = new RegExp(
      String.raw`ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:public\.)?${ident}\s+ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?${ident}`,
      'gi'
    );
    while ((match = addColRe.exec(sql)) !== null) {
      ops.push({
        type: 'add',
        file,
        a: (match[1] || match[2] || '').replace(/"/g, ''),
        b: (match[3] || match[4] || '').replace(/"/g, ''),
      });
    }

    const renameRe = new RegExp(
      String.raw`ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:public\.)?${ident}\s+RENAME\s+TO\s+${ident}`,
      'gi'
    );
    while ((match = renameRe.exec(sql)) !== null) {
      ops.push({
        type: 'rename_final',
        file,
        a: (match[1] || match[2] || '').replace(/"/g, ''),
        b: (match[3] || match[4] || '').replace(/"/g, ''),
      });
    }

    const renameFnRe =
      /_chemctrl_rename_table\s*\(\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/gi;
    while ((match = renameFnRe.exec(sql)) !== null) {
      ops.push({ type: 'rename_ind', file, a: match[1], b: match[2] });
    }

    const dropRe = new RegExp(
      String.raw`DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:public\.)?${ident}`,
      'gi'
    );
    while ((match = dropRe.exec(sql)) !== null) {
      ops.push({
        type: 'drop',
        file,
        a: (match[1] || match[2] || '').replace(/"/g, ''),
      });
    }
  }

  function migrationOrder(file) {
    const base = path.basename(file);
    const m = base.match(/^(\d+)/);
    if (m) return [1, Number(m[1]), base];
    return [0, 0, base];
  }

  function byMigration(a, b) {
    const oa = migrationOrder(a.file);
    const ob = migrationOrder(b.file);
    for (let i = 0; i < oa.length; i++) {
      if (oa[i] < ob[i]) return -1;
      if (oa[i] > ob[i]) return 1;
    }
    return 0;
  }

  for (const op of ops.filter((o) => o.type === 'create').sort(byMigration)) {
    ensureTable(op.a);
    for (const part of splitTopLevel(op.body || '')) {
      const col = extractColumnName(part);
      if (col) addColumn(op.a, col);
    }
  }
  for (const op of ops.filter((o) => o.type === 'add').sort(byMigration)) {
    addColumn(op.a, op.b);
  }
  for (const op of ops.filter((o) => o.type === 'rename_ind').sort(byMigration)) {
    renameTable(op.a, op.b);
  }
  for (const op of ops.filter((o) => o.type === 'rename_final').sort(byMigration)) {
    renameTable(op.a, op.b);
  }
  for (const op of ops.filter((o) => o.type === 'drop').sort(byMigration)) {
    const base = path.basename(op.file).toLowerCase();
    const isLegacyDrop =
      base.includes('drop_legacy') ||
      base.includes('migration_drop') ||
      base.includes('drop_notifications');
    if (!isLegacyDrop) continue;
    tables.delete(op.a);
    colSets.delete(op.a);
  }

  const legacyEnglish = new Set([
    'productions',
    'orders',
    'recipes',
    'raw_material_stocks',
    'stock_movements',
    'tanks',
    'transfers',
    'containers',
    'container_origins',
    'inventories',
    'production_checklists',
    'quality_tests',
    'quality_analyses',
    'quality_results',
    'lab_equipments',
  ]);

  for (const name of [...tables.keys()]) {
    if (name.startsWith('_')) tables.delete(name);
    else if (legacyEnglish.has(name)) tables.delete(name);
    else if (/_new$/i.test(name)) tables.delete(name);
    else if (/_legacy_/i.test(name)) tables.delete(name);
  }

  return tables;
}

async function writeExcel(tables) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ChemCtrl';
  workbook.created = new Date();

  const usedNames = new Set();
  let columnCount = 0;
  const headerFill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1F4E79' },
  };
  const headerFont = { bold: true, color: { argb: 'FFFFFFFF' } };

  for (const [tableName, columns] of [...tables.entries()].sort((a, b) =>
    a[0].localeCompare(b[0], 'pt-BR')
  )) {
    const sheet = workbook.addWorksheet(toSheetName(tableName, usedNames));
    columns.forEach((col, idx) => {
      const cell = sheet.getCell(1, idx + 1);
      cell.value = col;
      cell.font = headerFont;
      cell.fill = headerFill;
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      sheet.getColumn(idx + 1).width = Math.min(40, Math.max(12, String(col).length + 2));
    });
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    if (columns.length > 0) {
      sheet.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: 1, column: columns.length },
      };
    }
    columnCount += columns.length;
  }

  await workbook.xlsx.writeFile(OUT);
  return { outPath: OUT, tableCount: tables.size, columnCount };
}

async function main() {
  let source;
  let tables;

  if (databaseUrl) {
    source = 'postgres';
    tables = await loadFromPostgres(databaseUrl);
  } else {
    source = 'sql-files';
    tables = loadFromSqlFiles();
  }

  if (!tables.size) {
    console.error('Nenhuma tabela encontrada.');
    process.exit(1);
  }

  const result = await writeExcel(tables);
  console.log(
    JSON.stringify(
      {
        ok: true,
        source,
        file: result.outPath,
        tables: result.tableCount,
        columns: result.columnCount,
        tableNames: [...tables.keys()].sort(),
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exit(1);
});
