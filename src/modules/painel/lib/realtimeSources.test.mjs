import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PAINEL_RT } from './realtimeSources.js';

describe('PAINEL_RT sources', () => {
  it('define fontes do Dashboard Transbordo e Logística', () => {
    assert.ok(PAINEL_RT.dashboardTransbordo.tables.includes('01_transbordos'));
    assert.ok(PAINEL_RT.dashboardTransbordo.entities.includes('Production'));
    assert.ok(
      PAINEL_RT.dashboardLogistica.tables.includes('t_agendamentos_carregamento')
    );
  });

  it('cobre OT e estoque com fontes Ind + ChemFlow (tabelas centrais 01_*)', () => {
    assert.ok(PAINEL_RT.ordemTransbordo.tables.includes('01_transbordos'));
    assert.ok(PAINEL_RT.ordemTransbordo.tables.includes('01_expedicao'));
    assert.ok(PAINEL_RT.ordemTransbordo.tables.includes('01_estoque_produtos'));
    assert.ok(PAINEL_RT.ordemTransbordo.tables.includes('01_vasilhames'));
    assert.ok(!PAINEL_RT.ordemTransbordo.tables.includes('t_transbordos'));
    assert.ok(!PAINEL_RT.ordemTransbordo.tables.includes('ind_transbordo_ind'));
    assert.ok(!PAINEL_RT.ordemTransbordo.tables.includes('t_transbordo_validacoes'));
    assert.ok(!PAINEL_RT.ordemTransbordo.entities.includes('IndValidacao'));
    assert.ok(PAINEL_RT.quitacaoOt.tables.includes('01_transbordos'));
    assert.ok(PAINEL_RT.quitacaoOt.tables.includes('01_expedicao'));
    assert.ok(PAINEL_RT.estoqueOperacional.tables.includes('t_material_reservas'));
    assert.ok(PAINEL_RT.estoqueOperacional.entities.includes('Container'));
  });

  it('não duplica nomes dentro de cada preset', () => {
    for (const [key, source] of Object.entries(PAINEL_RT)) {
      const tables = source.tables || [];
      const entities = source.entities || [];
      assert.equal(
        tables.length,
        new Set(tables).size,
        `${key}.tables tem duplicatas`
      );
      assert.equal(
        entities.length,
        new Set(entities).size,
        `${key}.entities tem duplicatas`
      );
    }
  });
});
