import { entities } from '@transbordo/services/entities';
import { invalidateTransbordoWorkspaceCache } from '@transbordo/services/transbordoWorkspace';
import { syncEstoqueSaldos, isUnidadeMassaEntrada } from '@transbordo/lib/estoqueSaldo';
import { assertLotesDisponiveis, assertOrigensNaoBloqueadas } from '@industrializacao/lib/lotBlockRpc';
import {
  roundVolume,
  roundMass,
  parseDensidade,
  litrosFromMassaKg,
  massaKgFromLitrosOperacionais,
  qtdEmbalagensFromVolume,
  resolveMassaOperacionalKg,
  alignDestinosMassaToQuantidade,
} from "@transbordo/lib/format";
import { calculateFIFOAllocation, expandOrigensForFifo } from '@transbordo/lib/fifo';
import {
  findTanquePatioParaComplemento,
  findTanqueNoPatioDuplicado,
  mergeComposicao,
  getDominantLote,
  removeComposicaoByTransbordo,
  unifyDuplicateVasilhames,
  seedComposicaoFromVasilhame,
  aggregateComposicaoByLote,
  alignComposicaoKgToDensidade,
  applyAdditionalDestino,
  placaKey,
  sameTanqueIdentity,
  fracionadoEfetivo,
  capacidadeOperacionalDoTanque,
  isOrigemEmbaladoMassa,
  resolveVasilhameNumeroOp,
} from '@transbordo/lib/vasilhameComposicao';
import { conferirOrigensDoTransbordo, mesclarComBanco } from '@transbordo/lib/travaQuantidade';
import { syncTankaVasilhamesAfterOrigem } from '@transbordo/lib/tankaVolume';
import {
  litrosRecebidosDoVasilhame,
  volumeGravadoComoMassa,
} from '@transbordo/lib/vasilhameOrigemTransbordo';
import { relinkSaidasVasilhameIds } from '@transbordo/lib/vasilhameSaidaLink';
import { entidadesComDesfazer } from '@transbordo/lib/gravacoesComDesfazer';
import { comCompensacao } from '@shared/lib/compensacao';
import { relinkReservasVasilhamesTransbordo } from '@painel/lib/vasilhameReservas';
import { allocateTransbordoCodigo } from '@transbordo/lib/allocateBusinessCodes';
import { computeNextGlobalTCode } from '@shared/services/transbordosMappers';
import {
  buildFiltracaoFromVasilhame,
  getFiltroEmUso,
  isFiltracaoElegivel,
  upsertFiltracaoForVasilhame,
  alignFiltracoesComVasilhames,
  snapshotFiltracaoAnalises,
  takePreservedFiltracaoAnalise,
  filtracaoTemSae,
  vincularFiltroPendenteAoFiltroEmUso,
} from '@transbordo/lib/filtracao';
import {
  TIPOS_EMBALAGEM_ESTOQUE,
  deleteEstoqueDoTransbordo,
  consolidateUnitarioVasilhameRecords,
} from '@transbordo/lib/transbordoEmbalado';
import {
  isDestinoEstoqueEmbalado,
  buildPlacaEmbalagens,
} from '@transbordo/lib/tiposEmbalagem';
import {
  validateTankaOrigensLoteSaldo,
  reconcileTankaOrigensLotesFifo,
  formatTankaLoteSaldoViolations,
} from '@transbordo/lib/tankaLoteSaldoGuard';
import { nomeProdutoRegistroTransbordo } from '@transbordo/lib/produtoNomeVasilhame';

/** Vasilhame + embalagens unitárias (bombona/tambor/IBC) na tela de Vasilhames. */
const TIPOS_VASILHAME = new Set(["Vasilhame", ...TIPOS_EMBALAGEM_ESTOQUE]);

/** Converte quantidade da UI (kg/lb na origem embalada) para litros operacionais. */
function quantidadeOrigemParaLitros(qty, origem, dens) {
  const raw = roundVolume(qty || 0);
  if (raw <= 0) return 0;
  if (isOrigemEmbaladoMassa(origem) && dens > 0) {
    return roundVolume(litrosFromMassaKg(raw, dens));
  }
  return raw;
}

/** Destino TB: volume_total informado em kg (origem embalada) → litros + peso coerente. */
function destinoParaOperacaoLitros(d, origens, dens) {
  const origemLinked = origens.find((o) => o._uid && o._uid === d.origem_uid);
  const origemEmbalado =
    origemLinked && isOrigemEmbaladoMassa(origemLinked)
      ? origemLinked
      : (origens || []).find(isOrigemEmbaladoMassa) || null;
  if (!origemEmbalado || !(dens > 0)) return d;

  const qtyKg = roundVolume(d.volume_total || d.volume || 0);
  const volL = quantidadeOrigemParaLitros(qtyKg, origemEmbalado, dens);
  const volPorEmbQty = roundVolume(d.volume_por_embalagem || 0);
  const volPorEmbL =
    volPorEmbQty > 0
      ? quantidadeOrigemParaLitros(volPorEmbQty, origemEmbalado, dens)
      : 0;
  const peso = roundMass(qtyKg);

  return {
    ...d,
    volume: volL,
    volume_total: volL,
    volume_por_embalagem: volPorEmbL,
    peso_liquido: peso,
    peso_bruto: roundMass((d.tara || 0) + peso),
    quantidade_embalagens: isDestinoEstoqueEmbalado(d.tipo_embalagem)
      ? qtdEmbalagensFromVolume(volL, volPorEmbL)
      : roundVolume(d.quantidade_embalagens || 0),
  };
}

