/**
 * Testes funcionais ponta a ponta (Testes 1 a 10) em public."01_vasilhames".
 * Cria registros sintéticos com prefixo "__TESTE_082__", valida todas as regras
 * de negócio e remove os registros sintéticos no bloco finally.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
const key = env.VITE_CHEMFLOW_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNwemlibnd5dHVrY2d4ZWFtZmhwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE3NTcyMjksImV4cCI6MjA5NzMzMzIyOX0.28Y66Ba_u1GyQNnDpsdPXLiGHvcn_BkjGOyHsBPSqR0';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  'Content-Type': 'application/json',
  Prefer: 'return=representation',
};

const createdIds = [];
const results = [];

async function api(method, endpoint, body = undefined, extraHeaders = {}) {
  const res = await fetch(`${url}/rest/v1/${endpoint}`, {
    method,
    headers: { ...headers, ...extraHeaders },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${method} ${endpoint} -> HTTP ${res.status}: ${text}`);
  }
  return text ? JSON.parse(text) : null;
}

async function runTest(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS | ${name}`);
  } catch (err) {
    results.push({ name, ok: false, error: err.message });
    console.error(`FAIL | ${name} -> ${err.message}`);
  }
}

async function main() {
  let indVas = null;
  let tbVas = null;
  let manualVas = null;
  const tag = `__TESTE_082_${Date.now()}`;
  const placaShared = `${tag}_PLACA`;
  const barrilShared = 'B01';

  try {
    // Teste 1 — Industrialização
    await runTest('Teste 1 — Industrialização (envase)', async () => {
      const [row] = await api('POST', '01_vasilhames', {
        origem: 'INDUSTRIALIZACAO',
        tipo_origem_cadastro: 'envase',
        numero_op: `${tag}_OP1`,
        production_id: `${tag}_PROD1`,
        placa: placaShared,
        barril: barrilShared,
        tipo: 'IBC',
        produto_nome: 'PRODUTO TESTE 082',
        cliente_nome: 'CLIENTE TESTE 082',
        lote: `${tag}_L1`,
        volume: 1000,
        tara: 60,
        peso_liquido: 1020,
        peso_bruto: 1080,
        responsavel: 'Operador Teste',
        original_package_qty: 2,
        composicao: [
          {
            id: `${tag}_COMP1`,
            production_id: `${tag}_PROD1`,
            numero_op: `${tag}_OP1`,
            lote: `${tag}_L1`,
            volume_inicial: 1000,
            volume_atual: 1000,
            operador: 'Operador Teste',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
        ],
      });
      createdIds.push(row.id);
      indVas = row;
      assert.match(row.id, UUID_RE);
      assert.equal(row.origem, 'INDUSTRIALIZACAO');
      assert.equal(row.numero_op, `${tag}_OP1`);
      assert.equal(Number(row.volume), 1000);
      assert.equal(row.composicao.length, 1);
      assert.equal(row.status, 'No Pátio');
    });

    // Teste 2 — Transbordo
    await runTest('Teste 2 — Transbordo (composição FIFO)', async () => {
      const [row] = await api('POST', '01_vasilhames', {
        origem: 'TRANSBORDO',
        tipo_origem_cadastro: 'transbordo',
        numero_op: `${tag}_T150`,
        placa: placaShared,
        barril: barrilShared,
        tipo: 'Tanque',
        produto_nome: 'PRODUTO TESTE 082',
        cliente_nome: 'CLIENTE TESTE 082',
        lote: `${tag}_LTB`,
        volume: 2000,
        composicao: [
          {
            data: '2026-12-10',
            lote: `${tag}_LTB`,
            origem_index: 0,
            quantidade_l: 2000,
            quantidade_kg: 2400,
            transbordo_codigo: `${tag}_T150`,
          },
        ],
      });
      createdIds.push(row.id);
      tbVas = row;
      assert.match(row.id, UUID_RE);
      assert.equal(row.origem, 'TRANSBORDO');
      assert.equal(row.tipo_origem_cadastro, 'transbordo');
      assert.equal(row.numero_op, `${tag}_T150`);
      assert.equal(row.composicao[0].quantidade_kg, 2400);
    });

    // Teste 3 — Cadastro manual
    await runTest('Teste 3 — Cadastro manual no pátio', async () => {
      const [row] = await api('POST', '01_vasilhames', {
        origem: 'TRANSBORDO',
        tipo_origem_cadastro: 'manual',
        placa: `${tag}_MANUAL`,
        volume: 500,
      });
      createdIds.push(row.id);
      manualVas = row;
      assert.equal(row.origem, 'TRANSBORDO');
      assert.equal(row.tipo_origem_cadastro, 'manual');
      assert.equal(row.status, 'No Pátio');
      assert.equal(row.fracionado, false);
      assert.deepEqual(row.composicao, []);
      assert.deepEqual(row.package_exits, []);
    });

    // Teste 4 — Mesmo vasilhame físico (mesma placa + barril), registros independentes
    await runTest('Teste 4 — Mesmo placa+barril com IDs independentes', async () => {
      assert.ok(indVas && tbVas);
      assert.equal(indVas.placa, tbVas.placa);
      assert.equal(indVas.barril, tbVas.barril);
      assert.notEqual(indVas.id, tbVas.id);
    });

    // Teste 5 — Envase complementar via RPC vasilhame_mutate_composicao
    await runTest('Teste 5 — Envase complementar (multi-OP em composicao JSONB)', async () => {
      const updatedComp = await api('POST', 'rpc/vasilhame_mutate_composicao', {
        p_vasilhame_id: indVas.id,
        p_action: 'append',
        p_item: {
          id: `${tag}_COMP2`,
          production_id: `${tag}_PROD2`,
          numero_op: `${tag}_OP2`,
          lote: `${tag}_L2`,
          volume_inicial: 500,
          volume_atual: 500,
          operador: 'Operador Complementar',
        },
      });
      assert.equal(updatedComp.length, 2);
      assert.equal(updatedComp[0].numero_op, `${tag}_OP1`);
      assert.equal(updatedComp[1].numero_op, `${tag}_OP2`);
      assert.equal(updatedComp[1].volume_inicial, 500);
      assert.equal(updatedComp[1].operador, 'Operador Complementar');
    });

    // Teste 6 — Saída parcial (volume + package_exits + composicao)
    await runTest('Teste 6 — Saída parcial (volume, package_exits e composição)', async () => {
      const updatedComp = await api('POST', 'rpc/vasilhame_mutate_composicao', {
        p_vasilhame_id: indVas.id,
        p_action: 'update',
        p_item_id: `${tag}_COMP1`,
        p_item: { volume_atual: 750 },
      });
      const c1 = updatedComp.find((c) => c.id === `${tag}_COMP1`);
      assert.equal(c1.volume_atual, 750);
      assert.equal(c1.volume_inicial, 1000);

      const [patched] = await api('PATCH', `01_vasilhames?id=eq.${indVas.id}`, {
        volume: 1250,
        package_exits: [{ qty: 1, volume: 250, date: '2026-12-10' }],
      });
      assert.equal(Number(patched.volume), 1250);
      assert.equal(patched.package_exits.length, 1);
      assert.equal(patched.composicao.length, 2);
    });

    // Teste 7 — Expedição
    await runTest('Teste 7 — Expedição (status Expedido + data_saida)', async () => {
      const [patched] = await api('PATCH', `01_vasilhames?id=eq.${manualVas.id}`, {
        status: 'Expedido',
        data_saida: '2026-12-10',
      });
      assert.equal(patched.status, 'Expedido');
      assert.equal(patched.data_saida, '2026-12-10');
    });

    // Teste 8 — Consultas e filtros
    await runTest('Teste 8 — Consultas e filtros (numero_op, placa, barril, status, origem)', async () => {
      const byOp = await api('GET', `01_vasilhames?numero_op=eq.${encodeURIComponent(`${tag}_OP1`)}`);
      assert.equal(byOp.length, 1);
      const byPlaca = await api('GET', `01_vasilhames?placa=eq.${encodeURIComponent(placaShared)}&barril=eq.${barrilShared}`);
      assert.equal(byPlaca.length, 2);
      const byStatus = await api('GET', `01_vasilhames?id=eq.${manualVas.id}&status=eq.Expedido&origem=eq.TRANSBORDO`);
      assert.equal(byStatus.length, 1);
    });

    // Teste 9 — Paridade de contagem real migrada (comparação dinâmica com tabelas legadas)
    await runTest('Teste 9 — Paridade dos dados migrados em 01_vasilhames', async () => {
      const countOf = async (endpoint) => {
        const res = await fetch(`${url}/rest/v1/${endpoint}`, {
          method: 'HEAD',
          headers: { ...headers, Prefer: 'count=exact' },
        });
        return Number((res.headers.get('content-range') || '').split('/')[1]);
      };
      const [countTb, countInd, legacyTb, legacyInd] = await Promise.all([
        countOf('01_vasilhames?select=id&origem=eq.TRANSBORDO'),
        countOf('01_vasilhames?select=id&origem=eq.INDUSTRIALIZACAO'),
        countOf('t_vasilhames?select=id'),
        countOf('ind_lista_vasilhames?select=id'),
      ]);
      // +2 sintéticos TRANSBORDO e +1 sintético INDUSTRIALIZACAO criados neste teste
      assert.equal(
        countTb,
        legacyTb + 2,
        `Esperado ${legacyTb + 2} TRANSBORDO (legado ${legacyTb} + 2 teste), obtido ${countTb}`
      );
      assert.equal(
        countInd,
        legacyInd + 1,
        `Esperado ${legacyInd + 1} INDUSTRIALIZACAO (legado ${legacyInd} + 1 teste), obtido ${countInd}`
      );
    });

    // Teste 10 — Concorrência (5 appends simultâneos via RPC FOR UPDATE)
    await runTest('Teste 10 — Concorrência (5 appends simultâneos sem sobrescrita)', async () => {
      await Promise.all(
        [1, 2, 3, 4, 5].map((n) =>
          api('POST', 'rpc/vasilhame_mutate_composicao', {
            p_vasilhame_id: indVas.id,
            p_action: 'append',
            p_item: {
              id: `${tag}_CONC_${n}`,
              production_id: `${tag}_PCONC_${n}`,
              numero_op: `${tag}_OPCONC_${n}`,
              lote: `${tag}_LCONC_${n}`,
              volume_inicial: 100,
              volume_atual: 100,
              operador: `Op ${n}`,
            },
          })
        )
      );
      const [fresh] = await api('GET', `01_vasilhames?id=eq.${indVas.id}&select=composicao`);
      // 2 anteriores + 5 concorrentes = 7 parcelas
      assert.equal(fresh.composicao.length, 7, `Esperado 7 parcelas, obtido ${fresh.composicao.length}`);
    });
  } finally {
    if (createdIds.length > 0) {
      await api('DELETE', `01_vasilhames?id=in.(${createdIds.join(',')})`);
      console.log(`CLEANUP | ${createdIds.length} registros sintéticos removidos de 01_vasilhames.`);
    }
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nRESUMO: ${results.length - failed.length}/${results.length} testes aprovados.`);
  if (failed.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
