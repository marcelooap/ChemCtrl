import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState, useEffect, useMemo } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { Label } from "@shared/components/ui/label";
import { Switch } from "@shared/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from "@shared/components/ui/select";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import NumberInputBr from "@transbordo/components/NumberInputBr";
import ProdutoFdsSection from "@transbordo/components/cadastro/ProdutoFdsSection";
import { ORGAOS_REGULAMENTADORES, OrgaoRegulamentadorLogo, } from "@transbordo/components/cadastro/OrgaoRegulamentadorBadge";
function normKey(value) {
    return String(value ?? "")
        .trim()
        .toUpperCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
}
export default function ProdutoModal({ open, onClose, onSave, editingProduto, readOnly, clientes = [], produtos = [], estoque = [], externalError = "", uploadedBy = "", onFdsMetadataChange, }) {
    const [codigo, setCodigo] = useState("");
    const [produto, setProduto] = useState("");
    const [clienteId, setClienteId] = useState("");
    const [clienteNome, setClienteNome] = useState("");
    const [densidadeTabelada, setDensidadeTabelada] = useState(false);
    const [densidade, setDensidade] = useState("");
    const [qtdEmbalagemPorPalete, setQtdEmbalagemPorPalete] = useState("");
    const [filtrado, setFiltrado] = useState(false);
    const [controlado, setControlado] = useState(false);
    const [orgaoRegulamentador, setOrgaoRegulamentador] = useState("");
    const [error, setError] = useState("");
    const [clienteAutoFilled, setClienteAutoFilled] = useState(false);
    const [fdsMeta, setFdsMeta] = useState({
        fds_url: null,
        fds_filename: null,
        fds_uploaded_at: null,
    });
    useEffect(() => {
        if (!open)
            return;
        if (editingProduto) {
            setCodigo(editingProduto.codigo || "");
            setProduto(editingProduto.produto || "");
            setClienteId(editingProduto.cliente_id || "");
            setClienteNome(editingProduto.cliente_nome || "");
            setDensidadeTabelada(editingProduto.densidade_tabelada || false);
            setDensidade(editingProduto.densidade && editingProduto.densidade !== "-"
                ? editingProduto.densidade
                : "");
            setQtdEmbalagemPorPalete(editingProduto.qtd_embalagem_por_palete != null &&
                editingProduto.qtd_embalagem_por_palete !== ""
                ? String(editingProduto.qtd_embalagem_por_palete)
                : "");
            setFiltrado(editingProduto.filtrado || false);
            setControlado(Boolean(editingProduto.controlado));
            setOrgaoRegulamentador(editingProduto.orgao_regulamentador || "");
            setClienteAutoFilled(false);
            setFdsMeta({
                fds_url: editingProduto.fds_url || null,
                fds_filename: editingProduto.fds_filename || null,
                fds_uploaded_at: editingProduto.fds_uploaded_at || null,
            });
        }
        else {
            setCodigo("");
            setProduto("");
            setClienteId("");
            setClienteNome("");
            setDensidadeTabelada(false);
            setDensidade("");
            setQtdEmbalagemPorPalete("");
            setFiltrado(false);
            setControlado(false);
            setOrgaoRegulamentador("");
            setClienteAutoFilled(false);
            setFdsMeta({
                fds_url: null,
                fds_filename: null,
                fds_uploaded_at: null,
            });
        }
        setError("");
    }, [editingProduto?.id, open]);
    const handleFdsMetadataChange = (metadata) => {
        setFdsMeta((prev) => ({ ...prev, ...metadata }));
        onFdsMetadataChange?.(metadata);
    };
    /** Códigos únicos já cadastrados. */
    const codigoOptions = useMemo(() => {
        const map = new Map();
        for (const p of produtos || []) {
            const cod = String(p.codigo || "").trim();
            if (!cod)
                continue;
            const key = normKey(cod);
            if (!map.has(key)) {
                map.set(key, { id: key, codigo: cod });
            }
        }
        return [...map.values()].sort((a, b) => a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }));
    }, [produtos]);
    const codigoNorm = normKey(codigo);
    /** Descrições já em estoque para o código selecionado (somente referência). */
    const descricoesEmEstoque = useMemo(() => {
        if (!codigoNorm)
            return [];
        const map = new Map();
        for (const e of estoque || []) {
            if ((Number(e.saldo_atual) || 0) <= 0)
                continue;
            if (normKey(e.produto_codigo) !== codigoNorm)
                continue;
            const nome = String(e.produto_nome || "").trim();
            if (!nome)
                continue;
            const key = normKey(nome);
            if (!map.has(key)) {
                map.set(key, {
                    id: key,
                    produto: nome,
                    cliente_id: e.cliente_id || null,
                    cliente_nome: e.cliente_nome || "",
                });
            }
        }
        return [...map.values()].sort((a, b) => a.produto.localeCompare(b.produto, "pt-BR", { sensitivity: "base" }));
    }, [estoque, codigoNorm]);
    /** Produtos cadastrados com o mesmo código (para validar duplicidade e cliente). */
    const produtosDoCodigo = useMemo(() => {
        if (!codigoNorm)
            return [];
        return (produtos || []).filter((p) => normKey(p.codigo) === codigoNorm);
    }, [produtos, codigoNorm]);
    const isDuplicateDescricao = useMemo(() => {
        const nomeNorm = normKey(produto);
        if (!codigoNorm || !nomeNorm)
            return false;
        return produtosDoCodigo.some((p) => {
            if (editingProduto?.id && p.id === editingProduto.id)
                return false;
            return normKey(p.produto) === nomeNorm;
        });
    }, [produtosDoCodigo, produto, codigoNorm, editingProduto?.id]);
    const aplicarClienteDoCodigo = (codLabel) => {
        const key = normKey(codLabel);
        if (!key) {
            setClienteAutoFilled(false);
            return;
        }
        // Só preenche automaticamente se o código já tiver saldo em estoque
        const est = (estoque || []).find((e) => (Number(e.saldo_atual) || 0) > 0 &&
            normKey(e.produto_codigo) === key &&
            (e.cliente_nome || e.cliente_id));
        if (est) {
            setClienteId(est.cliente_id || "");
            setClienteNome(est.cliente_nome || "");
            setClienteAutoFilled(true);
            return;
        }
        setClienteAutoFilled(false);
    };
    const handleCodigoChange = (label) => {
        setCodigo(label);
        setError("");
        if (!editingProduto && !readOnly) {
            aplicarClienteDoCodigo(label);
        }
    };
    const handleProdutoChange = (label) => {
        setProduto(label);
        setError("");
    };
    const handleSubmit = (e) => {
        e.preventDefault();
        if (!codigo?.trim() || !produto?.trim()) {
            setError("Preencha os campos obrigatórios (Código e Nome).");
            return;
        }
        // Em criação, codigo+nome já existente é reutilizado no cadastro central
        // (origem promovida para AMBOS quando veio da Industrialização).
        // Em edição, bloqueia colisão com outro registro.
        if (editingProduto && isDuplicateDescricao) {
            setError("Já existe um produto cadastrado com este código e esta descrição. Informe uma descrição diferente.");
            return;
        }
        if (controlado && !orgaoRegulamentador) {
            setError("Selecione o órgão regulamentador do produto controlado.");
            return;
        }
        onSave({
            codigo: codigo.trim(),
            produto: produto.trim(),
            cliente_id: clienteId,
            cliente_nome: clienteNome,
            densidade: densidadeTabelada ? densidade || "-" : "-",
            densidade_tabelada: densidadeTabelada,
            qtd_embalagem_por_palete: qtdEmbalagemPorPalete === "" || qtdEmbalagemPorPalete == null
                ? null
                : Number(qtdEmbalagemPorPalete),
            filtrado,
            controlado,
            orgao_regulamentador: controlado ? orgaoRegulamentador : null,
            data_cadastro: editingProduto?.data_cadastro ||
                new Date().toISOString().split("T")[0],
        });
    };
    const title = readOnly
        ? "Visualizar Produto"
        : editingProduto
            ? "Editar Produto"
            : "Novo Produto";
    const displayError = error || externalError;
    const codigoJaExiste = codigoNorm && codigoOptions.some((o) => o.id === codigoNorm);
    const temEstoqueNoCodigo = descricoesEmEstoque.length > 0;
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && onClose(), children: _jsxs(DialogContent, { className: "max-w-2xl max-h-[90vh] overflow-y-auto", onOpenAutoFocus: (e) => e.preventDefault(), children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: title }) }), _jsxs("form", { onSubmit: handleSubmit, className: "space-y-4", children: [displayError && _jsx("p", { className: "text-sm text-red-600", children: displayError }), _jsxs("div", { className: "grid grid-cols-2 gap-4", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "C\u00F3digo do Produto *" }), _jsx(SearchableSelect, { value: codigo, onChange: (label) => handleCodigoChange(label), options: codigoOptions, getOptionLabel: (o) => o.codigo, getOptionValue: (o) => o.id, placeholder: "Selecione ou digite um c\u00F3digo", disabled: readOnly }), !editingProduto && codigoJaExiste ? (_jsx("p", { className: "text-[11px] text-muted-foreground", children: "C\u00F3digo j\u00E1 cadastrado \u2014 voc\u00EA pode criar outra descri\u00E7\u00E3o." })) : null] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Nome do Produto *" }), _jsx(SearchableSelect, { value: produto, onChange: (label) => handleProdutoChange(label), options: descricoesEmEstoque, getOptionLabel: (o) => o.produto, getOptionValue: (o) => o.id, placeholder: temEstoqueNoCodigo
                                                ? "Nova descrição (veja as existentes)"
                                                : "Ex: INIPOL AD 1700", disabled: readOnly }), temEstoqueNoCodigo ? (_jsx("p", { className: "text-[11px] text-muted-foreground", children: "Lista mostra descri\u00E7\u00F5es j\u00E1 em estoque para este c\u00F3digo." })) : null, isDuplicateDescricao ? (_jsx("p", { className: "text-[11px] text-red-600", children: "Esta descri\u00E7\u00E3o j\u00E1 est\u00E1 cadastrada para este c\u00F3digo." })) : null] })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Cliente" }), _jsx(SearchableSelect, { value: clienteNome, onChange: (label, item) => {
                                        setClienteNome(label);
                                        setClienteId(item?.id || "");
                                        setClienteAutoFilled(false);
                                    }, options: clientes, getOptionLabel: (c) => c.nome, getOptionValue: (c) => c.id, placeholder: "Selecione ou digite um cliente", disabled: readOnly }), clienteAutoFilled && !editingProduto ? (_jsx("p", { className: "text-[11px] text-muted-foreground", children: "Cliente preenchido automaticamente a partir do c\u00F3digo em estoque." })) : null] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Qtd de embalagem por palete" }), _jsx(NumberInputBr, { decimals: 0, min: 0, value: qtdEmbalagemPorPalete, onChange: (v) => setQtdEmbalagemPorPalete(v === "" ? "" : v), placeholder: "0", disabled: readOnly })] }), _jsxs("div", { className: "flex items-center justify-between p-3 rounded-lg border border-border bg-muted/40/50", children: [_jsxs("div", { children: [_jsx(Label, { children: "Densidade Tabelada?" }), _jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: "Indica se o produto possui densidade cadastrada" })] }), _jsx(Switch, { checked: densidadeTabelada, onCheckedChange: setDensidadeTabelada, disabled: readOnly })] }), densidadeTabelada && (_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Densidade (g/cm\u00B3)" }), _jsx(NumberInputBr, { decimals: 3, value: densidade, onChange: (v) => setDensidade(v === "" ? "" : v), placeholder: "0,000", disabled: readOnly })] })), _jsxs("div", { className: "flex items-center justify-between p-3 rounded-lg border border-border bg-muted/40/50", children: [_jsxs("div", { children: [_jsx(Label, { children: "Produto Filtrado?" }), _jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: "Indica se o produto passa por filtra\u00E7\u00E3o" })] }), _jsx(Switch, { checked: filtrado, onCheckedChange: setFiltrado, disabled: readOnly })] }), _jsxs("div", { className: "flex items-center justify-between p-3 rounded-lg border border-border bg-muted/40/50", children: [_jsxs("div", { children: [_jsx(Label, { children: "Produto Controlado?" }), _jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: "Indica se o produto \u00E9 controlado por \u00F3rg\u00E3o regulamentador" })] }), _jsx(Switch, { checked: controlado, onCheckedChange: (checked) => {
                                        setControlado(checked);
                                        if (!checked)
                                            setOrgaoRegulamentador("");
                                        setError("");
                                    }, disabled: readOnly })] }), controlado && (_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "\u00D3rg\u00E3o Regulamentador *" }), _jsxs(Select, { value: orgaoRegulamentador || undefined, onValueChange: (value) => {
                                        setOrgaoRegulamentador(value);
                                        setError("");
                                    }, disabled: readOnly, children: [_jsx(SelectTrigger, { className: "h-10 bg-card", children: _jsx(SelectValue, { placeholder: "Selecione o \u00F3rg\u00E3o" }) }), _jsx(SelectContent, { children: ORGAOS_REGULAMENTADORES.map((orgao) => (_jsx(SelectItem, { value: orgao.value, children: _jsxs("span", { className: "inline-flex items-center gap-2", children: [_jsx(OrgaoRegulamentadorLogo, { orgao: orgao.value, className: "w-4 h-4" }), orgao.label] }) }, orgao.value))) })] })] })), editingProduto?.id ? (_jsx(ProdutoFdsSection, { produtoId: editingProduto.id, fdsUrl: fdsMeta.fds_url, fdsFilename: fdsMeta.fds_filename, fdsUploadedAt: fdsMeta.fds_uploaded_at, uploadedBy: uploadedBy, onMetadataChange: handleFdsMetadataChange, readOnly: readOnly })) : null, !readOnly && (_jsxs(DialogFooter, { children: [_jsx(Button, { type: "button", variant: "ghost", onClick: onClose, children: "Cancelar" }), _jsx(Button, { type: "submit", disabled: isDuplicateDescricao, children: editingProduto ? "Salvar Alterações" : "Cadastrar Produto" })] }))] })] }) }));
}
