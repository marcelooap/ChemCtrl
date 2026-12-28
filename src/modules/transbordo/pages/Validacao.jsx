import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  CheckCircle2,
  Eye,
  Printer,
  Search,
  Trash2,
} from "lucide-react";
import { Button } from "@shared/components/ui/button";
import { RowActionButton } from "@shared/components/ui/RowActionButton";
import { Input } from "@shared/components/ui/input";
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
import { useToast } from "@shared/components/ui/use-toast";
import { Can } from "@industrializacao/lib/rbac/Can";
import { useInternalAuth } from "@/lib/InternalAuthContext";
import { entities } from "@transbordo/services/entities";
import {
  ORIGEM_INDUSTRIALIZACAO,
  listProdutos,
} from "@transbordo/lib/cadastroProdutosCentral";
import { listRecipesGrouped } from "@industrializacao/hooks/useRecipes";
import { isEstoqueProdutoAcabadoIndustrializacao } from "@transbordo/lib/produtoAcabadoIndustrializacao";
import { listTankas } from "@transbordo/lib/cadastroTankaCentral";
import EntradaModal from "@transbordo/components/entrada/EntradaModal";
import ValidacaoViewDialog from "@transbordo/components/validacao/ValidacaoViewDialog";
import ValidacaoOrdemEnvaseEditor from "@painel/components/operacional/ValidacaoOrdemEnvaseEditor";
import {
  atualizarValidacaoTransbordoPayload,
  efetivarValidacao,
  excluirValidacao,
  filterValidacoesTransbordo,
  resumoQuantidadeValidacao,
  restaurarValidacoesTransbordoApagadas,
} from "@transbordo/lib/validacaoTransbordo";
import {
  VALIDACAO_MODULO,
  listValidacoesUnificadas,
} from "@shared/services/validacaoUnificada";
import { healValidacoesLotes } from "@transbordo/lib/cascadeEntradaUpdate";
import { formatNum } from "@transbordo/lib/format";
import { formatLoteColuna } from "@shared/lib/loteColuna";
import { useValidacaoNovas } from "@transbordo/context/ValidacaoNovasContext";

import {
  RELATORIO_FROM,
  buildRelatorioUrl,
} from "@painel/lib/ordemTransbordoRelatorioNav";

const PERM = "tb_validacao";

function formatNumero(n) {
  const num = Number(n) || 0;
  return String(num).padStart(2, "0");
}

/** Data operacional do registro, no formato da operação (dd/mm/aaaa). */
function formatDataRegistro(validacao) {
  const raw =
    validacao?.data ||
    (validacao?.created_at ? String(validacao.created_at).slice(0, 10) : "");
  if (!raw) return "-";
  const iso = String(raw).slice(0, 10);
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return String(raw);
  return parsed.toLocaleDateString("pt-BR");
}

/** Prioriza a coluna `validacao` (fonte de verdade); `status` só como fallback legado. */
function resolveUiStatus(v) {
  const raw = String(v?.validacao || "").toUpperCase();
  if (raw === "VALIDADO") return "validado";
  if (raw === "PENDENTE") return "pendente";
  const legacy = String(v?.status || "").toLowerCase();
  if (legacy === "validado" || legacy === "processando" || legacy === "pendente") {
    return legacy;
  }
  return "pendente";
}

