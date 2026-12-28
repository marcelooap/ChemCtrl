import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { useState, useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { entities } from "@transbordo/services/entities";
import {
  loadTransbordoWorkspaceLists,
  invalidateTransbordoWorkspaceCache,
  patchTransbordoWorkspaceVasilhame
} from "@transbordo/services/transbordoWorkspace";
import { withScreenLoadPerf } from "@shared/lib/perfMarks";
import { useDebouncedValue } from "@shared/hooks/useDebouncedValue";
import { ServerPaginationBar } from "@shared/components/ServerPaginationBar";
import { DEFAULT_PAGE_SIZE } from "@shared/lib/pagination";
import { listProdutos } from "@transbordo/lib/cadastroProdutosCentral";
import { Search, Eye, Pencil, Truck, X, Printer, FileText, Lock } from "lucide-react";
import LotBlockedIndicator from "@shared/components/estoque/LotBlockedIndicator";
import {
  listBloqueiosAtivos,
  peekBloqueiosAtivos,
  indexBloqueiosAtivos,
  getBloqueioVasilhame,
  BLOQUEIOS_CHANGED_EVENT
} from "@shared/lib/bloqueiosSaldo";
import { Button } from "@shared/components/ui/button";
import { SelectDot } from "@shared/components/ui/SelectDot";
import { useInternalAuth as useAuth } from "@/lib/InternalAuthContext";
import { useToast } from "@shared/components/ui/use-toast";
import { RowActionButton } from "@shared/components/ui/RowActionButton";
import { Input } from "@shared/components/ui/input";
import { Label } from "@shared/components/ui/label";
import { matchesSearchText, normalizeSearchKey } from "@shared/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter
} from "@shared/components/ui/dialog";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import VasilhameModal from "@transbordo/components/vasilhame/VasilhameModal";
import VasilhameViewDialog from "@transbordo/components/vasilhame/VasilhameViewDialog";
import {
  formatVolume,
  formatMass,
  parseDensidade,
  roundVolume,
  roundMass,
  resolveVolumeMassaOperacional,
  massaKgFromLitrosOperacionais
} from "@transbordo/lib/format";
import {
  applyDeclaredVolumeDecimals,
  persistDeclaredVolumeDecimals
} from "@transbordo/lib/declaredVolume";
import {
  normalizeVasilhameLote,
  getDominantLote,
  loteExibidoDoVasilhame,
  LOTE_APORTE_ANTERIOR,
  collapsedPlacaHealPatch,
  repairEmbaladoKgStoredAsLitersPatch,
  repairVolumeFromDestinosPatch,
  repairComposicaoKgFromDensidadePatch,
  healSaidaVolumesFromVasilhames,
  resolveVasilhameOperacionalPar,
  resolveVasilhameDisplayMetrics,
  resolveFracionadoFromTransbordos,
  resolveVasilhameLoteDatas,
  applyLoteDatasToComposicao,
  rescaleComposicaoToVolume,
  applyEditedLotesToComposicao,
  resolveVasilhameNumeroOp,
  healMissingNumeroOpPatch,
  unifyDuplicateVasilhames,
  previewUnifiedVasilhames
} from "@transbordo/lib/vasilhameComposicao";
import {
  upsertFiltracaoForVasilhame,
  syncFiltracaoFromVasilhame
} from "@transbordo/lib/filtracao";
import {
  pickChangedVasilhameFields,
  resolveVasilhameData
} from "@transbordo/lib/vasilhameData";
import { calcInclusiveCalendarDays } from "@/i18n/formatters";
import {
  syncEstoqueSaldos,
  resolveEstoqueIdsFromVasilhame,
  isVasilhameExpedido,
  isVasilhameLinkedToEstoque,
  findTransbordosForVasilhame,
  isEstoqueEmbalado,
  getEstoqueUnidadeEntrada,
  isUnidadeVolumeEntrada,
  normalizeUnidadeEntrada,
  resolveVolumeVasilhameParaBaixa
} from "@transbordo/lib/estoqueSaldo";
import { litrosToGal } from "@transbordo/lib/conversao";
import {
  healLinkedLotes,
  syncSaidaLoteDoVasilhame,
  syncSaidaPlacaDoVasilhame,
  syncSaidaVolumeDoVasilhame
} from "@transbordo/lib/cascadeEntradaUpdate";
import {
  healTransbordoDensidadeMassaPatch,
  healVasilhameDensidadeMassaPatch,
  resolveDensidadeVasilhame
} from "@transbordo/lib/densidadeOperacional";
import {
  isDestinoEmbalagemUnitaria,
  isVasilhameLegadoEmbalado,
  getQuantidadeEmbalagensFromVasilhame,
  getVolumePorEmbalagemFromVasilhame,
  buildPlacaEmbalagens
} from "@transbordo/lib/tiposEmbalagem";
import {
  consolidateUnitarioVasilhamesDuplicados,
  splitConsolidatedUnitarioVasilhames
} from "@transbordo/lib/transbordoEmbalado";
import NumberInputBr from "@transbordo/components/NumberInputBr";
import PrintContainerLabelDialog from "@industrializacao/components/vasilhames/PrintContainerLabelDialog";
import {
  labelRequiresManualVolume,
  stripAggregatedQtyPrefix,
  suggestLabelVolumePlaceholder
} from "@industrializacao/lib/packagingTypes";
import { resolveProdutoPublicToken } from "@transbordo/lib/ensureProdutoPublicToken";
import {
  collectConvencionalItemsForVasilhame,
  buildVasilhameYardRestorePatch,
  resolveVasilhameExpedidoDisplay
} from "@transbordo/lib/vasilhamePatio";
import { reconcileVasilhamesFromEntradas } from "@transbordo/lib/syncVasilhamesFromEntrada";
import {
  reconcileEntradasComVasilhames,
  reconcileOrigemVasilhameTransbordo
} from "@transbordo/lib/vasilhameOrigemTransbordo";
import { relinkSaidasVasilhameIds } from "@transbordo/lib/vasilhameSaidaLink";
import { relinkReservasVasilhamesTransbordo } from "@painel/lib/vasilhameReservas";
import {
  healNomesProdutoVasilhameTransbordo,
  resolveNomeProdutoVasilhame,
  vasilhameVeioDeTransbordoConvencional,
  withNomeProdutoVasilhame
} from "@transbordo/lib/produtoNomeVasilhame";
function presentVasilhameTela(row) {
  return withNomeProdutoVasilhame(normalizeVasilhameLote(row));
}
function presentVasilhamesTela(rows) {
  return (rows || []).map(presentVasilhameTela);
}
function nomeProdutoAoSalvarVasilhame(vasilhame, payload) {
  const nomeAtual = String(
    payload?.produto_nome ?? vasilhame?.produto_nome ?? ""
  ).trim();
  if (!vasilhameVeioDeTransbordoConvencional(vasilhame)) return nomeAtual;
  return resolveNomeProdutoVasilhame({
    produto_codigo: payload?.produto_codigo ?? vasilhame?.produto_codigo,
    produto_nome: nomeAtual
  }) || nomeAtual;
}
async function relinkVasilhameRefs(replacements) {
  await relinkSaidasVasilhameIds(replacements);
  await relinkReservasVasilhamesTransbordo(replacements);
}
const HEAL_CONCURRENCY = 3;
function isStatementTimeout(err) {
  return /statement timeout/i.test(String(err?.message || ""));
}
async function updateVasilhameRow(id, patch) {
  try {
    return await entities.vasilhames.update(id, patch);
  } catch (err) {
    if (!isStatementTimeout(err)) throw err;
    await new Promise((resolve) => setTimeout(resolve, 700));
    return await entities.vasilhames.update(id, patch);
  }
}
async function mapInChunks(items, size, fn) {
  const results = [];
  for (let i = 0; i < items.length; i += size) {
    const chunk = items.slice(i, i + size);
    results.push(...await Promise.all(chunk.map(fn)));
  }
  return results;
}
function clienteKeyOf(vasilhame) {
  return String(
    vasilhame?.cliente_id || (vasilhame?.cliente_nome || "").trim().toLowerCase() || ""
  );
}
function labelUnidadeEntrada(unidade) {
  const u = normalizeUnidadeEntrada(unidade);
  if (u === "l") return "L";
  if (u === "gal") return "gal";
  if (u === "kg") return "kg";
  if (u === "lb") return "lb";
  return String(unidade || "").trim() || "";
}
function resolveVasilhameMedida(vasilhame, transbordos = [], estoqueById = null) {
  const composicao = Array.isArray(vasilhame?.composicao) ? vasilhame.composicao : [];
  if (estoqueById) {
    for (const c of composicao) {
      const est = estoqueById.get(c.estoque_id) || estoqueById.get(c.entrada_id);
      if (!est) continue;
      return {
        embalado: isEstoqueEmbalado(est),
        unidade: getEstoqueUnidadeEntrada(est)
      };
    }
  }
  const related = findTransbordosForVasilhame(vasilhame, transbordos);
  for (const t of related) {
    for (const o of t.origens || []) {
      if (o.tipo_origem === "embalado" || o.embalado) {
        const est = estoqueById?.get(o.entrada_id);
        const umEstoque = est ? getEstoqueUnidadeEntrada(est) : "";
        return {
          embalado: true,
          unidade: normalizeUnidadeEntrada(umEstoque) === "gal" ? umEstoque : o.unidade_medida || "kg"
        };
      }
      if (o.entrada_id && (!o.tipo_origem || o.tipo_origem === "entrada" || o.tipo_origem === "estoque")) {
        const est = estoqueById?.get(o.entrada_id);
        if (est) {
          return {
            embalado: isEstoqueEmbalado(est),
            unidade: getEstoqueUnidadeEntrada(est)
          };
        }
        return {
          embalado: false,
          unidade: o.unidade_medida || "L"
        };
      }
    }
  }
  if (isDestinoEmbalagemUnitaria(vasilhame?.tipo) || isVasilhameLegadoEmbalado(vasilhame?.tipo)) {
    return { embalado: true, unidade: "kg" };
  }
  return { embalado: false, unidade: "L" };
}
function renderVolumeQuantidadeCells(vasilhame, medida, transbordos = [], { produtos = [], entradas = [] } = {}) {
  const densOperacional = resolveDensidadeVasilhame({
    vasilhame,
    produtos,
    entradas,
    transbordos
  });
  const metrics = resolveVasilhameDisplayMetrics(vasilhame, {
    transbordos,
    densidade: densOperacional || vasilhame?.densidade
  });
  const dens = densOperacional || metrics.densidade || vasilhame?.densidade;
  const vDisplay = {
    ...vasilhame,
    volume: metrics.volume,
    peso_liquido: metrics.massa
  };
  const fracionadoBadge = resolveFracionadoFromTransbordos(
    vasilhame,
    transbordos
  ) ? /* @__PURE__ */ jsx("span", { className: "ml-2 inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-primary/10 text-blue-800", children: "Fracionado" }) : null;
  const umLabel = labelUnidadeEntrada(medida.unidade);
  const isEmbalado = Boolean(medida.embalado);
  const umIsVolume = isUnidadeVolumeEntrada(medida.unidade);
  const densidade = dens;
  if (isEmbalado && !umIsVolume) {
    const volL = Number(vDisplay.volume) || 0;
    const densN = parseDensidade(densidade);
    const massKg = densN > 0 && volL > 0 ? massaKgFromLitrosOperacionais(
      volL,
      densN,
      Number(vDisplay.peso_liquido) || 0
    ) : Number(vDisplay.peso_liquido) > 0 ? Number(vDisplay.peso_liquido) : 0;
    const volTxt = volL > 0 ? `${formatVolume(volL, { empty: "-" })} L` : (() => {
      const fromMass = resolveVolumeMassaOperacional({
        massa: massKg,
        densidade
      }).volume;
      return fromMass > 0 ? `${formatVolume(fromMass, { empty: "-" })} L` : "-";
    })();
    const qtdTxt = massKg > 0 ? `${formatMass(massKg, { empty: "-" })}${umLabel ? ` ${umLabel}` : ""}` : "-";
    return {
      volume: /* @__PURE__ */ jsx("span", { className: "whitespace-nowrap", children: volTxt }),
      quantidade: /* @__PURE__ */ jsxs("span", { className: "inline-flex items-center whitespace-nowrap", children: [
        qtdTxt,
        fracionadoBadge
      ] })
    };
  }
  if (isEmbalado && umIsVolume) {
    const qtdVol = Number(vDisplay.volume) || 0;
    const resolved2 = resolveVolumeMassaOperacional({
      volume: qtdVol,
      densidade
    });
    const emGal = normalizeUnidadeEntrada(medida.unidade) === "gal";
    const volTxt = qtdVol > 0 ? `${formatVolume(qtdVol, { empty: "-" })} L` : "-";
    const qtdTxt = emGal ? qtdVol > 0 ? `${formatVolume(litrosToGal(qtdVol), { empty: "-" })} gal` : "-" : parseDensidade(densidade) > 0 && resolved2.massa > 0 ? `${formatMass(resolved2.massa, { empty: "-" })} kg` : volTxt;
    return {
      volume: /* @__PURE__ */ jsxs("span", { className: "inline-flex items-center whitespace-nowrap", children: [
        volTxt,
        fracionadoBadge
      ] }),
      quantidade: /* @__PURE__ */ jsx("span", { className: "whitespace-nowrap", children: qtdTxt })
    };
  }
  const resolved = resolveVolumeMassaOperacional({
    volume: Number(vDisplay.volume) || 0,
    massa: parseDensidade(densidade) > 0 ? 0 : Number(vDisplay.peso_liquido) || 0,
    densidade
  });
  return {
    volume: /* @__PURE__ */ jsxs("span", { className: "inline-flex items-center whitespace-nowrap", children: [
      resolved.volume > 0 ? `${formatVolume(resolved.volume, { empty: "-" })} L` : "-",
      fracionadoBadge
    ] }),
    quantidade: /* @__PURE__ */ jsx("span", { className: "whitespace-nowrap", children: resolved.massa > 0 ? `${formatMass(resolved.massa, { empty: "-" })} kg` : "-" })
  };
}
function Vasilhames() {
  const [vasilhames, setVasilhames] = useState([]);
  const [produtos, setProdutos] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [search, setSearch] = useState("");
  const [clienteFilter, setClienteFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingVasilhame, setEditingVasilhame] = useState(null);
  const [readOnly, setReadOnly] = useState(false);
  const [viewVasilhame, setViewVasilhame] = useState(null);
  const [viewOpen, setViewOpen] = useState(false);
  const [saidaVasilhame, setSaidaVasilhame] = useState(null);
  const [saidaData, setSaidaData] = useState("");
  const [saidaQtdEmbalagens, setSaidaQtdEmbalagens] = useState("");
  const [saidaError, setSaidaError] = useState("");
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [page, setPage] = useState(1);
  const loadSeqRef = useRef(0);
  const debouncedSearch = useDebouncedValue(search);
  const [labelVasilhame, setLabelVasilhame] = useState(null);
  const [transbordos, setTransbordos] = useState([]);
  const [estoqueById, setEstoqueById] = useState(() => /* @__PURE__ */ new Map());
  const [saidas, setSaidas] = useState([]);
  const [bloqueiosAtivos, setBloqueiosAtivos] = useState(() => peekBloqueiosAtivos() || []);
  const bloqueiosIndex = useMemo(
    () => indexBloqueiosAtivos(bloqueiosAtivos),
    [bloqueiosAtivos]
  );
  useEffect(() => {
    let active = true;
    const refresh = (force = false) => {
      listBloqueiosAtivos({ force }).then((rows) => {
        if (active) setBloqueiosAtivos(rows || []);
      }).catch(() => {
      });
    };
    refresh(false);
    const onChanged = () => refresh(true);
    window.addEventListener(BLOQUEIOS_CHANGED_EVENT, onChanged);
    return () => {
      active = false;
      window.removeEventListener(BLOQUEIOS_CHANGED_EVENT, onChanged);
    };
  }, []);
  const { user } = useAuth();
  const { toast } = useToast();
  const [selectedIds, setSelectedIds] = useState(() => /* @__PURE__ */ new Set());
  const saidaItemsByVasilhame = useMemo(() => {
    const map = /* @__PURE__ */ new Map();
    for (const saida of saidas) {
      for (const item of saida.itens || []) {
        if (item?.tipo !== "convencional" || !item.vasilhame_id) continue;
        const list = map.get(item.vasilhame_id) || [];
        list.push({ saida, item });
        map.set(item.vasilhame_id, list);
      }
    }
    return map;
  }, [saidas]);
  const loteDatasEdicao = useMemo(
    () => editingVasilhame ? resolveVasilhameLoteDatas(editingVasilhame, estoqueById, { transbordos }) : null,
    [editingVasilhame, estoqueById, transbordos]
  );
  const loteDatasEtiqueta = useMemo(
    () => labelVasilhame ? resolveVasilhameLoteDatas(labelVasilhame, estoqueById, { transbordos }) : null,
    [labelVasilhame, estoqueById, transbordos]
  );
  const [estoqueFilterItem, setEstoqueFilterItem] = useState(null);
  const location = useLocation();
  const navigate = useNavigate();
  const estoqueFilterId = location.state?.estoqueId || null;
  const estoqueFilterCodigo = location.state?.estoqueCodigo || null;
  const clearEstoqueFilter = () => {
    setEstoqueFilterItem(null);
    navigate(location.pathname, { replace: true, state: {} });
  };
  useEffect(() => {
    if (!estoqueFilterId) {
      setEstoqueFilterItem(null);
      return;
    }
    setStatusFilter("No P\xE1tio");
    let cancelled = false;
    entities.estoque.list().then((list) => {
      if (cancelled) return;
      setEstoqueFilterItem(
        (list || []).find((e) => e.id === estoqueFilterId) || {
          id: estoqueFilterId
        }
      );
    }).catch(() => {
      if (!cancelled) setEstoqueFilterItem({ id: estoqueFilterId });
    });
    return () => {
      cancelled = true;
    };
  }, [estoqueFilterId]);
  const loadData = async ({ silent = false } = {}) => {
    const seq = ++loadSeqRef.current;
    const isStale = () => seq !== loadSeqRef.current;
    await withScreenLoadPerf("vasilhames", async () => {
      if (!silent) setLoading(true);
      try {
        const [ents, workspace, prods, cliens] = await Promise.all([
          entities.entradas.list(void 0, { skipTankHydration: true }).catch((err) => {
            console.warn("[Transbordo] Falha ao carregar entradas:", err);
            return [];
          }),
          loadTransbordoWorkspaceLists({ force: silent }),
          listProdutos({ modulo: "ARMAZENAGEM" }).catch((err) => {
            console.warn("[Transbordo] Falha ao carregar produtos:", err);
            return [];
          }),
          entities.clientes.list().catch((err) => {
            console.warn("[Transbordo] Falha ao carregar clientes:", err);
            return [];
          })
        ]);
        if (isStale()) return;
        paintRaw(workspace, prods, cliens);
        if (!silent) setLoading(false);
        void runBackgroundSync({ seq, isStale, workspace, prods, cliens, ents });
      } catch (err) {
        console.error("[Transbordo] Falha ao carregar vasilhames:", err);
        if (isStale()) return;
        if (!silent) setVasilhames([]);
        if (!silent) setLoading(false);
      }
    });
  };
  const paintRaw = (workspace, prods, cliens) => {
    setSaidas(workspace.saidas || []);
    setTransbordos(workspace.transbordos || []);
    setEstoqueById(
      new Map((workspace.estoque || []).filter((e) => e?.id).map((e) => [e.id, e]))
    );
    setVasilhames(presentVasilhamesTela(workspace.vasilhames));
    setProdutos(prods);
    setClientes(cliens);
  };
  const runBackgroundSync = async ({ seq, isStale, workspace, prods, cliens, ents }) => {
    if (isStale()) return;
    setSyncing(true);
    let wroteSomething = false;
    try {
      let { vasilhames: vas, transbordos: trans, estoque: ests, saidas: saidasList } = workspace;
      try {
        const preview = await previewUnifiedVasilhames(vas);
        if (preview.deletedIds.length > 0 && !isStale()) {
          setVasilhames(presentVasilhamesTela(preview.kept));
        }
        const unified = await unifyDuplicateVasilhames(vas, entities, {
          beforeDelete: relinkVasilhameRefs
        });
        if (unified.failedDeletes?.length && !isStale()) {
          const first = unified.failedDeletes[0];
          toast({
            title: `N\xE3o foi poss\xEDvel unificar o tanque ${first.placa}`,
            description: first.message.replace(/^\[[^\]]+\]\s*/, ""),
            variant: "destructive"
          });
        }
        if (unified.deletedIds.length > 0) {
          wroteSomething = true;
          invalidateTransbordoWorkspaceCache();
          vas = unified.kept;
          if (!isStale()) setVasilhames(presentVasilhamesTela(vas));
        }
      } catch (err) {
        console.error("[Transbordo] Falha ao unificar tanques duplicados:", err);
      }
      if (isStale()) return;
      if (!Vasilhames._unitConsolidationRan) {
        Vasilhames._unitConsolidationRan = true;
        try {
          const splitRes = await splitConsolidatedUnitarioVasilhames(vas, trans);
          const consolidated = await consolidateUnitarioVasilhamesDuplicados();
          if (splitRes?.updated > 0 || splitRes?.created > 0 || consolidated?.mergedGroups > 0 || consolidated?.deleted > 0) {
            wroteSomething = true;
            const fresh = await loadTransbordoWorkspaceLists({ force: true });
            vas = fresh.vasilhames;
            trans = fresh.transbordos;
            ests = fresh.estoque;
            saidasList = fresh.saidas;
            if (!isStale()) paintRaw(fresh, prods, cliens);
          }
        } catch (consErr) {
          console.warn("[Vasilhames] Consolida\xE7\xE3o unit\xE1ria:", consErr);
        }
      }
      if (isStale()) return;
      let vasilhameRows = vas;
      let estoqueRows = ests;
      try {
        const healed = await reconcileVasilhamesFromEntradas({
          entradas: ents,
          estoque: ests,
          vasilhames: vas,
          produtos: prods
        });
        if (healed.changed) {
          wroteSomething = true;
          vasilhameRows = healed.vasilhames;
          estoqueRows = healed.estoque;
        }
      } catch (err) {
        console.error("[Transbordo] Falha ao registrar vasilhames da entrada:", err);
      }
      const volumes = applyDeclaredVolumeDecimals({
        estoque: estoqueRows,
        entradas: ents,
        transbordos: trans,
        vasilhames: vasilhameRows
      });
      if (!isStale()) {
        await persistDeclaredVolumeDecimals(volumes);
      }
      if (isStale()) return;
      let transbordosAlinhados = volumes.transbordos || [];
      try {
        const densCtxOp = {
          produtos: prods,
          entradas: [...volumes.estoque || [], ...ents || []]
        };
        const densUpdates = [];
        const nextTrans = [];
        for (const t of transbordosAlinhados) {
          const patch = healTransbordoDensidadeMassaPatch(t, densCtxOp);
          if (!patch) {
            nextTrans.push(t);
            continue;
          }
          densUpdates.push({ id: t.id, ...patch });
          nextTrans.push({ ...t, ...patch });
        }
        if (densUpdates.length > 0 && !isStale()) {
          await entities.transbordos.bulkUpdate(densUpdates);
          wroteSomething = true;
        }
        transbordosAlinhados = nextTrans;
      } catch (densErr) {
        console.error(
          "[Transbordo] Falha ao alinhar densidade/massa dos OPs:",
          densErr
        );
      }
      const vasById = new Map(
        (volumes.vasilhames || []).filter((v) => v?.id).map((v) => [v.id, v])
      );
      const produtoFiltrado = new Set(
        (prods || []).filter((p) => p.filtrado).map((p) => p.id)
      );
      const healVasilhame = async (raw) => {
        const source = vasById.get(raw.id) || raw;
        if (isStale()) return normalizeVasilhameLote(source);
        const patchDestinos = repairVolumeFromDestinosPatch(
          source,
          transbordosAlinhados
        );
        const patchPlaca = collapsedPlacaHealPatch(source, transbordosAlinhados);
        const patchKgL = repairEmbaladoKgStoredAsLitersPatch(
          source,
          transbordosAlinhados
        );
        const afterStructural = {
          ...source,
          ...patchDestinos || {},
          ...patchPlaca || {},
          ...patchKgL || {}
        };
        const densCtx = {
          produtos: prods,
          entradas: [...volumes.estoque || [], ...ents || []],
          transbordos: transbordosAlinhados
        };
        const patchEntradaDens = healVasilhameDensidadeMassaPatch(
          afterStructural,
          densCtx
        );
        const afterDens = {
          ...afterStructural,
          ...patchEntradaDens || {}
        };
        const patchKgDens = repairComposicaoKgFromDensidadePatch(afterDens);
        const patch = patchDestinos || patchPlaca || patchKgL || patchEntradaDens || patchKgDens ? {
          ...patchDestinos || {},
          ...patchPlaca || {},
          ...patchKgL || {},
          ...patchEntradaDens || {},
          ...patchKgDens || {}
        } : null;
        if (!patch) return normalizeVasilhameLote(source);
        try {
          const updated = await entities.vasilhames.update(raw.id, patch);
          wroteSomething = true;
          const row = normalizeVasilhameLote({
            ...source,
            ...updated || {},
            ...patch
          });
          if (produtoFiltrado.has(row.produto_id) && !isStale()) {
            await upsertFiltracaoForVasilhame(entities, row, {
              codigo: row.codigo,
              transbordo_id: row.transbordo_id
            });
          }
          return row;
        } catch (err) {
          console.error("[Transbordo] Falha ao restaurar composi\xE7\xE3o do vasilhame:", err);
          return normalizeVasilhameLote(source);
        }
      };
      const list = await mapInChunks(vas || [], HEAL_CONCURRENCY, healVasilhame);
      if (isStale()) return;
      let aligned = list;
      let alignedTransbordos = transbordosAlinhados;
      try {
        const healed = await healLinkedLotes({
          estoqueRows: volumes.estoque,
          transbordos: transbordosAlinhados,
          vasilhames: list,
          saidas: saidasList
        });
        aligned = (healed.vasilhames || list).map(
          (row) => normalizeVasilhameLote(row)
        );
        alignedTransbordos = healed.transbordos || transbordosAlinhados;
      } catch (err) {
        console.error("[Transbordo] Falha ao alinhar lote dos vasilhames:", err);
      }
      const alignFracionado = async (row) => {
        if (isStale()) return row;
        const noPatio2 = (row.tipo || "Vasilhame") === "Vasilhame" && (row.status || "No P\xE1tio") === "No P\xE1tio" && !row.data_saida;
        const fracionado = noPatio2 ? resolveFracionadoFromTransbordos(row, alignedTransbordos) : !!row.fracionado;
        if (!noPatio2 || Boolean(row.fracionado) === fracionado) return row;
        const next = { ...row, fracionado };
        try {
          await entities.vasilhames.update(row.id, { fracionado });
          wroteSomething = true;
          if (!fracionado && produtoFiltrado.has(next.produto_id)) {
            await upsertFiltracaoForVasilhame(entities, next, {
              codigo: next.codigo,
              transbordo_id: next.transbordo_id
            });
          }
        } catch (err) {
          console.error("[Transbordo] Falha ao alinhar fracionado do vasilhame:", err);
        }
        return next;
      };
      const withFracionado = await mapInChunks(
        aligned,
        HEAL_CONCURRENCY,
        alignFracionado
      );
      let patioAligned = withFracionado;
      if (!isStale()) {
        try {
          const healNumeroOp = async (row) => {
            if (isStale()) return row;
            const patch = healMissingNumeroOpPatch(row, alignedTransbordos);
            if (!patch) return row;
            try {
              const updated = await entities.vasilhames.update(row.id, patch);
              wroteSomething = true;
              return normalizeVasilhameLote({
                ...row,
                ...updated || {},
                ...patch,
                codigo: patch.numero_op
              });
            } catch (err) {
              console.error("[Transbordo] Falha ao restaurar ID do vasilhame:", err);
              return row;
            }
          };
          patioAligned = await mapInChunks(
            withFracionado,
            HEAL_CONCURRENCY,
            healNumeroOp
          );
          const unified = await unifyDuplicateVasilhames(patioAligned, entities, {
            beforeDelete: relinkVasilhameRefs
          });
          if (unified?.deletedIds?.length) {
            wroteSomething = true;
            patioAligned = unified.kept || patioAligned;
          } else if (unified?.kept?.length) {
            patioAligned = unified.kept;
          }
        } catch (err) {
          console.error("[Transbordo] Falha ao unificar vasilhames duplicados:", err);
        }
      }
      let saidasAlinhadas = saidasList || [];
      if (!isStale()) {
        try {
          const volHealed = await healSaidaVolumesFromVasilhames({
            saidas: saidasAlinhadas,
            vasilhames: patioAligned,
            transbordos: alignedTransbordos,
            entitiesApi: entities
          });
          saidasAlinhadas = volHealed.saidas || saidasAlinhadas;
        } catch (err) {
          console.error("[Transbordo] Falha ao alinhar volume das sa\xEDdas:", err);
        }
      }
      if (!isStale()) {
        try {
          const recovered = await reconcileEntradasComVasilhames({
            entradas: ents,
            vasilhames: patioAligned,
            entities
          });
          const origemHeal = await reconcileOrigemVasilhameTransbordo({
            vasilhames: patioAligned,
            transbordos: alignedTransbordos,
            entradas: recovered.entradas || ents,
            estoque: volumes.estoque,
            entities
          });
          if (origemHeal.changed) {
            wroteSomething = true;
            patioAligned = origemHeal.vasilhames.map(
              (row) => normalizeVasilhameLote(row)
            );
          }
        } catch (err) {
          console.error(
            "[Transbordo] Falha ao corrigir tanque de origem do transbordo:",
            err
          );
        }
      }
      if (!isStale()) {
        try {
          const nomeHeal = await healNomesProdutoVasilhameTransbordo(
            patioAligned,
            entities,
            { concurrency: HEAL_CONCURRENCY }
          );
          if (nomeHeal.changed) wroteSomething = true;
          patioAligned = nomeHeal.vasilhames.map(
            (row) => normalizeVasilhameLote(row)
          );
        } catch (err) {
          console.error(
            "[Transbordo] Falha ao gravar o nome comercial dos vasilhames:",
            err
          );
          patioAligned = presentVasilhamesTela(patioAligned);
        }
      }
      if (isStale()) return;
      if (wroteSomething) invalidateTransbordoWorkspaceCache();
      setEstoqueById(
        new Map((volumes.estoque || []).filter((e) => e?.id).map((e) => [e.id, e]))
      );
      setTransbordos(alignedTransbordos);
      setVasilhames(presentVasilhamesTela(patioAligned));
      setSaidas(saidasAlinhadas);
    } catch (err) {
      console.error("[Transbordo] Falha na sincroniza\xE7\xE3o de vasilhames:", err);
    } finally {
      if (seq === loadSeqRef.current) setSyncing(false);
    }
  };
  useEffect(() => {
    loadData();
    return () => {
      loadSeqRef.current += 1;
    };
  }, []);
  const filtered = useMemo(() => {
    const q = normalizeSearchKey(debouncedSearch);
    return vasilhames.filter((v) => {
      if ((v.tipo || "") === "Tankagem") return false;
      if (estoqueFilterId) {
        if (!estoqueFilterItem) return false;
        if (isVasilhameExpedido(v)) return false;
        if (!isVasilhameLinkedToEstoque(v, estoqueFilterItem, {
          transbordos,
          vasilhames
        })) {
          return false;
        }
      }
      const matchSearch = !q || matchesSearchText(resolveVasilhameNumeroOp(v, transbordos) || v.codigo, q) || matchesSearchText(v.placa, q) || matchesSearchText(v.barril, q) || matchesSearchText(v.produto_codigo, q) || matchesSearchText(v.produto_nome, q) || matchesSearchText(withNomeProdutoVasilhame(v)?.produto_nome, q) || matchesSearchText(v.cliente_nome, q) || matchesSearchText(v.lote, q);
      const matchCliente = !clienteFilter || clienteFilter === "Todos os clientes" || v.cliente_nome === clienteFilter;
      const matchStatus = !statusFilter || statusFilter === "Todos" || (v.status || "No P\xE1tio") === statusFilter;
      return matchSearch && matchCliente && matchStatus;
    });
  }, [
    vasilhames,
    transbordos,
    debouncedSearch,
    clienteFilter,
    statusFilter,
    estoqueFilterId,
    estoqueFilterItem
  ]);
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, clienteFilter, statusFilter, estoqueFilterId]);
  const pagedRows = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filtered.length / DEFAULT_PAGE_SIZE));
    const current = Math.min(page, totalPages);
    const start = (current - 1) * DEFAULT_PAGE_SIZE;
    return filtered.slice(start, start + DEFAULT_PAGE_SIZE);
  }, [filtered, page]);
  const formatDate = (d) => {
    if (!d) return "-";
    const raw = String(d);
    const date = raw.includes("T") ? new Date(raw) : /* @__PURE__ */ new Date(`${raw.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(date.getTime())) return "-";
    return date.toLocaleDateString("pt-BR");
  };
  const handleEdit = (v) => {
    setEditingVasilhame(presentVasilhameTela(v));
    setReadOnly(false);
    setModalOpen(true);
  };
  const handleView = (v) => {
    setViewVasilhame(presentVasilhameTela(v));
    setViewOpen(true);
  };
  const handlePrintLabel = (v) => {
    if (!v?.id) return;
    setLabelVasilhame(presentVasilhameTela(v));
  };
  const labelResolved = useMemo(() => {
    if (!labelVasilhame) return null;
    const linkedItems = saidaItemsByVasilhame.get(labelVasilhame.id) || [];
    const base = resolveVasilhameExpedidoDisplay(labelVasilhame, {
      linkedItems,
      transbordos
    });
    const operacional = resolveVasilhameOperacionalPar(base, {
      transbordos,
      densidade: base?.densidade
    });
    let volume = roundVolume(operacional.volume || 0);
    let peso = roundMass(operacional.massa || 0);
    if (volume <= 0) {
      volume = roundVolume(resolveVolumeVasilhameParaBaixa(base, transbordos) || 0);
    }
    if (volume <= 0 || peso <= 0) {
      const patch = buildVasilhameYardRestorePatch(base, {
        linkedItems,
        transbordos
      });
      if (patch) {
        if (volume <= 0 && Number(patch.volume) > 0) {
          volume = roundVolume(patch.volume);
        }
        if (peso <= 0 && Number(patch.peso_liquido) > 0) {
          peso = roundMass(patch.peso_liquido);
        }
      }
    }
    if (volume <= 0) {
      const fromComp = (base.composicao || []).reduce(
        (s, c) => s + (Number(c.quantidade_l) || 0),
        0
      );
      if (fromComp > 0) volume = roundVolume(fromComp);
    }
    if (peso <= 0 && volume > 0) {
      const dens = parseDensidade(base.densidade) || parseDensidade(operacional.densidade);
      if (dens > 0) peso = roundMass(volume * dens);
    }
    const tara = roundMass(base.tara || 0);
    return {
      ...base,
      volume,
      peso_liquido: peso,
      peso_bruto: peso > 0 ? roundMass(tara + peso) : base.peso_bruto
    };
  }, [labelVasilhame, saidaItemsByVasilhame, transbordos]);
  const labelUnitVolume = useMemo(() => {
    if (!labelResolved) return 0;
    const unitContainer = {
      type: labelResolved.tipo,
      tipo: labelResolved.tipo,
      container_number: labelResolved.placa,
      placa: labelResolved.placa
    };
    if (!labelRequiresManualVolume(unitContainer)) return 0;
    const fromVasilhame = getVolumePorEmbalagemFromVasilhame(labelResolved);
    if (fromVasilhame > 0) return Math.round(fromVasilhame);
    const fromType = suggestLabelVolumePlaceholder(labelResolved.tipo);
    if (fromType > 0) return Math.round(fromType);
    const fromPlate = suggestLabelVolumePlaceholder(
      stripAggregatedQtyPrefix(labelResolved.placa || "")
    );
    return fromPlate > 0 ? Math.round(fromPlate) : 0;
  }, [labelResolved]);
  const labelInitialVolume = useMemo(() => {
    if (!labelResolved) return "";
    if (labelUnitVolume > 0) return labelUnitVolume;
    const tankVol = Number(labelResolved.volume) || 0;
    return tankVol > 0 ? Math.round(tankVol) : "";
  }, [labelResolved, labelUnitVolume]);
  const labelContainer = labelResolved ? {
    id: labelResolved.id,
    product: labelResolved.produto_nome || "\u2014",
    lot: loteExibidoDoVasilhame(labelResolved) || "\u2014",
    client: labelResolved.cliente_nome,
    op_number: labelResolved.codigo || "\u2014",
    container_number: labelResolved.placa || "",
    barril_number: labelResolved.barril || "",
    type: labelResolved.tipo || "",
    volume: labelResolved.volume,
    volume_por_embalagem: labelUnitVolume || getVolumePorEmbalagemFromVasilhame(labelResolved) || 0,
    tare: labelResolved.tara || 0,
    net_weight: labelResolved.peso_liquido,
    gross_weight: labelResolved.peso_bruto,
    created_date: labelResolved.created_at || labelResolved.created_date,
    composicao: labelResolved.composicao
  } : null;
  const labelDensity = (() => {
    if (!labelResolved) return void 0;
    const produto = (produtos || []).find(
      (p) => labelResolved.produto_id && String(p.id) === String(labelResolved.produto_id)
    ) || (produtos || []).find(
      (p) => p.codigo && labelResolved.produto_codigo && String(p.codigo) === String(labelResolved.produto_codigo)
    );
    const densProduto = parseDensidade(produto?.densidade);
    if (produto?.densidade_tabelada && densProduto > 0) return densProduto;
    const dens = parseDensidade(labelResolved.densidade);
    if (dens > 0) return dens;
    if (densProduto > 0) return densProduto;
    const vol = Number(labelResolved.volume) || 0;
    const net = Number(labelResolved.peso_liquido) || 0;
    if (vol > 0 && net > 0) return net / vol;
    return void 0;
  })();
  const syncEstoqueFromVasilhame = async (vasilhame) => {
    if (!vasilhame) return;
    try {
      const [transbordos2, estoqueList] = await Promise.all([
        entities.transbordos.list(),
        entities.estoque.list()
      ]);
      const ids = resolveEstoqueIdsFromVasilhame(
        vasilhame,
        transbordos2,
        estoqueList
      );
      if (ids.length > 0) {
        await syncEstoqueSaldos(ids);
      }
    } catch (err) {
      console.warn("[ChemFlow] Sync saldo ap\xF3s sa\xEDda de vasilhame:", err);
    }
  };
  const handleSave = async (data) => {
    const prevExpedido = editingVasilhame && ((editingVasilhame.status || "") === "Expedido" || editingVasilhame.data_saida != null && String(editingVasilhame.data_saida).trim() !== "");
    const nextExpedido = (data?.status || "") === "Expedido" || data?.data_saida != null && String(data.data_saida).trim() !== "";
    let saved = editingVasilhame;
    let volumeChanged = false;
    let densChanged = false;
    if (editingVasilhame) {
      loadSeqRef.current += 1;
      setSyncing(false);
      const {
        data_fabricacao: nextFabricacao,
        data_validade: nextValidade,
        lotes: _lotesForm,
        ...vasilhameData
      } = data;
      let payload = {
        ...vasilhameData,
        produto_nome: nomeProdutoAoSalvarVasilhame(editingVasilhame, vasilhameData)
      };
      const newLote = String(data?.lote ?? "").trim();
      const oldLote = String(editingVasilhame.lote || "").trim();
      const lotesEditados = Array.isArray(data?.lotes) ? data.lotes : [];
      const multiLote = lotesEditados.length > 1;
      let lotesRenamed = false;
      densChanged = Math.abs(
        parseDensidade(data?.densidade) - parseDensidade(editingVasilhame.densidade)
      ) > 1e-6;
      if (multiLote) {
        const nextComp = applyEditedLotesToComposicao(
          editingVasilhame.composicao,
          lotesEditados,
          data.densidade ?? editingVasilhame.densidade
        );
        const volumeFinal = roundVolume(
          nextComp.reduce((s, c) => s + (Number(c.quantidade_l) || 0), 0)
        );
        const dens = parseDensidade(data.densidade ?? editingVasilhame.densidade);
        const pesoLiq = dens > 0 ? roundMass(volumeFinal * dens) : roundMass(
          nextComp.reduce((s, c) => s + (Number(c.quantidade_kg) || 0), 0)
        );
        const taraFinal = roundMass(data.tara ?? editingVasilhame.tara ?? 0);
        lotesRenamed = lotesEditados.some(
          (l) => String(l.lote || "").trim() !== String(l.lote_original || "").trim()
        );
        const prevByLote = /* @__PURE__ */ new Map();
        for (const c of editingVasilhame.composicao || []) {
          const key = String(c.lote || "").trim();
          prevByLote.set(key, (prevByLote.get(key) || 0) + (Number(c.quantidade_l) || 0));
        }
        volumeChanged = lotesEditados.some(
          (l) => roundVolume(l.volume) !== roundVolume(prevByLote.get(String(l.lote_original || "").trim()) || 0)
        );
        payload = {
          ...payload,
          composicao: nextComp,
          lote: getDominantLote(nextComp) || newLote || null,
          volume: volumeFinal,
          peso_liquido: pesoLiq,
          peso_bruto: roundMass(taraFinal + pesoLiq)
        };
      }
      if (!multiLote && newLote !== oldLote) {
        const prevComp = Array.isArray(editingVasilhame.composicao) ? editingVasilhame.composicao : [];
        const uniqueLotes = new Set(
          prevComp.map((c) => String(c.lote || "").trim()).filter(Boolean)
        );
        const editedAt = (/* @__PURE__ */ new Date()).toISOString();
        const stampSingleLoteEdit = (c) => {
          const prevLote = String(c.lote || oldLote || "").trim() || null;
          const prevOriginal = String(c.lote_original || prevLote || "").trim() || null;
          const origEstId = c.origem_estoque_id || c.estoque_id || c.entrada_id || null;
          const prevHist = Array.isArray(c.lote_historico) ? c.lote_historico : [];
          return {
            ...c,
            lote: newLote,
            lote_original: prevOriginal,
            ...origEstId ? { origem_estoque_id: origEstId } : {},
            lote_manual: true,
            lote_historico: [
              ...prevHist,
              { de: prevLote, para: newLote, alterado_em: editedAt }
            ]
          };
        };
        let nextComp;
        if (prevComp.length === 0) {
          const vol = Number(data.volume ?? editingVasilhame.volume) || 0;
          const origemIds = resolveEstoqueIdsFromVasilhame(
            editingVasilhame,
            transbordos,
            [...estoqueById.values()]
          );
          const inferredEstoqueId = origemIds.length === 1 ? origemIds[0] : null;
          const resolvedEstId = editingVasilhame.composicao?.[0]?.origem_estoque_id || editingVasilhame.composicao?.[0]?.estoque_id || inferredEstoqueId;
          nextComp = newLote ? [
            {
              lote: newLote,
              lote_original: oldLote || newLote || null,
              lote_manual: true,
              lote_historico: [
                { de: oldLote || null, para: newLote, alterado_em: editedAt }
              ],
              quantidade_l: vol,
              quantidade_kg: Number(data.peso_liquido ?? editingVasilhame.peso_liquido) || 0,
              origem_estoque_id: resolvedEstId,
              estoque_id: resolvedEstId,
              entrada_id: editingVasilhame.composicao?.[0]?.entrada_id || resolvedEstId,
              transbordo_codigo: editingVasilhame.numero_op || editingVasilhame.codigo || null
            }
          ] : [];
        } else if (uniqueLotes.size <= 1) {
          nextComp = prevComp.map(stampSingleLoteEdit);
        } else {
          nextComp = prevComp.map((c) => {
            const cl = String(c.lote || "").trim();
            if (!oldLote || cl === oldLote) {
              return stampSingleLoteEdit(c);
            }
            return c;
          });
        }
        payload = { ...payload, lote: newLote || null, composicao: nextComp };
      }
      if (!multiLote) {
        volumeChanged = roundVolume(data.volume ?? 0) !== roundVolume(editingVasilhame.volume ?? 0);
      }
      if (!multiLote && volumeChanged) {
        payload = {
          ...payload,
          composicao: rescaleComposicaoToVolume(
            payload.composicao ?? editingVasilhame.composicao,
            data.volume,
            data.densidade ?? editingVasilhame.densidade
          )
        };
      }
      const datasAtuais = resolveVasilhameLoteDatas(editingVasilhame, estoqueById, {
        transbordos
      });
      const formFab = String(nextFabricacao || "").trim().slice(0, 10);
      const formVal = String(nextValidade || "").trim().slice(0, 10);
      const loteRenomeado = !multiLote && newLote !== oldLote || lotesRenamed;
      const datasPatch = {};
      if (loteRenomeado) {
        const fab = formFab || datasAtuais.data_fabricacao;
        const val = formVal || datasAtuais.data_validade;
        if (fab) datasPatch.data_fabricacao = fab;
        if (val) datasPatch.data_validade = val;
      } else {
        if (formFab !== datasAtuais.data_fabricacao) {
          datasPatch.data_fabricacao = formFab;
        }
        if (formVal !== datasAtuais.data_validade) {
          datasPatch.data_validade = formVal;
        }
      }
      if (Object.keys(datasPatch).length > 0) {
        const datasFallback = {
          quantidade_l: Number(data.volume ?? editingVasilhame.volume) || 0,
          quantidade_kg: Number(data.peso_liquido ?? editingVasilhame.peso_liquido) || 0,
          transbordo_codigo: editingVasilhame.numero_op || editingVasilhame.codigo || null
        };
        let nextComposicao = payload.composicao ?? editingVasilhame.composicao;
        const lotesAlvo = /* @__PURE__ */ new Set();
        if (multiLote) {
          for (const l of lotesEditados) {
            const key = String(l.lote || "").trim();
            if (key) lotesAlvo.add(key);
          }
        }
        const headerLote = newLote || oldLote;
        if (headerLote) lotesAlvo.add(headerLote);
        if (lotesAlvo.size === 0) lotesAlvo.add(headerLote || "");
        for (const loteKey of lotesAlvo) {
          nextComposicao = applyLoteDatasToComposicao(
            nextComposicao,
            loteKey,
            datasPatch,
            datasFallback
          );
        }
        payload = { ...payload, composicao: nextComposicao };
      }
      if (prevExpedido && !nextExpedido) {
        try {
          const [saidasList, trans] = await Promise.all([
            entities.saidas.list("-created_date"),
            entities.transbordos.list()
          ]);
          const linked = collectConvencionalItemsForVasilhame(
            saidasList,
            editingVasilhame.id
          );
          const restore = buildVasilhameYardRestorePatch(editingVasilhame, {
            linkedItems: linked,
            transbordos: trans
          });
          if (restore) {
            payload = {
              ...payload,
              ...restore,
              volume: Number(payload.volume) > 0 ? payload.volume : restore.volume,
              peso_liquido: Number(payload.peso_liquido) > 0 ? payload.peso_liquido : restore.peso_liquido,
              peso_bruto: Number(payload.peso_bruto) > 0 ? payload.peso_bruto : restore.peso_bruto,
              // Não deixa o restore apagar o lote/composição recém-editados
              lote: payload.lote,
              ...payload.composicao ? { composicao: payload.composicao } : {}
            };
          }
        } catch (restoreErr) {
          console.warn("[ChemFlow] Restore p\xE1tio (edit):", restoreErr);
        }
      }
      const patch = pickChangedVasilhameFields(editingVasilhame, payload);
      if (Object.keys(patch).length === 0) {
        setModalOpen(false);
        setEditingVasilhame(null);
        return;
      }
      let updatedRow = null;
      try {
        updatedRow = await updateVasilhameRow(editingVasilhame.id, patch);
      } catch (err) {
        const msg = String(err?.message || "");
        if (/observacao/i.test(msg) && !isStatementTimeout(err)) {
          throw new Error(
            "Execute o script 045_t_vasilhames_observacao.sql no SQL Editor do Supabase para gravar a observa\xE7\xE3o."
          );
        }
        throw err;
      }
      saved = normalizeVasilhameLote({
        ...editingVasilhame,
        ...patch,
        ...updatedRow || {}
      });
      setVasilhames(
        (prev) => (prev || []).map(
          (item) => item.id === editingVasilhame.id ? saved : item
        )
      );
      setViewVasilhame(
        (prev) => prev?.id === editingVasilhame.id ? saved : prev
      );
      const produtoChanged = String(saved.produto_id || "") !== String(editingVasilhame.produto_id || "") || String(saved.produto_nome || "").trim() !== String(editingVasilhame.produto_nome || "").trim() || String(saved.produto_codigo || "").trim() !== String(editingVasilhame.produto_codigo || "").trim();
      const produtoNovoFiltrado = (produtos || []).some(
        (p) => p.filtrado && String(p.id) === String(saved.produto_id || "")
      );
      const identificacaoChanged = String(saved.placa || "").trim() !== String(editingVasilhame.placa || "").trim() || String(saved.barril || "").trim() !== String(editingVasilhame.barril || "").trim();
      if (multiLote) {
        const renomes = lotesEditados.filter(
          (l) => String(l.lote || "").trim() !== String(l.lote_original || "").trim()
        );
        for (const item of renomes) {
          try {
            await syncSaidaLoteDoVasilhame(
              editingVasilhame.id,
              String(item.lote_original || "").trim(),
              String(item.lote || "").trim(),
              { vasilhame: saved, force: false }
            );
          } catch (err) {
            console.error("[Transbordo] Falha ao atualizar lote nas sa\xEDdas:", err);
          }
        }
      } else if (newLote !== oldLote) {
        try {
          await syncSaidaLoteDoVasilhame(editingVasilhame.id, oldLote, newLote, {
            vasilhame: saved,
            force: true
          });
        } catch (err) {
          console.error("[Transbordo] Falha ao atualizar lote nas sa\xEDdas:", err);
        }
      }
      const pesoChanged = roundMass(saved.peso_liquido ?? 0) !== roundMass(editingVasilhame.peso_liquido ?? 0);
      const metricsChanged = volumeChanged || densChanged || pesoChanged;
      if (metricsChanged) {
        try {
          await syncSaidaVolumeDoVasilhame(editingVasilhame.id, saved, {
            transbordos,
            previousVolume: editingVasilhame.volume
          });
        } catch (err) {
          console.error(
            "[Transbordo] Falha ao atualizar volume/peso nas sa\xEDdas e checklist:",
            err
          );
        }
      }
      if (identificacaoChanged) {
        try {
          await syncSaidaPlacaDoVasilhame(editingVasilhame.id, saved);
        } catch (err) {
          console.error(
            "[Transbordo] Falha ao atualizar placa/barril nas sa\xEDdas e checklist:",
            err
          );
        }
      }
      const deixouDeSerFracionado = editingVasilhame.fracionado === true && saved.fracionado !== true;
      const deveCriarFiltracao = produtoNovoFiltrado && (produtoChanged || deixouDeSerFracionado);
      const espelhaFiltracao = produtoChanged || identificacaoChanged || volumeChanged || densChanged || newLote !== oldLote || lotesRenamed;
      if (saved.fracionado !== true && espelhaFiltracao) {
        try {
          const existentes = await entities.filtracoes.filter({
            vasilhame_id: editingVasilhame.id
          });
          if (existentes.length > 0) {
            await entities.filtracoes.update(
              existentes[0].id,
              syncFiltracaoFromVasilhame(saved)
            );
          } else if (deveCriarFiltracao) {
            await upsertFiltracaoForVasilhame(entities, saved, {
              codigo: saved.codigo,
              transbordo_id: saved.transbordo_id
            });
          }
        } catch (err) {
          console.error("[Transbordo] Falha ao atualizar filtra\xE7\xE3o do vasilhame:", err);
        }
      }
      if (multiLote && densChanged) volumeChanged = true;
    } else {
      return;
    }
    if (volumeChanged || prevExpedido !== nextExpedido || nextExpedido) {
      await syncEstoqueFromVasilhame(saved);
    }
    const structural = volumeChanged || prevExpedido !== nextExpedido || densChanged || String(saved?.lote || "") !== String(editingVasilhame?.lote || "") || String(saved?.placa || "") !== String(editingVasilhame?.placa || "") || String(saved?.produto_id || "") !== String(editingVasilhame?.produto_id || "");
    if (structural) {
      invalidateTransbordoWorkspaceCache();
    } else {
      patchTransbordoWorkspaceVasilhame(saved.id, saved);
    }
    setModalOpen(false);
    setEditingVasilhame(null);
  };
  const handleSaida = (v) => {
    setSaidaVasilhame(v);
    setSaidaData(v.data_saida || (/* @__PURE__ */ new Date()).toISOString().split("T")[0]);
    const qtd = getQuantidadeEmbalagensFromVasilhame(v);
    setSaidaQtdEmbalagens(qtd > 0 ? String(qtd) : "");
    setSaidaError("");
  };
  const handleSaidaSave = async () => {
    if (!saidaVasilhame) return;
    try {
      const reverting = saidaData == null || String(saidaData).trim() === "";
      let updatedVasilhame = { ...saidaVasilhame };
      if (reverting) {
        const [saidasList, trans] = await Promise.all([
          entities.saidas.list("-created_date"),
          entities.transbordos.list()
        ]);
        const linked = collectConvencionalItemsForVasilhame(
          saidasList,
          saidaVasilhame.id
        );
        const patch = buildVasilhameYardRestorePatch(saidaVasilhame, {
          linkedItems: linked,
          transbordos: trans
        }) || {
          status: "No P\xE1tio",
          data_saida: null
        };
        await entities.vasilhames.update(saidaVasilhame.id, patch);
        updatedVasilhame = { ...saidaVasilhame, ...patch };
        await syncEstoqueFromVasilhame(updatedVasilhame);
        await loadData({ silent: true });
        setSaidaVasilhame(null);
        setSaidaData("");
        setSaidaQtdEmbalagens("");
        setSaidaError("");
        return;
      }
      const isUnitario = isDestinoEmbalagemUnitaria(saidaVasilhame.tipo);
      const qtdAtual = getQuantidadeEmbalagensFromVasilhame(saidaVasilhame);
      const qtdSaida = Math.round(Number(saidaQtdEmbalagens) || 0);
      if (isUnitario) {
        if (qtdSaida <= 0) {
          setSaidaError("Informe a quantidade de embalagens da sa\xEDda.");
          return;
        }
        if (qtdAtual > 0 && qtdSaida > qtdAtual) {
          setSaidaError(
            `Quantidade m\xE1xima dispon\xEDvel: ${qtdAtual} embalagem(ns).`
          );
          return;
        }
        const volPorEmb = getVolumePorEmbalagemFromVasilhame(saidaVasilhame) || (qtdAtual > 0 ? roundVolume((saidaVasilhame.volume || 0) / qtdAtual) : 0);
        const dens = parseFloat(
          String(saidaVasilhame.densidade || "0").replace(",", ".")
        ) || 0;
        const restante = Math.max(0, (qtdAtual || qtdSaida) - qtdSaida);
        if (restante <= 0) {
          const patch = {
            data_saida: saidaData,
            status: "Expedido"
          };
          await entities.vasilhames.update(saidaVasilhame.id, patch);
          updatedVasilhame = { ...saidaVasilhame, ...patch };
        } else {
          const newVol = roundVolume(restante * volPorEmb);
          const newPeso = dens > 0 ? roundMass(newVol * dens) : roundMass(
            (saidaVasilhame.peso_liquido || 0) * restante / (qtdAtual || restante)
          );
          const tara = roundMass(saidaVasilhame.tara || 0);
          const patch = {
            data_saida: null,
            status: "No P\xE1tio",
            volume: newVol,
            peso_liquido: newPeso,
            peso_bruto: roundMass(tara + newPeso),
            placa: buildPlacaEmbalagens(restante, saidaVasilhame.tipo),
            composicao: (saidaVasilhame.composicao || []).map(
              (c, i) => i === 0 ? {
                ...c,
                quantidade_embalagens: restante,
                quantidade_l: newVol,
                quantidade_kg: newPeso,
                volume_por_embalagem: volPorEmb
              } : c
            )
          };
          await entities.vasilhames.update(saidaVasilhame.id, patch);
          updatedVasilhame = { ...saidaVasilhame, ...patch };
        }
      } else {
        const patch = {
          data_saida: saidaData,
          status: "Expedido"
        };
        await entities.vasilhames.update(saidaVasilhame.id, patch);
        updatedVasilhame = { ...saidaVasilhame, ...patch };
      }
      await syncEstoqueFromVasilhame(updatedVasilhame);
      await loadData({ silent: true });
      setSaidaVasilhame(null);
      setSaidaData("");
      setSaidaQtdEmbalagens("");
      setSaidaError("");
    } catch {
      setSaidaError("N\xE3o foi poss\xEDvel registrar a sa\xEDda. Tente novamente.");
    }
  };
  const selectedVasilhames = vasilhames.filter((v) => selectedIds.has(v.id));
  const selectedClienteKey = selectedVasilhames.length ? clienteKeyOf(selectedVasilhames[0]) : null;
  const toggleSelected = (v) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(v.id)) next.delete(v.id);
      else next.add(v.id);
      return next;
    });
  };
  const handleRelatorioFiscal = async () => {
    if (selectedVasilhames.length === 0) return;
    const resolved = selectedVasilhames.map(
      (v) => resolveVasilhameExpedidoDisplay(v, {
        linkedItems: saidaItemsByVasilhame.get(v.id) || [],
        transbordos
      })
    );
    try {
      const { generateRelatorioFiscalVasilhamesPDF } = await import("@transbordo/lib/pdfFiscal");
      generateRelatorioFiscalVasilhamesPDF(resolved, {
        responsavel: user?.nome || user?.full_name || ""
      });
    } catch (err) {
      console.error("[Transbordo] Falha ao gerar relat\xF3rio fiscal:", err);
      toast({
        title: "Erro ao gerar relat\xF3rio fiscal",
        description: "Tente novamente.",
        variant: "destructive"
      });
    }
  };
  const clienteFilterOptions = [{ id: "all", nome: "Todos os clientes" }, ...clientes];
  const statusFilterOptions = [
    { value: "Todos", label: "Todos" },
    { value: "No P\xE1tio", label: "No P\xE1tio" },
    { value: "Expedido", label: "Expedido" }
  ];
  const noPatio = useMemo(
    () => filtered.filter((v) => (v.status || "No P\xE1tio") === "No P\xE1tio"),
    [filtered]
  );
  const volumePatio = useMemo(
    () => noPatio.reduce((sum, v) => sum + (Number(v.volume) || 0), 0),
    [noPatio]
  );
  const estoqueEntradas = useMemo(() => [...estoqueById.values()], [estoqueById]);
  return /* @__PURE__ */ jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden gap-4", children: [
    /* @__PURE__ */ jsxs("div", { className: "shrink-0 space-y-4", children: [
      /* @__PURE__ */ jsxs("div", { className: "flex items-start justify-between gap-4 flex-wrap", children: [
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("h1", { className: "text-2xl font-bold text-foreground", children: "Vasilhames" }),
          /* @__PURE__ */ jsxs("p", { className: "text-sm text-muted-foreground mt-0.5", children: [
            vasilhames.length,
            " embalagem(ns)",
            syncing && /* @__PURE__ */ jsx(
              "span",
              {
                className: "ml-2 text-xs italic text-muted-foreground/80",
                role: "status",
                "aria-live": "polite",
                children: "sincronizando\u2026"
              }
            )
          ] })
        ] }),
        selectedVasilhames.length > 0 && /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-2", children: [
          /* @__PURE__ */ jsxs("span", { className: "text-xs text-muted-foreground", children: [
            selectedVasilhames.length,
            " selecionado(s)"
          ] }),
          /* @__PURE__ */ jsx(
            Button,
            {
              type: "button",
              variant: "ghost",
              size: "sm",
              onClick: () => setSelectedIds(/* @__PURE__ */ new Set()),
              children: "Limpar"
            }
          ),
          /* @__PURE__ */ jsxs(
            Button,
            {
              type: "button",
              size: "sm",
              className: "bg-primary hover:bg-primary/90",
              onClick: handleRelatorioFiscal,
              children: [
                /* @__PURE__ */ jsx(FileText, { className: "w-4 h-4 mr-1.5" }),
                "Relat\xF3rio Fiscal"
              ]
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-4 flex-wrap", children: [
        /* @__PURE__ */ jsxs("div", { className: "relative flex-1 min-w-[260px] max-w-md", children: [
          /* @__PURE__ */ jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }),
          /* @__PURE__ */ jsx(
            Input,
            {
              value: search,
              onChange: (e) => setSearch(e.target.value),
              placeholder: "Buscar c\xF3digo, produto, n\xBA placa, n\xBA barril, cliente...",
              className: "pl-10 bg-card"
            }
          )
        ] }),
        estoqueFilterId && /* @__PURE__ */ jsxs("div", { className: "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-primary/10 text-primary text-xs font-medium", children: [
          "Estoque ",
          estoqueFilterCodigo || estoqueFilterId,
          /* @__PURE__ */ jsx(
            "button",
            {
              type: "button",
              onClick: clearEstoqueFilter,
              className: "hover:text-primary/80",
              title: "Limpar filtro de estoque",
              "aria-label": "Limpar filtro de estoque",
              children: /* @__PURE__ */ jsx(X, { className: "w-3.5 h-3.5" })
            }
          )
        ] }),
        /* @__PURE__ */ jsx("div", { className: "w-48", children: /* @__PURE__ */ jsx(
          SearchableSelect,
          {
            value: statusFilter,
            onChange: (label) => setStatusFilter(label),
            options: statusFilterOptions,
            getOptionLabel: (o) => o.label,
            getOptionValue: (o) => o.value,
            placeholder: "Todos"
          }
        ) }),
        /* @__PURE__ */ jsx("div", { className: "w-56", children: /* @__PURE__ */ jsx(
          SearchableSelect,
          {
            value: clienteFilter,
            onChange: (label) => setClienteFilter(label),
            options: clienteFilterOptions,
            getOptionLabel: (c) => c.nome,
            getOptionValue: (c) => c.id,
            placeholder: "Todos os clientes"
          }
        ) })
      ] })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm flex flex-col flex-1 min-h-0 overflow-hidden", children: [
      /* @__PURE__ */ jsx("div", { className: "overflow-auto flex-1 min-h-0", children: /* @__PURE__ */ jsxs("table", { className: "w-full text-sm", children: [
        /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { className: "text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10", children: [
          /* @__PURE__ */ jsx("th", { className: "w-10 pl-4 pr-0 py-3 font-medium", children: /* @__PURE__ */ jsx("span", { className: "sr-only", children: "Selecionar" }) }),
          /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: "ID" }),
          /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: "Data" }),
          /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: "N\xBA Placa" }),
          /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: "N\xBA Barril" }),
          /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: "C\xF3digo" }),
          /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: "Produto" }),
          /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: "Cliente" }),
          /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: "Lote" }),
          /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: "Volume" }),
          /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: "Quantidade" }),
          /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: "Status" }),
          /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap", children: "Dias p\xE1tio" }),
          /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: "Data Sa\xEDda" }),
          /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: "A\xE7\xF5es" })
        ] }) }),
        /* @__PURE__ */ jsx("tbody", { children: loading ? /* @__PURE__ */ jsx("tr", { children: /* @__PURE__ */ jsx("td", { colSpan: 15, className: "px-4 py-8 text-center text-muted-foreground", children: "Carregando vasilhames..." }) }) : filtered.length === 0 ? /* @__PURE__ */ jsx("tr", { children: /* @__PURE__ */ jsx("td", { colSpan: 15, className: "px-4 py-8 text-center text-muted-foreground", children: "Nenhum vasilhame encontrado." }) }) : pagedRows.map((v, i) => {
          const status = v.status || (v.data_saida ? "Expedido" : "No P\xE1tio");
          const bloqueioVas = getBloqueioVasilhame(bloqueiosIndex, v);
          const medida = resolveVasilhameMedida(v, transbordos, estoqueById);
          const diasPatio = calcInclusiveCalendarDays(
            resolveVasilhameData(v, transbordos),
            v.data_saida
          );
          const { volume: volumeCell, quantidade: quantidadeCell } = renderVolumeQuantidadeCells(
            resolveVasilhameExpedidoDisplay(v, {
              linkedItems: saidaItemsByVasilhame.get(v.id) || [],
              transbordos
            }),
            medida,
            transbordos,
            {
              produtos,
              entradas: estoqueEntradas
            }
          );
          return /* @__PURE__ */ jsxs(
            "tr",
            {
              className: `border-b border-border last:border-0 hover:bg-muted/40 transition-colors ${i % 2 === 1 ? "bg-muted/40/30" : ""}`,
              children: [
                /* @__PURE__ */ jsx("td", { className: "w-10 pl-4 pr-0 py-3", children: /* @__PURE__ */ jsx(
                  SelectDot,
                  {
                    checked: selectedIds.has(v.id),
                    disabled: selectedClienteKey != null && !selectedIds.has(v.id) && clienteKeyOf(v) !== selectedClienteKey,
                    onClick: () => toggleSelected(v),
                    label: selectedClienteKey != null && !selectedIds.has(v.id) && clienteKeyOf(v) !== selectedClienteKey ? "S\xF3 \xE9 poss\xEDvel selecionar vasilhames do mesmo cliente" : `Selecionar ${v.codigo || "vasilhame"}`
                  }
                ) }),
                /* @__PURE__ */ jsx("td", { className: "px-4 py-3 font-medium text-primary", children: resolveVasilhameNumeroOp(v, transbordos) || "-" }),
                /* @__PURE__ */ jsx("td", { className: "px-4 py-3 whitespace-nowrap text-muted-foreground", children: formatDate(resolveVasilhameData(v, transbordos)) }),
                /* @__PURE__ */ jsx("td", { className: "px-4 py-3 text-foreground", children: /* @__PURE__ */ jsxs("span", { className: "inline-flex items-center gap-1.5", children: [
                  /* @__PURE__ */ jsx("span", { children: v.placa || "-" }),
                  bloqueioVas ? /* @__PURE__ */ jsx(
                    LotBlockedIndicator,
                    {
                      title: bloqueioVas.motivoTexto ? `Tanque bloqueado: ${bloqueioVas.motivoTexto}` : "Tanque bloqueado \u2013 N\xE3o dispon\xEDvel para carregamento."
                    }
                  ) : null
                ] }) }),
                /* @__PURE__ */ jsx("td", { className: "px-4 py-3 text-muted-foreground", children: v.barril || "\u2014" }),
                /* @__PURE__ */ jsx("td", { className: "px-4 py-3 text-muted-foreground", children: v.produto_codigo || "-" }),
                /* @__PURE__ */ jsx("td", { className: "px-4 py-3 text-foreground", children: v.produto_nome || "-" }),
                /* @__PURE__ */ jsx("td", { className: "px-4 py-3 text-muted-foreground", children: v.cliente_nome || "-" }),
                /* @__PURE__ */ jsx("td", { className: "px-4 py-3 text-muted-foreground", children: (() => {
                  const displayLote = loteExibidoDoVasilhame(v) || "-";
                  const uniqueLotes = new Set(
                    (v.composicao || []).map((c) => (c.lote || "").trim()).filter(
                      (l) => l && l !== LOTE_APORTE_ANTERIOR
                    )
                  ).size;
                  return /* @__PURE__ */ jsxs("span", { className: "inline-flex items-center gap-1.5", children: [
                    /* @__PURE__ */ jsx("span", { children: displayLote }),
                    uniqueLotes > 1 && /* @__PURE__ */ jsxs(
                      "span",
                      {
                        className: "inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-purple-100 text-purple-700",
                        title: "V\xE1rios lotes \u2014 veja o detalhe",
                        children: [
                          "+",
                          uniqueLotes - 1
                        ]
                      }
                    )
                  ] });
                })() }),
                /* @__PURE__ */ jsx("td", { className: "px-4 py-3 text-foreground font-medium whitespace-nowrap", children: volumeCell }),
                /* @__PURE__ */ jsx("td", { className: "px-4 py-3 text-foreground font-medium", children: quantidadeCell }),
                /* @__PURE__ */ jsx("td", { className: "px-4 py-3", children: /* @__PURE__ */ jsxs("div", { className: "flex flex-col items-start gap-1", children: [
                  /* @__PURE__ */ jsx(
                    "span",
                    {
                      className: `inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${status === "No P\xE1tio" ? "bg-amber-100 text-amber-800" : "bg-green-100 text-green-800"}`,
                      children: status
                    }
                  ),
                  bloqueioVas ? /* @__PURE__ */ jsxs(
                    "span",
                    {
                      className: "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300",
                      title: bloqueioVas.motivoTexto ? `Tanque bloqueado: ${bloqueioVas.motivoTexto}` : "Tanque bloqueado",
                      children: [
                        /* @__PURE__ */ jsx(Lock, { className: "w-3 h-3" }),
                        "Bloqueado"
                      ]
                    }
                  ) : null
                ] }) }),
                /* @__PURE__ */ jsx("td", { className: "px-4 py-3 text-center", children: diasPatio == null ? /* @__PURE__ */ jsx("span", { className: "text-muted-foreground", children: "\u2014" }) : /* @__PURE__ */ jsx("span", { className: "inline-flex px-2 py-0.5 rounded-full text-xs font-semibold bg-sky-100 text-sky-700", children: diasPatio }) }),
                /* @__PURE__ */ jsx("td", { className: "px-4 py-3 text-muted-foreground", children: formatDate(v.data_saida) }),
                /* @__PURE__ */ jsx("td", { className: "px-4 py-3", children: /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-1", children: [
                  /* @__PURE__ */ jsx(RowActionButton, { onClick: () => handleView(v), title: "Visualizar", children: /* @__PURE__ */ jsx(Eye, {}) }),
                  /* @__PURE__ */ jsx(RowActionButton, { onClick: () => handlePrintLabel(v), title: "Imprimir etiqueta", children: /* @__PURE__ */ jsx(Printer, {}) }),
                  /* @__PURE__ */ jsx(RowActionButton, { onClick: () => handleEdit(v), title: "Editar", children: /* @__PURE__ */ jsx(Pencil, {}) }),
                  /* @__PURE__ */ jsx(
                    RowActionButton,
                    {
                      tone: "success",
                      disabled: Boolean(bloqueioVas),
                      onClick: () => !bloqueioVas && handleSaida(v),
                      title: bloqueioVas ? "Tanque bloqueado \u2014 sa\xEDda n\xE3o permitida" : "Lan\xE7ar Sa\xEDda",
                      children: /* @__PURE__ */ jsx(Truck, {})
                    }
                  )
                ] }) })
              ]
            },
            v.id
          );
        }) })
      ] }) }),
      /* @__PURE__ */ jsx(
        ServerPaginationBar,
        {
          page,
          pageSize: DEFAULT_PAGE_SIZE,
          total: filtered.length,
          onPageChange: setPage,
          disabled: loading,
          className: "px-4 border-t border-border shrink-0 bg-card",
          meta: /* @__PURE__ */ jsxs(Fragment, { children: [
            /* @__PURE__ */ jsxs("span", { children: [
              "Vasilhames no p\xE1tio:",
              " ",
              /* @__PURE__ */ jsx("span", { className: "font-medium text-foreground", children: noPatio.length })
            ] }),
            /* @__PURE__ */ jsxs("span", { children: [
              "Volume total no p\xE1tio:",
              " ",
              /* @__PURE__ */ jsxs("span", { className: "font-medium text-foreground", children: [
                formatVolume(volumePatio),
                " L"
              ] })
            ] }),
            /* @__PURE__ */ jsxs("span", { children: [
              "Total exibido:",
              " ",
              /* @__PURE__ */ jsx("span", { className: "font-medium text-foreground", children: filtered.length })
            ] })
          ] })
        }
      )
    ] }),
    /* @__PURE__ */ jsx(
      VasilhameModal,
      {
        open: modalOpen,
        onClose: () => {
          setModalOpen(false);
          setEditingVasilhame(null);
          setReadOnly(false);
        },
        onSave: handleSave,
        editingVasilhame,
        readOnly,
        clientes,
        produtos,
        loteDatas: loteDatasEdicao,
        vasilhames
      }
    ),
    /* @__PURE__ */ jsx(
      VasilhameViewDialog,
      {
        open: viewOpen,
        onClose: () => {
          setViewOpen(false);
          setViewVasilhame(null);
        },
        vasilhame: viewVasilhame,
        saidas,
        transbordos
      }
    ),
    /* @__PURE__ */ jsx(
      Dialog,
      {
        open: !!saidaVasilhame,
        onOpenChange: (v) => {
          if (!v) {
            setSaidaVasilhame(null);
            setSaidaError("");
            setSaidaQtdEmbalagens("");
          }
        },
        children: /* @__PURE__ */ jsxs(DialogContent, { className: "max-w-md", children: [
          /* @__PURE__ */ jsx(DialogHeader, { children: /* @__PURE__ */ jsx(DialogTitle, { children: "Lan\xE7ar Sa\xEDda" }) }),
          /* @__PURE__ */ jsxs("div", { className: "space-y-4", children: [
            saidaError && /* @__PURE__ */ jsx("p", { className: "text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2", children: saidaError }),
            saidaVasilhame && isDestinoEmbalagemUnitaria(saidaVasilhame.tipo) && /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
              /* @__PURE__ */ jsx(Label, { children: "Quantidade de embalagens *" }),
              /* @__PURE__ */ jsx(
                NumberInputBr,
                {
                  decimals: 0,
                  min: 1,
                  max: getQuantidadeEmbalagensFromVasilhame(saidaVasilhame) || void 0,
                  value: saidaQtdEmbalagens,
                  onChange: (v) => setSaidaQtdEmbalagens(v === "" ? "" : String(v)),
                  placeholder: "0",
                  className: "bg-card"
                }
              ),
              /* @__PURE__ */ jsxs("p", { className: "text-xs text-muted-foreground", children: [
                "Dispon\xEDvel:",
                " ",
                getQuantidadeEmbalagensFromVasilhame(saidaVasilhame) || "\u2014",
                " ",
                "\xB7 ",
                saidaVasilhame.placa || saidaVasilhame.tipo
              ] })
            ] }),
            /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
              /* @__PURE__ */ jsx(Label, { children: "Data de Sa\xEDda" }),
              /* @__PURE__ */ jsx(
                Input,
                {
                  type: "date",
                  value: saidaData,
                  onChange: (e) => setSaidaData(e.target.value)
                }
              ),
              /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground", children: saidaVasilhame && isDestinoEmbalagemUnitaria(saidaVasilhame.tipo) ? "Informe quantas embalagens sair\xE3o. Se for a quantidade total, o status muda para Expedido." : "Ao definir uma data, o status muda para 'Expedido'. Remova a data para reverter para 'No P\xE1tio'." })
            ] })
          ] }),
          /* @__PURE__ */ jsxs(DialogFooter, { children: [
            /* @__PURE__ */ jsx(
              Button,
              {
                type: "button",
                variant: "ghost",
                onClick: () => {
                  setSaidaVasilhame(null);
                  setSaidaError("");
                  setSaidaQtdEmbalagens("");
                },
                children: "Cancelar"
              }
            ),
            /* @__PURE__ */ jsx(
              Button,
              {
                type: "button",
                className: "bg-primary hover:bg-primary/90",
                onClick: handleSaidaSave,
                children: "Confirmar"
              }
            )
          ] })
        ] })
      }
    ),
    /* @__PURE__ */ jsx(
      PrintContainerLabelDialog,
      {
        open: Boolean(labelVasilhame && labelContainer),
        onOpenChange: (nextOpen) => {
          if (!nextOpen) setLabelVasilhame(null);
        },
        container: labelContainer,
        initialVolume: labelInitialVolume,
        density: labelDensity,
        contexto: "convencional",
        clienteId: labelVasilhame?.cliente_id,
        clienteNome: labelVasilhame?.cliente_nome,
        manufactureDate: loteDatasEtiqueta?.data_fabricacao || void 0,
        expiryDate: loteDatasEtiqueta?.data_validade || void 0,
        resolvePublicToken: labelVasilhame ? () => resolveProdutoPublicToken({
          produtoId: labelVasilhame.produto_id,
          codigo: labelVasilhame.produto_codigo,
          nome: labelVasilhame.produto_nome
        }).catch(() => null) : void 0
      },
      labelVasilhame?.id || "closed"
    )
  ] });
}
export {
  Vasilhames as default
};
