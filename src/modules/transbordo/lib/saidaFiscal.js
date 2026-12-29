import { entities } from "@transbordo/services/entities";
import { base44 } from "@industrializacao/api/base44Client";
import {
  syncEstoqueSaldos,
  resolveEstoqueIdsFromSaidaConvencional,
} from "@transbordo/lib/estoqueSaldo";
import {
  isDestinoEmbalagemUnitaria,
  getQuantidadeEmbalagensFromVasilhame,
  getVolumePorEmbalagemFromVasilhame,
  buildPlacaEmbalagens,
} from "@transbordo/lib/tiposEmbalagem";
import { roundMass, roundVolume } from "@transbordo/lib/format";
import { todayDateInputValue } from "@/i18n/formatters";
import {
  TIPO_EMBALADO,
  TIPO_CONVENCIONAL,
  TIPO_IND_VASILHAME,
  TIPO_IND_RETORNO_MP,
  DESTINO_RETORNO_MP,
  ORIGEM_INDUSTRIALIZACAO,
  ORIGEM_TRANSBORDO,
  isIndustrializacaoItem,
  isTransbordoItem,
  isSaidaModuloPainel,
  allModulosRelevantesValidados,
  getModulosRelevantesSaida,
  itemFoiBaixado,
  itemTemFlagValidadoOrfao,
  isTanqueVazioItem,
  isItemSaidaVazio,
  calcSaidaQuantidadeTotal,
  saidaItemChave,
  applyItemValidacaoFlags,
  resolveItemOrigem,
  isSaidaCancelada,
} from "@transbordo/lib/saidaOrigem";
import { buildContainerYardRestorePatch } from "@transbordo/lib/saidaIndContainer";
import { deductStock, restoreStock } from "@industrializacao/lib/stockRpc";
import {
  rpcAbaterReservasSaida,
  rpcEstornarReservasSaida,
} from "@painel/lib/saidaReservas";
import { estoqueIdsFromSaidaItem } from "@painel/lib/saidaEmbaladoLotes";
import {
  alignSaidaItensVasilhames,
  resolveVasilhameDaSaida,
  saidaItemSemVasilhame,
} from "@transbordo/lib/vasilhameSaidaLink";
import {
  conferirAumentoNaSaida,
  conferirItensDaSaida,
  conteudoDoVasilhame,
} from "@transbordo/lib/travaQuantidade";
import { comCompensacao } from "@shared/lib/compensacao";
import { toast } from "@shared/components/ui/use-toast";

function isConvencionalSaidaItem(item) {
  return item?.tipo === TIPO_CONVENCIONAL || item?.tipo === "convencional";
}

/** Itens convencionais resolvem o estoque de origem via transbordo/vasilhame. */
function saidaPrecisaTransbordosParaItens(itens = []) {
  return (itens || []).some(
    (item) =>
      isConvencionalSaidaItem(item) &&
      item?.vasilhame_id &&
      !isTanqueVazioItem(item)
  );
}

function hasLoadedTransbordos(transbordos) {
  return Array.isArray(transbordos) && transbordos.length > 0;
}

function estoqueSyncOptions({ transbordos, estoque, vasilhames } = {}) {
  const options = {};
  if (hasLoadedTransbordos(transbordos)) options.allTransbordos = transbordos;
  if (Array.isArray(estoque) && estoque.length > 0) options.allEstoque = estoque;
  if (Array.isArray(vasilhames) && vasilhames.length > 0) {
    options.allVasilhames = vasilhames;
  }
  return options;
}

function parseDensidade(value) {
  return parseFloat(String(value || "0").replace(",", ".")) || 0;
}

/** Preserva flags de baixa de reserva após a RPC (evita snapshot desatualizado). */
function mergeReservaAbatimentoFlags(targetItens = [], sourceItens = []) {
  const byUid = new Map();
  const byReserva = new Map();
  for (const item of sourceItens || []) {
    const uid = String(item?.item_uid || "").trim();
    if (uid) byUid.set(uid, item);
    const reservaId = String(item?.reserva_id || "").trim();
    if (reservaId) byReserva.set(reservaId, item);
  }
  return (targetItens || []).map((item) => {
    const uid = String(item?.item_uid || "").trim();
    const reservaId = String(item?.reserva_id || "").trim();
    const src =
      (uid && byUid.get(uid)) ||
      (reservaId && byReserva.get(reservaId)) ||
      null;
    if (!src) return item;
    const next = { ...item };
    if ("reserva_abatida" in src) next.reserva_abatida = src.reserva_abatida;
    if ("quantidade_abatida" in src) next.quantidade_abatida = src.quantidade_abatida;
    if ("quantidade_carregada" in src) {
      next.quantidade_carregada = src.quantidade_carregada;
    }
    if ("abatimento_origem" in src) next.abatimento_origem = src.abatimento_origem;
    if ("quantidade_carregada_origem" in src) {
      next.quantidade_carregada_origem = src.quantidade_carregada_origem;
    }
    return next;
  });
}

function itemsForModuleScope(itens, moduleScope) {
  if (!moduleScope || moduleScope === "all") return itens || [];
  if (moduleScope === ORIGEM_INDUSTRIALIZACAO) {
    return (itens || []).filter(isIndustrializacaoItem);
  }
  return (itens || []).filter(isTransbordoItem);
}

function mergeValidacaoModulos(
  saida,
  moduleScope,
  checked,
  userNome,
  preservarValidacao
) {
  const prev =
    saida?.validacao_modulos &&
    typeof saida.validacao_modulos === "object" &&
    !Array.isArray(saida.validacao_modulos)
      ? { ...saida.validacao_modulos }
      : {};
  const hasEntries = Object.keys(prev).length > 0;
  // Legado: só seed como validado ao CONFIRMAR validação (nunca ao desvalidar).
  if (
    checked &&
    !hasEntries &&
    (saida?.enviado_ao_fiscal || saida?.status === "enviado_fiscal")
  ) {
    for (const m of getModulosRelevantesSaida(saida)) {
      prev[m] = { validado: true };
    }
  }
  const entryFor = (modulo) => {
    if (!checked) return { validado: false, usuario: null, data: null };
    if (preservarValidacao && prev[modulo]?.validado === true) return prev[modulo];
    return {
      validado: true,
      usuario: preservarValidacao ? saida.enviado_fiscal_usuario ?? null : userNome || null,
      data: preservarValidacao ? saida.enviado_fiscal_data ?? null : new Date().toISOString(),
    };
  };

  // Escopo global: aplica o toggle em todos os módulos relevantes.
  // Antes retornava `prev` intacto e, ao desvalidar, podia deixar
  // validacao_modulos[*].validado = true com enviado_ao_fiscal = false.
  if (!moduleScope || moduleScope === "all") {
    const mods = getModulosRelevantesSaida(saida);
    if (mods.length === 0) return prev;
    for (const m of mods) {
      prev[m] = entryFor(m);
    }
    return prev;
  }
  prev[moduleScope] = entryFor(moduleScope);
  return prev;
}

/** Densidade do vasilhame (campo, peso/volume atuais ou snapshot do item da saída). */
function resolveDensidade(vasilhame, item) {
  const fromField = parseDensidade(vasilhame?.densidade);
  if (fromField > 0) return fromField;

  const vol = Number(vasilhame?.volume) || 0;
  const peso = Number(vasilhame?.peso_liquido) || 0;
  if (vol > 0 && peso > 0) return peso / vol;

  const iVol = Number(item?.volume_solicitado) || 0;
  const iPeso =
    Number(item?.peso_liquido) || Number(item?.quantidade_solicitada) || 0;
  if (iVol > 0 && iPeso > 0) return iPeso / iVol;

  return 0;
}

function normalizeItemChavesFilter(itemChaves) {
  if (!itemChaves) return null;
  const list = itemChaves instanceof Set ? [...itemChaves] : [].concat(itemChaves);
  const keys = list.map((k) => String(k || "").trim()).filter(Boolean);
  return keys.length > 0 ? new Set(keys) : null;
}

/** Indexa entidades por id string — evita falha silenciosa number vs string no Map. */
function indexById(rows = []) {
  const map = new Map();
  for (const row of rows || []) {
    if (row?.id == null) continue;
    map.set(String(row.id), row);
  }
  return map;
}

