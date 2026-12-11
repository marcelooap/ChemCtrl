/**
 * Regressão: edição manual de lote na tela de Vasilhames (ex.: etiqueta saiu
 * com lote diferente do lote de entrada em estoque).
 *
 * Garante que a vinculação e a baixa de estoque nos carregamentos/saídas
 * olham sempre para o ID de origem do estoque (composicao.estoque_id,
 * origem do OP, cadeia FIFO tanka→vasilhame, entrada direta), e nunca
 * perdem ou desviam a baixa quando `vasilhame.lote` é alterado.
 *
 * Uso: npx vite-node@3.2.4 src/modules/transbordo/lib/estoqueSaldo.loteManualBaixa.test.mjs
 */
import assert from "node:assert/strict";

const fakeStorage = {
  getItem: () => null,
  setItem() {},
  removeItem() {},
};
globalThis.document = globalThis.document || { title: "" };
globalThis.localStorage = globalThis.localStorage || fakeStorage;
globalThis.window = globalThis.window || {
  location: new URL("http://localhost/"),
  localStorage: fakeStorage,
  history: { replaceState() {} },
  document: globalThis.document,
  addEventListener() {},
  removeEventListener() {},
};

const {
  createEstoqueSaldoContext,
  computeEstoqueSaldo,
  computeEstoqueQuantidadesPorLocal,
  resolveEstoqueIdsFromSaidaConvencional,
  resolveEstoqueIdsFromVasilhame,
  listSaidasHistoricoForEstoque,
} = await import("./estoqueSaldo.js");

const DENS = 1.0;

function makeEstoque({ id, codigo, lote, qtd, tipo = "granel", vasilhameId = null }) {
  return {
    id,
    codigo_estoque: codigo,
    lote,
    densidade: DENS,
    saldo_inicial: qtd,
    quantidade: qtd,
    unidade_medida: "L",
    produto_nome: "PRODUTO TESTE",
    produto_codigo: "P-100",
    cliente_nome: "CLIENTE TESTE",
    tipo_recebimento: tipo,
    embalado: false,
    lotes: [
      {
        lote,
        densidade: DENS,
        quantidade: qtd,
        unidade_medida: "L",
        tipo_recebimento: tipo,
        ...(vasilhameId ? { vasilhame_id: vasilhameId } : {}),
      },
    ],
  };
}

