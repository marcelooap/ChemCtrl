import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState, useEffect, useMemo } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { Input } from "@shared/components/ui/input";
import { Label } from "@shared/components/ui/label";
import { Textarea } from "@shared/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from "@shared/components/ui/select";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import NumberInputBr from "@transbordo/components/NumberInputBr";
import { matchProdutoCliente, normProdutoKey, } from "@transbordo/lib/cadastroProdutosCentral";
const emptyToNull = (v) => (v === "" || v == null ? null : v);
function todayISODate() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}
const labelClass = "text-xs font-medium text-muted-foreground";
const fieldClass = "bg-card";
export default function IsotanqueModal({ open, onClose, onSave, editingIsotanque, readOnly, produtos, clientes, }) {
    const [codigoItku, setCodigoItku] = useState("");
    const [tanka, setTanka] = useState("");
    const [produtoId, setProdutoId] = useState("");
    const [produtoNome, setProdutoNome] = useState("");
    const [clienteId, setClienteId] = useState("");
    const [clienteNome, setClienteNome] = useState("");
    const [capacidade, setCapacidade] = useState("26000");
    const [inicioLocacao, setInicioLocacao] = useState("");
    const [observacao, setObservacao] = useState("");
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);
    useEffect(() => {
        if (!open)
            return;
        if (editingIsotanque) {
            setCodigoItku(editingIsotanque.codigo_itku || "");
            setTanka(editingIsotanque.nome || editingIsotanque.tanka || "");
            setProdutoId(editingIsotanque.produto_id || "");
            setProdutoNome(editingIsotanque.produto_nome || "");
            setClienteId(editingIsotanque.cliente_id || "");
            setClienteNome(editingIsotanque.cliente_nome || "");
            setCapacidade(editingIsotanque.capacidade != null && editingIsotanque.capacidade !== ""
                ? String(editingIsotanque.capacidade)
                : "26000");
            setInicioLocacao(editingIsotanque.inicio_locacao
                ? String(editingIsotanque.inicio_locacao).slice(0, 10)
                : "");
            setObservacao(editingIsotanque.observacao || "");
        }
        else {
            setCodigoItku("");
            setTanka("");
            setProdutoId("");
            setProdutoNome("");
            setClienteId("");
            setClienteNome("");
            setCapacidade("26000");
            setInicioLocacao(todayISODate());
            setObservacao("");
        }
        setError("");
        setSaving(false);
    }, [editingIsotanque, open]);
    const clienteOptions = useMemo(() => {
        const seen = new Set();
        const list = [];
        for (const c of clientes || []) {
            const nome = String(c?.nome || "").trim();
            if (!nome)
                continue;
            const key = normProdutoKey(nome);
            if (seen.has(key))
                continue;
            seen.add(key);
            list.push({ id: c.id, nome });
        }
        if (clienteNome && !seen.has(normProdutoKey(clienteNome))) {
            list.unshift({
                id: clienteId || `nome:${clienteNome}`,
                nome: clienteNome,
            });
        }
        return list.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" }));
    }, [clientes, clienteId, clienteNome]);
    const produtoOptions = useMemo(() => {
        if (!clienteNome && !clienteId)
            return [];
        const seen = new Set();
        const options = [];
        for (const p of produtos || []) {
            if (!matchProdutoCliente(p, { clienteId, clienteNome }))
                continue;
            const nome = String(p.produto || "").trim();
            if (!nome)
                continue;
            const key = normProdutoKey(nome);
            if (seen.has(key))
                continue;
            seen.add(key);
            options.push(p);
        }
        if (produtoId &&
            !options.some((p) => String(p.id) === String(produtoId))) {
            const ghostNome = String(produtoNome || "").trim();
            if (ghostNome && !seen.has(normProdutoKey(ghostNome))) {
                options.unshift({
                    id: produtoId,
                    produto: ghostNome,
                    codigo: "",
                    cliente_id: clienteId || null,
                    cliente_nome: clienteNome || "",
                });
            }
        }
        return options.sort((a, b) => String(a.produto || "").localeCompare(String(b.produto || ""), "pt-BR", {
            sensitivity: "base",
        }));
    }, [produtos, clienteId, clienteNome, produtoId, produtoNome]);
    const handleClientChange = (value) => {
        const selected = clienteOptions.find((c) => String(c.id) === String(value));
        const nextId = selected?.id && !String(selected.id).startsWith("nome:")
            ? selected.id
            : "";
        const nextNome = selected?.nome || "";
        setClienteId(nextId);
        setClienteNome(nextNome);
        const stillValid = Boolean(produtoNome) &&
            (produtos || []).some((p) => matchProdutoCliente(p, {
                clienteId: nextId,
                clienteNome: nextNome,
            }) &&
                normProdutoKey(p.produto) === normProdutoKey(produtoNome));
        if (!stillValid) {
            setProdutoId("");
            setProdutoNome("");
        }
    };
    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!codigoItku.trim()) {
            setError("Código ITKU é obrigatório.");
            return;
        }
        if (!tanka.trim()) {
            setError("Nome da tanka é obrigatório.");
            return;
        }
        if (!clienteNome.trim()) {
            setError("Cliente é obrigatório.");
            return;
        }
        setError("");
        setSaving(true);
        try {
            await onSave({
                codigo_itku: codigoItku.trim(),
                nome: tanka.trim(),
                tanka: tanka.trim(),
                produto_id: emptyToNull(produtoId),
                produto_nome: emptyToNull(produtoNome.trim()),
                cliente_id: emptyToNull(clienteId),
                cliente_nome: emptyToNull(clienteNome.trim()),
                capacidade: capacidade === "" || capacidade == null ? 26000 : Number(capacidade),
                inicio_locacao: emptyToNull(inicioLocacao),
                observacao: emptyToNull(observacao.trim()),
            });
        }
        catch (err) {
            setError(err?.message || "Não foi possível salvar o isotanque.");
        }
        finally {
            setSaving(false);
        }
    };
    const title = readOnly
        ? "Visualizar Isotanque"
        : editingIsotanque
            ? "Editar Isotanque"
            : "Novo Isotanque";
    const selectValue = clienteOptions.find((c) => (clienteId && String(c.id) === String(clienteId)) ||
        (clienteNome &&
            normProdutoKey(c.nome) === normProdutoKey(clienteNome)))?.id || "";
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && onClose(), children: _jsxs(DialogContent, { className: "max-w-lg max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: title }) }), _jsxs("form", { onSubmit: handleSubmit, className: "grid gap-4", children: [error && _jsx("p", { className: "text-sm text-red-600", children: error }), _jsxs("div", { className: "grid grid-cols-2 gap-4", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { className: labelClass, children: "C\u00F3digo ITKU *" }), _jsx(Input, { className: fieldClass, value: codigoItku, onChange: (e) => setCodigoItku(e.target.value), placeholder: "Ex: ITKU-001", disabled: readOnly })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { className: labelClass, children: "Nome da Tanka *" }), _jsx(Input, { className: fieldClass, value: tanka, onChange: (e) => setTanka(e.target.value), placeholder: "Ex: TANKA 01", disabled: readOnly })] })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { className: labelClass, children: "Cliente *" }), _jsxs(Select, { value: selectValue, onValueChange: handleClientChange, disabled: readOnly, children: [_jsx(SelectTrigger, { className: fieldClass, children: _jsx(SelectValue, { placeholder: "Selecione um cliente" }) }), _jsx(SelectContent, { children: clienteOptions.map((c) => (_jsx(SelectItem, { value: String(c.id), children: c.nome }, c.id))) })] })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { className: labelClass, children: "Produto em Uso" }), _jsx(SearchableSelect, { value: produtoNome, onChange: (label, item) => {
                                        setProdutoNome(label || "");
                                        setProdutoId(item?.id || "");
                                    }, options: produtoOptions, getOptionLabel: (p) => p.produto || "", getOptionValue: (p) => p.id, placeholder: clienteNome
                                        ? "Selecione ou digite um produto"
                                        : "Selecione o cliente primeiro", disabled: readOnly || !clienteNome, inputClassName: fieldClass })] }), _jsxs("div", { className: "grid grid-cols-2 gap-4", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { className: labelClass, children: "Capacidade (Litros)" }), _jsx(NumberInputBr, { decimals: 0, value: capacidade, onChange: (v) => setCapacidade(v === "" ? "" : v), placeholder: "26000", disabled: readOnly, className: fieldClass })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { className: labelClass, children: "In\u00EDcio da Loca\u00E7\u00E3o" }), _jsx(Input, { type: "date", className: fieldClass, value: inicioLocacao, onChange: (e) => setInicioLocacao(e.target.value), disabled: readOnly })] })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { className: labelClass, children: "Observa\u00E7\u00E3o" }), _jsx(Textarea, { rows: 2, className: fieldClass, value: observacao, onChange: (e) => setObservacao(e.target.value), placeholder: "Observa\u00E7\u00F5es sobre a tanka (opcional)", disabled: readOnly })] }), !readOnly && (_jsxs("div", { className: "flex justify-end gap-2 mt-2", children: [_jsx(Button, { type: "button", variant: "outline", onClick: onClose, disabled: saving, children: "Cancelar" }), _jsx(Button, { type: "submit", disabled: saving, style: { background: "#2575D1" }, className: "text-white", children: saving
                                        ? "Salvando..."
                                        : editingIsotanque
                                            ? "Salvar Alterações"
                                            : "Cadastrar" })] }))] })] }) }));
}
