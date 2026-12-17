import {
  getEstoqueSaldoEntrada,
  getEstoqueUnidadeEntrada,
  hydrateEstoqueFiscal,
} from '@transbordo/lib/estoqueSaldo';
import { formatEstoqueCodigo } from '@transbordo/lib/estoqueCodigo';
import { formatMass, formatVolume } from '@transbordo/lib/format';
import { isEstoqueEmbalagemUnitaria } from '@transbordo/lib/transbordoEmbalado';
import { isVasilhameReservaChave } from '@painel/lib/vasilhameReservas';
import {
  sumBloqueioPendenteChave,
  rpcCriarMaterialReserva,
  rpcAtualizarMaterialReserva,
  reservaMatchesChave,
} from '@painel/lib/saidaReservas';
import { sameClienteRecord } from '@transbordo/lib/saidaOrigem';
import { entities } from '@transbordo/services/entities';
import {
  getResumoBloqueioEstoque,
  quantidadeBloqueadaEmbalado,
} from '@shared/lib/bloqueiosSaldo';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Normaliza texto para chave estável de agregação. */
function norm(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase();
}

/** Aceita apenas UUID válido para colunas uuid do ChemFlow; caso contrário null. */
function toUuidOrNull(value) {
  if (value == null || value === '') return null;
  const s = String(value).trim();
  return UUID_RE.test(s) ? s : null;
}

/** ID do usuário da plataforma ChemCtrl (pode ser ObjectId / string). */
function toUserIdText(value) {
  if (value == null || value === '') return null;
  return String(value).trim() || null;
}

/**
 * Chave de agregação comercial: cliente + produto + lote + unidade.
 * Garante que lotes iguais do mesmo produto/cliente/unidade somem em uma linha.
 */
export function buildReservaChave({
  clienteId,
  clienteNome,
  produtoCodigo,
  lote,
  unidade,
}) {
  const cliente = clienteId || norm(clienteNome) || '';
  return [cliente, norm(produtoCodigo), norm(lote), String(unidade || 'kg').trim()].join(
    '||'
  );
}

export function chaveFromEstoqueRow(estoqueItem) {
  return buildReservaChave({
    clienteId: estoqueItem?.cliente_id,
    clienteNome: estoqueItem?.cliente_nome,
    produtoCodigo: estoqueItem?.produto_codigo,
    lote: estoqueItem?.lote,
    unidade: getEstoqueUnidadeEntrada(estoqueItem),
  });
}

export function isVolumeUnit(unidade) {
  const u = String(unidade || 'kg').toLowerCase();
  return u === 'l' || u === 'lt' || u === 'litro' || u === 'litros' || u === 'gal';
}

export function formatQty(value, unidade) {
  if (isVolumeUnit(unidade)) return formatVolume(value, { empty: '—' });
  return formatMass(value, { empty: '—' });
}

/**
 * Agrega estoque do Transbordo por lote (cliente + produto + lote + unidade).
 * @param {Array} estoqueRows - registros já com saldo_atual recalculado
 * @param {Array} reservas - registros de t_material_reservas
 * @param {Array} saidas - saídas usadas no bloqueio de saída sem reserva pendente
 */