// ============================================================================
// Cenário 1: OP direta multi-origem (E1 e E2). Tanque V1 veio de E1, mas
// o lote foi alterado na tela de Vasilhames para coincidir com o lote de E2.
// A baixa DEVE ocorrer em E1 (por ID), nunca em E2 (por lote).
// ============================================================================
{
  const E1 = makeEstoque({ id: "est-1", codigo: 101, lote: "LOTE-ORIG-1", qtd: 5000 });
  const E2 = makeEstoque({ id: "est-2", codigo: 102, lote: "LOTE-ORIG-2", qtd: 5000 });

  const op = {
    id: "op-direct-1",
    codigo_transbordo: "T101",
    data: "2026-11-01",
    created_at: "2026-11-01T10:00:00.000Z",
    densidade: DENS,
    produto_nome: "PRODUTO TESTE",
    cliente_nome: "CLIENTE TESTE",
    origens: [
      { tipo_origem: "entrada", entrada_id: E1.id, estoque_id: E1.id, lote: "LOTE-ORIG-1", volume_retirado: 1500 },
      { tipo_origem: "entrada", entrada_id: E2.id, estoque_id: E2.id, lote: "LOTE-ORIG-2", volume_retirado: 1500 },
    ],
    destinos: [
      { tipo_embalagem: "Vasilhame", placa: "1001-1", barril: "B1", volume: 1500, volume_total: 1500, vasilhame_existente_id: "vas-1" },
      { tipo_embalagem: "Vasilhame", placa: "1002-1", barril: "B2", volume: 1500, volume_total: 1500, vasilhame_existente_id: "vas-2" },
    ],
  };

  // V1 veio de E1, mas o usuário trocou o lote para "LOTE-ORIG-2" (etiqueta).
  const vas1 = {
    id: "vas-1",
    transbordo_id: op.id,
    numero_op: "T101",
    placa: "1001-1",
    barril: "B1",
    tipo: "Vasilhame",
    status: "Expedido",
    data_saida: "2026-11-05",
    volume: 1500,
    peso_liquido: 1500,
    densidade: DENS,
    lote: "LOTE-ORIG-2",
    produto_nome: "PRODUTO TESTE",
    produto_codigo: "P-100",
    cliente_nome: "CLIENTE TESTE",
    composicao: [
      {
        lote: "LOTE-ORIG-2",
        lote_manual: true,
        estoque_id: E1.id,
        entrada_id: E1.id,
        quantidade_l: 1500,
        quantidade_kg: 1500,
        transbordo_codigo: "T101",
      },
    ],
  };

  const saida = {
    id: "saida-1",
    codigo: "S101",
    enviado_ao_fiscal: true,
    status: "enviado_fiscal",
    data_programada: "2026-11-05",
    itens: [
      {
        tipo: "convencional",
        vasilhame_id: vas1.id,
        vasilhame_placa: vas1.placa,
        vasilhame_barril: vas1.barril,
        lote: "LOTE-ORIG-2",
        volume_solicitado: 1500,
        quantidade_solicitada: 1500,
        peso_liquido: 1500,
        validado: true,
      },
    ],
  };

  const transbordos = [op];
  const vasilhames = [vas1];
  const saidas = [saida];
  const estoques = [E1, E2];

  const resolvedIds = resolveEstoqueIdsFromSaidaConvencional(saida.itens, vasilhames, transbordos, estoques);
  assert.deepEqual(resolvedIds, [E1.id], "Cenário 1: deve resolver apenas E1 pelo ID, nunca E2 pelo lote");

  const ctx = createEstoqueSaldoContext(transbordos, saidas, vasilhames, [], estoques);
  assert.equal(computeEstoqueSaldo(E1, transbordos, saidas, vasilhames, ctx), 3500, "Cenário 1: E1 deve baixar 1500 L");
  assert.equal(computeEstoqueSaldo(E2, transbordos, saidas, vasilhames, ctx), 5000, "Cenário 1: E2 não pode ser baixado");

  const histE1 = listSaidasHistoricoForEstoque(E1, saidas, vasilhames, transbordos);
  const histE2 = listSaidasHistoricoForEstoque(E2, saidas, vasilhames, transbordos);
  assert.equal(histE1.length, 1, "Cenário 1: histórico de E1 deve registrar S101");
  assert.equal(histE2.length, 0, "Cenário 1: histórico de E2 não deve registrar S101");
}

