import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ENVASE_SOLVENTE_COLUMNS,
  isMateriaPrimaGranel,
  isValidacaoMpGranel,
  mapDestinoToEnvaseSolventeRow,
  buildEnvaseSolventeRows,
  pickLatestEnvaseSolventeByTanque,
  mapEnvaseSolventeToEnvaseFormFields,
} from './envaseSolventeRules.js';
import {
  VALIDACAO_STATUS,
  presentEstoqueAsValidacao,
  isValidacaoPendente,
  isValidacaoAprovada,
} from './validacaoUnificadaRules.js';

/**
 * Simulador transacional em memória espelhando o comportamento da RPC
 * `registrar_entrada_granel_envase_solvente` no PostgreSQL (BEGIN / ROLLBACK).
 */
function createInMemoryDb() {
  let nextEntradaId = 1000;
  let nextUuidSeq = 1;
  const estoqueProdutos = [];
  const envaseSolvente = [];

  function registrarAtomico({ entradaPayload, destinos, failAtDestinoIndex = -1 }) {
    const snapEstoqueLen = estoqueProdutos.length;
    const snapEnvaseLen = envaseSolvente.length;

    try {
      if (!Array.isArray(destinos) || destinos.length === 0) {
        throw new Error('INVALID_DESTINOS: informe ao menos um destino.');
      }

      const idEntrada = ++nextEntradaId;
      const entradaRow = {
        ...entradaPayload,
        id: idEntrada,
        id_entrada: `E${idEntrada}`,
        validacao: entradaPayload.validacao || VALIDACAO_STATUS.PENDENTE,
        created_at: '2026-12-11T17:00:00.000Z',
      };
      estoqueProdutos.push(entradaRow);

      const insertedEnvases = [];
      destinos.forEach((d, idx) => {
        if (idx === failAtDestinoIndex) {
          throw new Error(`SIMULATED_DB_ERROR: falha ao gravar destino #${idx + 1}`);
        }
        const envRow = {
          id: `00000000-0000-4000-8000-${String(nextUuidSeq++).padStart(12, '0')}`,
          id_entrada: idEntrada,
          ...d,
          created_at: '2026-12-11T17:00:00.000Z',
        };
        envaseSolvente.push(envRow);
        insertedEnvases.push(envRow);
      });

      return { entrada: entradaRow, envases: insertedEnvases };
    } catch (err) {
      // Rollback completo simulando a transação PostgreSQL
      estoqueProdutos.length = snapEstoqueLen;
      envaseSolvente.length = snapEnvaseLen;
      throw err;
    }
  }

  function aprovarEntrada(idEntrada) {
    const row = estoqueProdutos.find((r) => r.id === idEntrada);
    if (!row) throw new Error('NOT_FOUND');
    if (row.validacao === VALIDACAO_STATUS.VALIDADO) throw new Error('ALREADY_VALIDATED');
    row.validacao = VALIDACAO_STATUS.VALIDADO;
    row.validado_em = '2026-12-11T18:00:00.000Z';
    return row;
  }

  return {
    estoqueProdutos,
    envaseSolvente,
    registrarAtomico,
    aprovarEntrada,
  };
}