function entityLabel(item, fallback = "selecionado") {
  return (
    item?.vasilhame_placa ||
    item?.vasilhame_barril ||
    item?.container_number ||
    item?.placa ||
    item?.lote ||
    fallback
  );
}

/**
 * Resolve containers da Industrialização por id (get), sem depender da janela
 * list(..., 1000) — causa clássica de Validado sem Expedido.
 */
async function resolveContainersByIds(ids = [], seedRows = []) {
  const byId = indexById(seedRows);
  const missing = [...new Set((ids || []).map((id) => String(id || "").trim()).filter(Boolean))]
    .filter((id) => !byId.has(id));
  if (missing.length === 0) return byId;

  const containerApi = base44.entities.Container;
  const fetched =
    typeof containerApi?.getByIds === "function"
      ? await containerApi.getByIds(missing)
      : await Promise.all(missing.map((id) => containerApi.get(id)));
  for (const row of fetched || []) {
    if (row?.id == null) continue;
    byId.set(String(row.id), row);
  }
  return byId;
}

async function resolveStocksByIds(ids = [], seedRows = []) {
  const byId = indexById(seedRows);
  const missing = [...new Set((ids || []).map((id) => String(id || "").trim()).filter(Boolean))]
    .filter((id) => !byId.has(id));
  if (missing.length === 0) return byId;

  const stockApi = base44.entities.RawMaterialStock;
  const fetched =
    typeof stockApi?.getByIds === "function"
      ? await stockApi.getByIds(missing)
      : await Promise.all(missing.map((id) => stockApi.get(id)));
  for (const row of fetched || []) {
    if (row?.id == null) continue;
    byId.set(String(row.id), row);
  }
  return byId;
}

/** Tanque esvaziado na validação (tolerância de arredondamento de volume). */
function isVolumeEsgotado(newVol, volTaken, currentVol) {
  if (roundVolume(newVol) <= 0) return true;
  if (volTaken > 0 && volTaken + 1e-9 >= currentVol) return true;
  return false;
}

/**
 * Patch de expedição / retorno ao pátio para container Industrialização.
 */
function buildIndContainerFiscalPatch(container, item, checked, dataSaida) {
  if (!checked) {
    const currentVolNow = Number(container?.volume) || 0;
    if (currentVolNow <= 0) {
      return (
        buildContainerYardRestorePatch(container, [{ item }]) || {
          status: "No Pátio",
          departure_date: null,
        }
      );
    }
    return {
      status: "No Pátio",
      departure_date: null,
    };
  }
  return {
    status: "Expedido",
    departure_date: dataSaida || null,
  };
}

/** Situação de baixa por item: muda se outro usuário validar, incluir ou remover. */
function assinaturaBaixa(saida) {
  return (saida?.itens || [])
    .filter((item) => !isItemSaidaVazio(item))
    .map((item) => `${saidaItemChave(item)}=${itemFoiBaixado(item, saida) ? 1 : 0}`)
    .sort()
    .join("|");
}

function assinaturaQuantidades(saida) {
  return (saida?.itens || [])
    .filter((item) => !isItemSaidaVazio(item))
    .map(
      (item) =>
        `${saidaItemChave(item)}=${Number(item.volume_solicitado) || 0}/${Number(item.quantidade_solicitada) || 0}`
    )
    .sort()
    .join("|");
}

const MSG_SAIDA_ALTERADA =
  "Esta saída foi alterada por outro usuário. Atualize a página e confira os itens antes de validar. Nada foi gravado.";

/** Situação da saída no banco agora; recusa se não for a que o usuário viu. */
async function carregarSaidaParaValidacao(vista) {
  const atual = await entities.saidas.get(vista.id);
  if (!atual?.id) {
    throw new Error("Saída não encontrada. Atualize a página. Nada foi gravado.");
  }
  // Quantidades podem diferir por ajuste de exibição da própria tela; só é
  // conflito quando a linha também mudou no banco.
  const linhaMudou =
    String(atual.updated_at || "") !== String(vista.updated_at || "");
  if (
    assinaturaBaixa(atual) !== assinaturaBaixa(vista) ||
    (linhaMudou && assinaturaQuantidades(atual) !== assinaturaQuantidades(vista))
  ) {
    throw new Error(MSG_SAIDA_ALTERADA);
  }
  return { ...vista, ...atual, itens: vista.itens };
}

/**
 * Grava a saída e confirma o resultado. Se a resposta se perder, relê para
 * saber se o banco gravou: desfazer uma validação já gravada devolveria saldo
 * de material que saiu.
 */
async function gravarSaidaConfirmada(saidaId, patch) {
  try {
    await entities.saidas.update(saidaId, patch);
    return;
  } catch (err) {
    let atual;
    try {
      atual = await entities.saidas.get(saidaId);
    } catch (leituraErr) {
      console.error("[saidaFiscal] Falha ao confirmar gravação:", leituraErr);
      const incerto = new Error(
        "A conexão falhou ao gravar a validação e não foi possível confirmar o resultado. Atualize a página e confira a saída antes de tentar novamente."
      );
      incerto.resultadoIncerto = true;
      throw incerto;
    }
    if (assinaturaBaixa(atual) === assinaturaBaixa({ ...atual, ...patch })) {
      return;
    }
    throw err;
  }
}

/** Valores atuais dos campos que serão alterados, para poder restaurá-los. */
function valoresAnteriores(row, patch) {
  const antes = {};
  for (const key of Object.keys(patch)) {
    if (key !== "id") antes[key] = row?.[key] ?? null;
  }
  return antes;
}

/** Quantidade que a RPC de estoque de fato movimentou. */
function quantidadeMovimentada(resultado, pedida) {
  const antes = Number(resultado?.balance_before);
  const depois = Number(resultado?.balance_after);
  return Number.isFinite(antes) && Number.isFinite(depois)
    ? Math.abs(antes - depois)
    : pedida;
}

function avisar(title, description) {
  toast({ title, description, variant: "destructive" });
}

/**
 * Alterna envio fiscal da saída:
 * - enviado: baixa estoque (embalado + convencional via origem), expede vasilhames
 * - aguardando: restaura estoque e retorna vasilhames ao pátio
 *
 * `itemChaves`: opcional — restringe o movimento a itens específicos
 * (desvalidação individual). Demais itens preservam o status atual.
 */
export async function applySaidaFiscalToggle(saidaVista, checked, options = {}) {
  if (!saidaVista?.id) throw new Error("Saída inválida");
  const saida = await carregarSaidaParaValidacao(saidaVista);
  const { updated, sincronizarSaldo } = await comCompensacao((compensacao) =>
    movimentarSaidaFiscal(saida, checked, options, compensacao)
  );

  // Daqui em diante a validação já está gravada: falha no recálculo não a desfaz.
  try {
    await sincronizarSaldo();
  } catch (err) {
    console.error("[saidaFiscal] Falha ao recalcular saldo:", err);
    avisar(
      checked
        ? "Saída validada, mas o saldo não foi recalculado"
        : "Validação removida, mas o saldo não foi recalculado",
      `${err?.message || "Falha na sincronização."} Não repita a operação; atualize a página e confira o saldo do lote.`
    );
  }
  return updated;
}

