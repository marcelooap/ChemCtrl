/**
 * Fontes Realtime por tela do hub Painel.
 * `tables` → ChemFlow (subscribePainelTable)
 * `entities` → Industrialização (subscribeToTable + invalidate de queryCache)
 */

export const PAINEL_RT = Object.freeze({
  dashboardTransbordo: Object.freeze({
    tables: ['01_transbordos'],
    entities: ['Production'],
  }),

  dashboardLogistica: Object.freeze({
    tables: ['t_agendamentos_carregamento'],
    entities: [],
  }),

  ordemTransbordo: Object.freeze({
    tables: [
      '01_transbordos',
      '01_expedicao',
      '01_vasilhames',
      '01_estoque_produtos',
    ],
    entities: ['RawMaterialStock', 'Container', 'Transfer'],
  }),

  recebimento: Object.freeze({
    tables: [
      '01_vasilhames',
      '01_estoque_produtos',
    ],
    entities: ['RawMaterialStock', 'Container'],
  }),

  estoqueOperacional: Object.freeze({
    tables: [
      '01_transbordos',
      '01_expedicao',
      't_saidas',
      '01_vasilhames',
      't_material_reservas',
    ],
    entities: [
      'RawMaterialStock',
      'Container',
      'Transfer',
      'Production',
    ],
  }),

  reservarMaterial: Object.freeze({
    tables: [
      '01_transbordos',
      '01_expedicao',
      't_saidas',
      '01_vasilhames',
      't_material_reservas',
      '01_estoque_ajuste',
      '01_estoque_produtos',
    ],
    entities: ['Container', 'Production', 'Transfer'],
  }),

  agendamentos: Object.freeze({
    tables: [
      't_agendamentos_carregamento',
      't_saidas',
      '01_vasilhames',
      '01_estoque_produtos',
    ],
    entities: [],
  }),

  carregamentos: Object.freeze({
    tables: [
      't_agendamentos_carregamento',
      't_saidas',
      '01_vasilhames',
      '01_estoque_produtos',
    ],
    entities: [],
  }),

  quitacaoOt: Object.freeze({
    tables: ['01_transbordos', '01_expedicao'],
    entities: ['Production', 'Transfer', 'Container'],
  }),

  faturamentoEmbalados: Object.freeze({
    tables: [
      't_saidas',
      '01_estoque_produtos',
      't_agendamentos_carregamento',
    ],
    entities: [],
  }),

  faturamentoVasilhames: Object.freeze({
    tables: ['t_saidas', '01_vasilhames'],
    entities: [],
  }),
});
