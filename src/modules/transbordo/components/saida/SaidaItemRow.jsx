import { useMemo, useRef, memo } from "react";
import { Input } from "@shared/components/ui/input";
import { Label } from "@shared/components/ui/label";
import { Switch } from "@shared/components/ui/switch";
import { ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import NumberInputBr from "@transbordo/components/NumberInputBr";
import {
  formatVolume,
  formatMass,
  formatNum,
  parseDensidade,
  roundVolume,
  roundMass,
  roundQuantidade,
} from "@transbordo/lib/format";

/** Massa líquida fiscal: volume × densidade declarada (evita +1 kg de arredondamento por lote). */
function massaLiquidaFiscal(vasilhame, volumeL) {
  const vol = roundVolume(volumeL);
  const dens = parseDensidade(vasilhame?.densidade);
  if (dens > 0 && vol > 0) return roundMass(vol * dens);
  return roundMass(vasilhame?.peso_liquido || 0);
}
import { getEstoqueUnidade } from "@transbordo/lib/estoqueSaldo";
import { resolveTipoRecebimentoEstoque } from "@transbordo/lib/tipoRecebimento";
import {
  isDestinoEmbalagemUnitaria,
  getQuantidadeEmbalagensFromVasilhame,
  getVolumePorEmbalagemFromVasilhame,
  replacePlacaQuantidade,
  buildPlacaEmbalagens,
} from "@transbordo/lib/tiposEmbalagem";
import {
  ORIGEM_TRANSBORDO,
  ORIGEM_INDUSTRIALIZACAO,
  TIPO_EMBALADO,
  TIPO_CONVENCIONAL,
  TIPO_IND_VASILHAME,
  TIPO_IND_RETORNO_MP,
  DESTINO_RETORNO_MP,
  emptySaidaItem,
  resolveItemOrigem,
  tipoItemLabel,
  origemLabel,
  containerLabel,
  retornoMpLabel,
  clientsMatch,
  filterContainersIndForSaida,
  sameClienteRecord,
  isTanqueVazioItem,
  descricaoCarregamentoGenerico,
  newSaidaItemUid,
  formatSaidaItemEmbalagem,
} from "@transbordo/lib/saidaOrigem";
import { buildReservaChave } from "@painel/lib/materialReservas";
import {
  aggregateLotesEmbaladoOptions,
  chaveFromEntradaEmbalado,
} from "@painel/lib/saidaEmbaladoLotes";
import {
  SEM_RESERVA_ID,
  formatQtyReserva,
  opcoesReservaEmbalado,
  reservadoAtivoChave,
  saldoDisponivelReserva,
  saldoExcepcionalDisponivel,
  sumBloqueioPendenteChave,
  sumExcepcionalNoForm,
  isSaidaPendenteBaixa,
  sumPendenteVasilhameSaida,
  sumPendenteContainerSaida,
} from "@painel/lib/saidaReservas";
import {
  buildVasilhameReservaChave,
  isVasilhameReservado,
} from "@painel/lib/vasilhameReservas";
import {
  getBloqueioVasilhame,
  quantidadeBloqueadaEmbalado,
} from "@shared/lib/bloqueiosSaldo";
import {
  buildMateriaPrimaEstoqueIdSet,
  isVasilhameDeMateriaPrima,
} from "@transbordo/lib/materiaPrimaIndustrializacao";
import {
  getContainerPackageQty,
  isUnitPackagingType,
  getUnitPackagingCapacity,
} from "@industrializacao/lib/packagingTypes";

const TIPO_UI_VASILHAME = "vasilhame";

const TIPO_SAIDA_OPTIONS = [
  { value: TIPO_EMBALADO, label: "Embalado" },
  { value: TIPO_UI_VASILHAME, label: "Vasilhame" },
  { value: TIPO_IND_RETORNO_MP, label: "Retorno de MP" },
];

const TIPO_TRANSBORDO_OPTIONS = [
  { value: TIPO_EMBALADO, label: "Embalado" },
  { value: TIPO_CONVENCIONAL, label: "Vasilhame" },
];

const TIPO_IND_OPTIONS = [
  { value: TIPO_IND_VASILHAME, label: "Vasilhame" },
  { value: TIPO_IND_RETORNO_MP, label: DESTINO_RETORNO_MP },
];

/** Rótulo: n placa - n barril. Reserva aparece como badge, não no texto. */
function vasilhameLabel(v) {
  if (!v) return "—";
  const placa = String(v.placa || "").trim();
  const barril = String(v.barril || "").trim();
  const tanque = placa || v.tipo || "—";
  const hasBarril = Boolean(barril) && barril !== "—" && barril !== "-";
  if (hasBarril) return `${tanque} - ${barril}`;
  return tanque;
}

function produtoNomeKey(nome) {
  return String(nome || "").trim().toUpperCase();
}

/**
 * N placa - N barril - volume.
 * Para unitário parcial, `placaOverride` / `volumeOverride` refletem qtd restante ou solicitada.
 */
function embalagemSaidaLabel(
  source,
  raw,
  reservado,
  { placaOverride = null, volumeOverride = null } = {}
) {
  const placa = String(
    placaOverride != null
      ? placaOverride
      : source === ORIGEM_TRANSBORDO
        ? raw?.placa
        : raw?.container_number || raw?.placa || ""
  ).trim();
  const barril = String(
    source === ORIGEM_TRANSBORDO
      ? raw?.barril
      : raw?.barril_number || raw?.barril || ""
  ).trim();
  const barrilOk = Boolean(barril) && barril !== "—" && barril !== "-";
  const volRaw =
    volumeOverride != null
      ? volumeOverride
      : source === ORIGEM_TRANSBORDO
        ? raw?.volume
        : raw?.volume;
  const volume = `${formatVolume(volRaw)} L`;
  const base = barrilOk
    ? `${placa || "—"} - ${barril} - ${volume}`
    : `${placa || "—"} - ${volume}`;
  return reservado ? `${base} - reservado` : base;
}

function ReservadoBadge() {
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium leading-4 text-emerald-800">
      Reservado
    </span>
  );
}

function emUsoOptionFlags(saidaEmUso) {
  if (!saidaEmUso) return {};
  return {
    disabled: true,
    disabledReason: `Vasilhame já incluído na saída ${saidaEmUso}. Remova-o daquela saída para usá-lo aqui.`,
  };
}

/**
 * Volume médio físico por embalagem do lote (ex.: 24.298 L ÷ 25).
 * Prefere o registro do pátio; cai na capacidade nominal só se faltar dado.
 */
function volumePorEmbalagemDoLote(stockVol, stockQtd, fallback = 0) {
  const stock = Math.max(0, Math.round(Number(stockQtd) || 0));
  const fisico = Number(stockVol) || 0;
  if (stock > 0 && fisico > 0) return fisico / stock;
  return Number(fallback) || 0;
}

/**
 * Volume solicitado para embalagem unitária.
 * Sempre proporcional ao volume físico do lote:
 * (volume_total ÷ qtd_estoque) × qtd_solicitada
 * Ex.: 21 de 25 com 24.298 L → 21 × (24.298 / 25).
 */
function volumeSolicitadoUnitario({
  qtd,
  stockQtd,
  volPorEmb,
  stockVol,
}) {
  const q = Math.max(0, Math.round(Number(qtd) || 0));
  if (!(q > 0)) return 0;
  const porEmb = volumePorEmbalagemDoLote(stockVol, stockQtd, volPorEmb);
  if (!(porEmb > 0)) return 0;
  return roundVolume(q * porEmb);
}

function isUnidadeVolumeMedida(unidade) {
  const u = String(unidade || "").toLowerCase().trim();
  return u === "l" || u === "lt" || u === "litro" || u === "litros";
}

function formatQtdPorUnidade(n, unidade) {
  return isUnidadeVolumeMedida(unidade) ? formatVolume(n) : formatMass(n);
}

function loteLabel(lote, saldo, unidade) {
  return `${lote || "—"} - ${formatQtdPorUnidade(saldo, unidade)} - ${unidade || "kg"}`;
}

