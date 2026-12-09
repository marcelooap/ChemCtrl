/**
 * Fontes Realtime por tela do hub Painel.
 * `tables` → ChemFlow (subscribePainelTable)
 * `entities` → Industrialização (subscribeToTable + invalidate de queryCache)
 */

export const PAINEL_RT = Object.freeze({
  dashboardTransbordo: Object.freeze({
    tables: ['t_transbordos', '01_cadastro_produtos'],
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
      't_clientes',
      '01_cadastro_tanka',
      '01_cadastro_produtos',
      'estoque_produtos',
    ],
    entities: ['RawMaterialStock', 'Recipe', 'IndValidacao', 'Container', 'Transfer'],
  }),

  recebimento: Object.freeze({
    tables: [
      't_clientes',
      't_vasilhames',
      't_transbordo_validacoes',
      '01_cadastro_produtos',
      'estoque_produtos',
    ],
    entities: ['RawMaterialStock', 'Recipe', 'IndValidacao'],
  }),

  estoqueOperacional: Object.freeze({
    tables: [
      't_transbordos',
      't_saidas',
      't_vasilhames',
      't_clientes',
      't_material_reservas',
      '01_cadastro_tanka',
      'estoque_produtos',
    ],
    entities: [
      'RawMaterialStock',
      'Container',
      'Transfer',
      'Production',
      'Recipe',
    ],
  }),

  reservarMaterial: Object.freeze({
    tables: [
      't_transbordos',
      't_saidas',
      't_vasilhames',
      't_clientes',
      't_material_reservas',
      't_estoque_ajustes_manuais',
      'estoque_produtos',
    ],
    entities: ['Container', 'Production', 'Recipe', 'Transfer'],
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
    tables: ['t_transbordos', '01_cadastro_produtos'],
    entities: ['Production', 'Transfer', 'Container', 'Recipe'],
  }),

  faturamentoEmbalados: Object.freeze({
    tables: [
      't_saidas',
      't_clientes',
      '01_cadastro_produtos',
      'estoque_produtos',
      't_agendamentos_carregamento',
    ],
    entities: [],
  }),

  faturamentoVasilhames: Object.freeze({
    tables: ['t_saidas', 't_vasilhames', 't_clientes'],
    entities: [],
  }),
});
