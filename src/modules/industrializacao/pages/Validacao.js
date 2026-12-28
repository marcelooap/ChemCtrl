import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Eye, Printer, Search, Trash2 } from "lucide-react";
import { Input } from "@shared/components/ui/input";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from "@shared/components/ui/alert-dialog";
import { useToast } from "@shared/components/ui/use-toast";
import { Can } from "@industrializacao/lib/rbac/Can";
import { useInternalAuth } from "@/lib/InternalAuthContext";
import { base44 } from "@industrializacao/api/base44Client";
import { entities } from "@transbordo/services/entities";
import { ORIGEM_ARMAZENAGEM, listProdutos, } from "@transbordo/lib/cadastroProdutosCentral";
import { listTankas } from "@transbordo/lib/cadastroTankaCentral";
import EntradaModal from "@transbordo/components/entrada/EntradaModal";
import ValidacaoViewDialog, { normalizeValidacaoView, } from "@transbordo/components/validacao/ValidacaoViewDialog";
import { groupRecipeRows } from "@industrializacao/lib/recipeComposition";
import { buildMpProdutos, buildPaProdutos } from "@painel/lib/recebimentoCatalog";
import ValidacaoOrdemEnvaseEditor from "@painel/components/operacional/ValidacaoOrdemEnvaseEditor";
import ValidacaoExpedicaoEditor from "@painel/components/operacional/ValidacaoExpedicaoEditor";
import { atualizarValidacaoIndustrializacao, efetivarValidacaoIndustrializacao, excluirValidacaoIndustrializacao, filterValidacoesIndustrializacao, isValidacaoIndEntrada, parseEntradaPayload, produtosEditaveisValidacaoInd, resumoQuantidadeValidacaoInd, toValidacaoViewModel, } from "@industrializacao/lib/validacaoIndustrializacao";
import { VALIDACAO_MODULO, listValidacoesUnificadas, } from "@shared/services/validacaoUnificada";
import { isExpedicaoValidacao, syncIndValidacaoExpedicaoFromTransfer, } from "@industrializacao/lib/persistIndExpedicaoFromValidacao";
import { formatNum } from "@transbordo/lib/format";
import { formatLoteColuna } from "@shared/lib/loteColuna";
import { useValidacaoNovas } from "@transbordo/context/ValidacaoNovasContext";
import { RELATORIO_FROM, buildRelatorioUrl, } from "@painel/lib/ordemTransbordoRelatorioNav";
const PERM = "ind_validacao";
function isOrdemTransbordoTipo(tipo) {
    return (tipo === "transbordo" ||
        tipo === "granel_transbordo" ||
        tipo === "expedicao");
}
/** Mesma fila de pendentes usada na Ordem de Transbordo (TB + Ind). */
function mergeOrdemPendentes(valsTb, valsInd) {
    const convencionais = (valsTb || [])
        .filter((v) => v.status === "pendente" && isOrdemTransbordoTipo(v.tipo))
        .map((v) => normalizeValidacaoView({
        ...v,
        destino: "convencional",
        sortAt: v.created_at || v.data || "",
    }));
    const industriais = (valsInd || [])
        .filter((v) => v.status === "pendente" && isOrdemTransbordoTipo(v.tipo))
        .map((v) => normalizeValidacaoView({
        ...v,
        destino: "industrializacao",
        granel_payload: v.entrada_payload || v.granel_payload,
        sortAt: v.created_date || v.created_at || v.data || "",
    }));
    return [...convencionais, ...industriais].sort((a, b) => String(b.sortAt).localeCompare(String(a.sortAt)));
}
function formatNumero(n) {
    const num = Number(n) || 0;
    return String(num).padStart(2, "0");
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
        ? t("industrializacao.validacao.status.validado")
        : isProcessando
            ? t("industrializacao.validacao.status.processando")
            : t("industrializacao.validacao.status.pendente");
    return (_jsxs("span", { className: `inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-medium whitespace-nowrap ${cls}`, children: [_jsx("span", { className: "w-1.5 h-1.5 rounded-full bg-current" }), label] }));
}
export default function ValidacaoIndustrializacao() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { toast } = useToast();
    const { user } = useInternalAuth();
    const { isNew, markAsRead, validacoesRevision } = useValidacaoNovas();
    const [loading, setLoading] = useState(true);
    const [validacoes, setValidacoes] = useState([]);
    const [clientes, setClientes] = useState([]);
    const [produtos, setProdutos] = useState([]);
    const [produtosArmazenagemOnly, setProdutosArmazenagemOnly] = useState([]);
    const [entradas, setEntradas] = useState([]);
    const [isotanques, setIsotanques] = useState([]);
    const [vasilhames, setVasilhames] = useState([]);
    const [transbordos, setTransbordos] = useState([]);
    const [indStock, setIndStock] = useState([]);
    const [indContainers, setIndContainers] = useState([]);
    const [recipes, setRecipes] = useState([]);
    const [validacoesPendentes, setValidacoesPendentes] = useState([]);
    const [search, setSearch] = useState("");
    const [editSaveError, setEditSaveError] = useState("");
    const [viewOpen, setViewOpen] = useState(false);
    const [viewValidacao, setViewValidacao] = useState(null);
    const [viewSaving, setViewSaving] = useState(false);
    const [editValidacao, setEditValidacao] = useState(null);
    const [editModalOpen, setEditModalOpen] = useState(false);
    const [expedicaoEditOpen, setExpedicaoEditOpen] = useState(false);
    const [deleteId, setDeleteId] = useState(null);
    const [deleting, setDeleting] = useState(false);
    const [validarId, setValidarId] = useState(null);
    const [validating, setValidating] = useState(false);
    const loadData = useCallback(async ({ silent = false } = {}) => {
        if (!silent)
            setLoading(true);
        try {
            const [vals, valsTb, cliens, prods, prodsArm, ents, isos, vascs, trans, stocks, conts, recipeRows,] = await Promise.all([
                listValidacoesUnificadas({ modulo: VALIDACAO_MODULO.INDUSTRIALIZACAO }),
                listValidacoesUnificadas({
                    modulo: VALIDACAO_MODULO.TRANSBORDO,
                    onlyPending: true,
                }).catch(() => []),
                entities.clientes.list(),
                listProdutos({ modulo: "INDUSTRIALIZACAO" }),
                listProdutos({ origem: ORIGEM_ARMAZENAGEM }),
                entities.estoque.list(),
                listTankas(),
                entities.vasilhames.list(),
                entities.transbordos.list("-created_at"),
                base44.entities.RawMaterialStock.list("-created_date", 2000).catch(() => []),
                base44.entities.Container.list("-created_date", 2000).catch(() => []),
                base44.entities.Recipe.list("-created_date", 2000).catch(() => []),
            ]);
            // Só MP / produtos Ind — oculta itens de Armazenagem gravados por engano.
            const armOnly = (prodsArm || []).filter((p) => String(p?.origem || "").toUpperCase() === ORIGEM_ARMAZENAGEM);
            setValidacoes(filterValidacoesIndustrializacao(vals || [], {
                produtosInd: prods || [],
                produtosArmazenagemOnly: armOnly,
            }));
            setClientes(cliens || []);
            setProdutos(prods || []);
            setProdutosArmazenagemOnly(armOnly);
            setEntradas(ents || []);
            setIsotanques(isos || []);
            setVasilhames(vascs || []);
            setTransbordos(trans || []);
            setIndStock(stocks || []);
            setIndContainers(conts || []);
            setRecipes(groupRecipeRows(recipeRows || []));
            setValidacoesPendentes(mergeOrdemPendentes(valsTb, vals || []));
        }
        catch (err) {
            console.error("[ValidacaoIndustrializacao] load:", err);
            toast({
                title: t("industrializacao.validacao.errors.loadTitle"),
                description: err?.message || t("industrializacao.validacao.errors.loadDescription"),
                variant: "destructive",
            });
        }
        if (!silent)
            setLoading(false);
    }, [t, toast]);
    useEffect(() => {
        loadData();
    }, [loadData]);
    // Expedição validada: o Transfer Ind pode ter sido editado no Transbordo.
    useEffect(() => {
        const v = viewValidacao;
        if (!viewOpen ||
            !v?.transbordo_id ||
            v.status !== "validado" ||
            !isExpedicaoValidacao(v)) {
            return undefined;
        }
        let cancelled = false;
        (async () => {
            try {
                const transfer = await base44.entities.Expedicao.get(v.expedicao_id || v.transbordo_id);
                const updated = await syncIndValidacaoExpedicaoFromTransfer(v, transfer);
                if (cancelled || !updated)
                    return;
                setViewValidacao(updated);
                loadData({ silent: true });
            }
            catch (err) {
                console.error("[ValidacaoIndustrializacao] sync transfer:", err);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [viewOpen, viewValidacao?.id]);
    const validacoesRevisionSeen = useRef(validacoesRevision);
    useEffect(() => {
        if (validacoesRevision === validacoesRevisionSeen.current)
            return undefined;
        validacoesRevisionSeen.current = validacoesRevision;
        // Debounce de 1s evita rajadas de 12 queries em atualizações consecutivas.
        const timer = setTimeout(() => {
            loadData({ silent: true });
        }, 1000);
        return () => clearTimeout(timer);
    }, [validacoesRevision, loadData]);
    const acknowledgeNew = (id) => {
        if (id && isNew(id))
            markAsRead(id);
    };
    const handlePrintRelatorio = (validacao) => {
        if (!validacao?.id)
            return;
        acknowledgeNew(validacao.id);
        const from = RELATORIO_FROM.IND_VALIDACAO;
        navigate(buildRelatorioUrl("industrializacao", validacao.id, from), {
            state: { from },
        });
    };
    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q)
            return validacoes;
        return validacoes.filter((v) => {
            const fields = [
                formatNumero(v.numero),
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
    const pendentes = useMemo(() => validacoes.filter((v) => v.status === "pendente").length, [validacoes]);
    const validados = useMemo(() => validacoes.filter((v) => v.status === "validado").length, [validacoes]);
    const catalogoEditavel = useMemo(() => {
        const byId = new Map(produtos.map((p) => [String(p.id), p]));
        const withCadastroDensidade = (p) => {
            const cadastro = byId.get(String(p.id));
            return cadastro
                ? { ...p, densidade_tabelada: Boolean(cadastro.densidade_tabelada) }
                : p;
        };
        return {
            produtosMp: buildMpProdutos(recipes, indStock, produtos).map(withCadastroDensidade),
            produtosPa: buildPaProdutos(recipes, produtos).map(withCadastroDensidade),
        };
    }, [produtos, recipes, indStock]);
    const produtosEditaveis = useMemo(() => produtosEditaveisValidacaoInd(viewValidacao, {
        produtosInd: produtos,
        produtosArmazenagemOnly,
        recipes,
        ...catalogoEditavel,
    }), [viewValidacao, produtos, produtosArmazenagemOnly, recipes, catalogoEditavel]);
    const syncViewAfterUpdate = (updated, id) => {
        if (!viewOpen)
            return;
        if (viewValidacao?.id === id && updated) {
            setViewValidacao(updated);
        }
    };
    const handleSaveCamposView = async ({ header, granelPayload, transbordoPayload, openEnvase = false, deferPersist = false, }) => {
        if (!viewValidacao?.id)
            return;
        // Alteração de pesagem/volume: abre envase sem gravar. Cancelar = descarta.
        if (deferPersist && openEnvase) {
            const pending = {
                ...viewValidacao,
                ...(header?.quantidade != null ? { quantidade: header.quantidade } : {}),
                ...(header?.unidade_medida
                    ? { unidade_medida: header.unidade_medida }
                    : {}),
                ...(header?.lote != null ? { lote: header.lote } : {}),
                entrada_payload: granelPayload ?? viewValidacao.entrada_payload,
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
            const updated = await atualizarValidacaoIndustrializacao({
                id: viewValidacao.id,
                header: header || null,
                ...(granelPayload != null ? { entradaPayload: granelPayload } : {}),
                ...(transbordoPayload != null
                    ? { transbordoPayload }
                    : {}),
            });
            await loadData({ silent: true });
            setViewValidacao(updated);
            if (openEnvase) {
                setEditValidacao(updated);
                setEditSaveError("");
                setEditModalOpen(true);
            }
            toast({
                title: t("industrializacao.validacao.editSuccessTitle"),
                description: t("industrializacao.validacao.editSuccessDescription"),
            });
        }
        catch (err) {
            console.error("[ValidacaoIndustrializacao] save campos view:", err);
            throw err;
        }
        finally {
            setViewSaving(false);
        }
    };
    const handleEditTransbordoFromView = () => {
        if (!viewValidacao ||
            viewValidacao.tipo === "expedicao" ||
            (viewValidacao.status !== "pendente" &&
                viewValidacao.status !== "validado")) {
            return;
        }
        setEditValidacao(viewValidacao);
        setEditSaveError("");
        setEditModalOpen(true);
    };
    /** Expedição validada já baixou os containers — origens só mudam enquanto pendente. */
    const handleEditExpedicaoFromView = () => {
        if (viewValidacao?.tipo !== "expedicao" || viewValidacao.status !== "pendente") {
            return;
        }
        setExpedicaoEditOpen(true);
    };
    const handleSaveExpedicao = async (transbordoPayload) => {
        if (!viewValidacao?.id)
            return;
        const updated = await atualizarValidacaoIndustrializacao({
            id: viewValidacao.id,
            transbordoPayload,
        });
        await loadData({ silent: true });
        setViewValidacao(updated);
        setExpedicaoEditOpen(false);
        toast({
            title: t("industrializacao.validacao.editSuccessTitle"),
            description: t("industrializacao.validacao.editSuccessDescription"),
        });
    };
    const handleSaveEdit = async (entradaPayload) => {
        if (!editValidacao)
            return;
        const updated = await atualizarValidacaoIndustrializacao({
            id: editValidacao.id,
            entradaPayload,
        });
        await loadData({ silent: true });
        syncViewAfterUpdate(updated, editValidacao.id);
        setEditModalOpen(false);
        setEditValidacao(null);
        toast({
            title: t("industrializacao.validacao.editSuccessTitle"),
            description: t("industrializacao.validacao.editSuccessDescription"),
        });
    };
    const handleSaveEditTransbordo = async (transbordoPayload, granelFromEditor = null) => {
        if (!editValidacao)
            return;
        setEditSaveError("");
        try {
            const nextEntrada = granelFromEditor
                ? granelFromEditor
                : parseEntradaPayload(editValidacao.entrada_payload);
            const syncedEntrada = nextEntrada
                ? {
                    ...nextEntrada,
                    data: transbordoPayload.data || nextEntrada.data,
                    cliente_nome: transbordoPayload.cliente_nome || nextEntrada.cliente_nome,
                    produto_nome: transbordoPayload.produto_nome || nextEntrada.produto_nome,
                    produto_codigo: transbordoPayload.produto_codigo || nextEntrada.produto_codigo,
                    densidade: transbordoPayload.densidade || nextEntrada.densidade,
                }
                : null;
            const updated = await atualizarValidacaoIndustrializacao({
                id: editValidacao.id,
                entradaPayload: syncedEntrada,
                transbordoPayload,
            });
            await loadData({ silent: true });
            syncViewAfterUpdate(updated, editValidacao.id);
            setEditModalOpen(false);
            setEditValidacao(null);
            toast({
                title: t("industrializacao.validacao.editSuccessTitle"),
                description: t("industrializacao.validacao.editSuccessDescription"),
            });
        }
        catch (err) {
            setEditSaveError(err?.message || t("industrializacao.validacao.errors.editGeneric"));
        }
    };
    const handleConfirmDelete = async () => {
        if (!deleteId)
            return;
        setDeleting(true);
        try {
            const target = validacoes.find((v) => String(v.id) === String(deleteId));
            await excluirValidacaoIndustrializacao(deleteId, target?._sourceTable || null);
            await loadData({ silent: true });
            toast({ title: t("industrializacao.validacao.deleteSuccessTitle") });
        }
        catch (err) {
            toast({
                title: t("industrializacao.validacao.errors.deleteTitle"),
                description: err?.message || t("industrializacao.validacao.errors.deleteDescription"),
                variant: "destructive",
            });
        }
        finally {
            setDeleting(false);
            setDeleteId(null);
        }
    };
    const handleConfirmValidar = async () => {
        if (!validarId)
            return;
        setValidating(true);
        try {
            const target = validacoes.find((v) => String(v.id) === String(validarId));
            await efetivarValidacaoIndustrializacao({
                id: validarId,
                tabela: target?._sourceTable || null,
                validadoPor: user
                    ? { id: user.id, nome: user.nome || user.email || null }
                    : null,
            });
            await loadData({ silent: true });
            toast({
                title: t("industrializacao.validacao.validateSuccessTitle"),
                description: t("industrializacao.validacao.validateSuccessDescription"),
            });
        }
        catch (err) {
            toast({
                title: t("industrializacao.validacao.errors.validateTitle"),
                description: err?.message || t("industrializacao.validacao.errors.validateDescription"),
                variant: "destructive",
            });
        }
        finally {
            setValidating(false);
            setValidarId(null);
        }
    };
    if (loading) {
        return (_jsx("div", { className: "flex h-full min-h-0 items-center justify-center", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" }) }));
    }
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden gap-4", children: [_jsxs("div", { className: "shrink-0 space-y-4", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: t("industrializacao.validacao.title") }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: t("industrializacao.validacao.subtitle", {
                                    total: validacoes.length,
                                    pendentes,
                                    validados,
                                }) })] }), _jsxs("div", { className: "relative flex-1 min-w-[260px] max-w-md", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { value: search, onChange: (e) => setSearch(e.target.value), placeholder: t("industrializacao.validacao.searchPlaceholder"), className: "pl-10 bg-card" })] })] }), _jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm flex flex-col flex-1 min-h-0 overflow-hidden", children: [_jsx("div", { className: "overflow-auto flex-1 min-h-0", children: _jsxs("table", { className: "w-full min-w-[1000px] table-fixed text-sm", children: [_jsxs("colgroup", { children: [_jsx("col", { className: "w-[72px]" }), _jsx("col", { className: "w-[14%]" }), _jsx("col", { className: "w-[22%]" }), _jsx("col", { className: "w-[16%]" }), _jsx("col", { className: "w-[10%]" }), _jsx("col", { className: "w-[12%]" }), _jsx("col", { className: "w-[110px]" }), _jsx("col", { className: "w-[168px]" })] }), _jsx("thead", { children: _jsxs("tr", { className: "text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10", children: [_jsx("th", { className: "px-3 py-3 font-medium whitespace-nowrap", children: t("industrializacao.validacao.table.id") }), _jsx("th", { className: "px-3 py-3 font-medium whitespace-nowrap", children: t("industrializacao.validacao.table.operador") }), _jsx("th", { className: "px-3 py-3 font-medium whitespace-nowrap", children: t("industrializacao.validacao.table.produto") }), _jsx("th", { className: "px-3 py-3 font-medium whitespace-nowrap", children: t("industrializacao.validacao.table.cliente") }), _jsx("th", { className: "px-3 py-3 font-medium whitespace-nowrap", children: t("industrializacao.validacao.table.lote") }), _jsx("th", { className: "px-3 py-3 font-medium whitespace-nowrap text-right", children: t("industrializacao.validacao.table.quantidade") }), _jsx("th", { className: "px-3 py-3 font-medium whitespace-nowrap", children: t("industrializacao.validacao.table.validar") }), _jsx("th", { className: "px-3 py-3 font-medium whitespace-nowrap sticky right-0 bg-muted/40 z-20 shadow-[-6px_0_8px_-6px_rgba(0,0,0,0.08)]", children: t("industrializacao.validacao.table.acoes") })] }) }), _jsx("tbody", { children: filtered.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 8, className: "px-5 py-10 text-center text-muted-foreground", children: t("industrializacao.validacao.empty") }) })) : (filtered.map((v, i) => {
                                        const produtoLabel = v.produto_codigo
                                            ? `${v.produto_codigo} - ${v.produto_nome || "-"}`
                                            : v.produto_nome || "-";
                                        const isPendente = v.status === "pendente";
                                        const qtd = resumoQuantidadeValidacaoInd(v);
                                        const loteCol = formatLoteColuna(v);
                                        const qtdLabel = qtd.quantidade
                                            ? `${formatNum(Number(qtd.quantidade), 2)}${qtd.unidade_medida ? ` ${qtd.unidade_medida}` : ""}`
                                            : "-";
                                        const rowBg = i % 2 === 1 ? "bg-muted/20" : "bg-card";
                                        return (_jsxs("tr", { className: `border-b border-border last:border-0 hover:bg-muted/40 transition-colors group ${rowBg}`, children: [_jsx("td", { className: "px-3 py-3 align-middle font-semibold text-primary whitespace-nowrap", children: _jsxs("span", { className: "inline-flex items-center gap-1.5", children: [formatNumero(v.numero), isNew(v.id) ? (_jsx("span", { className: "inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold leading-none bg-primary/10 text-primary", children: "Novo" })) : null] }) }), _jsx("td", { className: "px-3 py-3 align-middle text-foreground", children: _jsx("span", { className: "block truncate", title: v.criado_por_nome || "", children: v.criado_por_nome || "-" }) }), _jsx("td", { className: "px-3 py-3 align-middle text-foreground", children: _jsx("span", { className: "block truncate", title: produtoLabel, children: produtoLabel }) }), _jsx("td", { className: "px-3 py-3 align-middle text-muted-foreground", children: _jsx("span", { className: "block truncate", title: v.cliente_nome || "", children: v.cliente_nome || "-" }) }), _jsx("td", { className: "px-3 py-3 align-middle text-foreground", children: _jsx("span", { className: "block truncate", title: loteCol.title, children: loteCol.label }) }), _jsx("td", { className: "px-3 py-3 align-middle text-foreground font-medium whitespace-nowrap text-right tabular-nums", title: qtdLabel, children: qtdLabel }), _jsx("td", { className: "px-3 py-3 align-middle", children: _jsx(StatusPill, { status: v.status, t: t }) }), _jsx("td", { className: `px-3 py-3 align-middle sticky right-0 z-10 shadow-[-6px_0_8px_-6px_rgba(0,0,0,0.08)] ${rowBg} group-hover:bg-muted/40`, children: _jsxs("div", { className: "flex items-center justify-end gap-1.5 whitespace-nowrap", children: [_jsxs(Can, { permission: `${PERM}.view`, children: [_jsx("button", { type: "button", onClick: () => {
                                                                            acknowledgeNew(v.id);
                                                                            setViewValidacao(v);
                                                                            setViewOpen(true);
                                                                        }, className: "text-muted-foreground hover:text-foreground transition-colors", title: t("industrializacao.validacao.actions.view"), children: _jsx(Eye, { className: "w-4 h-4" }) }), _jsx("button", { type: "button", onClick: () => handlePrintRelatorio(v), className: "text-muted-foreground hover:text-foreground transition-colors", title: t("industrializacao.validacao.actions.print", {
                                                                            defaultValue: "Imprimir relatório",
                                                                        }), "aria-label": t("industrializacao.validacao.actions.print", {
                                                                            defaultValue: "Imprimir relatório",
                                                                        }), children: _jsx(Printer, { className: "w-4 h-4" }) })] }), isPendente && (_jsx(Can, { permission: `${PERM}.delete`, children: _jsx("button", { type: "button", onClick: () => setDeleteId(v.id), className: "text-red-400 hover:text-red-600 transition-colors", title: t("industrializacao.validacao.actions.delete"), children: _jsx(Trash2, { className: "w-4 h-4" }) }) })), isPendente && (_jsx(Can, { permission: `${PERM}.validate`, children: _jsxs("button", { type: "button", onClick: () => {
                                                                        acknowledgeNew(v.id);
                                                                        setValidarId(v.id);
                                                                    }, className: "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition-colors", children: [_jsx(CheckCircle2, { className: "w-3.5 h-3.5" }), t("industrializacao.validacao.actions.validate")] }) }))] }) })] }, v.id));
                                    })) })] }) }), _jsxs("div", { className: "flex items-center justify-between gap-6 px-5 py-3 border-t border-border text-sm flex-wrap shrink-0", children: [_jsxs("span", { className: "text-muted-foreground", children: [t("industrializacao.validacao.summary.total"), ":", " ", _jsx("span", { className: "font-medium text-foreground", children: validacoes.length })] }), _jsxs("span", { className: "text-muted-foreground", children: [t("industrializacao.validacao.status.pendente"), ":", " ", _jsx("span", { className: "font-medium text-amber-700", children: pendentes })] }), _jsxs("span", { className: "text-muted-foreground", children: [t("industrializacao.validacao.status.validado"), ":", " ", _jsx("span", { className: "font-medium text-emerald-700", children: validados })] })] })] }), _jsx(ValidacaoViewDialog, { open: viewOpen, onClose: () => {
                    setViewOpen(false);
                    setViewValidacao(null);
                }, validacao: toValidacaoViewModel(viewValidacao), produtos: produtos, produtosEditaveis: produtosEditaveis, entradas: entradas, canEdit: true, allowEditValidated: true, saving: viewSaving, onSaveCampos: handleSaveCamposView, onEditTransbordo: viewValidacao?.tipo !== "expedicao"
                    ? handleEditTransbordoFromView
                    : viewValidacao.status === "pendente"
                        ? handleEditExpedicaoFromView
                        : undefined }), _jsx(ValidacaoExpedicaoEditor, { open: expedicaoEditOpen, onClose: () => setExpedicaoEditOpen(false), onSave: handleSaveExpedicao, validacao: toValidacaoViewModel(viewValidacao), indContainers: indContainers, recipes: recipes }), isValidacaoIndEntrada(editValidacao) ? (_jsx(EntradaModal, { open: editModalOpen, onClose: () => {
                    setEditModalOpen(false);
                    setEditValidacao(null);
                }, onSave: handleSaveEdit, editingEntrada: parseEntradaPayload(editValidacao?.entrada_payload), clientes: clientes, produtos: produtos, hideIrParaTransbordo: true, hidePesagemGranel: true, lockTipo: true, allowedTipos: ["embalado", "vasilhame"], submitLabel: t("industrializacao.validacao.actions.edit") })) : (_jsx(ValidacaoOrdemEnvaseEditor, { open: editModalOpen, onClose: () => {
                    setEditModalOpen(false);
                    setEditValidacao(null);
                    setEditSaveError("");
                }, onSave: handleSaveEditTransbordo, validacao: toValidacaoViewModel(editValidacao), isotanques: isotanques, vasilhames: vasilhames, transbordos: transbordos, entradas: entradas, recipes: recipes, indContainers: indContainers, indStock: indStock, validacoesPendentes: validacoesPendentes, externalError: editSaveError })), _jsx(AlertDialog, { open: !!deleteId, onOpenChange: (v) => !v && !deleting && setDeleteId(null), children: _jsxs(AlertDialogContent, { children: [_jsxs(AlertDialogHeader, { children: [_jsx(AlertDialogTitle, { children: t("industrializacao.validacao.deleteConfirmTitle") }), _jsx(AlertDialogDescription, { children: t("industrializacao.validacao.deleteConfirmDescription") })] }), _jsxs(AlertDialogFooter, { children: [_jsx(AlertDialogCancel, { disabled: deleting, children: t("common.cancel", "Cancelar") }), _jsx(AlertDialogAction, { disabled: deleting, onClick: (e) => {
                                        e.preventDefault();
                                        handleConfirmDelete();
                                    }, className: "bg-red-600 hover:bg-red-700", children: t("industrializacao.validacao.actions.delete") })] })] }) }), _jsx(AlertDialog, { open: !!validarId, onOpenChange: (v) => !v && !validating && setValidarId(null), children: _jsxs(AlertDialogContent, { children: [_jsxs(AlertDialogHeader, { children: [_jsx(AlertDialogTitle, { children: t("industrializacao.validacao.validateConfirmTitle") }), _jsx(AlertDialogDescription, { children: t("industrializacao.validacao.validateConfirmDescription") })] }), _jsxs(AlertDialogFooter, { children: [_jsx(AlertDialogCancel, { disabled: validating, children: t("common.cancel", "Cancelar") }), _jsx(AlertDialogAction, { disabled: validating, onClick: (e) => {
                                        e.preventDefault();
                                        handleConfirmValidar();
                                    }, className: "bg-emerald-600 hover:bg-emerald-700", children: validating
                                        ? t("common.processing")
                                        : t("industrializacao.validacao.actions.validate") })] })] }) })] }));
}