export function aggregateEstoqueByLote(
  estoqueRows = [],
  reservas = [],
  saidas = [],
  bloqueiosIndex = null
) {
  const map = new Map();

  for (const raw of estoqueRows) {
    if (!raw || isEstoqueEmbalagemUnitaria(raw)) continue;

    const item = hydrateEstoqueFiscal(raw);
    const saldo = getEstoqueSaldoEntrada(item);
    const unidade = getEstoqueUnidadeEntrada(item) || 'kg';
    const lote = String(item.lote || '').trim() || '—';
    const codigo = String(item.produto_codigo || '').trim() || '—';
    const produto = String(item.produto_nome || '').trim() || '—';
    const clienteNome = String(item.cliente_nome || '').trim() || '—';
    const chave = buildReservaChave({
      clienteId: item.cliente_id,
      clienteNome: item.cliente_nome,
      produtoCodigo: item.produto_codigo,
      lote: item.lote,
      unidade,
    });

    const entradaCodigo = String(item.entrada_codigo ?? '').trim();
    const codigoEstoque = Number(item.codigo_estoque);
    const dataRecebimento = item.data || item.created_at || item.created_date || null;
    const dataFabricacao = item.data_fabricacao || null;
    const dataValidade = item.data_validade || null;

    const bloqueadoLinha = quantidadeBloqueadaEmbalado(
      bloqueiosIndex,
      item,
      saldo
    );
    const motivosLinha = motivosBloqueioEmbalado(
      bloqueiosIndex,
      item,
      bloqueadoLinha
    );

    const prev = map.get(chave);
    if (prev) {
      prev.saldoAtual += saldo;
      prev.saldoBloqueadoLote += bloqueadoLinha;
      mergeMotivos(prev, motivosLinha);
      prev.estoqueIds.push(item.id);
      if (entradaCodigo && !prev.entradaCodigos.includes(entradaCodigo)) {
        prev.entradaCodigos.push(entradaCodigo);
      }
      if (
        Number.isFinite(codigoEstoque) &&
        codigoEstoque > 0 &&
        !prev.estoqueCodigos.includes(codigoEstoque)
      ) {
        prev.estoqueCodigos.push(codigoEstoque);
      }
      if (!prev.produtoId && item.produto_id) prev.produtoId = item.produto_id;
      if (!prev.clienteId && item.cliente_id) prev.clienteId = item.cliente_id;
      if (prev.lote === '—' && lote !== '—') prev.lote = lote;
      if (!prev.dataRecebimento && dataRecebimento) prev.dataRecebimento = dataRecebimento;
      if (!prev.dataFabricacao && dataFabricacao) prev.dataFabricacao = dataFabricacao;
      if (!prev.dataValidade && dataValidade) prev.dataValidade = dataValidade;
    } else {
      map.set(chave, {
        id: chave,
        chave,
        clienteId: item.cliente_id || null,
        clienteNome,
        produtoId: item.produto_id || null,
        codigo,
        produto,
        lote,
        unidade,
        saldoAtual: saldo,
        saldoBloqueadoLote: bloqueadoLinha,
        bloqueioMotivos: [...motivosLinha],
        estoqueIds: item.id ? [item.id] : [],
        entradaCodigos: entradaCodigo ? [entradaCodigo] : [],
        estoqueCodigos:
          Number.isFinite(codigoEstoque) && codigoEstoque > 0 ? [codigoEstoque] : [],
        densidade: item.densidade || item.lotes?.[0]?.densidade || null,
        dataRecebimento,
        dataFabricacao,
        dataValidade,
      });
    }
  }

  const reservadoByChave = new Map();
  for (const r of reservas || []) {
    if (!r || r.status !== 'ativa') continue;
    const chave = r.chave;
    if (!chave || isVasilhameReservaChave(chave)) continue;
    reservadoByChave.set(
      chave,
      (reservadoByChave.get(chave) || 0) + (Number(r.quantidade) || 0)
    );
  }

  // Inclui chaves que só têm reserva (estoque zerado)
  for (const [chave] of reservadoByChave) {
    if (map.has(chave)) continue;
    const sample = (reservas || []).find((r) => r.chave === chave);
    if (!sample) continue;
    // Já creditada em linha de estoque com UUID/nome de cliente duplicado?
    const covered = [...map.values()].some((row) =>
      reservaMatchesChave(sample, row.chave, {
        clienteId: row.clienteId,
        clienteNome: row.clienteNome,
        produtoId: row.produtoId,
        produtoCodigo: row.codigo,
        produtoNome: row.produto,
        lote: row.lote,
        unidade: row.unidade,
      })
    );
    if (covered) continue;
    map.set(chave, {
      id: chave,
      chave,
      clienteId: sample.cliente_id || null,
      clienteNome: sample.cliente_nome || '—',
      produtoId: sample.produto_id || null,
      codigo: sample.produto_codigo || '—',
      produto: sample.produto_nome || '—',
      lote: sample.lote || '—',
      unidade: sample.unidade_medida || 'kg',
      saldoAtual: 0,
      saldoBloqueadoLote: 0,
      bloqueioMotivos: [],
      estoqueIds: [],
      entradaCodigos: [],
      estoqueCodigos: [],
      densidade: null,
      dataRecebimento: null,
      dataFabricacao: null,
      dataValidade: null,
    });
  }

  return [...map.values()]
    .map((row) => {
      const matchCtx = {
        clienteId: row.clienteId,
        clienteNome: row.clienteNome,
        produtoId: row.produtoId,
        produtoCodigo: row.codigo,
        produtoNome: row.produto,
        lote: row.lote,
        unidade: row.unidade,
      };
      const saldoReservado = Math.round(
        (reservas || []).reduce((sum, r) => {
          if (!r || r.status !== 'ativa') return sum;
          if (!reservaMatchesChave(r, row.chave, matchCtx)) return sum;
          return sum + (Number(r.quantidade) || 0);
        }, 0)
      );
      const saldoAtual = Math.round(row.saldoAtual || 0);
      const saldoBloqueadoLote = Math.round(row.saldoBloqueadoLote || 0);
      const bloqueioPendente = sumBloqueioPendenteChave(
        saidas,
        row.chave,
        {
          clienteId: row.clienteId,
          clienteNome: row.clienteNome,
        }
      );
      const saldoFinal = Math.max(
        0,
        saldoAtual - saldoReservado - bloqueioPendente - saldoBloqueadoLote
      );
      const entradaCodigos = [...(row.entradaCodigos || [])].sort((a, b) =>
        String(a).localeCompare(String(b), 'pt-BR', { numeric: true })
      );
      const entradaDisplay =
        entradaCodigos.length === 0
          ? '—'
          : entradaCodigos.length === 1
            ? entradaCodigos[0]
            : entradaCodigos.join(', ');
      const estoqueCodigos = [...(row.estoqueCodigos || [])].sort((a, b) => a - b);
      const estoqueDisplay =
        estoqueCodigos.length === 0
          ? '—'
          : estoqueCodigos.map((codigo) => formatEstoqueCodigo(codigo)).join(', ');
      return {
        ...row,
        entradaCodigos,
        entradaDisplay,
        estoqueCodigos,
        estoqueDisplay,
        saldoAtual,
        saldoReservado,
        saldoFinal,
        bloqueioPendente,
        saldoBloqueadoLote,
        bloqueioMotivos: [...(row.bloqueioMotivos || [])],
      };
    })
    .filter((row) => row.saldoAtual > 0 || row.saldoReservado > 0)
    .sort((a, b) => {
      const byCliente = String(a.clienteNome).localeCompare(String(b.clienteNome), 'pt-BR');
      if (byCliente !== 0) return byCliente;
      const byCod = String(a.codigo).localeCompare(String(b.codigo), 'pt-BR', {
        numeric: true,
      });
      if (byCod !== 0) return byCod;
      return String(a.lote).localeCompare(String(b.lote), 'pt-BR', { numeric: true });
    });
}

