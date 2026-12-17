import { jsx, jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Cylinder, Eye, Package, Pencil, Search } from "lucide-react";
import { RowActionButton } from "@shared/components/ui/RowActionButton";
import { Input } from "@shared/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@shared/components/ui/tabs";
import { useToast } from "@shared/components/ui/use-toast";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import { entities } from "@transbordo/services/entities";
import {
  computeEstoqueSaldo,
  createEstoqueSaldoContext,
  getEstoqueQuantidade,
  getEstoqueUnidade,
  hydrateEstoqueFiscal
} from "@transbordo/lib/estoqueSaldo";
import { listAllAjustesManuais } from "@transbordo/lib/estoqueAjusteManual";
import { isEstoqueEmbalagemUnitaria } from "@transbordo/lib/transbordoEmbalado";
import { resolveTipoRecebimentoEstoque } from "@transbordo/lib/tipoRecebimento";
import {
  invalidateTransbordoWorkspaceCache,
  loadTransbordoWorkspaceLists,
  peekTransbordoWorkspaceLists
} from "@transbordo/services/transbordoWorkspace";
import { useInternalAuth } from "@/lib/InternalAuthContext";
import { Can } from "@industrializacao/lib/rbac/Can";
import ReservaEditModal from "@painel/components/comercial/ReservaEditModal";
import ReservaViewModal from "@painel/components/comercial/ReservaViewModal";
import VasilhamesReservaTable from "@painel/components/comercial/VasilhamesReservaTable";
import {
  aggregateEstoqueByLote,
  createMaterialReserva,
  formatQty,
  updateMaterialReservaQuantidade
} from "@painel/lib/materialReservas";
import {
  buildVasilhameReservaRows,
  loadIndustrializacaoVasilhames
} from "@painel/lib/vasilhameReservas";
import { usePainelRealtimeReload } from "@painel/hooks/usePainelRealtimeReload";
import { PAINEL_RT } from "@painel/lib/realtimeSources";
import {
  BLOQUEIOS_CHANGED_EVENT,
  indexBloqueiosAtivos,
  listBloqueiosAtivos,
  peekBloqueiosAtivos
} from "@shared/lib/bloqueiosSaldo";
const TAB_TRIGGER_CLASS = "gap-2 px-5 py-2.5 text-sm font-semibold data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-md";
const EMPTY_IND_PACK = {
  containers: [],
  recipes: [],
  productions: [],
  transfers: []
};
function yieldToPaint() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => setTimeout(resolve, 0));
    } else {
      setTimeout(resolve, 0);
    }
  });
}
function ReservarMaterial() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { user } = useInternalAuth();
  const [tab, setTab] = useState("embalados");
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState([]);
  const [vasilhameRows, setVasilhameRows] = useState([]);
  const [reservas, setReservas] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [search, setSearch] = useState("");
  const [clienteFilter, setClienteFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [editRow, setEditRow] = useState(null);
  const [viewRow, setViewRow] = useState(null);
  const [patioScope, setPatioScope] = useState("patio");
  const snapshotRef = useRef({ rows: [], reservas: [] });
  const loadSeqRef = useRef(0);
  const [bloqueiosAtivos, setBloqueiosAtivos] = useState(
    () => peekBloqueiosAtivos() || []
  );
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
  const applyWorkspaceView = useCallback(
    (workspace, cliens, indPack, reservasList, ajustes) => {
      const ests = workspace?.estoque || [];
      const trans = workspace?.transbordos || [];
      const saics = workspace?.saidas || [];
      const vascs = workspace?.vasilhames || [];
      const ind = indPack || EMPTY_IND_PACK;
      const saldoCtx = createEstoqueSaldoContext(
        trans,
        saics,
        vascs,
        ajustes || [],
        ests
      );
      const estoqueWithSaldo = ests.filter(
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
      const aggregated = aggregateEstoqueByLote(
        estoqueWithSaldo,
        reservasList || [],
        saics,
        bloqueiosIndex
      );
      setRows(aggregated);
      if (indPack) {
        setVasilhameRows(
          buildVasilhameReservaRows({
            vasilhames: vascs,
            containers: ind.containers,
            reservas: reservasList || [],
            recipes: ind.recipes,
            productions: ind.productions,
            transfers: ind.transfers,
            includeSaidos: true,
            saidas: saics,
            transbordos: trans,
            estoque: ests
          })
        );
      }
      setReservas(reservasList || []);
      setClientes(cliens || []);
      snapshotRef.current = { rows: aggregated, reservas: reservasList || [] };
      return snapshotRef.current;
    },
    [bloqueiosIndex]
  );
  const loadData = useCallback(
    async ({ silent = false } = {}) => {
      const seq = ++loadSeqRef.current;
      const isCurrent = () => seq === loadSeqRef.current;
      if (silent) invalidateTransbordoWorkspaceCache();
      const cached = silent ? null : peekTransbordoWorkspaceLists();
      const criticalLightPromise = Promise.all([
        entities.clientes.list("nome", { select: "id,nome" }).catch(() => []),
        // Só reservas ativas — removidas só crescem e não entram no cálculo.
        entities.materialReservas.filter({ status: "ativa" }).catch(() => []),
        listAllAjustesManuais().catch(() => [])
      ]);
      const workspacePromise = loadTransbordoWorkspaceLists({ force: silent });
      let paintedFromCache = false;
      if (cached && !silent) {
        try {
          const [cliens, reservasList, ajustes] = await criticalLightPromise;
          if (!isCurrent()) return snapshotRef.current;
          await yieldToPaint();
          if (!isCurrent()) return snapshotRef.current;
          applyWorkspaceView(
            cached,
            cliens,
            null,
            reservasList,
            ajustes
          );
          setLoading(false);
          paintedFromCache = true;
        } catch (err) {
          console.warn("[ReservarMaterial] cache paint failed:", err);
        }
      } else if (!silent) {
        setLoading(true);
      }
      try {
        const [workspace, criticalLight] = await Promise.all([
          workspacePromise,
          criticalLightPromise
        ]);
        if (!isCurrent()) return snapshotRef.current;
        const [cliens, reservasList, ajustes] = criticalLight;
        if (!paintedFromCache || workspace !== cached) {
          await yieldToPaint();
          if (!isCurrent()) return snapshotRef.current;
          applyWorkspaceView(
            workspace,
            cliens,
            null,
            reservasList,
            ajustes
          );
          setLoading(false);
        }
        const indPack = await loadIndustrializacaoVasilhames();
        if (!isCurrent()) return snapshotRef.current;
        const ind = indPack || EMPTY_IND_PACK;
        setVasilhameRows(
          buildVasilhameReservaRows({
            vasilhames: workspace?.vasilhames || [],
            containers: ind.containers,
            reservas: reservasList || [],
            recipes: ind.recipes,
            productions: ind.productions,
            transfers: ind.transfers,
            includeSaidos: true,
            saidas: workspace?.saidas || [],
            transbordos: workspace?.transbordos || [],
            estoque: workspace?.estoque || []
          })
        );
        setLoading(false);
        return snapshotRef.current;
      } catch (err) {
        console.error("[ReservarMaterial] loadData:", err);
        if (!silent) {
          toast({
            title: t("painel.comercial.reservarMaterial.loadErrorTitle"),
            description: err?.message || t("painel.comercial.reservarMaterial.loadErrorDescription"),
            variant: "destructive"
          });
        }
        if (silent || paintedFromCache) return snapshotRef.current;
        setRows([]);
        setVasilhameRows([]);
        setReservas([]);
        snapshotRef.current = { rows: [], reservas: [] };
        return snapshotRef.current;
      } finally {
        if (!silent && isCurrent()) setLoading(false);
      }
    },
    [applyWorkspaceView, t, toast]
  );
  useEffect(() => {
    loadData();
  }, [loadData]);
  usePainelRealtimeReload({
    tables: PAINEL_RT.reservarMaterial.tables,
    entities: PAINEL_RT.reservarMaterial.entities,
    onReload: loadData
  });
  const allClientsLabel = t("painel.comercial.reservarMaterial.allClients");
  const allStatusLabel = t("painel.comercial.reservarMaterial.statusFilter.all");
  const reservadoLabel = t("painel.comercial.reservarMaterial.statusFilter.reservado");
  const livreLabel = t("painel.comercial.reservarMaterial.statusFilter.livre");
  const matchesCliente = useCallback(
    (clienteNome) => !clienteFilter || clienteFilter === allClientsLabel || clienteNome === clienteFilter,
    [clienteFilter, allClientsLabel]
  );
  const matchesStatus = useCallback(
    (isReserved) => !statusFilter || statusFilter === allStatusLabel || statusFilter === reservadoLabel && isReserved || statusFilter === livreLabel && !isReserved,
    [statusFilter, allStatusLabel, reservadoLabel, livreLabel]
  );
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (!matchesCliente(row.clienteNome)) return false;
      if (!matchesStatus((Number(row.saldoReservado) || 0) > 0)) return false;
      if (!q) return true;
      const hay = `${row.estoqueDisplay || ""} ${row.entradaDisplay || ""} ${row.clienteNome} ${row.codigo} ${row.produto} ${row.lote} ${row.unidade}`.toLowerCase();
      return hay.includes(q);
    });
  }, [rows, search, matchesCliente, matchesStatus]);
  const filteredVasilhames = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vasilhameRows.filter((row) => {
      if (patioScope === "patio" && row.emPatio === false) return false;
      if (!matchesCliente(row.clienteNome)) return false;
      if (!matchesStatus(Boolean(row.reservado))) return false;
      if (!q) return true;
      const hay = `${row.displayId} ${row.placa} ${row.barril} ${row.clienteNome} ${row.codigo} ${row.produto} ${row.lote} ${row.observacao || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [vasilhameRows, search, patioScope, matchesCliente, matchesStatus]);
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
    return [
      { id: "all", nome: allClientsLabel },
      ...[...byName.values()].sort(
        (a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR")
      )
    ];
  }, [clientes, vasilhameRows, allClientsLabel]);
  const statusOptions = useMemo(
    () => [
      { id: "all", nome: t("painel.comercial.reservarMaterial.statusFilter.all") },
      {
        id: "reservado",
        nome: t("painel.comercial.reservarMaterial.statusFilter.reservado")
      },
      { id: "livre", nome: t("painel.comercial.reservarMaterial.statusFilter.livre") }
    ],
    [t]
  );
  const patioOptions = useMemo(
    () => [
      {
        id: "patio",
        nome: t("painel.comercial.reservarMaterial.vasilhames.filterPatio.noPatio")
      },
      {
        id: "todos",
        nome: t("painel.comercial.reservarMaterial.vasilhames.filterPatio.all")
      }
    ],
    [t]
  );
  const patioFilterLabel = patioOptions.find((o) => o.id === patioScope)?.nome ?? patioOptions[0]?.nome ?? "";
  const syncEditRow = (data, chave) => {
    if (!chave) return;
    const next = (data?.rows || []).find((item) => item.chave === chave);
    if (next) setEditRow(next);
    else if ((data?.rows || []).length > 0) setEditRow(null);
  };
  const handleCreateReserva = async ({ quantidade, solicitante }) => {
    if (!editRow) return;
    const chave = editRow.chave;
    await createMaterialReserva({
      row: editRow,
      quantidade,
      solicitante,
      user
    });
    toast({ title: t("painel.comercial.reservarMaterial.createSuccess") });
    const data = await loadData({ silent: true });
    syncEditRow(data, chave);
  };
  const handleUpdateReserva = async ({ reservaId, quantidade, solicitante }) => {
    if (!editRow) return;
    const chave = editRow.chave;
    const result = await updateMaterialReservaQuantidade({
      row: editRow,
      reservaId,
      novaQuantidade: quantidade,
      solicitante,
      user
    });
    toast({
      title: result?.removed ? t("painel.comercial.reservarMaterial.removeSuccess") : t("painel.comercial.reservarMaterial.updateSuccess")
    });
    const data = await loadData({ silent: true });
    syncEditRow(data, chave);
  };
  if (loading) {
    return /* @__PURE__ */ jsx("div", { className: "flex h-full min-h-0 items-center justify-center", children: /* @__PURE__ */ jsx("div", { className: "w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" }) });
  }
  const registroCount = tab === "vasilhames" ? filteredVasilhames.length : filteredRows.length;
  return /* @__PURE__ */ jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden gap-4", children: [
    /* @__PURE__ */ jsxs("div", { className: "shrink-0", children: [
      /* @__PURE__ */ jsx("h1", { className: "text-2xl font-bold text-foreground", children: t("painel.comercial.sections.reservarMaterial.title") }),
      /* @__PURE__ */ jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: t("painel.comercial.reservarMaterial.recordsCount", {
        count: registroCount
      }) })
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
              /* @__PURE__ */ jsxs(TabsTrigger, { value: "embalados", className: TAB_TRIGGER_CLASS, children: [
                /* @__PURE__ */ jsx(Package, { className: "w-4 h-4" }),
                t("painel.comercial.reservarMaterial.tabs.embalados")
              ] }),
              /* @__PURE__ */ jsxs(TabsTrigger, { value: "vasilhames", className: TAB_TRIGGER_CLASS, children: [
                /* @__PURE__ */ jsx(Cylinder, { className: "w-4 h-4" }),
                t("painel.comercial.reservarMaterial.tabs.vasilhames")
              ] })
            ] }),
            /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-4 flex-wrap", children: [
              /* @__PURE__ */ jsxs("div", { className: "relative flex-1 min-w-[260px] max-w-md", children: [
                /* @__PURE__ */ jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" }),
                /* @__PURE__ */ jsx(
                  Input,
                  {
                    value: search,
                    onChange: (e) => setSearch(e.target.value),
                    placeholder: tab === "vasilhames" ? t("painel.comercial.reservarMaterial.vasilhames.searchPlaceholder") : t("painel.comercial.reservarMaterial.searchPlaceholder"),
                    className: "pl-10 bg-card"
                  }
                )
              ] }),
              /* @__PURE__ */ jsx("div", { className: "w-56", children: /* @__PURE__ */ jsx(
                SearchableSelect,
                {
                  value: clienteFilter,
                  onChange: (label) => setClienteFilter(label),
                  options: clienteOptions,
                  getOptionLabel: (c) => c.nome,
                  getOptionValue: (c) => c.id,
                  placeholder: t("painel.comercial.reservarMaterial.filterClient")
                }
              ) }),
              /* @__PURE__ */ jsx("div", { className: "w-48", children: /* @__PURE__ */ jsx(
                SearchableSelect,
                {
                  value: statusFilter,
                  onChange: (label) => setStatusFilter(label),
                  options: statusOptions,
                  getOptionLabel: (o) => o.nome,
                  getOptionValue: (o) => o.id,
                  placeholder: t("painel.comercial.reservarMaterial.filterStatus")
                }
              ) }),
              tab === "vasilhames" ? /* @__PURE__ */ jsx("div", { className: "w-48", children: /* @__PURE__ */ jsx(
                SearchableSelect,
                {
                  value: patioFilterLabel,
                  onChange: (label) => {
                    const opt = patioOptions.find((o) => o.nome === label);
                    if (opt) setPatioScope(opt.id);
                  },
                  options: patioOptions,
                  getOptionLabel: (o) => o.nome,
                  getOptionValue: (o) => o.id,
                  placeholder: t(
                    "painel.comercial.reservarMaterial.vasilhames.filterPatio.placeholder"
                  )
                }
              ) }) : null
            ] })
          ] }),
          /* @__PURE__ */ jsx(
            TabsContent,
            {
              value: "embalados",
              className: "flex-1 min-h-0 mt-4 overflow-hidden data-[state=inactive]:hidden",
              children: /* @__PURE__ */ jsx("div", { className: "bg-card rounded-xl border border-border shadow-sm flex flex-col h-full min-h-0 overflow-hidden", children: filteredRows.length === 0 ? /* @__PURE__ */ jsx("div", { className: "flex-1 flex items-center justify-center p-8 text-center text-sm text-muted-foreground", children: t("painel.comercial.reservarMaterial.empty") }) : /* @__PURE__ */ jsx("div", { className: "overflow-auto flex-1 min-h-0", children: /* @__PURE__ */ jsxs("table", { className: "w-full text-sm", children: [
                /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { className: "text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10", children: [
                  /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap", children: t("painel.comercial.reservarMaterial.columns.entradaId") }),
                  /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap", children: t("painel.comercial.reservarMaterial.columns.cod") }),
                  /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium", children: t("painel.comercial.reservarMaterial.columns.produto") }),
                  /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap", children: t("painel.comercial.reservarMaterial.columns.cliente") }),
                  /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap", children: t("painel.comercial.reservarMaterial.columns.lote") }),
                  /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium text-right whitespace-nowrap", children: t("painel.comercial.reservarMaterial.columns.saldoAtual") }),
                  /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium text-right whitespace-nowrap", children: t("painel.comercial.reservarMaterial.columns.reservado") }),
                  /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium text-right whitespace-nowrap", children: t("painel.comercial.reservarMaterial.columns.saldoFinal") }),
                  /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium text-center whitespace-nowrap", children: t("painel.comercial.reservarMaterial.columns.unidade") }),
                  /* @__PURE__ */ jsx("th", { className: "px-4 py-3 font-medium text-center whitespace-nowrap", children: t("common.actions") })
                ] }) }),
                /* @__PURE__ */ jsx("tbody", { children: filteredRows.map((row, i) => /* @__PURE__ */ jsxs(
                  "tr",
                  {
                    className: `border-b border-border last:border-0 hover:bg-muted/40 transition-colors ${i % 2 === 1 ? "bg-muted/20" : ""}`,
                    children: [
                      /* @__PURE__ */ jsx("td", { className: "px-4 py-3 align-middle font-medium text-primary whitespace-nowrap", children: row.estoqueDisplay }),
                      /* @__PURE__ */ jsx("td", { className: "px-4 py-3 align-middle text-muted-foreground whitespace-nowrap", children: row.codigo }),
                      /* @__PURE__ */ jsx("td", { className: "px-4 py-3 align-middle text-foreground", children: row.produto }),
                      /* @__PURE__ */ jsx("td", { className: "px-4 py-3 align-middle text-muted-foreground whitespace-nowrap", children: row.clienteNome }),
                      /* @__PURE__ */ jsx("td", { className: "px-4 py-3 align-middle text-muted-foreground whitespace-nowrap", children: row.lote }),
                      /* @__PURE__ */ jsx("td", { className: "px-4 py-3 align-middle text-right", children: /* @__PURE__ */ jsx(SaldoBadge, { tone: "blue", children: formatQty(row.saldoAtual, row.unidade) }) }),
                      /* @__PURE__ */ jsx("td", { className: "px-4 py-3 align-middle text-right", children: /* @__PURE__ */ jsx(SaldoBadge, { tone: row.saldoReservado > 0 ? "amber" : "muted", children: formatQty(row.saldoReservado, row.unidade) }) }),
                      /* @__PURE__ */ jsx("td", { className: "px-4 py-3 align-middle text-right", children: /* @__PURE__ */ jsx(SaldoBadge, { tone: "green", children: formatQty(row.saldoFinal, row.unidade) }) }),
                      /* @__PURE__ */ jsx("td", { className: "px-4 py-3 align-middle text-center text-muted-foreground whitespace-nowrap", children: row.unidade }),
                      /* @__PURE__ */ jsx("td", { className: "px-4 py-3 align-middle", children: /* @__PURE__ */ jsxs("div", { className: "flex items-center justify-center gap-1 whitespace-nowrap", children: [
                        /* @__PURE__ */ jsx(Can, { anyOf: ["painel_comercial_reserva.edit", "painel_comercial_reserva.create"], children: /* @__PURE__ */ jsx(RowActionButton, { title: t("buttons.edit"), onClick: () => setEditRow(row), children: /* @__PURE__ */ jsx(Pencil, {}) }) }),
                        /* @__PURE__ */ jsx(RowActionButton, { title: t("common.view"), onClick: () => setViewRow(row), children: /* @__PURE__ */ jsx(Eye, {}) })
                      ] }) })
                    ]
                  },
                  row.id
                )) })
              ] }) }) })
            }
          ),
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
                  user,
                  onReload: loadData,
                  showDataSaida: patioScope === "todos"
                }
              )
            }
          )
        ]
      }
    ),
    /* @__PURE__ */ jsx(
      ReservaEditModal,
      {
        open: !!editRow,
        row: editRow,
        reservas,
        onClose: () => setEditRow(null),
        onCreate: handleCreateReserva,
        onUpdate: handleUpdateReserva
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
    )
  ] });
}
function SaldoBadge({ children, tone }) {
  const tones = {
    blue: "bg-sky-50 text-sky-700 border-sky-200",
    amber: "bg-amber-50 text-amber-700 border-amber-200",
    green: "bg-emerald-50 text-emerald-700 border-emerald-200",
    muted: "bg-slate-50 text-slate-600 border-slate-200"
  };
  return /* @__PURE__ */ jsx(
    "span",
    {
      className: `inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border tabular-nums ${tones[tone] || tones.blue}`,
      children
    }
  );
}
export {
  ReservarMaterial as default
};