async function movimentarSaidaFiscal(
  saida,
  checked,
  {
    userNome = "",
    estoque = [],
    vasilhames = [],
    transbordos = null,
    moduleScope = "all",
    itemChaves = null,
  },
  compensacao
) {
  if (isSaidaCancelada(saida)) {
    throw new Error(
      "Não é possível alterar a validação de uma saída com carregamento cancelado. A baixa de saldo e a data de saída permanecem registradas."
    );
  }

  const rawItens = saida.itens || [];
  if (checked && rawItens.length === 0) {
    throw new Error(
      "Não é possível validar uma saída sem produtos. Edite a saída e adicione os tanques/produtos."
    );
  }

  const chavesFiltro = normalizeItemChavesFilter(itemChaves);

  // Regravação do transbordo cria outro id para o mesmo tanque. A saída
  // antiga ainda aponta para o id removido; a placa localiza o registro atual.
  let vasilhameRows = vasilhames || [];
  if (rawItens.some((item) => saidaItemSemVasilhame(item, vasilhameRows, { preferPatio: checked }))) {
    const fresh = await entities.vasilhames.list();
    const merged = new Map(vasilhameRows.map((row) => [String(row.id), row]));
    for (const row of fresh || []) merged.set(String(row.id), row);
    vasilhameRows = [...merged.values()];
  }
  const itensAll = alignSaidaItensVasilhames(rawItens, vasilhameRows, {
    preferPatio: checked,
  });
  const scope =
    isSaidaModuloPainel(saida) &&
    (moduleScope === ORIGEM_TRANSBORDO ||
      moduleScope === ORIGEM_INDUSTRIALIZACAO)
      ? moduleScope
      : "all";
  const itensEscopo = itemsForModuleScope(itensAll, scope);
  const scopedRefs = new Set(itensEscopo);
  const matchChave = (item) => {
    if (!chavesFiltro) return true;
    const chave = saidaItemChave(item);
    return Boolean(chave && chavesFiltro.has(chave));
  };
  const itensJaBaixados = itensEscopo.filter((item) => itemFoiBaixado(item, saida));
  const itensPendentes = itensEscopo.filter((item) => item?.validado === false);
  // Validar de novo só baixa o tanque incluído depois. Reverter desfaz o que já saiu.
  const somentePendentes =
    checked && !chavesFiltro && itensPendentes.length > 0 && itensJaBaixados.length > 0;
  // Desvalidar também limpa flag órfã (validado:true com módulo já pendente),
  // para o histórico de embalagens deixar de mostrar a saída.
  const itensInformados = itensEscopo.filter((item) => !isItemSaidaVazio(item));
  if (
    checked &&
    itensInformados.length > 0 &&
    itensInformados.every((item) => itemFoiBaixado(item, saida))
  ) {
    throw new Error("Esta saída já está validada. Nada foi gravado.");
  }
  let itensMovimento = !checked
    ? itensEscopo.filter(
        (item) => itemFoiBaixado(item, saida) || itemTemFlagValidadoOrfao(item)
      )
    : somentePendentes
      ? itensPendentes
      : itensEscopo;
  if (chavesFiltro) {
    itensMovimento = itensMovimento.filter(matchChave);
    if (itensMovimento.length === 0) {
      throw new Error(
        checked
          ? "Nenhum item pendente encontrado para validar."
          : "Nenhum item validado encontrado para desvalidar."
      );
    }
  }
  const movimentoRefs = new Set(itensMovimento);
  const itens = itensMovimento;
  // Data de saída registrada nos vasilhames/containers = data programada da saída.
  // Fallback para a data local atual caso data_programada não esteja preenchida.
  const dataSaidaRegistro = todayDateInputValue();
  const dataSaidaProgramada = saida.data_programada || "";
  const dataSaida = dataSaidaProgramada || dataSaidaRegistro;

  const estoqueById = indexById(estoque);
  const vasilhameById = indexById(vasilhameRows);
  // Saídas só de Industrialização (container/retorno de MP) não precisam do
  // histórico completo de 01_transbordos. A listagem integral estoura timeout
  // e bloqueava a validação (ex.: s559).
  let transbordosCarregados = hasLoadedTransbordos(transbordos);
  let allTransbordos = transbordosCarregados ? transbordos : [];
  const ensureTransbordos = async () => {
    if (!transbordosCarregados) {
      allTransbordos = (await entities.transbordos.list()) || [];
      transbordosCarregados = true;
    }
    return allTransbordos;
  };
  if (saidaPrecisaTransbordosParaItens(itensAll)) {
    await ensureTransbordos();
  }

  const containerIdsNeeded = [
    ...new Set(
      itens
        .filter((i) => i.tipo === TIPO_IND_VASILHAME && i.container_id)
        .map((i) => String(i.container_id))
    ),
  ];
  const stockIdsNeeded = [
    ...new Set(
      itens
        .filter(
          (i) =>
            i.tipo === TIPO_IND_RETORNO_MP && i.stock_id && !i.movement_id
        )
        .map((i) => String(i.stock_id))
    ),
  ];

  let containerById = new Map();
  let stockById = new Map();
  if (containerIdsNeeded.length > 0 || stockIdsNeeded.length > 0) {
    const [containersResolved, stocksResolved] = await Promise.all([
      containerIdsNeeded.length > 0
        ? resolveContainersByIds(containerIdsNeeded)
        : Promise.resolve(new Map()),
      stockIdsNeeded.length > 0
        ? resolveStocksByIds(stockIdsNeeded)
        : Promise.resolve(new Map()),
    ]);
    containerById = containersResolved;
    stockById = stocksResolved;
  }

  const updatedItens = itensAll.map((item) => {
    if (scope !== "all" && !scopedRefs.has(item)) return item;
    // Placeholders sem produto não entram na validação — permanecem
    // editáveis para o usuário completar depois, sem exigir desvalidação.
    if (isItemSaidaVazio(item)) {
      return { ...item, validado: false };
    }
    if (!movimentoRefs.has(item)) {
      // Desvalidação individual: não altera os demais itens do escopo.
      if (!checked && chavesFiltro) return item;
      if (!checked) {
        return applyItemValidacaoFlags(item, false, {
          hadBaixa: itemFoiBaixado(item, saida),
        });
      }
      if (itemFoiBaixado(item, saida) || item.validado === true) {
        return applyItemValidacaoFlags(item, true, { hadBaixa: true });
      }
      return item;
    }
    const hadBaixa = itemFoiBaixado(item, saida) || item.validado === true;
    if (item.tipo === "embalado" && item.entrada_id) {
      const e = estoqueById.get(String(item.entrada_id));
      const estoqueAtual = e?.saldo_final ?? e?.saldo_atual ?? 0;
      const qtdBaixa =
        item.quantidade_carregada != null && item.quantidade_carregada !== ""
          ? Number(item.quantidade_carregada) || 0
          : item.quantidade_solicitada || 0;
      return applyItemValidacaoFlags(
        {
          ...item,
          estoque_atual: estoqueAtual,
          estoque_final: Math.max(0, estoqueAtual - (checked ? qtdBaixa : 0)),
        },
        checked,
        { hadBaixa }
      );
    }
    if (
      item.tipo === "convencional" &&
      item.vasilhame_id &&
      !isTanqueVazioItem(item)
    ) {
      const v = vasilhameById.get(String(item.vasilhame_id));
      const volDisponivel = v?.volume || 0;
      return applyItemValidacaoFlags(
        {
          ...item,
          volume_disponivel: volDisponivel,
          saldo_final: Math.max(
            0,
            volDisponivel - (checked ? item.volume_solicitado || 0 : 0)
          ),
        },
        checked,
        { hadBaixa }
      );
    }
    if (item.tipo === TIPO_IND_VASILHAME && item.container_id) {
      const c = containerById.get(String(item.container_id));
      const volDisponivel = c?.volume || 0;
      return applyItemValidacaoFlags(
        {
          ...item,
          volume_disponivel: volDisponivel,
          saldo_final: Math.max(
            0,
            volDisponivel - (checked ? item.volume_solicitado || 0 : 0)
          ),
        },
        checked,
        { hadBaixa }
      );
    }
    if (item.tipo === TIPO_IND_RETORNO_MP && item.stock_id && !item.movement_id) {
      const s = stockById.get(String(item.stock_id));
      const estoqueAtual = s?.current_stock || 0;
      return applyItemValidacaoFlags(
        {
          ...item,
          estoque_atual: estoqueAtual,
          estoque_final: Math.max(
            0,
            estoqueAtual - (checked ? item.quantidade_solicitada || 0 : 0)
          ),
        },
        checked,
        { hadBaixa }
      );
    }
    return applyItemValidacaoFlags(item, checked, { hadBaixa });
  });

  // Status do módulo após o movimento. Desvalidação individual mantém o
  // módulo validado enquanto ainda houver item baixado naquele escopo.
  const saidaAposItens = { ...saida, itens: updatedItens };
  const itensEscopoApos = itemsForModuleScope(updatedItens, scope);
  const aindaBaixadosNoEscopo = itensEscopoApos.some((item) =>
    itemFoiBaixado(item, saidaAposItens)
  );
  const moduleChecked = chavesFiltro
    ? aindaBaixadosNoEscopo
      ? true
      : false
    : checked;

  // Ao estornar um item, a validação dos demais conserva data e responsável.
  const preservarValidacao = !checked && Boolean(chavesFiltro);
  const validacaoModulos = mergeValidacaoModulos(
    saida,
    scope,
    moduleChecked,
    userNome,
    preservarValidacao
  );
  const allDone =
    scope === "all"
      ? moduleChecked
      : allModulosRelevantesValidados(
          { ...saida, itens: updatedItens },
          validacaoModulos
        );

  const updates = {
    enviado_ao_fiscal: allDone,
    status: allDone ? "enviado_fiscal" : "aguardando",
    validacao_modulos: validacaoModulos,
  };
  if (!allDone || !preservarValidacao) {
    updates.enviado_fiscal_usuario = allDone ? userNome || null : null;
    updates.enviado_fiscal_data = allDone ? new Date().toISOString() : null;
  }

  if (checked) {
    // Carregamento genérico não existe no cadastro: valida o item da saída
    // e não exige (nem registra) saída de vasilhame, saldo ou produto.
    const lost = itens.find(
      (item) =>
        item?.tipo === "convencional" &&
        !isTanqueVazioItem(item) &&
        (item.vasilhame_id || item.vasilhame_placa || item.vasilhame_barril) &&
        !vasilhameById.get(String(item.vasilhame_id || ""))
    );
    if (lost) {
      throw new Error(
        `Não foi possível registrar a data de saída do vasilhame ${entityLabel(lost)}. Atualize a página e tente novamente.`
      );
    }
    const lostContainer = itens.find(
      (item) =>
        item?.tipo === TIPO_IND_VASILHAME &&
        item.container_id &&
        !containerById.get(String(item.container_id))
    );
    if (lostContainer) {
      throw new Error(
        `Não foi possível expedir o vasilhame ${entityLabel(lostContainer)}. Atualize a página e tente novamente.`
      );
    }
    const lostStock = itens.find(
      (item) =>
        item?.tipo === TIPO_IND_RETORNO_MP &&
        !item.movement_id &&
        item.stock_id &&
        !stockById.get(String(item.stock_id))
    );
    if (lostStock) {
      throw new Error(
        `Matéria-prima do lote ${lostStock.lote || lostStock.produto_nome || "informado"} não encontrada no estoque. Nada foi gravado.`
      );
    }
  }

  // Convencional Transbordo: expedir / retornar ao pátio ANTES do sync de estoque.
  // Se o sync rodar com vasilhame ainda "Expedido" após reverter o fiscal,
  // calcVasilhamesExpedidosPatio rebaixa o saldo indevidamente.
  const volByVasilhame = {};
  const itemByVasilhame = {};
  itens.forEach((item) => {
    if (item.tipo !== "convencional" || !item.vasilhame_id || isTanqueVazioItem(item))
      return;
    const vid = String(item.vasilhame_id);
    const vol = item.volume_solicitado || 0;
    volByVasilhame[vid] = (volByVasilhame[vid] || 0) + vol;
    if (!itemByVasilhame[vid]) {
      itemByVasilhame[vid] = item;
    }
  });

  // Confere antes da primeira gravação, já com os tanques lidos do banco.
  const pendentesDeBaixa = new Set(
    itens.filter((item) => !itemFoiBaixado(item, saida)).map((item) => itensAll.indexOf(item))
  );
  const conferirQuantidades = async () => {
    if (!checked) return;
    await conferirItensDaSaida({
      saidaId: saida.id,
      itens: updatedItens.filter((_, i) => pendentesDeBaixa.has(i)),
      vasilhameById,
      containerById,
      transbordos: allTransbordos,
    });
  };

  const vasilhameIds = Object.keys(volByVasilhame);
  if (vasilhameIds.length === 0) await conferirQuantidades();
  if (vasilhameIds.length > 0) {
    // Volume fresco do banco em lote — evita N+1 e residual fantasma.
    const freshRows =
      typeof entities.vasilhames.getByIds === "function"
        ? await entities.vasilhames.getByIds(vasilhameIds)
        : (
            await Promise.all(
              vasilhameIds.map((vid) => entities.vasilhames.get(vid))
            )
          ).filter(Boolean);
    const freshById = new Map(
      (freshRows || [])
        .filter((row) => row?.id != null)
        .map((row) => [String(row.id), row])
    );
    for (const vid of vasilhameIds) {
      const row = freshById.get(vid);
      if (row) {
        vasilhameById.set(String(row.id), row);
      } else {
        vasilhameById.delete(vid);
      }
    }

    // Id gravado na saída pode ter sido removido na regravação do transbordo.
    // Remapeia por placa/barril antes do bulkUpdate (evita "Registro não encontrado").
    const missingIds = vasilhameIds.filter((vid) => !vasilhameById.get(vid));
    if (missingIds.length > 0) {
      const freshList = await entities.vasilhames.list();
      for (const row of freshList || []) {
        if (row?.id == null) continue;
        vasilhameById.set(String(row.id), row);
      }
      vasilhameRows = [...vasilhameById.values()];

      for (const staleId of missingIds) {
        const item = itemByVasilhame[staleId];
        const resolved = resolveVasilhameDaSaida(item, vasilhameRows, {
          preferPatio: checked,
          dataSaida,
        });
        if (!resolved?.id) continue;
        const resolvedId = String(resolved.id);
        if (resolvedId === staleId) continue;

        volByVasilhame[resolvedId] =
          (volByVasilhame[resolvedId] || 0) + (volByVasilhame[staleId] || 0);
        if (!itemByVasilhame[resolvedId]) {
          itemByVasilhame[resolvedId] = {
            ...item,
            vasilhame_id: resolved.id,
            vasilhame_placa: resolved.placa || item?.vasilhame_placa || "",
            vasilhame_barril:
              resolved.barril ?? item?.vasilhame_barril ?? "",
          };
        }
        delete volByVasilhame[staleId];
        delete itemByVasilhame[staleId];

        for (let i = 0; i < updatedItens.length; i += 1) {
          const it = updatedItens[i];
          if (String(it?.vasilhame_id || "") !== staleId) continue;
          updatedItens[i] = {
            ...it,
            vasilhame_id: resolved.id,
            vasilhame_placa: resolved.placa || it.vasilhame_placa || "",
            vasilhame_barril: resolved.barril ?? it.vasilhame_barril ?? "",
          };
        }
      }
    }

    await conferirQuantidades();

    const vasilhameUpdates = [];
    for (const vid of Object.keys(volByVasilhame)) {
      const v = vasilhameById.get(vid);
      const item = itemByVasilhame[vid];
      if (!v?.id) {
        if (checked) {
          throw new Error(
            `Não foi possível registrar a data de saída do vasilhame ${entityLabel(item)}. Atualize a página e tente novamente.`
          );
        }
        // Desvalidação: tanque já ausente — não bloqueia reverter o status.
        continue;
      }

      const volTaken = volByVasilhame[vid] || 0;
      const volAdj = volTaken * (checked ? -1 : 1);
      const currentVol = Number(v?.volume) || 0;
      const currentPeso = Number(v?.peso_liquido) || 0;
      const computedVol = Math.max(0, roundVolume(currentVol + volAdj));
      const dens = resolveDensidade(v, item);
      const computedPesoLiq =
        dens > 0
          ? roundMass(computedVol * dens)
          : Math.max(
              0,
              roundMass(
                currentPeso +
                  (checked
                    ? -(item?.peso_liquido || 0)
                    : item?.peso_liquido || 0)
              )
            );

      const wasExpedido =
        String(v?.status || "") === "Expedido" ||
        (v?.data_saida != null && String(v.data_saida).trim() !== "");
      const expedir =
        checked && isVolumeEsgotado(computedVol, volTaken, currentVol);

      // Saída total: mantém volume/peso no cadastro (edição/auditoria).
      // Baixa de estoque e exclusão do pátio usam status Expedido + data_saida.
      // Saída parcial (ainda No Pátio): continua abatendo volume/peso.
      let patch;
      if (expedir) {
        patch = {
          id: String(v.id),
          status: "Expedido",
          data_saida: dataSaida || null,
        };
        if (currentVol <= 0 && Number(item?.volume_disponivel) > 0) {
          const restoredVol = roundVolume(Number(item.volume_disponivel));
          const restoredPeso =
            dens > 0
              ? roundMass(restoredVol * dens)
              : Number(item?.peso_liquido) || currentPeso;
          patch.volume = restoredVol;
          patch.peso_liquido = restoredPeso;
          patch.peso_bruto = roundMass((Number(v?.tara) || 0) + restoredPeso);
        }
      } else if (!checked && wasExpedido && currentVol > 0) {
        patch = {
          id: String(v.id),
          status: "No Pátio",
          data_saida: null,
        };
      } else {
        patch = {
          id: String(v.id),
          volume: computedVol,
          peso_liquido: computedPesoLiq,
          peso_bruto: roundMass((Number(v?.tara) || 0) + computedPesoLiq),
          status: "No Pátio",
          data_saida: null,
        };
      }

      if (isDestinoEmbalagemUnitaria(v?.tipo) && !expedir) {
        const qtdAtual = getQuantidadeEmbalagensFromVasilhame(v);
        const volPorEmb =
          getVolumePorEmbalagemFromVasilhame(v) ||
          Number(item?.volume_por_embalagem) ||
          0;
        const qtdSaida =
          Number(item?.quantidade_embalagens) > 0
            ? Math.round(Number(item.quantidade_embalagens))
            : volPorEmb > 0
              ? Math.round(Math.abs(volAdj) / volPorEmb)
              : 0;
        const qtdNova = Math.max(
          0,
          qtdAtual + (checked ? -qtdSaida : qtdSaida)
        );
        const patchVol = Number(patch.volume ?? computedVol) || 0;
        const patchPeso = Number(patch.peso_liquido ?? computedPesoLiq) || 0;
        patch.placa = buildPlacaEmbalagens(qtdNova, v.tipo);
        patch.composicao = (v.composicao || []).map((c, i) =>
          i === 0
            ? {
                ...c,
                quantidade_embalagens: qtdNova,
                quantidade_l: patchVol,
                quantidade_kg: patchPeso,
                volume_por_embalagem: volPorEmb || c.volume_por_embalagem,
              }
            : c
        );
      }

      vasilhameUpdates.push(patch);
    }
    if (vasilhameUpdates.length > 0) {
      // Valores absolutos: registrar antes cobre a gravação parcial do lote.
      const antes = vasilhameUpdates.map((patch) => ({
        id: patch.id,
        ...valoresAnteriores(vasilhameById.get(String(patch.id)), patch),
      }));
      compensacao.registrar("situação dos vasilhames", () =>
        entities.vasilhames.bulkUpdate(antes)
      );
      await entities.vasilhames.bulkUpdate(vasilhameUpdates);
    }
  }

  // Industrialização: expedir / retornar containers ANTES de marcar a saída.
  // Antes o status Validado era gravado primeiro e um container ausente era
  // ignorado com `continue` — gerava Validado + No Pátio sem data de saída.
  const volByContainer = {};
  const itemByContainer = {};
  itens.forEach((item) => {
    if (item.tipo !== TIPO_IND_VASILHAME || !item.container_id) return;
    const cid = String(item.container_id);
    const vol = item.volume_solicitado || 0;
    volByContainer[cid] = (volByContainer[cid] || 0) + vol;
    if (!itemByContainer[cid]) {
      itemByContainer[cid] = item;
    }
  });

  for (const cid of Object.keys(volByContainer)) {
    const c = containerById.get(cid);
    const item = itemByContainer[cid];
    if (!c) {
      if (checked) {
        throw new Error(
          `Não foi possível expedir o vasilhame ${entityLabel(item)}. Atualize a página e tente novamente.`
        );
      }
      continue;
    }
    const patch = buildIndContainerFiscalPatch(c, item, checked, dataSaida);
    const antes = valoresAnteriores(c, patch);
    compensacao.registrar(`situação do vasilhame ${entityLabel(item)}`, () =>
      base44.entities.Container.update(cid, antes)
    );
    await base44.entities.Container.update(cid, patch);
    containerById.set(cid, { ...c, ...patch });
  }

  // Estoques afetados pelo movimento fiscal de embalado e convencional.
  // Usa os itens já remapeados (`updatedItens`) e a lista fresca de vasilhames
  // (`vasilhameById`) para resolver sempre pelo ID real do tanque e sua origem
  // em estoque — mesmo quando o lote foi editado na tela de Vasilhames ou o
  // vasilhame_id foi remapeado após regravação de transbordo.
  const embaladoIds = itens.flatMap((i) => estoqueIdsFromSaidaItem(i));
  const convencionalIds = resolveEstoqueIdsFromSaidaConvencional(
    updatedItens,
    [...vasilhameById.values()],
    allTransbordos || [],
    estoque
  );
  const estoqueIds = [...new Set([...embaladoIds, ...convencionalIds])];

  // Industrialização: retorno de MP — baixa estoque e registra movimentação fiscal
  for (const item of itens) {
    if (item.tipo !== TIPO_IND_RETORNO_MP) continue;

    // Movimentação fiscal já existente: estoque já foi baixado na Industrialização.
    // Ao validar/desvalidar a saída, apenas grava/limpa a data de saída (como vasilhames).
    if (item.movement_id) {
      try {
        await base44.entities.StockMovement.update(item.movement_id, {
          data_saida: checked ? dataSaida : null,
        });
      } catch (err) {
        // Não bloqueia a validação fiscal, mas o usuário precisa saber.
        console.error("[saidaFiscal] Data de saída da movimentação:", err);
        avisar(
          "Data de saída não gravada na movimentação de MP",
          `Lote ${item.lote || "—"}: ${err?.message || "falha ao atualizar"}.`
        );
      }
      continue;
    }
    if (!item.stock_id) continue;

    const stock = stockById.get(String(item.stock_id));
    if (!stock) {
      avisar(
        "Saldo de MP não devolvido",
        `O lote ${item.lote || "—"} não existe mais no estoque.`
      );
      continue;
    }

    const qtd = item.quantidade_solicitada || 0;
    const available = stock.current_stock || 0;

    if (checked) {
      const adjusted = qtd > 0 ? await deductStock(stock.id, qtd) : null;
      const baixado = adjusted ? quantidadeMovimentada(adjusted, qtd) : 0;
      if (baixado > 0) {
        compensacao.registrar(`baixa da MP lote ${stock.lot || "—"}`, () =>
          restoreStock(stock.id, baixado)
        );
      }
      const newBalance = Number(adjusted?.balance_after ?? Math.max(0, available - qtd));
      const balanceBefore = Number(adjusted?.balance_before ?? available);
      const obsTag = `[saida:${saida.id}] Saída comercial ${saida.codigo || ""}`.trim();
      const movimento = await base44.entities.StockMovement.create({
        stock_id: stock.id,
        entry_id: stock.entry_id || "",
        mp_code: stock.mp_code || item.produto_codigo || "",
        mp_name: stock.mp_name || item.produto_nome || "",
        client: stock.client || saida.cliente_nome || "",
        lot: stock.lot || item.lote || "",
        quantity: qtd,
        unit: stock.unit || item.unidade || "kg",
        destination: DESTINO_RETORNO_MP,
        observations: obsTag,
        operator: userNome || "",
        movement_date: new Date().toISOString(),
        data_saida: dataSaida,
        balance_before: balanceBefore,
        balance_after: newBalance,
      });
      if (movimento?.id) {
        compensacao.registrar(`movimentação da MP lote ${stock.lot || "—"}`, () =>
          base44.entities.StockMovement.delete(movimento.id)
        );
      }
      stockById.set(String(stock.id), { ...stock, current_stock: newBalance });
    } else {
      // Reverte: remove movimentações geradas por esta saída e devolve o saldo
      const linked = await base44.entities.StockMovement.filter({
        stock_id: item.stock_id,
        destination: DESTINO_RETORNO_MP,
      });
      const tag = `[saida:${saida.id}]`;
      const movimentosDaSaida = (linked || []).filter((mov) =>
        String(mov.observations || "").includes(tag)
      );
      const adjusted = qtd > 0 ? await restoreStock(stock.id, qtd) : null;
      if (adjusted) {
        compensacao.registrar(`devolução da MP lote ${stock.lot || "—"}`, () =>
          deductStock(stock.id, quantidadeMovimentada(adjusted, qtd))
        );
      }
      for (const mov of movimentosDaSaida) {
        await base44.entities.StockMovement.delete(mov.id);
        const { id: _id, ...dadosMov } = mov;
        compensacao.registrar(`movimentação da MP lote ${stock.lot || "—"}`, () =>
          base44.entities.StockMovement.create(dadosMov)
        );
      }
      const newBalance = Number(adjusted?.balance_after ?? available + qtd);
      stockById.set(String(stock.id), { ...stock, current_stock: newBalance });
    }
  }

  // Reserva comercial: abate/estorna ANTES de gravar a validação.
  // Evita marcar validado e depois falhar na RPC, e evita sobrescrever
  // reserva_abatida=true com um snapshot desatualizado (ex.: S306).
  let itensFinais = updatedItens;
  const controlaReserva = (updatedItens || []).some(
    (item) =>
      item?.tipo === "embalado" &&
      (item.reserva_id || item.sem_reserva === true || item.reserva_abatida)
  );
  if ((scope === "all" || scope === ORIGEM_TRANSBORDO) && controlaReserva) {
    if (checked) {
      await rpcAbaterReservasSaida(saida.id, null, "fiscal");
      compensacao.registrar("baixa das reservas", () =>
        rpcEstornarReservasSaida(saida.id, "fiscal")
      );
      try {
        const fresh = await entities.saidas.get(saida.id);
        itensFinais = mergeReservaAbatimentoFlags(updatedItens, fresh?.itens);
      } catch {
        // Flags já persistidas pela RPC.
      }
    } else if (!chavesFiltro) {
      await rpcEstornarReservasSaida(saida.id, "fiscal");
      compensacao.registrar("estorno das reservas", () =>
        rpcAbaterReservasSaida(saida.id, null, "fiscal")
      );
      try {
        const fresh = await entities.saidas.get(saida.id);
        itensFinais = mergeReservaAbatimentoFlags(updatedItens, fresh?.itens);
      } catch {
        // Flags já limpas pela RPC.
      }
    } else {
      // Desvalidação individual: estorna só os itens movidos, preservando os demais.
      const chavesMovimento = new Set(
        itensMovimento.map((item) => saidaItemChave(item)).filter(Boolean)
      );
      itensFinais = await estornarReservasItensSelecionados(
        saida.id,
        updatedItens,
        chavesMovimento,
        "fiscal",
        { persist: false, compensacao }
      );
    }
  }

  // Status da saída só depois dos tanques/containers e da reserva.
  // Se a gravação falhar, a validação não fica marcada sem data de saída / Expedido.
  const quantidade_total = calcSaidaQuantidadeTotal(itensFinais);
  const antesDeGravar = await entities.saidas.get(saida.id);
  if (assinaturaBaixa(antesDeGravar) !== assinaturaBaixa(saida)) {
    throw new Error(MSG_SAIDA_ALTERADA);
  }
  await gravarSaidaConfirmada(saida.id, {
    ...updates,
    itens: itensFinais,
    quantidade_total,
  });
  compensacao.confirmar();

  // O recálculo lê as saídas persistidas, inclusive as flags por item.
  // Reusa o snapshot já carregado para não repetir 01_transbordos.list.
  const sincronizarSaldo = async () => {
    if (estoqueIds.length === 0) return;
    const transbordosSaldo = await ensureTransbordos();
    await syncEstoqueSaldos(
      estoqueIds,
      estoqueSyncOptions({
        transbordos: transbordosSaldo,
        estoque,
        vasilhames: [...vasilhameById.values()],
      })
    );
  };

  return {
    updated: {
      ...saida,
      ...updates,
      itens: itensFinais,
      quantidade_total,
    },
    sincronizarSaldo,
  };
}

