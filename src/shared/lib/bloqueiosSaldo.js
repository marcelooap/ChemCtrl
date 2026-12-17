/**
 * Domínio e cache de bloqueios granulares de saldo (Embalado, Tanque/Vasilhame e Tanka).
 * Fonte: tabela `t_estoque_bloqueios` (linhas ativas) via RPC `ep_listar_bloqueios_ativos`.
 */

import { callRPC } from '@industrializacao/api/rpcClient';
import {
  roundVolume,
  roundQuantidade,
  parseDensidade,
  roundMass,
} from '@transbordo/lib/format';
import {
  isVasilhameLinkedToEstoque,
  isVasilhameExpedido,
  getEstoqueUnidadeEntrada,
  isUnidadeVolumeEntrada,
  resolveQuantidadeVasilhameParaBaixa,
} from '@transbordo/lib/estoqueSaldo';
import {
  isVasilhameNoPatio,
  seedComposicaoFromVasilhame,
  aggregateComposicaoByLote,
  LOTE_APORTE_ANTERIOR,
} from '@transbordo/lib/vasilhameComposicao';
import { isVasilhameLegadoEmbalado } from '@transbordo/lib/tiposEmbalagem';
import {
  listTankasParaAjuste,
  litrosParaQuantidade,
} from '@transbordo/lib/estoqueAjusteManual';
import { availableTankaLotesMap } from '@transbordo/lib/tankaLoteSaldoGuard';
import { computeTankaSaldo } from '@transbordo/lib/tankaVolume';

export const BLOQUEIOS_CHANGED_EVENT = 'chemctrl:bloqueios-saldo-changed';

export const TIPO_LOCAL_BLOQUEIO = {
  EMBALADO: 'embalado',
  TANQUE: 'tanque',
  TANKA: 'tanka',
  TOTAL: 'total',
};

const CACHE_TTL_MS = 20_000;
const cache = {
  rows: null,
  expiresAt: 0,
  promise: null,
  warnedMissingRpc: false,
};

