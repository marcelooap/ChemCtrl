import { chemflowSupabase } from "@/services/supabase/chemflow";
import { entities } from "@transbordo/services/entities";
import { createGranelEntrada } from "@transbordo/lib/createGranelEntrada";
import { createEntradaCompleta } from "@transbordo/lib/createEntradaCompleta";
import { persistTransbordo } from "@transbordo/lib/persistTransbordo";
import { conferirOrigensDoTransbordo } from "@transbordo/lib/travaQuantidade";
import {
  getLoteQuantidadeDeclarada,
  kgToLoteUnidade,
  litrosToGal,
  loteQuantidadeEstoque,
  loteUnidadeEstoque,
} from "@transbordo/lib/conversao";
import { listTankas } from "@transbordo/lib/cadastroTankaCentral";
import {
  ORIGEM_INDUSTRIALIZACAO,
  produtoIdentityKey,
} from "@transbordo/lib/cadastroProdutosCentral";
import {
  litrosFromMassaKg,
  parseDensidade,
  roundMass,
  roundVolume,
} from "@transbordo/lib/format";
import { normalizeUnidadeEntrada } from "@transbordo/lib/estoqueSaldo";
import {
  VALIDACAO_MODULO,
  VALIDACAO_STATUS,
  VALIDACAO_TABELA,
  ORIGEM_OPERACAO,
  DESTINO_OPERACAO,
  inferDestinoOperacao,
  resolveDestinoEValidacao,
  listValidacoesUnificadas,
  getValidacaoUnificadaById,
  aprovarRegistroValidacaoAtomico,
  excluirValidacaoUnificada,
  presentEstoqueAsValidacao,
  presentVasilhameAsValidacao,
} from "@shared/services/validacaoUnificada";
import {
  isCabecalhoHistoricoValidacao,
  isCabecalhoValidacaoVasilhame,
} from "@shared/services/validacaoUnificadaRules";
import { isOrigemEmbaladoMassa } from "@transbordo/lib/vasilhameComposicao";
import { isEstoqueProdutoAcabadoIndustrializacao } from "@transbordo/lib/produtoAcabadoIndustrializacao";
import { resolveProdutoHeaderPatch } from "@transbordo/lib/validacaoProduto";
import { sincronizarLoteGranelEditado } from "@shared/lib/loteGranelValidacao";

/**
 * Validação de operações vindas da Ordem de Transbordo.
 *
 * A tela `Painel → Ordem de Transbordo` grava aqui um registro "pendente".
 * A tela `Transbordo → Validação` confere, edita e valida — só nesse momento
 * o sistema roda os fluxos existentes (createGranelEntrada / persistTransbordo).
 *
 * Idempotência:
 *   A aprovação atômica (`PENDENTE` → `VALIDADO`) é o claim. Se a materialização
 *   do transbordo falhar depois da aprovação, um novo clique retoma só a
 *   persistência (não trata como erro de "já validado").
 */

const PLACEHOLDER_PREFIX = "__PENDING_GRANEL__";

const nullIfEmpty = (v) => (v === "" || v === undefined ? null : v);

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** IDs sintéticos Ind / não-UUID → null (FK uuid). */
function nullIfInvalidUuid(value) {
  if (value === "" || value === undefined || value === null) return null;
  const raw = String(value).trim();
  if (!raw || raw.toLowerCase().startsWith("ind-")) return null;
  return UUID_RE.test(raw) ? raw : null;
}

function sanitizeFkIdsInPayload(payload) {
  if (!payload || typeof payload !== "object") return payload;
  return {
    ...payload,
    cliente_id: nullIfInvalidUuid(payload.cliente_id),
    produto_id: nullIfInvalidUuid(payload.produto_id),
  };
}

/**
 * Constrói o objeto que o TransbordoModal aceita como `prefillEntrada` para
 * o fluxo GRANEL na Ordem de Transbordo — sem gravar Entrada no banco.
 * Os IDs são placeholders (`__PENDING_GRANEL__::N`) e serão substituídos
 * pelos IDs reais de `t_estoque` na hora da validação.
 */
export function buildGranelPrefillFromPayload(granelPayload) {
  if (!granelPayload) return null;
  const lotes = Array.isArray(granelPayload.lotes) && granelPayload.lotes.length
    ? granelPayload.lotes
    : [
        {
          lote: granelPayload.lote || "",
          densidade: granelPayload.densidade || "",
          quantidade: granelPayload.quantidade || 0,
          unidade_medida: granelPayload.unidade_medida || "kg",
        },
      ];

  const nf = (granelPayload.nota_fiscal || "").trim();
  const pendingCodigo = nf ? `GRANEL (NF ${nf})` : "GRANEL (pendente)";

  const savedEstoques = lotes.map((lote, i) => ({
    id: `${PLACEHOLDER_PREFIX}::${i}`,
    entrada_id: `${PLACEHOLDER_PREFIX}::${i}`,
    entrada_codigo: pendingCodigo,
    cliente_id: granelPayload.cliente_id,
    cliente_nome: granelPayload.cliente_nome,
    produto_id: lote.produto_id || granelPayload.produto_id,
    produto_nome: lote.produto_nome || granelPayload.produto_nome,
    produto_codigo: lote.produto_codigo || granelPayload.produto_codigo,
    lote: lote.lote || "",
    densidade: lote.densidade || granelPayload.densidade,
    saldo_inicial: lote.quantidade || 0,
    quantidade: lote.quantidade || 0,
    saldo_final: lote.quantidade || 0,
    saldo_atual: lote.quantidade || 0,
    lotes: [
      {
        lote: lote.lote,
        quantidade: lote.quantidade,
        unidade_medida: lote.unidade_medida,
        densidade: lote.densidade,
      },
    ],
  }));

  return {
    ...granelPayload,
    id: PLACEHOLDER_PREFIX,
    entrada_codigo: pendingCodigo,
    savedEstoques,
  };
}

/**
 * Reidrata o prefill a partir dos payloads persistidos na validação,
 * para reabrir o modal em modo edição preservando as origens/destinos.
 */
export function buildEditingTransbordoFromValidacao(validacao) {
  if (!validacao?.transbordo_payload) return null;
  return {
    id: null, // sempre "novo" — a persistência real acontece na validação
    ...validacao.transbordo_payload,
  };
}