// ============================================================================
// Cenário 2: Cadeia via Tanka (E1 → TANKA → V1). O lote de V1 foi alterado
// manualmente na tela de Vasilhames para "LOTE-ETIQUETA-X" (lote_manual: true),
// e `composicao.estoque_id` guarda o ID da tanka (ou null).
// ============================================================================
{
  const TANKA_ID = "tanka-99";
  const E1 = makeEstoque({ id: "est-tanka-1", codigo: 201, lote: "LOTE-ENTRADA-A", qtd: 10000 });

  const opFill = {
    id: "op-fill",
    codigo_transbordo: "T201",
    data: "2026-11-01",
    created_at: "2026-11-01T08:00:00.000Z",
    densidade: DENS,
    produto_nome: "PRODUTO TESTE",
    cliente_nome: "CLIENTE TESTE",
    origens: [
      { tipo_origem: "entrada", entrada_id: E1.id, estoque_id: E1.id, lote: "LOTE-ENTRADA-A", volume_retirado: 10000 },
    ],
    destinos: [
      { tipo_embalagem: "Tankagem", tanka_id: TANKA_ID, tanka_codigo: "TANKA 99", placa: "TANKA 99", volume: 10000, volume_total: 10000 },
    ],
  };

  const opEnvase = {
    id: "op-envase",
    codigo_transbordo: "T202",
    data: "2026-11-02",
    created_at: "2026-11-02T09:00:00.000Z",
    densidade: DENS,
    produto_nome: "PRODUTO TESTE",
    cliente_nome: "CLIENTE TESTE",
    origens: [
      { tipo_origem: "tanka", entrada_id: TANKA_ID, tanka_codigo: "TANKA 99", lote: "LOTE-ENTRADA-A", volume_retirado: 2000 },
    ],
    destinos: [
      { tipo_embalagem: "Vasilhame", placa: "2001-1", barril: "B9", volume: 2000, volume_total: 2000, vasilhame_existente_id: "vas-tanka-1" },
    ],
  };

  const makeVasTanka = (status, dataSaida) => ({
    id: "vas-tanka-1",
    transbordo_id: opEnvase.id,
    numero_op: "T202",
    placa: "2001-1",
    barril: "B9",
    tipo: "Vasilhame",
    status,
    data_saida: dataSaida,
    volume: 2000,
    peso_liquido: 2000,
    densidade: DENS,
    lote: "LOTE-ETIQUETA-X",
    produto_nome: "PRODUTO TESTE",
    produto_codigo: "P-100",
    cliente_nome: "CLIENTE TESTE",
    composicao: [
      {
        lote: "LOTE-ETIQUETA-X",
        lote_manual: true,
        estoque_id: TANKA_ID,
        quantidade_l: 2000,
        quantidade_kg: 2000,
        transbordo_codigo: "T202",
      },
    ],
  });

  const transbordos = [opFill, opEnvase];
  const estoques = [E1];

  // 2a) Enquanto No Pátio: Saldo Tanque deve continuar mostrando 2000 L em E1
  const vasPatio = makeVasTanka("No Pátio", null);
  const ctxPatio = createEstoqueSaldoContext(transbordos, [], [vasPatio], [], estoques);
  const saldoPatio = computeEstoqueSaldo(E1, transbordos, [], [vasPatio], ctxPatio);
  const locaisPatio = computeEstoqueQuantidadesPorLocal(E1, {
    transbordos,
    vasilhames: [vasPatio],
    saidas: [],
    saldo: saldoPatio,
    saldoCtx: ctxPatio,
  });
  assert.equal(saldoPatio, 10000, "Cenário 2a: saldo total intacto enquanto tanque No Pátio");
  assert.equal(locaisPatio.vasilhames, 2000, "Cenário 2a: Saldo Tanque deve manter 2000 L mesmo com lote editado manualmente");

  // 2b) Após Expedição na saída: deve resolver E1 por ID (sem TANKA_ID), baixar 2000 L e listar no histórico
  const vasExpedido = makeVasTanka("Expedido", "2026-11-05");
  const saidaTanka = {
    id: "saida-tanka-1",
    codigo: "S202",
    enviado_ao_fiscal: true,
    status: "enviado_fiscal",
    data_programada: "2026-11-05",
    itens: [
      {
        tipo: "convencional",
        vasilhame_id: vasExpedido.id,
        vasilhame_placa: vasExpedido.placa,
        vasilhame_barril: vasExpedido.barril,
        lote: "LOTE-ETIQUETA-X",
        volume_solicitado: 2000,
        quantidade_solicitada: 2000,
        peso_liquido: 2000,
        validado: true,
      },
    ],
  };

  const idsFromSaida = resolveEstoqueIdsFromSaidaConvencional(
    saidaTanka.itens,
    [vasExpedido],
    transbordos,
    estoques
  );
  assert.deepEqual(idsFromSaida, [E1.id], "Cenário 2b: resolveEstoqueIdsFromSaidaConvencional deve resolver E1 via cadeia tanka (sem tanka_id)");

  const idsFromVas = resolveEstoqueIdsFromVasilhame(vasExpedido, transbordos, estoques);
  assert.deepEqual(idsFromVas, [E1.id], "Cenário 2b: resolveEstoqueIdsFromVasilhame deve resolver E1 via cadeia tanka");

  const ctxExp = createEstoqueSaldoContext(transbordos, [saidaTanka], [vasExpedido], [], estoques);
  assert.equal(
    computeEstoqueSaldo(E1, transbordos, [saidaTanka], [vasExpedido], ctxExp),
    8000,
    "Cenário 2b: E1 deve baixar 2000 L após expedição do tanque com lote editado"
  );

  const histTanka = listSaidasHistoricoForEstoque(E1, [saidaTanka], [vasExpedido], transbordos);
  assert.equal(histTanka.length, 1, "Cenário 2b: histórico de E1 deve incluir saída S202 via cadeia tanka");
  assert.equal(histTanka[0].quantidade, 2000, "Cenário 2b: quantidade no histórico deve ser 2000");
}