function cleanObservacao(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

/** Observação nova prevalece; campo vazio mantém a nota já gravada no tanque. */
function mergeObservacao(current, incoming) {
  return cleanObservacao(incoming) || cleanObservacao(current);
}

function rethrowIfMissingObservacao(err) {
  const msg = String(err?.message || "");
  if (/observacao/i.test(msg)) {
    throw new Error(
      "Execute o script 045_t_vasilhames_observacao.sql no SQL Editor do Supabase para gravar a observação do vasilhame."
    );
  }
  throw err;
}

function isMissingOperadorUsuarioColumn(err) {
  const msg = String(err?.message || err || "").toLowerCase();
  return (
    msg.includes("operador_usuario_id") &&
    (msg.includes("schema cache") ||
      msg.includes("could not find") ||
      msg.includes("column") ||
      msg.includes("pgrst204"))
  );
}

async function saveTransbordoRow(entities, payload, editingId) {
  try {
    if (editingId) return await entities.transbordos.update(editingId, payload);
    return await entities.transbordos.create(payload);
  } catch (err) {
    if (!payload.operador_usuario_id || !isMissingOperadorUsuarioColumn(err)) {
      throw err;
    }
    const { operador_usuario_id: _ignored, ...fallback } = payload;
    if (editingId) return await entities.transbordos.update(editingId, fallback);
    return await entities.transbordos.create(fallback);
  }
}

/** Converte string vazia em null (evita erro de UUID/date no Postgres). */
const nullIfEmpty = (v) => (v === "" || v === undefined ? null : v);

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * IDs sintéticos Ind (`ind-mp:…`, `ind-cli:…`) e outros não-UUID
 * não podem ir em colunas uuid (01_transbordos.produto_id / cliente_id).
 */
export function nullIfInvalidUuid(value) {
  if (value === "" || value === undefined || value === null) return null;
  const raw = String(value).trim();
  if (!raw || raw.toLowerCase().startsWith("ind-")) return null;
  return UUID_RE.test(raw) ? raw : null;
}

function normKeyLocal(value) {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function normCodigoLocal(code) {
  const raw = String(code ?? "").trim();
  if (!raw) return "";
  if (/[a-zA-Z]/.test(raw)) return normKeyLocal(raw);
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  return digits.replace(/^0+/, "") || "0";
}

/** UUID real do produto, ou resolução por código/nome no catálogo. */
function resolveProdutoFkId(data, produtos = []) {
  const direct = nullIfInvalidUuid(data?.produto_id);
  if (direct) return direct;

  const codigo = normCodigoLocal(data?.produto_codigo);
  const nome = normKeyLocal(data?.produto_nome || data?.produto);
  if (!codigo && !nome) return null;

  const match = (produtos || []).find((p) => {
    const id = nullIfInvalidUuid(p?.id);
    if (!id) return false;
    if (codigo && normCodigoLocal(p.codigo) === codigo) return true;
    if (nome && normKeyLocal(p.produto || p.nome) === nome) return true;
    return false;
  });
  return match ? nullIfInvalidUuid(match.id) : null;
}

/**
 * Baixa volume/composição de vasilhames usados como origem do transbordo.
 */
async function syncOrigemVasilhameSaldos({
  origens = [],
  dens = 0,
  entities: entitiesApi,
  vasilhamesList = [],
  dataSaida = null,
}) {
  if (!entitiesApi?.vasilhames) return;
  const list = vasilhamesList || [];
  let entradasOrigem = [];
  let estoqueOrigem = [];
  if ((origens || []).some((o) => String(o?.tipo_origem || "").trim().toLowerCase() === "vasilhame")) {
    try {
      entradasOrigem = (await entitiesApi.entradas?.list?.()) || [];
    } catch {
      entradasOrigem = [];
    }
    try {
      estoqueOrigem = (await entitiesApi.estoque?.list?.()) || [];
    } catch {
      estoqueOrigem = [];
    }
  }

  for (const o of origens) {
    if (String(o.tipo_origem || "").trim().toLowerCase() !== "vasilhame") continue;
    const v =
      (o.entrada_id && list.find((row) => String(row.id) === String(o.entrada_id))) ||
      list.find(
        (row) =>
          (row.status || "No Pátio") === "No Pátio" &&
          !row.data_saida &&
          sameTanqueIdentity(row.placa, row.barril, o.placa, o.barril)
      );
    if (!v) continue;

    const volOut = roundVolume(o.volume_retirado || 0);
    if (volOut <= 0) continue;

    const densAtual = dens || parseDensidade(v.densidade);
    const litrosReais = litrosRecebidosDoVasilhame(v, {
      entradas: entradasOrigem,
      estoque: estoqueOrigem,
    });
    const volumeBase = volumeGravadoComoMassa(
      v.volume,
      v.peso_liquido,
      densAtual,
      litrosReais
    )
      ? litrosReais
      : roundVolume(v.volume || 0) || litrosReais;
    const newVol = Math.max(0, roundVolume(volumeBase - volOut));
    let composicao = seedComposicaoFromVasilhame(v).map((c) => ({ ...c }));

    const lotesRet = (o.lotes_retirados || []).filter(
      (l) => roundVolume(l.volume_retirado || 0) > 0
    );
    if (lotesRet.length > 0) {
      for (const l of lotesRet) {
        let remaining = roundVolume(l.volume_retirado);
        const loteKey = (l.lote || "").trim();
        for (const c of composicao) {
          if (remaining <= 0) break;
          if ((c.lote || "").trim() !== loteKey) continue;
          const take = Math.min(roundVolume(c.quantidade_l || 0), remaining);
          c.quantidade_l = roundVolume((c.quantidade_l || 0) - take);
          if (dens > 0) c.quantidade_kg = roundMass(c.quantidade_l * dens);
          remaining -= take;
        }
      }
    } else {
      let remaining = volOut;
      const loteKey = (o.lote || "").trim();
      // Preferência pelo lote informado; depois FIFO
      const ordered = [
        ...composicao.filter((c) => loteKey && (c.lote || "").trim() === loteKey),
        ...composicao.filter((c) => !loteKey || (c.lote || "").trim() !== loteKey),
      ];
      for (const c of ordered) {
        if (remaining <= 0) break;
        const take = Math.min(roundVolume(c.quantidade_l || 0), remaining);
        c.quantidade_l = roundVolume((c.quantidade_l || 0) - take);
        if (dens > 0) c.quantidade_kg = roundMass(c.quantidade_l * dens);
        remaining -= take;
      }
    }

    composicao = composicao.filter((c) => roundVolume(c.quantidade_l || 0) > 0);
    // Alinha soma da composição ao volume restante
    const compSum = roundVolume(
      composicao.reduce((s, c) => s + (c.quantidade_l || 0), 0)
    );
    if (composicao.length > 0 && compSum !== newVol) {
      const diff = newVol - compSum;
      composicao[composicao.length - 1].quantidade_l = Math.max(
        0,
        roundVolume(composicao[composicao.length - 1].quantidade_l + diff)
      );
      if (dens > 0) {
        composicao[composicao.length - 1].quantidade_kg = roundMass(
          composicao[composicao.length - 1].quantidade_l * dens
        );
      }
    }

    const peso =
      dens > 0
        ? roundMass(newVol * dens)
        : roundMass(
            aggregateComposicaoByLote(composicao).reduce(
              (s, c) => s + (c.quantidade_kg || 0),
              0
            )
          );
    const patch = {
      volume: newVol,
      peso_liquido: newVol > 0 ? peso : 0,
      peso_bruto: roundMass((v.tara || 0) + (newVol > 0 ? peso : 0)),
      composicao: newVol > 0 ? composicao : [],
      lote: getDominantLote(composicao) || v.lote || "",
    };
    if (newVol <= 0) {
      // Saída integral: o cadastro guarda o conteúdo que saiu (L e kg)
      // e o status passa a Expedido na data do transbordo.
      const litrosAuditoria = volumeBase > 0 ? volumeBase : litrosReais;
      const massaAuditoria =
        densAtual > 0
          ? roundMass(litrosAuditoria * densAtual)
          : roundMass(v.peso_liquido || 0);
      patch.volume = litrosAuditoria;
      patch.peso_liquido = massaAuditoria;
      patch.peso_bruto = roundMass((v.tara || 0) + massaAuditoria);
      patch.status = "Expedido";
      patch.data_saida = dataSaida || null;
    }

    await entitiesApi.vasilhames.update(v.id, patch);
    Object.assign(v, patch);
  }
}

/**
 * Reverte top-ups de fracionados feitos por um transbordo (antes de excluir/reeditar).
 * Remove da composição e do volume a parcela atribuída a esse código.
 */
export async function revertTopUpsDoTransbordo({
  transbordo,
  vasilhamesList,
  densFallback = 0,
  produtoFiltrado = false,
  filtroExtras = {},
  db = entities,
}) {
  if (!transbordo) return;
  const codigo = transbordo.codigo_transbordo;
  const dens = densFallback || parseDensidade(transbordo.densidade);

  for (const d of transbordo.destinos || []) {
    if (d.tipo_embalagem !== "Vasilhame" || !(d.placa || d.barril)) continue;
    const existing = findTanquePatioParaComplemento(vasilhamesList, {
      placa: d.placa,
      barril: d.barril,
      id: d.vasilhame_existente_id,
    });
    const candidate =
      existing ||
      vasilhamesList.find(
        (v) =>
          (v.status || "No Pátio") === "No Pátio" &&
          sameTanqueIdentity(v.placa, v.barril, d.placa, d.barril) &&
          (v.composicao || []).some((c) => c.transbordo_codigo === codigo)
      );
    if (!candidate) continue;

    const hasForeignSlice = (candidate.composicao || []).some((c) => {
      const code = String(c.transbordo_codigo || "").trim();
      return code && code !== codigo;
    });
    // Registro criado só por este OP é apagado via deleteMany.
    // Se já recebeu aporte de outro OP, preserva o tanque e tira só esta fatia.
    if (candidate.transbordo_id === transbordo.id && !hasForeignSlice) continue;

    const cleaned = removeComposicaoByTransbordo(
      candidate.composicao || [],
      codigo
    );
    const removedVol = roundVolume(
      (candidate.composicao || [])
        .filter((c) => c.transbordo_codigo === codigo)
        .reduce((s, c) => s + (c.quantidade_l || 0), 0)
    );
    const subtractVol =
      removedVol > 0
        ? removedVol
        : roundVolume(d.volume_total || d.volume || 0);
    const newVol = Math.max(
      0,
      roundVolume(candidate.volume || 0) - subtractVol
    );
    const densCand = parseDensidade(candidate.densidade) || dens;
    const peso = densCand > 0 ? roundMass(newVol * densCand) : 0;
    const patch = {
      volume: newVol,
      peso_liquido: peso,
      peso_bruto: roundMass((candidate.tara || 0) + peso),
      composicao: cleaned,
      lote: getDominantLote(cleaned) || candidate.lote || "",
      fracionado: newVol > 0 ? true : candidate.fracionado,
    };
    if (candidate.transbordo_id === transbordo.id && hasForeignSlice) {
      patch.transbordo_id = null;
    }
    const reverted = await db.vasilhames.update(candidate.id, patch);
    candidate.volume = newVol;
    candidate.composicao = cleaned;
    if (patch.transbordo_id === null) candidate.transbordo_id = null;

    if (produtoFiltrado) {
      await upsertFiltracaoForVasilhame(
        db,
        reverted || {
          ...candidate,
          volume: newVol,
          composicao: cleaned,
          lote: getDominantLote(cleaned) || candidate.lote || "",
        },
        filtroExtras
      );
    }
  }
}

/**
 * Grava no tanque do pátio o fracionado do último destino desta placa.
 * Ao sair de fracionado com produto filtrado, cria/atualiza a filtração
 * sem limpar SAE/partículas já lançados.
 */
async function syncFracionadoDosDestinos(
  destinos = [],
  { produtoFiltrado = false, filtroExtras = {}, codigo = "", transbordoId = null, db = entities } = {}
) {
  const byKey = new Map();
  for (const d of destinos) {
    if ((d?.tipo_embalagem || "") !== "Vasilhame") continue;
    if (!String(d.placa || "").trim() && !String(d.barril || "").trim()) continue;
    byKey.set(placaKey(d.placa, d.barril), d.fracionado === true);
  }
  if (byKey.size === 0) return;

  const rows = await db.vasilhames.list();
  for (const row of rows || []) {
    if ((row.tipo || "Vasilhame") !== "Vasilhame") continue;
    if ((row.status || "No Pátio") !== "No Pátio" || row.data_saida) continue;
    const key = placaKey(row.placa, row.barril);
    if (!byKey.has(key)) continue;
    const fracionado = fracionadoEfetivo(
      byKey.get(key),
      row.volume,
      capacidadeOperacionalDoTanque(row, row.volume)
    );
    if (Boolean(row.fracionado) === fracionado) continue;
    const updated = await db.vasilhames.update(row.id, { fracionado });
    const next = updated || { ...row, fracionado };
    if (produtoFiltrado && fracionado !== true) {
      await upsertFiltracaoForVasilhame(db, next, {
        codigo: codigo || next.codigo || "",
        transbordo_id: transbordoId || next.transbordo_id || null,
        ...filtroExtras,
      });
    }
  }
}

function capacidadeCadastroVasilhame(placa, barril, vasilhames = []) {
  const row = (vasilhames || []).find((v) =>
    sameTanqueIdentity(v.placa, v.barril, placa, barril)
  );
  const cap = Number(row?.capacidade);
  return Number.isFinite(cap) && cap > 0 ? cap : null;
}

function buildVasilhameBase(
  data,
  codigo,
  savedTransbordo,
  d,
  destinoIndex,
  comp,
  cadastroCapacidade = null
) {
  const isTankagem = d.tipo_embalagem === "Tankagem";
  const isUnitario = isDestinoEstoqueEmbalado(d.tipo_embalagem);
  const dens = parseDensidade(data.densidade);
  let volume = roundVolume(d.volume_total || d.volume || 0);
  const volPorEmb = roundVolume(d.volume_por_embalagem || 0);
  const qtdEmb = isUnitario
    ? qtdEmbalagensFromVolume(volume, volPorEmb) ||
      Math.max(0, roundVolume(d.quantidade_embalagens || 0))
    : Math.max(0, roundVolume(d.quantidade_embalagens || 0));
  let pesoLiquido =
    d.peso_liquido != null && d.peso_liquido !== ""
      ? roundMass(d.peso_liquido)
      : dens > 0 && volume > 0
        ? massaKgFromLitrosOperacionais(volume, dens)
        : 0;
  if (volume <= 0 && dens > 0 && pesoLiquido > 0) {
    volume = roundVolume(litrosFromMassaKg(pesoLiquido, dens));
  }
  const composicaoBase = mergeComposicao([], comp, {
    transbordo_codigo: codigo,
    data: data.data || null,
  });
  const composicaoRaw =
    isUnitario && composicaoBase.length > 0
      ? composicaoBase.map((c, i) =>
          i === 0
            ? {
                ...c,
                quantidade_embalagens: qtdEmb,
                volume_por_embalagem: volPorEmb,
              }
            : c
        )
      : isUnitario
        ? [
            {
              lote: data.lote || getDominantLote(composicaoBase) || "",
              quantidade_l: volume,
              quantidade_kg: pesoLiquido,
              quantidade_embalagens: qtdEmb,
              volume_por_embalagem: volPorEmb,
              transbordo_codigo: codigo,
              data: data.data || null,
            },
          ]
        : composicaoBase;
  const composicao =
    !isUnitario && dens > 0 && composicaoRaw.length > 0
      ? alignComposicaoKgToDensidade(composicaoRaw, dens, volume)
      : composicaoRaw;
  if (!isUnitario && dens > 0 && volume > 0) {
    pesoLiquido = massaKgFromLitrosOperacionais(volume, dens, pesoLiquido);
  }
  const lote = getDominantLote(composicao);

  const placa = isTankagem
    ? d.tanka_codigo || ""
    : isUnitario
      ? buildPlacaEmbalagens(qtdEmb || 1, d.tipo_embalagem)
      : d.placa || "";

  return {
    codigo,
    transbordo_id: savedTransbordo.id,
    origem: "transbordo",
    numero_op: codigo,
    placa,
    barril: isTankagem || isUnitario ? "" : d.barril || "",
    tipo: d.tipo_embalagem,
    produto_id: nullIfInvalidUuid(data.produto_id),
    produto_nome: nomeProdutoRegistroTransbordo(data),
    produto_codigo: data.produto_codigo || "",
    cliente_id: nullIfInvalidUuid(data.cliente_id),
    cliente_nome: data.cliente_nome || "",
    lote,
    densidade: data.densidade || "",
    volume,
    tara: roundMass(d.tara || 0),
    peso_liquido: pesoLiquido,
    peso_bruto: roundMass((d.tara || 0) + pesoLiquido),
    lacres: d.lacres || "",
    eslinga: d.eslinga || "",
    gps: d.gps || "",
    menor_teste: nullIfEmpty(d.menor_teste),
    observacao: cleanObservacao(d.observacao),
    status: "No Pátio",
    responsavel: (data.operadores || []).join(", "),
    fracionado: isUnitario
      ? false
      : fracionadoEfetivo(
          d.fracionado,
          volume,
          capacidadeOperacionalDoTanque(
            { capacidade: cadastroCapacidade, volume },
            volume
          )
        ),
    capacidade:
      capacidadeOperacionalDoTanque(
        { capacidade: cadastroCapacidade, volume },
        volume
      ) || cadastroCapacidade,
    composicao,
    destino_index: destinoIndex,
  };
}

export function generateTransbordoCodigo(transbordos = []) {
  return computeNextGlobalTCode(transbordos);
}

/** Preferir sequence no banco; fallback síncrono só para preview. */
export async function allocateNextTransbordoCodigo(transbordos = []) {
  return allocateTransbordoCodigo(transbordos);
}

/**
 * Persiste transbordo + vasilhames/FIFO/estoque (mesma regra da tela Transbordo).
 * @returns {Promise<object>} transbordo salvo
 */
async function gravarTransbordo({
  data,
  editingTransbordo = null,
  transbordos = [],
  produtos = [],
  isotanques = [],
  vasilhames = [],
  validacoesPendentes = [],
  excludeValidacaoId = null,
  ajustes = [],
  estoqueConhecido = [],
}, entities) {
      const editingIdEarly = editingTransbordo?.id || data?.id || null;

      // Se o lote declarado não cobre o volume mas a tanka tem saldo total,
      // expande lotes_retirados em FIFO (declarado + demais) antes de validar.
      const reconciled = reconcileTankaOrigensLotesFifo({
        origens: data?.origens || [],
        transbordos,
        excludeTransbordoId: editingIdEarly,
        ajustes,
        validacoesPendentes,
        excludeValidacaoId,
      });
      const origensPayload = reconciled.origens;

      // Impede persistência com lotes bloqueados (assert server-side).
      {
        const epIds = [];
        for (const o of origensPayload || []) {
          if (o.estoque_produtos_id) epIds.push(o.estoque_produtos_id);
          for (const l of o.lotes_retirados || []) {
            if ((Number(l.volume_retirado) || 0) <= 0) continue;
            if (l.estoque_produtos_id) epIds.push(l.estoque_produtos_id);
          }
        }
        await assertLotesDisponiveis(epIds);
        await assertOrigensNaoBloqueadas(origensPayload);
      }

      const loteSaldoCheck = validateTankaOrigensLoteSaldo({
        origens: origensPayload,
        transbordos,
        excludeTransbordoId: editingIdEarly,
        ajustes,
        validacoesPendentes,
        excludeValidacaoId,
      });
      if (!loteSaldoCheck.ok) {
        throw new Error(
          formatTankaLoteSaldoViolations(loteSaldoCheck.violations) ||
            "Volume por lote excede o saldo disponível na tanka."
        );
      }

      const affectedEstoqueIds = [
        ...(editingTransbordo?.origens || []).map((o) => o.entrada_id),
        ...(origensPayload || []).map((o) => o.entrada_id),
      ];

      // Normaliza volumes (até 3 casas) mantendo soma destino = soma origem
      const dens = parseDensidade(data.densidade);
      let origens = (origensPayload || []).map((o) => {
        const lotesRet = (o.lotes_retirados || [])
          .map((l) => ({
            lote: l.lote || "",
            saldo_disponivel: roundVolume(l.saldo_disponivel || 0),
            volume_retirado: roundVolume(l.volume_retirado || 0),
          }))
          .filter((l) => l.volume_retirado > 0);
        const volume_retirado =
          lotesRet.length > 0
            ? roundVolume(lotesRet.reduce((s, l) => s + l.volume_retirado, 0))
            : roundVolume(o.volume_retirado);
        const embaladoOrigem =
          o.tipo_origem === "embalado" || Boolean(o.embalado);
        const um = o.unidade_medida || (embaladoOrigem ? "kg" : "L");
        let massaEmbaladoMassa = isUnidadeMassaEntrada(um)
          ? String(um).toLowerCase() === "lb"
            ? roundMass(volume_retirado * 0.453592)
            : roundMass(volume_retirado)
          : dens > 0
            ? roundMass(volume_retirado * dens)
            : roundMass(o.massa_retirada || 0);
        // Recupera saldo inteiro perdido no round-trip kg→L→kg (999,53 → 1.000).
        if (
          embaladoOrigem &&
          isUnidadeMassaEntrada(um) &&
          dens > 0 &&
          massaEmbaladoMassa > 0
        ) {
          const preferida =
            Number(o.saldo_atual) ||
            Number(o.massa_retirada) ||
            massaEmbaladoMassa;
          const litrosOp = litrosFromMassaKg(massaEmbaladoMassa, dens);
          const recovered = massaKgFromLitrosOperacionais(
            litrosOp,
            dens,
            preferida
          );
          if (recovered > 0) {
            massaEmbaladoMassa = recovered;
          }
        }
        const volumeEmbaladoPersistido =
          embaladoOrigem && isUnidadeMassaEntrada(um)
            ? String(um).toLowerCase() === "lb"
              ? roundMass(massaEmbaladoMassa / 0.453592)
              : roundMass(massaEmbaladoMassa)
            : volume_retirado;
        return {
          ...o,
          lote:
            lotesRet.find((l) => l.volume_retirado > 0)?.lote || o.lote || "",
          volume_retirado: volumeEmbaladoPersistido,
          unidade_medida: um,
          embalado: embaladoOrigem,
          // Fora da margem: preserva peso líquido informado (não L×dens residual).
          massa_retirada: embaladoOrigem
            ? massaEmbaladoMassa
            : resolveMassaOperacionalKg({
                volumeL: volume_retirado,
                densidade: dens,
                massaInformada: o.massa_retirada,
              }),
          ...(lotesRet.length > 0 ? { lotes_retirados: lotesRet } : {}),
        };
      });
      await conferirOrigensDoTransbordo({
        operacao: { densidade: data.densidade, origens },
        anterior:
          editingTransbordo ||
          (editingIdEarly &&
            transbordos.find((t) => String(t.id) === String(editingIdEarly))) ||
          null,
        transbordos,
        estoqueConhecido,
      });
      let destinos = (data.destinos || []).map((d) => {
        const volume_total = roundVolume(d.volume_total || d.volume || 0);
        const origemLinked = origens.find((o) => o._uid && o._uid === d.origem_uid);
        const embaladoMass =
          (origemLinked?.tipo_origem === "embalado" || origemLinked?.embalado) &&
          isUnidadeMassaEntrada(origemLinked?.unidade_medida || "kg");
        const pesoAuto = embaladoMass
          ? roundMass(volume_total)
          : dens > 0
            ? roundMass(volume_total * dens)
            : 0;
        return {
          ...d,
          volume: d.tipo_embalagem === "Vasilhame" || d.tipo_embalagem === "Tankagem" || isDestinoEstoqueEmbalado(d.tipo_embalagem)
            ? volume_total
            : roundVolume(d.volume || 0),
          volume_total,
          volume_por_embalagem: roundVolume(d.volume_por_embalagem || 0),
          quantidade_embalagens: isDestinoEstoqueEmbalado(d.tipo_embalagem)
            ? qtdEmbalagensFromVolume(volume_total, roundVolume(d.volume_por_embalagem || 0))
            : roundVolume(d.quantidade_embalagens || 0),
          tara: roundMass(d.tara || 0),
          // Granel: L × densidade; residual vs massa operacional é alinhado abaixo.
          peso_liquido: embaladoMass
            ? roundMass(d.peso_liquido || pesoAuto)
            : dens > 0
              ? pesoAuto
              : roundMass(d.peso_liquido || 0),
          peso_bruto: roundMass(d.peso_bruto || 0),
        };
      });

      // Ajuste fino: residual de arredondamento absorvido no último destino
      const sumOrig = origens.reduce((s, o) => s + o.volume_retirado, 0);
      const sumDest = destinos.reduce((s, d) => s + d.volume_total, 0);
      if (destinos.length > 0 && sumOrig !== sumDest) {
        const diff = sumOrig - sumDest;
        const last = destinos[destinos.length - 1];
        last.volume_total = Math.max(0, last.volume_total + diff);
        if (
          last.tipo_embalagem === "Vasilhame" ||
          last.tipo_embalagem === "Tankagem" ||
          isDestinoEstoqueEmbalado(last.tipo_embalagem)
        ) {
          last.volume = last.volume_total;
        }
        const origemLast = origens.find((o) => o._uid === last.origem_uid);
        const embaladoMassLast =
          (origemLast?.tipo_origem === "embalado" || origemLast?.embalado) &&
          isUnidadeMassaEntrada(origemLast?.unidade_medida || "kg");
        last.peso_liquido = embaladoMassLast
          ? roundMass(last.volume_total)
          : dens > 0
            ? roundMass(last.volume_total * dens)
            : last.peso_liquido;
      }

      const volume_total = origens.reduce((s, o) => s + o.volume_retirado, 0);
      const massaFromOrigens = roundMass(
        origens.reduce((s, o) => s + (Number(o.massa_retirada) || 0), 0) ||
          volume_total * dens
      );
      // Payload pode trazer massa operacional (peso líquido); respeita se residual.
      const massaPayload = roundMass(data.massa_total || 0);
      const massa_total =
        massaPayload > 0 &&
        Math.abs(massaPayload - massaFromOrigens) <= 1 + 1e-9
          ? massaPayload
          : massaFromOrigens;

      // Alinha massas das origens e destinos à massa operacional (fora da margem).
      if (massa_total > 0 && origens.length > 0) {
        if (origens.length === 1) {
          origens[0] = {
            ...origens[0],
            massa_retirada: massa_total,
          };
        } else {
          const alignedOrig = alignDestinosMassaToQuantidade(
            origens.map((o) => ({
              ...o,
              massa: Number(o.massa_retirada) || 0,
            })),
            massa_total
          );
          origens = alignedOrig.map(({ massa, ...rest }) => ({
            ...rest,
            massa_retirada: roundMass(massa),
          }));
        }
      }
      if (massa_total > 0 && destinos.length > 0) {
        const aligned = alignDestinosMassaToQuantidade(
          destinos.map((d) => ({
            ...d,
            massa: Number(d.peso_liquido) || 0,
            volume: Number(d.volume_total || d.volume) || 0,
          })),
          massa_total
        );
        destinos = aligned.map((d) => {
          const { massa, ...rest } = d;
          const peso = roundMass(massa);
          return {
            ...rest,
            peso_liquido: peso,
            peso_bruto: roundMass((Number(rest.tara) || 0) + peso),
          };
        });
      }
      // `id` fica fora do payload: no insert ele deve ser gerado pelo banco
      // (id: null violaria a constraint) e no update o alvo já é o editingId.
      const { id: _formId, ...dataSemId } = data;
      const payload = {
        ...dataSemId,
        origem_modulo: data.origem_modulo || 'TRANSBORDO',
        cliente_id: nullIfInvalidUuid(data.cliente_id),
        produto_id: resolveProdutoFkId(data, produtos),
        volume_total,
        massa_total,
        origens,
        destinos,
      };
      if (payload.operador_usuario_id) {
        payload.operador_usuario_id = String(payload.operador_usuario_id);
      } else {
        delete payload.operador_usuario_id;
      }

      // FIFO opera em litros; origem embalada em kg converte antes da alocação
      const origensFifo = expandOrigensForFifo(origens, dens).map((o) => {
        if (!isOrigemEmbaladoMassa(o) || !(dens > 0)) return o;
        const kg = roundMass(o.volume_retirado);
        return {
          ...o,
          volume_retirado: roundVolume(litrosFromMassaKg(kg, dens)),
          massa_retirada: kg,
        };
      });
      const destinosOperacionais = destinos.map((d) =>
        destinoParaOperacaoLitros(d, origens, dens)
      );

      const produtoFiltrado = !!produtos.find(
        (p) => p.id === payload.produto_id
      )?.filtrado;

      const filtroEmUso = produtoFiltrado ? await getFiltroEmUso(entities) : null;
      const filtroExtras = filtroEmUso
        ? { filtro_id: filtroEmUso.id, filtro_codigo: filtroEmUso.codigo || "" }
        : {};

      let savedTransbordo;
      let codigo;
      const editingId = editingTransbordo?.id || data.id || null;
      const existingForEdit =
        editingTransbordo ||
        (editingId ? transbordos.find((t) => t.id === editingId) : null);

      let previousOwned = [];
      /** Análises (SAE/partículas) a reaplicar após recriar tanques do OP. */
      let filtracaoAnalisesPreservadas = { byKey: new Map(), ordered: [] };
      if (editingId && existingForEdit) {
        codigo = existingForEdit.codigo_transbordo;
        // Reverte top-ups de fracionados feitos por este transbordo antes de reaplicar
        await revertTopUpsDoTransbordo({
          transbordo: existingForEdit,
          vasilhamesList: vasilhames,
          densFallback: dens,
          produtoFiltrado,
          filtroExtras,
          db: entities,
        });

        savedTransbordo = await saveTransbordoRow(entities, payload, editingId);
        // Ids atuais, antes de recriar: saídas já validadas apontam para eles.
        // Mantém os registros antigos no banco até os novos serem criados com sucesso
        // para evitar perda total dos vasilhames em caso de falha/timeout no bulkCreate.
        previousOwned = (vasilhames || []).filter(
          (v) => v?.transbordo_id && v.transbordo_id === editingId
        );
        // Preserva SAE/partículas antes do delete+recreate (evita voltar a Pendente).
        // Sem essa cópia a análise já lançada seria perdida: a falha interrompe a edição.
        filtracaoAnalisesPreservadas = await snapshotFiltracaoAnalises(entities, {
          vasilhameIds: previousOwned.map((v) => v.id).filter(Boolean),
          transbordoId: editingId,
        });
      } else {
        codigo = await allocateTransbordoCodigo(transbordos);
        savedTransbordo = await saveTransbordoRow(
          entities,
          {
            ...payload,
            codigo_transbordo: codigo,
          },
          null
        );
      }

      // FIFO: composição por destino → cria ou atualiza vasilhames / estoque embalado
      // Com multi-lote na origem, o 1º lote informado vai ao 1º destino, e assim por diante.
      const { destinoCompositions } = calculateFIFOAllocation(
        origensFifo,
        destinosOperacionais,
        dens
      );
      // Lastreia cada fatia FIFO ao id do registro de estoque.
      // Origem tanka: entrada_id / estoque_id podem ser o isotanque — não gravar
      // como estoque_id (zerava Saldo Tanque). O lastro real da tanka misturada
      // é resolvido em runtime por computeTankaFifoVasilhameShares.
      for (const comp of destinoCompositions) {
        for (const c of comp) {
          const o = origensFifo[c.origem_index];
          const tipoOrigem = o?.tipo_origem || "";
          let estoqueId = null;
          if (tipoOrigem === "tanka") {
            const raw =
              o?.estoque_id != null && String(o.estoque_id).trim() !== ""
                ? String(o.estoque_id).trim()
                : "";
            const tankaRef = String(o?.tanka_id || o?.entrada_id || "").trim();
            // Só aceita estoque_id se NÃO for o próprio id da tanka.
            if (raw && raw !== tankaRef) estoqueId = raw;
          } else {
            estoqueId =
              o?.estoque_id ||
              o?.entrada_id ||
              null;
          }
          if (estoqueId) {
            c.estoque_id = estoqueId;
            c.entrada_id = estoqueId;
          } else {
            delete c.estoque_id;
            delete c.entrada_id;
          }
          // FIFO já opera em litros (origensFifo / destinosOperacionais).
          // Embalado: recupera massa do saldo (917 L → 1.000 kg, não 999,53).
          const origemEmbaladoMassa =
            (o?.tipo_origem === "embalado" || o?.embalado) &&
            isUnidadeMassaEntrada(o?.unidade_medida || "kg");
          if (origemEmbaladoMassa && dens > 0) {
            const preferida =
              Number(o?.massa_retirada) || Number(o?.saldo_atual) || 0;
            c.quantidade_kg = massaKgFromLitrosOperacionais(
              Number(c.quantidade_l) || 0,
              dens,
              preferida
            );
          }
        }
      }

      // Recarrega vasilhames atuais (após possível revert)
      const allVasilhamesAtuais = await entities.vasilhames.list();
      const previousOwnedIds = new Set(
        [
          ...(previousOwned || []),
          ...(editingId && existingForEdit
            ? allVasilhamesAtuais.filter(
                (v) => v?.transbordo_id && v.transbordo_id === editingId
              )
            : []),
        ]
          .map((v) => v?.id)
          .filter(Boolean)
      );
      const vasilhamesAtuais = allVasilhamesAtuais.filter((v) => {
        if (previousOwnedIds.has(v.id)) return false;
        // O registro aprovado ainda está No Pátio até a materialização terminar.
        // Ele não é o tanque de destino: reaproveitá-lo ou unificá-lo apagava a validação.
        if (
          excludeValidacaoId &&
          String(v.id) === String(excludeValidacaoId)
        ) {
          return false;
        }
        return true;
      });

      const vasilhameRecords = [];
      // Destinos do mesmo OP na mesma placa acumulam no mesmo tanque.
      const sessionByPlaca = new Map();
      for (let destinoIndex = 0; destinoIndex < destinosOperacionais.length; destinoIndex++) {
        const d = destinosOperacionais[destinoIndex];
        const comp = destinoCompositions[destinoIndex] || [];

        // IBC / Tambor / Bombona → Vasilhames (placa sintética), sem Estoque
        if (isDestinoEstoqueEmbalado(d.tipo_embalagem)) {
          vasilhameRecords.push(
            buildVasilhameBase(
              payload,
              codigo,
              savedTransbordo,
              d,
              destinoIndex,
              comp
            )
          );
          continue;
        }

        if (!TIPOS_VASILHAME.has(d.tipo_embalagem)) continue;

        // Vários destinos no mesmo tanque (placa ou barril) entram no mesmo registro.
        if (d.tipo_embalagem === "Vasilhame" && (d.placa || d.barril)) {
          const key = placaKey(d.placa, d.barril);
          const session = sessionByPlaca.get(key);

          if (session?.kind === "new") {
            const rec = vasilhameRecords[session.index];
            vasilhameRecords[session.index] = {
              ...rec,
              ...applyAdditionalDestino(rec, {
                addVolume: d.volume_total || d.volume || 0,
                comp,
                tara: d.tara,
                fracionado: d.fracionado,
                codigo,
                data: payload.data || null,
                dens,
              }),
              observacao: mergeObservacao(rec.observacao, d.observacao),
            };
            continue;
          }

          const existing =
            session?.kind === "existing"
              ? session.row
              : findTanquePatioParaComplemento(vasilhamesAtuais, {
                  placa: d.placa,
                  barril: d.barril,
                  id: d.vasilhame_existente_id,
                }) ||
                // Nunca cria 2ª linha No Pátio na mesma placa (ex.: T649 5.000 L
                // ao lado de T639 fracionado 3.124 L).
                findTanqueNoPatioDuplicado(vasilhamesAtuais, {
                  placa: d.placa,
                  barril: d.barril,
                });

          if (existing) {
            const next = applyAdditionalDestino(existing, {
              addVolume: d.volume_total || d.volume || 0,
              comp,
              tara: d.tara,
              fracionado: d.fracionado,
              codigo,
              data: payload.data || null,
              dens,
            });
            const sharedTank =
              existing.transbordo_id &&
              existing.transbordo_id !== savedTransbordo.id;
            // Ao completar fracionado, mantém o ID do tanque fracionado
            // (último registro com número OP), nunca troca por "-" nem pelo OP novo.
            const numeroOpPreservado =
              resolveVasilhameNumeroOp(existing) || codigo;
            let updatedTopUp;
            try {
              updatedTopUp = await entities.vasilhames.update(existing.id, {
                ...next,
                numero_op: numeroOpPreservado,
                ...(sharedTank ? { transbordo_id: null } : {}),
                produto_id:
                  nullIfInvalidUuid(payload.produto_id) ||
                  nullIfInvalidUuid(existing.produto_id),
                produto_nome:
                  nomeProdutoRegistroTransbordo({
                    ...payload,
                    produto_nome: payload.produto_nome || existing.produto_nome,
                    produto_codigo:
                      payload.produto_codigo || existing.produto_codigo,
                  }) ||
                  existing.produto_nome,
                produto_codigo: payload.produto_codigo || existing.produto_codigo,
                cliente_id:
                  nullIfInvalidUuid(payload.cliente_id) ||
                  nullIfInvalidUuid(existing.cliente_id),
                cliente_nome: payload.cliente_nome || existing.cliente_nome,
                densidade: payload.densidade || existing.densidade,
                lacres: d.lacres || existing.lacres || "",
                eslinga: d.eslinga || existing.eslinga || "",
                gps: d.gps || existing.gps || "",
                menor_teste: nullIfEmpty(d.menor_teste) || existing.menor_teste,
                observacao: mergeObservacao(existing.observacao, d.observacao),
                responsavel:
                  (payload.operadores || []).join(", ") || existing.responsavel,
                status: "No Pátio",
              });
            } catch (err) {
              rethrowIfMissingObservacao(err);
            }
            const row = {
              ...existing,
              ...next,
              ...(updatedTopUp || {}),
              numero_op: numeroOpPreservado,
              codigo: numeroOpPreservado,
              ...(sharedTank ? { transbordo_id: null } : {}),
            };
            sessionByPlaca.set(key, { kind: "existing", row });
            const idxAtual = vasilhamesAtuais.findIndex((v) => v.id === existing.id);
            if (idxAtual >= 0) vasilhamesAtuais[idxAtual] = row;
            if (produtoFiltrado) {
              await upsertFiltracaoForVasilhame(
                entities,
                updatedTopUp || {
                  ...row,
                  codigo: existing.codigo || codigo,
                  transbordo_id: existing.transbordo_id || savedTransbordo.id,
                },
                { codigo, transbordo_id: savedTransbordo.id, ...filtroExtras }
              );
            }
            continue;
          }
        }

        const cadastroCapacidade =
          d.tipo_embalagem === "Vasilhame"
            ? capacidadeCadastroVasilhame(
                d.placa,
                d.barril,
                allVasilhamesAtuais
              )
            : null;
        const createdBase = buildVasilhameBase(
          payload,
          codigo,
          savedTransbordo,
          d,
          destinoIndex,
          comp,
          cadastroCapacidade
        );
        vasilhameRecords.push(createdBase);
        if (d.tipo_embalagem === "Vasilhame" && (d.placa || d.barril)) {
          sessionByPlaca.set(placaKey(d.placa, d.barril), {
            kind: "new",
            index: vasilhameRecords.length - 1,
          });
        }
      }

      // Bombona/IBC/Tambor do mesmo OP → 1 linha com quantidade total
      const vasilhamesParaCriar =
        consolidateUnitarioVasilhameRecords(vasilhameRecords);

      let createdVasilhames = [];
      if (vasilhamesParaCriar.length > 0) {
        try {
          createdVasilhames = await entities.vasilhames.bulkCreate(
            vasilhamesParaCriar
          );
        } catch (err) {
          rethrowIfMissingObservacao(err);
        }
        const replacements = [];
        for (const old of previousOwned || []) {
          const unitario = isDestinoEstoqueEmbalado(old.tipo);
          const created = (createdVasilhames || []).find((row) => {
            if (!unitario) {
              return sameTanqueIdentity(row.placa, row.barril, old.placa, old.barril);
            }
            // O OP agrega por tipo; a placa sintética muda com a quantidade.
            return row.tipo === old.tipo &&
              (old.produto_codigo
                ? row.produto_codigo === old.produto_codigo
                : row.produto_id === old.produto_id) &&
              row.cliente_id === old.cliente_id;
          });
          if (created && created.id !== old.id) {
            replacements.push({ from: old.id, to: created.id });
          }
        }
        if (replacements.length > 0) {
          await Promise.all([
            relinkSaidasVasilhameIds(replacements, entities),
            relinkReservasVasilhamesTransbordo(replacements, entities),
          ]);
        }
      }

      // Só remove os registros antigos do OP DEPOIS que os novos foram gravados e
      // revinculados, impedindo que uma falha/timeout deixe o transbordo sem vasilhames.
      if (editingId && existingForEdit) {
        const createdIdSet = new Set(
          (createdVasilhames || []).map((row) => row?.id).filter(Boolean)
        );
        const idsToDelete = [...previousOwnedIds].filter(
          (oldId) => !createdIdSet.has(oldId)
        );
        for (const oldId of idsToDelete) {
          await entities.vasilhames.delete(oldId);
        }
        await entities.filtracoes.deleteMany({ transbordo_id: editingId });
        await deleteEstoqueDoTransbordo(editingId, entities);
      }

      if (produtoFiltrado && createdVasilhames.length > 0) {
        const filtracaoRecords = createdVasilhames
          .filter(isFiltracaoElegivel)
          .map((v) => {
            const analisePreservada = takePreservedFiltracaoAnalise(
              filtracaoAnalisesPreservadas,
              v
            );
            const extrasFiltracao = {
              codigo,
              transbordo_id: savedTransbordo.id,
              ...filtroExtras,
              ...analisePreservada,
            };
            if (!filtracaoTemSae(analisePreservada) && filtroExtras.filtro_id) {
              extrasFiltracao.filtro_id = filtroExtras.filtro_id;
              extrasFiltracao.filtro_codigo = filtroExtras.filtro_codigo || "";
            }
            return buildFiltracaoFromVasilhame(v, extrasFiltracao);
          });
        if (filtracaoRecords.length > 0) {
          await entities.filtracoes.bulkCreate(filtracaoRecords);
        }
      }

      // Unifica tanques duplicados no pátio (mesma placa)
      const afterSave = await entities.vasilhames.list();
      await unifyDuplicateVasilhames(afterSave, entities, {
        beforeDelete: async (pairs) => {
          await relinkSaidasVasilhameIds(pairs, entities);
          await relinkReservasVasilhamesTransbordo(pairs, entities);
        },
      });
      await syncFracionadoDosDestinos(destinosOperacionais, {
        produtoFiltrado,
        filtroExtras,
        codigo,
        transbordoId: savedTransbordo.id,
        db: entities,
      });

      // Origem tankagem: baixa volume + composição no vasilhame (parcial ou total)
      await syncTankaVasilhamesAfterOrigem({
        origens,
        destinos,
        dataSaida: payload.data,
        isotanques,
        transbordos,
        editingTransbordoId: editingId || editingTransbordo?.id || null,
        entities,
        vasilhamesList: afterSave,
      });

      // Origem vasilhame: baixa volume e composição por lote
      await syncOrigemVasilhameSaldos({
        origens,
        dens,
        entities,
        vasilhamesList: afterSave,
        dataSaida: payload.data,
      });

  return { savedTransbordo, affectedEstoqueIds, produtoFiltrado, filtroEmUso };
}

/**
 * Grava o transbordo e tudo o que depende dele. Se uma etapa falha, as anteriores
 * são desfeitas. O saldo do estoque é derivado e vem depois: se só ele falhar, o
 * transbordo está gravado e o retorno traz `avisos`, para ninguém lançar de novo.
 */
export async function persistTransbordo(params) {
  const editingId = params.editingTransbordo?.id || null;
  // Outro usuário pode ter transbordado do mesmo lote depois que a tela abriu.
  const transbordos = params.listasAtuais
    ? params.transbordos
    : mesclarComBanco(params.transbordos, await entities.transbordos.list());
  let entrada = { ...params, transbordos };
  if (editingId) {
    // A lista da tela pode estar desatualizada; desfazer aportes sobre ela erraria o volume.
    const [atual, vasilhames] = await Promise.all([
      transbordoAtual(params.editingTransbordo),
      entities.vasilhames.list(),
    ]);
    entrada = { ...entrada, editingTransbordo: atual, vasilhames };
  }

  const { savedTransbordo, affectedEstoqueIds, produtoFiltrado, filtroEmUso } =
    await comCompensacao((compensacao) =>
      gravarTransbordo(entrada, entidadesComDesfazer(entities, compensacao))
    );

  const avisos = await atualizarSaldosAposTransbordo(affectedEstoqueIds);

  // Top-up e unificação de placa alteram o tanque depois do espelho inicial.
  // Realinha o volume da filtração ao conteúdo que a tela de Vasilhames exibe.
  try {
    await alignFiltracoesComVasilhames(entities, {
      vasilhames: await entities.vasilhames.list(),
      transbordos: params.transbordos || [],
    });
    if (produtoFiltrado && filtroEmUso) {
      await vincularFiltroPendenteAoFiltroEmUso(entities, filtroEmUso);
    }
  } catch (err) {
    console.error("[Transbordo] Falha ao alinhar volume das filtrações:", err);
    avisos.push("O volume na tela de Filtração não foi atualizado.");
  }

  invalidateTransbordoWorkspaceCache();
  return { ...savedTransbordo, avisos };
}

/** Relê o transbordo e recusa se ele sumiu ou mudou desde que a tela carregou. */
export async function transbordoAtual(vista) {
  const atual = await entities.transbordos.get(vista.id);
  const mudou =
    atual?.updated_at && vista.updated_at && atual.updated_at !== vista.updated_at;
  if (!atual || mudou) {
    throw new Error(
      "Este transbordo foi alterado ou excluído por outro usuário. Atualize a página. Nada foi gravado."
    );
  }
  return atual;
}

/** Recalcula os saldos depois da gravação; devolve o aviso em vez de falhar. */
export async function atualizarSaldosAposTransbordo(estoqueIds) {
  try {
    await syncEstoqueSaldos(estoqueIds);
    return [];
  } catch (err) {
    console.error("[Transbordo] Falha ao recalcular o saldo do estoque:", err);
    return [
      "O saldo do estoque não foi recalculado. Não lance de novo; abra e salve o registro para recalcular.",
    ];
  }
}
