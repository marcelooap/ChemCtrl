import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState, useEffect } from "react";
import { entities } from '@transbordo/services/entities';
import { listProdutos } from '@transbordo/lib/cadastroProdutosCentral';
import { listTankas, createTanka, updateTanka, deleteTanka, normalizeTankaRow, } from '@transbordo/lib/cadastroTankaCentral';
import { Plus, Search, Eye, Pencil, Trash2, Sparkles } from "lucide-react";
import { Button } from "@shared/components/ui/button";
import { RowActionButton } from "@shared/components/ui/RowActionButton";
import { Input } from "@shared/components/ui/input";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from "@shared/components/ui/alert-dialog";
import IsotanqueModal from "@transbordo/components/cadastro/IsotanqueModal";
import IsotanqueViewDialog from "@transbordo/components/cadastro/IsotanqueViewDialog";
import DescontaminacaoModal from "@transbordo/components/cadastro/DescontaminacaoModal";
import { formatVolume } from "@transbordo/lib/format";
import { emptyToNull, ensureClienteByNome } from "@transbordo/lib/ensureCliente";
import { buildDescontaminacaoPayload, isMissingSnapshotColumnError, } from "@transbordo/lib/descontaminacao";
export default function IsotanquesTab() {
    const [isotanques, setIsotanques] = useState([]);
    const [produtos, setProdutos] = useState([]);
    const [clientes, setClientes] = useState([]);
    const [search, setSearch] = useState("");
    const [modalOpen, setModalOpen] = useState(false);
    const [editingIsotanque, setEditingIsotanque] = useState(null);
    const [readOnly, setReadOnly] = useState(false);
    const [deleteId, setDeleteId] = useState(null);
    const [viewIsotanque, setViewIsotanque] = useState(null);
    const [viewOpen, setViewOpen] = useState(false);
    const [descontamOpen, setDescontamOpen] = useState(false);
    const [descontaminacoes, setDescontaminacoes] = useState([]);
    const [loading, setLoading] = useState(true);
    const loadData = async ({ silent = false } = {}) => {
        if (!silent)
            setLoading(true);
        try {
            const [isos, prods, cliens] = await Promise.all([
                listTankas(),
                listProdutos({ modulo: "ARMAZENAGEM" }),
                entities.clientes.list(),
            ]);
            setIsotanques((isos || []).map(normalizeTankaRow));
            setProdutos(prods);
            setClientes(cliens);
            try {
                const desconts = await entities.descontaminacoes.list("-data_descontaminacao");
                setDescontaminacoes(desconts);
            }
            catch {
                setDescontaminacoes([]);
            }
        }
        catch (err) {
            console.error("[Transbordo] Erro ao carregar isotanques:", err);
            if (!silent) {
                setIsotanques([]);
                setProdutos([]);
                setClientes([]);
                setDescontaminacoes([]);
            }
        }
        finally {
            if (!silent)
                setLoading(false);
        }
    };
    useEffect(() => {
        loadData();
    }, []);
    const filtered = isotanques.filter((it) => {
        const q = search.toLowerCase();
        if (!q)
            return true;
        const nome = (it.nome || it.tanka || "").toLowerCase();
        return (it.codigo_itku?.toLowerCase().includes(q) ||
            nome.includes(q) ||
            it.produto_nome?.toLowerCase().includes(q) ||
            it.cliente_nome?.toLowerCase().includes(q));
    });
    const handleNew = () => {
        setEditingIsotanque(null);
        setReadOnly(false);
        setModalOpen(true);
    };
    const handleEdit = (iso) => {
        setEditingIsotanque(iso);
        setReadOnly(false);
        setModalOpen(true);
    };
    const handleView = (iso) => {
        setViewIsotanque(iso);
        setViewOpen(true);
    };
    const handleSave = async (data) => {
        try {
            const cliente = await ensureClienteByNome(data.cliente_nome);
            const payload = {
                codigo_itku: data.codigo_itku,
                nome: data.nome || data.tanka,
                cliente_id: emptyToNull(cliente.id || data.cliente_id),
                cliente_nome: emptyToNull(cliente.nome || data.cliente_nome),
                produto_id: emptyToNull(data.produto_id),
                produto_nome: emptyToNull(data.produto_nome),
                capacidade: data.capacidade,
                inicio_locacao: data.inicio_locacao,
                observacao: data.observacao,
            };
            if (editingIsotanque) {
                await updateTanka(editingIsotanque.id, payload);
            }
            else {
                await createTanka(payload);
            }
            await loadData({ silent: true });
            setModalOpen(false);
            setEditingIsotanque(null);
        }
        catch (err) {
            console.error("[Transbordo] Erro ao salvar isotanque:", err);
            throw err;
        }
    };
    const handleDelete = async () => {
        const idToDelete = deleteId;
        setDeleteId(null);
        try {
            await deleteTanka(idToDelete);
            setIsotanques((prev) => prev.filter((it) => it.id !== idToDelete));
        }
        catch (err) {
            console.error("[Transbordo] Erro ao excluir isotanque:", err);
        }
    };
    const handleDescontaminacao = async (data) => {
        const payload = buildDescontaminacaoPayload(isotanques, data);
        try {
            await entities.descontaminacoes.create(payload);
        }
        catch (err) {
            if (!isMissingSnapshotColumnError(err)) {
                console.error("[Transbordo] Erro ao registrar descontaminação:", err);
                throw err;
            }
            try {
                await entities.descontaminacoes.create({
                    tanka: payload.tanka,
                    data_descontaminacao: payload.data_descontaminacao,
                });
            }
            catch (fallbackErr) {
                console.error("[Transbordo] Erro ao registrar descontaminação:", fallbackErr);
                throw fallbackErr;
            }
        }
        await loadData({ silent: true });
    };
    const formatDate = (dateStr) => {
        if (!dateStr)
            return "-";
        const raw = String(dateStr).slice(0, 10);
        const [y, m, d] = raw.split("-");
        if (!y || !m || !d)
            return dateStr;
        return `${d}/${m}/${y}`;
    };
    const calcularDiasLocados = (inicio) => {
        if (!inicio)
            return "-";
        const raw = String(inicio).slice(0, 10);
        const data = new Date(`${raw}T00:00:00`);
        if (isNaN(data))
            return "-";
        const hoje = new Date();
        hoje.setHours(0, 0, 0, 0);
        const diff = Math.round((hoje - data) / (1000 * 60 * 60 * 24));
        return diff;
    };
    const formatCapacidade = (cap) => {
        if (cap == null || cap === "")
            return "-";
        return `${formatVolume(cap)} L`;
    };
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden gap-3", children: [_jsxs("div", { className: "shrink-0 flex flex-col items-start gap-2", children: [_jsxs("div", { className: "relative w-full max-w-md", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { value: search, onChange: (e) => setSearch(e.target.value), placeholder: "Buscar por c\u00F3digo ITKU, tanka, produto ou cliente...", className: "pl-10 bg-card h-9" })] }), _jsxs("div", { className: "flex flex-wrap items-center gap-2", children: [_jsxs(Button, { variant: "outline", onClick: () => setDescontamOpen(true), className: "gap-2 h-9 border-amber-300 text-amber-800 hover:bg-amber-50 hover:text-amber-900", children: [_jsx(Sparkles, { className: "w-4 h-4" }), "Descontamina\u00E7\u00E3o"] }), _jsxs(Button, { onClick: handleNew, className: "gap-2 h-9", children: [_jsx(Plus, { className: "w-4 h-4" }), "Novo Isotanque"] })] })] }), _jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm flex flex-col flex-1 min-h-0 overflow-hidden", children: [_jsx("div", { className: "overflow-auto flex-1 min-h-0", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-left text-xs text-foreground/70 border-b-2 border-border bg-muted uppercase tracking-wide sticky top-0 z-10", children: [_jsx("th", { className: "px-5 py-3.5 font-semibold", children: "C\u00F3digo ITKU" }), _jsx("th", { className: "px-5 py-3.5 font-semibold", children: "Tanka" }), _jsx("th", { className: "px-5 py-3.5 font-semibold", children: "Produto em Uso" }), _jsx("th", { className: "px-5 py-3.5 font-semibold", children: "Cliente" }), _jsx("th", { className: "px-5 py-3.5 font-semibold", children: "Capacidade" }), _jsx("th", { className: "px-5 py-3.5 font-semibold", children: "In\u00EDcio da Loca\u00E7\u00E3o" }), _jsx("th", { className: "px-5 py-3.5 font-semibold", children: "Dias Locados" }), _jsx("th", { className: "px-5 py-3.5 font-semibold", children: "A\u00E7\u00F5es" })] }) }), _jsx("tbody", { children: loading ? (_jsx("tr", { children: _jsx("td", { colSpan: 8, className: "px-5 py-8 text-center text-muted-foreground", children: "Carregando isotanques..." }) })) : filtered.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 8, className: "px-5 py-8 text-center text-muted-foreground", children: "Nenhum isotanque encontrado." }) })) : (filtered.map((it, i) => (_jsxs("tr", { className: `border-b border-border last:border-0 hover:bg-primary/5 transition-colors ${i % 2 === 1 ? "bg-muted/40" : "bg-background"}`, children: [_jsx("td", { className: "px-5 py-3.5 font-semibold text-primary", children: it.codigo_itku }), _jsx("td", { className: "px-5 py-3.5", children: _jsx("span", { className: "inline-flex px-2 py-0.5 rounded text-xs font-semibold bg-slate-100 text-slate-800", children: it.nome || it.tanka || "-" }) }), _jsx("td", { className: "px-5 py-3.5 font-medium text-foreground", children: it.produto_nome || "-" }), _jsx("td", { className: "px-5 py-3.5 text-muted-foreground", children: it.cliente_nome || "-" }), _jsx("td", { className: "px-5 py-3.5 text-muted-foreground tabular-nums", children: formatCapacidade(it.capacidade) }), _jsx("td", { className: "px-5 py-3.5 text-muted-foreground tabular-nums", children: formatDate(it.inicio_locacao) }), _jsx("td", { className: "px-5 py-3.5", children: _jsxs("span", { className: "inline-flex px-2 py-0.5 rounded text-xs font-medium bg-primary/10 text-primary", children: [calcularDiasLocados(it.inicio_locacao), " dias"] }) }), _jsx("td", { className: "px-5 py-3.5", children: _jsxs("div", { className: "flex items-center gap-1", children: [_jsx(RowActionButton, { onClick: () => handleView(it), title: "Visualizar", children: _jsx(Eye, {}) }), _jsx(RowActionButton, { onClick: () => handleEdit(it), title: "Editar", children: _jsx(Pencil, {}) }), _jsx(RowActionButton, { tone: "danger", onClick: () => setDeleteId(it.id), title: "Excluir", children: _jsx(Trash2, {}) })] }) })] }, it.id)))) })] }) }), _jsxs("div", { className: "flex items-center justify-between px-5 py-3 border-t border-border text-sm shrink-0", children: [_jsxs("span", { className: "text-muted-foreground", children: ["Isotanques cadastrados:", " ", _jsx("span", { className: "font-medium text-foreground", children: isotanques.length })] }), _jsxs("span", { className: "text-muted-foreground", children: ["Exibindo:", " ", _jsx("span", { className: "font-medium text-foreground", children: filtered.length })] })] })] }), _jsx(IsotanqueModal, { open: modalOpen, onClose: () => {
                    setModalOpen(false);
                    setEditingIsotanque(null);
                    setReadOnly(false);
                }, onSave: handleSave, editingIsotanque: editingIsotanque, readOnly: readOnly, produtos: produtos, clientes: clientes }), _jsx(AlertDialog, { open: !!deleteId, onOpenChange: (v) => !v && setDeleteId(null), children: _jsxs(AlertDialogContent, { children: [_jsxs(AlertDialogHeader, { children: [_jsx(AlertDialogTitle, { children: "Confirmar exclus\u00E3o" }), _jsx(AlertDialogDescription, { children: "Tem certeza que deseja excluir este isotanque? Esta a\u00E7\u00E3o n\u00E3o pode ser desfeita." })] }), _jsxs(AlertDialogFooter, { children: [_jsx(AlertDialogCancel, { children: "Cancelar" }), _jsx(AlertDialogAction, { onClick: handleDelete, className: "bg-red-600 hover:bg-red-700", children: "Excluir" })] })] }) }), _jsx(IsotanqueViewDialog, { open: viewOpen, onClose: () => {
                    setViewOpen(false);
                    setViewIsotanque(null);
                }, isotanque: viewIsotanque, allIsotanques: isotanques, descontaminacoes: descontaminacoes }), _jsx(DescontaminacaoModal, { open: descontamOpen, onClose: () => setDescontamOpen(false), onSave: handleDescontaminacao, isotanques: isotanques, descontaminacoes: descontaminacoes })] }));
}
