import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  VALIDACAO_STATUS,
  VALIDACAO_TABELA,
  ORIGEM_OPERACAO,
  DESTINO_OPERACAO,
  normalizeValidacaoStatus,
  isValidacaoPendente,
  isValidacaoAprovada,
  resolveDestinoEValidacao,
  inferDestinoOperacao,
  presentEstoqueAsValidacao,
  presentVasilhameAsValidacao,
  presentExpedicaoAsValidacao,
  omitEstoqueMaterializadoPorTransbordo,
} from './validacaoUnificadaRules.js';
import {
  toDbTransbordoPayload,
  toDbIndContainerPayload,
  normalizeContainerRealtimePayload,
} from './vasilhamesMappers.js';

describe('Validação Unificada — Matriz Obrigatória e Regras de Negócio', () => {
  it('TESTE 1 — Ordem de Transbordo com destino estoque -> 01_estoque_produtos (PENDENTE)', () => {
    const destino = inferDestinoOperacao({
      tipo: 'granel_transbordo',
      origemTipo: 'granel',
      transbordoPayload: { destinos: [{ tipo_embalagem: 'IBC 1000L' }] },
    });
    assert.equal(destino, DESTINO_OPERACAO.ESTOQUE_PRODUTOS);

    const { tabela, validacao } = resolveDestinoEValidacao({
      origemOperacao: ORIGEM_OPERACAO.ORDEM_TRANSBORDO,
      destinoOperacao: destino,
    });
    assert.equal(tabela, VALIDACAO_TABELA.ESTOQUE);
    assert.equal(validacao, VALIDACAO_STATUS.PENDENTE);

    const pendingRow = { id: 101, id_entrada: 'E900', origem: 'ARMAZENAGEM', validacao: 'PENDENTE', saldo_inicial: 1000 };
    assert.equal(isValidacaoPendente(pendingRow), true);
    assert.equal(isValidacaoAprovada(pendingRow), false);

    const vm = presentEstoqueAsValidacao(pendingRow);
    assert.equal(vm._sourceTable, '01_estoque_produtos');
    assert.equal(vm.validacao, 'PENDENTE');
    assert.equal(vm.status, 'pendente');

    const approvedRow = { ...pendingRow, validacao: 'VALIDADO', validado_em: '2026-12-10T15:00:00Z' };
    assert.equal(isValidacaoAprovada(approvedRow), true);
    assert.equal(presentEstoqueAsValidacao(approvedRow).status, 'validado');
  });

  it('TESTE 2 — Ordem de Transbordo com destino tanque/vasilhame -> 01_vasilhames (PENDENTE)', () => {
    const destino = inferDestinoOperacao({
      tipo: 'transbordo',
      origemTipo: 'tanka',
      transbordoPayload: { destinos: [{ tipo_embalagem: 'Vasilhame', placa: 'TK-01' }] },
    });
    assert.equal(destino, DESTINO_OPERACAO.TANQUE_VASILHAME);

    const { tabela, validacao } = resolveDestinoEValidacao({
      origemOperacao: ORIGEM_OPERACAO.ORDEM_TRANSBORDO,
      destinoOperacao: destino,
    });
    assert.equal(tabela, VALIDACAO_TABELA.VASILHAME);
    assert.equal(validacao, VALIDACAO_STATUS.PENDENTE);

    const dbPayload = toDbTransbordoPayload(
      { placa: 'TK-01', volume: 500, status: 'No Pátio', validacao },
      { isCreate: true }
    );
    assert.equal(dbPayload.validacao, 'PENDENTE');
    assert.equal(dbPayload.status, 'No Pátio');
  });

  it('TESTE 3 — Ordem de Produção com destino estoque -> 01_estoque_produtos (PENDENTE)', () => {
    const { tabela, validacao } = resolveDestinoEValidacao({
      origemOperacao: ORIGEM_OPERACAO.ORDEM_PRODUCAO,
      destinoOperacao: DESTINO_OPERACAO.ESTOQUE_PRODUTOS,
    });
    assert.equal(tabela, VALIDACAO_TABELA.ESTOQUE);
    assert.equal(validacao, VALIDACAO_STATUS.PENDENTE);
  });

  it('TESTE 4 — Ordem de Produção com destino vasilhame -> 01_vasilhames (PENDENTE)', () => {
    const { tabela, validacao } = resolveDestinoEValidacao({
      origemOperacao: ORIGEM_OPERACAO.ORDEM_PRODUCAO,
      destinoOperacao: DESTINO_OPERACAO.TANQUE_VASILHAME,
    });
    assert.equal(tabela, VALIDACAO_TABELA.VASILHAME);
    assert.equal(validacao, VALIDACAO_STATUS.PENDENTE);

    const dbPayload = toDbIndContainerPayload(
      { op_number: 'OP-2026-01', product: 'Químico A', volume: 1200, validacao },
      { isCreate: true }
    );
    assert.equal(dbPayload.validacao, 'PENDENTE');
    assert.equal(dbPayload.numero_op, 'OP-2026-01');
    assert.equal(dbPayload.status, 'No Pátio');

    const vm = presentVasilhameAsValidacao({
      id: '11111111-1111-4111-8111-111111111111',
      origem: 'INDUSTRIALIZACAO',
      numero_op: 'OP-2026-01',
      production_id: 'prod-1',
      produto_nome: 'Químico A',
      volume: 1200,
      status: 'No Pátio',
      validacao: 'PENDENTE',
    });
    assert.equal(vm.tipo, 'producao');
    assert.equal(vm.numero_op, 'OP-2026-01');
    assert.equal(vm.validacao, 'PENDENTE');
    assert.equal(vm.status_operacional, 'No Pátio');
  });

  it('TESTE 5 — Estoque MP / Novo Produto -> 01_estoque_produtos (VALIDADO)', () => {
    const { tabela, validacao } = resolveDestinoEValidacao({
      origemOperacao: ORIGEM_OPERACAO.ESTOQUE_MP_DIRETO,
      destinoOperacao: DESTINO_OPERACAO.ESTOQUE_PRODUTOS,
    });
    assert.equal(tabela, VALIDACAO_TABELA.ESTOQUE);
    assert.equal(validacao, VALIDACAO_STATUS.VALIDADO);
  });

  it('TESTE 6 — Entradas / Nova Entrada -> 01_estoque_produtos (VALIDADO)', () => {
    const { tabela, validacao } = resolveDestinoEValidacao({
      origemOperacao: ORIGEM_OPERACAO.ENTRADAS_DIRETO,
      destinoOperacao: DESTINO_OPERACAO.ESTOQUE_PRODUTOS,
    });
    assert.equal(tabela, VALIDACAO_TABELA.ESTOQUE);
    assert.equal(validacao, VALIDACAO_STATUS.VALIDADO);
  });

  it('TESTE 7 & 8 — Expedição Ind -> 01_expedicao (PENDENTE) + padronização estrita', () => {
    const destino = inferDestinoOperacao({ tipo: 'expedicao' });
    assert.equal(destino, DESTINO_OPERACAO.EXPEDICAO);

    const { tabela, validacao } = resolveDestinoEValidacao({
      origemOperacao: ORIGEM_OPERACAO.ORDEM_TRANSBORDO,
      destinoOperacao: destino,
    });
    assert.equal(tabela, VALIDACAO_TABELA.EXPEDICAO);
    assert.equal(validacao, VALIDACAO_STATUS.PENDENTE);

    const vm = presentExpedicaoAsValidacao({
      id: 'exp-1',
      codigo_expedicao: 'EXP001',
      produto_nome: 'Produto PA',
      cliente_nome: 'Cliente X',
      volume_total: 800,
      validacao: 'PENDENTE',
      origens: [{ container_id: 'c1', lot: 'L1', volume_used: 800 }],
      destinos: [{ type: 'Expedição', volume: 800 }],
    });
    assert.equal(vm._sourceTable, '01_expedicao');
    assert.equal(vm.validacao, 'PENDENTE');

    // Padronização estrita: nunca aceita valores fora de PENDENTE / VALIDADO
    assert.equal(normalizeValidacaoStatus('Pendente'), 'PENDENTE');
    assert.equal(normalizeValidacaoStatus('Validado'), 'VALIDADO');
    assert.equal(normalizeValidacaoStatus('APROVADO'), 'VALIDADO');
    assert.equal(normalizeValidacaoStatus('AGUARDANDO', 'PENDENTE'), 'PENDENTE');
  });

  it('TESTE 9 & 10 — Integridade de estoque e vasilhames (PENDENTE isolado do pátio/realtime)', () => {
    const estoque = [
      { id: 1, saldo_final: 500, validacao: 'VALIDADO' },
      { id: 2, saldo_final: 300, validacao: 'PENDENTE' },
    ];
    const saldoDisponivel = estoque
      .filter(isValidacaoAprovada)
      .reduce((s, r) => s + r.saldo_final, 0);
    assert.equal(saldoDisponivel, 500);

    // Realtime de Container Ind deve ignorar INSERT/UPDATE com validacao = 'PENDENTE'
    const rtPending = normalizeContainerRealtimePayload({
      eventType: 'INSERT',
      new: {
        id: '22222222-2222-4222-8222-222222222222',
        origem: 'INDUSTRIALIZACAO',
        status: 'No Pátio',
        validacao: 'PENDENTE',
        volume: 1000,
      },
    });
    assert.equal(rtPending, null);

    // Ao aprovar (VALIDADO), entra normalmente mantendo status operacional independente
    const rtApproved = normalizeContainerRealtimePayload({
      eventType: 'UPDATE',
      new: {
        id: '22222222-2222-4222-8222-222222222222',
        origem: 'INDUSTRIALIZACAO',
        status: 'No Pátio',
        validacao: 'VALIDADO',
        volume: 1000,
      },
    });
    assert.ok(rtApproved);
    assert.equal(rtApproved.new.validacao, 'VALIDADO');
    assert.equal(rtApproved.new.status, 'No Pátio');
  });

  it('esconde a entrada de granel que já está na validação do tanque', () => {
    const entradaId = 'a0cd3cef-1ccf-4c93-901b-c9bac93a98a5';
    const estoque = presentEstoqueAsValidacao({
      id: 1025,
      id_entrada: 'E814',
      legacy_entrada_id: entradaId,
      origem: 'ARMAZENAGEM',
      produto_nome: 'REPCLEAN',
      lote: 'OF-1538-26',
      saldo_inicial: 15000,
      validacao: 'VALIDADO',
      validado_em: '2026-12-10T20:04:45.93584+00:00',
    });
    const tanque = presentVasilhameAsValidacao({
      id: '9d58cdff-47b6-40d6-bf1f-91dca4385104',
      id_registro: 1963,
      origem: 'TRANSBORDO',
      produto_nome: 'REPCLEAN',
      lote: 'OF-1538-26',
      volume: 15000,
      validacao: 'VALIDADO',
      validacao_meta: {
        tipo: 'granel_transbordo',
        entrada_id: entradaId,
        transbordo_payload: { volume_total: 15000 },
      },
    });
    const outra = presentEstoqueAsValidacao({
      id: 1965,
      id_entrada: 'E1965',
      origem: 'ARMAZENAGEM',
      produto_nome: 'PROSOL',
      lote: '3751277',
      saldo_inicial: 4500,
      validacao: 'PENDENTE',
    });

    const visiveis = omitEstoqueMaterializadoPorTransbordo([estoque, tanque, outra]);
    assert.deepEqual(visiveis.map((row) => row.numero), [1963, 1965]);
  });
});
