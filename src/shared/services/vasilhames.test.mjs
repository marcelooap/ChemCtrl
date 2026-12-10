import assert from 'node:assert/strict';
import {
  VASILHAMES_TABLE,
  VASILHAME_ORIGEM,
  presentComposicaoItem,
  toDbComposicaoItem,
  presentTransbordoVasilhame,
  presentIndContainer,
  normalizeContainerRealtimePayload,
  normalizeContainerOriginRealtimePayload,
} from './vasilhamesMappers.js';

// 1. Constantes canônicas
assert.equal(VASILHAMES_TABLE, '01_vasilhames');
assert.equal(VASILHAME_ORIGEM.INDUSTRIALIZACAO, 'INDUSTRIALIZACAO');
assert.equal(VASILHAME_ORIGEM.TRANSBORDO, 'TRANSBORDO');

// 2. Mapeamento Transbordo preserva tipo_origem_cadastro, numero_op e composição FIFO
const tbRow = {
  id: '11111111-1111-4111-8111-111111111111',
  origem: 'TRANSBORDO',
  tipo_origem_cadastro: 'transbordo',
  numero_op: 'T150',
  transbordo_id: '22222222-2222-4222-8222-222222222222',
  placa: 'ABC123',
  barril: '01',
  volume: 2000,
  status: 'No Pátio',
  composicao: [
    {
      data: '2026-12-03',
      lote: '3769274',
      origem_index: 2,
      quantidade_l: 2000,
      quantidade_kg: 2440,
      transbordo_codigo: 'T150',
    },
  ],
  package_exits: [],
};
const tbPresented = presentTransbordoVasilhame(tbRow);
assert.equal(tbPresented.origem_modulo, 'TRANSBORDO');
assert.equal(tbPresented.tipo_origem_cadastro, 'transbordo');
assert.equal(tbPresented.origem, 'transbordo');
assert.equal(tbPresented.numero_op, 'T150');
assert.equal(tbPresented.composicao[0].quantidade_kg, 2440);
assert.equal(tbPresented.composicao[0].origem_index, 2);

// 3. Mapeamento Transbordo manual
const tbManual = presentTransbordoVasilhame({
  ...tbRow,
  id: '11111111-1111-4111-8111-111111111112',
  tipo_origem_cadastro: 'manual',
  transbordo_id: null,
});
assert.equal(tbManual.origem, 'manual');
assert.equal(tbManual.origem_modulo, 'TRANSBORDO');

// 4. Mapeamento Industrialização (mesma placa + barril com IDs independentes e composição multi-OP)
const indRow = {
  id: '33333333-3333-4333-8333-333333333333',
  origem: 'INDUSTRIALIZACAO',
  tipo_origem_cadastro: 'envase',
  numero_op: 'OP001',
  production_id: 'prod-1',
  placa: 'ABC123',
  barril: '01',
  tipo: 'IBC',
  produto_nome: 'PRODUTO X',
  cliente_nome: 'CLIENTE Y',
  lote: 'LOTE001',
  volume: 1500,
  tara: 60,
  peso_liquido: 1530,
  peso_bruto: 1590,
  lacres: 'L-01',
  eslinga: 'E-01',
  gps: 'GPS-01',
  menor_teste: '2027-01-01',
  responsavel: 'Operador A',
  status: 'No Pátio',
  data_saida: null,
  fracionado: false,
  original_package_qty: 2,
  package_exits: [{ qty: 1, date: '2026-12-09' }],
  composicao: [
    {
      id: 'comp-1',
      production_id: 'prod-1',
      numero_op: 'OP001',
      lote: 'LOTE001',
      volume_inicial: 1000,
      volume_atual: 1000,
      operador: 'Operador A',
      created_at: '2026-12-10T10:00:00Z',
      updated_at: '2026-12-10T10:00:00Z',
    },
    {
      id: 'comp-2',
      production_id: 'prod-2',
      numero_op: 'OP002',
      lote: 'LOTE002',
      volume_inicial: 500,
      volume_atual: 500,
      operador: 'Operador B',
      created_at: '2026-12-10T11:00:00Z',
      updated_at: '2026-12-10T11:00:00Z',
    },
  ],
  created_at: '2026-12-10T10:00:00Z',
  updated_at: '2026-12-10T11:00:00Z',
};

const indPresented = presentIndContainer(indRow);
assert.equal(indPresented.op_number, 'OP001');
assert.equal(indPresented.numero_op, 'OP001');
assert.equal(indPresented.container_number, 'ABC123');
assert.equal(indPresented.barril_number, '01');
assert.equal(indPresented.product, 'PRODUTO X');
assert.equal(indPresented.client, 'CLIENTE Y');
assert.equal(indPresented.lot, 'LOTE001');
assert.equal(indPresented.tare, 60);
assert.equal(indPresented.net_weight, 1530);
assert.equal(indPresented.gross_weight, 1590);
assert.equal(indPresented.seals, 'L-01');
assert.equal(indPresented.sling, 'E-01');
assert.equal(indPresented.min_test_date, '2027-01-01');
assert.equal(indPresented.operator, 'Operador A');
assert.equal(indPresented.original_package_qty, 2);
assert.equal(indPresented.package_exits.length, 1);
assert.equal(indPresented.composicao.length, 2);
assert.equal(indPresented.composicao[1].op_number, 'OP002');
assert.equal(indPresented.composicao[1].volume, 500);
assert.equal(indPresented.composicao[1].container_id, indRow.id);

// 5. Normalização de item de composição para JSONB
const dbComp = toDbComposicaoItem({
  production_id: 'prod-3',
  op_number: 'OP003',
  lot: 'LOTE003',
  volume: 300,
  initial_volume: 500,
  operator: 'Op C',
});
assert.ok(dbComp.id);
assert.equal(dbComp.numero_op, 'OP003');
assert.equal(dbComp.lote, 'LOTE003');
assert.equal(dbComp.volume_atual, 300);
assert.equal(dbComp.volume_inicial, 500);
assert.equal(dbComp.operador, 'Op C');

const roundTrip = presentComposicaoItem(dbComp, indRow.id);
assert.equal(roundTrip.op_number, 'OP003');
assert.equal(roundTrip.lot, 'LOTE003');
assert.equal(roundTrip.volume, 300);
assert.equal(roundTrip.initial_volume, 500);

// 6. Realtime normalizers filtram eventos por origem
assert.equal(
  normalizeContainerRealtimePayload({ eventType: 'INSERT', new: tbRow, old: null }),
  null
);
const indRt = normalizeContainerRealtimePayload({ eventType: 'UPDATE', new: indRow, old: null });
assert.equal(indRt.new.container_number, 'ABC123');
assert.equal(
  normalizeContainerOriginRealtimePayload({ eventType: 'UPDATE', new: tbRow, old: null }),
  null
);
assert.deepEqual(
  normalizeContainerOriginRealtimePayload({ eventType: 'UPDATE', new: indRow, old: null }),
  { eventType: 'REFRESH' }
);

console.log('OK: todos os testes de 01_vasilhames passaram.');