export function sumReservasAtivas(reservas = [], chave, matchCtx = {}) {
  return (reservas || [])
    .filter((r) => r.status === 'ativa' && reservaMatchesChave(r, chave, matchCtx))
    .reduce((s, r) => s + (Number(r.quantidade) || 0), 0);
}

/**
 * Chave comercial sem lote: cliente + produto + unidade.
 * Usada para consolidar reservas na visão agregada de Estoque Envio.
 */
export function buildReservaChaveSemLote({
  clienteId,
  clienteNome,
  produtoCodigo,
  unidade,
}) {
  const cliente = clienteId || norm(clienteNome) || '';
  return [cliente, norm(produtoCodigo), String(unidade || 'kg').trim()].join('||');
}

/**
 * Soma reservas ativas de um produto/cliente/unidade (todos os lotes).
 * Diferencia pelo nome/descrição do produto quando informado (ex.: Bombona vs IBC).
 * Aceita match de cliente por cliente_id ou, na ausência, por nome normalizado.
 */
export function sumReservadoForProdutoCliente(
  reservas = [],
  { clienteId, clienteNome, produtoCodigo, produtoNome, unidade } = {}
) {
  const cod = norm(produtoCodigo);
  const nome = produtoNome != null ? norm(produtoNome) : '';
  const uni = String(unidade || 'kg').trim();

  return (reservas || []).reduce((sum, r) => {
    if (!r || r.status !== 'ativa') return sum;
    if (isVasilhameReservaChave(r.chave)) return sum;
    if (norm(r.produto_codigo) !== cod) return sum;
    if (String(r.unidade_medida || 'kg').trim() !== uni) return sum;

    // Quando o nome é critério de identidade, não mistura descrições distintas
    if (nome) {
      const rNome = norm(r.produto_nome);
      if (rNome !== nome) return sum;
    }

    // Id OU nome (clientes duplicados com UUIDs distintos).
    if (!sameClienteRecord(r, clienteId || null, clienteNome || '')) return sum;
    return sum + (Number(r.quantidade) || 0);
  }, 0);
}