// ============================================================================
// Cenário 3: Tanque misto (1 fatia com estoque_id = E2 + 1 fatia via Tanka de E1)
// com lote editado manualmente na tela de Vasilhames. Ambos E1 e E2 devem baixar.
// ============================================================================
{
  const TANKA_ID = "tanka-77";
  const E1 = makeEstoque({ id: "est-mix-1", codigo: 301, lote: "LOTE-M1", qtd: 5000 });
  const E2 = makeEstoque({ id: "est-mix-2", codigo: 302, lote: "LOTE-M2", qtd: 5000 });

  const opFill = {
    id: "op-mix-fill",
    codigo_transbordo: "T301",
    data: "2026-11-01",
    created_at: "2026-11-01T08:00:00.000Z",
    densidade: DENS,
    produto_nome: "PRODUTO TESTE",
    cliente_nome: "CLIENTE TESTE",
    origens: [
      { tipo_origem: "entrada", entrada_id: E1.id, estoque_id: E1.id, lote: "LOTE-M1", volume_retirado: 1000 },
    ],
    destinos: [
      { tipo_embalagem: "Tankagem", tanka_id: TANKA_ID, tanka_codigo: "TANKA 77", placa: "TANKA 77", volume: 1000, volume_total: 1000 },
    ],
  };

  const opMix = {
    id: "op-mix-envase",
    codigo_transbordo: "T302",
    data: "2026-11-02",
    created_at: "2026-11-02T09:00:00.000Z",
    densidade: DENS,
    produto_nome: "PRODUTO TESTE",
    cliente_nome: "CLIENTE TESTE",
    origens: [
      { tipo_origem: "tanka", entrada_id: TANKA_ID, tanka_codigo: "TANKA 77", lote: "LOTE-M1", volume_retirado: 700 },
      { tipo_origem: "entrada", entrada_id: E2.id, estoque_id: E2.id, lote: "LOTE-M2", volume_retirado: 800 },
    ],
    destinos: [
      { tipo_embalagem: "Vasilhame", placa: "3001-1", barril: "B3", volume: 1500, volume_total: 1500, vasilhame_existente_id: "vas-mix-1" },
    ],
  };

  const vasMix = {
    id: "vas-mix-1",
    transbordo_id: opMix.id,
    numero_op: "T302",
    placa: "3001-1",
    barril: "B3",
    tipo: "Vasilhame",
    status: "Expedido",
    data_saida: "2026-11-05",
    volume: 1500,
    peso_liquido: 1500,
    densidade: DENS,
    lote: "LOTE-ETIQUETA-MIX",
    produto_nome: "PRODUTO TESTE",
    produto_codigo: "P-100",
    cliente_nome: "CLIENTE TESTE",
    composicao: [
      {
        lote: "LOTE-ETIQUETA-MIX",
        lote_manual: true,
        estoque_id: TANKA_ID,
        quantidade_l: 700,
        quantidade_kg: 700,
        transbordo_codigo: "T302",
      },
      {
        lote: "LOTE-ETIQUETA-MIX",
        lote_manual: true,
        estoque_id: E2.id,
        entrada_id: E2.id,
        quantidade_l: 800,
        quantidade_kg: 800,
        transbordo_codigo: "T302",
      },
    ],
  };

  const transbordos = [opFill, opMix];
  const vasilhames = [vasMix];
  const estoques = [E1, E2];

  const ids = resolveEstoqueIdsFromVasilhame(vasMix, transbordos, estoques);
  assert.ok(ids.includes(E1.id), "Cenário 3: deve incluir E1 (via tanka)");
  assert.ok(ids.includes(E2.id), "Cenário 3: deve incluir E2 (via composicao.estoque_id)");
  assert.ok(!ids.includes(TANKA_ID), "Cenário 3: não deve incluir id da tanka");

  const ctx = createEstoqueSaldoContext(transbordos, [], vasilhames, [], estoques);
  assert.equal(computeEstoqueSaldo(E1, transbordos, [], vasilhames, ctx), 4300, "Cenário 3: E1 deve baixar 700 L mesmo com lote editado em tanque misto");
  assert.equal(computeEstoqueSaldo(E2, transbordos, [], vasilhames, ctx), 4200, "Cenário 3: E2 deve baixar 800 L mesmo com lote editado em tanque misto");
}