/**
 * Remove a validação de um único item, preservando os demais e o histórico.
 */
export async function applySaidaItemDevalidacao(saida, item, options = {}) {
  const chave = saidaItemChave(item);
  if (!chave) {
    throw new Error("Não foi possível identificar o item para desvalidar.");
  }
  if (!itemFoiBaixado(item, saida) && !itemTemFlagValidadoOrfao(item)) {
    throw new Error("Este item já está pendente de validação.");
  }
  const moduleScope =
    options.moduleScope ||
    (isSaidaModuloPainel(saida) ? resolveItemOrigem(item) : "all");
  return applySaidaFiscalToggle(saida, false, {
    ...options,
    moduleScope,
    itemChaves: [chave],
  });
}

/** Estorno seletivo de reservas (desvalidação de itens específicos). */
async function estornarReservasItensSelecionados(
  saidaId,
  itens,
  chavesMovimento,
  origem = "fiscal",
  { persist = true, compensacao = null } = {}
) {
  let changed = false;
  const next = [];
  for (const item of itens || []) {
    const chave = saidaItemChave(item);
    if (
      !chave ||
      !chavesMovimento.has(chave) ||
      item?.tipo !== "embalado"
    ) {
      next.push(item);
      continue;
    }
    if (
      item.reserva_abatida &&
      (item.abatimento_origem || "carregamento") === origem &&
      item.reserva_id
    ) {
      const qtd = Math.round(Number(item.quantidade_abatida) || 0);
      let restored = qtd <= 0;
      if (qtd > 0) {
        try {
          const reserva = await entities.materialReservas.get(item.reserva_id);
          if (reserva?.id) {
            const atual = Math.round(Number(reserva.quantidade) || 0);
            // Baixa total preserva a qty no registro removido — só reativa.
            // Baixa parcial (ou legado qty=0) devolve a parcela abatida.
            const nextQty =
              reserva.status === "removida" && atual > 0 ? atual : atual + qtd;
            const patch = {
              quantidade: nextQty,
              status: "ativa",
              removido_em: null,
              removido_por_id: null,
              removido_por_nome: null,
              motivo_remocao: null,
            };
            await entities.materialReservas.update(reserva.id, patch);
            const antes = valoresAnteriores(reserva, patch);
            compensacao?.registrar("estorno da reserva do item", () =>
              entities.materialReservas.update(reserva.id, antes)
            );
            restored = true;
          }
        } catch (err) {
          console.error(
            "[saidaFiscal] Falha ao estornar reserva do item desvalidado:",
            err
          );
          throw err;
        }
      }
      // Não limpa a flag se o estorno da reserva falhou (evita estado órfão).
      if (!restored) {
        next.push(item);
        continue;
      }
      const cleared = { ...item, reserva_abatida: false, quantidade_abatida: null };
      delete cleared.abatimento_origem;
      delete cleared.quantidade_carregada;
      next.push(cleared);
      changed = true;
      continue;
    }
    if (
      item.sem_reserva === true &&
      item.quantidade_carregada_origem === origem
    ) {
      const cleared = { ...item };
      delete cleared.quantidade_carregada;
      delete cleared.quantidade_carregada_origem;
      next.push(cleared);
      changed = true;
      continue;
    }
    next.push(item);
  }
  if (changed && persist) {
    await entities.saidas.update(saidaId, { itens: next });
  }
  return next;
}