export function listReservasForChave(reservas = [], chave, matchCtx = {}) {
  return (reservas || [])
    .filter((r) => reservaMatchesChave(r, chave, matchCtx))
    .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
}

function normalizeSolicitante(value) {
  const name = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!name) return null;
  return name.slice(0, 120);
}

function reservaActor(user) {
  return {
    usuarioId: toUserIdText(user?.id),
    usuarioNome: user?.nome || user?.full_name || user?.username || user?.email || '—',
  };
}

function sumAtivas(reservas = []) {
  return (reservas || [])
    .filter((r) => r?.status === 'ativa')
    .reduce((s, r) => s + (Number(r.quantidade) || 0), 0);
}

/** Motivos do bloqueio de embalado que reduz o saldo reservável do lote. */
function motivosBloqueioEmbalado(bloqueiosIndex, estoqueItem, quantidadeBloqueada) {
  if (!(Number(quantidadeBloqueada) > 0)) return [];
  const motivos = [];
  const push = (value) => {
    const text = String(value || '').trim();
    if (text && !motivos.includes(text)) motivos.push(text);
  };

  const resumo = getResumoBloqueioEstoque(bloqueiosIndex, estoqueItem);
  for (const item of resumo.items || []) {
    if (item?.tipo_local === 'tanque' || item?.tipo_local === 'tanka') continue;
    push(item?.motivo);
  }
  if (motivos.length === 0) push(estoqueItem?.bloqueio_motivo);
  return motivos;
}

function mergeMotivos(target, motivos) {
  if (!Array.isArray(target.bloqueioMotivos)) target.bloqueioMotivos = [];
  for (const motivo of motivos || []) {
    if (!target.bloqueioMotivos.includes(motivo)) target.bloqueioMotivos.push(motivo);
  }
}

function assertWithinStock(total, saldoAtual, unidade) {
  const reserved = Math.round(total);
  const stock = Math.round(saldoAtual);
  if (reserved > stock) {
    throw new Error(
      `Quantidade reservada (${reserved}) não pode exceder o saldo disponível para reserva (${stock} ${unidade}).`
    );
  }
}

/**
 * Inclui uma reserva ativa para o solicitante informado.
 * Não altera as demais reservas do mesmo produto/lote.
 */
