/**
 * Executar: npx vite-node@3.2.4 src/modules/painel/lib/vasilhameReservas.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

const storage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.document ??= { title: '' };
globalThis.window ??= {
  location: { href: 'http://localhost/', pathname: '/', search: '', hash: '' },
  localStorage: storage,
  history: { replaceState() {} },
  document: globalThis.document,
  addEventListener() {},
  removeEventListener() {},
};
globalThis.localStorage ??= storage;

// Timers do cliente inicializados pelos imports não devem manter o teste aberto.
const setIntervalOriginal = globalThis.setInterval;
globalThis.setInterval = (...args) => setIntervalOriginal(...args).unref();
const { buildVasilhameReservaRows, relinkReservasVasilhamesTransbordo } =
  await import('./vasilhameReservas.js');
const { entities } = await import('@transbordo/services/entities');
const { reconcileValidatedSaidaEmbalagens } = await import('@transbordo/lib/saidaFiscal');
globalThis.setInterval = setIntervalOriginal;

const vasilhame = {
  id: 'bombonas-t506',
  codigo: 'T506',
  tipo: 'Bombona de 20 L',
  placa: '29 x Bombonas de 20 L',
  volume: 580,
  status: 'No Pátio',
};
const item = {
  tipo: 'convencional',
  vasilhame_id: vasilhame.id,
  vasilhame_placa: vasilhame.placa,
  quantidade_embalagens: 14,
  volume_solicitado: 280,
  validado: false,
};
const reserva = {
  chave: `vasilhame||transbordo||${vasilhame.id}`,
  quantidade: 14,
  unidade_medida: 'emb',
  status: 'ativa',
};
const saida = { codigo: 'S434', status: 'aguardando', itens: [item] };

function rowFor({ v = vasilhame, saidas = [], reservas = [] } = {}) {
  return buildVasilhameReservaRows({ vasilhames: [v], saidas, reservas, includeSaidos: true })[0];
}

test('580 L no pátio menos 280 L na S434: 300 L, sem descontar a reserva duas vezes', () => {
  const row = rowFor({ saidas: [{ codigo: 'S433', itens: [] }, saida], reservas: [reserva] });
  assert.equal(row.volumeNaoComprometido, 300);
  assert.equal(row.volume, 580);
  assert.equal(row.source.volume, 580);
  assert.equal(row.quantidadeReservada, 14);
});

test('validar a S434 preserva os 300 L restantes, mesmo se o outro módulo estiver pendente', () => {
  const validada = {
    ...saida,
    validacao_modulos: { transbordo: { validado: true } },
    itens: [{ ...item, validado: true }],
  };
  assert.equal(rowFor({ v: { ...vasilhame, volume: 300 }, saidas: [validada] }).volumeNaoComprometido, 300);
});

test('item ainda pendente em módulo validado continua comprometendo volume', () => {
  const validacao_modulos = { transbordo: { validado: true } };
  assert.equal(rowFor({ saidas: [{ ...saida, validacao_modulos }] }).volumeNaoComprometido, 300);
});

test('cancelamento, remoção e placa sintética igual de outro ID não comprometem o volume', () => {
  const saidas = [
    { ...saida, status: 'cancelado' },
    { codigo: 'S433', itens: [] },
    { codigo: 'S435', itens: [{ ...item, vasilhame_id: 'outro-vasilhame' }] },
  ];
  assert.equal(rowFor({ saidas }).volumeNaoComprometido, 580);
});

test('volume comprometido não gera saldo negativo; expedido preserva volume histórico', () => {
  assert.equal(rowFor({ v: { ...vasilhame, volume: 190 }, saidas: [saida] }).volumeNaoComprometido, 0);
  const expedido = rowFor({ v: { ...vasilhame, status: 'Expedido' }, saidas: [saida] });
  assert.equal(expedido.volumeNaoComprometido, null);
  assert.equal(expedido.volume, 580);
});

test('recriar o vasilhame religa a reserva existente sem criar outra', async (t) => {
  const chaveAntiga = 'vasilhame||transbordo||id-antigo';
  const ativos = [
    { id: 'reserva-14-bombonas', chave: chaveAntiga },
    { id: 'outra-reserva', chave: 'vasilhame||transbordo||outro-id' },
  ];
  const filter = t.mock.method(entities.materialReservas, 'filter', async () => ativos);
  const bulkUpdate = t.mock.method(entities.materialReservas, 'bulkUpdate', async () => []);
  await relinkReservasVasilhamesTransbordo([{ from: 'id-antigo', to: vasilhame.id }]);
  assert.deepEqual(filter.mock.calls[0].arguments[0], { status: 'ativa' });
  assert.deepEqual(bulkUpdate.mock.calls[0].arguments[0], [
    { id: 'reserva-14-bombonas', chave: reserva.chave },
  ]);
});

test('reconciliação fiscal não marca como Expedido o saldo restante de uma saída parcial', async (t) => {
  const bulkUpdate = t.mock.method(entities.vasilhames, 'bulkUpdate', async () => []);
  const v = { ...vasilhame, volume: 90 };
  const validada = {
    ...saida,
    enviado_ao_fiscal: true,
    itens: [{
      ...item,
      validado: true,
      volume_solicitado: 190,
      volume_disponivel: 280,
      saldo_final: 90,
    }],
  };
  assert.equal((await reconcileValidatedSaidaEmbalagens([validada], { vasilhames: [v] })).vasilhamesFixed, 0);
  assert.equal(bulkUpdate.mock.callCount(), 0);

  const total = {
    ...validada,
    itens: [{ ...validada.itens[0], volume_solicitado: 280, saldo_final: 0 }],
  };
  const result = await reconcileValidatedSaidaEmbalagens([total], {
    vasilhames: [{ ...v, volume: 280 }],
  });
  assert.equal(result.vasilhamesFixed, 1);
  assert.equal(bulkUpdate.mock.calls[0].arguments[0][0].status, 'Expedido');
});

test('tanque no pátio na Industrialização oculta registro Convencional no pátio da mesma placa', () => {
  const conv = {
    id: 'conv-t571-26699',
    codigo: 'T571',
    tipo: 'Vasilhame',
    placa: '26699-7',
    produto_nome: 'DOWSIL 9945',
    volume: 228,
    status: 'No Pátio',
  };
  const ind = {
    id: 'ind-575-26699',
    registration_id: 575,
    type: 'Vasilhame',
    container_number: '26699-7',
    product: 'RO SC F611 (Alto Teor)',
    volume: 5000,
    status: 'No Pátio',
  };

  const rows = buildVasilhameReservaRows({
    vasilhames: [conv],
    containers: [ind],
    includeSaidos: true,
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].produto, 'RO SC F611 (Alto Teor)');
  assert.equal(rows[0].origem, 'industrializacao');

  // Se o da Industrialização já foi expedido, o Convencional no pátio continua visível.
  const rowsQuandoIndExpedido = buildVasilhameReservaRows({
    vasilhames: [conv],
    containers: [{ ...ind, status: 'Expedido', departure_date: '2026-12-01' }],
    includeSaidos: true,
  });
  assert.equal(rowsQuandoIndExpedido.length, 2);
});