function sumVolByVasilhame(itens = []) {
  const map = {};
  const itemById = {};
  const qtdEmbById = {};
  (itens || []).forEach((item) => {
    if (item?.tipo !== TIPO_CONVENCIONAL && item?.tipo !== "convencional") return;
    if (!item.vasilhame_id || isTanqueVazioItem(item)) return;
    const vid = item.vasilhame_id;
    map[vid] = (map[vid] || 0) + (Number(item.volume_solicitado) || 0);
    qtdEmbById[vid] =
      (qtdEmbById[vid] || 0) + (Number(item.quantidade_embalagens) || 0);
    if (!itemById[vid]) itemById[vid] = item;
  });
  return { map, itemById, qtdEmbById };
}

/**
 * Após editar/salvar uma saída já validada (fiscal):
 * - ajusta volumes dos vasilhames Transbordo (itens removidos/alterados)
 * - recalcula saldo_final do estoque embalado + origens convencionais
 *
 * Não altera containers nem estoque da Industrialização.
 */
export async function resyncTransbordoStockAfterSaidaEdit(
  previousSaida,
  nextItens = [],
  {
    estoque = [],
    vasilhames: vasilhamesDaTela = [],
    transbordos = null,
    dataSaida = null,
    compensacao = null,
  } = {}
) {
  // Item ainda pendente nunca saiu do tanque: não há volume a devolver.
  const prevItens = (previousSaida?.itens || []).filter((item) =>
    itemFoiBaixado(item, previousSaida)
  );
  const oldEmb = prevItens.filter(
    (i) =>
      (i.tipo === TIPO_EMBALADO || i.tipo === "embalado") &&
      estoqueIdsFromSaidaItem(i).length > 0
  );
  const newEmb = (nextItens || []).filter(
    (i) =>
      (i.tipo === TIPO_EMBALADO || i.tipo === "embalado") &&
      estoqueIdsFromSaidaItem(i).length > 0
  );

  const oldConv = sumVolByVasilhame(prevItens);
  const newConv = sumVolByVasilhame(nextItens);
  const vasilhameIds = new Set([
    ...Object.keys(oldConv.map),
    ...Object.keys(newConv.map),
  ]);

  // O volume é ajustado pela diferença: precisa partir do valor atual do banco,
  // não do que estava na tela quando o formulário abriu.
  let vasilhames = vasilhamesDaTela;
  if (vasilhameIds.size > 0) {
    const atuais = await entities.vasilhames.getByIds([...vasilhameIds]);
    const porId = indexById(vasilhamesDaTela);
    for (const row of atuais || []) porId.set(String(row.id), row);
    vasilhames = [...porId.values()];
  }
  const vasilhameById = indexById(vasilhames);
  const dataSaidaRegistro = dataSaida || todayDateInputValue();

  if (vasilhameIds.size > 0) {
    const patches = [];
    const anteriores = [];
    const seenTargets = new Set();
    for (const vid of vasilhameIds) {
      const item = newConv.itemById[vid] || oldConv.itemById[vid];
      const v =
        vasilhameById.get(String(vid)) ||
        resolveVasilhameDaSaida(
          {
            tipo: "convencional",
            vasilhame_id: vid,
            vasilhame_placa: item?.vasilhame_placa,
            vasilhame_barril: item?.vasilhame_barril,
          },
          vasilhames,
          { preferPatio: true }
        );
      if (!v || seenTargets.has(String(v.id))) continue;
      seenTargets.add(String(v.id));
      const oldVol = oldConv.map[vid] || 0;
      const newVolTaken = newConv.map[vid] || 0;
      const currentVol = Number(v.volume) || 0;
      const wasExpedido =
        String(v.status || "") === "Expedido" ||
        (v.data_saida != null && String(v.data_saida).trim() !== "");
      // Saída total mantém volume/peso no cadastro (auditoria). Nesses casos,
      // currentVol já é o volume total do vasilhame — não somar oldVol em cima.
      const expedidoComVolumePreservado = wasExpedido && currentVol > 0;
      conferirAumentoNaSaida({
        nome: v.placa,
        antes: oldVol,
        depois: newVolTaken,
        volume: conteudoDoVasilhame(v),
        jaSaiu: wasExpedido,
      });
      const volAdj = expedidoComVolumePreservado
        ? -newVolTaken
        : oldVol - newVolTaken;
      const nextVol = Math.max(0, roundVolume(currentVol + volAdj));
      const dens = resolveDensidade(v, item);
      const oldPeso =
        Number(oldConv.itemById[vid]?.peso_liquido) ||
        Number(oldConv.itemById[vid]?.quantidade_solicitada) ||
        0;
      const newPeso =
        Number(newConv.itemById[vid]?.peso_liquido) ||
        Number(newConv.itemById[vid]?.quantidade_solicitada) ||
        0;
      const pesoAdj = expedidoComVolumePreservado
        ? -newPeso
        : oldPeso - newPeso;
      const newPesoLiq =
        dens > 0
          ? roundMass(nextVol * dens)
          : Math.max(0, roundMass((Number(v.peso_liquido) || 0) + pesoAdj));

      const expedir = newVolTaken > 0 && roundVolume(nextVol) <= 0;
      // Saída total: não zera volume/peso — só Expedido + data_saida.
      let patch;
      if (expedir) {
        patch = {
          id: v.id,
          status: "Expedido",
          data_saida: v.data_saida || dataSaidaRegistro || null,
        };
      } else if (wasExpedido && newVolTaken <= 0 && currentVol > 0) {
        patch = {
          id: v.id,
          status: "No Pátio",
          data_saida: null,
        };
      } else {
        patch = {
          id: v.id,
          volume: nextVol,
          peso_liquido: newPesoLiq,
          peso_bruto: roundMass((Number(v.tara) || 0) + newPesoLiq),
          status: "No Pátio",
          data_saida: null,
        };
      }

      if (isDestinoEmbalagemUnitaria(v?.tipo) && !expedir) {
        const qtdAtual = getQuantidadeEmbalagensFromVasilhame(v);
        const volPorEmb =
          getVolumePorEmbalagemFromVasilhame(v) ||
          Number(item?.volume_por_embalagem) ||
          0;
        const qtdAdj =
          (oldConv.qtdEmbById[vid] || 0) - (newConv.qtdEmbById[vid] || 0);
        const qtdNova = Math.max(0, qtdAtual + qtdAdj);
        patch.placa = buildPlacaEmbalagens(qtdNova, v.tipo);
        patch.composicao = (v.composicao || []).map((c, i) =>
          i === 0
            ? {
                ...c,
                quantidade_embalagens: qtdNova,
                quantidade_l: nextVol,
                quantidade_kg: newPesoLiq,
                volume_por_embalagem: volPorEmb || c.volume_por_embalagem,
              }
            : c
        );
      }

      patches.push(patch);
      anteriores.push({ id: v.id, ...valoresAnteriores(v, patch) });
      vasilhameById.set(String(v.id), { ...v, ...patch });
    }
    if (patches.length > 0) {
      compensacao?.registrar("volume dos vasilhames", () =>
        entities.vasilhames.bulkUpdate(anteriores)
      );
      await entities.vasilhames.bulkUpdate(patches);
    }
  }

  const embaladoIds = [...oldEmb, ...newEmb].flatMap((i) =>
    estoqueIdsFromSaidaItem(i)
  );
  const itensConvencionais = [...prevItens, ...(nextItens || [])].filter(
    (i) => i.tipo === TIPO_CONVENCIONAL || i.tipo === "convencional"
  );
  const precisaTransbordos =
    itensConvencionais.length > 0 || embaladoIds.length > 0;
  const allTransbordos = precisaTransbordos
    ? hasLoadedTransbordos(transbordos)
      ? transbordos
      : await entities.transbordos.list()
    : [];
  const convencionalIds = resolveEstoqueIdsFromSaidaConvencional(
    itensConvencionais,
    [...vasilhameById.values()],
    allTransbordos,
    estoque
  );
  const estoqueIds = [...new Set([...embaladoIds, ...convencionalIds].filter(Boolean))];
  if (estoqueIds.length > 0) {
    await syncEstoqueSaldos(
      estoqueIds,
      estoqueSyncOptions({
        transbordos: allTransbordos,
        estoque,
        vasilhames: [...vasilhameById.values()],
      })
    );
  }
}

