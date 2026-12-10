import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  TRANSBORDOS_TABLE,
  EXPEDICAO_TABLE,
  TRANSBORDO_ORIGEM_MODULO,
  TRANSBORDOS_DB_COLUMNS,
  EXPEDICAO_DB_COLUMNS,
  parseNumericSafe,
  normalizeOperadores,
  isExpedicaoDestination,
  extractDominantLot,
  computeNextGlobalTCode,
  computeNextExpedicaoCode,
  splitIndFormPayload,
  presentTransbordoRow,
  toDbTransbordoPayload,
  presentExpedicaoRow,
  toDbExpedicaoPayload,
  presentIndTransferFromTransbordo,
  presentIndTransferFromExpedicao,
} from './transbordosMappers.js';

describe('01_transbordos e 01_expedicao — mappers, separação e códigos globais', () => {
  it('Teste 1 — Mapeamento de transbordo originado da Industrialização preserva TBxx, origem_modulo e JSONs', () => {
    const legacyIndPayload = {
      transfer_number: 'TB05',
      date: '2026-07-07',
      product: 'SISBRAX ACE 75',
      client: 'HALLIBURTON',
      operator: 'JOÃO SILVA',
      observations: 'Transferência para bombonas',
      origins: JSON.stringify([
        {
          container_id: '11111111-1111-1111-1111-111111111111',
          container_code: 'TK-101',
          lote: 'L2607',
          volume_used: 1000.25,
        },
      ]),
      destinations: JSON.stringify([
        {
          type: 'Transbordo',
          barril: 'B-01',
          volume: 1000.25,
          mass: 1160.29,
          packaging_type: 'IBC',
        },
      ]),
      validacao: 'VALIDADO',
      validado_por_id: '22222222-2222-2222-2222-222222222222',
      validado_por_nome: 'MARIA',
      validado_em: '2026-07-07T14:00:00Z',
    };

    const dbPayload = toDbTransbordoPayload(legacyIndPayload, {
      isCreate: true,
      defaultOrigemModulo: TRANSBORDO_ORIGEM_MODULO.INDUSTRIALIZACAO,
    });

    assert.equal(dbPayload.codigo_transbordo, 'TB05');
    assert.equal(dbPayload.origem_modulo, 'INDUSTRIALIZACAO');
    assert.equal(dbPayload.data, '2026-07-07');
    assert.equal(dbPayload.produto_nome, 'SISBRAX ACE 75');
    assert.equal(dbPayload.cliente_nome, 'HALLIBURTON');
    assert.deepEqual(dbPayload.operadores, ['JOÃO SILVA']);
    assert.equal(dbPayload.volume_total, 1000.25);
    assert.equal(dbPayload.massa_total, 1160.29);
    assert.equal(dbPayload.origens.length, 1);
    assert.equal(dbPayload.destinos.length, 1);
    assert.equal(dbPayload.validacao, 'VALIDADO');
    assert.equal(dbPayload.validado_por_nome, 'MARIA');

    for (const key of Object.keys(dbPayload)) {
      assert.ok(
        TRANSBORDOS_DB_COLUMNS.has(key),
        `Coluna inesperada no payload de 01_transbordos: ${key}`
      );
    }

    const indView = presentIndTransferFromTransbordo({
      id: '33333333-3333-3333-3333-333333333333',
      ...dbPayload,
      created_at: '2026-07-07T12:00:00Z',
      updated_at: '2026-07-07T14:00:00Z',
    });
    assert.equal(indView.transfer_number, 'TB05');
    assert.equal(indView.origem_modulo, 'INDUSTRIALIZACAO');
    assert.equal(indView._entityTable, TRANSBORDOS_TABLE);
    assert.equal(indView.operator, 'JOÃO SILVA');
    assert.equal(Array.isArray(indView.origins), true);
    assert.equal(Array.isArray(indView.destinations), true);
    assert.equal(indView.origins.length, 1);
    assert.equal(indView.destinations.length, 1);
  });

  it('Teste 2 — Mapeamento de transbordo do módulo Transbordo preserva Txxx, densidade com vírgula e FKs', () => {
    const dbPayload = toDbTransbordoPayload(
      {
        codigo_transbordo: 'T634',
        data: '2026-12-09',
        cliente_id: '34f74456-eae3-4b20-86af-317dd2f4b8df',
        cliente_nome: 'ARKEMA COATEX',
        produto_id: '44444444-4444-4444-4444-444444444444',
        produto_nome: 'PRODUTO X',
        produto_codigo: 'PX01',
        densidade: '1,160',
        volume_total: 12345.678,
        massa_total: 14320.986,
        operadores: ['CARLOS', 'ANDRÉ'],
        observacoes: 'Sem ressalvas',
        origens: [{ tipo_origem: 'tanka', entrada_codigo: 'TANKA-01', volume: 12345.678 }],
        destinos: [{ tipo: 'tanka', tanka_codigo: 'TANKA-02', volume: 12345.678 }],
      },
      {
        isCreate: true,
        defaultOrigemModulo: TRANSBORDO_ORIGEM_MODULO.TRANSBORDO,
      }
    );

    assert.equal(dbPayload.codigo_transbordo, 'T634');
    assert.equal(dbPayload.origem_modulo, 'TRANSBORDO');
    assert.equal(dbPayload.densidade, 1.16);
    assert.equal(dbPayload.volume_total, 12345.678);
    assert.equal(dbPayload.massa_total, 14320.986);
    assert.deepEqual(dbPayload.operadores, ['CARLOS', 'ANDRÉ']);

    const presented = presentTransbordoRow({
      id: '55555555-5555-5555-5555-555555555555',
      ...dbPayload,
    });
    assert.equal(presented.codigo_transbordo, 'T634');
    assert.equal(presented.origem_modulo, 'TRANSBORDO');
    assert.equal(presented.densidade, '1.16');

    // Atualização parcial (isCreate = false) NÃO sobrescreve origem_modulo
    const patchPayload = toDbTransbordoPayload({ observacoes: 'Ajuste' });
    assert.equal('origem_modulo' in patchPayload, false);
    assert.equal(patchPayload.observacoes, 'Ajuste');
  });

  it('Teste 3 — Separação de Expedições e registros mistos sem duplicar volumes/massas', () => {
    assert.equal(isExpedicaoDestination({ type: 'Expedição' }), true);
    assert.equal(isExpedicaoDestination({ type: 'Expedicao' }), true);
    assert.equal(isExpedicaoDestination({ type: 'Transbordo' }), false);

    // Caso A: Expedição pura (72 registros históricos de ind_transbordo_ind)
    const pureExp = splitIndFormPayload({
      transfer_number: 'TB10',
      date: '2026-07-09',
      product: 'MULTITREAT DF 15918',
      client: 'CLARIANT',
      origins: JSON.stringify([
        { container_code: 'TK-01', lote: 'L1', volume_used: 2000 },
        { container_code: 'TK-02', lote: 'L2', volume_used: 3000 },
      ]),
      destinations: JSON.stringify([
        {
          type: 'Expedição',
          plate: 'ABC1D23',
          driver: 'PEDRO',
          volume: 5000,
          mass: 5500,
          seals: '1001,1002',
          gps: 'GPS-99',
        },
      ]),
    });

    assert.equal(pureExp.hasTransbordo, false);
    assert.equal(pureExp.hasExpedicao, true);
    assert.equal(pureExp.transbordoDests.length, 0);
    assert.equal(pureExp.expedicaoDests.length, 1);

    const expDb = toDbExpedicaoPayload(
      {
        codigo_expedicao: 'EXP001',
        data: '2026-07-09',
        produto_nome: 'MULTITREAT DF 15918',
        cliente_nome: 'CLARIANT',
        origens: pureExp.origins,
        destinos: pureExp.expedicaoDests,
        validacao: 'PENDENTE',
      },
      {
        isCreate: true,
        defaultOrigemModulo: TRANSBORDO_ORIGEM_MODULO.INDUSTRIALIZACAO,
      }
    );

    assert.equal(expDb.codigo_expedicao, 'EXP001');
    assert.equal(expDb.lote, 'L2'); // Lote dominante (3000 > 2000)
    assert.equal(expDb.placa, 'ABC1D23');
    assert.equal(expDb.motorista, 'PEDRO');
    assert.equal(expDb.volume_total, 5000);
    assert.equal(expDb.massa_total, 5500);
    assert.equal(expDb.lacres, '1001,1002');
    assert.equal(expDb.gps, 'GPS-99');
    assert.equal(expDb.validacao, 'PENDENTE');

    for (const key of Object.keys(expDb)) {
      assert.ok(
        EXPEDICAO_DB_COLUMNS.has(key),
        `Coluna inesperada no payload de 01_expedicao: ${key}`
      );
    }

    const expIndView = presentIndTransferFromExpedicao({
      id: '66666666-6666-6666-6666-666666666666',
      ...expDb,
      created_at: '2026-07-09T10:00:00Z',
    });
    assert.equal(expIndView._entityTable, EXPEDICAO_TABLE);
    assert.equal(expIndView.transfer_number, 'EXP001');
    assert.equal(expIndView.destination_type, 'Expedição');
    assert.equal(expIndView.driver, 'PEDRO');

    // Caso B: Registro misto (Transbordo + Expedição no mesmo envio)
    const mixed = splitIndFormPayload({
      origins: [{ container_code: 'TK-10', volume_used: 8000 }],
      destinations: [
        { type: 'Transbordo', barril: 'B-1', volume: 3000, mass: 3300 },
        { type: 'Expedição', plate: 'XYZ9K88', volume: 5000, mass: 5500 },
      ],
    });
    assert.equal(mixed.hasTransbordo, true);
    assert.equal(mixed.hasExpedicao, true);
    assert.equal(mixed.isMixed, true);
    assert.equal(mixed.transbordoDests.length, 1);
    assert.equal(mixed.expedicaoDests.length, 1);

    const tbPart = toDbTransbordoPayload(
      {
        codigo_transbordo: 'T635',
        data: '2026-12-10',
        origens: mixed.origins,
        destinos: mixed.transbordoDests,
      },
      { isCreate: true }
    );
    const expPart = toDbExpedicaoPayload(
      {
        codigo_expedicao: 'EXP002',
        transbordo_id: '77777777-7777-7777-7777-777777777777',
        data: '2026-12-10',
        origens: mixed.origins,
        destinos: mixed.expedicaoDests,
      },
      { isCreate: true }
    );
    // Nenhuma quantidade duplicada entre transbordo e expedição
    assert.equal(tbPart.volume_total, 3000);
    assert.equal(expPart.volume_total, 5000);
    assert.equal(tbPart.volume_total + expPart.volume_total, 8000);
    assert.equal(expPart.transbordo_id, '77777777-7777-7777-7777-777777777777');
  });

  it('Testes 4, 5 e 6 — Sequência global T### ignora TBxx, usa maior sufixo T e não usa contagem de linhas', () => {
    const sampleHistory = [
      { codigo_transbordo: 'TB01' },
      { codigo_transbordo: 'TB99' },
      { codigo_transbordo: 'TB10-2' },
      { codigo_transbordo: 'TB9999' }, // deve ser ignorado!
      { codigo_transbordo: 'T095' },
      { codigo_transbordo: 'T634' },
    ];
    // Contagem = 6, maior TB = 9999, maior T = 634 → próximo DEVE ser T635
    assert.equal(computeNextGlobalTCode(sampleHistory), 'T635');

    // Lista vazia → T001
    assert.equal(computeNextGlobalTCode([]), 'T001');

    // Códigos com 4 dígitos preservam expansão sem truncar
    assert.equal(
      computeNextGlobalTCode([{ codigo_transbordo: 'T999' }]),
      'T1000'
    );

    // Expedições usam EXP### independente de TBxx ou Txxx
    assert.equal(
      computeNextExpedicaoCode([
        { codigo_expedicao: 'TB10' },
        { codigo_expedicao: 'TB99' },
        { codigo_expedicao: 'EXP001' },
        { codigo_expedicao: 'EXP012' },
      ]),
      'EXP013'
    );
    assert.equal(computeNextExpedicaoCode([]), 'EXP001');
  });

  it('Testes 7, 8 e 9 — Utilitários de normalização preservam precisão numérica, operadores e lotes dominantes', () => {
    // Sem arredondamento
    assert.equal(parseNumericSafe('1,1605'), 1.1605);
    assert.equal(parseNumericSafe('0,792'), 0.792);
    assert.equal(parseNumericSafe(1234.56789), 1234.56789);
    assert.equal(parseNumericSafe(''), null);

    // Operadores em múltiplos formatos
    assert.deepEqual(normalizeOperadores(['Ana', 'Bruno']), ['Ana', 'Bruno']);
    assert.deepEqual(normalizeOperadores('["Ana","Bruno"]'), ['Ana', 'Bruno']);
    assert.deepEqual(normalizeOperadores('Carlos'), ['Carlos']);
    assert.deepEqual(normalizeOperadores(null), []);

    // Lote dominante com quebras de linha limpas
    assert.equal(
      extractDominantLot([
        { lote: 'L-A\n', volume_used: 400 },
        { lote: 'L-B', volume_used: 900 },
        { lote: 'L-A', volume_used: 700 },
      ]),
      'L-A'
    );

    // Present Expedição preserva vínculo opcional transbordo_id = null
    const indepExp = presentExpedicaoRow({
      id: '88888888-8888-8888-8888-888888888888',
      codigo_expedicao: 'EXP001',
      transbordo_id: null,
      origem_modulo: 'INDUSTRIALIZACAO',
      data: '2026-12-10',
      volume_total: '4500.5',
      massa_total: '5100.75',
      operadores: ['JOÃO'],
      origens: [],
      destinos: [],
    });
    assert.equal(indepExp.transbordo_id, null);
    assert.equal(indepExp.volume_total, 4500.5);
    assert.equal(indepExp.massa_total, 5100.75);
  });
});