function TipoButtons({ options, value, onChange }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
            value === opt.value
              ? opt.value === TIPO_IND_RETORNO_MP
                ? "bg-orange-500 text-white"
                : "bg-primary text-white"
              : "bg-card border border-border text-muted-foreground hover:bg-muted/40"
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function SaidaItemRow({
  index,
  item,
  itens = [],
  entradas,
  vasilhames,
  bloqueiosIndex = null,
  containersInd = [],
  stocksInd = [],
  movementsInd = [],
  reservas = [],
  saidas = [],
  saidaId = null,
  clienteId,
  clienteNome = "",
  enableMultiOrigem = false,
  lockedOrigem = null,
  onChange,
  onRemove,
  getAvailableSaldo,
  getAvailableSaldoLote,
  /** Saldo bruto da entrada com crédito de itens já baixados nesta saída. */
  getEntradaSaldo,
  getAvailableVolume,
  getAvailableContainerVolume,
  getAvailableStockSaldo,
  collapsed = false,
  onToggleCollapse,
  locked = false,
}) {
  const hasCliente = Boolean(clienteId);
  const origem = resolveItemOrigem(item) || lockedOrigem || ORIGEM_TRANSBORDO;
  const showOrigemSelector = enableMultiOrigem && !lockedOrigem;
  const tanqueVazio = isTanqueVazioItem(item);
  // Só exibe o toggle enquanto o item está vazio ou já é tanque vazio.
  // Com produto/vasilhame/etc selecionado, o toggle some da linha.
  const temConteudoProduto = Boolean(
    item.entrada_id ||
      item.produto_id ||
      item.produto_nome ||
      item.vasilhame_id ||
      item.container_id ||
      item.stock_id ||
      item.movement_id
  );
  const showTanqueVazioToggle = tanqueVazio || !temConteudoProduto;
  /** Rascunhos do outro modo ao alternar o toggle (não perde dados na sessão). */
  const draftRef = useRef({ cheio: null, vazio: null });

  const ensureItemUid = (row) =>
    String(row?.item_uid || "").trim() || newSaidaItemUid();

  const handleTipoChange = (newTipo) => {
    onChange({
      ...emptySaidaItem(origem),
      item_uid: ensureItemUid(item),
      tipo: newTipo,
      tanque_vazio: false,
    });
  };

  const handleTipoUnificadoChange = (newTipo) => {
    const uid = ensureItemUid(item);
    if (newTipo === TIPO_EMBALADO) {
      onChange({
        ...emptySaidaItem(ORIGEM_TRANSBORDO),
        item_uid: uid,
        tipo: TIPO_EMBALADO,
        tanque_vazio: false,
      });
      return;
    }
    if (newTipo === TIPO_UI_VASILHAME) {
      onChange({
        ...emptySaidaItem(ORIGEM_TRANSBORDO),
        item_uid: uid,
        tipo: TIPO_CONVENCIONAL,
        tanque_vazio: false,
      });
      return;
    }
    onChange({
      ...emptySaidaItem(ORIGEM_INDUSTRIALIZACAO),
      item_uid: uid,
      tipo: TIPO_IND_RETORNO_MP,
      tanque_vazio: false,
    });
  };

  const handleTanqueVazioToggle = (checked) => {
    if (locked) return;
    const uid = ensureItemUid(item);
    if (checked) {
      draftRef.current.cheio = { ...item, tanque_vazio: false };
      const restored = draftRef.current.vazio;
      onChange({
        ...emptySaidaItem(ORIGEM_TRANSBORDO),
        item_uid: uid,
        origem: ORIGEM_TRANSBORDO,
        tanque_vazio: true,
        tipo: TIPO_CONVENCIONAL,
        descricao_carregamento: restored?.descricao_carregamento || "",
        sem_reserva: true,
      });
      return;
    }
    draftRef.current.vazio = {
      descricao_carregamento: item.descricao_carregamento || "",
    };
    const restored = draftRef.current.cheio;
    if (restored) {
      onChange({
        ...restored,
        item_uid: uid,
        tanque_vazio: false,
      });
      return;
    }
    onChange({
      ...emptySaidaItem(origem),
      item_uid: uid,
      tanque_vazio: false,
    });
  };

  // ── Embalado: produtos do cliente com saldo disponível (após outras linhas) ──
  const embaladoEntradas = hasCliente
    ? entradas.filter(
        (e) =>
          (e.embalado ||
            resolveTipoRecebimentoEstoque(e) === "embalado") &&
          sameClienteRecord(e, clienteId, clienteNome)
      )
    : [];

  const uniqueProdutos = [];
  const seen = new Set();
  embaladoEntradas.forEach((e) => {
    const key = e.produto_id || e.produto_nome;
    if (!key || seen.has(key)) return;
    const isCurrent = (item.produto_id || item.produto_nome) === key;
    const hasSaldoDisponivel = embaladoEntradas.some(
      (x) =>
        (x.produto_id || x.produto_nome) === key &&
        getAvailableSaldo(x.id, index) > 0
    );
    if (!hasSaldoDisponivel && !isCurrent) return;
    seen.add(key);
    uniqueProdutos.push({
      id: e.produto_id,
      nome: e.produto_nome,
      codigo: e.produto_codigo,
      peso_liquido: e.peso_liquido,
    });
  });

  // Uma opção por lote comercial (cliente+produto+lote+unidade), somando
  // saldos físicos fragmentados — igual à tela Reservar Material.
  const lotesForProduct = aggregateLotesEmbaladoOptions({
    entradas: embaladoEntradas,
    getAvailableSaldoLote,
    index,
    produtoId: item.produto_id,
    produtoNome: item.produto_nome,
    currentEntradaId: item.entrada_id,
    clienteId,
    clienteNome,
  });

  // ── Convencional (Transbordo) ──
  /** Qtd já usada por outros itens deste formulário (unitário permite residual). */
  const qtdVasilhameUsadaNoForm = (vasilhameId) =>
    (itens || []).reduce((sum, it, i) => {
      if (
        i === index ||
        it.tipo !== TIPO_CONVENCIONAL ||
        String(it.vasilhame_id || "") !== String(vasilhameId || "")
      ) {
        return sum;
      }
      return sum + (Number(it.quantidade_embalagens) || 0);
    }, 0);

  const volumeVasilhameUsadoNoForm = (vasilhameId) =>
    (itens || []).reduce((sum, it, i) => {
      if (
        i === index ||
        it.tipo !== TIPO_CONVENCIONAL ||
        String(it.vasilhame_id || "") !== String(vasilhameId || "")
      ) {
        return sum;
      }
      return sum + (Number(it.volume_solicitado) || 0);
    }, 0);

  /** Tanques não-unitários: bloqueio integral no mesmo form. */
  const vasilhamesUsados = new Set(
    (itens || [])
      .filter((it, i) => {
        if (i === index || it.tipo !== TIPO_CONVENCIONAL || !it.vasilhame_id) {
          return false;
        }
        const v = vasilhames.find((x) => String(x.id) === String(it.vasilhame_id));
        if (v && isDestinoEmbalagemUnitaria(v.tipo || it.tipo_embalagem)) {
          return false;
        }
        return true;
      })
      .map((it) => it.vasilhame_id)
  );

  /**
   * vasilhame_id → compromisso em outra saída pendente.
   * Unitário: só bloqueia se residual de qtd/volume zerar.
   */
  const vasilhamesEmOutraSaida = new Map();
  for (const v of vasilhames || []) {
    const pend = sumPendenteVasilhameSaida(saidas, v.id, {
      excludeSaidaId: saidaId,
    });
    if (pend.qtd <= 0 && pend.volume <= 0) continue;
    const unitario = isDestinoEmbalagemUnitaria(v.tipo);
    if (unitario) {
      const stockQtd = getQuantidadeEmbalagensFromVasilhame(v);
      const restanteQtd = Math.max(0, stockQtd - (pend.qtd || 0));
      const restanteVol = Math.max(0, (Number(v.volume) || 0) - (pend.volume || 0));
      if (restanteQtd > 0 && restanteVol > 0) {
        // Ainda há residual — não entra como "em uso" bloqueado.
        continue;
      }
    }
    vasilhamesEmOutraSaida.set(v.id, pend.codigo || "outra saída");
  }

  const mpEstoqueIds = useMemo(
    () => buildMateriaPrimaEstoqueIdSet(stocksInd),
    [stocksInd]
  );

  const vasilhamesDoCliente = hasCliente
    ? vasilhames.filter(
        (v) =>
          sameClienteRecord(v, clienteId, clienteNome) &&
          (v.status || "No Pátio") === "No Pátio" &&
          (v.volume || 0) > 0 &&
          (!vasilhamesUsados.has(v.id) || v.id === item.vasilhame_id) &&
          (v.id === item.vasilhame_id ||
            !isVasilhameDeMateriaPrima(v, mpEstoqueIds))
      )
    : [];
  const vasilhamesDisponiveis = vasilhamesDoCliente.filter((v) => {
    if (v.id === item.vasilhame_id) return true;
    if (vasilhamesEmOutraSaida.has(v.id)) return false;
    if (!isDestinoEmbalagemUnitaria(v.tipo)) return true;
    const pend = sumPendenteVasilhameSaida(saidas, v.id, {
      excludeSaidaId: saidaId,
    });
    const restanteQtd =
      getQuantidadeEmbalagensFromVasilhame(v) -
      (pend.qtd || 0) -
      qtdVasilhameUsadaNoForm(v.id);
    const restanteVol =
      (Number(v.volume) || 0) -
      (pend.volume || 0) -
      volumeVasilhameUsadoNoForm(v.id);
    return restanteQtd > 0 && restanteVol > 0;
  });
  const vasilhamesEmUsoOutraSaida = vasilhamesDoCliente.filter(
    (v) => vasilhamesEmOutraSaida.has(v.id) && v.id !== item.vasilhame_id
  );

  const produtosVasilhame = [];
  const produtosVistos = new Set();
  vasilhamesDisponiveis.forEach((v) => {
    const key = v.produto_id || v.produto_nome;
    if (!key || produtosVistos.has(key)) return;
    produtosVistos.add(key);
    produtosVasilhame.push({
      id: v.produto_id || key,
      produto_id: v.produto_id || "",
      nome: v.produto_nome || "—",
      codigo: v.produto_codigo || "",
    });
  });

  const mesmoProdutoVasilhame = (v) => {
    if (item.produto_id && v.produto_id) return v.produto_id === item.produto_id;
    return (
      String(v.produto_nome || "").trim().toUpperCase() ===
      String(item.produto_nome || "").trim().toUpperCase()
    );
  };
  const produtoVasilhameSelecionado = Boolean(item.produto_id || item.produto_nome);
  const vasilhamesDoProduto = produtoVasilhameSelecionado
    ? vasilhamesDisponiveis
        .filter((v) => v.id === item.vasilhame_id || mesmoProdutoVasilhame(v))
        .map((v) => {
          const bloq = getBloqueioVasilhame(bloqueiosIndex, v);
          return {
            ...v,
            reservado: isVasilhameReservado(
              reservas,
              buildVasilhameReservaChave(ORIGEM_TRANSBORDO, v.id)
            ),
            bloqueado: Boolean(bloq),
            ...(bloq
              ? {
                  disabled: true,
                  disabledReason: bloq.motivoTexto
                    ? `Tanque bloqueado — ${bloq.motivoTexto}`
                    : "Este tanque está bloqueado e não pode ser selecionado para carregamento.",
                }
              : {}),
          };
        })
    : [];

  // ── Industrialização: vasilhames (containers) ──
  const qtdContainerUsadaNoForm = (containerId) =>
    (itens || []).reduce((sum, it, i) => {
      if (
        i === index ||
        it.tipo !== TIPO_IND_VASILHAME ||
        String(it.container_id || "") !== String(containerId || "")
      ) {
        return sum;
      }
      return sum + (Number(it.quantidade_embalagens) || 0);
    }, 0);

  const containersUsados = new Set(
    (itens || [])
      .filter((it, i) => {
        if (i === index || it.tipo !== TIPO_IND_VASILHAME || !it.container_id) {
          return false;
        }
        const c = containersInd.find(
          (x) => String(x.id) === String(it.container_id)
        );
        if (c && isUnitPackagingType(c.type || it.container_type)) {
          return false;
        }
        return true;
      })
      .map((it) => it.container_id)
  );

  // Mesma base da tela Vasilhames (No Pátio): tanques, IBC, bombona/contentor, tambor…
  const containersDisponiveis = hasCliente
    ? filterContainersIndForSaida(containersInd, clienteNome, {
        usedIds: containersUsados,
        keepId: item.container_id,
      })
    : [];

  /** container_id → código da saída pendente (bloqueio integral quando residual zera). */
  const containersEmOutraSaida = new Map();
  for (const c of containersInd || []) {
    const pend = sumPendenteContainerSaida(saidas, c.id, {
      excludeSaidaId: saidaId,
    });
    if (pend.qtd <= 0 && pend.volume <= 0) continue;
    if (isUnitPackagingType(c.type)) {
      const stockQtd = getContainerPackageQty(c);
      const restanteQtd = Math.max(0, stockQtd - (pend.qtd || 0));
      const restanteVol = Math.max(0, (Number(c.volume) || 0) - (pend.volume || 0));
      if (restanteQtd > 0 && restanteVol > 0) continue;
    }
    containersEmOutraSaida.set(c.id, pend.codigo || "outra saída");
  }

  /** Disponibilidade efetiva (estoque − outras saídas − outros itens do form). */
  const disponibilidadeVasilhameTb = (v) => {
    const unitario = isDestinoEmbalagemUnitaria(v?.tipo);
    const stockQtd = unitario ? getQuantidadeEmbalagensFromVasilhame(v) : 0;
    const stockVol = Number(v?.volume) || 0;
    const pend = sumPendenteVasilhameSaida(saidas, v?.id, {
      excludeSaidaId: saidaId,
    });
    const formQtd = qtdVasilhameUsadaNoForm(v?.id);
    const formVol = volumeVasilhameUsadoNoForm(v?.id);
    const qtdDisp = unitario
      ? Math.max(0, stockQtd - (pend.qtd || 0) - formQtd)
      : 0;
    const volDisp = Math.max(0, stockVol - (pend.volume || 0) - formVol);
    return { unitario, stockQtd, qtdDisp, volDisp, pend };
  };

  const disponibilidadeContainerInd = (c) => {
    const unitario = isUnitPackagingType(c?.type);
    const stockQtd = unitario ? getContainerPackageQty(c) : 0;
    const stockVol = Number(c?.volume) || 0;
    const pend = sumPendenteContainerSaida(saidas, c?.id, {
      excludeSaidaId: saidaId,
    });
    const formQtd = qtdContainerUsadaNoForm(c?.id);
    const formVol = (itens || []).reduce((sum, it, i) => {
      if (
        i === index ||
        it.tipo !== TIPO_IND_VASILHAME ||
        String(it.container_id || "") !== String(c?.id || "")
      ) {
        return sum;
      }
      return sum + (Number(it.volume_solicitado) || 0);
    }, 0);
    const qtdDisp = unitario
      ? Math.max(0, stockQtd - (pend.qtd || 0) - formQtd)
      : 0;
    const volDisp = Math.max(0, stockVol - (pend.volume || 0) - formVol);
    return { unitario, stockQtd, qtdDisp, volDisp, pend };
  };

  const toVasilhameTbOption = (v, saidaEmUso = null) => {
    const reservado = isVasilhameReservado(
      reservas,
      buildVasilhameReservaChave(ORIGEM_TRANSBORDO, v.id)
    );
    const bloq = getBloqueioVasilhame(bloqueiosIndex, v);
    const disp = disponibilidadeVasilhameTb(v);
    let placaOverride = null;
    let volumeOverride = null;
    if (disp.unitario && disp.qtdDisp > 0 && disp.qtdDisp !== disp.stockQtd) {
      placaOverride = replacePlacaQuantidade(
        v.placa || buildPlacaEmbalagens(disp.qtdDisp, v.tipo),
        disp.qtdDisp,
        v.tipo
      );
      volumeOverride = disp.volDisp;
    }
    const label = embalagemSaidaLabel(ORIGEM_TRANSBORDO, v, reservado, {
      placaOverride,
      volumeOverride,
    });
    const suffix = bloq
      ? " · Bloqueado"
      : saidaEmUso
        ? ` · em uso na ${saidaEmUso}`
        : "";
    const disabledFlags = bloq
      ? {
          disabled: true,
          disabledReason: bloq.motivoTexto
            ? `Tanque bloqueado — ${bloq.motivoTexto}`
            : "Este tanque está bloqueado e não pode ser selecionado para carregamento.",
        }
      : emUsoOptionFlags(saidaEmUso);
    return {
      source: ORIGEM_TRANSBORDO,
      id: `tb:${v.id}`,
      raw: v,
      reservado,
      bloqueado: Boolean(bloq),
      produtoNome: v.produto_nome || "",
      embalagemLabel: `${label}${suffix}`,
      qtdDisponivel: disp.qtdDisp,
      volumeDisponivel: disp.volDisp,
      ...disabledFlags,
    };
  };
  const toContainerIndOption = (c, saidaEmUso = null) => {
    const reservado = isVasilhameReservado(
      reservas,
      buildVasilhameReservaChave(ORIGEM_INDUSTRIALIZACAO, c.id)
    );
    const disp = disponibilidadeContainerInd(c);
    let placaOverride = null;
    let volumeOverride = null;
    if (disp.unitario && disp.qtdDisp > 0 && disp.qtdDisp !== disp.stockQtd) {
      placaOverride = replacePlacaQuantidade(
        c.container_number || buildPlacaEmbalagens(disp.qtdDisp, c.type),
        disp.qtdDisp,
        c.type
      );
      volumeOverride = disp.volDisp;
    }
    const label = embalagemSaidaLabel(ORIGEM_INDUSTRIALIZACAO, c, reservado, {
      placaOverride,
      volumeOverride,
    });
    return {
      source: ORIGEM_INDUSTRIALIZACAO,
      id: `ind:${c.id}`,
      raw: c,
      reservado,
      produtoNome: c.product || "",
      embalagemLabel: saidaEmUso ? `${label} · em uso na ${saidaEmUso}` : label,
      qtdDisponivel: disp.qtdDisp,
      volumeDisponivel: disp.volDisp,
      ...emUsoOptionFlags(saidaEmUso),
    };
  };

  // Vasilhames presos em outra saída pendente aparecem bloqueados (com o código
  // da saída) em vez de sumirem da lista.
  const containersParaLista = containersDisponiveis.filter((c) => {
    if (c.id === item.container_id) return true;
    if (containersEmOutraSaida.has(c.id)) return false;
    if (!isUnitPackagingType(c.type)) return true;
    const disp = disponibilidadeContainerInd(c);
    return disp.qtdDisp > 0 && disp.volDisp > 0;
  });
  const vasilhamesUnificados = [
    ...vasilhamesDisponiveis.map((v) => toVasilhameTbOption(v)),
    ...vasilhamesEmUsoOutraSaida.map((v) =>
      toVasilhameTbOption(v, vasilhamesEmOutraSaida.get(v.id))
    ),
    ...containersParaLista.map((c) =>
      toContainerIndOption(
        c,
        c.id !== item.container_id ? containersEmOutraSaida.get(c.id) || null : null
      )
    ),
  ];
  const vasilhameUnificadoSelecionado =
    vasilhamesUnificados.find((o) =>
      o.source === ORIGEM_TRANSBORDO
        ? item.tipo === TIPO_CONVENCIONAL && o.raw.id === item.vasilhame_id
        : item.tipo === TIPO_IND_VASILHAME && o.raw.id === item.container_id
    ) || null;

  /** Campo Embalagem fechado: mostra a qtd solicitada (21 x IBC…), não o estoque (25). */
  const embalagemUnificadoSelectValue = (() => {
    const selected = vasilhameUnificadoSelecionado;
    if (!selected) return "";
    const qtd = Number(item.quantidade_embalagens) || 0;
    const unitario =
      selected.source === ORIGEM_TRANSBORDO
        ? isDestinoEmbalagemUnitaria(selected.raw?.tipo || item.tipo_embalagem)
        : isUnitPackagingType(selected.raw?.type || item.container_type);
    if (!unitario || qtd <= 0) return selected.embalagemLabel || "";
    const rawPlaca =
      selected.source === ORIGEM_TRANSBORDO
        ? selected.raw?.placa
        : selected.raw?.container_number || selected.raw?.placa;
    const tipo =
      selected.source === ORIGEM_TRANSBORDO
        ? selected.raw?.tipo || item.tipo_embalagem
        : selected.raw?.type || item.container_type;
    const placa = replacePlacaQuantidade(
      item.vasilhame_placa || rawPlaca || "",
      qtd,
      tipo
    );
    const reservado = Boolean(selected.reservado);
    return embalagemSaidaLabel(selected.source, selected.raw, reservado, {
      placaOverride: placa,
      volumeOverride: item.volume_solicitado || 0,
    });
  })();

  const produtosVasilhameUnificados = [];
  const produtosUnificadosVistos = new Set();
  for (const option of vasilhamesUnificados) {
    const nome = String(option.produtoNome || "").trim();
    const key = produtoNomeKey(nome);
    if (!key || produtosUnificadosVistos.has(key)) continue;
    produtosUnificadosVistos.add(key);
    const raw = option.raw;
    produtosVasilhameUnificados.push({
      id: key,
      nome,
      produto_id: option.source === ORIGEM_TRANSBORDO ? raw.produto_id || "" : "",
      codigo: option.source === ORIGEM_TRANSBORDO ? raw.produto_codigo || "" : "",
    });
  }
  produtosVasilhameUnificados.sort((a, b) =>
    a.nome.localeCompare(b.nome, "pt-BR")
  );

  const produtoUnificadoKey = produtoNomeKey(item.produto_nome);
  const produtoUnificadoSelecionado = Boolean(produtoUnificadoKey);
  const embalagensDoProduto = produtoUnificadoSelecionado
    ? vasilhamesUnificados.filter((option) => {
        const selecionada =
          option.source === ORIGEM_TRANSBORDO
            ? item.tipo === TIPO_CONVENCIONAL && option.raw.id === item.vasilhame_id
            : item.tipo === TIPO_IND_VASILHAME && option.raw.id === item.container_id;
        if (selecionada) return true;
        return produtoNomeKey(option.produtoNome) === produtoUnificadoKey;
      })
    : [];

  // ── Industrialização: retorno MP (movimentações fiscais + estoque) ──
  const movementsUsados = new Set(
    (itens || [])
      .filter(
        (it, i) =>
          i !== index &&
          it.tipo === TIPO_IND_RETORNO_MP &&
          it.movement_id
      )
      .map((it) => it.movement_id)
  );

  // Somente "Retorno de MP Não Aplicada" sem data de saída (ainda não aplicada).
  // Perda em Processo e retornos já aplicados não entram na lista.
  const retornosMovimento = hasCliente
    ? movementsInd.filter(
        (m) =>
          m.destination === DESTINO_RETORNO_MP &&
          (!m.data_saida || m.id === item.movement_id) &&
          clientsMatch(m.client, clienteNome) &&
          (m.quantity || 0) > 0 &&
          (!movementsUsados.has(m.id) || m.id === item.movement_id)
      )
    : [];

  const retornoMpOptions = retornosMovimento.map((m) => ({
    ...m,
    _kind: "movement",
    _label: retornoMpLabel(m),
  }));

  // ── Valores dinâmicos ──
  const selectedEntrada =
    item.entrada_id && item.tipo === TIPO_EMBALADO
      ? entradas.find((e) => String(e.id) === String(item.entrada_id)) || null
      : null;
  const unidadeEmbalado =
    selectedEntrada?.unidade_medida ||
    (selectedEntrada && getEstoqueUnidade(selectedEntrada)) ||
    item.unidade ||
    "kg";
  const isUnidadeVolume = isUnidadeVolumeMedida(unidadeEmbalado);
  const formatQtdEmbalado = (n) => formatQtdPorUnidade(n, unidadeEmbalado);

  // Preferir a chave comercial do lote selecionado (entrada.cliente_id).
  // Recalcular só com o cliente do formulário quebra o saldo quando o estoque
  // está ligado a outro id do mesmo nome (ex.: BAKER HUGHES OIC duplicado).
  const chaveEmbalado =
    item.tipo === TIPO_EMBALADO && item.entrada_id
      ? item.reserva_chave ||
        (selectedEntrada
          ? chaveFromEntradaEmbalado(selectedEntrada, {
              clienteId,
              clienteNome,
              unidadeFallback: unidadeEmbalado,
            })
          : buildReservaChave({
              clienteId,
              clienteNome,
              produtoCodigo: item.produto_codigo,
              lote: item.lote,
              unidade: unidadeEmbalado,
            }))
      : "";
  const clienteReservaCtx = {
    clienteId: selectedEntrada?.cliente_id ?? clienteId,
    clienteNome: selectedEntrada?.cliente_nome ?? clienteNome,
    produtoId: selectedEntrada?.produto_id || item.produto_id || null,
    produtoCodigo:
      selectedEntrada?.produto_codigo || item.produto_codigo || "",
    produtoNome: selectedEntrada?.produto_nome || item.produto_nome || "",
    lote: item.lote || selectedEntrada?.lote || "",
    unidade: unidadeEmbalado,
  };
  const opcoesReserva = chaveEmbalado
    ? opcoesReservaEmbalado({
        reservas,
        saidas,
        itens,
        index,
        chave: chaveEmbalado,
        unidade: unidadeEmbalado,
        lote: clienteReservaCtx.lote,
        excludeSaidaId: saidaId,
        reservaIdAtual: item.reserva_id,
        ...clienteReservaCtx,
      })
    : [];
  const reservaSelecionada = item.reserva_id
    ? (reservas || []).find((r) => r.id === item.reserva_id && r.status === "ativa")
    : null;
  const dispReserva = reservaSelecionada
    ? saldoDisponivelReserva(reservaSelecionada, saidas, itens, index, saidaId)
    : 0;
  // Usar saldo com crédito de baixados (Validado); saldo_atual cru zera o
  // "Saldo disponível" ao editar item já baixado cujo lote ainda tem reserva.
  const fisicoChave = chaveEmbalado
    ? embaladoEntradas.reduce((sum, entrada) => {
        const chave = chaveFromEntradaEmbalado(entrada, {
          clienteId,
          clienteNome,
          unidadeFallback: unidadeEmbalado,
        });
        if (chave !== chaveEmbalado) return sum;
        const saldo =
          typeof getEntradaSaldo === "function"
            ? getEntradaSaldo(entrada.id)
            : Number(entrada.saldo_atual) || 0;
        return sum + (Number(saldo) || 0);
      }, 0)
    : 0;
  const bloqueadoLoteChave = chaveEmbalado
    ? embaladoEntradas.reduce((sum, entrada) => {
        const chave = chaveFromEntradaEmbalado(entrada, {
          clienteId,
          clienteNome,
          unidadeFallback: unidadeEmbalado,
        });
        if (chave !== chaveEmbalado) return sum;
        const saldoFisico = Number(entrada.saldo_atual) || 0;
        return (
          sum +
          quantidadeBloqueadaEmbalado(bloqueiosIndex, entrada, saldoFisico)
        );
      }, 0)
    : 0;
  const saldoLoteDisponivel = chaveEmbalado
    ? typeof getAvailableSaldoLote === "function"
      ? getAvailableSaldoLote(chaveEmbalado, index)
      : roundQuantidade(fisicoChave)
    : 0;
  const tetoExcepcional = chaveEmbalado
    ? saldoExcepcionalDisponivel({
        saldoFisico: fisicoChave,
        reservadoAtivo: reservadoAtivoChave(
          reservas,
          chaveEmbalado,
          clienteReservaCtx
        ),
        bloqueioPendente:
          sumBloqueioPendenteChave(saidas, chaveEmbalado, {
            excludeSaidaId: saidaId,
            ...clienteReservaCtx,
          }) + sumExcepcionalNoForm(itens, index, chaveEmbalado),
      })
    : 0;
  const semReservaAtivo = item.tipo === TIPO_EMBALADO && item.entrada_id && !item.reserva_id;
  const reservaInsuficiente =
    item.tipo === TIPO_EMBALADO &&
    item.reserva_id &&
    (item.quantidade_solicitada || 0) > dispReserva;
  const saldoDisponivelSemReserva = Math.max(
    0,
    Math.min(saldoLoteDisponivel, tetoExcepcional)
  );
  const displayEstoqueFinal =
    saldoDisponivelSemReserva - (item.reserva_id ? 0 : item.quantidade_solicitada || 0);
  const estoqueInsuficiente =
    item.tipo === TIPO_EMBALADO &&
    item.entrada_id &&
    (item.quantidade_solicitada || 0) >
      (item.reserva_id
        ? Math.min(dispReserva, saldoLoteDisponivel)
        : saldoDisponivelSemReserva);
  const maxQuantidadeSolicitada = item.reserva_id
    ? Math.min(dispReserva, saldoLoteDisponivel)
    : saldoDisponivelSemReserva;
  const reservaSelectValue = !item.entrada_id
    ? ""
    : item.reserva_id
      ? opcoesReserva.find((o) => o.id === item.reserva_id)?.label ||
        (item.reserva_solicitante
          ? `${item.reserva_solicitante} - ${formatQtyReserva(dispReserva, unidadeEmbalado)} ${unidadeEmbalado}`
          : "")
      : "Sem reserva";

  const displayVolumeDisponivel =
    item.vasilhame_id && item.tipo === TIPO_CONVENCIONAL
      ? getAvailableVolume(item.vasilhame_id, index)
      : 0;
  const displaySaldoFinal = displayVolumeDisponivel - (item.volume_solicitado || 0);
  const volumeInsuficiente =
    item.tipo === TIPO_CONVENCIONAL &&
    item.vasilhame_id &&
    (item.volume_solicitado || 0) > displayVolumeDisponivel;

  const displayContainerVol =
    item.container_id && item.tipo === TIPO_IND_VASILHAME
      ? getAvailableContainerVolume?.(item.container_id, index) ?? item.volume_disponivel ?? 0
      : 0;
  const displayContainerSaldo = displayContainerVol - (item.volume_solicitado || 0);
  const containerVolInsuficiente =
    item.tipo === TIPO_IND_VASILHAME &&
    item.container_id &&
    (item.volume_solicitado || 0) > displayContainerVol;

  const displayStockSaldo =
    item.stock_id && item.tipo === TIPO_IND_RETORNO_MP && !item.movement_id
      ? getAvailableStockSaldo?.(item.stock_id, index) ?? 0
      : item.movement_id
        ? item.quantidade_solicitada || 0
        : 0;
  const displayStockFinal = item.movement_id
    ? 0
    : displayStockSaldo - (item.quantidade_solicitada || 0);
  const stockInsuficiente =
    item.tipo === TIPO_IND_RETORNO_MP &&
    item.stock_id &&
    !item.movement_id &&
    (item.quantidade_solicitada || 0) > displayStockSaldo;

  // ── Handlers Embalado ──
  const handleProdutoChange = (_label, option) => {
    if (!option) return;
    onChange({
      ...item,
      produto_id: option.id,
      produto_nome: option.nome,
      produto_codigo: option.codigo || "",
      peso_liquido_embalagem: option.peso_liquido || 0,
      entrada_id: "",
      lote: "",
      unidade: "kg",
      quantidade_solicitada: 0,
      quantidade_embalagens: 0,
      reserva_id: "",
      sem_reserva: false,
      reserva_solicitante: "",
      reserva_chave: "",
    });
  };

  const handleLoteChange = (_label, option) => {
    if (!option) return;
    const primary = option.primary || option;
    const unidade =
      option.unidade_medida ||
      primary.unidade_medida ||
      getEstoqueUnidade(primary) ||
      "kg";
    const lote = option.lote || primary.lote || "";
    onChange({
      ...item,
      entrada_id: primary.id,
      lote,
      unidade,
      peso_liquido_embalagem:
        option.peso_liquido ||
        primary.peso_liquido ||
        item.peso_liquido_embalagem ||
        0,
      reserva_id: "",
      sem_reserva: true,
      reserva_solicitante: "",
      reserva_chave:
        option.chave ||
        chaveFromEntradaEmbalado(primary, {
          clienteId,
          clienteNome,
          unidadeFallback: unidade,
        }),
      estoque_alocacoes: null,
      quantidade_solicitada: 0,
      quantidade_embalagens: 0,
    });
  };

  const aplicarQuantidade = (qtdInformada) => {
    let qtd = roundQuantidade(qtdInformada);
    if (qtd < 0) qtd = 0;
    if (item.entrada_id && qtd > maxQuantidadeSolicitada) qtd = maxQuantidadeSolicitada;
    const pesoLiq = item.peso_liquido_embalagem || 0;
    const qtdEmbalagens = pesoLiq > 0 ? qtd / pesoLiq : 0;
    onChange({
      ...item,
      quantidade_solicitada: qtd,
      quantidade_embalagens: qtdEmbalagens,
    });
  };

  const handleQuantidadeChange = (v) => {
    aplicarQuantidade(v === "" ? 0 : v);
  };

  const handleReservaChange = (_label, option) => {
    if (!option) return;
    if (option.semReserva || option.id === SEM_RESERVA_ID) {
      const qtd = Math.min(roundQuantidade(item.quantidade_solicitada), saldoDisponivelSemReserva);
      const pesoLiq = item.peso_liquido_embalagem || 0;
      onChange({
        ...item,
        reserva_id: "",
        sem_reserva: true,
        reserva_solicitante: "",
        reserva_chave: chaveEmbalado,
        quantidade_solicitada: Math.max(0, qtd),
        quantidade_embalagens: pesoLiq > 0 ? Math.max(0, qtd) / pesoLiq : 0,
      });
      return;
    }
    const qtd = Math.min(
      roundQuantidade(option.disponivel || 0),
      Math.max(0, saldoLoteDisponivel)
    );
    const pesoLiq = item.peso_liquido_embalagem || 0;
    onChange({
      ...item,
      reserva_id: option.id,
      sem_reserva: false,
      reserva_solicitante: option.solicitante || "",
      reserva_chave: chaveEmbalado,
      quantidade_solicitada: qtd,
      quantidade_embalagens: pesoLiq > 0 ? qtd / pesoLiq : 0,
    });
  };

  // ── Handlers Convencional ──
  const selectedVasilhame =
    vasilhames.find((v) => v.id === item.vasilhame_id) || null;
  const isUnitarioSelecionado = isDestinoEmbalagemUnitaria(
    selectedVasilhame?.tipo || item.tipo_embalagem
  );
  const qtdEmbDisponivel = selectedVasilhame
    ? disponibilidadeVasilhameTb(selectedVasilhame).qtdDisp
    : 0;

  const handleProdutoVasilhameChange = (_label, option) => {
    if (!option) return;
    onChange({
      ...item,
      produto_id: option.produto_id || option.id || "",
      produto_nome: option.nome || "",
      produto_codigo: option.codigo || "",
      vasilhame_id: "",
      vasilhame_placa: "",
      vasilhame_barril: "",
      lote: "",
      volume_solicitado: 0,
      peso_liquido: 0,
      peso_bruto: 0,
      tipo_embalagem: "",
      quantidade_embalagens: 0,
    });
  };

  const handleVasilhameChange = (_label, option) => {
    if (!option || option.disabled || option.bloqueado) return;
    const unitario = isDestinoEmbalagemUnitaria(option.tipo);
    const disp = disponibilidadeVasilhameTb(option);
    const stockQtd = getQuantidadeEmbalagensFromVasilhame(option);
    const qtdEmb = unitario
      ? disp.qtdDisp > 0
        ? disp.qtdDisp
        : stockQtd
      : 0;
    const volPorEmb = unitario
      ? volumePorEmbalagemDoLote(
          option.volume || 0,
          stockQtd,
          getVolumePorEmbalagemFromVasilhame(option)
        )
      : 0;
    const volumeAtual = unitario
      ? volumeSolicitadoUnitario({
          qtd: qtdEmb,
          stockQtd,
          volPorEmb,
          stockVol: option.volume || 0,
        })
      : option.volume || 0;
    const pesoLiq = massaLiquidaFiscal(option, volumeAtual);
    const tara = roundMass(option.tara || 0);
    onChange({
      ...item,
      vasilhame_id: option.id,
      vasilhame_placa: unitario
        ? replacePlacaQuantidade(option.placa || "", qtdEmb, option.tipo)
        : option.placa || "",
      vasilhame_barril: option.barril || "",
      produto_id: option.produto_id || "",
      produto_nome: option.produto_nome || "",
      produto_codigo: option.produto_codigo || "",
      lote: option.lote || "",
      peso_liquido: pesoLiq,
      quantidade_solicitada: pesoLiq,
      peso_bruto: roundMass(tara + pesoLiq),
      volume_solicitado: volumeAtual,
      tipo_embalagem: option.tipo || "",
      quantidade_embalagens: unitario ? qtdEmb : 0,
      volume_por_embalagem: volPorEmb,
    });
  };

  const handleQtdEmbalagensSaida = (qtd) => {
    if (!selectedVasilhame) return;
    const stockQtd = getQuantidadeEmbalagensFromVasilhame(selectedVasilhame);
    const maxQtd = qtdEmbDisponivel > 0 ? qtdEmbDisponivel : Infinity;
    const qtdN = Math.max(0, Math.min(maxQtd, Math.round(Number(qtd) || 0)));
    const volPorEmb = volumePorEmbalagemDoLote(
      selectedVasilhame.volume || 0,
      stockQtd,
      getVolumePorEmbalagemFromVasilhame(selectedVasilhame)
    );
    const dens =
      parseFloat(String(selectedVasilhame.densidade || "0").replace(",", ".")) ||
      0;
    const volSolicitado = volumeSolicitadoUnitario({
      qtd: qtdN,
      stockQtd,
      volPorEmb,
      stockVol: selectedVasilhame.volume || 0,
    });
    const pesoLiq =
      dens > 0
        ? roundMass(volSolicitado * dens)
        : stockQtd > 0
          ? roundMass(
              ((selectedVasilhame.peso_liquido || 0) * qtdN) / stockQtd
            )
          : 0;
    const tara = roundMass(selectedVasilhame.tara || 0);
    onChange({
      ...item,
      quantidade_embalagens: qtdN,
      volume_por_embalagem: volPorEmb,
      volume_solicitado: volSolicitado,
      peso_liquido: pesoLiq,
      peso_bruto: roundMass(tara + pesoLiq),
      quantidade_solicitada: pesoLiq,
      vasilhame_placa: replacePlacaQuantidade(
        selectedVasilhame.placa || item.vasilhame_placa || "",
        qtdN,
        selectedVasilhame.tipo || item.tipo_embalagem
      ),
    });
  };

  // ── Handlers Industrialização ──
  const selectedContainer =
    containersInd.find((c) => c.id === item.container_id) || null;
  const isIndUnitario =
    isUnitPackagingType(selectedContainer?.type || item.container_type);
  const qtdIndEmb = selectedContainer
    ? disponibilidadeContainerInd(selectedContainer).qtdDisp
    : 0;

  const handleContainerChange = (_label, option) => {
    if (!option) return;
    const unitario = isUnitPackagingType(option.type);
    const disp = disponibilidadeContainerInd(option);
    const stockQtd = getContainerPackageQty(option);
    const qtdEmb = unitario
      ? disp.qtdDisp > 0
        ? disp.qtdDisp
        : stockQtd
      : 0;
    const volPorEmb = unitario
      ? volumePorEmbalagemDoLote(
          option.volume || 0,
          stockQtd,
          getUnitPackagingCapacity(option.type) || 0
        )
      : 0;
    const volumeAtual = unitario
      ? volumeSolicitadoUnitario({
          qtd: qtdEmb,
          stockQtd,
          volPorEmb,
          stockVol: option.volume || 0,
        })
      : option.volume || 0;
    const dens = parseFloat(String(option.density || "0").replace(",", ".")) || 0;
    const pesoLiq =
      dens > 0
        ? roundMass(volumeAtual * dens)
        : stockQtd > 0 && qtdEmb > 0
          ? roundMass(((option.net_weight || 0) * qtdEmb) / stockQtd)
          : option.net_weight || 0;
    const tara = option.tare || 0;
    onChange({
      ...item,
      container_id: option.id,
      container_type: option.type || "",
      vasilhame_placa: unitario
        ? replacePlacaQuantidade(
            option.container_number || "",
            qtdEmb,
            option.type
          )
        : option.container_number || "",
      vasilhame_barril: option.barril_number || "",
      produto_nome: option.product || "",
      produto_codigo: "",
      lote: option.lot || "",
      peso_liquido: pesoLiq,
      peso_bruto: option.gross_weight || roundMass(tara + pesoLiq),
      volume_solicitado: volumeAtual,
      quantidade_embalagens: unitario ? qtdEmb : 0,
      volume_por_embalagem: volPorEmb,
      quantidade_solicitada: pesoLiq,
    });
  };

  const handleQtdIndEmbalagens = (qtd) => {
    if (!selectedContainer) return;
    const stockQtd = getContainerPackageQty(selectedContainer);
    const maxQtd = qtdIndEmb > 0 ? qtdIndEmb : Infinity;
    const qtdN = Math.max(0, Math.min(maxQtd, Math.round(Number(qtd) || 0)));
    const volPorEmb = volumePorEmbalagemDoLote(
      selectedContainer.volume || 0,
      stockQtd,
      getUnitPackagingCapacity(selectedContainer.type) || 0
    );
    const dens =
      parseFloat(String(selectedContainer.density || "0").replace(",", ".")) ||
      0;
    const volSolicitado = volumeSolicitadoUnitario({
      qtd: qtdN,
      stockQtd,
      volPorEmb,
      stockVol: selectedContainer.volume || 0,
    });
    const pesoLiq =
      dens > 0
        ? roundMass(volSolicitado * dens)
        : stockQtd > 0
          ? roundMass(
              ((selectedContainer.net_weight || 0) * qtdN) / stockQtd
            )
          : 0;
    const tara = roundMass(selectedContainer.tare || 0);
    onChange({
      ...item,
      quantidade_embalagens: qtdN,
      volume_por_embalagem: volPorEmb,
      volume_solicitado: volSolicitado,
      peso_liquido: pesoLiq,
      peso_bruto: roundMass(tara + pesoLiq),
      quantidade_solicitada: pesoLiq,
      vasilhame_placa: replacePlacaQuantidade(
        selectedContainer.container_number || item.vasilhame_placa || "",
        qtdN,
        selectedContainer.type || item.container_type
      ),
    });
  };

  const handleQtdEmbalagensUnificado = (qtd) => {
    if (item.tipo === TIPO_IND_VASILHAME) {
      handleQtdIndEmbalagens(qtd);
      return;
    }
    handleQtdEmbalagensSaida(qtd);
  };

  const isUnificadoUnitario =
    (item.tipo === TIPO_CONVENCIONAL && isUnitarioSelecionado) ||
    (item.tipo === TIPO_IND_VASILHAME && isIndUnitario);
  const qtdEmbUnificadoMax =
    item.tipo === TIPO_IND_VASILHAME ? qtdIndEmb : qtdEmbDisponivel;

  const handleProdutoVasilhameUnificadoChange = (_label, option) => {
    if (!option) return;
    if (produtoNomeKey(item.produto_nome) === produtoNomeKey(option.nome)) return;
    onChange({
      ...emptySaidaItem(ORIGEM_TRANSBORDO),
      tipo: TIPO_CONVENCIONAL,
      origem: ORIGEM_TRANSBORDO,
      produto_id: option.produto_id || "",
      produto_nome: option.nome || "",
      produto_codigo: option.codigo || "",
    });
  };

  const handleVasilhameUnificadoChange = (_label, option) => {
    if (!option || option.disabled || option.bloqueado) return;
    if (option.source === ORIGEM_TRANSBORDO) {
      const v = option.raw;
      const unitario = isDestinoEmbalagemUnitaria(v.tipo);
      const disp = disponibilidadeVasilhameTb(v);
      const stockQtd = getQuantidadeEmbalagensFromVasilhame(v);
      const qtdEmb = unitario
        ? disp.qtdDisp > 0
          ? disp.qtdDisp
          : stockQtd
        : 0;
      const volPorEmb = unitario
        ? volumePorEmbalagemDoLote(
            v.volume || 0,
            stockQtd,
            getVolumePorEmbalagemFromVasilhame(v)
          )
        : 0;
      const volumeAtual = unitario
        ? volumeSolicitadoUnitario({
            qtd: qtdEmb,
            stockQtd,
            volPorEmb,
            stockVol: v.volume || 0,
          })
        : v.volume || 0;
      const pesoLiq = massaLiquidaFiscal(v, volumeAtual);
      const tara = roundMass(v.tara || 0);
      onChange({
        ...emptySaidaItem(ORIGEM_TRANSBORDO),
        tipo: TIPO_CONVENCIONAL,
        origem: ORIGEM_TRANSBORDO,
        vasilhame_id: v.id,
        vasilhame_placa: unitario
          ? replacePlacaQuantidade(v.placa || "", qtdEmb, v.tipo)
          : v.placa || "",
        vasilhame_barril: v.barril || "",
        produto_id: v.produto_id || "",
        produto_nome: v.produto_nome || "",
        produto_codigo: v.produto_codigo || "",
        lote: v.lote || "",
        peso_liquido: pesoLiq,
        peso_bruto: roundMass(tara + pesoLiq),
        volume_solicitado: volumeAtual,
        quantidade_solicitada: pesoLiq,
        tipo_embalagem: v.tipo || "",
        quantidade_embalagens: unitario ? qtdEmb : 0,
        volume_por_embalagem: volPorEmb,
      });
      return;
    }
    const c = option.raw;
    const unitario = isUnitPackagingType(c.type);
    const disp = disponibilidadeContainerInd(c);
    const stockQtd = getContainerPackageQty(c);
    const qtdEmb = unitario
      ? disp.qtdDisp > 0
        ? disp.qtdDisp
        : stockQtd
      : 0;
    const volPorEmb = unitario
      ? volumePorEmbalagemDoLote(
          c.volume || 0,
          stockQtd,
          getUnitPackagingCapacity(c.type) || 0
        )
      : 0;
    const volumeAtual = unitario
      ? volumeSolicitadoUnitario({
          qtd: qtdEmb,
          stockQtd,
          volPorEmb,
          stockVol: c.volume || 0,
        })
      : c.volume || 0;
    const dens = parseFloat(String(c.density || "0").replace(",", ".")) || 0;
    const pesoLiq =
      dens > 0
        ? roundMass(volumeAtual * dens)
        : stockQtd > 0 && qtdEmb > 0
          ? roundMass(((c.net_weight || 0) * qtdEmb) / stockQtd)
          : c.net_weight || 0;
    const tara = c.tare || 0;
    onChange({
      ...emptySaidaItem(ORIGEM_INDUSTRIALIZACAO),
      tipo: TIPO_IND_VASILHAME,
      origem: ORIGEM_INDUSTRIALIZACAO,
      container_id: c.id,
      container_type: c.type || "",
      vasilhame_placa: unitario
        ? replacePlacaQuantidade(c.container_number || "", qtdEmb, c.type)
        : c.container_number || "",
      vasilhame_barril: c.barril_number || "",
      produto_nome: c.product || "",
      lote: c.lot || "",
      peso_liquido: pesoLiq,
      peso_bruto: c.gross_weight || roundMass(tara + pesoLiq),
      volume_solicitado: volumeAtual,
      quantidade_embalagens: unitario ? qtdEmb : 0,
      volume_por_embalagem: volPorEmb,
      quantidade_solicitada: pesoLiq,
    });
  };

  const resolveRetornoMpPackaging = (stockId) => {
    if (!stockId) return { pesoLiq: 0, packagingType: "" };
    const stock =
      stocksInd.find((s) => String(s.id) === String(stockId)) || null;
    return {
      pesoLiq: Number(stock?.packaging_capacity) || 0,
      packagingType: String(stock?.packaging_type || "").trim(),
    };
  };

  const qtdEmbalagensRetornoMp = (qtd, pesoLiq) => {
    const quantidade = Number(qtd) || 0;
    const peso = Number(pesoLiq) || 0;
    if (!(peso > 0) || !(quantidade > 0)) return 0;
    return Math.ceil(quantidade / peso);
  };

  const handleRetornoMpChange = (_label, option) => {
    if (!option) return;
    if (option._kind === "movement") {
      const { pesoLiq, packagingType } = resolveRetornoMpPackaging(
        option.stock_id
      );
      const qtd = option.quantity || 0;
      onChange({
        ...item,
        movement_id: option.id,
        stock_id: option.stock_id || "",
        produto_nome: option.mp_name || "",
        produto_codigo: option.mp_code || "",
        lote: option.lot || "",
        quantidade_solicitada: qtd,
        unidade: option.unit || "kg",
        estoque_atual: qtd,
        estoque_final: 0,
        peso_liquido_embalagem: pesoLiq,
        quantidade_embalagens: qtdEmbalagensRetornoMp(qtd, pesoLiq),
        tipo_embalagem: packagingType || item.tipo_embalagem || "",
      });
      return;
    }
    const saldo = getAvailableStockSaldo?.(option.id, index) ?? option.current_stock ?? 0;
    const { pesoLiq, packagingType } = resolveRetornoMpPackaging(option.id);
    onChange({
      ...item,
      movement_id: "",
      stock_id: option.id,
      produto_nome: option.mp_name || "",
      produto_codigo: option.mp_code || "",
      lote: option.lot || "",
      quantidade_solicitada: saldo,
      unidade: option.unit || "kg",
      estoque_atual: saldo,
      estoque_final: 0,
      peso_liquido_embalagem: pesoLiq,
      quantidade_embalagens: qtdEmbalagensRetornoMp(saldo, pesoLiq),
      tipo_embalagem: packagingType || item.tipo_embalagem || "",
    });
  };

  const handleRetornoQtyChange = (v) => {
    const qtd = v || 0;
    let pesoLiq = Number(item.peso_liquido_embalagem) || 0;
    let packagingType = String(item.tipo_embalagem || "").trim();
    if (!(pesoLiq > 0) && item.stock_id) {
      const resolved = resolveRetornoMpPackaging(item.stock_id);
      pesoLiq = resolved.pesoLiq;
      packagingType = packagingType || resolved.packagingType;
    }
    onChange({
      ...item,
      quantidade_solicitada: qtd,
      peso_liquido_embalagem: pesoLiq,
      quantidade_embalagens: qtdEmbalagensRetornoMp(qtd, pesoLiq),
      ...(packagingType ? { tipo_embalagem: packagingType } : {}),
    });
  };

  const loteSelectValue = (() => {
    if (!item.entrada_id && !item.reserva_chave && !item.lote) return "";
    const agregado =
      lotesForProduct.find(
        (o) =>
          (item.reserva_chave && o.chave === item.reserva_chave) ||
          (item.entrada_id &&
            (o.estoqueIds || []).some((id) => String(id) === String(item.entrada_id)))
      ) || null;
    if (agregado) {
      return loteLabel(
        agregado.lote,
        agregado.saldoDisponivel,
        agregado.unidade_medida
      );
    }
    const entrada = entradas.find((e) => e.id === item.entrada_id);
    if (!entrada) return item.lote || "";
    return loteLabel(
      entrada.lote,
      getAvailableSaldo(entrada.id, index),
      entrada.unidade_medida
    );
  })();

  const vasilhameSelectValue = item.vasilhame_id
    ? vasilhameLabel({
        placa: item.vasilhame_placa,
        barril: item.vasilhame_barril,
        tipo: item.tipo_embalagem,
        produto_nome: item.produto_nome,
      })
    : "";

  const containerSelectValue = item.container_id
    ? containerLabel({
        container_number: item.vasilhame_placa,
        barril_number: item.vasilhame_barril,
        type: item.container_type,
      })
    : "";

  const retornoSelectValue = (() => {
    if (!item.movement_id) return "";
    const mov = (movementsInd || []).find((m) => m.id === item.movement_id);
    if (mov) return retornoMpLabel(mov);
    return retornoMpLabel({
      mp_code: item.produto_codigo,
      mp_name: item.produto_nome,
      lot: item.lote,
      quantity: item.quantidade_solicitada,
      unit: item.unidade,
    });
  })();

  const embalagemResumo = formatSaidaItemEmbalagem(item);
  const temEmbalagemResumo =
    Boolean(embalagemResumo) &&
    embalagemResumo !== "—" &&
    embalagemResumo !== "-";

  const resumoProduto = (() => {
    if (tanqueVazio) {
      return descricaoCarregamentoGenerico(item) || "Carregamento genérico";
    }

    const nomeProduto = String(item.produto_nome || "").trim();
    if (temEmbalagemResumo && nomeProduto) {
      return `${embalagemResumo} ${nomeProduto}`;
    }
    if (nomeProduto) return nomeProduto;
    if (temEmbalagemResumo) return embalagemResumo;
    return "—";
  })();

  const resumoQuantidade = tanqueVazio
    ? "—"
    : item.tipo === TIPO_CONVENCIONAL || item.tipo === TIPO_IND_VASILHAME
      ? `${formatVolume(item.volume_solicitado)} L`
      : (() => {
          const u =
            item.unidade ||
            (item.entrada_id &&
              (entradas.find((e) => e.id === item.entrada_id)?.unidade_medida ||
                getEstoqueUnidade(
                  entradas.find((e) => e.id === item.entrada_id) || {}
                ))) ||
            "kg";
          return `${formatQtdPorUnidade(item.quantidade_solicitada, u)} ${u}`;
        })();

  return (
    <div
      className={`rounded-lg border p-4 space-y-3 ${
        tanqueVazio
          ? "border-sky-200 bg-sky-50/40"
          : "border-border bg-muted/40/50"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="text-sm font-semibold text-primary shrink-0">
            {`Item ${String(index + 1).padStart(2, "0")}`}
          </span>
          {showTanqueVazioToggle ? (
            <label
              className={`inline-flex items-center gap-2 shrink-0 text-xs font-medium ${
                locked ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
              }`}
            >
              <Switch
                checked={tanqueVazio}
                onCheckedChange={handleTanqueVazioToggle}
                disabled={locked}
                aria-label="Carregamento genérico"
              />
              <span
                className={
                  tanqueVazio ? "text-sky-700" : "text-muted-foreground"
                }
              >
                Genérico
              </span>
            </label>
          ) : null}
          {locked ? (
            <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
              Validado
            </span>
          ) : null}
          {collapsed && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground min-w-0">
              {lockedOrigem && !tanqueVazio && (
                <span className="inline-flex items-center rounded-md bg-slate-100 text-slate-700 px-2 py-0.5 font-medium">
                  {origemLabel(origem)}
                </span>
              )}
              <span className="inline-flex items-center rounded-md bg-primary/10 text-primary px-2 py-0.5 font-medium">
                {tipoItemLabel(item)}
              </span>
              <span className="truncate font-medium text-foreground" title={resumoProduto}>
                {resumoProduto}
              </span>
              {!tanqueVazio && (
                <span className="shrink-0 font-semibold text-foreground">
                  {resumoQuantidade}
                </span>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleCollapse}
            className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
            title={collapsed ? "Expandir" : "Minimizar"}
            aria-label={collapsed ? "Expandir produto" : "Minimizar produto"}
          >
            {collapsed ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronUp className="w-4 h-4" />
            )}
          </button>
          <button
            type="button"
            onClick={onRemove}
            disabled={locked}
            className={`p-1.5 rounded-md transition-colors ${
              locked
                ? "cursor-not-allowed text-muted-foreground/40"
                : "text-red-400 hover:text-red-600 hover:bg-red-50"
            }`}
            title={
              locked
                ? "Item já validado. Para remover, reverta a validação para Pendente na tela de Saída do módulo."
                : "Remover"
            }
            aria-label={
              locked
                ? "Item validado. Remoção bloqueada até reverter a validação."
                : "Remover produto"
            }
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {!collapsed && (
        <fieldset disabled={locked} className="min-w-0 space-y-3 border-0 p-0 m-0">
          {tanqueVazio ? (
            <div className="space-y-1.5">
              <Label htmlFor={`generico-desc-${index}`}>
                O que será carregado *
              </Label>
              <Input
                id={`generico-desc-${index}`}
                value={item.descricao_carregamento || ""}
                onChange={(e) =>
                  onChange({
                    ...item,
                    item_uid: ensureItemUid(item),
                    origem: ORIGEM_TRANSBORDO,
                    tanque_vazio: true,
                    descricao_carregamento: e.target.value,
                    vasilhame_placa: "",
                    vasilhame_barril: "",
                    vasilhame_id: "",
                  })
                }
                placeholder="Ex.: tanque, paletes, eslinga"
                autoComplete="off"
              />
              <p className="text-xs text-muted-foreground">
                Descreva o carregamento. Este item não dá baixa de saldo nem
                registra saída de produto.
              </p>
            </div>
          ) : (
            <>
          {showOrigemSelector ? (
            <div className="space-y-1.5">
              <Label>Tipo *</Label>
              <TipoButtons
                options={TIPO_SAIDA_OPTIONS}
                value={
                  item.tipo === TIPO_CONVENCIONAL || item.tipo === TIPO_IND_VASILHAME
                    ? TIPO_UI_VASILHAME
                    : item.tipo
                }
                onChange={handleTipoUnificadoChange}
              />
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label>Tipo *</Label>
              <TipoButtons
                options={
                  origem === ORIGEM_INDUSTRIALIZACAO
                    ? TIPO_IND_OPTIONS
                    : TIPO_TRANSBORDO_OPTIONS
                }
                value={item.tipo}
                onChange={handleTipoChange}
              />
            </div>
          )}

          {/* ── EMBALADO (Transbordo) ── */}
          {item.tipo === TIPO_EMBALADO && (
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5 col-span-2">
                <Label>Produto *</Label>
                <SearchableSelect
                  value={item.produto_nome || ""}
                  onChange={handleProdutoChange}
                  options={uniqueProdutos}
                  getOptionLabel={(o) => o.nome || ""}
                  getOptionValue={(o) => o.id}
                  placeholder={
                    hasCliente
                      ? "Selecione um produto embalado..."
                      : "Selecione o cliente primeiro..."
                  }
                  disabled={!hasCliente}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Lote *</Label>
                <SearchableSelect
                  value={loteSelectValue}
                  onChange={handleLoteChange}
                  options={lotesForProduct}
                  getOptionLabel={(o) =>
                    loteLabel(
                      o.lote,
                      o.saldoDisponivel,
                      o.unidade_medida
                    )
                  }
                  getOptionValue={(o) => o.id}
                  placeholder="Selecione o lote..."
                  disabled={!hasCliente || !item.produto_id}
                />
              </div>
              {item.entrada_id && (
                <div className="space-y-1.5 col-span-3 sm:col-span-2">
                  <Label>Reserva *</Label>
                  <SearchableSelect
                    selectOnly
                    value={reservaSelectValue}
                    onChange={handleReservaChange}
                    options={opcoesReserva}
                    getOptionLabel={(o) => o.label || ""}
                    getOptionValue={(o) => o.id}
                    placeholder="Selecione a reserva..."
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <Label>Quantidade Solicitada ({unidadeEmbalado}) *</Label>
                <NumberInputBr
                  decimals={3}
                  trimTrailingZeros
                  value={item.quantidade_solicitada || ""}
                  onChange={(v) => handleQuantidadeChange(v === "" ? 0 : v)}
                  max={item.entrada_id ? maxQuantidadeSolicitada : undefined}
                  placeholder="0"
                  disabled={!item.entrada_id}
                />
              </div>
              <div className="space-y-1.5">
                <Label>
                  {isUnidadeVolume
                    ? `Qtd. por Embalagem (${unidadeEmbalado})`
                    : `Peso Líq. Embalagem (${unidadeEmbalado})`}
                </Label>
                <Input
                  value={formatQtdEmbalado(item.peso_liquido_embalagem)}
                  disabled
                  className="bg-card font-medium"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Qtd. Embalagens (auto)</Label>
                <Input
                  value={formatNum(item.quantidade_embalagens, 1)}
                  disabled
                  className="bg-card font-medium"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Saldo disponível ({unidadeEmbalado})</Label>
                <Input
                  value={formatQtdEmbalado(saldoDisponivelSemReserva)}
                  disabled
                  className="bg-card font-medium"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Estoque Final ({unidadeEmbalado})</Label>
                <Input
                  value={formatQtdEmbalado(displayEstoqueFinal)}
                  disabled
                  className={`bg-card font-medium ${estoqueInsuficiente ? "text-red-600" : "text-green-600"}`}
                />
              </div>
              {bloqueadoLoteChave > 0 && (
                <p className="col-span-3 text-xs text-amber-700 dark:text-amber-400">
                  {formatQtdEmbalado(bloqueadoLoteChave)} {unidadeEmbalado} bloqueados
                  neste lote. Só o saldo livre pode entrar na saída.
                </p>
              )}
              {estoqueInsuficiente && (
                <p className="col-span-3 text-xs text-red-600 font-medium">
                  ⚠ Quantidade solicitada maior que o saldo disponível (
                  {formatQtdEmbalado(
                    item.reserva_id
                      ? Math.min(dispReserva, saldoLoteDisponivel)
                      : saldoDisponivelSemReserva
                  )}{" "}
                  {unidadeEmbalado})!
                </p>
              )}
              {reservaInsuficiente && (
                <p className="col-span-3 text-xs text-red-600 font-medium">
                  ⚠ Quantidade solicitada maior que o saldo da reserva (
                  {formatQtdEmbalado(dispReserva)} {unidadeEmbalado}).
                </p>
              )}
            </div>
          )}

          {/* ── VASILHAME (Transbordo + Industrialização) ── */}
          {showOrigemSelector &&
            (item.tipo === TIPO_CONVENCIONAL || item.tipo === TIPO_IND_VASILHAME) && (
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5 col-span-3 sm:col-span-2">
                <Label>Produto *</Label>
                <SearchableSelect
                  value={item.produto_nome || ""}
                  onChange={handleProdutoVasilhameUnificadoChange}
                  options={produtosVasilhameUnificados}
                  getOptionLabel={(o) => o.nome || ""}
                  getOptionValue={(o) => o.id}
                  placeholder={
                    hasCliente
                      ? "Selecione o produto..."
                      : "Selecione o cliente primeiro..."
                  }
                  disabled={!hasCliente}
                />
              </div>
              {produtoUnificadoSelecionado && (
                <div className="space-y-1.5 col-span-3 sm:col-span-2">
                  <Label>Embalagem *</Label>
                  <SearchableSelect
                    value={embalagemUnificadoSelectValue}
                    onChange={handleVasilhameUnificadoChange}
                    options={embalagensDoProduto}
                    getOptionLabel={(o) => o.embalagemLabel || ""}
                    getOptionValue={(o) => o.id}
                    placeholder={
                      embalagensDoProduto.length
                        ? "Selecione a embalagem..."
                        : "Nenhuma embalagem para este produto"
                    }
                    disabled={embalagensDoProduto.length === 0}
                  />
                </div>
              )}
              {(item.vasilhame_id || item.container_id) && (
                <>
                  <div className="space-y-1.5">
                    <Label>Volume Disponível (L)</Label>
                    <Input
                      value={formatVolume(
                        item.tipo === TIPO_IND_VASILHAME
                          ? displayContainerVol
                          : displayVolumeDisponivel
                      )}
                      disabled
                      className="bg-card font-medium"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Lote</Label>
                    <Input
                      value={item.lote || ""}
                      disabled
                      className="bg-card font-medium"
                    />
                  </div>
                  {isUnificadoUnitario && (
                    <>
                      <div className="space-y-1.5">
                        <Label>
                          Qtd. Embalagens *
                          {qtdEmbUnificadoMax > 0
                            ? ` (máx. ${qtdEmbUnificadoMax})`
                            : ""}
                        </Label>
                        <NumberInputBr
                          decimals={0}
                          value={item.quantidade_embalagens || ""}
                          onChange={(v) =>
                            handleQtdEmbalagensUnificado(v === "" ? 0 : v)
                          }
                          placeholder="0"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>Volume Solicitado (L)</Label>
                        <Input
                          value={formatVolume(item.volume_solicitado || 0)}
                          disabled
                          className="bg-card font-medium"
                        />
                      </div>
                    </>
                  )}
                </>
              )}
              {hasCliente && produtosVasilhameUnificados.length === 0 && (
                <p className="col-span-3 text-xs text-muted-foreground">
                  Nenhum produto com vasilhame em estoque para este cliente.
                </p>
              )}
            </div>
          )}

          {/* ── CONVENCIONAL (Transbordo) ── */}
          {!showOrigemSelector && item.tipo === TIPO_CONVENCIONAL && (
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5 col-span-3 sm:col-span-2">
                <Label>Produto *</Label>
                <SearchableSelect
                  value={item.produto_nome || ""}
                  onChange={handleProdutoVasilhameChange}
                  options={produtosVasilhame}
                  getOptionLabel={(o) => o.nome || ""}
                  getOptionValue={(o) => o.id}
                  placeholder={
                    hasCliente
                      ? "Selecione um produto com tanque no pátio..."
                      : "Selecione o cliente primeiro..."
                  }
                  disabled={!hasCliente}
                />
              </div>
              <div className="space-y-1.5 col-span-3 sm:col-span-2">
                <Label>Vasilhame *</Label>
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <SearchableSelect
                      value={vasilhameSelectValue}
                      onChange={handleVasilhameChange}
                      options={vasilhamesDoProduto}
                      getOptionLabel={vasilhameLabel}
                      getOptionValue={(v) => v.id}
                      renderOption={(v, label) => (
                        <span className="inline-flex items-center gap-2">
                          <span>{label}</span>
                          {v.reservado ? <ReservadoBadge /> : null}
                        </span>
                      )}
                      placeholder={
                        !hasCliente
                          ? "Selecione o cliente primeiro..."
                          : produtoVasilhameSelecionado
                            ? "Buscar por placa ou barril..."
                            : "Selecione o produto primeiro..."
                      }
                      disabled={!hasCliente || !produtoVasilhameSelecionado}
                    />
                  </div>
                  {vasilhamesDoProduto.find((v) => v.id === item.vasilhame_id)?.reservado ? (
                    <ReservadoBadge />
                  ) : null}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Volume Disponível (L)</Label>
                <Input
                  value={formatVolume(displayVolumeDisponivel)}
                  disabled
                  className="bg-card font-medium"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Lote</Label>
                <Input
                  value={item.lote || ""}
                  disabled
                  className="bg-card font-medium"
                />
              </div>
              {isUnitarioSelecionado && item.vasilhame_id && (
                <>
                  <div className="space-y-1.5">
                    <Label>
                      Qtd. Embalagens *
                      {qtdEmbDisponivel > 0
                        ? ` (máx. ${qtdEmbDisponivel})`
                        : ""}
                    </Label>
                    <NumberInputBr
                      decimals={0}
                      value={item.quantidade_embalagens || ""}
                      onChange={(v) =>
                        handleQtdEmbalagensSaida(v === "" ? 0 : v)
                      }
                      placeholder="0"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Volume Solicitado (L)</Label>
                    <Input
                      value={formatVolume(item.volume_solicitado || 0)}
                      disabled
                      className="bg-card font-medium"
                    />
                  </div>
                </>
              )}
              {hasCliente && produtosVasilhame.length === 0 && (
                <p className="col-span-3 text-xs text-muted-foreground">
                  Nenhum produto com tanque disponível no pátio para este cliente.
                </p>
              )}
            </div>
          )}

          {/* ── VASILHAME (Industrialização) ── */}
          {!showOrigemSelector && item.tipo === TIPO_IND_VASILHAME && (
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5 col-span-3 sm:col-span-2">
                <Label>Vasilhame *</Label>
                <SearchableSelect
                  value={containerSelectValue}
                  onChange={handleContainerChange}
                  options={containersDisponiveis}
                  getOptionLabel={containerLabel}
                  getOptionValue={(c) => c.id}
                  placeholder={
                    hasCliente
                      ? "Selecione contentor, IBC, tambor, tankagem..."
                      : "Selecione o cliente primeiro..."
                  }
                  disabled={!hasCliente}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Volume Disponível (L)</Label>
                <Input
                  value={formatVolume(displayContainerVol)}
                  disabled
                  className="bg-card font-medium"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Lote</Label>
                <Input
                  value={item.lote || ""}
                  disabled
                  className="bg-card font-medium"
                />
              </div>
              {isIndUnitario && item.container_id && (
                <>
                  <div className="space-y-1.5">
                    <Label>
                      Qtd. Embalagens *
                      {qtdIndEmb > 0 ? ` (máx. ${qtdIndEmb})` : ""}
                    </Label>
                    <NumberInputBr
                      decimals={0}
                      value={item.quantidade_embalagens || ""}
                      onChange={(v) =>
                        handleQtdIndEmbalagens(v === "" ? 0 : v)
                      }
                      placeholder="0"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Volume Solicitado (L)</Label>
                    <Input
                      value={formatVolume(item.volume_solicitado || 0)}
                      disabled
                      className="bg-card font-medium"
                    />
                  </div>
                </>
              )}
              {hasCliente && containersDisponiveis.length === 0 && (
                <p className="col-span-3 text-xs text-muted-foreground">
                  {containersInd.length === 0
                    ? "Não foi possível carregar os vasilhames da Industrialização."
                    : "Nenhum vasilhame No Pátio para este cliente."}
                </p>
              )}
            </div>
          )}

          {/* ── RETORNO MP (Industrialização) ── */}
          {item.tipo === TIPO_IND_RETORNO_MP && (
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5 col-span-3">
                <Label>Retorno de MP Não Aplicada *</Label>
                <SearchableSelect
                  value={retornoSelectValue}
                  onChange={handleRetornoMpChange}
                  options={retornoMpOptions}
                  getOptionLabel={(o) => o._label}
                  getOptionValue={(o) => `${o._kind}:${o.id}`}
                  placeholder={
                    hasCliente
                      ? "Selecione a movimentação fiscal..."
                      : "Selecione o cliente primeiro..."
                  }
                  disabled={!hasCliente}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Produto / MP</Label>
                <Input
                  value={item.produto_nome || ""}
                  disabled
                  className="bg-card font-medium"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Código</Label>
                <Input
                  value={item.produto_codigo || ""}
                  disabled
                  className="bg-card font-medium"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Lote</Label>
                <Input
                  value={item.lote || ""}
                  disabled
                  className="bg-card font-medium"
                />
              </div>
              <div className="space-y-1.5">
                <Label>
                  Quantidade Solicitada ({item.unidade || "kg"}) *
                </Label>
                <NumberInputBr
                  decimals={3}
                  value={item.quantidade_solicitada || ""}
                  onChange={(v) => handleRetornoQtyChange(v === "" ? 0 : v)}
                  placeholder="0"
                  disabled={!item.stock_id && !item.movement_id}
                />
              </div>
              {item.stock_id && !item.movement_id && (
                <>
                  <div className="space-y-1.5">
                    <Label>Saldo Disponível</Label>
                    <Input
                      value={formatMass(displayStockSaldo)}
                      disabled
                      className="bg-card font-medium"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Saldo Final</Label>
                    <Input
                      value={formatMass(displayStockFinal)}
                      disabled
                      className={`bg-card font-medium ${stockInsuficiente ? "text-red-600" : "text-green-600"}`}
                    />
                  </div>
                </>
              )}
              {item.movement_id && (
                <div className="space-y-1.5 col-span-2">
                  <Label>Origem</Label>
                  <Input
                    value="Movimentação fiscal já registrada"
                    disabled
                    className="bg-card font-medium"
                  />
                </div>
              )}
              {stockInsuficiente && (
                <p className="col-span-3 text-xs text-red-600 font-medium">
                  ⚠ Quantidade maior que o saldo disponível (
                  {formatMass(displayStockSaldo)} {item.unidade || "kg"})!
                </p>
              )}
              {hasCliente && retornoMpOptions.length === 0 && (
                <p className="col-span-3 text-xs text-muted-foreground">
                  Nenhuma movimentação fiscal de Retorno de MP Não Aplicada para este cliente.
                </p>
              )}
            </div>
          )}
            </>
          )}
        </fieldset>
      )}
    </div>
  );
}

export default memo(SaidaItemRow);
