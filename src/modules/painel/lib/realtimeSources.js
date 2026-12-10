/**
 * Fontes Realtime por tela do hub Painel.
 * `tables` → ChemFlow (subscribePainelTable)
 * `entities` → Industrialização (subscribeToTable + invalidate de queryCache)
 */

export const PAINEL_RT = Object.freeze({
  dashboardTransbordo: Object.freeze({
    tables: ['t_transbordos'],
    entities: ['Production'],
  }),

  dashboardLogistica: Object.freeze({
    tables: ['t_agendamentos_carregamento'],
    entities: [],
  }),

  ordemTransbordo: Object.freeze({
    tables: [
      't_transbordos',
      't_vasilhames',
      't_transbordo_validacoes',
      'estoque_produtos',
    ],
    entities: ['RawMaterialStock', 'IndValidacao', 'Container', 'Transfer'],
  }),

  recebimento: Object.freeze({
    tables: [
      't_vasilhames',
      't_transbordo_validacoes',
      'estoque_produtos',
    ],
    entities: ['RawMaterialStock', 'IndValidacao'],
  }),

  estoqueOperacional: Object.freeze({
    tables: [
      't_transbordos',
      't_saidas',
      't_vasilhames',
      't_material_reservas',
      'estoque_produtos',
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
      't_transbordos',
      't_saidas',
      't_vasilhames',
      't_material_reservas',
      't_estoque_ajustes_manuais',
      'estoque_produtos',
    ],
    entities: ['Container', 'Production', 'Transfer'],
  }),

  agendamentos: Object.freeze({
    tables: [
      't_agendamentos_carregamento',
      't_saidas',
      't_vasilhames',
      'estoque_produtos',
    ],
    entities: [],
  }),

  carregamentos: Object.freeze({
    tables: [
      't_agendamentos_carregamento',
      't_saidas',
      't_vasilhames',
      'estoque_produtos',
    ],
    entities: [],
  }),

  quitacaoOt: Object.freeze({
    tables: ['t_transbordos'],
    entities: ['Production', 'Transfer', 'Container'],
  }),

  faturamentoEmbalados: Object.freeze({
    tables: [
      't_saidas',
      'estoque_produtos',
      't_agendamentos_carregamento',
    ],
    entities: [],
  }),

  faturamentoVasilhames: Object.freeze({
    tables: ['t_saidas', 't_vasilhames'],
    entities: [],
  }),
});