export async function createMaterialReserva({ row, quantidade, solicitante, user }) {
  if (!row?.chave) throw new Error('Linha de estoque inválida.');

  const qtd = Math.round(Number(quantidade) || 0);
  if (qtd <= 0) throw new Error('Informe uma quantidade maior que zero.');

  const solicitanteNome = normalizeSolicitante(solicitante);
  if (!solicitanteNome) throw new Error('Informe o solicitante da reserva.');

  const all = await entities.materialReservas.filter({ chave: row.chave });
  const saldoAtual = Math.round(Number(row.saldoAtual) || 0);
  const bloqueio = Math.round(Number(row.bloqueioPendente) || 0);
  const bloqueioLote = Math.round(Number(row.saldoBloqueadoLote) || 0);
  assertWithinStock(
    sumAtivas(all) + qtd,
    saldoAtual - bloqueio - bloqueioLote,
    row.unidade
  );

  const { usuarioId, usuarioNome } = reservaActor(user);
  const criado = await rpcCriarMaterialReserva({
    p_chave: row.chave,
    p_cliente_id: toUuidOrNull(row.clienteId),
    p_cliente_nome: row.clienteNome || null,
    p_produto_id: toUuidOrNull(row.produtoId),
    p_produto_codigo: row.codigo === '—' ? '' : row.codigo,
    p_produto_nome: row.produto === '—' ? null : row.produto,
    p_lote: row.lote === '—' ? '' : row.lote,
    p_unidade: row.unidade || 'kg',
    p_quantidade: qtd,
    p_solicitante: solicitanteNome,
    p_usuario_id: usuarioId,
    p_usuario_nome: usuarioNome,
  });
  if (criado.missing) {
    throw new Error(
      'Execute o script 063_t_assert_saida_reservas_cliente_chave.sql no SQL Editor do ChemFlow para reservar com controle de saldo.'
    );
  }
  return { changed: true };
}

/**
 * Altera quantidade e solicitante de uma reserva ativa.
 * Aumento atualiza o mesmo registro. Redução parcial registra a parcela removida.
 * Quantidade 0 marca a reserva como removida.
 */
export async function updateMaterialReservaQuantidade({
  row,
  reservaId,
  novaQuantidade,
  solicitante,
  user,
}) {
  if (!row?.chave) throw new Error('Linha de estoque inválida.');
  if (!reservaId) throw new Error('Reserva não encontrada.');

  const target = Math.max(0, Math.round(Number(novaQuantidade) || 0));
  const solicitanteNome = normalizeSolicitante(solicitante);
  if (target !== 0 && !solicitanteNome) throw new Error('Informe o solicitante da reserva.');
  const all = await entities.materialReservas.filter({ chave: row.chave });
  const reserva = (all || []).find((r) => r.id === reservaId && r.status === 'ativa');
  if (!reserva) throw new Error('Reserva não encontrada.');

  const atual = Math.round(Number(reserva.quantidade) || 0);
  const sameRequester =
    !!solicitanteNome && String(reserva.solicitante || '').trim() === solicitanteNome;
  if (target === atual && sameRequester) return { changed: false, removed: false };

  if (target !== atual) {
    const outras = (all || [])
      .filter((r) => r.status === 'ativa' && r.id !== reservaId)
      .reduce((s, r) => s + (Number(r.quantidade) || 0), 0);
    const saldoAtual = Math.round(Number(row.saldoAtual) || 0);
    const bloqueio = Math.round(Number(row.bloqueioPendente) || 0);
    const bloqueioLote = Math.round(Number(row.saldoBloqueadoLote) || 0);
    assertWithinStock(
      outras + target,
      saldoAtual - bloqueio - bloqueioLote,
      row.unidade
    );
  }

  const { usuarioId, usuarioNome } = reservaActor(user);
  const ajustada = await rpcAtualizarMaterialReserva({
    p_reserva_id: reservaId,
    p_quantidade: target,
    p_solicitante: solicitanteNome,
    p_usuario_id: usuarioId,
    p_usuario_nome: usuarioNome,
  });
  if (!ajustada.missing) return { changed: true, removed: target === 0 };
  throw new Error(
    'Execute o script 063_t_assert_saida_reservas_cliente_chave.sql no SQL Editor do ChemFlow para ajustar a reserva com controle de saldo.'
  );
}
