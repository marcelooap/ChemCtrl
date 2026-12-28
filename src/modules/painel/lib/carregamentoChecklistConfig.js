/**
 * Checklist de liberação de carregamento — por item da saída.
 * Convencional/Vasilhame: conferência por tanque.
 * Embalado: conferência por produto+lote (linhas iguais unificadas com qtd somada).
 */

import {
  TIPO_CONVENCIONAL,
  TIPO_EMBALADO,
  clienteNomeKey,
  TIPO_IND_RETORNO_MP,
  TIPO_IND_VASILHAME,
  formatSaidaItemLote,
  tipoItemLabel,
  isTanqueVazioItem,
  descricaoCarregamentoGenerico,
  agendamentoSaidaGroupKey,
  aggregateUnitarioSaidaItens,
} from '@transbordo/lib/saidaOrigem';
import {
  formatMass,
  formatVolume,
  parseDensidade,
  roundMass,
  roundVolume,
} from '@transbordo/lib/format';
import { resolveVasilhameLoteDatas } from '@transbordo/lib/vasilhameComposicao';
import {
  calcularDataLimiteTestes,
  resolverTestesPorDestino,
  validadeTesteCheckKey,
} from '@painel/lib/validadeTestesTanque';

export const CHECKLIST_STATUS = {
  PENDENTE: 'pendente',
  EM_CONFERENCIA: 'em_conferencia',
  APROVADO: 'aprovado',
  REPROVADO: 'reprovado',
};

export const CHECKLIST_KIND = {
  CONVENCIONAL: 'convencional',
  EMBALADO: 'embalado',
  TANQUE_VAZIO: 'tanque_vazio',
};

export const VASILHAME_PHOTO_TYPES = [
  'frontal',
  'etiquetas_frontal',
  'placa',
  'testes',
  'lateral',
  'eslinga',
  'outros',
];

/** Resposta de cada verificação individual. */
export const CHECK_ANSWER = {
  APROVADO: 'aprovado',
  REPROVADO: 'reprovado',
  NAO_SE_APLICA: 'nao_se_aplica',
};

/** Checks obrigatórios — Convencional / Vasilhame (por tanque). */
export const CONVENCIONAL_CHECKS = [
  {
    key: 'identificacao_confere',
    section: 'identificacao',
    labelKey: 'painel.comercial.agendamentos.checklist.items.convencional.identificacaoConfere',
  },
  {
    key: 'etiqueta_confere',
    section: 'etiqueta',
    labelKey: 'painel.comercial.agendamentos.checklist.items.convencional.etiquetaConfere',
  },
  {
    key: 'lacres_numeros_conferem',
    section: 'lacres',
    labelKey: 'painel.comercial.agendamentos.checklist.items.convencional.lacresNumeros',
  },
  {
    key: 'tanque_lacrado',
    section: 'lacres',
    labelKey: 'painel.comercial.agendamentos.checklist.items.convencional.tanqueLacrado',
  },
  {
    key: 'estado_bom',
    section: 'estado',
    labelKey: 'painel.comercial.agendamentos.checklist.items.convencional.estadoBom',
  },
  {
    key: 'sem_amassados',
    section: 'estado',
    labelKey: 'painel.comercial.agendamentos.checklist.items.convencional.semAmassados',
  },
  {
    key: 'sem_corrosao',
    section: 'estado',
    labelKey: 'painel.comercial.agendamentos.checklist.items.convencional.semCorrosao',
  },
  {
    key: 'sem_vazamento',
    section: 'estado',
    labelKey: 'painel.comercial.agendamentos.checklist.items.convencional.semVazamento',
  },
  {
    key: 'sem_sujidade',
    section: 'estado',
    labelKey: 'painel.comercial.agendamentos.checklist.items.convencional.semSujidade',
  },
  {
    key: 'cap_valvula',
    section: 'estado',
    labelKey: 'painel.comercial.agendamentos.checklist.items.convencional.capValvula',
  },
];

/** Checks obrigatórios — Embalado. */
export const EMBALADO_CHECKS = [
  {
    key: 'quantidade_confere',
    section: 'quantidade',
    labelKey: 'painel.comercial.agendamentos.checklist.items.embalado.quantidadeConfere',
  },
  {
    key: 'lote_confere',
    section: 'lote',
    labelKey: 'painel.comercial.agendamentos.checklist.items.embalado.loteConfere',
  },
  {
    key: 'embalagens_lacradas',
    section: 'lacracao',
    labelKey: 'painel.comercial.agendamentos.checklist.items.embalado.embalagensLacradas',
  },
  {
    key: 'paletes_ok',
    section: 'paletes',
    labelKey: 'painel.comercial.agendamentos.checklist.items.embalado.paletesOk',
  },
];

export function isTipoConvencionalChecklist(tipo) {
  return tipo === TIPO_CONVENCIONAL || tipo === TIPO_IND_VASILHAME;
}

export function isTipoEmbaladoChecklist(tipo) {
  return tipo === TIPO_EMBALADO || tipo === TIPO_IND_RETORNO_MP;
}

export function checklistKindForTipo(tipo) {
  if (isTipoConvencionalChecklist(tipo)) return CHECKLIST_KIND.CONVENCIONAL;
  if (isTipoEmbaladoChecklist(tipo)) return CHECKLIST_KIND.EMBALADO;
  return CHECKLIST_KIND.EMBALADO;
}

export function checklistKindForLinha(linha) {
  if (isTanqueVazioItem(linha)) return CHECKLIST_KIND.TANQUE_VAZIO;
  return checklistKindForTipo(linha?.tipo);
}

export function checksForKind(kind) {
  if (kind === CHECKLIST_KIND.TANQUE_VAZIO) return [];
  return kind === CHECKLIST_KIND.CONVENCIONAL ? CONVENCIONAL_CHECKS : EMBALADO_CHECKS;
}

/** Verificação automática da validade dos testes do tanque (habilitada por cliente). */
export const VALIDADE_TESTES_CHECK_KEY = 'validade_testes_tanque';
export const VALIDADE_TESTES_SECTION = 'validade_testes';

/** Verificação do Color Cod da eslinga (quando cadastrado no destino). */
export const ESLINGA_COLOR_CHECK_KEY = 'color_cod_eslinga';
export const ESLINGA_COLOR_SECTION = 'color_cod_eslinga';

