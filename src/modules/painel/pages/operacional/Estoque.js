import { jsx, jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Cylinder, Eye, Package, Search, Warehouse } from "lucide-react";
import { base44 } from "@industrializacao/api/base44Client";
import { RowActionButton } from "@shared/components/ui/RowActionButton";
import { Input } from "@shared/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@shared/components/ui/tabs";
import { useToast } from "@shared/components/ui/use-toast";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import TankagemViewDialog from "@transbordo/components/tankagem/TankagemViewDialog";
import { entities } from "@transbordo/services/entities";
import {
  computeEstoqueSaldo,
  createEstoqueSaldoContext,
  getEstoqueQuantidade,
  getEstoqueUnidade,
  hydrateEstoqueFiscal
} from "@transbordo/lib/estoqueSaldo";
import { listAllAjustesManuais } from "@transbordo/lib/estoqueAjusteManual";
import { useDebouncedValue } from "@shared/hooks/useDebouncedValue";
import { isEstoqueEmbalagemUnitaria } from "@transbordo/lib/transbordoEmbalado";
import { resolveTipoRecebimentoEstoque } from "@transbordo/lib/tipoRecebimento";
import { buildTankaDetalhe } from "@transbordo/lib/tankaVolume";
import {
  buildIndTankaDetalhe,
  mergeTankasUnificadas
} from "@transbordo/lib/tankaUnificada";
import { listTankas } from "@transbordo/lib/cadastroTankaCentral";
import ReservaViewModal from "@painel/components/comercial/ReservaViewModal";
import VasilhamesReservaTable from "@painel/components/comercial/VasilhamesReservaTable";
import OperacionalTankagemBoard from "@painel/components/operacional/OperacionalTankagemBoard";
import {
  listBloqueiosAtivos,
  peekBloqueiosAtivos,
  indexBloqueiosAtivos,
  getBloqueioTanka,
  BLOQUEIOS_CHANGED_EVENT
} from "@shared/lib/bloqueiosSaldo";
import {
  aggregateEstoqueByLote,
  formatQty
} from "@painel/lib/materialReservas";
import {
  buildVasilhameReservaRows,
  loadIndustrializacaoVasilhames
} from "@painel/lib/vasilhameReservas";
import {
  buildMateriaPrimaIndex,
  isMateriaPrimaProduto
} from "@transbordo/lib/estoqueEnvioVasilhames";
import { usePainelRealtimeReload } from "@painel/hooks/usePainelRealtimeReload";
import { PAINEL_RT } from "@painel/lib/realtimeSources";
const TAB_TRIGGER_CLASS = "gap-2 px-5 py-2.5 text-sm font-semibold data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-md";
const PRODUCT_COLORS = [
  "#90EE90",
  "#87CEEB",
  "#DDA0DD",
  "#F0E68C",
  "#FFB6C1",
  "#E6E6FA",
  "#98FB98",
  "#FABD74",
  "#B0E0E6",
  "#DEB887",
  "#BC8F8F",
  "#AED581",
  "#4FC3F7",
  "#FFD54F",
  "#FF8A65",
  "#BA68C8",
  "#7986CB",
  "#4DB6AC",
  "#F06292",
  "#81C784"
];
function formatTableDate(value, language) {
  const raw = String(value ?? "").trim();
  if (!raw) return "\u2014";
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const date = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleDateString(language || "pt-BR");
}
function Estoque() {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const [tab, setTab] = useState("vasilhames");
  const [bloqueiosAtivos, setBloqueiosAtivos] = useState(() => peekBloqueiosAtivos() || []);
  const bloqueiosIndex = useMemo(
    () => indexBloqueiosAtivos(bloqueiosAtivos),
    [bloqueiosAtivos]
  );
  useEffect(() => {
    let active = true;
    const refresh = (force = false) => {
      listBloqueiosAtivos({ force }).then((rows2) => {
        if (active) setBloqueiosAtivos(rows2 || []);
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
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState([]);
  const [vasilhameRows, setVasilhameRows] = useState([]);
  const [reservas, setReservas] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [transbordos, setTransbordos] = useState([]);
  const [unifiedTankas, setUnifiedTankas] = useState([]);
  const [materiaPrimaIndex, setMateriaPrimaIndex] = useState(
    () => buildMateriaPrimaIndex()
  );
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [clienteFilter, setClienteFilter] = useState("");
  const [viewRow, setViewRow] = useState(null);
  const [viewDetalhe, setViewDetalhe] = useState(null);
  const [viewOpen, setViewOpen] = useState(false);
  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const settled = await Promise.allSettled([
        entities.estoque.list("-created_date", { skipTankHydration: true }),
        entities.transbordos.list(),
        entities.saidas.list(),
        entities.vasilhames.list(),
        entities.clientes.list("nome", { select: "id,nome" }),
        listTankas(),
        loadIndustrializacaoVasilhames(),
        base44.entities.RawMaterialStock.list("-created_date", 500),
        entities.materialReservas.filter({ status: "ativa" }),
        listAllAjustesManuais().catch(() => [])
      ]);
      const valueOf = (index, fallback) => settled[index].status === "fulfilled" ? settled[index].value : fallback;
      const failures = settled.map((r, i) => r.status === "rejected" ? { i, reason: r.reason } : null).filter(Boolean);
      if (failures.length > 0) {
        console.error("[OperacionalEstoque] loadData partial:", failures);
        if (silent && failures.some((f) => f.i <= 3)) {
          toast({
            title: t("painel.operacional.estoque.loadErrorTitle"),
            description: failures[0].reason?.message || t("painel.operacional.estoque.loadErrorDescription"),
            variant: "destructive"
          });
          return;
        }
        if (!silent && failures.some((f) => f.i <= 3)) {
          toast({
            title: t("painel.operacional.estoque.loadErrorTitle"),
            description: failures[0].reason?.message || t("painel.operacional.estoque.loadErrorDescription"),
            variant: "destructive"
          });
        }
      }
      const ests = valueOf(0, []);
      const trans = valueOf(1, []);
      const saics = valueOf(2, []);
      const vascs = valueOf(3, []);
      const cliens = valueOf(4, []);
      const tankasMestre = valueOf(5, []);
      const indPack = valueOf(6, {
        containers: [],
        recipes: [],
        productions: [],
        transfers: []
      });
      const indStock = valueOf(7, []);
      const reservasList = valueOf(8, []);
      const ajustesList = valueOf(9, []);
      const saldoCtx = createEstoqueSaldoContext(
        trans,
        saics,
        vascs,
        ajustesList || [],
        ests
      );
      const estoqueWithSaldo = (ests || []).filter(
        (e) => !isEstoqueEmbalagemUnitaria(e) && resolveTipoRecebimentoEstoque(e) === "embalado"
      ).map((e) => {
        const hydrated = hydrateEstoqueFiscal(e);
        const quantidade = getEstoqueQuantidade(hydrated);
        const unidade_medida = getEstoqueUnidade(hydrated);
        const saldoRecalc = computeEstoqueSaldo(
          { ...hydrated, quantidade },
          trans,
          saics,
          vascs,
          saldoCtx
        );
        return {
          ...hydrated,
          quantidade,
          unidade_medida,
          saldo_final: saldoRecalc,
          saldo_atual: saldoRecalc
        };
      });
      setRows(
        aggregateEstoqueByLote(
          estoqueWithSaldo,
          reservasList || [],
          saics || [],
          bloqueiosIndex
        )
      );
      setMateriaPrimaIndex(
        buildMateriaPrimaIndex({
          indStock: indStock || [],
          indRecipes: indPack.recipes || []
        })
      );
      setVasilhameRows(
        buildVasilhameReservaRows({
          vasilhames: vascs || [],
          containers: indPack.containers,
          reservas: reservasList || [],
          recipes: indPack.recipes,
          productions: indPack.productions,
          transfers: indPack.transfers,
          saidas: saics || [],
          transbordos: trans || [],
          estoque: ests || []
        })
      );
      setReservas(reservasList || []);
      setClientes(cliens || []);
      setTransbordos(trans || []);
      setUnifiedTankas(
        mergeTankasUnificadas({
          tankas: tankasMestre || [],
          transbordos: trans || [],
          indContainers: indPack.containers || [],
          indStock: indStock || []
        })
      );
    } catch (err) {
      console.error("[OperacionalEstoque] loadData:", err);
      toast({
        title: t("painel.operacional.estoque.loadErrorTitle"),
        description: err?.message || t("painel.operacional.estoque.loadErrorDescription"),
        variant: "destructive"
      });
      if (!silent) {
        setRows([]);
        setVasilhameRows([]);
        setUnifiedTankas([]);
        setReservas([]);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [t, toast, bloqueiosIndex]);
  useEffect(() => {
    loadData();
  }, [loadData]);
  usePainelRealtimeReload({
    tables: PAINEL_RT.estoqueOperacional.tables,
    entities: PAINEL_RT.estoqueOperacional.entities,
    onReload: loadData
  });
  const allClientsLabel = t("painel.operacional.estoque.allClients");
  const noClientLabel = t("painel.operacional.estoque.tankas.noClient");
  const matchesCliente = useCallback(
    (clienteNome) => !clienteFilter || clienteFilter === allClientsLabel || clienteNome === clienteFilter,
    [clienteFilter, allClientsLabel]
  );
  const filteredRows = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return rows.filter((row) => {
      if (!matchesCliente(row.clienteNome)) return false;
      if (!q) return true;
      const hay = `${row.entradaDisplay} ${row.clienteNome} ${row.codigo} ${row.produto} ${row.lote} ${row.unidade}`.toLowerCase();
      return hay.includes(q);
    });
  }, [rows, debouncedSearch, matchesCliente]);
  const filteredVasilhames = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return vasilhameRows.filter((row) => {
      if (!matchesCliente(row.clienteNome)) return false;
      if (isMateriaPrimaProduto(row.codigo, row.produto, materiaPrimaIndex)) {
        return false;
      }
      if (!q) return true;
      const hay = `${row.displayId} ${row.placa} ${row.barril} ${row.clienteNome} ${row.codigo} ${row.produto} ${row.lote}`.toLowerCase();
      return hay.includes(q);
    });
  }, [vasilhameRows, debouncedSearch, matchesCliente, materiaPrimaIndex]);
  const filteredTankas = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return unifiedTankas.filter((tank) => {
      const clienteNome = tank.cliente_nome || noClientLabel;
      if (!matchesCliente(clienteNome)) return false;
      if (!q) return true;
      const hay = `${tank.tankaCodigo || ""} ${tank.tanka || ""} ${tank.produto || ""} ${tank.cliente_nome || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [unifiedTankas, debouncedSearch, matchesCliente, noClientLabel]);
  const productColorMap = useMemo(() => {
    const map = {};
    let colorIndex = 0;
    for (const tank of filteredTankas) {
      const prod = tank.produto || "";
      if (prod && !(prod in map)) {
        map[prod] = PRODUCT_COLORS[colorIndex % PRODUCT_COLORS.length];
        colorIndex += 1;
      }
    }
    return map;
  }, [filteredTankas]);
  const groupedByClient = useMemo(() => {
    return filteredTankas.reduce((acc, tank) => {
      const cliente = tank.cliente_nome || noClientLabel;
      if (!acc[cliente]) acc[cliente] = [];
      acc[cliente].push(tank);
      return acc;
    }, {});
  }, [filteredTankas, noClientLabel]);
  const clienteOptions = useMemo(() => {
    const byName = /* @__PURE__ */ new Map();
    for (const c of clientes || []) {
      if (c?.nome) byName.set(c.nome, c);
    }
    for (const row of vasilhameRows) {
      if (row.clienteNome && row.clienteNome !== "\u2014" && !byName.has(row.clienteNome)) {
        byName.set(row.clienteNome, { id: row.clienteNome, nome: row.clienteNome });
      }
    }
    for (const tank of unifiedTankas) {
      const nome = String(tank.cliente_nome || "").trim();
      if (nome && !byName.has(nome)) {
        byName.set(nome, { id: `tank-client:${nome}`, nome });
      }
    }
    const hasTankaSemCliente = unifiedTankas.some(
      (tank) => !String(tank.cliente_nome || "").trim()
    );
    if (hasTankaSemCliente && !byName.has(noClientLabel)) {
      byName.set(noClientLabel, { id: "no-client", nome: noClientLabel });
    }
    return [
      { id: "all", nome: allClientsLabel },
      ...[...byName.values()].sort(
        (a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR")
      )
    ];
  }, [clientes, vasilhameRows, unifiedTankas, allClientsLabel, noClientLabel]);
  const handleViewTanka = (tank) => {
    if (tank.volumeSource === "ind_container" || tank.volumeSource === "ind_stock" || tank.volumeSource === "ind_cadastro" || !tank.hasTransbordo) {
      setViewDetalhe(buildIndTankaDetalhe(tank));
    } else if (tank.hasTransbordo && tank.isotanque) {
      setViewDetalhe(
        buildTankaDetalhe({
          isotanque: {
            ...tank.isotanque,
            produto_nome: tank.produto || tank.isotanque.produto_nome,
            cliente_nome: tank.cliente_nome || tank.isotanque.cliente_nome,
            capacidade: tank.capacidade || tank.isotanque.capacidade
          },
          transbordos
        })
      );
    } else {
      setViewDetalhe(buildIndTankaDetalhe(tank));
    }
    setViewOpen(true);
  };
  const searchPlaceholder = tab === "vasilhames" ? t("painel.operacional.estoque.searchVasilhames") : tab === "tankas" ? t("painel.operacional.estoque.searchTankas") : t("painel.operacional.estoque.searchEmbalados");
  if (loading) {
    return /* @__PURE__ */ jsx("div", { className: "flex h-full min-h-0 items-center justify-center", children: /* @__PURE__ */ jsx("div", { className: "w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" }) });
  }
  return /* @__PURE__ */ jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden gap-4", children: [
    /* @__PURE__ */ jsxs("div", { className: "shrink-0", children: [
      /* @__PURE__ */ jsx("h1", { className: "text-2xl font-bold text-foreground", children: t("painel.operacional.sections.estoque.title") }),
      /* @__PURE__ */ jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: t("painel.operacional.estoque.subtitle") })
    ] }),
    /* @__PURE__ */ jsxs(
      Tabs,
      {
        value: tab,
        onValueChange: setTab,
        className: "flex flex-1 min-h-0 flex-col",
        children: [
          /* @__PURE__ */ jsxs("div", { className: "shrink-0 space-y-4", children: [
            /* @__PURE__ */ jsxs(TabsList, { className: "h-auto p-1.5 gap-1 bg-muted/80 border border-border shadow-sm", children: [
              /* @__PURE__ */ jsxs(TabsTrigger, { value: "vasilhames", className: TAB_TRIGGER_CLASS, children: [
                /* @__PURE__ */ jsx(Cylinder, { className: "w-4 h-4" }),
                t("painel.operacional.estoque.tabs.vasilhames")
              ] }),
              /* @__PURE__ */ jsxs(TabsTrigger, { value: "tankas", className: TAB_TRIGGER_CLASS, children: [
                /* @__PURE__ */ jsx(Warehouse, { className: "w-4 h-4" }),
                t("painel.operacional.estoque.tabs.tankas")
              ] }),
              /* @__PURE__ */ jsxs(TabsTrigger, { value: "embalados", className: TAB_TRIGGER_CLASS, children: [
                /* @__PURE__ */ jsx(Package, { className: "w-4 h-4" }),
                t("painel.operacional.estoque.tabs.embalados")
              ] })
            ] }),
            /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-4 flex-wrap", children: [
              /* @__PURE__ */ jsxs("div", { className: "relative flex-1 min-w-[240px] max-w-md", children: [
                /* @__PURE__ */ jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }),
                /* @__PURE__ */ jsx(
                  Input,
                  {
                    value: search,
                    onChange: (e) => setSearch(e.target.value),
                    placeholder: searchPlaceholder,
                    className: "pl-10 bg-card"
                  }
                )
              ] }),
              /* @__PURE__ */ jsx("div", { className: "w-full sm:w-64", children: /* @__PURE__ */ jsx(
                SearchableSelect,
                {
                  value: clienteFilter,
                  onChange: (label) => setClienteFilter(label),
                  options: clienteOptions,
                  getOptionLabel: (c) => c.nome,
                  getOptionValue: (c) => c.id,
                  placeholder: t("painel.operacional.estoque.filterClient")
                }
              ) })
            ] })
          ] }),
          /* @__PURE__ */ jsx(
            TabsContent,
            {
              value: "vasilhames",
              className: "flex-1 min-h-0 mt-4 overflow-hidden data-[state=inactive]:hidden",
              children: /* @__PURE__ */ jsx(
                VasilhamesReservaTable,
                {
                  rows: filteredVasilhames,
                  reservas,
                  readOnly: true,
                  showDataEnvase: true
                }
              )
            }
          ),
          /* @__PURE__ */ jsx(
            TabsContent,
            {
              value: "tankas",
              className: "flex-1 min-h-0 mt-4 overflow-hidden data-[state=inactive]:hidden",
              children: /* @__PURE__ */ jsx(
                OperacionalTankagemBoard,
                {
                  groupedByClient,
                  productColorMap,
                  bloqueiosIndex,
                  onView: handleViewTanka
                }
              )
            }
          ),
          /* @__PURE__ */ jsx(
            TabsContent,
            {
              value: "embalados",
              className: "flex-1 min-h-0 mt-4 overflow-hidden data-[state=inactive]:hidden",
              children: /* @__PURE__ */ jsxs("div", { className: "h-full bg-card rounded-xl border border-border shadow-sm overflow-hidden flex flex-col", children: [
                /* @__PURE__ */ jsxs("div", { className: "shrink-0 px-5 py-4 border-b border-border flex items-center justify-between gap-2", children: [
                  /* @__PURE__ */ jsx("h3", { className: "text-sm font-semibold text-foreground", children: t("painel.operacional.estoque.embalados.tableTitle") }),
                  /* @__PURE__ */ jsx("span", { className: "text-xs font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground", children: filteredRows.length })
                ] }),
                filteredRows.length === 0 ? /* @__PURE__ */ jsx("div", { className: "flex-1 flex items-center justify-center p-8 text-center text-sm text-muted-foreground", children: t("painel.operacional.estoque.embalados.empty") }) : /* @__PURE__ */ jsx("div", { className: "overflow-auto flex-1 min-h-0", children: /* @__PURE__ */ jsxs("table", { className: "w-full text-sm", children: [
                  /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { className: "text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10", children: [
                    /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap", children: t("painel.comercial.reservarMaterial.vasilhames.columns.id") }),
                    /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap", children: t("common.date") }),
                    /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: t("painel.comercial.reservarMaterial.columns.cliente") }),
                    /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: t("painel.comercial.reservarMaterial.columns.cod") }),
                    /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: t("painel.comercial.reservarMaterial.columns.produto") }),
                    /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: t("painel.comercial.reservarMaterial.columns.lote") }),
                    /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium text-right", children: t("painel.comercial.reservarMaterial.columns.saldoAtual") }),
                    /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium text-center", children: t("painel.comercial.reservarMaterial.columns.unidade") }),
                    /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium text-center", children: t("common.actions") })
                  ] }) }),
                  /* @__PURE__ */ jsx("tbody", { children: filteredRows.map((row, i) => /* @__PURE__ */ jsxs(
                    "tr",
                    {
                      className: `border-b border-border last:border-0 hover:bg-muted/40 transition-colors ${i % 2 === 1 ? "bg-muted/20" : ""}`,
                      children: [
                        /* @__PURE__ */ jsx("td", { className: "px-4 py-3 font-medium text-primary whitespace-nowrap", children: row.entradaDisplay || "\u2014" }),
                        /* @__PURE__ */ jsx("td", { className: "px-4 py-3 whitespace-nowrap tabular-nums text-muted-foreground", children: formatTableDate(row.dataRecebimento, i18n.language) }),
                        /* @__PURE__ */ jsx("td", { className: "px-4 py-3 text-muted-foreground", children: row.clienteNome }),
                        /* @__PURE__ */ jsx("td", { className: "px-4 py-3 font-mono text-muted-foreground", children: row.codigo }),
                        /* @__PURE__ */ jsx("td", { className: "px-4 py-3 font-medium text-foreground", children: row.produto }),
                        /* @__PURE__ */ jsx("td", { className: "px-4 py-3 font-mono", children: row.lote }),
                        /* @__PURE__ */ jsx("td", { className: "px-4 py-3 text-right", children: /* @__PURE__ */ jsx(SaldoBadge, { children: formatQty(row.saldoAtual, row.unidade) }) }),
                        /* @__PURE__ */ jsx("td", { className: "px-4 py-3 text-center font-semibold text-primary", children: row.unidade }),
                        /* @__PURE__ */ jsx("td", { className: "px-4 py-3", children: /* @__PURE__ */ jsx("div", { className: "flex items-center justify-center", children: /* @__PURE__ */ jsx(RowActionButton, { title: t("common.view"), onClick: () => setViewRow(row), children: /* @__PURE__ */ jsx(Eye, {}) }) }) })
                      ]
                    },
                    row.id
                  )) })
                ] }) })
              ] })
            }
          )
        ]
      }
    ),
    /* @__PURE__ */ jsx(
      ReservaViewModal,
      {
        open: !!viewRow,
        row: viewRow,
        reservas,
        onClose: () => setViewRow(null)
      }
    ),
    /* @__PURE__ */ jsx(
      TankagemViewDialog,
      {
        open: viewOpen,
        onClose: () => {
          setViewOpen(false);
          setViewDetalhe(null);
        },
        detalhe: viewDetalhe,
        bloqueios: viewDetalhe ? getBloqueioTanka(bloqueiosIndex, {
          tankaId: viewDetalhe.id || viewDetalhe.isotanque_id || null,
          tankaCodigo: viewDetalhe.tanka || "",
          codigoItku: viewDetalhe.codigo_itku || ""
        }).items : []
      }
    )
  ] });
}
function SaldoBadge({ children }) {
  return /* @__PURE__ */ jsx("span", { className: "inline-flex px-2.5 py-1 rounded-full text-xs font-semibold tabular-nums bg-sky-100 text-sky-800", children });
}
export {
  Estoque as default
};