function StatusPill({ status, t }) {
  const isValidado = status === "validado";
  const isProcessando = status === "processando";
  const cls = isValidado
    ? "bg-emerald-100 text-emerald-700 border-emerald-200"
    : isProcessando
    ? "bg-blue-100 text-blue-700 border-blue-200"
    : "bg-amber-100 text-amber-800 border-amber-200";
  const label = isValidado
    ? t("transbordo.validacao.status.validado")
    : isProcessando
    ? t("transbordo.validacao.status.processando")
    : t("transbordo.validacao.status.pendente");
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-medium whitespace-nowrap ${cls}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

function resolveOrigemBadge(v, t) {
  const parseOrigemItem = (raw) => {
    const key = String(raw || "").trim().toLowerCase();
    if (!key) return null;
    if (key === "granel" || key === "entrada") {
      return {
        key: "granel",
        label: t
          ? t("painel.operacional.ordemTransbordo.origem.granel", {
              defaultValue: "GRANEL",
            })
          : "GRANEL",
        badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
      };
    }
    if (key === "tanka") {
      return {
        key: "tanka",
        label: t
          ? t("painel.operacional.ordemTransbordo.origem.tanka", {
              defaultValue: "TANKA",
            })
          : "TANKA",
        badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
      };
    }
    if (key === "vasilhame") {
      return {
        key: "vasilhame",
        label: t
          ? t("painel.operacional.ordemTransbordo.origem.vasilhame", {
              defaultValue: "VASILHAME",
            })
          : "VASILHAME",
        badgeClass: "bg-orange-50 text-orange-700 border-orange-200",
      };
    }
    if (
      key === "embalado" ||
      key === "ibc" ||
      key === "bombona" ||
      key === "tambor"
    ) {
      return {
        key: "embalado",
        label: t
          ? t("painel.operacional.ordemTransbordo.origem.embalado", {
              defaultValue: "IBC / BOMBONA / TAMBOR",
            })
          : "IBC / BOMBONA / TAMBOR",
        badgeClass: "bg-purple-50 text-purple-700 border-purple-200",
      };
    }
    return {
      key,
      label: String(raw).toUpperCase(),
      badgeClass: "bg-slate-50 text-slate-700 border-slate-200",
    };
  };

  if (v?.origem_tipo) {
    const item = parseOrigemItem(v.origem_tipo);
    if (item) return [item];
  }
  if (
    v?.tipo === "granel_transbordo" ||
    v?.tipo === "entrada" ||
    v?.granel_payload ||
    v?.entrada_payload
  ) {
    const item = parseOrigemItem("granel");
    if (item) return [item];
  }
  const origens = v?.transbordo_payload?.origens || [];
  if (origens.length > 0) {
    const uniqueMap = new Map();
    origens.forEach((o) => {
      const item = parseOrigemItem(o.tipo_origem);
      if (item && !uniqueMap.has(item.key)) {
        uniqueMap.set(item.key, item);
      }
    });
    if (uniqueMap.size > 0) return Array.from(uniqueMap.values());
  }
  return [];
}

export default function Validacao() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { user } = useInternalAuth();
  const { isNew, markAsRead, validacoesRevision } = useValidacaoNovas();

  const [loading, setLoading] = useState(true);
  const [validacoes, setValidacoes] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [produtos, setProdutos] = useState([]);
  const [produtosEditaveis, setProdutosEditaveis] = useState([]);
  const [entradas, setEntradas] = useState([]);
  const [isotanques, setIsotanques] = useState([]);
  const [vasilhames, setVasilhames] = useState([]);
  const [transbordos, setTransbordos] = useState([]);
  const [search, setSearch] = useState("");

  const [viewOpen, setViewOpen] = useState(false);
  const [viewValidacao, setViewValidacao] = useState(null);
  const [viewSaving, setViewSaving] = useState(false);

  const [editValidacao, setEditValidacao] = useState(null);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editSaveError, setEditSaveError] = useState("");

  const [deleteId, setDeleteId] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [validarId, setValidarId] = useState(null);
  const [validating, setValidating] = useState(false);

  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const { loadTransbordoWorkspaceLists } = await import(
        "@transbordo/services/transbordoWorkspace"
      );
      const [vals, cliens, prods, prodsInd, isos, workspace, recipes] =
        await Promise.all([
          listValidacoesUnificadas({ modulo: VALIDACAO_MODULO.TRANSBORDO }),
          entities.clientes.list("nome", { select: "id,nome,created_at" }),
          listProdutos({ modulo: "ARMAZENAGEM" }),
          listProdutos({ origem: ORIGEM_INDUSTRIALIZACAO }),
          listTankas(),
          loadTransbordoWorkspaceLists({ includeSaidas: false }),
          listRecipesGrouped().catch(() => []),
        ]);

      const valsInitial = vals || [];
      setValidacoes(
        filterValidacoesTransbordo(valsInitial, {
          produtosIndustrializacaoOnly: prodsInd || [],
          recipes: recipes || [],
        })
      );
      setClientes(cliens || []);
      setProdutos(prods || []);
      // Produtos acabados da Industrialização sumiriam desta lista.
      setProdutosEditaveis(
        (prods || []).filter(
          (p) => !isEstoqueProdutoAcabadoIndustrializacao(p, recipes || [])
        )
      );
      setEntradas(workspace.estoque || []);
      setIsotanques(isos || []);
      setVasilhames(workspace.vasilhames || []);
      setTransbordos(workspace.transbordos || []);
      if (!silent) setLoading(false);

      // Heal de lotes roda em segundo plano sem bloquear o primeiro paint.
      void (async () => {
        try {
          const restored = await restaurarValidacoesTransbordoApagadas();
          const heal = await healValidacoesLotes({
            estoqueRows: workspace.estoque || [],
            transbordos: workspace.transbordos || [],
            validacoes: valsInitial,
          });
          if (restored > 0 || heal?.validacoes > 0) {
            const refreshed = await listValidacoesUnificadas({
              modulo: VALIDACAO_MODULO.TRANSBORDO,
            });
            if (refreshed) {
              setValidacoes(
                filterValidacoesTransbordo(refreshed, {
                  produtosIndustrializacaoOnly: prodsInd || [],
                  recipes: recipes || [],
                })
              );
            }
          }
        } catch (healErr) {
          console.error("[Validacao] heal lotes:", healErr);
        }
      })();
      return;
    } catch (err) {
      console.error("[Validacao] load:", err);
      toast({
        title: t("transbordo.validacao.errors.loadTitle"),
        description: err?.message || t("transbordo.validacao.errors.loadDescription"),
        variant: "destructive",
      });
    }
    if (!silent) setLoading(false);
  }, [t, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const validacoesRevisionSeen = useRef(validacoesRevision);
  useEffect(() => {
    if (validacoesRevision === validacoesRevisionSeen.current) return undefined;
    validacoesRevisionSeen.current = validacoesRevision;
    // Recarrega o ViewModel completo (evita merge de linha crua do realtime
    // sobrescrever `status` de validação com status operacional do tanque).
    const timer = setTimeout(() => {
      loadData({ silent: true });
    }, 1000);
    return () => clearTimeout(timer);
  }, [validacoesRevision, loadData]);

  const acknowledgeNew = (id) => {
    if (id && isNew(id)) markAsRead(id);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return validacoes;
    return validacoes.filter((v) => {
      const fields = [
        formatNumero(v.numero),
        formatDataRegistro(v),
        v.data,
        v.produto_codigo,
        v.produto_nome,
        v.cliente_nome,
        v.lote,
        ...formatLoteColuna(v).names,
      ]
        .filter(Boolean)
        .map((s) => String(s).toLowerCase());
      return fields.some((f) => f.includes(q));
    });
  }, [validacoes, search]);

  const pendentes = useMemo(
    () => validacoes.filter((v) => resolveUiStatus(v) === "pendente").length,
    [validacoes]
  );
  const validados = useMemo(
    () => validacoes.filter((v) => resolveUiStatus(v) === "validado").length,
    [validacoes]
  );

  const handleView = (v) => {
    acknowledgeNew(v?.id);
    setViewValidacao(v);
    setViewOpen(true);
  };

  const handlePrintRelatorio = (validacao) => {
    if (!validacao?.id) return;
    acknowledgeNew(validacao.id);
    const from = RELATORIO_FROM.CHEMFLOW_VALIDACAO;
    navigate(buildRelatorioUrl("convencional", validacao.id, from), {
      state: { from },
    });
  };

  const syncViewAfterUpdate = (updated, id) => {
    if (!viewOpen) return;
    if (viewValidacao?.id === id && updated) {
      setViewValidacao(updated);
    }
  };

  const handleSaveCamposView = async ({
    header,
    granelPayload,
    transbordoPayload,
    openEnvase = false,
    deferPersist = false,
  }) => {
    if (!viewValidacao?.id) return;

    // Alteração de pesagem/volume: abre envase sem gravar. Cancelar = descarta.
    if (deferPersist && openEnvase) {
      const pending = {
        ...viewValidacao,
        ...(header?.quantidade != null ? { quantidade: header.quantidade } : {}),
        ...(header?.unidade_medida
          ? { unidade_medida: header.unidade_medida }
          : {}),
        ...(header?.lote != null ? { lote: header.lote } : {}),
        granel_payload: granelPayload ?? viewValidacao.granel_payload,
        transbordo_payload: transbordoPayload ?? viewValidacao.transbordo_payload,
      };
      setEditValidacao(pending);
      setEditSaveError("");
      setEditModalOpen(true);
      return;
    }

    setViewSaving(true);
    try {
      const updated = await atualizarValidacaoTransbordoPayload({
        id: viewValidacao.id,
        header: header || null,
        granelPayload,
        transbordoPayload,
      });
      await loadData({ silent: true });
      setViewValidacao(updated);
      if (openEnvase) {
        setEditValidacao(updated);
        setEditSaveError("");
        setEditModalOpen(true);
      }
      toast({
        title: t("transbordo.validacao.editSuccessTitle"),
        description: t("transbordo.validacao.editSuccessDescription"),
      });
    } catch (err) {
      console.error("[Validacao] save campos view:", err);
      throw err;
    } finally {
      setViewSaving(false);
    }
  };

  const handleEditTransbordoFromView = () => {
    if (!viewValidacao || viewValidacao.status !== "pendente") return;
    setEditValidacao(viewValidacao);
    setEditSaveError("");
    setEditModalOpen(true);
  };

  const handleSaveEditEntrada = async (entradaPayload) => {
    if (!editValidacao) return;
    setEditSaveError("");
    try {
      const updated = await atualizarValidacaoTransbordoPayload({
        id: editValidacao.id,
        granelPayload: entradaPayload,
      });
      await loadData({ silent: true });
      syncViewAfterUpdate(updated, editValidacao.id);
      setEditModalOpen(false);
      setEditValidacao(null);
      toast({
        title: t("transbordo.validacao.editSuccessTitle"),
        description: t("transbordo.validacao.editSuccessDescription"),
      });
    } catch (err) {
      console.error("[Validacao] edit entrada:", err);
      setEditSaveError(err?.message || t("transbordo.validacao.errors.editGeneric"));
    }
  };

  const handleSaveEdit = async (transbordoPayload, granelFromEditor = null) => {
    if (!editValidacao) return;
    setEditSaveError("");
    try {
      // Preferência: payload editado no diálogo "Editar ordem"; senão sincroniza cabeçalho.
      const nextGranel = granelFromEditor
        ? granelFromEditor
        : editValidacao.granel_payload
          ? {
              ...editValidacao.granel_payload,
              data: transbordoPayload.data || editValidacao.granel_payload.data,
              cliente_id:
                transbordoPayload.cliente_id ||
                editValidacao.granel_payload.cliente_id,
              cliente_nome:
                transbordoPayload.cliente_nome ||
                editValidacao.granel_payload.cliente_nome,
              produto_id:
                transbordoPayload.produto_id ||
                editValidacao.granel_payload.produto_id,
              produto_nome:
                transbordoPayload.produto_nome ||
                editValidacao.granel_payload.produto_nome,
              produto_codigo:
                transbordoPayload.produto_codigo ||
                editValidacao.granel_payload.produto_codigo,
              densidade:
                transbordoPayload.densidade ||
                editValidacao.granel_payload.densidade,
            }
          : null;
      const updated = await atualizarValidacaoTransbordoPayload({
        id: editValidacao.id,
        transbordoPayload,
        granelPayload: nextGranel,
      });
      await loadData({ silent: true });
      syncViewAfterUpdate(updated, editValidacao.id);
      setEditModalOpen(false);
      setEditValidacao(null);
      toast({
        title: t("transbordo.validacao.editSuccessTitle"),
        description: t("transbordo.validacao.editSuccessDescription"),
      });
    } catch (err) {
      console.error("[Validacao] edit:", err);
      setEditSaveError(err?.message || t("transbordo.validacao.errors.editGeneric"));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      const target = validacoes.find((v) => String(v.id) === String(deleteId));
      await excluirValidacao(deleteId, target?._sourceTable || null);
      await loadData({ silent: true });
      toast({
        title: t("transbordo.validacao.deleteSuccessTitle"),
      });
    } catch (err) {
      console.error("[Validacao] delete:", err);
      toast({
        title: t("transbordo.validacao.errors.deleteTitle"),
        description: err?.message || t("transbordo.validacao.errors.deleteDescription"),
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
      setDeleteId(null);
    }
  };

  const handleConfirmValidar = async () => {
    if (!validarId) return;
    setValidating(true);
    try {
      const target = validacoes.find((v) => String(v.id) === String(validarId));
      await efetivarValidacao({
        id: validarId,
        tabela: target?._sourceTable || null,
        validadoPor: user
          ? { id: user.id, nome: user.nome || user.email || null }
          : null,
      });
      await loadData({ silent: true });
      toast({
        title: t("transbordo.validacao.validateSuccessTitle"),
        description: t("transbordo.validacao.validateSuccessDescription"),
      });
    } catch (err) {
      console.error("[Validacao] validar:", err);
      // Sempre sincroniza a lista: aprovação parcial no banco deixava a UI
      // presa em "pendente" e o próximo clique parecia inconsistente.
      try {
        await loadData({ silent: true });
      } catch {
        /* ignore reload failure */
      }
      toast({
        title: t("transbordo.validacao.errors.validateTitle"),
        description: err?.message || t("transbordo.validacao.errors.validateDescription"),
        variant: "destructive",
      });
    } finally {
      setValidating(false);
      setValidarId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex h-full min-h-0 items-center justify-center">
        <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden gap-4">
      {/* Header */}
      <div className="shrink-0 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-2xl font-bold text-foreground">
              {t("transbordo.validacao.title")}
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              {t("transbordo.validacao.subtitle", {
                total: validacoes.length,
                pendentes,
                validados,
              })}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4 flex-wrap">
          <div className="relative flex-1 min-w-[260px] max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("transbordo.validacao.searchPlaceholder")}
              className="pl-10 bg-card"
            />
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-card rounded-xl border border-border shadow-sm flex flex-col flex-1 min-h-0 overflow-hidden">
        <div className="overflow-auto flex-1 min-h-0">
            <table className="w-full min-w-[1180px] table-fixed text-sm">
            <colgroup>
              <col className="w-[72px]" />
              <col className="w-[96px]" />
              <col className="w-[12%]" />
              <col className="w-[170px]" />
              <col className="w-[16%]" />
              <col className="w-[14%]" />
              <col className="w-[9%]" />
              <col className="w-[11%]" />
              <col className="w-[110px]" />
              <col className="w-[168px]" />
            </colgroup>
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10">
                <th className="px-3 py-3 font-medium whitespace-nowrap">
                  {t("transbordo.validacao.table.id")}
                </th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">
                  {t("transbordo.validacao.table.data", { defaultValue: "Data" })}
                </th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">
                  {t("transbordo.validacao.table.operador")}
                </th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">
                  {t("transbordo.validacao.table.origem", { defaultValue: "Origem" })}
                </th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">
                  {t("transbordo.validacao.table.produto")}
                </th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">
                  {t("transbordo.validacao.table.cliente")}
                </th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">
                  {t("transbordo.validacao.table.lote")}
                </th>
                <th className="px-3 py-3 font-medium whitespace-nowrap text-right">
                  {t("transbordo.validacao.table.quantidade")}
                </th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">
                  {t("transbordo.validacao.table.validar")}
                </th>
                <th className="px-3 py-3 font-medium whitespace-nowrap sticky right-0 bg-muted/40 z-20 shadow-[-6px_0_8px_-6px_rgba(0,0,0,0.08)]">
                  {t("transbordo.validacao.table.acoes")}
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={10}
                    className="px-5 py-10 text-center text-muted-foreground"
                  >
                    {t("transbordo.validacao.empty")}
                  </td>
                </tr>
              ) : (
                filtered.map((v, i) => {
                  const produtoLabel = v.produto_codigo
                    ? `${v.produto_codigo} - ${v.produto_nome || "-"}`
                    : v.produto_nome || "-";
                  const uiStatus = resolveUiStatus(v);
                  const isPendente = uiStatus === "pendente";
                  const qtd = resumoQuantidadeValidacao(v);
                  const loteCol = formatLoteColuna(v);
                  const origemBadges = resolveOrigemBadge(v, t);
                  const qtdLabel = qtd.quantidade
                    ? `${formatNum(Number(qtd.quantidade), 2)}${
                        qtd.unidade_medida ? ` ${qtd.unidade_medida}` : ""
                      }`
                    : "-";
                  const rowBg = i % 2 === 1 ? "bg-muted/20" : "bg-card";
                  return (
                    <tr
                      key={v.id}
                      className={`border-b border-border last:border-0 hover:bg-muted/40 transition-colors group ${rowBg}`}
                    >
                      <td className="px-3 py-3 align-middle font-semibold text-primary whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          {formatNumero(v.numero)}
                          {isNew(v.id) ? (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold leading-none bg-primary/10 text-primary">
                              Novo
                            </span>
                          ) : null}
                        </span>
                      </td>
                      <td className="px-3 py-3 align-middle text-foreground whitespace-nowrap tabular-nums">
                        {formatDataRegistro(v)}
                      </td>
                      <td className="px-3 py-3 align-middle text-foreground">
                        <span
                          className="block truncate"
                          title={v.criado_por_nome || ""}
                        >
                          {v.criado_por_nome || "-"}
                        </span>
                      </td>
                      <td className="px-3 py-3 align-middle whitespace-nowrap">
                        {origemBadges.length > 0 ? (
                          <div className="flex flex-nowrap items-center gap-1">
                            {origemBadges.map((b) => (
                              <span
                                key={b.key}
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap ${b.badgeClass}`}
                              >
                                {b.label}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-foreground/50">-</span>
                        )}
                      </td>
                      <td className="px-3 py-3 align-middle text-foreground">
                        <span className="block truncate" title={produtoLabel}>
                          {produtoLabel}
                        </span>
                      </td>
                      <td className="px-3 py-3 align-middle text-muted-foreground">
                        <span
                          className="block truncate"
                          title={v.cliente_nome || ""}
                        >
                          {v.cliente_nome || "-"}
                        </span>
                      </td>
                      <td className="px-3 py-3 align-middle text-foreground">
                        <span className="block truncate" title={loteCol.title}>
                          {loteCol.label}
                        </span>
                      </td>
                      <td
                        className="px-3 py-3 align-middle text-foreground font-medium whitespace-nowrap text-right tabular-nums"
                        title={qtdLabel}
                      >
                        {qtdLabel}
                      </td>
                      <td className="px-3 py-3 align-middle">
                        <StatusPill status={uiStatus} t={t} />
                      </td>
                      <td
                        className={`px-3 py-3 align-middle sticky right-0 z-10 shadow-[-6px_0_8px_-6px_rgba(0,0,0,0.08)] ${rowBg} group-hover:bg-muted/40`}
                      >
                        <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                          <Can permission={`${PERM}.view`}>
                            <RowActionButton
                              onClick={() => handleView(v)}
                              title={t("transbordo.validacao.actions.view")}
                            >
                              <Eye />
                            </RowActionButton>
                            <RowActionButton
                              onClick={() => handlePrintRelatorio(v)}
                              title={t("transbordo.validacao.actions.print", {
                                defaultValue: "Imprimir relatório",
                              })}
                              aria-label={t("transbordo.validacao.actions.print", {
                                defaultValue: "Imprimir relatório",
                              })}
                            >
                              <Printer />
                            </RowActionButton>
                          </Can>
                          {isPendente && (
                            <Can permission={`${PERM}.delete`}>
                              <RowActionButton
                                tone="danger"
                                onClick={() => setDeleteId(v.id)}
                                title={t("transbordo.validacao.actions.delete")}
                              >
                                <Trash2 />
                              </RowActionButton>
                            </Can>
                          )}
                          {isPendente && (
                            <Can permission={`${PERM}.validate`}>
                              <button
                                type="button"
                                onClick={() => {
                                  acknowledgeNew(v.id);
                                  setValidarId(v.id);
                                }}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition-colors"
                                title={t("transbordo.validacao.actions.validate")}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {t("transbordo.validacao.actions.validate")}
                              </button>
                            </Can>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Summary */}
        <div className="flex items-center justify-between gap-6 px-5 py-3 border-t border-border text-sm flex-wrap shrink-0">
          <span className="text-muted-foreground">
            {t("transbordo.validacao.summary.total")}:{" "}
            <span className="font-medium text-foreground">{validacoes.length}</span>
          </span>
          <span className="text-muted-foreground">
            {t("transbordo.validacao.status.pendente")}:{" "}
            <span className="font-medium text-amber-700">{pendentes}</span>
          </span>
          <span className="text-muted-foreground">
            {t("transbordo.validacao.status.validado")}:{" "}
            <span className="font-medium text-emerald-700">{validados}</span>
          </span>
        </div>
      </div>

      {/* View Dialog — edição inline Resumo/Recebimento; Transbordo abre envase */}
      <ValidacaoViewDialog
        open={viewOpen}
        onClose={() => {
          setViewOpen(false);
          setViewValidacao(null);
        }}
        validacao={viewValidacao}
        produtos={produtos}
        produtosEditaveis={produtosEditaveis}
        entradas={entradas}
        canEdit
        saving={viewSaving}
        onSaveCampos={handleSaveCamposView}
        onEditTransbordo={handleEditTransbordoFromView}
      />

      {/* Edit — recebimento: EntradaModal; ordem/transbordo: mesmo modal de envase da Ordem */}
      {editValidacao?.tipo === "entrada" ? (
        <EntradaModal
          open={editModalOpen}
          onClose={() => {
            setEditModalOpen(false);
            setEditValidacao(null);
            setEditSaveError("");
          }}
          onSave={handleSaveEditEntrada}
          editingEntrada={editValidacao?.granel_payload || null}
          readOnly={false}
          clientes={clientes}
          produtos={produtos}
          hideIrParaTransbordo
          hidePesagemGranel
          lockTipo
          allowedTipos={["embalado", "vasilhame"]}
          submitLabel={t("transbordo.validacao.actions.edit")}
        />
      ) : (
        <ValidacaoOrdemEnvaseEditor
          open={editModalOpen}
          onClose={() => {
            setEditModalOpen(false);
            setEditValidacao(null);
            setEditSaveError("");
          }}
          onSave={handleSaveEdit}
          validacao={editValidacao}
          isotanques={isotanques}
          vasilhames={vasilhames}
          transbordos={transbordos}
          entradas={entradas}
          validacoesPendentes={validacoes}
          externalError={editSaveError}
        />
      )}

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteId} onOpenChange={(v) => !v && !deleting && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("transbordo.validacao.deleteConfirmTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("transbordo.validacao.deleteConfirmDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t("common.cancel", "Cancelar")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                handleConfirmDelete();
              }}
              className="bg-red-600 hover:bg-red-700"
            >
              {t("transbordo.validacao.actions.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Validate Confirmation */}
      <AlertDialog open={!!validarId} onOpenChange={(v) => !v && !validating && setValidarId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("transbordo.validacao.validateConfirmTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("transbordo.validacao.validateConfirmDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={validating}>
              {t("common.cancel", "Cancelar")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={validating}
              onClick={(e) => {
                e.preventDefault();
                handleConfirmValidar();
              }}
              className="bg-emerald-600 hover:bg-emerald-700"
            >
              {validating
                ? t("common.processing")
                : t("transbordo.validacao.actions.validate")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