const VALIDADE_TESTES_CHECK_DEF = Object.freeze({
  key: VALIDADE_TESTES_CHECK_KEY,
  section: VALIDADE_TESTES_SECTION,
  labelKey: 'painel.comercial.agendamentos.checklist.validadeTestes.resultado',
});

const ESLINGA_COLOR_CHECK_DEF = Object.freeze({
  key: ESLINGA_COLOR_CHECK_KEY,
  section: ESLINGA_COLOR_SECTION,
  labelKey: 'painel.comercial.agendamentos.checklist.eslingaColor.resultado',
});

/**
 * Um item de checklist por teste do destino.
 * Conferência antiga (prazo único, sem lista) continua com a verificação única.
 * Destino sem testes cadastrados (não obrigatório) → nenhuma verificação extra.
 */
export function validadeTesteDefs(validade) {
  if (!validade) return [];
  const testes = Array.isArray(validade.testes) ? validade.testes : null;
  if (testes && testes.length > 0) {
    return testes.map((teste) => ({
      key: teste.key || validadeTesteCheckKey(teste.nome),
      section: VALIDADE_TESTES_SECTION,
      label: teste.nome,
    }));
  }
  // Snapshot legado: prazo único sem lista de testes.
  if (validade.dias != null && validade.configurado !== false && !testes) {
    return [VALIDADE_TESTES_CHECK_DEF];
  }
  // Destino fora do cadastro / sem testes obrigatórios: não bloqueia a conferência.
  return [];
}

/**
 * Definições de verificação de um item: snapshot customizado do cliente
 * ou os checks padrão do kind (legado / cliente sem configuração).
 * Quando o item carrega `validade_testes`, cada teste do destino vira uma
 * verificação; com Color Cod cadastrado, segue a da eslinga.
 */
export function checkDefsForItem(item) {
  const base =
    Array.isArray(item?.check_defs) && item.check_defs.length > 0
      ? item.check_defs
      : checksForKind(item?.kind);
  const defs = [...base];
  // Tanque vazio: só as verificações configuradas para esse tipo (sem validade/eslinga).
  if (item?.kind === CHECKLIST_KIND.TANQUE_VAZIO || item?.tanque_vazio) {
    return defs;
  }
  defs.push(...validadeTesteDefs(item?.validade_testes));
  if (item?.validade_testes?.color_cod) defs.push(ESLINGA_COLOR_CHECK_DEF);
  return defs;
}

/** Rótulo traduzível: preferência por label persistido (config por cliente). */
export function checkDefLabel(def, t) {
  if (!def) return '';
  if (def.label) return String(def.label);
  if (def.labelKey && typeof t === 'function') return t(def.labelKey);
  return String(def.key || '');
}

export function emptyChecksMapForDefs(defs = []) {
  const map = {};
  for (const c of defs || []) {
    if (c?.key) map[c.key] = '';
  }
  return map;
}