function somarPorChave(itens, tipo, campoId, campoQtd) {
  const map = new Map();
  for (const item of itens || []) {
    if (item?.tipo !== tipo || !item[campoId]) continue;
    // Movimentação própria: a baixa já foi feita na Industrialização.
    if (tipo === TIPO_IND_RETORNO_MP && item.movement_id) continue;
    const id = String(item[campoId]);
    map.set(id, (map.get(id) || 0) + (Number(item[campoQtd]) || 0));
  }
  return map;
}

/**
 * Após editar uma saída validada: ajusta vasilhames e matéria-prima da
 * Industrialização apenas pela diferença entre o que já tinha saído e o que
 * passa a sair, sobre os valores atuais do banco. Registro sem diferença não
 * é tocado.
 */
export async function resyncIndustrializacaoAfterSaidaEdit(
  previousSaida,
  nextItens = [],
  { dataSaida = null, compensacao = null } = {}
) {
  const prevItens = (previousSaida?.itens || []).filter((item) =>
    itemFoiBaixado(item, previousSaida)
  );
  const diferentes = (antes, depois) =>
    [...new Set([...antes.keys(), ...depois.keys()])].filter(
      (id) => Math.abs((antes.get(id) || 0) - (depois.get(id) || 0)) > 0.0005
    );

  const volAntes = somarPorChave(
    prevItens, TIPO_IND_VASILHAME, "container_id", "volume_solicitado"
  );
  const volDepois = somarPorChave(
    nextItens, TIPO_IND_VASILHAME, "container_id", "volume_solicitado"
  );
  const containerIds = diferentes(volAntes, volDepois);
  if (containerIds.length > 0) {
    const containers = await resolveContainersByIds(containerIds);
    for (const id of containerIds) {
      const c = containers.get(id);
      if (!c) {
        throw new Error("Vasilhame da saída não encontrado. Atualize a página.");
      }
      const antes = volAntes.get(id) || 0;
      const depois = volDepois.get(id) || 0;
      const volume = Number(c.volume) || 0;
      const expedido = String(c.status || "") === "Expedido" || Boolean(c.departure_date);
      // Saída total mantém o volume no cadastro: ele já é o conteúdo cheio.
      const preservado = expedido && volume > 0;
      conferirAumentoNaSaida({
        nome: c.container_number,
        antes,
        depois,
        volume,
        jaSaiu: expedido,
      });
      const novoVolume = Math.max(
        0,
        roundVolume(volume + (preservado ? 0 : antes) - depois)
      );
      let patch;
      if (depois > 0 && novoVolume <= 0) {
        patch = {
          status: "Expedido",
          departure_date: c.departure_date || dataSaida || todayDateInputValue(),
        };
      } else if (depois <= 0 && preservado) {
        patch = { status: "No Pátio", departure_date: null };
      } else {
        const dens = parseDensidade(c.density);
        const liquido = dens > 0 ? novoVolume * dens : Math.max(0, c.net_weight || 0);
        patch = {
          volume: novoVolume,
          net_weight: liquido,
          gross_weight: (Number(c.tare) || 0) + liquido,
          status: "No Pátio",
          departure_date: null,
        };
      }
      const anterior = valoresAnteriores(c, patch);
      compensacao?.registrar(`vasilhame ${c.container_number || id}`, () =>
        base44.entities.Container.update(c.id, anterior)
      );
      await base44.entities.Container.update(c.id, patch);
    }
  }

  const mpAntes = somarPorChave(
    prevItens, TIPO_IND_RETORNO_MP, "stock_id", "quantidade_solicitada"
  );
  const mpDepois = somarPorChave(
    nextItens, TIPO_IND_RETORNO_MP, "stock_id", "quantidade_solicitada"
  );
  for (const id of diferentes(mpAntes, mpDepois)) {
    const delta = (mpDepois.get(id) || 0) - (mpAntes.get(id) || 0);
    if (delta > 0) {
      const res = await deductStock(id, delta);
      compensacao?.registrar("baixa da matéria-prima", () =>
        restoreStock(id, quantidadeMovimentada(res, delta))
      );
    } else {
      const res = await restoreStock(id, -delta);
      compensacao?.registrar("devolução da matéria-prima", () =>
        deductStock(id, quantidadeMovimentada(res, -delta))
      );
    }
  }
}