function toFiniteQty(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function unidadeLoteGranel(lote, granelPayload) {
  return lote?.unidade_medida || granelPayload?.unidade_medida || "kg";
}

function densidadeLoteGranel(lote, granelPayload) {
  return lote?.densidade || granelPayload?.densidade || "";
}

/**
 * Origem embalada em kg/lb persiste `volume_retirado` na UOM de massa.
 * Para exibição/operacional da Ordem, o resumo é sempre em litros.
 */
function volumeOrigemParaLitros(origem, dens) {
  const raw = Number(origem?.volume_retirado) || 0;
  if (!(raw > 0)) return 0;
  if (!isOrigemEmbaladoMassa(origem) || !(dens > 0)) {
    return roundVolume(raw);
  }

  const massaInformada = Number(origem?.massa_retirada) || 0;
  if (massaInformada > 0) {
    return roundVolume(litrosFromMassaKg(massaInformada, dens));
  }

  const um = normalizeUnidadeEntrada(origem?.unidade_medida || "kg");
  const kg = um === "lb" ? roundMass(raw * 0.453592) : roundMass(raw);
  return roundVolume(litrosFromMassaKg(kg, dens));
}

/**
 * Quantidade/unidade para exibição e resumo da validação.
 *
 * Granel: unidade e quantidade informadas no recebimento. Se a pesagem
 * ficou fora da margem, usa o peso líquido — convertido para a UOM
 * original quando ela não é kg.
 * Demais transbordos: sempre volume em L (origem embalada em kg/lb
 * é convertida via densidade — nunca exibir massa rotulada como L).
 */
export function resumoQuantidadeValidacao(validacao) {
  const granel = validacao?.granel_payload;
  const transbordo = validacao?.transbordo_payload;
  const isEntrada = validacao?.tipo === "entrada";
  const isExpedicao = validacao?.tipo === "expedicao";
  const isGranel =
    !isExpedicao &&
    (validacao?.tipo === "granel_transbordo" ||
      validacao?.origem_tipo === "granel");

  if (isExpedicao && transbordo) {
    const origins = Array.isArray(transbordo.origins) ? transbordo.origins : [];
    const destinos = Array.isArray(transbordo.destinations)
      ? transbordo.destinations
      : Array.isArray(transbordo.destinos)
        ? transbordo.destinos
        : [];
    const fromOrigins = origins.reduce(
      (s, o) => s + (Number(o.volume_used) || 0),
      0
    );
    const fromDests = destinos.reduce(
      (s, d) => s + (Number(d.volume) || 0),
      0
    );
    const fromOrigensChem = Array.isArray(transbordo.origens)
      ? transbordo.origens.reduce(
          (s, o) => s + (Number(o.volume_retirado) || 0),
          0
        )
      : 0;
    const quantidade =
      fromOrigins > 0
        ? fromOrigins
        : fromDests > 0
          ? fromDests
          : fromOrigensChem;
    return { quantidade, unidade_medida: "L" };
  }

  if (isEntrada && granel) {
    const lotes = Array.isArray(granel.lotes) && granel.lotes.length
      ? granel.lotes
      : [granel];
    const unidade = lotes[0]?.unidade_medida || granel.unidade_medida || "";
    const quantidade = lotes.reduce(
      (s, l) => s + (Number(l.quantidade) || 0),
      0
    );
    return { quantidade, unidade_medida: unidade };
  }

  if (isGranel && granel) {
    const lote = Array.isArray(granel.lotes) && granel.lotes.length
      ? granel.lotes[0]
      : granel;
    const unidade = unidadeLoteGranel(lote, granel);
    const densidade = densidadeLoteGranel(lote, granel);
    const foraMargem = granel.granel_margem === "fora";

    if (foraMargem) {
      const convertida = toFiniteQty(lote?.quantidade);
      if (convertida > 0) {
        return { quantidade: convertida, unidade_medida: unidade };
      }
      return {
        quantidade: kgToLoteUnidade(
          granel.granel_peso_liquido,
          unidade,
          densidade
        ),
        unidade_medida: unidade,
      };
    }

    const declarada = toFiniteQty(getLoteQuantidadeDeclarada(lote));
    if (declarada > 0) {
      return { quantidade: declarada, unidade_medida: unidade };
    }
    const fallback = toFiniteQty(lote?.quantidade);
    return {
      quantidade: fallback,
      unidade_medida: unidade,
    };
  }

  const origens = transbordo?.origens || [];
  const dens = parseDensidade(
    transbordo?.densidade ||
      granel?.densidade ||
      validacao?.densidade ||
      ""
  );
  const totalVol = origens.reduce(
    (s, o) => s + volumeOrigemParaLitros(o, dens),
    0
  );
  if (totalVol > 0) {
    return { quantidade: totalVol, unidade_medida: "L" };
  }

  // Fallback: volume_total de embalado em massa também está em kg/lb.
  const volumeTotal = Number(transbordo?.volume_total) || 0;
  if (
    volumeTotal > 0 &&
    dens > 0 &&
    origens.some(isOrigemEmbaladoMassa)
  ) {
    const massaTotal = Number(transbordo?.massa_total) || 0;
    const kg =
      massaTotal > 0
        ? roundMass(massaTotal)
        : (() => {
            const um = normalizeUnidadeEntrada(
              origens.find(isOrigemEmbaladoMassa)?.unidade_medida || "kg"
            );
            return um === "lb"
              ? roundMass(volumeTotal * 0.453592)
              : roundMass(volumeTotal);
          })();
    return {
      quantidade: roundVolume(litrosFromMassaKg(kg, dens)),
      unidade_medida: "L",
    };
  }

  return { quantidade: roundVolume(volumeTotal), unidade_medida: "L" };
}
/** Junta lotes das origens (e lotes_retirados) para o resumo da validação. */
export function lotesLabelFromOrigens(origens = []) {
  const names = [];
  for (const o of origens || []) {
    const retirados = (o.lotes_retirados || [])
      .filter((l) => Number(l.volume_retirado) > 0)
      .map((l) => String(l.lote || "").trim())
      .filter(Boolean);
    if (retirados.length > 0) {
      for (const n of retirados) {
        if (!names.includes(n)) names.push(n);
      }
      continue;
    }
    const lote = String(o.lote || "").trim();
    if (!lote) continue;
    for (const part of lote.split(/\s*\/\s*/)) {
      const p = part.trim();
      if (p && !names.includes(p)) names.push(p);
    }
  }
  return names.join(" / ");
}

function extractResumo(tipo, granelPayload, transbordoPayload) {
  const qty = resumoQuantidadeValidacao({
    tipo,
    origem_tipo:
      tipo === "granel_transbordo"
        ? "granel"
        : tipo === "entrada"
          ? granelPayload?.lotes?.[0]?.tipo_recebimento || null
          : null,
    granel_payload: granelPayload,
    transbordo_payload: transbordoPayload,
  });
  const lote =
    (tipo === "granel_transbordo" || tipo === "entrada") && granelPayload
      ? granelPayload.lote || granelPayload.lotes?.[0]?.lote || ""
      : lotesLabelFromOrigens(transbordoPayload?.origens) ||
        transbordoPayload?.origens?.[0]?.lote ||
        "";
  return { lote, ...qty };
}

/**
 * Modelo para reabrir o OrdemTransbordoEnvaseModal a partir de uma validação
 * pendente (mesma UX da Ordem de Transbordo).
 */
function asPayloadObject(v) {
  if (v == null) return null;
  if (typeof v === "string") {
    try {
      const parsed = JSON.parse(v);
      return typeof parsed === "object" && parsed != null ? parsed : null;
    } catch {
      return null;
    }
  }
  return typeof v === "object" ? v : null;
}

function tanqueKeyFracionado(placa, barril) {
  return `${String(placa || "").trim().toUpperCase()}|${String(barril || "")
    .trim()
    .toUpperCase()}`;
}

function normNomeFracionado(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function normCodigoFracionado(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (/[a-zA-Z]/.test(raw)) return normNomeFracionado(raw);
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  return digits.replace(/^0+/, "") || "0";
}

function matchesProdutoFracionado(
  rowProdutoId,
  rowProdutoNome,
  produtoId,
  produtoNome,
  {
    produtoNomes = [],
    produtoCodigos = [],
    rowProdutoCodigo = "",
  } = {}
) {
  if (
    produtoId &&
    rowProdutoId &&
    String(rowProdutoId) === String(produtoId)
  ) {
    return true;
  }

  const acceptedNomes = [
    produtoNome,
    ...(Array.isArray(produtoNomes) ? produtoNomes : []),
  ]
    .map(normNomeFracionado)
    .filter(Boolean);
  const rowNome = normNomeFracionado(rowProdutoNome);
  if (rowNome && acceptedNomes.includes(rowNome)) return true;
  // Variantes de PA Reda (ex.: "RO SC F656 BAIXO TEOR" vs alias canônico).
  if (rowNome) {
    for (const accepted of acceptedNomes) {
      const token = accepted.match(/\bf(?:656|611)\b/)?.[0];
      if (token && rowNome.includes(token)) return true;
    }
  }

  const acceptedCodigos = [
    ...(Array.isArray(produtoCodigos) ? produtoCodigos : []),
  ]
    .map(normCodigoFracionado)
    .filter(Boolean);
  const rowCod = normCodigoFracionado(rowProdutoCodigo);
  if (rowCod && acceptedCodigos.includes(rowCod)) return true;

  return false;
}

function isFracionadoPatioRow(
  v,
  produtoId,
  produtoNome,
  { produtoNomes = [], produtoCodigos = [] } = {}
) {
  return (
    v?.fracionado === true &&
    (v?.status || "No Pátio") === "No Pátio" &&
    matchesProdutoFracionado(
      v?.produto_id,
      v?.produto_nome,
      produtoId,
      produtoNome,
      {
        produtoNomes,
        produtoCodigos,
        rowProdutoCodigo: v?.produto_codigo || v?.codigo || "",
      }
    )
  );
}

/**
 * Tanques fracionados elegíveis para auto-preenchimento no envase:
 * - já no pátio (vasilhames.fracionado)
 * - OU destino Vasilhame fracionado em validação ainda pendente
 *
 * Pendências posteriores que completam o mesmo tanque (fracionado=false)
 * removem a sugestão. Volume acumula aportes pendentes sobre o saldo do pátio.
 *
 * @param {object} params
 * @param {object[]} [params.vasilhames]
 * @param {object[]} [params.validacoesPendentes]
 * @param {string} [params.produtoId]
 * @param {string} [params.produtoNome]
 * @param {string[]} [params.produtoNomes] aliases adicionais (ex.: PA Reda)
 * @param {string[]} [params.produtoCodigos] códigos aceitos (ex.: 18068 / 018066)
 * @param {string|null} [params.excludeValidacaoId]  ignora a validação em edição
 */
export function resolveFracionadosParaEnvase({
  vasilhames = [],
  validacoesPendentes = [],
  produtoId,
  produtoNome,
  produtoNomes = [],
  produtoCodigos = [],
  excludeValidacaoId = null,
} = {}) {
  const produtoMatchOpts = { produtoNomes, produtoCodigos };
  const byKey = new Map();

  for (const v of vasilhames || []) {
    if (!isFracionadoPatioRow(v, produtoId, produtoNome, produtoMatchOpts)) continue;
    const key = tanqueKeyFracionado(v.placa, v.barril);
    if (key === "|") continue;
    byKey.set(key, {
      ...v,
      _fromValidacaoPendente: false,
    });
  }

  const pendentes = (validacoesPendentes || [])
    .filter(
      (v) =>
        v &&
        v.status === "pendente" &&
        (!excludeValidacaoId || String(v.id) !== String(excludeValidacaoId))
    )
    .slice()
    .sort(
      (a, b) =>
        new Date(a.created_at || a.created_date || a.data || 0).getTime() -
        new Date(b.created_at || b.created_date || b.data || 0).getTime()
    );

  for (const val of pendentes) {
    const payload = asPayloadObject(val.transbordo_payload) || {};
    const pId = payload.produto_id || val.produto_id;
    const pNome = payload.produto_nome || val.produto_nome;
    const pCod = payload.produto_codigo || val.produto_codigo || "";
    if (
      !matchesProdutoFracionado(pId, pNome, produtoId, produtoNome, {
        ...produtoMatchOpts,
        rowProdutoCodigo: pCod,
      })
    ) {
      continue;
    }

    const destinos = Array.isArray(payload.destinos) ? payload.destinos : [];
    destinos.forEach((d, idx) => {
      if ((d?.tipo_embalagem || "") !== "Vasilhame") return;
      const key = tanqueKeyFracionado(d.placa, d.barril);
      if (key === "|") return;

      const volDest = roundVolume(d.volume_total || d.volume || 0);
      const existing = byKey.get(key);

      if (d.fracionado === true) {
        const baseVol = existing ? roundVolume(existing.volume || 0) : 0;
        const fromPatio = existing && !existing._fromValidacaoPendente;
        byKey.set(key, {
          id: fromPatio
            ? existing.id
            : `pending-fracionado:${val.id}:${idx}`,
          placa: String(d.placa || existing?.placa || "").trim(),
          barril: String(d.barril || existing?.barril || "").trim(),
          tara: d.tara ?? existing?.tara ?? 0,
          lacres: d.lacres ?? existing?.lacres ?? "",
          eslinga: d.eslinga ?? existing?.eslinga ?? "",
          gps: d.gps ?? existing?.gps ?? "",
          menor_teste: d.menor_teste ?? existing?.menor_teste ?? "",
          observacao: d.observacao ?? existing?.observacao ?? "",
          volume: roundVolume(baseVol + volDest),
          capacidade: existing?.capacidade,
          fracionado: true,
          status: "No Pátio",
          produto_id: pId || existing?.produto_id || produtoId || null,
          produto_nome: pNome || existing?.produto_nome || produtoNome || "",
          created_at:
            existing?.created_at ||
            existing?.created_date ||
            val.created_at ||
            val.created_date ||
            val.data ||
            null,
          created_date:
            existing?.created_date ||
            val.created_date ||
            val.created_at ||
            val.data ||
            null,
          _fromValidacaoPendente: !fromPatio,
          _validacaoId: val.id,
        });
        return;
      }

      // Destino que completa o tanque: deixa de ser sugerido como fracionado.
      byKey.delete(key);
    });
  }

  return [...byKey.values()].sort(
    (a, b) =>
      new Date(a.created_at || a.created_date || a.data || 0).getTime() -
      new Date(b.created_at || b.created_date || b.data || 0).getTime()
  );
}

export function buildEnvaseEditModelFromValidacao(validacao) {
  if (!validacao) return null;
  const tp = asPayloadObject(validacao.transbordo_payload);
  if (!tp) return null;

  const granel =
    asPayloadObject(validacao.granel_payload) ||
    asPayloadObject(validacao.entrada_payload) ||
    null;
  const origens = Array.isArray(tp.origens) ? tp.origens : [];
  const origemTipoRaw =
    validacao.origem_tipo ||
    origens[0]?.tipo_origem ||
    (validacao.tipo === "granel_transbordo" ? "granel" : "");
  const origemTipoOperacional =
    origemTipoRaw === "granel" ? "entrada" : origemTipoRaw || "entrada";

  const densidade =
    tp.densidade ||
    granel?.densidade ||
    granel?.lotes?.[0]?.densidade ||
    "";
  const dens = parseDensidade(densidade);

  const tankaOrigens =
    origemTipoOperacional === "tanka"
      ? origens.map((o) => {
          const codigo =
            String(o.tanka_codigo || "").trim() ||
            String(o.entrada_codigo || "")
              .split("—")[0]
              .trim() ||
            "Tanka";
          const qtyL = volumeOrigemParaLitros(o, dens);
          return {
            tankaId: o.tanka_id || o.entrada_id || "",
            tankaCodigo: codigo,
            lote: o.lote || "",
            quantidade: qtyL > 0 ? qtyL : "",
            volume_lote: roundVolume(
              o.volume_lote ?? o.saldo_disponivel ?? 0
            ),
            saldo_disponivel: roundVolume(o.saldo_disponivel || 0),
          };
        })
      : [];

  const vasilhameOrigens =
    origemTipoOperacional === "vasilhame"
      ? origens.map((o) => {
          const codigo =
            String(o.entrada_codigo || "")
              .split("—")[0]
              .trim() || "Vasilhame";
          const lotesDisp = Array.isArray(o.lotes_disponiveis)
            ? o.lotes_disponiveis
            : [];
          const lotesRet = Array.isArray(o.lotes_retirados)
            ? o.lotes_retirados
            : [];
          const loteLabel =
            lotesRet.length > 1
              ? lotesRet
                  .map((l) => String(l.lote || "").trim())
                  .filter(Boolean)
                  .join(" / ")
              : o.lote || lotesRet[0]?.lote || "";
          const qtyL = volumeOrigemParaLitros(o, dens);
          return {
            vasilhameId: o.entrada_id || "",
            codigo,
            lote: loteLabel,
            quantidade: qtyL > 0 ? qtyL : "",
            lotes_retirados: lotesRet,
            lotes_disponiveis: lotesDisp,
          };
        })
      : [];

  const embaladoOrigens =
    origemTipoOperacional === "embalado"
      ? origens.map((o) => {
          const qtyL = volumeOrigemParaLitros(o, dens);
          const saldoDisponivel = Number(o.saldo_disponivel) || 0;
          return {
            entrada_id: o.entrada_id || null,
            lote: o.lote || "",
            unidade_medida: o.unidade_medida || "kg",
            // saldo_disponivel de origem em gal é gravado em litros.
            saldo_atual:
              normalizeUnidadeEntrada(o.unidade_medida) === "gal"
                ? litrosToGal(saldoDisponivel)
                : saldoDisponivel,
            volume_l: qtyL,
            quantidade: qtyL > 0 ? qtyL : "",
          };
        })
      : [];

  // Formulário/modal de envase opera em L; embalado kg/lb precisa converter.
  const totalFromOrigens = origens.reduce(
    (s, o) => s + volumeOrigemParaLitros(o, dens),
    0
  );
  const isGranel =
    validacao.tipo === "granel_transbordo" || origemTipoRaw === "granel";
  let quantidade = isGranel
    ? granel?.quantidade ??
      granel?.lotes?.[0]?.quantidade ??
      totalFromOrigens
    : totalFromOrigens > 0
      ? totalFromOrigens
      : 0;
  if (!isGranel && !(quantidade > 0)) {
    const volumeTotal = Number(tp.volume_total) || 0;
    if (
      volumeTotal > 0 &&
      dens > 0 &&
      origens.some(isOrigemEmbaladoMassa)
    ) {
      const massaTotal = Number(tp.massa_total) || 0;
      const kg =
        massaTotal > 0
          ? roundMass(massaTotal)
          : (() => {
              const um = normalizeUnidadeEntrada(
                origens.find(isOrigemEmbaladoMassa)?.unidade_medida || "kg"
              );
              return um === "lb"
                ? roundMass(volumeTotal * 0.453592)
                : roundMass(volumeTotal);
            })();
      quantidade = roundVolume(litrosFromMassaKg(kg, dens));
    } else {
      quantidade = volumeTotal;
    }
  }
  const unidade = isGranel
    ? granel?.unidade_medida ||
      granel?.lotes?.[0]?.unidade_medida ||
      "kg"
    : "L";
  const loteGranelUnico =
    isGranel && origens.length === 1 && !origens[0]?.lotes_retirados?.length
      ? String(origens[0]?.lote || "").trim()
      : "";
  const lote =
    loteGranelUnico ||
    lotesLabelFromOrigens(origens) ||
    (isGranel
      ? granel?.lote || granel?.lotes?.[0]?.lote || ""
      : "") ||
    tp.lote ||
    "";

  const productLabel = [tp.produto_codigo || validacao.produto_codigo, tp.produto_nome || validacao.produto_nome]
    .filter(Boolean)
    .join(" - ");

  const multiOrigensCount =
    origemTipoOperacional === "tanka"
      ? tankaOrigens.length
      : origemTipoOperacional === "vasilhame"
        ? vasilhameOrigens.length
        : origemTipoOperacional === "embalado"
          ? embaladoOrigens.length
          : 0;

  return {
    productLabel,
    produtoId: tp.produto_id || validacao.produto_id || "",
    produtoNome: tp.produto_nome || validacao.produto_nome || "",
    produtoCodigo: tp.produto_codigo || validacao.produto_codigo || "",
    lote,
    quantidade,
    unidade,
    densidade,
    dataOp: tp.data || granel?.data || validacao.data || "",
    clienteId: tp.cliente_id || granel?.cliente_id || validacao.cliente_id || "",
    clienteNome:
      tp.cliente_nome || granel?.cliente_nome || validacao.cliente_nome || "",
    origemTipoOperacional,
    tankaOrigens,
    vasilhameOrigens,
    embaladoOrigens,
    quantidadeEditable: multiOrigensCount <= 1,
    granelPayload: isGranel && granel ? granel : null,
    initialPayload: tp,
  };
}
/**
 * Validação do Transbordo/Armazenagem: exclui matéria-prima e produto acabado
 * da Industrialização. Esses ficam em /validacao (Ind).
 */
export function filterValidacoesTransbordo(
  validacoes,
  { produtosIndustrializacaoOnly = [], recipes = [] } = {}
) {
  const blocked = new Set(
    (produtosIndustrializacaoOnly || [])
      .filter(
        (p) =>
          String(p?.origem || "").toUpperCase() === ORIGEM_INDUSTRIALIZACAO
      )
      .map((p) => produtoIdentityKey(p.codigo, p.produto))
      .filter((k) => k !== "|")
  );
  return (validacoes || []).filter((v) => {
    if (
      isEstoqueProdutoAcabadoIndustrializacao(
        {
          produto_codigo: v?.produto_codigo,
          produto_nome: v?.produto_nome,
          cliente_nome: v?.cliente_nome,
        },
        recipes
      )
    ) {
      return false;
    }
    if (!blocked.size) return true;
    const key = produtoIdentityKey(v?.produto_codigo, v?.produto_nome);
    if (key === "|") return true;
    return !blocked.has(key);
  });
}

/**
 * Cria um registro pendente DIRETAMENTE na tabela definitiva correspondente:
 *   - Destino Estoque de produtos -> `01_estoque_produtos` (`validacao = 'PENDENTE'`)
 *   - Destino Tanque / Vasilhame  -> `01_vasilhames` (`validacao = 'PENDENTE'`)
 *
 * Não grava em `t_transbordo_validacoes` e não baixa saldo da origem até a aprovação.
 *
 * @param {object} params
 * @param {'granel_transbordo'|'transbordo'|'entrada'} params.tipo
 * @param {object} params.header  { data, cliente_id, cliente_nome, produto_id, produto_nome, produto_codigo }
 * @param {string} params.origemTipo  granel|tanka|vasilhame|embalado
 * @param {object} [params.granelPayload]
 * @param {object} [params.transbordoPayload]
 * @param {object} [params.criadoPor]  { id, nome }
 */
export async function criarValidacao({
  tipo,
  header,
  origemTipo,
  granelPayload = null,
  transbordoPayload = null,
  criadoPor = null,
}) {
  if (!tipo) throw new Error("tipo obrigatório");
  if (tipo !== "entrada" && !transbordoPayload) {
    throw new Error("transbordoPayload obrigatório");
  }
  if (tipo === "entrada" && !granelPayload) {
    throw new Error("granelPayload obrigatório");
  }

  const resumo = extractResumo(tipo, granelPayload, transbordoPayload);
  const destinoOperacao = inferDestinoOperacao({
    tipo,
    origemTipo,
    transbordoPayload,
    entradaPayload: granelPayload,
  });
  const origemOperacao =
    tipo === "entrada"
      ? ORIGEM_OPERACAO.RECEBIMENTO_LOGISTICA
      : ORIGEM_OPERACAO.ORDEM_TRANSBORDO;
  const { tabela, validacao } = resolveDestinoEValidacao({
    origemOperacao,
    destinoOperacao,
  });

  const validacaoMeta = {
    tipo,
    origem_tipo: origemTipo || null,
    data: header?.data || granelPayload?.data || transbordoPayload?.data || null,
    granel_payload: granelPayload || null,
    transbordo_payload: transbordoPayload || null,
    criado_por_nome: criadoPor?.nome || null,
  };

  // Destino Tanque / Vasilhame -> grava diretamente em 01_vasilhames (PENDENTE)
  if (tabela === VALIDACAO_TABELA.VASILHAME) {
    const destinos = Array.isArray(transbordoPayload?.destinos)
      ? transbordoPayload.destinos
      : [];
    const firstDest = destinos[0] || {};
    const firstLote = Array.isArray(granelPayload?.lotes)
      ? granelPayload.lotes[0] || {}
      : granelPayload || {};

    const vasilhamePayload = {
      origem: tipo === "entrada" ? "manual" : "transbordo",
      tipo_origem_cadastro: tipo === "entrada" ? "recebimento" : "transbordo",
      placa: firstDest.placa || firstLote.placa || null,
      barril: firstDest.barril || firstLote.barril || null,
      tipo: firstDest.tipo_embalagem || firstLote.tipo_embalagem || "Vasilhame",
      produto_id: nullIfInvalidUuid(
        header?.produto_id || transbordoPayload?.produto_id || granelPayload?.produto_id
      ),
      produto_nome:
        header?.produto_nome || transbordoPayload?.produto_nome || granelPayload?.produto_nome || null,
      produto_codigo:
        header?.produto_codigo || transbordoPayload?.produto_codigo || granelPayload?.produto_codigo || null,
      cliente_id: nullIfInvalidUuid(
        header?.cliente_id || transbordoPayload?.cliente_id || granelPayload?.cliente_id
      ),
      cliente_nome:
        header?.cliente_nome || transbordoPayload?.cliente_nome || granelPayload?.cliente_nome || null,
      lote: resumo.lote || firstLote.lote || null,
      densidade:
        transbordoPayload?.densidade ||
        granelPayload?.densidade ||
        firstLote.densidade ||
        null,
      volume:
        Number(firstDest.volume_total ?? firstDest.volume ?? resumo.quantidade) || 0,
      capacidade: firstDest.capacidade ?? null,
      tara: firstDest.tara ?? firstLote.tara ?? null,
      peso_liquido: firstDest.peso_liquido ?? firstLote.peso_liquido ?? null,
      peso_bruto: firstDest.peso_bruto ?? firstLote.peso_bruto ?? null,
      lacres: firstDest.lacres || firstLote.lacres || null,
      eslinga: firstDest.eslinga || firstLote.eslinga || null,
      gps: firstDest.gps || firstLote.gps || null,
      menor_teste: firstDest.menor_teste || firstLote.menor_teste || null,
      observacao:
        firstDest.observacao ||
        transbordoPayload?.observacoes ||
        granelPayload?.observations ||
        null,
      status: "No Pátio",
      responsavel: criadoPor?.nome || null,
      fracionado: Boolean(firstDest.fracionado),
      created_by_id: criadoPor?.id ? String(criadoPor.id) : null,
      criado_por_nome: criadoPor?.nome || null,
      validacao,
      validacao_meta: validacaoMeta,
    };

    const created = await entities.vasilhames.create(vasilhamePayload);
    return presentVasilhameAsValidacao(created);
  }

  // Destino Estoque de produtos -> grava diretamente em 01_estoque_produtos (PENDENTE)
  const lotes =
    Array.isArray(granelPayload?.lotes) && granelPayload.lotes.length > 0
      ? granelPayload.lotes
      : [
          {
            produto_id: header?.produto_id || granelPayload?.produto_id || transbordoPayload?.produto_id,
            produto_nome: header?.produto_nome || granelPayload?.produto_nome || transbordoPayload?.produto_nome,
            produto_codigo: header?.produto_codigo || granelPayload?.produto_codigo || transbordoPayload?.produto_codigo,
            lote: resumo.lote || granelPayload?.lote || null,
            nota_fiscal: granelPayload?.nota_fiscal || null,
            quantidade: resumo.quantidade || 0,
            unidade_medida: resumo.unidade_medida || granelPayload?.unidade_medida || "kg",
            densidade: granelPayload?.densidade || transbordoPayload?.densidade || null,
            tipo_recebimento:
              origemTipo === "granel"
                ? "GRANEL"
                : origemTipo === "vasilhame"
                  ? "VASILHAME"
                  : "EMBALADO",
          },
        ];

  const firstLote = lotes[0] || {};
  const created = await entities.estoque.create({
    origem: "ARMAZENAGEM",
    data: header?.data || granelPayload?.data || transbordoPayload?.data || null,
    cliente_id: nullIfInvalidUuid(header?.cliente_id || granelPayload?.cliente_id),
    cliente_nome: header?.cliente_nome || granelPayload?.cliente_nome || null,
    produto_id: nullIfInvalidUuid(firstLote.produto_id || header?.produto_id),
    produto_nome: firstLote.produto_nome || header?.produto_nome || "Produto",
    produto_codigo: firstLote.produto_codigo || header?.produto_codigo || null,
    fornecedor: granelPayload?.fornecedor || firstLote.fornecedor || null,
    nota_fiscal: firstLote.nota_fiscal || granelPayload?.nota_fiscal || null,
    lote: firstLote.lote || resumo.lote || null,
    densidade: firstLote.densidade || granelPayload?.densidade || null,
    data_fabricacao: firstLote.data_fabricacao || granelPayload?.data_fabricacao || null,
    data_validade: firstLote.data_validade || granelPayload?.data_validade || null,
    validade_indeterminada: Boolean(
      firstLote.validade_indeterminada || granelPayload?.validade_indeterminada
    ),
    saldo_inicial: Number(resumo.quantidade ?? firstLote.quantidade) || 0,
    saldo_final: Number(resumo.quantidade ?? firstLote.quantidade) || 0,
    unidade_medida: resumo.unidade_medida || firstLote.unidade_medida || "kg",
    preco_unitario: firstLote.preco_unitario ?? granelPayload?.preco_unitario ?? null,
    tipo_recebimento: firstLote.tipo_recebimento || (origemTipo === "granel" ? "GRANEL" : "EMBALADO"),
    quantidade_embalagens: firstLote.quantidade_embalagens ?? null,
    local_armazenagem: firstLote.local_armazenagem ?? null,
    qtd_paletes: firstLote.qtd_paletes ?? null,
    status_wms: Boolean(granelPayload?.status_wms),
    granel_pesagem: Boolean(granelPayload?.granel_pesagem),
    granel_ticket: granelPayload?.granel_ticket || null,
    granel_peso_bruto: granelPayload?.granel_peso_bruto ?? null,
    granel_validacao_bruto: granelPayload?.granel_validacao_bruto ?? null,
    granel_peso_liquido: granelPayload?.granel_peso_liquido ?? null,
    granel_validacao_liquido: granelPayload?.granel_validacao_liquido ?? null,
    granel_erro_admissivel: granelPayload?.granel_erro_admissivel ?? null,
    granel_peso_minimo: granelPayload?.granel_peso_minimo ?? null,
    granel_peso_maximo: granelPayload?.granel_peso_maximo ?? null,
    granel_margem: granelPayload?.granel_margem || null,
    lotes,
    created_by_id: criadoPor?.id ? String(criadoPor.id) : null,
    criado_por_nome: criadoPor?.nome || null,
    validacao,
    validacao_meta: validacaoMeta,
  });

  // Retorna o registro recém-criado no formato unificado
  const rowId = created?.estoque_produtos_id || created?.id;
  if (rowId && chemflowSupabase) {
    const { data: rawRow } = await chemflowSupabase
      .from(VALIDACAO_TABELA.ESTOQUE)
      .select("*")
      .eq("id", rowId)
      .maybeSingle();
    if (rawRow) return presentEstoqueAsValidacao(rawRow);
  }
  return presentEstoqueAsValidacao({
    ...created,
    id: rowId,
    validacao,
    validacao_meta: validacaoMeta,
  });
}

/**
 * Atualiza o registro pendente diretamente na tabela definitiva (`01_estoque_produtos`
 * ou `01_vasilhames`). Só altera enquanto `validacao = 'PENDENTE'`.
 */
export async function atualizarValidacaoTransbordoPayload({
  id,
  tabela = null,
  transbordoPayload = null,
  granelPayload = null,
  header = null,
}) {
  if (!id) throw new Error("id obrigatório");
  const atual = await getValidacaoUnificadaById({
    id,
    tabela,
    modulo: VALIDACAO_MODULO.TRANSBORDO,
  });
  if (!atual) throw new Error("Validação não encontrada");
  if (atual.validacao !== VALIDACAO_STATUS.PENDENTE) {
    throw new Error("Não é possível editar uma validação já processada");
  }

  const granelEditado =
    granelPayload ?? asPayloadObject(atual.granel_payload) ?? atual.granel_payload;
  const transbordoEditado =
    transbordoPayload ??
    asPayloadObject(atual.transbordo_payload) ??
    atual.transbordo_payload;
  const loteSync = sincronizarLoteGranelEditado(atual, {
    lote: header?.lote,
    granel: granelEditado,
    transbordo: transbordoEditado,
  });
  const nextGranel = loteSync ? loteSync.granel : granelEditado;
  const nextTransbordo = loteSync ? loteSync.transbordo : transbordoEditado;
  const resumo = extractResumo(atual.tipo, nextGranel, nextTransbordo);
  const nextLote = loteSync?.lote ?? header?.lote ?? resumo.lote ?? atual.lote ?? null;
  const nextMeta = {
    ...(atual.validacao_meta || {}),
    granel_payload: nextGranel,
    transbordo_payload: nextTransbordo,
    data:
      header?.data ||
      nextTransbordo?.data ||
      nextGranel?.data ||
      atual.data ||
      null,
  };

  const targetTable = atual._sourceTable;
  const nowIso = new Date().toISOString();
  const produtoColumns = resolveProdutoHeaderPatch(header) || {
    produto_id:
      nullIfInvalidUuid(nextTransbordo?.produto_id) ??
      nullIfInvalidUuid(nextGranel?.produto_id) ??
      atual.produto_id,
    produto_nome:
      nextTransbordo?.produto_nome ||
      nextGranel?.produto_nome ||
      atual.produto_nome,
    produto_codigo:
      nextTransbordo?.produto_codigo ||
      nextGranel?.produto_codigo ||
      atual.produto_codigo,
  };

  if (targetTable === VALIDACAO_TABELA.VASILHAME) {
    const firstDest = Array.isArray(nextTransbordo?.destinos)
      ? nextTransbordo.destinos[0] || {}
      : {};
    const { data, error } = await chemflowSupabase
      .from(VALIDACAO_TABELA.VASILHAME)
      .update({
        cliente_id:
          nullIfInvalidUuid(header?.cliente_id) ??
          nullIfInvalidUuid(nextTransbordo?.cliente_id) ??
          nullIfInvalidUuid(nextGranel?.cliente_id) ??
          atual.cliente_id,
        cliente_nome:
          header?.cliente_nome ||
          nextTransbordo?.cliente_nome ||
          nextGranel?.cliente_nome ||
          atual.cliente_nome,
        ...produtoColumns,
        lote: nextLote,
        volume:
          header?.quantidade != null
            ? Number(header.quantidade) || 0
            : Number(firstDest.volume_total ?? firstDest.volume ?? resumo.quantidade) || 0,
        placa: firstDest.placa ?? atual.placa ?? null,
        barril: firstDest.barril ?? atual.barril ?? null,
        observacao:
          firstDest.observacao ?? nextTransbordo?.observacoes ?? atual.observacao ?? null,
        validacao_meta: nextMeta,
        updated_at: nowIso,
      })
      .eq("id", atual._recordId)
      .eq("validacao", VALIDACAO_STATUS.PENDENTE)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return presentVasilhameAsValidacao(data);
  }

  const nextQty =
    header?.quantidade != null
      ? Number(header.quantidade) || 0
      : Number(resumo.quantidade) || 0;
  const { data, error } = await chemflowSupabase
    .from(VALIDACAO_TABELA.ESTOQUE)
    .update({
      data:
        header?.data ||
        nextTransbordo?.data ||
        nextGranel?.data ||
        atual.data ||
        null,
      cliente_id:
        nullIfInvalidUuid(header?.cliente_id) ??
        nullIfInvalidUuid(nextTransbordo?.cliente_id) ??
        nullIfInvalidUuid(nextGranel?.cliente_id) ??
        atual.cliente_id,
      cliente_nome:
        header?.cliente_nome ||
        nextTransbordo?.cliente_nome ||
        nextGranel?.cliente_nome ||
        atual.cliente_nome,
      ...produtoColumns,
      lote: nextLote,
      saldo_inicial: nextQty,
      qtd_nota: nextQty,
      saldo_embalado: nextQty,
      unidade_medida:
        header?.unidade_medida ?? resumo.unidade_medida ?? atual.unidade_medida ?? "kg",
      validacao_meta: nextMeta,
      updated_at: nowIso,
    })
    .eq("id", atual._recordId)
    .eq("validacao", VALIDACAO_STATUS.PENDENTE)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return presentEstoqueAsValidacao(data);
}

/**
 * Exclui um registro pendente diretamente da tabela definitiva.
 */
export async function excluirValidacao(id, tabela = null) {
  const atual = await getValidacaoUnificadaById({
    id,
    tabela,
    modulo: VALIDACAO_MODULO.TRANSBORDO,
  });
  if (!atual) return true;
  if (atual.validacao !== VALIDACAO_STATUS.PENDENTE) {
    throw new Error("Apenas validações pendentes podem ser excluídas");
  }
  return excluirValidacaoUnificada({
    tabela: atual._sourceTable,
    id: atual._recordId,
  });
}

function isOrigemGranelPendente(origem) {
  const tipo = String(origem?.tipo_origem || "").trim().toLowerCase();
  if (tipo && tipo !== "entrada" && tipo !== "granel") return false;
  const id = String(origem?.entrada_id || "").trim();
  return !id || id.startsWith(PLACEHOLDER_PREFIX);
}

/**
 * Substitui placeholders `__PENDING_GRANEL__::N` (e origens granel sem id)
 * pelos IDs reais de estoque gerados por createGranelEntrada.
 */
function swapGranelPlaceholders(transbordoPayload, savedEstoques, entradaCodigo) {
  const origens = (transbordoPayload.origens || []).map((o, index) => {
    if (!isOrigemGranelPendente(o)) return o;
    const id = String(o.entrada_id || "");
    const idx = id.startsWith(PLACEHOLDER_PREFIX)
      ? parseInt(id.split("::")[1] || "0", 10)
      : index;
    const est = savedEstoques[idx] || savedEstoques[0];
    if (!est?.id) return o;
    const produtoNome = est.produto_nome || o.produto_nome || "";
    const loteLabel = o.lote ? ` — Lote ${o.lote}` : "";
    return {
      ...o,
      entrada_id: est.id,
      estoque_id: est.id,
      entrada_codigo: `${entradaCodigo} - ${produtoNome}${loteLabel}`.trim(),
    };
  });
  return { ...transbordoPayload, origens };
}

/**
 * Confere as quantidades antes de aprovar: depois da aprovação a recusa
 * deixaria o registro validado sem transbordo (ou uma entrada sem uso).
 */
async function conferirQuantidadesDaOperacao({ tipo, granel_payload, transbordo_payload }) {
  let operacao = transbordo_payload;
  let estoqueConhecido = [];
  if (tipo === "granel_transbordo") {
    // Os lotes ainda não existem no estoque: vale a quantidade que será recebida.
    estoqueConhecido = (granel_payload?.lotes || []).map((lote, i) => ({
      id: `granel-a-receber-${i}`,
      lote: lote.lote,
      lotes: [lote],
      densidade: lote.densidade,
      saldo_inicial: loteQuantidadeEstoque(lote),
      unidade_medida: loteUnidadeEstoque(lote),
    }));
    operacao = swapGranelPlaceholders(operacao, estoqueConhecido, "Granel");
  }
  await conferirOrigensDoTransbordo({
    operacao,
    transbordos: await entities.transbordos.list(),
    estoqueConhecido,
  });
}

/**
 * Efetiva o movimento físico (entrada granel + transbordo) a partir dos
 * payloads da validação. Usado pelo Transbordo e pela Industrialização.
 *
 * `existingMpRows`: quando a Ind já gravou a MP no estoque unificado,
 * reutiliza essas linhas em vez de createGranelEntrada (evita E-codes duplicados).
 */
export async function persistOperacaoFromValidacao({
  tipo,
  granelPayload = null,
  transbordoPayload = null,
  existingMpRows = null,
  excludeValidacaoId = null,
}) {
  let entradaId = null;
  let estoqueProdutosIds = [];
  let estoqueConhecido = [];
  const { produto_acabado_industrializacao: _pa, ...dadosTransbordo } =
    transbordoPayload || {};
  let nextTransbordo = sanitizeFkIdsInPayload(dadosTransbordo);
  const granelSafe = sanitizeFkIdsInPayload(granelPayload);

  if (tipo === "granel_transbordo") {
    const mpRows = (existingMpRows || []).filter((row) => row?.id);
    if (mpRows.length > 0) {
      const { resolveEstoqueFromMpRows } = await import(
        "@industrializacao/lib/syncMpEntradaTransbordo"
      );
      const { savedEntrada, savedEstoques, entrada_codigo } =
        await resolveEstoqueFromMpRows(mpRows);
      entradaId = savedEntrada?.id || null;
      estoqueConhecido = savedEstoques || [];
      nextTransbordo = swapGranelPlaceholders(
        nextTransbordo,
        savedEstoques || [],
        entrada_codigo
      );
    } else {
      if (!granelSafe) {
        throw new Error("granel_payload ausente na validação");
      }
      const { savedEntrada, savedEstoques, entrada_codigo } =
        await createGranelEntrada({ data: granelSafe });
      entradaId = savedEntrada?.id || null;
      estoqueConhecido = savedEstoques || [];
      estoqueProdutosIds = (savedEstoques || [])
        .map((row) => row?.estoque_produtos_id)
        .filter((id) => id != null);
      nextTransbordo = swapGranelPlaceholders(
        nextTransbordo,
        savedEstoques || [],
        entrada_codigo
      );
    }
  }

  const [transbordos, produtos, isotanques, vasilhames, validacoesPendentes] =
    await Promise.all([
      entities.transbordos.list("-created_date"),
      entities.produtos.list(),
      listTankas(),
      entities.vasilhames.list().then((rows) =>
        (rows || []).filter(
          (row) =>
            !excludeValidacaoId || String(row.id) !== String(excludeValidacaoId)
        )
      ),
      listValidacoesUnificadas({
        modulo: VALIDACAO_MODULO.TRANSBORDO,
        onlyPending: true,
      }).catch(() => []),
    ]);

  const savedTransbordo = await persistTransbordo({
    data: sanitizeFkIdsInPayload(nextTransbordo),
    editingTransbordo: null,
    transbordos,
    produtos,
    isotanques,
    vasilhames,
    excludeValidacaoId,
    estoqueConhecido,
    listasAtuais: true,
    validacoesPendentes: (validacoesPendentes || []).filter(
      (v) => String(v?.status || "").toLowerCase() === "pendente"
    ),
  });

  return {
    entradaId,
    transbordoId: savedTransbordo?.id || null,
    transbordoPayload: nextTransbordo,
    estoqueProdutosIds,
  };
}

/**
 * A entrada criada junto com o transbordo é estoque operacional.
 * O carimbo de validação fica só na linha do tanque, senão a mesma
 * operação aparece duas vezes na tela de Validação.
 */
async function soltarEstoqueDaListagemDeValidacao(ids) {
  const numeric = [...new Set((ids || []).map((id) => Number(id)).filter((id) => id > 0))];
  if (!numeric.length || !chemflowSupabase) return;
  const { error } = await chemflowSupabase
    .from(VALIDACAO_TABELA.ESTOQUE)
    .update({
      validado_em: null,
      validado_por_id: null,
      validado_por_nome: null,
    })
    .in("id", numeric);
  if (error) {
    console.error("[validacao] estoque espelho:", error.message);
  }
}

function precisaMaterializarTransbordo(row) {
  return (
    row?._sourceTable === VALIDACAO_TABELA.VASILHAME &&
    (row.tipo === "granel_transbordo" || row.tipo === "transbordo") &&
    !row.transbordo_id &&
    Boolean(row.transbordo_payload)
  );
}

function isAlreadyValidatedError(err) {
  return /já foi validado anteriormente/i.test(String(err?.message || ""));
}

/**
 * Materializa entrada/transbordo após a aprovação atômica e grava o vínculo
 * de volta no registro de validação (01_vasilhames).
 */
async function materializarOperacaoAposAprovacao(atual, { conferida = false } = {}) {
  if (!conferida) await conferirQuantidadesDaOperacao(atual);
  const opResult = await persistOperacaoFromValidacao({
    tipo: atual.tipo,
    granelPayload: atual.granel_payload,
    transbordoPayload: atual.transbordo_payload,
    excludeValidacaoId: atual._recordId || atual.id || null,
  });

  const nextMeta = {
    ...(atual.validacao_meta || {}),
    ...(atual.tipo === "granel_transbordo" && atual.granel_payload
      ? {
          granel_payload: atual.granel_payload,
          transbordo_payload: atual.transbordo_payload,
        }
      : {}),
    entrada_id: opResult.entradaId || null,
    transbordo_id: opResult.transbordoId || null,
  };

  await chemflowSupabase
    .from(VALIDACAO_TABELA.VASILHAME)
    .update({
      transbordo_id: opResult.transbordoId || null,
      validacao_meta: { ...nextMeta, cabecalho_historico: true },
      // A placa fica no tanque operacional. O cabeçalho permanece na Validação
      // e deixa de ser uma segunda linha do mesmo tanque no pátio.
      placa: null,
      barril: null,
    })
    .eq("id", atual._recordId);

  await soltarEstoqueDaListagemDeValidacao(opResult.estoqueProdutosIds);
  return opResult;
}

async function refreshValidacaoRow(atual) {
  return getValidacaoUnificadaById({
    id: atual._recordId,
    tabela: atual._sourceTable,
    modulo: VALIDACAO_MODULO.TRANSBORDO,
  });
}

/**
 * Aprova o registro pendente DIRETAMENTE na tabela definitiva (`01_estoque_produtos`
 * ou `01_vasilhames`) de forma atômica, sem duplicar registros.
 *
 * - Atualiza `validacao` de `'PENDENTE'` para `'VALIDADO'` via RPC atômica
 * - Registra `validado_por_id`, `validado_por_nome` e `validado_em`
 * - Impede aprovação duplicada ou concorrente
 * - Se a aprovação já ocorreu mas o transbordo ainda não foi materializado,
 *   retoma só a persistência (idempotente; não lança "já validado")
 *
 * @param {object} params
 * @param {string} params.id
 * @param {string} [params.tabela]
 * @param {object} [params.validadoPor]  { id, nome }
 */
export async function efetivarValidacao({ id, tabela = null, validadoPor = null }) {
  if (!id) throw new Error("id obrigatório");
  if (!chemflowSupabase) throw new Error("Supabase não configurado");

  const atual = await getValidacaoUnificadaById({
    id,
    tabela,
    modulo: VALIDACAO_MODULO.TRANSBORDO,
  });
  if (!atual) {
    throw new Error("Registro de validação não encontrado.");
  }

  // Já aprovado: ou retoma materialização incompleta, ou trata como sucesso
  // idempotente (duplo-clique / retry após falha parcial).
  if (atual.validacao === VALIDACAO_STATUS.VALIDADO) {
    if (precisaMaterializarTransbordo(atual)) {
      await materializarOperacaoAposAprovacao(atual);
      return (await refreshValidacaoRow(atual)) || {
        ...atual,
        status: "validado",
      };
    }
    return {
      ...atual,
      status: "validado",
    };
  }

  if (precisaMaterializarTransbordo(atual)) {
    await conferirQuantidadesDaOperacao(atual);
  }

  let result;
  try {
    result = await aprovarRegistroValidacaoAtomico({
      tabela: atual._sourceTable,
      id: atual._recordId,
      modulo: VALIDACAO_MODULO.TRANSBORDO,
      validadoPor,
    });
  } catch (err) {
    // Corrida entre abas/cliques: a outra tentativa já aprovou.
    if (!isAlreadyValidatedError(err)) throw err;
    const again = await refreshValidacaoRow(atual);
    if (!again) throw err;
    if (precisaMaterializarTransbordo(again)) {
      await materializarOperacaoAposAprovacao(again);
      return (await refreshValidacaoRow(again)) || {
        ...again,
        status: "validado",
      };
    }
    return {
      ...again,
      status: "validado",
    };
  }

  // Quando a validação em 01_vasilhames representa uma operação completa
  // (`granel_transbordo` ou `transbordo`) ainda sem transbordo efetivado,
  // cria a entrada em 01_estoque_produtos (se granel_transbordo) e o transbordo em 01_transbordos.
  if (precisaMaterializarTransbordo(atual)) {
    await materializarOperacaoAposAprovacao(atual, { conferida: true });
  }

  const refreshed = await refreshValidacaoRow(atual);

  return (
    refreshed || {
      ...atual,
      validacao: VALIDACAO_STATUS.VALIDADO,
      status: "validado",
      validado_por_id: result.validado_por_id,
      validado_por_nome: result.validado_por_nome,
      validado_em: result.validado_em,
    }
  );
}

const PLACA_NORM = (value) => String(value || "").trim().toUpperCase();

async function fetchAllChemflow(table, select, apply) {
  const pageSize = 1000;
  const rows = [];
  for (let from = 0; from < 20000; from += pageSize) {
    let query = chemflowSupabase.from(table).select(select).range(from, from + pageSize - 1);
    if (apply) query = apply(query);
    const { data, error } = await query;
    if (error) throw error;
    const batch = data || [];
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  return rows;
}

function headerLinkedKeys(headers) {
  const linked = new Set();
  for (const header of headers || []) {
    if (!isCabecalhoValidacaoVasilhame(header)) continue;
    if (header.transbordo_id) linked.add(`id:${header.transbordo_id}`);
    const metaId = header.validacao_meta?.transbordo_id;
    if (metaId) linked.add(`id:${metaId}`);
    if (header.numero_op) linked.add(`op:${String(header.numero_op).trim().toUpperCase()}`);
  }
  return linked;
}

function transbordoJaTemCabecalho(transbordo, linked) {
  if (!transbordo) return true;
  if (linked.has(`id:${transbordo.id}`)) return true;
  const codigo = String(transbordo.codigo_transbordo || "").trim().toUpperCase();
  return Boolean(codigo) && linked.has(`op:${codigo}`);
}

function destinoColideComTanqueAnterior(transbordo, tanksByPlaca) {
  const first = Array.isArray(transbordo?.destinos) ? transbordo.destinos[0] : null;
  if (!first || String(first.tipo_embalagem || "") !== "Vasilhame") return false;
  const placa = PLACA_NORM(first.placa);
  if (!placa) return false;
  const created = new Date(transbordo.created_at || 0).getTime();
  return (tanksByPlaca.get(placa) || []).some((tank) => {
    if (isCabecalhoValidacaoVasilhame(tank)) return false;
    const tankCreated = new Date(tank.created_at || 0).getTime();
    return tankCreated > 0 && created > 0 && tankCreated < created;
  });
}

function cabecalhoRestaurado(transbordo) {
  const origem = Array.isArray(transbordo.origens) ? transbordo.origens[0] || {} : {};
  const origemTipo = origem.tipo_origem || origem.tipo || null;
  const granel = origemTipo === "granel" || origemTipo == null;
  const quantidade =
    Number(origem.massa_retirada) ||
    Number(origem.volume_retirado) ||
    Number(transbordo.massa_total) ||
    Number(transbordo.volume_total) ||
    0;
  const unidade = origem.unidade_medida || (granel ? "kg" : "L");
  const operadores = Array.isArray(transbordo.operadores)
    ? transbordo.operadores.filter(Boolean)
    : [];
  const granelPayload = granel
    ? {
        data: transbordo.data || null,
        cliente_id: transbordo.cliente_id || null,
        cliente_nome: transbordo.cliente_nome || null,
        produto_id: transbordo.produto_id || null,
        produto_nome: transbordo.produto_nome || null,
        produto_codigo: transbordo.produto_codigo || null,
        densidade: transbordo.densidade || null,
        lote: origem.lote || null,
        quantidade,
        unidade_medida: unidade,
        lotes: [
          {
            produto_id: transbordo.produto_id || null,
            produto_nome: transbordo.produto_nome || null,
            produto_codigo: transbordo.produto_codigo || null,
            lote: origem.lote || null,
            quantidade,
            unidade_medida: unidade,
            densidade: transbordo.densidade || null,
          },
        ],
      }
    : null;
  const transbordoPayload = {
    data: transbordo.data || null,
    cliente_id: transbordo.cliente_id || null,
    cliente_nome: transbordo.cliente_nome || null,
    produto_id: transbordo.produto_id || null,
    produto_nome: transbordo.produto_nome || null,
    produto_codigo: transbordo.produto_codigo || null,
    densidade: transbordo.densidade || null,
    volume_total: transbordo.volume_total || 0,
    massa_total: transbordo.massa_total || 0,
    operadores,
    observacoes: transbordo.observacoes || null,
    origens: transbordo.origens || [],
    destinos: transbordo.destinos || [],
    codigo_transbordo: transbordo.codigo_transbordo || null,
  };
  const stampedAt = transbordo.created_at || new Date().toISOString();
  return {
    origem: "transbordo",
    tipo_origem_cadastro: "transbordo",
    tipo: "Vasilhame",
    status: "No Pátio",
    placa: null,
    barril: null,
    produto_id: transbordo.produto_id || null,
    produto_nome: transbordo.produto_nome || null,
    produto_codigo: transbordo.produto_codigo || null,
    cliente_id: transbordo.cliente_id || null,
    cliente_nome: transbordo.cliente_nome || null,
    lote: origem.lote || null,
    densidade: transbordo.densidade || null,
    volume: Number(transbordo.volume_total) || 0,
    numero_op: transbordo.codigo_transbordo || null,
    transbordo_id: transbordo.id,
    responsavel: operadores.join(", ") || transbordo.criado_por_nome || null,
    criado_por_nome: transbordo.criado_por_nome || operadores[0] || null,
    created_by_id: transbordo.created_by_id || null,
    created_at: stampedAt,
    validacao: VALIDACAO_STATUS.VALIDADO,
    validado_em: stampedAt,
    validado_por_nome: null,
    validacao_meta: {
      tipo: granel ? "granel_transbordo" : "transbordo",
      origem_tipo: origemTipo,
      data: transbordo.data || null,
      granel_payload: granelPayload,
      transbordo_payload: transbordoPayload,
      transbordo_id: transbordo.id,
      entrada_id: origem.entrada_id || origem.estoque_id || null,
      restaurado: true,
      cabecalho_historico: true,
    },
  };
}

let restoreInFlight = null;

/**
 * Recoloca na Validação os transbordos cujo cabeçalho foi apagado
 * quando o destino reaproveitou um tanque que já estava no pátio.
 * Também tira do pátio o cabeçalho que ainda divide a placa com o tanque operacional.
 */
export async function restaurarValidacoesTransbordoApagadas() {
  if (restoreInFlight) return restoreInFlight;
  restoreInFlight = (async () => {
    if (!chemflowSupabase) return 0;

    const [transbordos, tanks] = await Promise.all([
      fetchAllChemflow(
        "01_transbordos",
        "id,codigo_transbordo,origem_modulo,data,cliente_id,cliente_nome,produto_id,produto_nome,produto_codigo,densidade,volume_total,massa_total,operadores,observacoes,origens,destinos,criado_por_nome,created_by_id,created_at",
        (query) => query.eq("origem_modulo", "TRANSBORDO")
      ),
      fetchAllChemflow(
        VALIDACAO_TABELA.VASILHAME,
        "id,placa,status,created_at,numero_op,transbordo_id,validacao_meta,validado_em,validacao",
        (query) => query.eq("origem", "TRANSBORDO")
      ),
    ]);

    const headers = tanks.filter((row) => isCabecalhoValidacaoVasilhame(row));
    const linked = headerLinkedKeys(headers);
    const tanksByPlaca = new Map();
    for (const tank of tanks) {
      const placa = PLACA_NORM(tank.placa);
      if (!placa) continue;
      if (!tanksByPlaca.has(placa)) tanksByPlaca.set(placa, []);
      tanksByPlaca.get(placa).push(tank);
    }

    const patioPlacas = new Set(
      tanks
        .filter(
          (tank) =>
            !isCabecalhoValidacaoVasilhame(tank) &&
            String(tank.status || "No Pátio") === "No Pátio" &&
            PLACA_NORM(tank.placa)
        )
        .map((tank) => PLACA_NORM(tank.placa))
    );

    const collidingHeaders = headers.filter((header) => {
      if (isCabecalhoHistoricoValidacao(header)) return false;
      const placa = PLACA_NORM(header.placa);
      return Boolean(placa) && patioPlacas.has(placa);
    });
    for (const header of collidingHeaders) {
      const { error } = await chemflowSupabase
        .from(VALIDACAO_TABELA.VASILHAME)
        .update({
          placa: null,
          barril: null,
          validacao_meta: {
            ...(header.validacao_meta || {}),
            cabecalho_historico: true,
          },
        })
        .eq("id", header.id);
      if (error) console.error("[validacao] cabeçalho no pátio:", error.message);
    }

    const missing = transbordos.filter(
      (transbordo) =>
        !transbordoJaTemCabecalho(transbordo, linked) &&
        destinoColideComTanqueAnterior(transbordo, tanksByPlaca)
    );

    let restored = 0;
    for (const transbordo of missing) {
      try {
        const { data: existing } = await chemflowSupabase
          .from(VALIDACAO_TABELA.VASILHAME)
          .select("id,validacao_meta,transbordo_id,numero_op")
          .eq("origem", "TRANSBORDO")
          .eq("transbordo_id", transbordo.id)
          .limit(5);
        if ((existing || []).some((row) => isCabecalhoValidacaoVasilhame(row))) {
          linked.add(`id:${transbordo.id}`);
          continue;
        }
        await entities.vasilhames.create(cabecalhoRestaurado(transbordo));
        restored += 1;
        linked.add(`id:${transbordo.id}`);
        if (transbordo.codigo_transbordo) {
          linked.add(`op:${String(transbordo.codigo_transbordo).trim().toUpperCase()}`);
        }
      } catch (err) {
        console.error("[validacao] restaurar cabeçalho:", transbordo.codigo_transbordo, err);
      }
    }
    return restored + collidingHeaders.length;
  })().finally(() => {
    restoreInFlight = null;
  });
  return restoreInFlight;
}
