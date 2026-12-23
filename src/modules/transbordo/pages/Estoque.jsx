import { useState, useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { entities } from '@transbordo/services/entities';
import { Search, Eye, Pencil, Trash2, Scale, Lock, Unlock } from "lucide-react";
import { Input } from "@shared/components/ui/input";
import { RowActionButton } from "@shared/components/ui/RowActionButton";
import { Switch } from "@shared/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@shared/components/ui/alert-dialog";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import EstoqueEditModal from "@transbordo/components/estoque/EstoqueEditModal";
import EstoqueViewDialog from "@transbordo/components/estoque/EstoqueViewDialog";
import EstoqueAjusteSaldoModal from "@transbordo/components/estoque/EstoqueAjusteSaldoModal";
import ConciliacaoEstoqueSection from "@transbordo/components/estoque/ConciliacaoEstoqueSection";
import LotBlockedIndicator from "@shared/components/estoque/LotBlockedIndicator";
import BloquearLoteModal from "@shared/components/estoque/BloquearLoteModal";
import DesbloquearLoteModal from "@shared/components/estoque/DesbloquearLoteModal";
import {
  listBloqueiosAtivos,
  peekBloqueiosAtivos,
  indexBloqueiosAtivos,
  getResumoBloqueioEstoque,
} from "@shared/lib/bloqueiosSaldo";
import { useInternalAuth as useAuth } from "@/lib/InternalAuthContext";
import { useDebouncedValue } from "@shared/hooks/useDebouncedValue";
import { isAdminUser } from "@industrializacao/lib/permissions";
import { useToast } from "@shared/components/ui/use-toast";
import { listAllAjustesManuais } from "@transbordo/lib/estoqueAjusteManual";
import { buildEntradaCodigoById } from "@transbordo/lib/entradaCodigo";
import { formatEstoqueCodigo } from "@transbordo/lib/estoqueCodigo";
import { formatVolume, formatCurrency, formatQuantidade } from "@transbordo/lib/format";
import { persistDeclaredVolumeDecimals } from "@transbordo/lib/declaredVolume";
import {
  computeEstoqueSaldo,
  computeEstoqueQuantidadesPorLocal,
  createEstoqueSaldoContext,
  getEstoqueQuantidade,
  getEstoqueUnidadeEntrada,
  valorNaUnidadeEntrada,
  isUnidadeVolumeEntrada,
  hydrateEstoqueFiscal,
  somaLocaisEstoque,
} from "@transbordo/lib/estoqueSaldo";
import {
  invalidateTransbordoWorkspaceCache,
  loadTransbordoWorkspaceLists,
  patchTransbordoWorkspaceEstoque,
  peekTransbordoWorkspaceLists,
} from "@transbordo/services/transbordoWorkspace";
import {
  entradaByIdMap,
  isMateriaPrimaIndustrializacao,
} from "@transbordo/lib/materiaPrimaIndustrializacao";
import { isEstoqueProdutoAcabadoIndustrializacao } from "@transbordo/lib/produtoAcabadoIndustrializacao";
import { listRecipesGrouped } from "@industrializacao/hooks/useRecipes";
import { reconcileVasilhamesFromEntradas } from "@transbordo/lib/syncVasilhamesFromEntrada";
import { uniqueClientesByNome } from "@painel/lib/recebimentoCatalog";
import { ESTOQUE_STATUS_WMS_EVENT } from "@transbordo/lib/saidaStatusWms";
import { buildEstoqueView } from "@transbordo/lib/estoqueView";
import { useSubmitGuard } from "@/shared/hooks/useSubmitGuard";
import { peekScrollAnchor, scheduleScrollRestore } from "@shared/lib/preserveScroll";

const STATUS_OPTIONS = [
  { value: "all", label: "Todos" },
  { value: "ok", label: "OK" },
  { value: "nok", label: "NOK" },
];

const SALDO_OPTIONS = [
  { value: "all", label: "Todos" },
  { value: "com_saldo", label: "Com saldo" },
  { value: "sem_saldo", label: "Sem saldo" },
];

const nullIfEmpty = (v) => (v === "" || v === undefined ? null : v);

/** Cede o frame para a transição de rota pintar antes do cálculo pesado. */
function yieldToPaint() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => setTimeout(resolve, 0));
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function formatValorNaUnidadeEntrada(estoqueItem, valorEntrada) {
  const valor = Number(valorEntrada) || 0;
  if (isUnidadeVolumeEntrada(getEstoqueUnidadeEntrada(estoqueItem))) {
    return formatVolume(valor, { empty: "-" });
  }
  return formatQuantidade(valor, { empty: "-" });
}

const SKELETON_ROWS = 6;

function LoadingRows({ columns }) {
  return Array.from({ length: SKELETON_ROWS }, (_, i) => (
    <tr key={`sk-${i}`} className="border-b border-border last:border-0" aria-hidden="true">
      {Array.from({ length: columns }, (__, j) => (
        <td key={j} className="px-5 py-3">
          <div className="h-4 w-full max-w-[9rem] rounded bg-muted animate-pulse" />
        </td>
      ))}
    </tr>
  ));
}

