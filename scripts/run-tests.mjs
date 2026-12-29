/**
 * Roda os testes `src/**\/*.test.mjs`: empacota cada um com esbuild (aliases e
 * ordem de extensões do Vite) e executa em paralelo. A rede fica bloqueada:
 * nenhum teste alcança o banco. Uso: npm test [-- trecho-do-caminho]
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const esbuild = createRequire(require.resolve('vite'))('esbuild');
const filtro = process.argv[2] || '';
const src = path.join(raiz, 'src');
const testes = fs
  .readdirSync(src, { recursive: true })
  .map((f) => String(f).replaceAll('\\', '/'))
  .filter((f) => f.endsWith('.test.mjs') && f.includes(filtro));
const saida = fs.mkdtempSync(path.join(os.tmpdir(), 'chemctrl-testes-'));

const alias = { '@': src, '@shared': path.join(src, 'shared') };
for (const m of ['industrializacao', 'transbordo', 'filtracao', 'painel']) {
  alias[`@${m}`] = path.join(src, 'modules', m);
}
const env = {
  VITE_SUPABASE_URL: 'http://127.0.0.1:9',
  VITE_SUPABASE_ANON_KEY: 'teste',
  MODE: 'test',
  DEV: false,
  PROD: false,
};

async function rodar(teste) {
  const outfile = path.join(saida, `${teste.replace(/\W/g, '_')}.mjs`);
  try {
    await esbuild.build({
      entryPoints: [path.join(src, teste)],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      logLevel: 'silent',
      jsx: 'automatic',
      resolveExtensions: ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json'],
      alias,
      define: { 'import.meta.env': JSON.stringify(env), __APP_VERSION__: '"teste"' },
      loader: { '.css': 'empty', '.png': 'empty', '.svg': 'empty' },
      banner: {
        js: "globalThis.fetch=async()=>{throw new TypeError('rede bloqueada nos testes')};import {createRequire as __cr} from 'module';const require=__cr(import.meta.url);",
      },
      // Temporizadores dos módulos manteriam o processo aberto.
      footer: { js: 'setTimeout(()=>process.exit(process.exitCode??0),2500);' },
    });
  } catch (err) {
    return { teste, falhou: true, log: err.message };
  }
  return new Promise((resolve) => {
    execFile(process.execPath, ['--test-reporter=tap', outfile], { timeout: 30000, maxBuffer: 1e8 }, (err, out, stderr) => {
      // O node:test só define o código de saída no fim; o relatório já mostra a falha.
      const falhou = Boolean(err) || /^\s*not ok /m.test(out);
      resolve({ teste, falhou, log: `${out}\n${stderr}` });
    });
  });
}

const fila = [...testes];
const falhas = [];
await Promise.all(
  Array.from({ length: Math.max(2, Math.min(6, os.cpus().length - 2)) }, async () => {
    while (fila.length) {
      const r = await rodar(fila.shift());
      if (r.falhou) falhas.push(r);
    }
  })
);
fs.rmSync(saida, { recursive: true, force: true });
for (const f of falhas) console.error(`\nFALHOU ${f.teste}\n${f.log.slice(0, 4000)}`);
console.log(`${testes.length - falhas.length} de ${testes.length} arquivos de teste passaram.`);
process.exit(falhas.length || !testes.length ? 1 : 0);
