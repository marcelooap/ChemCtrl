import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useState, useEffect, useMemo } from "react";
import { entities } from "@transbordo/services/entities";
import { Search, Eye, Pencil, Printer, Trash2, Loader2, FlaskConical } from "lucide-react";
import { Input } from "@shared/components/ui/input";
import { RowActionButton } from "@shared/components/ui/RowActionButton";
import { cn } from "@shared/lib/utils";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from "@shared/components/ui/alert-dialog";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import FiltracaoEditModal from "@filtracao/components/filtracao/FiltracaoEditModal";
import FiltracaoViewDialog from "@filtracao/components/filtracao/FiltracaoViewDialog";
import PrintContainerLabelDialog from "@industrializacao/components/vasilhames/PrintContainerLabelDialog";
import { formatVolume } from "@transbordo/lib/format";
import { getDominantLote, LOTE_APORTE_ANTERIOR, } from "@transbordo/lib/vasilhameComposicao";
import { PARTICULA_TAMANHOS, formatParticulaCount, alignFiltracoesComVasilhames, compareFiltracaoPorResultado, filtracaoTemSae, markFiltracaoOmitida, aplicarFiltroEmUsoNasPendentes, vincularFiltroPendenteAoFiltroEmUso, } from "@transbordo/lib/filtracao";
import { loadFiltracaoLabelContext } from "@transbordo/lib/printSaidaAgendamento";
import { peekScrollAnchor, scheduleScrollRestore } from "@shared/lib/preserveScroll";
import { sameClientName } from "@industrializacao/lib/permissions";
import { useToast } from "@shared/components/ui/use-toast";
function formatOperacaoData(value) {
    if (!value)
        return "—";
    const raw = String(value);
    const date = raw.includes("T")
        ? new Date(raw)
        : new Date(`${raw.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(date.getTime()))
        return "—";
    return date.toLocaleDateString("pt-BR");
}
export default function FiltracaoTab({ readOnly = false, lockedCliente = "" }) {
    const { toast } = useToast();
    const [filtracoes, setFiltracoes] = useState([]);
    const [elementos, setElementos] = useState([]);
    const [clientes, setClientes] = useState([]);
    const [search, setSearch] = useState("");
    const [clienteFilter, setClienteFilter] = useState("");
    const [editOpen, setEditOpen] = useState(false);
    const [editingFiltracao, setEditingFiltracao] = useState(null);
    const [viewFiltracao, setViewFiltracao] = useState(null);
    const [viewOpen, setViewOpen] = useState(false);
    const [deleteId, setDeleteId] = useState(null);
    const [loading, setLoading] = useState(true);
    const [resultadoFilter, setResultadoFilter] = useState("pendente");
    const [labelDialog, setLabelDialog] = useState(null);
    const [labelLoadingId, setLabelLoadingId] = useState(null);
    const loadData = async ({ silent = false } = {}) => {
        if (!silent)
            setLoading(true);
        try {
            const [aligned, cliens, elems] = await Promise.all([
                alignFiltracoesComVasilhames(entities, { persist: !readOnly }),
                readOnly ? Promise.resolve([]) : entities.clientes.list(),
                entities.elementos_filtrantes.list("-created_date"),
            ]);
            let rows = aligned.rows;
            const emUso = (elems || []).find((e) => e.status === "Em uso");
            if (emUso) {
                rows = aplicarFiltroEmUsoNasPendentes(rows, emUso);
                if (!readOnly) {
                    try {
                        const synced = await vincularFiltroPendenteAoFiltroEmUso(entities, emUso, {
                            filtracoes: aligned.rows,
                        });
                        rows = synced.rows;
                    }
                    catch (err) {
                        console.error("[Filtração] Falha ao alinhar filtro dos pendentes de análise:", err);
                    }
                }
            }
            setFiltracoes(rows);
            setClientes(cliens);
            setElementos(elems);
        }
        catch {
            if (!silent) {
                setFiltracoes([]);
                setElementos([]);
            }
        }
        if (!silent)
            setLoading(false);
    };
    useEffect(() => {
        loadData();
    }, []);
    const searched = useMemo(() => {
        const q = search.toLowerCase();
        const scoped = lockedCliente
            ? filtracoes.filter((f) => sameClientName(f.cliente_nome, lockedCliente))
            : filtracoes;
        return scoped.filter((f) => {
            const matchSearch = !q ||
                f.codigo?.toLowerCase().includes(q) ||
                f.placa?.toLowerCase().includes(q) ||
                f.barril?.toLowerCase().includes(q) ||
                f.produto_nome?.toLowerCase().includes(q) ||
                f.produto_codigo?.toLowerCase().includes(q) ||
                f.cliente_nome?.toLowerCase().includes(q) ||
                f.lote?.toLowerCase().includes(q) ||
                f.filtro_codigo?.toLowerCase().includes(q);
            const matchCliente = Boolean(lockedCliente) ||
                !clienteFilter ||
                clienteFilter === "Todos os clientes" ||
                f.cliente_nome === clienteFilter;
            return matchSearch && matchCliente;
        });
    }, [filtracoes, search, clienteFilter, lockedCliente]);
    const pendenteCount = searched.filter((f) => !filtracaoTemSae(f)).length;
    const filtered = useMemo(() => {
        if (readOnly)
            return searched;
        const rows = searched.filter((f) => resultadoFilter === "analisado" ? filtracaoTemSae(f) : !filtracaoTemSae(f));
        if (resultadoFilter !== "analisado")
            return rows;
        return [...rows].sort(compareFiltracaoPorResultado);
    }, [searched, readOnly, resultadoFilter]);
    const handleView = (f) => {
        setViewFiltracao(f);
        setViewOpen(true);
    };
    const handleEdit = (f) => {
        setEditingFiltracao(f);
        setEditOpen(true);
    };
    const handlePrintLabel = async (f) => {
        if (!f?.id || labelLoadingId)
            return;
        setLabelLoadingId(f.id);
        try {
            const ctx = await loadFiltracaoLabelContext(f);
            if (!ctx?.container) {
                throw new Error("Não foi possível montar a etiqueta deste tanque.");
            }
            setLabelDialog(ctx);
        }
        catch (err) {
            toast({
                title: "Imprimir etiqueta",
                description: err?.message || "Não foi possível abrir a etiqueta.",
                variant: "destructive",
            });
        }
        finally {
            setLabelLoadingId(null);
        }
    };
    const showPrintLabel = readOnly || resultadoFilter === "analisado";
    const handleSave = async (data) => {
        if (!editingFiltracao)
            return;
        const id = editingFiltracao.id;
        let payload = filtracaoTemSae(data)
            ? { ...data, resultado_lancado_em: new Date().toISOString() }
            : data;
        const snap = peekScrollAnchor();
        try {
            try {
                await entities.filtracoes.update(id, payload);
            }
            catch (err) {
                const missingColumn = payload.resultado_lancado_em &&
                    /resultado_lancado_em/i.test(String(err?.message || ""));
                if (!missingColumn)
                    throw err;
                payload = data;
                await entities.filtracoes.update(id, data);
            }
            setEditOpen(false);
            setEditingFiltracao(null);
            setFiltracoes((prev) => prev.map((f) => (f.id === id ? { ...f, ...payload } : f)));
            await loadData({ silent: true });
        }
        finally {
            scheduleScrollRestore(snap);
        }
    };
    const handleDelete = async () => {
        const id = deleteId;
        const row = filtracoes.find((f) => f.id === id);
        const snap = peekScrollAnchor();
        setDeleteId(null);
        setFiltracoes((prev) => prev.filter((f) => f.id !== id));
        try {
            // Marca omissão antes do delete para o heal/sync não recriar o registro.
            if (row?.vasilhame_id) {
                const omitted = await markFiltracaoOmitida(entities, row.vasilhame_id);
                if (!omitted) {
                    toast({
                        title: "Exclusão parcial",
                        description: "Registro removido, mas a trava anti-recriação não está no banco. Execute a migração 100_01_vasilhames_filtracao_omitida.sql.",
                        variant: "destructive",
                    });
                }
            }
            await entities.filtracoes.delete(id);
            await loadData({ silent: true });
        }
        catch {
            await loadData({ silent: true });
        }
        scheduleScrollRestore(snap);
    };
    const clienteFilterOptions = [{ id: "all", nome: "Todos os clientes" }, ...clientes];
    const volumeTotal = filtered.reduce((sum, f) => sum + (f.volume || 0), 0);
    const colSpan = 9 + PARTICULA_TAMANHOS.length + (readOnly ? 0 : 1);
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden gap-3", children: [_jsxs("div", { className: "shrink-0 flex items-center gap-4 flex-wrap", children: [_jsxs("div", { className: "relative flex-1 min-w-[260px] max-w-md", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { value: search, onChange: (e) => setSearch(e.target.value), placeholder: readOnly
                                    ? "Buscar por ID, placa, produto, lote..."
                                    : "Buscar por ID, placa, produto, lote, filtro...", className: "pl-10 bg-card h-9" })] }), !lockedCliente && (_jsx("div", { className: "w-56", children: _jsx(SearchableSelect, { value: clienteFilter, onChange: (label) => setClienteFilter(label), options: clienteFilterOptions, getOptionLabel: (c) => c.nome, getOptionValue: (c) => c.id, placeholder: "Todos os clientes" }) })), _jsxs("span", { className: "text-sm text-muted-foreground ml-auto", children: [filtered.length, " registro(s)"] })] }), !readOnly && (_jsxs("div", { role: "group", "aria-label": "Situa\u00E7\u00E3o do resultado SAE", className: "shrink-0 inline-flex w-fit items-center gap-1 rounded-lg border border-border bg-muted/80 p-1 shadow-sm", children: [_jsxs("button", { type: "button", "aria-pressed": resultadoFilter === "pendente", onClick: () => setResultadoFilter("pendente"), className: cn("inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", resultadoFilter === "pendente"
                            ? "bg-amber-500 text-white shadow-sm"
                            : "text-muted-foreground hover:bg-background hover:text-foreground"), children: ["Pendente", _jsx("span", { className: cn("inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs tabular-nums", resultadoFilter === "pendente"
                                    ? "bg-white/20 text-white"
                                    : "bg-amber-100 text-amber-800"), children: pendenteCount })] }), _jsx("button", { type: "button", "aria-pressed": resultadoFilter === "analisado", onClick: () => setResultadoFilter("analisado"), className: cn("inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", resultadoFilter === "analisado"
                            ? "bg-emerald-600 text-white shadow-sm"
                            : "text-muted-foreground hover:bg-background hover:text-foreground"), children: "Analisado" })] })), _jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm flex flex-col flex-1 min-h-0 overflow-hidden", children: [_jsx("div", { className: "overflow-auto flex-1 min-h-0", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10", children: [_jsx("th", { className: "px-4 py-3 font-medium", children: "ID" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Data" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "N\u00BA Placa" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "N\u00BA Barril" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Produto" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Lote" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Volume (L)" }), !readOnly && _jsx("th", { className: "px-4 py-3 font-medium", children: "Filtro" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "SAE" }), PARTICULA_TAMANHOS.map(({ key, short }) => (_jsxs("th", { className: "px-3 py-3 font-medium whitespace-nowrap", children: [short, " \u03BCm"] }, key))), _jsx("th", { className: "px-4 py-3 font-medium", children: "A\u00E7\u00F5es" })] }) }), _jsx("tbody", { children: loading ? (_jsx("tr", { children: _jsx("td", { colSpan: colSpan, className: "px-4 py-8 text-center text-muted-foreground", children: "Carregando filtra\u00E7\u00F5es..." }) })) : filtered.length === 0 ? (_jsx("tr", { children: _jsxs("td", { colSpan: colSpan, className: "px-4 py-8 text-center text-muted-foreground", children: [readOnly
                                                    ? "Nenhuma filtração encontrada."
                                                    : resultadoFilter === "pendente"
                                                        ? "Nenhum tanque pendente de resultado SAE."
                                                        : "Nenhum tanque com resultado SAE registrado.", !readOnly && (_jsx("span", { className: "block text-xs mt-1", children: "Vasilhames de produtos filtrados entram ao serem completados. Tanques com a tag fracionado ficam de fora at\u00E9 ela sair." }))] }) })) : (filtered.map((f, i) => {
                                        const dominant = getDominantLote(f.composicao) || f.lote || "-";
                                        const uniqueLotes = new Set((f.composicao || [])
                                            .map((c) => (c.lote || "").trim())
                                            .filter((l) => l && l !== LOTE_APORTE_ANTERIOR)).size;
                                        return (_jsxs("tr", { className: `border-b border-border last:border-0 hover:bg-muted/40 transition-colors ${i % 2 === 1 ? "bg-muted/40/30" : ""}`, children: [_jsx("td", { className: "px-4 py-3 font-medium text-primary", children: f.codigo || "-" }), _jsx("td", { className: "px-4 py-3 whitespace-nowrap text-muted-foreground", children: formatOperacaoData(f.data_operacao) }), _jsx("td", { className: "px-4 py-3 text-foreground", children: f.placa || "-" }), _jsx("td", { className: "px-4 py-3 text-muted-foreground", children: f.barril || "—" }), _jsx("td", { className: "px-4 py-3 text-foreground", children: f.produto_nome || "-" }), _jsx("td", { className: "px-4 py-3 text-muted-foreground", children: _jsxs("span", { className: "inline-flex items-center gap-1.5", children: [_jsx("span", { children: dominant }), uniqueLotes > 1 && (_jsxs("span", { className: "inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-purple-100 text-purple-700", title: "V\u00E1rios lotes \u2014 veja o detalhe", children: ["+", uniqueLotes - 1] }))] }) }), _jsx("td", { className: "px-4 py-3 text-foreground font-medium whitespace-nowrap", children: formatVolume(f.volume, { empty: "-" }) }), !readOnly && (_jsx("td", { className: "px-4 py-3", children: f.filtro_codigo ? (_jsx("span", { className: "inline-flex px-2.5 py-1 rounded-full text-xs font-medium bg-primary/10 text-primary", children: f.filtro_codigo })) : (_jsx("span", { className: "text-muted-foreground", children: "\u2014" })) })), _jsx("td", { className: "px-4 py-3", children: !filtracaoTemSae(f) ? (_jsx("span", { className: "text-muted-foreground", children: "\u2014" })) : (_jsx("span", { className: "inline-flex px-2.5 py-1 rounded-full text-xs font-medium bg-green-100 text-green-800", children: formatParticulaCount(f.sae) })) }), PARTICULA_TAMANHOS.map(({ key }) => (_jsx("td", { className: "px-3 py-3 text-muted-foreground tabular-nums", children: formatParticulaCount(f[key]) }, key))), _jsx("td", { className: "px-4 py-3", children: _jsx("div", { className: "flex items-center gap-1", children: !readOnly && resultadoFilter === "pendente" ? (_jsxs(_Fragment, { children: [_jsx(RowActionButton, { onClick: () => handleEdit(f), title: "Lan\u00E7ar resultado da an\u00E1lise", children: _jsx(FlaskConical, {}) }), _jsx(RowActionButton, { onClick: () => handleView(f), title: "Visualizar", children: _jsx(Eye, {}) }), _jsx(RowActionButton, { tone: "danger", onClick: () => setDeleteId(f.id), title: "Excluir", children: _jsx(Trash2, {}) })] })) : (_jsxs(_Fragment, { children: [_jsx(RowActionButton, { onClick: () => handleView(f), title: "Visualizar", children: _jsx(Eye, {}) }), showPrintLabel && (_jsx(RowActionButton, { onClick: () => handlePrintLabel(f), title: "Imprimir etiqueta", disabled: labelLoadingId === f.id, children: labelLoadingId === f.id ? (_jsx(Loader2, { className: "animate-spin" })) : (_jsx(Printer, {})) })), !readOnly && (_jsxs(_Fragment, { children: [_jsx(RowActionButton, { onClick: () => handleEdit(f), title: "Editar SAE / part\u00EDculas / filtro", children: _jsx(Pencil, {}) }), _jsx(RowActionButton, { tone: "danger", onClick: () => setDeleteId(f.id), title: "Excluir", children: _jsx(Trash2, {}) })] }))] })) }) })] }, f.id));
                                    })) })] }) }), _jsxs("div", { className: "flex items-center justify-between gap-6 px-4 py-3 border-t border-border text-sm flex-wrap shrink-0", children: [_jsxs("span", { className: "text-muted-foreground", children: ["Total exibido:", " ", _jsx("span", { className: "font-medium text-foreground", children: filtered.length })] }), _jsxs("span", { className: "text-muted-foreground", children: ["Volume total:", " ", _jsxs("span", { className: "font-medium text-foreground", children: [formatVolume(volumeTotal), " L"] })] })] })] }), !readOnly && (_jsx(FiltracaoEditModal, { open: editOpen, onClose: () => {
                    setEditOpen(false);
                    setEditingFiltracao(null);
                }, onSave: handleSave, filtracao: editingFiltracao, elementos: elementos, mode: resultadoFilter === "pendente" ? "lancar" : "editar" })), _jsx(FiltracaoViewDialog, { open: viewOpen, onClose: () => {
                    setViewOpen(false);
                    setViewFiltracao(null);
                }, filtracao: viewFiltracao, hideFiltro: readOnly }), !readOnly && (_jsx(AlertDialog, { open: !!deleteId, onOpenChange: (v) => !v && setDeleteId(null), children: _jsxs(AlertDialogContent, { children: [_jsxs(AlertDialogHeader, { children: [_jsx(AlertDialogTitle, { children: "Confirmar exclus\u00E3o" }), _jsx(AlertDialogDescription, { children: "Tem certeza que deseja excluir este registro de filtra\u00E7\u00E3o? O vasilhame permanece em Vasilhames e n\u00E3o voltar\u00E1 automaticamente para esta tela. Para reenviar, use \"Enviar para Filtra\u00E7\u00E3o\" no tanque. Esta a\u00E7\u00E3o n\u00E3o pode ser desfeita." })] }), _jsxs(AlertDialogFooter, { children: [_jsx(AlertDialogCancel, { children: "Cancelar" }), _jsx(AlertDialogAction, { onClick: handleDelete, className: "bg-red-600 hover:bg-red-700", children: "Excluir" })] })] }) })), _jsx(PrintContainerLabelDialog, { open: Boolean(labelDialog?.container), onOpenChange: (nextOpen) => {
                    if (!nextOpen)
                        setLabelDialog(null);
                }, container: labelDialog?.container || null, initialVolume: labelDialog?.initialVolume, density: labelDialog?.density, contexto: labelDialog?.contexto || "convencional", clienteId: labelDialog?.clienteId, clienteNome: labelDialog?.clienteNome, manufactureDate: labelDialog?.manufactureDate || undefined, expiryDate: labelDialog?.expiryDate || undefined, resolvePublicToken: labelDialog?.resolvePublicToken }, labelDialog?.container?.id || "closed")] }));
}