function SaldoBadge({ children, tone }) {
  const tones = {
    blue: "bg-sky-100 text-sky-800",
    red: "bg-red-100 text-red-700",
    green: "bg-green-100 text-green-700",
    muted: "bg-muted text-muted-foreground",
  };
  return (
    <span
      className={`inline-flex px-2.5 py-1 rounded-full text-xs font-semibold tabular-nums ${
        tones[tone] || tones.blue
      }`}
    >
      {children}
    </span>
  );
}

function statusFilterFromSearchParams(searchParams) {
  const raw = String(searchParams.get("status_wms") || "")
    .trim()
    .toLowerCase();
  if (raw === "nok") return "NOK";
  if (raw === "ok") return "OK";
  if (raw === "all" || raw === "todos") return "Todos";
  return "";
}

export default function Estoque() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [searchParams] = useSearchParams();
  const isAdmin = isAdminUser(user);
  const [estoque, setEstoque] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [entradas, setEntradas] = useState([]);
  const [transbordos, setTransbordos] = useState([]);
  const [saidas, setSaidas] = useState([]);
  const [vasilhames, setVasilhames] = useState([]);
  const [ajustesManuais, setAjustesManuais] = useState([]);
  const [bloqueiosAtivos, setBloqueiosAtivos] = useState(() => peekBloqueiosAtivos() || []);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(() =>
    statusFilterFromSearchParams(searchParams)
  );
  const [clienteFilter, setClienteFilter] = useState("");
  const [saldoFilter, setSaldoFilter] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [viewItem, setViewItem] = useState(null);
  const [viewOpen, setViewOpen] = useState(false);
  const [ajusteItem, setAjusteItem] = useState(null);
  const [ajusteOpen, setAjusteOpen] = useState(false);
  const [blockTarget, setBlockTarget] = useState(null);
  const [unblockTarget, setUnblockTarget] = useState(null);
  const [deleteId, setDeleteId] = useState(null);
  const [loading, setLoading] = useState(true);
  const { busy: submitBusy, run: runSubmit } = useSubmitGuard();

  // Sequência de carga: descarta respostas de cargas antigas (ex.: reload silencioso
  // disparado por uma edição enquanto o auto-reparo ainda estava em andamento).
  const loadSeqRef = useRef(0);
  const entradasRef = useRef([]);
  entradasRef.current = entradas;
  const recipesRef = useRef([]);

  const applyView = (view) => {
    setEstoque(view.estoque);
    setTransbordos(view.transbordos);
    setSaidas(view.saidas);
    setVasilhames(view.vasilhames);
  };

  /**
   * Fora do caminho crítico: códigos E00N / filtro MP (entradas) e auto-reparo
   * de vasilhames de entrada. A tela já está visível quando isto roda.
   */
  async function syncEntradasInBackground(workspace, seq) {
    const isCurrent = () => seq === loadSeqRef.current;
    try {
      const [ents, prods] = await Promise.all([
        entities.entradas.list(),
        entities.produtos.list(),
      ]);
      if (!isCurrent()) return;
      setEntradas(ents);

      // Safety net: espelhos de MP identificados só pela entrada-pai.
      const entradasPorId = entradaByIdMap(ents);
      setEstoque((prev) => {
        const next = prev.filter(
          (e) =>
            !isMateriaPrimaIndustrializacao(
              e,
              entradasPorId.get(String(e?.entrada_id))
            ) && !isEstoqueProdutoAcabadoIndustrializacao(e, recipesRef.current)
        );
        return next.length === prev.length ? prev : next;
      });

      const healed = await reconcileVasilhamesFromEntradas({
        entradas: ents,
        estoque: workspace.estoque,
        vasilhames: workspace.vasilhames,
        produtos: prods,
      });
      if (healed.changed && isCurrent()) {
        await loadData({ silent: true, reconcile: false });
      }
    } catch (err) {
      console.error("[Transbordo] Falha ao sincronizar entradas/vasilhames:", err);
    }
  }

  const loadData = async ({
    silent = false,
    reconcile = true,
    ajustes: ajustesOverride,
  } = {}) => {
    const seq = ++loadSeqRef.current;
    const isCurrent = () => seq === loadSeqRef.current;

    // Após gravação local: limpa o cache para forçar dados frescos.
    // Na abertura da tela NÃO invalidamos — o peek pinta na hora e a
    // revalidação roda em paralelo sem apagar o snapshot.
    if (silent) invalidateTransbordoWorkspaceCache();

    const cached = silent ? null : peekTransbordoWorkspaceLists();
    // force:true revalida ao abrir (outras telas podem ter gravado sem invalidar),
    // mas sem apagar o peek — a tela pinta na hora e atualiza quando a rede volta.
    const recipesRequest = listRecipesGrouped().catch(() => []);
    const request = Promise.all([
      loadTransbordoWorkspaceLists({ force: true }),
      entities.clientes.list(),
      ajustesOverride
        ? Promise.resolve(ajustesOverride)
        : listAllAjustesManuais().catch(() => []),
      listBloqueiosAtivos({ force: silent }).catch(() => []),
      recipesRequest,
    ]);

    // Stale-while-revalidate: cede o frame (rota pinta) e só então calcula.
    // Peek usa ajustes já em memória (podem estar vazios na 1ª pintura).
    if (cached) {
      setLoading(false);
      await yieldToPaint();
      if (!isCurrent()) return;
      const recipesPeek = await recipesRequest;
      if (!isCurrent()) return;
      recipesRef.current = recipesPeek || [];
      const cachedView = await buildEstoqueView(cached, entradasRef.current, {
        isCurrent,
        ajustes: ajustesOverride || ajustesManuais,
        recipes: recipesRef.current,
      });
      if (!isCurrent() || !cachedView) return;
      applyView(cachedView);
    } else if (!silent) {
      setLoading(true);
    }

    try {
      const [workspace, cliens, ajustesRows, bloqueiosRows, recipesRows] =
        await request;
      if (!isCurrent()) return;
      recipesRef.current = recipesRows || [];
      setAjustesManuais(ajustesRows || []);
      setBloqueiosAtivos(bloqueiosRows || []);

      // Mesmo objeto do peek (revalidate reaproveitou in-flight): não recalcula.
      const sameSnapshot = Boolean(cached && workspace === cached);
      if (!sameSnapshot) {
        await yieldToPaint();
        if (!isCurrent()) return;
        const view = await buildEstoqueView(workspace, entradasRef.current, {
          isCurrent,
          ajustes: ajustesRows || [],
          recipes: recipesRef.current,
        });
        if (!isCurrent() || !view) return;
        void persistDeclaredVolumeDecimals(view.volumes);
        applyView(view);
      } else if (cached && (ajustesRows || []).length > 0) {
        // Peek pintou sem ledger: recalcula com ajustes frescos.
        const view = await buildEstoqueView(workspace, entradasRef.current, {
          isCurrent,
          ajustes: ajustesRows || [],
          recipes: recipesRef.current,
        });
        if (!isCurrent() || !view) return;
        applyView(view);
      }
      setClientes(uniqueClientesByNome(cliens));
      setLoading(false);

      // Entradas + auto-reparo sem bloquear a tela.
      if (reconcile) void syncEntradasInBackground(workspace, seq);
    } catch {
      if (!silent && isCurrent() && !cached) setEstoque([]);
    } finally {
      if (!silent && isCurrent()) setLoading(false);
    }
  };

  const bloqueiosIndex = useMemo(
    () => indexBloqueiosAtivos(bloqueiosAtivos),
    [bloqueiosAtivos]
  );

  const reloadBloqueios = () => {
    listBloqueiosAtivos({ force: true })
      .then((rows) => setBloqueiosAtivos(rows || []))
      .catch(() => {});
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    const next = statusFilterFromSearchParams(searchParams);
    if (next) setStatusFilter(next);
  }, [searchParams]);

  /** Código da entrada (E001…), para rastrear a origem. */
  const entradaIdMap = useMemo(() => buildEntradaCodigoById(entradas), [entradas]);

  const getEstoqueEntradaLabel = (e) => {
    if (e?.entrada_id && entradaIdMap[e.entrada_id]) {
      return entradaIdMap[e.entrada_id];
    }
    return e?.entrada_codigo || "-";
  };

  const debouncedSearch = useDebouncedValue(search, 250);

  const filtered = useMemo(() => {
    const q = debouncedSearch.toLowerCase().trim();
    return estoque
      .filter((e) => {
        const entradaLabel = (
          e?.entrada_id && entradaIdMap[e.entrada_id]
            ? entradaIdMap[e.entrada_id]
            : e?.entrada_codigo || "-"
        ).toLowerCase();
        const codigoEstoque = formatEstoqueCodigo(e.codigo_estoque).toLowerCase();
        const matchSearch =
          !q ||
          codigoEstoque.includes(q) ||
          entradaLabel.includes(q) ||
          e.entrada_codigo?.toLowerCase().includes(q) ||
          e.produto_codigo?.toLowerCase().includes(q) ||
          e.produto_nome?.toLowerCase().includes(q) ||
          e.cliente_nome?.toLowerCase().includes(q) ||
          e.lote?.toLowerCase().includes(q) ||
          e.nota_fiscal?.toLowerCase().includes(q) ||
          e.nota_fiscal_troca?.toLowerCase().includes(q);

        const matchStatus =
          !statusFilter ||
          statusFilter === "Todos" ||
          (statusFilter === "OK" && e.status_wms) ||
          (statusFilter === "NOK" && !e.status_wms);

        const matchCliente =
          !clienteFilter ||
          clienteFilter === "Todos os clientes" ||
          e.cliente_nome === clienteFilter;

        // Mesmo critério visual da coluna Saldo Atual (embalado + tanque + tanka).
        const saldoAtual =
          e?.locaisSaldo != null
            ? somaLocaisEstoque(e.locaisSaldo)
            : valorNaUnidadeEntrada(e, Number(e.saldo_atual) || 0);
        const matchSaldo =
          !saldoFilter ||
          saldoFilter === "Todos" ||
          (saldoFilter === "Com saldo" && saldoAtual > 0) ||
          (saldoFilter === "Sem saldo" && saldoAtual <= 0);

        return matchSearch && matchStatus && matchCliente && matchSaldo;
      })
      .sort((a, b) => {
        const ca = Number(a.codigo_estoque) || 0;
        const cb = Number(b.codigo_estoque) || 0;
        if (ca !== cb) return cb - ca; // mais novo (maior ID) no topo
        return String(b.id || "").localeCompare(String(a.id || ""));
      });
  }, [estoque, debouncedSearch, statusFilter, clienteFilter, saldoFilter, entradaIdMap]);

  const saldoCtx = useMemo(
    () =>
      createEstoqueSaldoContext(
        transbordos,
        saidas,
        vasilhames,
        ajustesManuais,
        estoque
      ),
    [transbordos, saidas, vasilhames, ajustesManuais, estoque]
  );

  /**
   * Saldos por local: preferem o breakdown já calculado em buildEstoqueView
   * (`locaisSaldo`). Só recalcula linhas que perderam o campo (ex.: patch WMS
   * legado) — filtrar/buscar não dispara o cálculo pesado de novo.
   */
  const locaisMap = useMemo(() => {
    const map = new Map();
    const ordered = [...(estoque || [])].sort((a, b) => {
      const ca = Number(a?.codigo_estoque) || 0;
      const cb = Number(b?.codigo_estoque) || 0;
      if (ca !== cb) return ca - cb;
      return String(a?.id || "").localeCompare(String(b?.id || ""));
    });

    // Se todas as linhas já vieram de buildEstoqueView com o mesmo claim pass,
    // reutiliza. Misturar locaisSaldo com recálculo parcial quebraria o teto.
    const allHaveLocais =
      ordered.length > 0 && ordered.every((e) => e?.locaisSaldo != null);
    if (allHaveLocais) {
      for (const e of ordered) map.set(e.id, e.locaisSaldo);
      return map;
    }

    saldoCtx?.claimedLitersByVasilhameId?.clear();
    for (const e of ordered) {
      const locais = computeEstoqueQuantidadesPorLocal(e, {
        transbordos,
        vasilhames,
        saidas,
        saldo: e.saldo_atual,
        saldoCtx,
      });
      map.set(e.id, locais);
    }
    return map;
  }, [estoque, transbordos, vasilhames, saidas, saldoCtx]);

  const { totalSaldo, totalCusto } = useMemo(
    () =>
      filtered.reduce(
        (acc, e) => {
          // Totais seguem o Saldo Atual da grade (= embalado + tanque + tanka).
          const locais = locaisMap.get(e.id);
          const saldo =
            locais != null
              ? somaLocaisEstoque(locais)
              : valorNaUnidadeEntrada(e, Number(e.saldo_atual) || 0);
          acc.totalSaldo += saldo;
          acc.totalCusto += saldo * (e.preco_unitario || 0);
          return acc;
        },
        { totalSaldo: 0, totalCusto: 0 }
      ),
    [filtered, locaisMap]
  );

  const handleEdit = (item) => {
    setEditingItem(item);
    setEditOpen(true);
  };

  const handleView = (item) => {
    setViewItem(item);
    setViewOpen(true);
  };

  const handleAjuste = (item) => {
    if (!isAdmin) return;
    setAjusteItem(item);
    setAjusteOpen(true);
  };

  const handleAjusteSuccess = async () => {
    setAjusteOpen(false);
    setAjusteItem(null);
    toast({
      title: "Ajuste realizado",
      description: "O saldo foi atualizado e o movimento registrado.",
    });
    // Não chamar syncEstoqueSaldos aqui: ele recalcula sem o ledger e
    // sobrescreve saldo_final, anulando o ajuste embalado na UI.
    const ajustes = await listAllAjustesManuais().catch(() => []);
    setAjustesManuais(ajustes);
    await loadData({ silent: true, ajustes });
  };

  const handleEditSave = async (data) => {
    const item = editingItem;
    if (!item?.id) {
      throw new Error("Registro de estoque inválido para edição.");
    }

    const quantidade = Number(data.quantidade) || 0;
    const preco = Number(data.preco_unitario) || 0;

    const lotes =
      Array.isArray(item.lotes) && item.lotes.length > 0
        ? item.lotes.map((l, i) =>
            i === 0
              ? {
                  ...l,
                  nota_fiscal: data.nota_fiscal,
                  nota_fiscal_troca: data.nota_fiscal_troca,
                  lote: data.lote,
                  quantidade,
                  unidade_medida: data.unidade_medida,
                  data_fabricacao: data.data_fabricacao,
                  data_validade: data.data_validade,
                  preco_unitario: preco,
                  tipo_embalagem: data.tipo_embalagem,
                  peso_liquido: data.peso_liquido,
                  quantidade_embalagens: data.quantidade_embalagens,
                }
              : l
          )
        : [
            {
              produto_id: item.produto_id,
              produto_nome: item.produto_nome,
              produto_codigo: item.produto_codigo,
              nota_fiscal: data.nota_fiscal,
              nota_fiscal_troca: data.nota_fiscal_troca,
              lote: data.lote,
              densidade: item.densidade,
              quantidade,
              unidade_medida: data.unidade_medida,
              data_fabricacao: data.data_fabricacao,
              data_validade: data.data_validade,
              preco_unitario: preco,
              embalado: item.embalado || false,
              tipo_embalagem: data.tipo_embalagem,
              peso_liquido: data.peso_liquido,
              quantidade_embalagens: data.quantidade_embalagens,
            },
          ];

    const provisional = {
      ...item,
      saldo_inicial: quantidade,
      quantidade,
      unidade_medida: data.unidade_medida,
      lotes,
    };
    const saldo_final = valorNaUnidadeEntrada(
      provisional,
      computeEstoqueSaldo(
        provisional,
        transbordos,
        saidas,
        vasilhames,
        saldoCtx
      )
    );

    const payload = {
      nota_fiscal: data.nota_fiscal,
      nota_fiscal_troca: nullIfEmpty(data.nota_fiscal_troca),
      lote: data.lote,
      saldo_inicial: quantidade,
      quantidade,
      unidade_medida: data.unidade_medida,
      data_fabricacao: nullIfEmpty(data.data_fabricacao),
      data_validade: nullIfEmpty(data.data_validade),
      preco_unitario: preco,
      custo_total: saldo_final * preco,
      saldo_final,
      saldo_atual: saldo_final,
      tipo_embalagem: item.embalado ? data.tipo_embalagem || null : null,
      peso_liquido: item.embalado ? data.peso_liquido : null,
      quantidade_embalagens: item.embalado ? data.quantidade_embalagens : null,
      lotes,
    };

    try {
      await entities.estoque.update(item.id, payload);
    } catch (err) {
      const msg = String(err?.message || "").toLowerCase();
      // Coluna ausente / schema cache desatualizado: mantém troca no JSONB lotes
      const missingTrocaCol =
        msg.includes("nota_fiscal_troca") ||
        (msg.includes("schema cache") && "nota_fiscal_troca" in payload);
      if (missingTrocaCol) {
        const { nota_fiscal_troca: _ignored, ...payloadSemColuna } = payload;
        await entities.estoque.update(item.id, payloadSemColuna);
      } else {
        throw err;
      }
    }

    // Fecha o modal antes do refresh para evitar flash / estado preso em "Salvando..."
    setEditOpen(false);
    setEditingItem(null);

    setEstoque((prev) =>
      prev.map((e) =>
        e.id === item.id
          ? hydrateEstoqueFiscal({
              ...e,
              ...payload,
              saldo_inicial: quantidade,
              quantidade,
              saldo_final,
              saldo_atual: saldo_final,
            })
          : e
      )
    );

    await loadData({ silent: true });
  };

  const handleDelete = () => runSubmit(async () => {
    const id = deleteId;
    const snap = peekScrollAnchor();
    setDeleteId(null);
    setEstoque((prev) => prev.filter((e) => e.id !== id));
    try {
      await entities.estoque.delete(id);
      await loadData({ silent: true });
    } catch {
      await loadData({ silent: true });
    }
    scheduleScrollRestore(snap);
  });

  const handleToggleWms = async (item, newValue) => {
    setEstoque((prev) =>
      prev.map((e) =>
        e.id === item.id ? { ...e, status_wms: newValue } : e
      )
    );
    try {
      await entities.estoque.update(item.id, { status_wms: newValue });
      // Mantém o cache do workspace alinhado para a Saída remover o alerta NOK
      // do item correspondente assim que o Status WMS for marcado como OK.
      patchTransbordoWorkspaceEstoque(item.id, { status_wms: newValue });
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent(ESTOQUE_STATUS_WMS_EVENT, {
            detail: { id: item.id, status_wms: newValue },
          })
        );
      }
    } catch {
      setEstoque((prev) =>
        prev.map((e) =>
          e.id === item.id ? { ...e, status_wms: item.status_wms } : e
        )
      );
    }
  };

  const clienteFilterOptions = useMemo(
    () => [
      { id: "all", nome: "Todos os clientes" },
      ...uniqueClientesByNome(clientes),
    ],
    [clientes]
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden gap-4">
      <div className="shrink-0 space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-foreground leading-tight">Estoque</h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              {filtered.length} registro(s) em estoque
            </p>
          </div>
        </div>

        <ConciliacaoEstoqueSection estoqueItems={estoque} />

        {/* Filters */}
        <div className="flex items-center gap-4 flex-wrap">
          <div className="relative flex-1 min-w-[260px] max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por ID, entrada, código, produto, cliente ou lote..."
              className="pl-10 bg-card"
            />
          </div>
          <div className="w-44">
            <SearchableSelect
              value={statusFilter}
              onChange={(label) => setStatusFilter(label)}
              options={STATUS_OPTIONS}
              getOptionLabel={(o) => o.label}
              getOptionValue={(o) => o.value}
              placeholder="Status WMS"
            />
          </div>
          <div className="w-56">
            <SearchableSelect
              value={clienteFilter}
              onChange={(label) => setClienteFilter(label)}
              options={clienteFilterOptions}
              getOptionLabel={(c) => c.nome}
              getOptionValue={(c) => c.id}
              placeholder="Todos os clientes"
            />
          </div>
          <div className="w-44">
            <SearchableSelect
              value={saldoFilter}
              onChange={(label) => setSaldoFilter(label)}
              options={SALDO_OPTIONS}
              getOptionLabel={(o) => o.label}
              getOptionValue={(o) => o.value}
              placeholder="Saldo"
            />
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-card rounded-xl border border-border shadow-sm flex flex-col flex-1 min-h-0 overflow-hidden">
        <div className="overflow-auto flex-1 min-h-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10">
                <th className="px-5 py-3 font-medium">ID</th>
                <th className="px-5 py-3 font-medium">Entrada</th>
                <th className="px-5 py-3 font-medium">Produto</th>
                <th className="px-5 py-3 font-medium whitespace-nowrap">Cliente</th>
                <th className="px-5 py-3 font-medium">Lote</th>
                <th className="px-5 py-3 font-medium text-center align-middle">Saldo Inicial</th>
                <th className="px-5 py-3 font-medium text-center align-middle">Saldo Embalado</th>
                <th className="px-5 py-3 font-medium text-center align-middle">Saldo Tanque</th>
                <th className="px-5 py-3 font-medium text-center align-middle">Saldo Tanka</th>
                <th className="px-5 py-3 font-medium text-center align-middle">Saldo Atual</th>
                <th className="px-5 py-3 font-medium">Unidade</th>
                <th className="px-5 py-3 font-medium">Status WMS</th>
                <th className="px-5 py-3 font-medium">Ações</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <LoadingRows columns={13} />
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={13} className="px-5 py-8 text-center text-muted-foreground">
                    Nenhum registro de estoque encontrado.
                  </td>
                </tr>
              ) : (
                filtered.map((e, i) => {
                  // Usa locais pré-computados para as colunas de breakdown.
                  // Embalado = entrada embalada residual + destinos bombona/tambor/IBC.
                  // Tanque/tanka = tanque clássico e tankagem; unitários vão em Embalado.
                  // Saldo Atual = embalado + tanque + tanka (físico disponível).
                  const locais = locaisMap.get(e.id) ?? null;
                  const saldoEmbaladoEntrada = locais?.patio ?? 0;
                  const saldoTanqueEntrada = locais?.vasilhames ?? 0;
                  const saldoTankaEntrada = locais?.tankas ?? 0;
                  const qtdOp = getEstoqueQuantidade(e);
                  const saldoInicialEntrada = valorNaUnidadeEntrada(e, qtdOp);
                  const saldoAtualEntrada =
                    locais != null
                      ? somaLocaisEstoque(locais)
                      : valorNaUnidadeEntrada(e, Number(e.saldo_atual) || 0);
                  const saldoZerado = saldoAtualEntrada <= 0;
                  const unidadeEntrada = getEstoqueUnidadeEntrada(e);
                  const resumoBloq = getResumoBloqueioEstoque(bloqueiosIndex, e);
                  const isBloqueadoItem = Boolean(e.bloqueado || resumoBloq.hasAny);
                  const canAddMoreBlock = !resumoBloq.hasTotalBlock;
                  return (
                  <tr key={e.id}
                    className={`border-b border-border last:border-0 hover:bg-muted/40 transition-colors ${
                      i % 2 === 1 ? "bg-muted/40/30" : ""
                    } ${saldoZerado ? "opacity-50" : ""}`}
                  >
                    <td className="px-5 py-3 font-medium text-primary">
                      {formatEstoqueCodigo(e.codigo_estoque)}
                    </td>
                    <td className="px-5 py-3 font-medium text-foreground">
                      {getEstoqueEntradaLabel(e)}
                    </td>
                    <td className="px-5 py-3 text-foreground max-w-[28rem]" title={[e.produto_codigo, e.produto_nome].filter(Boolean).join(" - ") || undefined}>
                      {e.produto_codigo && e.produto_nome
                        ? `${e.produto_codigo} - ${e.produto_nome}`
                        : e.produto_codigo || e.produto_nome || "-"}
                    </td>
                    <td className="px-5 py-3 text-muted-foreground whitespace-nowrap">{e.cliente_nome || "-"}</td>
                    <td className="px-5 py-3 text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        {e.lote || "-"}
                        {isBloqueadoItem ? (
                          <LotBlockedIndicator
                            title={
                              e.bloqueio_motivo
                                ? `Bloqueado: ${e.bloqueio_motivo}`
                                : undefined
                            }
                          />
                        ) : null}
                      </span>
                    </td>
                    {/* Saldo Inicial */}
                    <td className="px-5 py-3 text-center align-middle">
                      <div className="flex items-center justify-center">
                        <SaldoBadge tone="blue">
                          {formatValorNaUnidadeEntrada(e, saldoInicialEntrada)}
                        </SaldoBadge>
                      </div>
                    </td>
                    {/* Saldo Embalado (pátio) */}
                    <td className="px-5 py-3 text-center align-middle">
                      <div className="flex flex-col items-center justify-center">
                        <SaldoBadge tone={saldoEmbaladoEntrada > 0 ? "blue" : "muted"}>
                          {saldoEmbaladoEntrada > 0
                            ? formatValorNaUnidadeEntrada(e, saldoEmbaladoEntrada)
                            : "—"}
                        </SaldoBadge>
                        {resumoBloq.embalado > 0 ? (
                          <span
                            className="text-[11px] font-medium text-red-600 dark:text-red-400 leading-tight mt-0.5 tabular-nums whitespace-nowrap"
                            title="Quantidade bloqueada em embalado"
                          >
                            Bloq: {formatValorNaUnidadeEntrada(e, resumoBloq.embalado)}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    {/* Saldo Tanque (vasilhames) */}
                    <td className="px-5 py-3 text-center align-middle">
                      <div className="flex flex-col items-center justify-center">
                        <SaldoBadge tone={saldoTanqueEntrada > 0 ? "blue" : "muted"}>
                          {saldoTanqueEntrada > 0
                            ? formatValorNaUnidadeEntrada(e, saldoTanqueEntrada)
                            : "—"}
                        </SaldoBadge>
                        {resumoBloq.tanque > 0 ? (
                          <span
                            className="text-[11px] font-medium text-red-600 dark:text-red-400 leading-tight mt-0.5 tabular-nums whitespace-nowrap"
                            title="Quantidade bloqueada em tanque"
                          >
                            Bloq: {formatValorNaUnidadeEntrada(e, resumoBloq.tanque)}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    {/* Saldo Tanka (isotanques) */}
                    <td className="px-5 py-3 text-center align-middle">
                      <div className="flex flex-col items-center justify-center">
                        <SaldoBadge tone={saldoTankaEntrada > 0 ? "blue" : "muted"}>
                          {saldoTankaEntrada > 0
                            ? formatValorNaUnidadeEntrada(e, saldoTankaEntrada)
                            : "—"}
                        </SaldoBadge>
                        {resumoBloq.tanka > 0 ? (
                          <span
                            className="text-[11px] font-medium text-red-600 dark:text-red-400 leading-tight mt-0.5 tabular-nums whitespace-nowrap"
                            title="Quantidade bloqueada em tanka"
                          >
                            Bloq: {formatValorNaUnidadeEntrada(e, resumoBloq.tanka)}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    {/* Saldo Atual */}
                    <td className="px-5 py-3 text-center align-middle">
                      <div className="flex items-center justify-center">
                        <SaldoBadge tone="green">
                          {formatValorNaUnidadeEntrada(e, saldoAtualEntrada)}
                        </SaldoBadge>
                      </div>
                    </td>
                    <td className="px-5 py-3 text-muted-foreground">
                      {unidadeEntrada}
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={!!e.status_wms}
                          onCheckedChange={(checked) => handleToggleWms(e, checked)}
                          className={
                            e.status_wms
                              ? "data-[state=checked]:bg-green-500"
                              : "data-[state=unchecked]:bg-orange-400"
                          }
                          title={e.status_wms ? "OK — clique para NOK" : "NOK — clique para OK"}
                        />
                        <span
                          className={`text-xs font-semibold ${
                            e.status_wms ? "text-green-600" : "text-orange-600"
                          }`}
                        >
                          {e.status_wms ? "OK" : "NOK"}
                        </span>
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-1">
                        <RowActionButton onClick={() => handleView(e)} title="Visualizar">
                          <Eye />
                        </RowActionButton>
                        <RowActionButton onClick={() => handleEdit(e)} title="Editar">
                          <Pencil />
                        </RowActionButton>
                        {isAdmin && (
                          <RowActionButton
                            onClick={() => handleAjuste(e)}
                            title="Ajuste manual de saldo"
                          >
                            <Scale />
                          </RowActionButton>
                        )}
                        {isAdmin && isBloqueadoItem && (
                          <RowActionButton
                            onClick={() => setUnblockTarget(e)}
                            title="Desbloquear saldo / lote"
                          >
                            <Unlock className="text-emerald-600" />
                          </RowActionButton>
                        )}
                        {isAdmin && canAddMoreBlock && (
                          <RowActionButton
                            onClick={() => setBlockTarget(e)}
                            title={isBloqueadoItem ? "Bloquear mais saldo deste lote" : "Bloquear lote"}
                          >
                            <Lock />
                          </RowActionButton>
                        )}
                        <RowActionButton tone="danger" onClick={() => setDeleteId(e.id)} title="Excluir">
                          <Trash2 />
                        </RowActionButton>
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer Summary */}
        <div className="flex items-center justify-between gap-6 px-5 py-3 border-t border-border text-sm flex-wrap shrink-0">
          <span className="text-muted-foreground">
            Itens exibidos:{" "}
            <span className="font-medium text-foreground">{filtered.length}</span>
          </span>
          <span className="text-muted-foreground">
            Qtd. total em estoque:{" "}
            <span className="font-medium text-foreground">
              {formatQuantidade(totalSaldo)}
            </span>{" "}
            (unid. mistas)
          </span>
          <span className="text-muted-foreground">
            Custo total:{" "}
            <span className="font-medium text-green-600">
              {formatCurrency(totalCusto)}
            </span>
          </span>
        </div>
      </div>

      {/* Edição simplificada do estoque */}
      <EstoqueEditModal
        open={editOpen}
        onClose={() => {
          setEditOpen(false);
          setEditingItem(null);
        }}
        onSave={handleEditSave}
        item={editingItem}
      />

      <EstoqueAjusteSaldoModal
        open={ajusteOpen}
        onClose={() => {
          setAjusteOpen(false);
          setAjusteItem(null);
        }}
        onSuccess={handleAjusteSuccess}
        item={ajusteItem}
        locaisSaldo={ajusteItem ? locaisMap.get(ajusteItem.id) || {} : {}}
        vasilhames={vasilhames}
        transbordos={transbordos}
        ajustes={ajustesManuais}
      />

      <BloquearLoteModal
        open={!!blockTarget}
        onClose={() => setBlockTarget(null)}
        moduloOrigem="transbordo"
        item={blockTarget ? {
          ...blockTarget,
          produto: blockTarget.produto_nome,
          lote: blockTarget.lote,
          quantidade: blockTarget.saldo_final ?? blockTarget.saldo_atual,
          unidade: getEstoqueUnidadeEntrada(blockTarget),
          quantidadeLabel: formatQuantidade(
            blockTarget.saldo_final ?? blockTarget.saldo_atual
          ) + ` ${getEstoqueUnidadeEntrada(blockTarget)}`,
        } : null}
        saldosContext={blockTarget ? {
          locaisSaldo: locaisMap.get(blockTarget.id) || {},
          vasilhames,
          transbordos,
          ajustes: ajustesManuais,
          bloqueiosIndex,
        } : null}
        onSuccess={(result) => {
          const id = blockTarget?.id;
          if (id) {
            const patch = {
              bloqueado: true,
              bloqueio_motivo: result?.motivo || null,
              bloqueado_em: result?.bloqueado_em || new Date().toISOString(),
              bloqueado_por_id: result?.usuario_id || null,
              bloqueado_por_nome: result?.usuario_nome || null,
              estoque_produtos_id: result?.estoque_produtos_id,
            };
            setEstoque((prev) =>
              (prev || []).map((row) => (row.id === id ? { ...row, ...patch } : row))
            );
            patchTransbordoWorkspaceEstoque(id, patch);
          }
          reloadBloqueios();
          toast({ title: "Saldo bloqueado com sucesso" });
        }}
      />
      <DesbloquearLoteModal
        open={!!unblockTarget}
        onClose={() => setUnblockTarget(null)}
        moduloOrigem="transbordo"
        item={unblockTarget ? {
          ...unblockTarget,
          produto: unblockTarget.produto_nome,
          lote: unblockTarget.lote,
        } : null}
        bloqueiosAtivos={
          unblockTarget
            ? getResumoBloqueioEstoque(bloqueiosIndex, unblockTarget).items
            : []
        }
        onSuccess={(result) => {
          const id = unblockTarget?.id;
          const aindaBloqueado = Boolean(result?.bloqueado);
          if (id) {
            const patch = {
              bloqueado: aindaBloqueado,
              bloqueio_motivo: aindaBloqueado ? (result?.motivo || null) : null,
              bloqueado_em: aindaBloqueado ? (result?.bloqueado_em || null) : null,
              bloqueado_por_id: aindaBloqueado ? (result?.usuario_id || null) : null,
              bloqueado_por_nome: aindaBloqueado ? (result?.usuario_nome || null) : null,
            };
            setEstoque((prev) =>
              (prev || []).map((row) => (row.id === id ? { ...row, ...patch } : row))
            );
            patchTransbordoWorkspaceEstoque(id, patch);
          }
          reloadBloqueios();
          toast({ title: "Desbloqueio realizado com sucesso" });
        }}
      />

      {/* View Dialog */}
      <EstoqueViewDialog
        open={viewOpen}
        onClose={() => {
          setViewOpen(false);
          setViewItem(null);
        }}
        item={viewItem}
        displayId={getEstoqueEntradaLabel(viewItem)}
        estoqueCodigo={formatEstoqueCodigo(viewItem?.codigo_estoque)}
        transbordos={transbordos}
        saidas={saidas}
        vasilhames={vasilhames}
        estoques={estoque}
        ajustes={ajustesManuais}
        isAdmin={isAdmin}
      />

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteId} onOpenChange={(v) => !v && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar exclusão</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir este registro de estoque? Esta ação não pode ser
              desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={submitBusy}
              className="bg-red-600 hover:bg-red-700"
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}