/** Parseia lacres do envase (texto livre) sem criar novos números. */
export function parseLacresFromEnvase(raw) {
  const text = String(raw || '').trim();
  if (!text) return [];

  // Separa por vírgula, ponto-e-vírgula, quebra de linha, barra ou pipe.
  // Se o trecho ainda tiver vários números separados por espaço, desmembra.
  const parts = text
    .split(/[,;\n|/]+/)
    .flatMap((part) => {
      const trimmed = part.trim();
      if (!trimmed) return [];
      const spaced = trimmed.split(/\s+/).filter(Boolean);
      if (spaced.length > 1 && spaced.every((t) => /^[\w./#-]+$/.test(t))) {
        return spaced;
      }
      return [trimmed];
    });

  return parts.map((part) => {
    const match = part.match(/^(.+?)\s*[:=\-–]\s*(.+)$/);
    if (match) {
      return {
        local: match[1].trim(),
        numero: match[2].trim(),
      };
    }
    return {
      local: '',
      numero: part,
    };
  });
}

function formatQtdItem(item) {
  if (isTipoConvencionalChecklist(item?.tipo)) {
    const vol = item.volume_solicitado ?? item.peso_liquido;
    return vol != null && vol !== '' ? `${formatVolume(vol)} L` : '—';
  }
  const qtd = item.quantidade_solicitada ?? item.quantidade_embalagens;
  const u = String(item.unidade || 'kg').toLowerCase().trim();
  const isVol = u === 'l' || u === 'lt' || u === 'litro' || u === 'litros';
  if (qtd == null || qtd === '') return '—';
  return `${isVol ? formatVolume(qtd) : formatMass(qtd)} ${item.unidade || 'kg'}`;
}

/**
 * Peso líquido exibido no checklist: prioriza o peso atual do tanque
 * (após ajuste de volume) para não ficar com snapshot desatualizado da saída.
 */
export function resolveChecklistPesoLiquido(linha, vasilhame) {
  const vol = roundVolume(linha?.volume_solicitado || 0);
  const tankVol = roundVolume(vasilhame?.volume || 0);
  const tankKg = roundMass(vasilhame?.peso_liquido || 0);

  // Tanque cheio / volume alinhado: peso do vasilhame é a fonte da verdade.
  if (vol > 0 && tankVol > 0 && tankKg > 0 && Math.abs(vol - tankVol) <= 1) {
    return tankKg;
  }

  const dens =
    parseDensidade(vasilhame?.densidade) || parseDensidade(linha?.densidade);
  if (vol > 0 && dens > 0) return roundMass(vol * dens);

  if (vol > 0 && tankVol > 0 && tankKg > 0) {
    return roundMass((tankKg * vol) / tankVol);
  }

  const fromLinha = Number(linha?.peso_liquido);
  if (Number.isFinite(fromLinha) && fromLinha > 0) return fromLinha;
  if (tankKg > 0) return tankKg;
  return linha?.peso_liquido ?? vasilhame?.peso_liquido ?? null;
}

function liveCadastroText(source, keys) {
  if (!source) return '';
  for (const key of keys) {
    const value = String(source[key] ?? '').trim();
    if (value) return value;
  }
  return '';
}

/** Embalagem unitária grava "NN x placa"; o cadastro vivo traz só a placa. */
function preferSnapshotPlacaIfAggregated(livePlaca, snapshotPlaca) {
  const live = String(livePlaca || '').trim();
  const snap = String(snapshotPlaca || '').trim();
  if (!live) return snap;
  if (snap && snap !== live) {
    const withoutQty = snap.replace(/^\d+\s*x\s+/i, '').trim();
    if (withoutQty === live) return snap;
  }
  return live;
}

/**
 * Placa/barril do tanque no checklist.
 * Cadastro vivo (vasilhame do Transbordo ou container da Industrialização)
 * prevalece sobre o snapshot da saída. Tanque vazio usa só o texto digitado.
 */
export function resolveChecklistPlacaBarril(item, vasilhame) {
  if (item?.tanque_vazio || isTanqueVazioItem(item)) {
    return { placa: '', barril: '' };
  }
  const livePlaca = liveCadastroText(vasilhame, ['placa', 'container_number']);
  const snapshotPlaca = String(
    item?.vasilhame_placa || item?.container_number || ''
  ).trim();
  const placa = preferSnapshotPlacaIfAggregated(livePlaca, snapshotPlaca);
  const liveBarril = liveCadastroText(vasilhame, ['barril', 'barril_number']);
  const barril = liveBarril || String(item?.vasilhame_barril || '').trim();
  return { placa, barril };
}

/** Id do container da Industrialização no item (campo novo ou chave `conv:…`). */
export function checklistItemContainerId(item) {
  if (item?.container_id) return String(item.container_id);
  if (item?.vasilhame_id) return '';
  const match = String(item?.item_key || '').match(/^conv:[^:]+:(.+)$/);
  return match ? String(match[1]) : '';
}

/** Mantém o prefixo "Tanque 01" / "Tanque Vazio 01" e atualiza o Nº. */
export function withChecklistTanqueIdentificacao(item, placa, barril) {
  if (!item) return item;
  const next = {
    ...item,
    vasilhame_placa: placa || '',
    vasilhame_barril: barril || '',
  };
  const prefixMatch = String(item.label || '').match(
    /^(Tanque(?: Vazio)? \d+)/
  );
  if (prefixMatch && (placa || barril)) {
    next.label = `${prefixMatch[1]} — Nº ${[placa, barril].filter(Boolean).join(' / ')}`;
  }
  return next;
}

/** Atualiza campos de exibição do item de checklist a partir da linha da saída. */
export function patchChecklistItemFromSaidaLinha(item, linha, vasilhame) {
  if (!item || !linha || item.tanque_vazio) return item;
  const peso_liquido = resolveChecklistPesoLiquido(linha, vasilhame);
  const volume_solicitado =
    linha.volume_solicitado ?? item.volume_solicitado ?? null;
  const { placa, barril } = resolveChecklistPlacaBarril(
    { ...item, ...linha },
    vasilhame
  );
  const lote =
    formatSaidaItemLote(linha, { vasilhame, preferVasilhame: true }) ||
    linha.lote ||
    item.lote ||
    '';
  return withChecklistTanqueIdentificacao(
    {
      ...item,
      quantidade: formatQtdItem({
        ...linha,
        volume_solicitado,
        tipo: linha.tipo || item.tipo,
      }),
      peso_liquido,
      peso_bruto: linha.peso_bruto ?? vasilhame?.peso_bruto ?? item.peso_bruto,
      volume_solicitado,
      lote,
    },
    placa,
    barril
  );
}

function tanqueLabel(item, vasilhame, index) {
  const { placa, barril } = resolveChecklistPlacaBarril(item, vasilhame);
  const num = placa || barril || String(index + 1).padStart(2, '0');
  const prefix = `Tanque ${String(index + 1).padStart(2, '0')}`;
  return placa || barril
    ? `${prefix} — Nº ${[placa, barril].filter(Boolean).join(' / ')}`
    : `${prefix} — Nº ${num}`;
}

/**
 * Chave, no mapa de verificações, do cliente identificado pelo nome.
 * O cadastro pode ter ids duplicados para o mesmo nome; o nome garante o vínculo.
 */
export function checkDefsNomeKey(nome) {
  const key = clienteNomeKey(nome);
  return key ? `nome:${key}` : null;
}

function resolveCustomCheckDefs(defsMap, clienteId, clienteNome) {
  if (!defsMap) return null;
  const nomeKey = checkDefsNomeKey(clienteNome);
  return (
    (clienteId && defsMap.get(clienteId)) ||
    (nomeKey && defsMap.get(nomeKey)) ||
    null
  );
}

/**
 * Testes do tanque para o destino da solicitação.
 * A data mínima de execução é hoje − (validade − prazo de verificação).
 * Sem validade cadastrada, permanece hoje − prazo. Destino fora do cadastro não traz testes.
 */
function buildValidadeTestes(config, destino, hoje) {
  const resolved = resolverTestesPorDestino(config, destino);
  return {
    destino: resolved.destino,
    encontrado: resolved.encontrado,
    color_cod: resolved.color_cod || null,
    testes: resolved.testes.map((teste) => ({
      key: validadeTesteCheckKey(teste.nome),
      nome: teste.nome,
      dias: teste.dias,
      validade: teste.validade ?? null,
      data_limite: calcularDataLimiteTestes(teste.dias, hoje, teste.validade),
    })),
  };
}

/** Prazo e validade iguais aos da conferência já respondida — a data mínima fica congelada. */
function testePrazoConferenciaIgual(prev, teste) {
  if (Number(prev?.dias) !== Number(teste?.dias)) return false;
  const prevValidade = prev?.validade == null || prev.validade === '' ? null : Number(prev.validade);
  const nextValidade = teste?.validade == null || teste.validade === '' ? null : Number(teste.validade);
  return prevValidade === nextValidade;
}

/** Color Cod da eslinga mudou → a verificação da eslinga precisa ser reconferida. */
function isEslingaColorSnapshotVigente(built, saved) {
  return String(built?.color_cod || '') === String(saved?.color_cod || '');
}

/**
 * Monta a lista de itens de conferência a partir das saídas do slot.
 * @param {Map<string, Array>|Record<string, Array>|null} [checkDefsByCliente]
 *   Definições customizadas por cliente_id ou por `checkDefsNomeKey(nome)`.
 *   Ausência / lista vazia → checks padrão do kind.
 * @returns {Array<object>}
 */
export function buildChecklistItemsFromSaidas({
  bookings = [],
  saidas = [],
  vasilhames = [],
  entradas = [],
  transbordos = [],
  containerDatasById = null,
  checkDefsByCliente = null,
  checkDefsTanqueVazioByCliente = null,
  validadeTestesByCliente = null,
} = {}) {
  const hoje = new Date();
  const saidaById = new Map((saidas || []).map((s) => [String(s.id), s]));
  const vasilhameById = new Map((vasilhames || []).map((v) => [String(v.id), v]));
  const estoqueById = new Map((entradas || []).map((e) => [String(e.id), e]));
  const defsMap =
    checkDefsByCliente instanceof Map
      ? checkDefsByCliente
      : checkDefsByCliente && typeof checkDefsByCliente === 'object'
        ? new Map(Object.entries(checkDefsByCliente))
        : null;
  const defsVazioMap =
    checkDefsTanqueVazioByCliente instanceof Map
      ? checkDefsTanqueVazioByCliente
      : checkDefsTanqueVazioByCliente && typeof checkDefsTanqueVazioByCliente === 'object'
        ? new Map(Object.entries(checkDefsTanqueVazioByCliente))
        : null;
  const items = [];
  let convencionalSeq = 0;

  for (const booking of bookings || []) {
    const saida = saidaById.get(String(booking.saida_id));
    if (!saida) continue;
    const linhasRaw = Array.isArray(saida.itens) ? saida.itens : [];
    // Embalado mesmo produto+lote → 1 linha com qtds somadas (igual romaneio/agendamento).
    const linhas = aggregateUnitarioSaidaItens(linhasRaw, {
      vasilhames,
      containersById: containerDatasById,
    });
    const clienteId = String(saida.cliente_id || booking.cliente_id || '').trim() || null;
    const customDefsCheio = resolveCustomCheckDefs(
      defsMap,
      clienteId,
      saida.cliente_nome || booking.cliente_nome
    );
    const customDefsVazio = resolveCustomCheckDefs(
      defsVazioMap,
      clienteId,
      saida.cliente_nome || booking.cliente_nome
    );
    const validadeConfig = resolveCustomCheckDefs(
      validadeTestesByCliente,
      clienteId,
      saida.cliente_nome || booking.cliente_nome
    );

    linhas.forEach((linha, idx) => {
      const kind = checklistKindForLinha(linha);
      const isTanqueVazio = kind === CHECKLIST_KIND.TANQUE_VAZIO;
      const sourceIndexes =
        Array.isArray(linha._sourceIndexes) && linha._sourceIndexes.length > 0
          ? linha._sourceIndexes.map((i) => Number(i))
          : [Number(idx)];
      const primaryIdx = sourceIndexes[0];
      const vasilhame =
        (linha.vasilhame_id && vasilhameById.get(String(linha.vasilhame_id))) ||
        null;
      const estoque =
        (linha.entrada_id && estoqueById.get(String(linha.entrada_id))) ||
        (linha.stock_id && estoqueById.get(String(linha.stock_id))) ||
        null;
      const container =
        (linha.container_id && containerDatasById?.get?.(String(linha.container_id))) ||
        null;
      // Lacres: vasilhame do Transbordo ou container da Industrialização.
      const lacres = isTanqueVazio
        ? []
        : parseLacresFromEnvase(
            vasilhame?.lacres || container?.lacres || linha.lacres || ''
          );
      const isConv = kind === CHECKLIST_KIND.CONVENCIONAL;
      if (isConv) convencionalSeq += 1;

      const embGroupKey =
        !isTanqueVazio && !isConv
          ? linha._aggregateKey || agendamentoSaidaGroupKey(linha, vasilhame)
          : null;
      const itemKey = isTanqueVazio
        ? `vazio:${saida.id}:${linha.item_uid || primaryIdx}`
        : isConv
          ? `conv:${saida.id}:${linha.vasilhame_id || linha.container_id || primaryIdx}`
          : embGroupKey
            ? `emb:${saida.id}:${embGroupKey}`
            : `emb:${saida.id}:${linha.item_uid || linha.entrada_id || linha.stock_id || primaryIdx}:${primaryIdx}`;

      const { lote, data_fabricacao, data_validade } = isTanqueVazio
        ? { lote: '—', data_fabricacao: null, data_validade: null }
        : resolveItemLoteDatas({
            linha,
            vasilhame,
            estoque,
            estoqueById,
            transbordos,
            container,
          });

      // Tanque vazio: só o checklist configurado para esse tipo (sem fallback do cheio).
      // Tanque cheio: custom do cliente ou checks padrão do kind.
      let check_defs = null;
      let checklist_config_missing = false;
      if (isTanqueVazio) {
        const useCustomVazio =
          Array.isArray(customDefsVazio) && customDefsVazio.length > 0;
        if (useCustomVazio) {
          check_defs = customDefsVazio;
        } else {
          check_defs = [];
          checklist_config_missing = true;
        }
      } else {
        const useCustom =
          Array.isArray(customDefsCheio) && customDefsCheio.length > 0;
        check_defs = useCustom ? customDefsCheio : null;
      }

      // Validade dos testes: apenas tanques cheios (convencional/vasilhame).
      const validade_testes =
        isConv && validadeConfig?.ativo
          ? buildValidadeTestes(validadeConfig, saida.destino, hoje)
          : null;
      const defs = checkDefsForItem({
        kind,
        check_defs,
        validade_testes,
        tanque_vazio: isTanqueVazio,
      });

      const identitySource = isTanqueVazio ? null : vasilhame || container;
      const { placa, barril } = resolveChecklistPlacaBarril(
        isTanqueVazio ? { ...linha, tanque_vazio: true } : linha,
        identitySource
      );

      items.push({
        item_key: itemKey,
        saida_id: saida.id,
        saida_codigo: saida.codigo || booking.saida_codigo || '—',
        item_index: primaryIdx,
        source_indexes: sourceIndexes,
        kind,
        tanque_vazio: isTanqueVazio,
        checklist_config_missing,
        tipo: linha.tipo,
        tipo_label: tipoItemLabel(linha),
        label: isTanqueVazio
          ? descricaoCarregamentoGenerico(linha) || 'Carregamento genérico'
          : isConv
            ? tanqueLabel(linha, identitySource, convencionalSeq - 1)
            : `${linha.produto_nome || linha.produto || 'Produto'} · ${saida.codigo || ''}`.trim(),
        produto: isTanqueVazio
          ? descricaoCarregamentoGenerico(linha) || 'Carregamento genérico'
          : linha.produto_nome || linha.produto || '—',
        produto_codigo: isTanqueVazio ? '' : linha.produto_codigo || '',
        lote: isTanqueVazio ? '—' : lote,
        quantidade: isTanqueVazio ? '—' : formatQtdItem(linha),
        quantidade_embalagens: isTanqueVazio
          ? null
          : linha.quantidade_embalagens ?? null,
        unidade: isTanqueVazio ? '' : linha.unidade || (isConv ? 'L' : 'kg'),
        vasilhame_id: isTanqueVazio ? null : linha.vasilhame_id || null,
        container_id: isTanqueVazio ? null : linha.container_id || null,
        vasilhame_placa: placa,
        vasilhame_barril: barril,
        peso_liquido: isTanqueVazio
          ? null
          : resolveChecklistPesoLiquido(linha, vasilhame),
        peso_bruto: isTanqueVazio
          ? null
          : linha.peso_bruto ?? vasilhame?.peso_bruto ?? null,
        volume_solicitado: isTanqueVazio ? null : linha.volume_solicitado ?? null,
        tipo_embalagem: isTanqueVazio ? '' : linha.tipo_embalagem || '',
        data_fabricacao: isTanqueVazio ? null : data_fabricacao,
        data_validade: isTanqueVazio ? null : data_validade,
        lacres,
        check_defs,
        validade_testes,
        checks: emptyChecksMapForDefs(defs),
        fotos: [],
        status: CHECKLIST_STATUS.PENDENTE,
        conferido_em: null,
        conferido_por_id: null,
        conferido_por_nome: null,
      });
    });
  }

  return items;
}

/**
 * Lote, fabricação e validade exibidos no checklist.
 * - Vasilhame do Transbordo: valores da tela de Vasilhames (lote do vasilhame e
 *   datas editadas ou herdadas da entrada de origem).
 * - Container da Industrialização: valores da tela de Vasilhames da Industrialização.
 * - Embalado: dados da entrada/estoque.
 */
function resolveItemLoteDatas({
  linha,
  vasilhame,
  estoque,
  estoqueById,
  transbordos,
  container,
}) {
  if (container) {
    const fallback = resolveItemDates({ linha, vasilhame: null, estoque, estoqueById });
    return {
      lote: container.lote || formatSaidaItemLote(linha, { vasilhame }),
      data_fabricacao: container.data_fabricacao || fallback.data_fabricacao,
      data_validade: container.data_validade || fallback.data_validade,
    };
  }

  const fallback = resolveItemDates({ linha, vasilhame, estoque, estoqueById });
  if (!vasilhame) {
    return { lote: formatSaidaItemLote(linha, { vasilhame }), ...fallback };
  }

  // Datas da tela de Vasilhames valem por inteiro (inclusive campo limpo);
  // só sem nenhuma data resolvida recorre ao vínculo antigo com o estoque.
  const datas = resolveVasilhameLoteDatas(vasilhame, estoqueById, { transbordos });
  const temDatas = Boolean(datas.data_fabricacao || datas.data_validade);
  return {
    lote: formatSaidaItemLote(linha, { vasilhame, preferVasilhame: true }),
    data_fabricacao: temDatas ? datas.data_fabricacao || null : fallback.data_fabricacao,
    data_validade: temDatas ? datas.data_validade || null : fallback.data_validade,
  };
}

/**
 * Resolve fabricação/validade a partir do item, estoque (embalado) ou
 * composição do tanque (convencional).
 */
function resolveItemDates({ linha, vasilhame, estoque, estoqueById }) {
  let fabricacao =
    linha?.data_fabricacao ||
    estoque?.data_fabricacao ||
    null;
  let validade =
    linha?.data_validade ||
    estoque?.data_validade ||
    null;

  if ((!fabricacao || !validade) && vasilhame) {
    const composicao = Array.isArray(vasilhame.composicao) ? vasilhame.composicao : [];
    for (const c of composicao) {
      const estoqueId = c?.estoque_id || null;
      const entradaId = c?.entrada_id || null;
      const row =
        (estoqueId && estoqueById.get(String(estoqueId))) ||
        (entradaId && estoqueById.get(String(entradaId))) ||
        null;
      if (!row) continue;
      if (!fabricacao && row.data_fabricacao) fabricacao = row.data_fabricacao;
      if (!validade && row.data_validade) validade = row.data_validade;
      if (fabricacao && validade) break;
    }

    // Fallback por lote quando a composição não aponta para o estoque
    if ((!fabricacao || !validade) && (vasilhame.lote || linha?.lote)) {
      const loteKey = String(vasilhame.lote || linha?.lote || '')
        .trim()
        .toLowerCase();
      if (loteKey) {
        for (const row of estoqueById.values()) {
          if (String(row.lote || '').trim().toLowerCase() !== loteKey) continue;
          if (!fabricacao && row.data_fabricacao) fabricacao = row.data_fabricacao;
          if (!validade && row.data_validade) validade = row.data_validade;
          if (fabricacao && validade) break;
        }
      }
    }
  }

  return {
    data_fabricacao: fabricacao || null,
    data_validade: validade || null,
  };
}

export function emptyChecksMap(kind) {
  return emptyChecksMapForDefs(checksForKind(kind));
}

/** Normaliza valores salvos (inclui formato antigo booleano). */
export function normalizeCheckValue(value) {
  if (value === true) return CHECK_ANSWER.APROVADO;
  if (
    value === CHECK_ANSWER.APROVADO ||
    value === CHECK_ANSWER.REPROVADO ||
    value === CHECK_ANSWER.NAO_SE_APLICA
  ) {
    return value;
  }
  return '';
}

/**
 * Resumo das verificações de um item.
 * Aceita (item) ou (kind, checks) para compatibilidade com callers legados.
 */
export function computeChecksSummary(kindOrItem, checksMaybe) {
  let defs;
  let checks;
  if (kindOrItem && typeof kindOrItem === 'object' && !Array.isArray(kindOrItem)) {
    defs = checkDefsForItem(kindOrItem);
    checks = kindOrItem.checks;
  } else {
    defs = checksForKind(kindOrItem);
    checks = checksMaybe;
  }
  let answered = 0;
  let reprovados = 0;
  for (const d of defs) {
    const v = normalizeCheckValue(checks?.[d.key]);
    if (v) answered += 1;
    if (v === CHECK_ANSWER.REPROVADO) reprovados += 1;
  }
  return {
    total: defs.length,
    answered,
    reprovados,
    complete: answered === defs.length && defs.length > 0,
  };
}

/**
 * Status do item derivado das respostas:
 * qualquer verificação reprovada → Reprovado;
 * todas respondidas sem reprovação → Aprovado;
 * parcialmente respondido → Em conferência.
 * Aceita (item) ou (kind, checks).
 */
export function computeItemStatus(kindOrItem, checksMaybe) {
  const s = computeChecksSummary(kindOrItem, checksMaybe);
  if (s.reprovados > 0) return CHECKLIST_STATUS.REPROVADO;
  if (s.complete) return CHECKLIST_STATUS.APROVADO;
  if (s.answered > 0) return CHECKLIST_STATUS.EM_CONFERENCIA;
  return CHECKLIST_STATUS.PENDENTE;
}

/**
 * Tanque vazio sem verificações cadastradas para o cliente.
 * Não há conferência a fazer: o item não fica pendente e não bloqueia a expedição.
 */
export function itemHasNoConfiguredChecklist(item) {
  if (!isChecklistTanqueVazio(item)) return false;
  return Boolean(item?.checklist_config_missing) || checkDefsForItem(item).length === 0;
}

export function isItemApproved(item) {
  if (itemHasNoConfiguredChecklist(item)) return true;
  return item?.status === CHECKLIST_STATUS.APROVADO;
}

/** Conferência encerrada pela logística — o PDF do item já pode ser baixado. */
export function isChecklistItemRealizado(item) {
  return (
    item?.status === CHECKLIST_STATUS.APROVADO ||
    item?.status === CHECKLIST_STATUS.REPROVADO
  );
}

export function areAllItemsApproved(items = []) {
  if (!Array.isArray(items) || items.length === 0) return false;
  return items.every((it) => isItemApproved(it));
}

// Mantém `fotos` como lista de caminhos para os leitores existentes (incluindo o PDF).
// A associação opcional pelo caminho não muda ao remover outra foto do item.
function checklistPhotoFields(item) {
  const fotos = Array.isArray(item.fotos) ? [...item.fotos] : [];
  const modelos = item.foto_modelos;
  if (!modelos) return { fotos };
  const tagged = fotos.filter((url) => VASILHAME_PHOTO_TYPES.includes(modelos[url]));
  return tagged.length
    ? { fotos, foto_modelos: Object.fromEntries(tagged.map((url) => [url, modelos[url]])) }
    : { fotos };
}

/** Item com ao menos uma foto anexada na conferência. */
export function itemHasPhotos(item) {
  return Array.isArray(item?.fotos) && item.fotos.length > 0;
}

/** Tanque vazio: a foto permanece disponível, mas não bloqueia a liberação. */
export function isChecklistTanqueVazio(item) {
  return item?.kind === CHECKLIST_KIND.TANQUE_VAZIO || Boolean(item?.tanque_vazio);
}

/** Foto obrigatória em tanque cheio e embalado. Tanque vazio não exige foto. */
export function itemRequiresPhoto(item) {
  return !isChecklistTanqueVazio(item);
}

/** Itens que ainda não têm a foto exigida para liberar a expedição. */
export function countItemsMissingPhotos(items = []) {
  return (items || []).filter((it) => itemRequiresPhoto(it) && !itemHasPhotos(it)).length;
}

/**
 * Item apto para liberação: conferência encerrada (aprovado ou reprovado)
 * ou tanque vazio sem checklist cadastrado. A reprovação fica registrada,
 * mas não impede liberar/carregar.
 */
export function isItemReleasable(item) {
  if (itemHasNoConfiguredChecklist(item)) return true;
  return isChecklistItemRealizado(item);
}

export function areAllItemsInspected(items = []) {
  if (!Array.isArray(items) || items.length === 0) return false;
  return items.every((it) => isItemReleasable(it));
}

/**
 * Checklist apto para liberar a expedição: todos os itens conferidos
 * (aprovados ou reprovados) e, quando `requirePhotos`, cada item que
 * exige foto com ao menos uma. Tanque vazio libera sem foto. Tanque
 * vazio sem checklist cadastrado também libera. Callers podem passar
 * `requirePhotos: false` (ex.: admin). Aceita itens do modal ou do
 * payload persistido.
 */
export function areAllItemsReleasable(items = [], { requirePhotos = true } = {}) {
  if (!areAllItemsInspected(items)) return false;
  return !requirePhotos || countItemsMissingPhotos(items) === 0;
}

export function hasRejectedItem(items = []) {
  return (items || []).some((it) => it?.status === CHECKLIST_STATUS.REPROVADO);
}

/**
 * Índices originais da saída para localizar o checklist.
 * Embalado do mesmo produto/lote é agregado (`_sourceIndexes` na linha /
 * `source_indexes` no item de checklist).
 */
function checklistSourceIndexesForLinha(linha, index) {
  if (Array.isArray(linha?._sourceIndexes) && linha._sourceIndexes.length > 0) {
    return linha._sourceIndexes.map((idx) => Number(idx));
  }
  return [Number(index)];
}

function checklistItemCoversSourceIndex(it, saidaId, srcIdx) {
  if (String(it?.saida_id) !== saidaId) return false;
  const n = Number(srcIdx);
  if (Number(it?.item_index) === n) return true;
  if (Array.isArray(it?.source_indexes)) {
    return it.source_indexes.some((i) => Number(i) === n);
  }
  return false;
}

/**
 * Localiza o item de checklist correspondente a uma linha da saída.
 */
export function findChecklistItemForSaidaLinha(checklistItems, saida, linha, index) {
  const list = Array.isArray(checklistItems) ? checklistItems : [];
  if (list.length === 0 || !saida) return null;

  const saidaId = String(saida.id);
  const sourceIndexes = checklistSourceIndexesForLinha(linha, index);

  for (const srcIdx of sourceIndexes) {
    const byIndex = list.find((it) => checklistItemCoversSourceIndex(it, saidaId, srcIdx));
    if (byIndex) return byIndex;
  }

  const fallbackIdx = sourceIndexes[0];

  if (isTanqueVazioItem(linha)) {
    const key = `vazio:${saida.id}:${linha?.item_uid || fallbackIdx}`;
    return list.find((it) => it.item_key === key) || null;
  }

  const isConv = isTipoConvencionalChecklist(linha?.tipo);
  if (isConv) {
    const key = `conv:${saida.id}:${linha?.vasilhame_id || linha?.container_id || fallbackIdx}`;
    return list.find((it) => it.item_key === key) || null;
  }

  const embGroupKey =
    linha?._aggregateKey || agendamentoSaidaGroupKey(linha);
  if (embGroupKey) {
    const groupItemKey = `emb:${saida.id}:${embGroupKey}`;
    const byGroup = list.find((it) => it.item_key === groupItemKey);
    if (byGroup) return byGroup;
  }

  const legacyKey = `emb:${saida.id}:${linha?.entrada_id || linha?.stock_id || fallbackIdx}`;
  return list.find((it) => it.item_key === legacyKey) || null;
}

/**
 * Atualiza placa/barril/label dos itens a partir do cadastro vivo
 * (vasilhames do Transbordo e/ou containers da Industrialização).
 */
export function enrichChecklistItemsFromVasilhames(
  items,
  vasilhames = [],
  containersById = null
) {
  if (!items?.length) return items || [];
  const byId = new Map(
    (vasilhames || [])
      .filter((v) => v?.id != null)
      .map((v) => [String(v.id), v])
  );
  const containers =
    containersById instanceof Map
      ? containersById
      : containersById && typeof containersById === 'object'
        ? new Map(Object.entries(containersById))
        : null;
  if (byId.size === 0 && !(containers && containers.size > 0)) return items;
  return items.map((it) => {
    if (it?.tanque_vazio) return it;
    const vasilhame = it?.vasilhame_id ? byId.get(String(it.vasilhame_id)) : null;
    const containerId = checklistItemContainerId(it);
    const container =
      !vasilhame && containerId && containers
        ? containers.get(String(containerId))
        : null;
    const source = vasilhame || container;
    if (!source) return it;
    const { placa, barril } = resolveChecklistPlacaBarril(it, source);
    if (
      String(it.vasilhame_placa || '') === placa &&
      String(it.vasilhame_barril || '') === barril
    ) {
      return it;
    }
    return withChecklistTanqueIdentificacao(it, placa, barril);
  });
}

/**
 * Extrai itens de checklist de um booking (checklist_respostas), filtrando por saída.
 * Com `vasilhames` / `containersById`, o nº do tanque acompanha o cadastro vivo.
 */
export function checklistItemsFromBooking(
  booking,
  saidaId = null,
  { vasilhames, containersById } = {}
) {
  const parsed = parseStoredChecklist(booking?.checklist_respostas);
  let items = parsed.items || [];
  if (saidaId) {
    items = items.filter((it) => String(it.saida_id) === String(saidaId));
  }
  return enrichChecklistItemsFromVasilhames(items, vasilhames, containersById);
}

/**
 * Payload versionado persistido em checklist_respostas (jsonb).
 * Compatível com leitura do formato legado (array de perguntas sim/não).
 */
export function buildChecklistPayloadV2({ items, user }) {
  return {
    version: 2,
    items: (items || []).map((it) => ({
      item_key: it.item_key,
      saida_id: it.saida_id,
      saida_codigo: it.saida_codigo,
      item_index: it.item_index,
      source_indexes: Array.isArray(it.source_indexes)
        ? it.source_indexes.map((i) => Number(i))
        : [Number(it.item_index)],
      kind: it.kind,
      tanque_vazio: Boolean(it.tanque_vazio),
      checklist_config_missing: Boolean(it.checklist_config_missing),
      tipo: it.tipo,
      tipo_label: it.tipo_label,
      label: it.label,
      produto: it.produto,
      produto_codigo: it.produto_codigo,
      lote: it.lote,
      quantidade: it.quantidade,
      quantidade_embalagens: it.quantidade_embalagens,
      unidade: it.unidade,
      vasilhame_id: it.vasilhame_id,
      container_id: it.container_id || null,
      vasilhame_placa: it.vasilhame_placa,
      vasilhame_barril: it.vasilhame_barril,
      peso_liquido: it.peso_liquido,
      peso_bruto: it.peso_bruto,
      volume_solicitado: it.volume_solicitado,
      tipo_embalagem: it.tipo_embalagem,
      data_fabricacao: it.data_fabricacao || null,
      data_validade: it.data_validade || null,
      lacres: Array.isArray(it.lacres) ? it.lacres : [],
      // Snapshot das verificações do cliente — preserva histórico se a config mudar.
      check_defs: Array.isArray(it.check_defs) && it.check_defs.length > 0
        ? it.check_defs.map((d) => ({
            key: d.key,
            label: d.label || null,
            labelKey: d.labelKey || null,
            section: d.section || 'verificacoes',
          }))
        : null,
      // Testes, prazos e datas limite vigentes na conferência (histórico auditável).
      validade_testes: it.validade_testes
        ? {
            destino: it.validade_testes.destino || null,
            encontrado: it.validade_testes.encontrado !== false,
            color_cod: it.validade_testes.color_cod || null,
            // Conferências antigas guardam um prazo único, sem a lista de testes.
            dias: it.validade_testes.dias ?? null,
            data_limite: it.validade_testes.data_limite ?? null,
            configurado: Array.isArray(it.validade_testes.testes)
              ? it.validade_testes.testes.length > 0
              : it.validade_testes.configurado !== false,
            testes: Array.isArray(it.validade_testes.testes)
              ? it.validade_testes.testes.map((teste) => ({
                  key: teste.key,
                  nome: teste.nome,
                  dias: teste.dias,
                  validade: teste.validade ?? null,
                  data_limite: teste.data_limite,
                }))
              : null,
          }
        : null,
      checks: { ...it.checks },
      ...checklistPhotoFields(it),
      status: it.status || CHECKLIST_STATUS.PENDENTE,
      conferido_em: it.conferido_em || null,
      conferido_por_id: it.conferido_por_id || null,
      conferido_por_nome: it.conferido_por_nome || null,
    })),
    saved_at: new Date().toISOString(),
    saved_by_id: user?.id != null ? String(user.id) : null,
    saved_by_nome:
      user?.nome || user?.full_name || user?.username || user?.email || null,
  };
}

/** @returns {{ version: number, items: Array<object>, legacy?: boolean }} */
export function parseStoredChecklist(respostas) {
  if (respostas && typeof respostas === 'object' && !Array.isArray(respostas) && respostas.version === 2) {
    return {
      version: 2,
      items: Array.isArray(respostas.items) ? respostas.items : [],
      legacy: false,
    };
  }
  // Formato legado: array de { question_key, answer }
  if (Array.isArray(respostas)) {
    return { version: 1, items: [], legacy: true, legacyAnswers: respostas };
  }
  return { version: 2, items: [], legacy: false };
}

/** Preferência ao reaproveitar progresso legado de linhas unificadas. */
function pickBestStoredChecklistProgress(candidates = []) {
  if (!candidates.length) return null;
  const rank = (it) => {
    if (it?.status === CHECKLIST_STATUS.APROVADO) return 4;
    if (it?.status === CHECKLIST_STATUS.REPROVADO) return 3;
    if (it?.status === CHECKLIST_STATUS.EM_CONFERENCIA) return 2;
    const answered = Object.values(it?.checks || {}).filter(Boolean).length;
    return answered > 0 ? 1 : 0;
  };
  return [...candidates].sort((a, b) => rank(b) - rank(a))[0] || null;
}

function findStoredChecklistForBuilt(built, storedItems, byKey) {
  const direct = byKey.get(built.item_key);
  if (direct) return direct;

  const saidaId = String(built?.saida_id || '');
  const sourceIndexes = Array.isArray(built?.source_indexes)
    ? built.source_indexes.map((i) => Number(i))
    : [Number(built?.item_index)];

  const candidates = (storedItems || []).filter((it) => {
    if (String(it?.saida_id) !== saidaId) return false;
    if (sourceIndexes.some((idx) => checklistItemCoversSourceIndex(it, saidaId, idx))) {
      return true;
    }
    // Chave antiga por entrada_id (colidia entre linhas do mesmo lote).
    if (
      built?.kind === CHECKLIST_KIND.EMBALADO &&
      typeof it?.item_key === 'string' &&
      it.item_key.startsWith(`emb:${built.saida_id}:`)
    ) {
      return sourceIndexes.includes(Number(it.item_index));
    }
    return false;
  });

  return pickBestStoredChecklistProgress(candidates);
}

/**
 * Mescla itens reconstruídos da saída com progresso salvo.
 * Preserva checks/fotos/status; atualiza dados de exibição do sistema.
 */
export function mergeChecklistItems(builtItems, storedItems) {
  const byKey = new Map((storedItems || []).map((it) => [it.item_key, it]));
  return (builtItems || []).map((built) => {
    const saved = findStoredChecklistForBuilt(built, storedItems, byKey);
    if (!saved) return built;

    // Preferência: defs reconstruídas da config atual; se o built não trouxe
    // custom e o snapshot salvo existe, mantém o snapshot (inspeção já iniciada).
    const check_defs =
      Array.isArray(built.check_defs) && built.check_defs.length > 0
        ? built.check_defs
        : Array.isArray(saved.check_defs) && saved.check_defs.length > 0
          ? saved.check_defs
          : null;

    // A data mínima é sempre a de hoje: hoje − (validade − prazo).
    // A resposta já dada permanece. Se validade ou prazo mudaram, a resposta é refeita.
    const invalidatedTesteKeys = new Set();
    const validade_testes = built.validade_testes;
    if (validade_testes?.testes?.length) {
      const savedByKey = new Map(
        (saved.validade_testes?.testes || []).map((teste) => [teste.key, teste])
      );
      for (const teste of validade_testes.testes) {
        const prev = savedByKey.get(teste.key);
        const answered = Boolean(normalizeCheckValue(saved.checks?.[teste.key]));
        if (answered && prev && !testePrazoConferenciaIgual(prev, teste)) {
          invalidatedTesteKeys.add(teste.key);
        }
      }
    }
    const validadeInvalidada = invalidatedTesteKeys.size > 0;

    const answeredEslinga = Boolean(normalizeCheckValue(saved.checks?.[ESLINGA_COLOR_CHECK_KEY]));
    const eslingaInvalidada = Boolean(
      answeredEslinga &&
        !isEslingaColorSnapshotVigente(built.validade_testes, saved.validade_testes)
    );

    const mergedBase = { ...built, check_defs, validade_testes };
    const defs = checkDefsForItem(mergedBase);
    const checks = { ...emptyChecksMapForDefs(defs) };
    for (const key of Object.keys(checks)) {
      checks[key] = normalizeCheckValue(saved.checks?.[key]);
    }
    for (const key of invalidatedTesteKeys) checks[key] = '';
    if (eslingaInvalidada) checks[ESLINGA_COLOR_CHECK_KEY] = '';

    const status = computeItemStatus({ ...mergedBase, checks });
    const isFinal = status === CHECKLIST_STATUS.APROVADO || status === CHECKLIST_STATUS.REPROVADO;
    const keepConferencia = (!validadeInvalidada && !eslingaInvalidada) || isFinal;
    return {
      ...mergedBase,
      checks,
      ...checklistPhotoFields(saved),
      status,
      conferido_em: keepConferencia ? saved.conferido_em || null : null,
      conferido_por_id: keepConferencia ? saved.conferido_por_id || null : null,
      conferido_por_nome: keepConferencia ? saved.conferido_por_nome || null : null,
    };
  });
}

/** Checklist completo (todos os itens conferidos) — habilita liberação. */
export function isChecklistItemsComplete(respostas) {
  const parsed = parseStoredChecklist(respostas);
  if (parsed.legacy) {
    // Legado: se havia checklist_validado_em, tratado fora; aqui não há itens.
    return false;
  }
  return areAllItemsInspected(parsed.items);
}

// --- Compatibilidade com o checklist legado (perguntas sim/não) ---

export const CARREGAMENTO_ANSWER = {
  SIM: 'sim',
  NAO: 'nao',
};

/** @deprecated Mantido para leitura de registros antigos */
export function getCarregamentoChecklistQuestions() {
  return [];
}

export function validateCarregamentoChecklistAnswers() {
  return { ok: true, errors: {} };
}

export function buildCarregamentoChecklistPayload() {
  return [];
}

export function parseStoredCarregamentoChecklistAnswers(respostas) {
  const parsed = parseStoredChecklist(respostas);
  if (parsed.legacy && Array.isArray(parsed.legacyAnswers)) {
    const map = {};
    for (const item of parsed.legacyAnswers) {
      if (!item?.question_key) continue;
      map[item.question_key] = {
        answer: item.answer || '',
        observacao: item.observacao || '',
      };
    }
    return map;
  }
  return {};
}