function normText(v) {
  return String(v || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

function normCodigo(v) {
  return String(v || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

function idsEqual(a, b) {
  if (a == null || b == null || a === '' || b === '') return false;
  return String(a) === String(b);
}

/** Invalida o cache local e notifica outras telas montadas. */
export function invalidateBloqueiosAtivosCache() {
  cache.rows = null;
  cache.expiresAt = 0;
  cache.promise = null;
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(BLOQUEIOS_CHANGED_EVENT));
  }
}

/** Snapshot síncrono em memória (se já carregado). */
export function peekBloqueiosAtivos() {
  return Array.isArray(cache.rows) ? cache.rows : null;
}

/**
 * Carrega todos os bloqueios ativos (`ativo = true`).
 * Fallback seguro para `[]` caso a migration 089 ainda não tenha sido aplicada.
 */
export async function listBloqueiosAtivos({ force = false } = {}) {
  const now = Date.now();
  if (!force && Array.isArray(cache.rows) && now < cache.expiresAt) {
    return cache.rows;
  }
  if (!force && cache.promise) {
    return cache.promise;
  }

  const req = callRPC('ep_listar_bloqueios_ativos', {})
    .then((res) => {
      const rows = Array.isArray(res) ? res : [];
      cache.rows = rows;
      cache.expiresAt = Date.now() + CACHE_TTL_MS;
      return rows;
    })
    .catch((err) => {
      if (!cache.warnedMissingRpc) {
        cache.warnedMissingRpc = true;
        console.warn(
          '[bloqueiosSaldo] ep_listar_bloqueios_ativos indisponível (aplique 089_bloqueio_saldo_granular.sql):',
          err?.message || err
        );
      }
      return Array.isArray(cache.rows) ? cache.rows : [];
    })
    .finally(() => {
      if (cache.promise === req) cache.promise = null;
    });

  cache.promise = req;
  return req;
}

/**
 * Indexa bloqueios ativos para consultas O(1) em Estoque, Vasilhames,
 * Tankagem, Solicitação de Saída, Ordem de Transbordo e Novo Transbordo.
 */
export function indexBloqueiosAtivos(rows = []) {
  const byEstoqueId = new Map();
  const byEstoqueProdutosId = new Map();
  const byVasilhameId = new Map();
  const byTankaId = new Map();
  const byTankaCodigo = new Map();

  const pushMap = (map, key, row) => {
    if (!key) return;
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    list.push(row);
  };

  for (const row of rows || []) {
    if (!row) continue;
    if (row.legacy_estoque_id) {
      pushMap(byEstoqueId, String(row.legacy_estoque_id), row);
    }
    if (row.estoque_produtos_id != null) {
      pushMap(byEstoqueProdutosId, String(row.estoque_produtos_id), row);
    }
    if (row.tipo_local === TIPO_LOCAL_BLOQUEIO.TANQUE && row.vasilhame_id) {
      pushMap(byVasilhameId, String(row.vasilhame_id), row);
    }
    if (row.tipo_local === TIPO_LOCAL_BLOQUEIO.TANKA) {
      if (row.tanka_id) {
        pushMap(byTankaId, String(row.tanka_id), row);
      }
      const cod = normCodigo(row.tanka_codigo);
      if (cod) {
        pushMap(byTankaCodigo, cod, row);
      }
    }
  }

  return {
    rows: Array.isArray(rows) ? rows : [],
    byEstoqueId,
    byEstoqueProdutosId,
    byVasilhameId,
    byTankaId,
    byTankaCodigo,
  };
}

/**
 * Retorna os bloqueios ativos de um item de estoque (Armazenagem) e os
 * totais bloqueados por local (embalado, tanque, tanka) na unidade de entrada.
 */
export function getResumoBloqueioEstoque(index, estoqueItem) {
  const empty = {
    embalado: 0,
    tanque: 0,
    tanka: 0,
    total: 0,
    hasAny: false,
    hasGranular: false,
    hasTotalBlock: Boolean(estoqueItem?.bloqueado),
    items: [],
  };
  if (!estoqueItem) return empty;
  if (!index) return empty;

  const seen = new Set();
  const items = [];
  const collect = (list) => {
    for (const r of list || []) {
      const k = r.id || JSON.stringify(r);
      if (seen.has(k)) continue;
      seen.add(k);
      items.push(r);
    }
  };

  if (estoqueItem.id) {
    collect(index.byEstoqueId.get(String(estoqueItem.id)));
  }
  if (estoqueItem.estoque_produtos_id != null) {
    collect(index.byEstoqueProdutosId.get(String(estoqueItem.estoque_produtos_id)));
  }

  if (items.length === 0) {
    return empty;
  }

  let embalado = 0;
  let tanque = 0;
  let tanka = 0;
  let hasTotalBlock = false;

  for (const b of items) {
    const qtd = Number(b.quantidade) || 0;
    if (b.tipo_local === TIPO_LOCAL_BLOQUEIO.EMBALADO) {
      embalado += qtd;
    } else if (b.tipo_local === TIPO_LOCAL_BLOQUEIO.TANQUE) {
      tanque += qtd;
    } else if (b.tipo_local === TIPO_LOCAL_BLOQUEIO.TANKA) {
      tanka += qtd;
    } else if (b.tipo_local === TIPO_LOCAL_BLOQUEIO.TOTAL) {
      hasTotalBlock = true;
    }
  }

  embalado = roundQuantidade(embalado);
  tanque = roundQuantidade(tanque);
  tanka = roundQuantidade(tanka);

  return {
    embalado,
    tanque,
    tanka,
    total: roundQuantidade(embalado + tanque + tanka),
    hasAny: true,
    hasGranular: items.some((b) => b.tipo_local !== TIPO_LOCAL_BLOQUEIO.TOTAL),
    hasTotalBlock,
    items,
  };
}

/**
 * Saldo de embalado utilizável em saída/reserva: físico − bloqueado no pátio.
 * Bloqueio total (ou lote legado `bloqueado` sem detalhe granular) zera o livre.
 * Sem índice ainda carregado, devolve o físico para não piscar a tela.
 */
export function saldoLivreAposBloqueioEmbalado(index, estoqueItem, saldoFisico) {
  const fisico = roundQuantidade(Math.max(0, Number(saldoFisico) || 0));
  if (!estoqueItem || !index) return fisico;
  const resumo = getResumoBloqueioEstoque(index, estoqueItem);
  if (resumo.hasTotalBlock) return 0;
  const bloqueado = Number(resumo.embalado) || 0;
  if (!(bloqueado > 0)) return fisico;
  return roundQuantidade(Math.max(0, fisico - bloqueado));
}

/** Quantidade de embalado indisponível por bloqueio (0 se não houver). */
export function quantidadeBloqueadaEmbalado(index, estoqueItem, saldoFisico) {
  const fisico = roundQuantidade(Math.max(0, Number(saldoFisico) || 0));
  const livre = saldoLivreAposBloqueioEmbalado(index, estoqueItem, fisico);
  return roundQuantidade(Math.max(0, fisico - livre));
}

/**
 * Verifica se um vasilhame/tanque específico está bloqueado.
 * @returns {{ bloqueado: true, items: Array, motivos: Array<string>, motivoTexto: string } | null}
 */
export function getBloqueioVasilhame(index, vasilhameOrId) {
  if (!index || !vasilhameOrId) return null;
  const id = typeof vasilhameOrId === 'object' ? vasilhameOrId.id : vasilhameOrId;
  if (!id) return null;
  const items = index.byVasilhameId.get(String(id));
  if (!items || items.length === 0) return null;
  const motivos = [...new Set(items.map((b) => String(b.motivo || '').trim()).filter(Boolean))];
  return {
    bloqueado: true,
    items,
    motivos,
    motivoTexto: motivos.join(' · '),
  };
}

/**
 * Retorna resumo de saldos bloqueados em uma tanka específica.
 */
export function getBloqueioTanka(index, { tankaId = null, tankaCodigo = '', codigoItku = '' } = {}) {
  const empty = {
    hasBlocked: false,
    totalVolumeL: 0,
    blockedLotes: new Set(),
    items: [],
    motivos: [],
    motivoTexto: '',
  };
  if (!index) return empty;

  const seen = new Set();
  const items = [];
  const collect = (list) => {
    for (const r of list || []) {
      const k = r.id || JSON.stringify(r);
      if (seen.has(k)) continue;
      seen.add(k);
      items.push(r);
    }
  };

  if (tankaId) collect(index.byTankaId.get(String(tankaId)));
  const c1 = normCodigo(tankaCodigo);
  if (c1) collect(index.byTankaCodigo.get(c1));
  const c2 = normCodigo(codigoItku);
  if (c2 && c2 !== c1) collect(index.byTankaCodigo.get(c2));

  if (items.length === 0) return empty;

  let totalVolumeL = 0;
  const blockedLotes = new Set();
  const motivosSet = new Set();

  for (const b of items) {
    const vol = Number(b.volume_l ?? b.quantidade) || 0;
    totalVolumeL += vol;
    const l = normText(b.lote);
    if (l) blockedLotes.add(l);
    const m = String(b.motivo || '').trim();
    if (m) motivosSet.add(m);
  }

  const motivos = [...motivosSet];
  return {
    hasBlocked: true,
    totalVolumeL: roundVolume(totalVolumeL),
    blockedLotes,
    items,
    motivos,
    motivoTexto: motivos.join(' · '),
  };
}

/**
 * Verifica se um lote específico dentro de uma tanka está bloqueado.
 */
export function isTankaLoteBloqueado(
  index,
  {
    tankaId = null,
    tankaCodigo = '',
    codigoItku = '',
    lote = '',
    estoqueId = null,
    estoqueProdutosId = null,
  } = {}
) {
  const info = getBloqueioTanka(index, { tankaId, tankaCodigo, codigoItku });
  if (!info.hasBlocked) return null;

  const loteNorm = normText(lote);
  for (const b of info.items) {
    if (estoqueProdutosId != null && idsEqual(b.estoque_produtos_id, estoqueProdutosId)) {
      return b;
    }
    if (estoqueId != null && idsEqual(b.legacy_estoque_id, estoqueId)) {
      return b;
    }
    if (loteNorm && normText(b.lote) === loteNorm) {
      return b;
    }
  }
  return null;
}

/**
 * Verifica se produto/cliente do vasilhame corresponde ao item de estoque.
 */
function sameProdutoEstoque(v, estoqueItem) {
  if (!v || !estoqueItem) return false;
  if (v.produto_id && estoqueItem.produto_id && idsEqual(v.produto_id, estoqueItem.produto_id)) {
    return true;
  }
  const c1 = normCodigo(v.produto_codigo);
  const c2 = normCodigo(estoqueItem.produto_codigo);
  if (c1 && c2 && c1 === c2) return true;
  const n1 = normText(v.produto_nome);
  const n2 = normText(estoqueItem.produto_nome);
  return Boolean(n1 && n2 && n1 === n2);
}

/**
 * Lista TODOS os tanques (vasilhames No Pátio) que contenham qualquer quantidade
 * (> 0) deste lote/estoque — inclusive quando há mistura de lotes
 * (ex: 4999 L lote bom + 1 L lote ruim).
 */
export function listTanquesParaBloqueio(
  estoqueItem,
  { vasilhames = [], transbordos = [], bloqueiosIndex = null } = {}
) {
  if (!estoqueItem?.id) return [];

  const loteAlvo = normText(estoqueItem.lote || estoqueItem.lotes?.[0]?.lote || '');
  const unidade = getEstoqueUnidadeEntrada(estoqueItem);
  const isVol = isUnidadeVolumeEntrada(unidade);
  const densEstoque = parseDensidade(estoqueItem.densidade);
  const rows = [];

  for (const v of vasilhames || []) {
    if (!v?.id) continue;
    if (isVasilhameExpedido(v)) continue;
    if (!isVasilhameNoPatio(v)) continue;
    if ((v.tipo || '') === 'Tankagem') continue;
    if (isVasilhameLegadoEmbalado(v.tipo)) continue;

    const volumeTotal = roundVolume(Number(v.volume) || 0);
    if (volumeTotal <= 0) continue;

    const compRaw = seedComposicaoFromVasilhame(v);
    const compAgregada = aggregateComposicaoByLote(compRaw).filter(
      (c) => roundVolume(c.quantidade_l || 0) > 0
    );

    // 1) Match direto por composição (estoque_id / entrada_id / lote+produto)
    let volumeLoteComp = 0;
    let matchedByComp = false;
    const sameProd = sameProdutoEstoque(v, estoqueItem);

    for (const c of compRaw) {
      const qL = roundVolume(c.quantidade_l || 0);
      if (qL <= 0) continue;
      const matchId =
        idsEqual(c.estoque_id, estoqueItem.id) ||
        idsEqual(c.entrada_id, estoqueItem.id);
      const matchLote =
        sameProd &&
        loteAlvo &&
        normText(c.lote) === loteAlvo &&
        normText(c.lote) !== normText(LOTE_APORTE_ANTERIOR);
      if (matchId || matchLote) {
        matchedByComp = true;
        volumeLoteComp += qL;
      }
    }
    volumeLoteComp = roundVolume(volumeLoteComp);

    // 2) Match por FIFO / transbordos encadeados (isVasilhameLinkedToEstoque)
    const linked = isVasilhameLinkedToEstoque(v, estoqueItem, {
      transbordos,
      vasilhames,
    });

    // 3) Match por campo direto v.lote (fallback quando composição não tem lote)
    const directLoteMatch =
      sameProd && loteAlvo && normText(v.lote) === loteAlvo;

    if (!matchedByComp && !linked && !directLoteMatch) continue;

    let volumeDesteLote = volumeLoteComp;
    if (!(volumeDesteLote > 0)) {
      try {
        const resolvedQtd = resolveQuantidadeVasilhameParaBaixa(
          estoqueItem,
          v,
          transbordos
        );
        if (Number(resolvedQtd) > 0) {
          if (isVol) {
            volumeDesteLote = roundVolume(resolvedQtd);
          } else {
            const dens = parseDensidade(v.densidade) || densEstoque;
            volumeDesteLote = dens > 0 ? roundVolume(resolvedQtd / dens) : volumeTotal;
          }
        }
      } catch {
        // fallback abaixo
      }
    }
    if (!(volumeDesteLote > 0)) {
      volumeDesteLote = volumeTotal;
    }
    volumeDesteLote = Math.min(volumeTotal, roundVolume(volumeDesteLote));

    const dens = parseDensidade(v.densidade) || densEstoque;
    const qtdDesteLote = isVol
      ? volumeDesteLote
      : dens > 0
        ? roundMass(volumeDesteLote * dens)
        : roundQuantidade(volumeDesteLote);
    const qtdTotalTanque = isVol
      ? volumeTotal
      : dens > 0
        ? roundMass(volumeTotal * dens)
        : roundQuantidade(volumeTotal);

    const lotesDistintos = compAgregada
      .map((c) => String(c.lote || '').trim())
      .filter((l) => l && l !== LOTE_APORTE_ANTERIOR);
    const temMistura =
      lotesDistintos.length > 1 || volumeDesteLote < volumeTotal - 0.5;

    const bloqueioExistente = getBloqueioVasilhame(bloqueiosIndex, v);

    rows.push({
      id: v.id,
      placa: v.placa || '',
      barril: v.barril || '',
      codigo: v.codigo || '',
      tipo: v.tipo || 'Tanque',
      volume_total: volumeTotal,
      volume_lote: volumeDesteLote,
      quantidade_lote: qtdDesteLote,
      quantidade_total: qtdTotalTanque,
      tem_mistura: temMistura,
      lotes_composicao: compAgregada,
      ja_bloqueado: Boolean(bloqueioExistente),
      bloqueio: bloqueioExistente,
      raw: v,
    });
  }

  rows.sort((a, b) =>
    String(a.placa || a.codigo).localeCompare(String(b.placa || b.codigo), 'pt-BR', {
      numeric: true,
    })
  );
  return rows;
}

/**
 * Lista todas as tankas que possuem saldo deste lote/estoque.
 */
export function listTankasParaBloqueio(
  estoqueItem,
  {
    vasilhames = [],
    transbordos = [],
    ajustes = [],
    tankasMaster = [],
    bloqueiosIndex = null,
  } = {}
) {
  if (!estoqueItem?.id) return [];

  const base = listTankasParaAjuste(estoqueItem, {
    vasilhames,
    transbordos,
    ajustes,
    tankasMaster,
  });

  const byKey = new Map();
  for (const t of base) {
    const key = normCodigo(t.tanka_codigo || t.placa) || String(t.tanka_id || t.id);
    if (!key) continue;
    const volLote = roundVolume(Number(t.volume) || 0);
    const volTotal = roundVolume(Number(t.volume_total_tanka ?? t.volume) || volLote);
    const bloqueio = isTankaLoteBloqueado(bloqueiosIndex, {
      tankaId: t.tanka_id,
      tankaCodigo: t.tanka_codigo || t.placa,
      lote: estoqueItem.lote,
      estoqueId: estoqueItem.id,
      estoqueProdutosId: estoqueItem.estoque_produtos_id,
    });
    byKey.set(key, {
      ...t,
      volume_lote: volLote,
      volume_total: volTotal,
      quantidade_lote: Number(t.saldo_atual) || litrosParaQuantidade(volLote, estoqueItem),
      tem_mistura: volTotal > volLote + 0.5,
      ja_bloqueado: Boolean(bloqueio),
      bloqueio,
    });
  }

  // Fallback adicional: varre tankasMaster via availableTankaLotesMap para garantir
  // que mesmo misturas de lotes sem espelho apareçam.
  const loteAlvo = normText(estoqueItem.lote || estoqueItem.lotes?.[0]?.lote || '');
  if (loteAlvo && Array.isArray(tankasMaster) && tankasMaster.length > 0) {
    for (const tm of tankasMaster) {
      const codigo = String(tm?.nome || tm?.tanka || tm?.codigo_itku || '').trim();
      const key = normCodigo(codigo) || (tm?.id ? String(tm.id) : '');
      if (!key || byKey.has(key)) continue;

      const lotesMap = availableTankaLotesMap({
        isotanqueId: tm.id || null,
        tankaCodigo: codigo,
        transbordos,
      });

      let volLote = 0;
      for (const [loteKey, vol] of lotesMap.entries()) {
        if (normText(loteKey) === loteAlvo && Number(vol) > 0) {
          volLote += Number(vol);
        }
      }
      volLote = roundVolume(volLote);
      if (volLote <= 0.0005) continue;

      const volTotal = roundVolume(
        Math.max(
          volLote,
          computeTankaSaldo({
            isotanqueId: tm.id || null,
            tankaCodigo: codigo,
            transbordos,
          })
        )
      );
      const bloqueio = isTankaLoteBloqueado(bloqueiosIndex, {
        tankaId: tm.id,
        tankaCodigo: codigo,
        codigoItku: tm.codigo_itku || '',
        lote: estoqueItem.lote,
        estoqueId: estoqueItem.id,
        estoqueProdutosId: estoqueItem.estoque_produtos_id,
      });

      byKey.set(key, {
        id: tm.id ? `tanka:${tm.id}` : `tanka:${key}`,
        vasilhame_id: null,
        tanka_id: tm.id || null,
        placa: codigo,
        tanka_codigo: codigo,
        codigo: tm.codigo_itku || '',
        tipo: 'Tankagem',
        capacidade: Number(tm.capacidade) || 0,
        volume: volLote,
        volume_lote: volLote,
        volume_total: volTotal,
        volume_total_tanka: volTotal,
        quantidade_lote: litrosParaQuantidade(volLote, estoqueItem),
        saldo_atual: litrosParaQuantidade(volLote, estoqueItem),
        tem_mistura: volTotal > volLote + 0.5,
        ja_bloqueado: Boolean(bloqueio),
        bloqueio,
        raw: null,
      });
    }
  }

  return [...byKey.values()].sort((a, b) =>
    String(a.tanka_codigo || a.placa).localeCompare(
      String(b.tanka_codigo || b.placa),
      'pt-BR',
      { numeric: true }
    )
  );
}