function needsExpedicaoHeal(row) {
  if (!row) return true;
  if (String(row.status || "") !== "Expedido") return true;
  const data = row.departure_date ?? row.data_saida;
  return data == null || String(data).trim() === "";
}

/**
 * Corrige embalagens já validadas na saída que ficaram "No Pátio" sem data
 * (falha intermitente antiga). Seguro para rodar no carregamento da lista.
 *
 * - Industrialização (`ind_vasilhame`): status Expedido + departure_date
 * - Transbordo convencional: Expedido + data_saida quando a baixa do item
 *   esgota o tanque (saída total mantém volume no cadastro para auditoria).
 *   Itens já validados em saída ainda Pendente (outros itens aguardando)
 *   também são reconciliados.
 */
export async function reconcileValidatedSaidaEmbalagens(
  saidas = [],
  {
    vasilhames = [],
    containers = [],
    entitiesApi = entities,
    indEntities = base44.entities,
  } = {}
) {
  const list = saidas || [];
  if (list.length === 0) return { containersFixed: 0, vasilhamesFixed: 0 };

  const containerTargets = new Map();
  const vasilhameTargets = new Map();

  for (const saida of list) {
    const dataSaida =
      saida?.data_programada || todayDateInputValue() || null;
    for (const item of saida?.itens || []) {
      if (!itemFoiBaixado(item, saida)) continue;

      if (item.tipo === TIPO_IND_VASILHAME && item.container_id) {
        const cid = String(item.container_id);
        if (!containerTargets.has(cid)) {
          containerTargets.set(cid, { dataSaida, item });
        }
        continue;
      }

      if (
        (item.tipo === TIPO_CONVENCIONAL || item.tipo === "convencional") &&
        item.vasilhame_id &&
        !isTanqueVazioItem(item)
      ) {
        const vid = String(item.vasilhame_id);
        if (!vasilhameTargets.has(vid)) {
          vasilhameTargets.set(vid, { dataSaida, item });
        }
      }
    }
  }

  let containersFixed = 0;
  let vasilhamesFixed = 0;

  if (containerTargets.size > 0) {
    const byId = await resolveContainersByIds([...containerTargets.keys()], containers);
    for (const [cid, meta] of containerTargets) {
      const container = byId.get(cid);
      if (!container || !needsExpedicaoHeal(container)) continue;
      const patch = {
        status: "Expedido",
        departure_date: meta.dataSaida || null,
      };
      try {
        await indEntities.Container.update(cid, patch);
        containersFixed += 1;
      } catch (err) {
        console.error(
          "[saidaFiscal] Falha ao reconciliar container expedido:",
          cid,
          err
        );
      }
    }
  }

  if (vasilhameTargets.size > 0) {
    const byId = indexById(vasilhames);
    const missing = [...vasilhameTargets.keys()].filter((id) => !byId.has(id));
    if (missing.length > 0) {
      const fetched =
        typeof entitiesApi.vasilhames.getByIds === "function"
          ? await entitiesApi.vasilhames.getByIds(missing).catch(() => [])
          : await Promise.all(
              missing.map((id) => entitiesApi.vasilhames.get(id).catch(() => null))
            );
      for (const row of fetched || []) {
        if (row?.id == null) continue;
        byId.set(String(row.id), row);
      }
    }

    const patches = [];
    for (const [vid, meta] of vasilhameTargets) {
      const v = byId.get(vid);
      if (!v) continue;
      if (!needsExpedicaoHeal(v)) continue;
      // Guarda cronológica: uma saída antiga jamais pode expedir um envase criado depois dela
      const exitDay = String(meta.dataSaida || "").trim().slice(0, 10);
      const createdRaw = String(v.created_at || v.created_date || "").trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(exitDay) && /^\d{4}-\d{2}-\d{2}$/.test(createdRaw) && exitDay < createdRaw) {
        continue;
      }
      const vol = roundVolume(v.volume);
      const volTaken = roundVolume(meta.item.volume_solicitado);
      if (volTaken <= 0) continue;

      // O volume no pátio já reflete a baixa parcial. Só um snapshot de
      // saída total permite expedir quando o volume de auditoria foi mantido.
      if (vol > 0) {
        const saldo = meta.item.saldo_final;
        const antes = roundVolume(meta.item.volume_disponivel);
        const saidaTotal =
          saldo != null && saldo !== "" && Number(saldo) === 0 &&
          antes === vol && volTaken >= antes;
        if (!saidaTotal) continue;
      }
      patches.push({
        id: vid,
        status: "Expedido",
        data_saida: meta.dataSaida || null,
      });
    }
    if (patches.length > 0) {
      try {
        await entitiesApi.vasilhames.bulkUpdate(patches);
        vasilhamesFixed = patches.length;
      } catch (err) {
        console.error(
          "[saidaFiscal] Falha ao reconciliar vasilhames expedidos:",
          err
        );
      }
    }
  }

  return { containersFixed, vasilhamesFixed };
}