// ============================================================================
// Cenário 4: Entrada direta em vasilhame com lote alterado manualmente.
// ============================================================================
{
  const VAS_ID = "vas-dir-1";
  const E_DIR = makeEstoque({
    id: "est-dir-1",
    codigo: 401,
    lote: "LOTE-DIR-ORIG",
    qtd: 1000,
    tipo: "vasilhame",
    vasilhameId: VAS_ID,
  });

  const vasDir = {
    id: VAS_ID,
    placa: "4001-1",
    barril: "B4",
    tipo: "Vasilhame",
    status: "Expedido",
    data_saida: "2026-11-06",
    volume: 1000,
    peso_liquido: 1000,
    densidade: DENS,
    lote: "LOTE-DIR-ETIQUETA",
    produto_nome: "PRODUTO TESTE",
    produto_codigo: "P-100",
    cliente_nome: "CLIENTE TESTE",
    composicao: [
      {
        lote: "LOTE-DIR-ETIQUETA",
        lote_manual: true,
        estoque_id: E_DIR.id,
        entrada_id: E_DIR.id,
        quantidade_l: 1000,
        quantidade_kg: 1000,
      },
    ],
  };

  const saidaDir = {
    id: "saida-dir-1",
    codigo: "S401",
    enviado_ao_fiscal: true,
    status: "enviado_fiscal",
    data_programada: "2026-11-06",
    itens: [
      {
        tipo: "convencional",
        vasilhame_id: vasDir.id,
        vasilhame_placa: vasDir.placa,
        vasilhame_barril: vasDir.barril,
        lote: "LOTE-DIR-ETIQUETA",
        volume_solicitado: 1000,
        quantidade_solicitada: 1000,
        peso_liquido: 1000,
        validado: true,
      },
    ],
  };

  const ids = resolveEstoqueIdsFromSaidaConvencional(saidaDir.itens, [vasDir], [], [E_DIR]);
  assert.deepEqual(ids, [E_DIR.id], "Cenário 4: entrada direta deve resolver E_DIR por ID");

  const ctx = createEstoqueSaldoContext([], [saidaDir], [vasDir], [], [E_DIR]);
  assert.equal(computeEstoqueSaldo(E_DIR, [], [saidaDir], [vasDir], ctx), 0, "Cenário 4: E_DIR deve zerar após expedição");
}

console.log("estoqueSaldo.loteManualBaixa.test.mjs: OK");
process.exit(0);