describe('01_envase_solvente — Regras, Mapeamento e Cenários Obrigatórios', () => {
  it('Schema: mantém exatamente as 14 colunas na ordem especificada', () => {
    assert.deepEqual(ENVASE_SOLVENTE_COLUMNS, [
      'id',
      'id_entrada',
      'lote',
      'n_placa',
      'n_barril',
      'volume',
      'densidade',
      'densidade_tabelada',
      'massa',
      'lacres',
      'tara',
      'gps',
      'menor_teste',
      'created_at',
    ]);
  });

  it('Cenário 1 — Matéria-prima de origem GRANEL com um destino', () => {
    assert.equal(
      isMateriaPrimaGranel({
        isMateriaPrima: true,
        produtoAcabado: false,
        origemTipo: 'granel',
        tipo: 'granel_transbordo',
      }),
      true
    );

    const db = createInMemoryDb();
    const destinos = buildEnvaseSolventeRows(
      [
        {
          placa: 'TK-101',
          barril: 'B-01',
          volume_total: 10000,
          peso_liquido: 8500,
          tara: 1200,
          lacres: 'L-001/L-002',
          gps: '-23.5505,-46.6333',
          menor_teste: '2027-06',
        },
      ],
      {
        loteEntrada: 'LOT-2026-01',
        densidadePadrao: '0,85',
        densidadeTabelada: true,
      }
    );

    const { entrada, envases } = db.registrarAtomico({
      entradaPayload: {
        origem: 'MATERIA_PRIMA',
        tipo_recebimento: 'GRANEL',
        produto_nome: 'Solvente Industrial X',
        lote: 'LOT-2026-01',
        saldo_inicial: 8500,
        saldo_embalado: 8500,
      },
      destinos,
    });

    assert.equal(db.estoqueProdutos.length, 1);
    assert.equal(db.envaseSolvente.length, 1);
    assert.equal(envases[0].id_entrada, entrada.id);
    assert.equal(envases[0].n_barril, 'B-01');
    assert.equal(envases[0].n_placa, 'TK-101');
    assert.equal(envases[0].volume, 10000);
    assert.equal(envases[0].densidade, 0.85);
    assert.equal(envases[0].densidade_tabelada, true);
    assert.equal(envases[0].massa, 8500);
    assert.equal(envases[0].tara, 1200);
    assert.equal(envases[0].lacres, 'L-001/L-002');
    assert.equal(envases[0].gps, '-23.5505,-46.6333');
    assert.equal(envases[0].menor_teste, '2027-06');
  });

  it('Cenário 2 — Matéria-prima de origem GRANEL com três destinos distintos', () => {
    const db = createInMemoryDb();
    const destinos = buildEnvaseSolventeRows(
      [
        {
          placa: 'ABC-1234',
          barril: 'BARRIL-01',
          lote: 'LOT-A',
          volume_total: 4000,
          peso_liquido: 3400,
          tara: 500,
          lacres: 'LC-01',
          gps: 'GPS-01',
          menor_teste: '2027-01',
        },
        {
          placa: 'DEF-5678',
          barril: 'BARRIL-02',
          lote: 'LOT-A',
          volume_total: 3500,
          peso_liquido: 2975,
          tara: 480,
          lacres: 'LC-02',
          gps: 'GPS-02',
          menor_teste: '2027-02',
        },
        {
          placa: 'GHI-9012',
          barril: 'BARRIL-03',
          lote: 'LOT-A',
          volume_total: 2500,
          peso_liquido: 2125,
          tara: 470,
          lacres: 'LC-03',
          gps: 'GPS-03',
          menor_teste: '2027-03',
        },
      ],
      {
        loteEntrada: 'LOT-A',
        densidadePadrao: 0.85,
        densidadeTabelada: false,
      }
    );

    const { entrada, envases } = db.registrarAtomico({
      entradaPayload: {
        origem: 'MATERIA_PRIMA',
        tipo_recebimento: 'GRANEL',
        produto_nome: 'Solvente Industrial Y',
        lote: 'LOT-A',
        saldo_inicial: 8500,
        saldo_embalado: 8500,
      },
      destinos,
    });

    assert.equal(db.estoqueProdutos.length, 1);
    assert.equal(db.envaseSolvente.length, 3);

    // Todos apontam para o MESMO id_entrada, com IDs individuais distintos
    const uniqueIds = new Set(envases.map((e) => e.id));
    assert.equal(uniqueIds.size, 3);
    for (const e of envases) {
      assert.equal(e.id_entrada, entrada.id);
    }

    // Dados individuais preservados por tanque (não sobrescritos por dados gerais)
    assert.deepEqual(
      envases.map((e) => ({
        n_barril: e.n_barril,
        n_placa: e.n_placa,
        volume: e.volume,
        massa: e.massa,
        tara: e.tara,
        lacres: e.lacres,
      })),
      [
        { n_barril: 'BARRIL-01', n_placa: 'ABC-1234', volume: 4000, massa: 3400, tara: 500, lacres: 'LC-01' },
        { n_barril: 'BARRIL-02', n_placa: 'DEF-5678', volume: 3500, massa: 2975, tara: 480, lacres: 'LC-02' },
        { n_barril: 'BARRIL-03', n_placa: 'GHI-9012', volume: 2500, massa: 2125, tara: 470, lacres: 'LC-03' },
      ]
    );
  });

  it('Cenário 3 — Produto que NÃO é MP de origem GRANEL não ativa o novo fluxo', () => {
    // Produto acabado a granel
    assert.equal(
      isMateriaPrimaGranel({
        isMateriaPrima: true,
        produtoAcabado: true,
        origemTipo: 'granel',
        tipo: 'granel_transbordo',
      }),
      false
    );

    // Armazenagem a granel (não é MP)
    assert.equal(
      isMateriaPrimaGranel({
        isMateriaPrima: false,
        origem: 'ARMAZENAGEM',
        origemTipo: 'granel',
        tipo: 'granel_transbordo',
      }),
      false
    );

    // MP com origem tanka / vasilhame / embalado
    for (const origemTipo of ['tanka', 'vasilhame', 'embalado']) {
      assert.equal(
        isMateriaPrimaGranel({
          isMateriaPrima: true,
          origemTipo,
          tipo: 'transbordo',
        }),
        false
      );
    }
  });

  it('Cenário 4 — Validação pendente: identifica corretamente entrada MP GRANEL para consulta em 01_envase_solvente', () => {
    const db = createInMemoryDb();
    const { entrada } = db.registrarAtomico({
      entradaPayload: {
        origem: 'MATERIA_PRIMA',
        tipo_recebimento: 'GRANEL',
        produto_nome: 'Solvente Pendente',
        lote: 'LOT-PEND',
        saldo_inicial: 5000,
        saldo_embalado: 5000,
        validacao: VALIDACAO_STATUS.PENDENTE,
      },
      destinos: [mapDestinoToEnvaseSolventeRow({ barril: 'B-99', volume_total: 5800 })],
    });

    assert.equal(isValidacaoPendente(entrada), true);
    assert.equal(isValidacaoAprovada(entrada), false);

    const vm = presentEstoqueAsValidacao(entrada);
    assert.equal(isValidacaoMpGranel(vm), true);
    assert.equal(vm._recordId, String(entrada.id));
  });

  it('Cenário 5 — Após validar: entrada liberada sem duplicar registros em 01_estoque_produtos ou 01_envase_solvente', () => {
    const db = createInMemoryDb();
    const { entrada } = db.registrarAtomico({
      entradaPayload: {
        origem: 'MATERIA_PRIMA',
        tipo_recebimento: 'GRANEL',
        produto_nome: 'Solvente Validado',
        lote: 'LOT-VAL',
        saldo_inicial: 9000,
        saldo_embalado: 9000,
        validacao: VALIDACAO_STATUS.PENDENTE,
      },
      destinos: buildEnvaseSolventeRows(
        [
          { barril: 'B-1', volume_total: 5000, peso_liquido: 4500 },
          { barril: 'B-2', volume_total: 5000, peso_liquido: 4500 },
        ],
        { loteEntrada: 'LOT-VAL', densidadePadrao: 0.9 }
      ),
    });

    const aprovada = db.aprovarEntrada(entrada.id);
    assert.equal(isValidacaoAprovada(aprovada), true);
    assert.equal(db.estoqueProdutos.length, 1);
    assert.equal(db.envaseSolvente.length, 2);
    assert.equal(aprovada.saldo_inicial, 9000);
    assert.equal(aprovada.saldo_embalado, 9000);
    assert.equal(
      db.envaseSolvente.every((r) => r.id_entrada === aprovada.id),
      true
    );
  });

  it('Cenário 6 — Falha durante gravação de destino: rollback total sem entrada parcial ou órfã', () => {
    const db = createInMemoryDb();
    const destinos = buildEnvaseSolventeRows(
      [
        { barril: 'B-1', volume_total: 3000 },
        { barril: 'B-2', volume_total: 3000 },
        { barril: 'B-3', volume_total: 3000 },
      ],
      { loteEntrada: 'LOT-ERR' }
    );

    assert.throws(
      () =>
        db.registrarAtomico({
          entradaPayload: {
            origem: 'MATERIA_PRIMA',
            tipo_recebimento: 'GRANEL',
            produto_nome: 'Solvente Falha',
            saldo_inicial: 9000,
          },
          destinos,
          failAtDestinoIndex: 1,
        }),
      /SIMULATED_DB_ERROR/
    );

    assert.equal(db.estoqueProdutos.length, 0);
    assert.equal(db.envaseSolvente.length, 0);
  });

  it('Cenário 7 — Entradas antigas sem registros em 01_envase_solvente: compatibilidade preservada', () => {
    const historicaMpGranel = presentEstoqueAsValidacao({
      id: 42,
      id_entrada: 'E42',
      origem: 'MATERIA_PRIMA',
      tipo_recebimento: 'GRANEL',
      produto_nome: 'Solvente Histórico',
      lote: 'LOT-OLD',
      saldo_inicial: 4000,
      validacao: VALIDACAO_STATUS.VALIDADO,
    });
    assert.equal(isValidacaoMpGranel(historicaMpGranel), true);

    const historicaArmazenagem = presentEstoqueAsValidacao({
      id: 43,
      id_entrada: 'E43',
      origem: 'ARMAZENAGEM',
      tipo_recebimento: 'GRANEL',
      produto_nome: 'Produto Armazenagem',
      lote: 'LOT-ARM',
      saldo_inicial: 4000,
      validacao: VALIDACAO_STATUS.VALIDADO,
    });
    assert.equal(isValidacaoMpGranel(historicaArmazenagem), false);
  });

  it('Autopreenchimento Envase Produção: retorna SEMPRE o último registro de envase do tanque por created_at DESC', () => {
    const rows = [
      {
        id: 'uuid-antigo',
        id_entrada: 1001,
        n_placa: 'TK-500',
        n_barril: 'B-500',
        volume: 8000,
        tara: 1100,
        lacres: 'ANTIGO-01',
        gps: 'GPS-ANTIGO',
        menor_teste: '2026-01-10',
        created_at: '2026-01-10T10:00:00.000Z',
      },
      {
        id: 'uuid-mais-recente',
        id_entrada: 1050,
        n_placa: 'TK-500',
        n_barril: 'B-500',
        volume: 9500,
        tara: 1250,
        lacres: 'NOVO-99',
        gps: 'GPS-NOVO',
        menor_teste: '15/08/2028',
        created_at: '2026-12-10T14:30:00.000Z',
      },
      {
        id: 'uuid-intermediario',
        id_entrada: 1020,
        n_placa: 'TK-500',
        n_barril: 'B-500',
        volume: 8500,
        tara: 1150,
        lacres: 'MEIO-50',
        gps: 'GPS-MEIO',
        menor_teste: '2027-05-01',
        created_at: '2026-06-15T12:00:00.000Z',
      },
      {
        id: 'uuid-outro-tanque',
        id_entrada: 1099,
        n_placa: 'TK-999',
        n_barril: 'B-999',
        volume: 12000,
        tara: 1500,
        lacres: 'OUTRO',
        gps: 'GPS-OUTRO',
        menor_teste: '2029-01-01',
        created_at: '2026-12-11T16:00:00.000Z',
      },
    ];

    const latestByPlaca = pickLatestEnvaseSolventeByTanque(rows, ' tk-500 ');
    assert.equal(latestByPlaca?.id, 'uuid-mais-recente');

    const latestByBarril = pickLatestEnvaseSolventeByTanque(rows, 'b-500');
    assert.equal(latestByBarril?.id, 'uuid-mais-recente');

    const formFields = mapEnvaseSolventeToEnvaseFormFields(latestByPlaca);
    assert.deepEqual(formFields, {
      barril: 'B-500',
      volume: '9500',
      tare: '1250',
      seals: 'NOVO-99',
      gps: 'GPS-NOVO',
      min_test_date: '2028-08-15',
      source: 'envase_solvente',
    });

    assert.equal(pickLatestEnvaseSolventeByTanque(rows, 'INEXISTENTE'), null);
  });
});
