import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState, useEffect, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { Input } from "@shared/components/ui/input";
import { Label } from "@shared/components/ui/label";
import { AlertCircle } from "lucide-react";
import { UNIDADES } from "@transbordo/components/entrada/LoteBlock";
import { TIPOS_EMBALAGEM_ENTRADA } from "@transbordo/lib/tiposEmbalagem";
import NumberInputBr from "@transbordo/components/NumberInputBr";
import { formatCurrency } from "@transbordo/lib/format";
import { getEstoqueNotaFiscal, getEstoqueNotaFiscalTroca, getEstoqueQuantidadeEntrada, } from "@transbordo/lib/estoqueSaldo";
function toInputDate(value) {
    if (!value)
        return "";
    const s = String(value);
    if (/^\d{4}-\d{2}-\d{2}/.test(s))
        return s.slice(0, 10);
    const d = new Date(s);
    if (Number.isNaN(d.getTime()))
        return "";
    return d.toISOString().slice(0, 10);
}
export default function EstoqueEditModal({ open, onClose, onSave, item }) {
    const [notaFiscal, setNotaFiscal] = useState("");
    const [notaFiscalTroca, setNotaFiscalTroca] = useState("");
    const [lote, setLote] = useState("");
    const [quantidade, setQuantidade] = useState("");
    const [unidade, setUnidade] = useState("kg");
    const [dataFabricacao, setDataFabricacao] = useState("");
    const [dataValidade, setDataValidade] = useState("");
    const [precoUnitario, setPrecoUnitario] = useState("");
    const [tipoEmbalagem, setTipoEmbalagem] = useState("");
    const [pesoLiquido, setPesoLiquido] = useState("");
    const [qtdEmbalagens, setQtdEmbalagens] = useState("");
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);
    const savingRef = useRef(false);
    const itemId = item?.id;
    const embalado = !!item?.embalado;
    useEffect(() => {
        if (!open || !item)
            return;
        setNotaFiscal(getEstoqueNotaFiscal(item));
        setNotaFiscalTroca(getEstoqueNotaFiscalTroca(item));
        setLote(item.lote || "");
        const quantidadeEntrada = getEstoqueQuantidadeEntrada(item);
        setQuantidade(item.quantidade != null && item.quantidade !== ""
            ? String(quantidadeEntrada)
            : "");
        setUnidade(item.unidade_medida || "kg");
        setDataFabricacao(toInputDate(item.data_fabricacao));
        setDataValidade(toInputDate(item.data_validade));
        setPrecoUnitario(item.preco_unitario != null && item.preco_unitario !== ""
            ? String(item.preco_unitario)
            : "");
        setTipoEmbalagem(item.tipo_embalagem || "");
        setPesoLiquido(item.peso_liquido != null && item.peso_liquido !== ""
            ? String(item.peso_liquido)
            : "");
        setQtdEmbalagens(item.quantidade_embalagens != null && item.quantidade_embalagens !== ""
            ? String(item.quantidade_embalagens)
            : "");
        setError("");
        savingRef.current = false;
        setSaving(false);
    }, [open, itemId]);
    const qtd = parseFloat(quantidade) || 0;
    const preco = parseFloat(precoUnitario) || 0;
    const custoTotal = qtd * preco;
    const peso = parseFloat(pesoLiquido) || 0;
    const embQtd = parseFloat(qtdEmbalagens) || 0;
    const totalEmbalagens = peso * embQtd;
    const embalagemDiverge = embalado && qtd > 0 && Math.abs(totalEmbalagens - qtd) > 0.001;
    const produtoLabel = item?.produto_codigo && item?.produto_nome
        ? `${item.produto_codigo} — ${item.produto_nome}`
        : item?.produto_nome || item?.produto_codigo || "-";
    const handleSubmit = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (savingRef.current)
            return;
        if (!notaFiscal.trim()) {
            setError("Nota Fiscal é obrigatória.");
            return;
        }
        if (!lote.trim()) {
            setError("Lote é obrigatório.");
            return;
        }
        if (!quantidade || qtd <= 0) {
            setError("Quantidade deve ser positiva.");
            return;
        }
        if (!unidade) {
            setError("Unidade de Medida é obrigatória.");
            return;
        }
        if (embalado && embalagemDiverge) {
            setError("A soma do peso líquido das embalagens deve ser igual à quantidade.");
            return;
        }
        savingRef.current = true;
        setSaving(true);
        setError("");
        try {
            await onSave({
                nota_fiscal: notaFiscal.trim(),
                nota_fiscal_troca: notaFiscalTroca.trim() || null,
                lote: lote.trim(),
                quantidade: qtd,
                unidade_medida: unidade,
                data_fabricacao: dataFabricacao || null,
                data_validade: dataValidade || null,
                preco_unitario: preco,
                custo_total: custoTotal,
                tipo_embalagem: embalado ? tipoEmbalagem || null : null,
                peso_liquido: embalado ? peso || null : null,
                quantidade_embalagens: embalado ? embQtd || null : null,
            });
        }
        catch (err) {
            setError(err?.message || "Não foi possível salvar. Tente novamente.");
            savingRef.current = false;
            setSaving(false);
        }
    };
    return (_jsx(Dialog, { open: open && !!item, onOpenChange: (v) => {
            if (!v && !savingRef.current)
                onClose();
        }, children: _jsxs(DialogContent, { className: "max-w-lg max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: "Editar Estoque" }) }), !item ? null : (_jsxs("form", { onSubmit: handleSubmit, className: "space-y-4", children: [error && (_jsxs("div", { className: "flex items-center gap-2 px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm", children: [_jsx(AlertCircle, { className: "w-4 h-4 flex-shrink-0" }), error] })), _jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg border border-border bg-muted/40", children: [_jsxs("div", { className: "space-y-1", children: [_jsx(Label, { className: "text-muted-foreground", children: "Cliente" }), _jsx("p", { className: "text-sm font-medium text-foreground", children: item.cliente_nome || "-" })] }), _jsxs("div", { className: "space-y-1", children: [_jsx(Label, { className: "text-muted-foreground", children: "Produto" }), _jsx("p", { className: "text-sm font-medium text-foreground break-words", children: produtoLabel }), embalado && (_jsx("span", { className: "inline-flex mt-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-orange-200 text-orange-800", children: "Embalado" }))] })] }), _jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-3", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Nota Fiscal *" }), _jsx(Input, { value: notaFiscal, onChange: (e) => setNotaFiscal(e.target.value), placeholder: "NF original", disabled: saving, className: "bg-card" }), _jsx("p", { className: "text-[11px] text-muted-foreground", children: "Nota fiscal original \u2014 preservada ap\u00F3s troca." })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Troca Fiscal" }), _jsx(Input, { value: notaFiscalTroca, onChange: (e) => setNotaFiscalTroca(e.target.value), placeholder: "Nova NF ap\u00F3s troca", disabled: saving, className: "bg-card" }), _jsx("p", { className: "text-[11px] text-muted-foreground", children: "Informe a nova nota fiscal, se houver troca." })] })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Lote *" }), _jsx(Input, { value: lote, onChange: (e) => setLote(e.target.value), placeholder: "N\u00FAmero do lote", disabled: saving, className: "bg-card" })] }), _jsxs("div", { className: "grid grid-cols-2 gap-3", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Quantidade *" }), _jsx(NumberInputBr, { decimals: 0, min: 0, value: quantidade, onChange: (v) => setQuantidade(v === "" ? "" : v), placeholder: "0", disabled: saving, className: "bg-card" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Unidade *" }), _jsx("select", { value: unidade, onChange: (e) => setUnidade(e.target.value), disabled: saving, className: "flex h-10 w-full rounded-md border border-input bg-card px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50", children: UNIDADES.map((u) => (_jsx("option", { value: u, children: u }, u))) })] })] }), _jsxs("div", { className: "grid grid-cols-2 gap-3", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Data de Fabrica\u00E7\u00E3o" }), _jsx(Input, { type: "date", value: dataFabricacao, onChange: (e) => setDataFabricacao(e.target.value), disabled: saving, className: "bg-card" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Data de Validade" }), _jsx(Input, { type: "date", value: dataValidade, onChange: (e) => setDataValidade(e.target.value), disabled: saving, className: "bg-card" })] })] }), _jsxs("div", { className: "grid grid-cols-2 gap-3", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Pre\u00E7o Unit\u00E1rio (R$)" }), _jsx(NumberInputBr, { decimals: 4, min: 0, value: precoUnitario, onChange: (v) => setPrecoUnitario(v === "" ? "" : v), placeholder: "0,0000", disabled: saving, className: "bg-card" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Custo Total (R$)" }), _jsx(Input, { value: formatCurrency(custoTotal), disabled: true, className: "bg-muted/40 font-medium text-green-600" })] })] }), embalado && (_jsxs("div", { className: "space-y-3 p-3 rounded-lg border border-border", children: [_jsx("p", { className: "text-xs font-medium text-muted-foreground uppercase tracking-wide", children: "Embalagem" }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Tipo de Embalagem" }), _jsxs("select", { value: tipoEmbalagem, onChange: (e) => setTipoEmbalagem(e.target.value), disabled: saving, className: "flex h-10 w-full rounded-md border border-input bg-card px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50", children: [_jsx("option", { value: "", children: "Selecione" }), tipoEmbalagem &&
                                                    !TIPOS_EMBALAGEM_ENTRADA.includes(tipoEmbalagem) && (_jsx("option", { value: tipoEmbalagem, children: tipoEmbalagem })), TIPOS_EMBALAGEM_ENTRADA.map((tipoEmb) => (_jsx("option", { value: tipoEmb, children: tipoEmb }, tipoEmb)))] })] }), _jsxs("div", { className: "grid grid-cols-3 gap-3", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Peso L\u00EDq." }), _jsx(NumberInputBr, { decimals: 0, min: 0, value: pesoLiquido, onChange: (v) => setPesoLiquido(v === "" ? "" : v), placeholder: "0", disabled: saving, className: "bg-card" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Qtd. Embalagens" }), _jsx(NumberInputBr, { decimals: 0, min: 0, value: qtdEmbalagens, onChange: (v) => setQtdEmbalagens(v === "" ? "" : v), placeholder: "0", disabled: saving, className: "bg-card" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Total" }), _jsx(Input, { value: totalEmbalagens || "", disabled: true, className: `bg-muted/40 font-medium ${embalagemDiverge ? "text-red-600" : ""}` })] })] }), embalagemDiverge && (_jsxs("p", { className: "text-xs text-red-600", children: ["Peso l\u00EDq. \u00D7 qtd. embalagens deve ser igual \u00E0 quantidade (", qtd, ")."] }))] })), _jsxs(DialogFooter, { children: [_jsx(Button, { type: "button", variant: "ghost", onClick: onClose, disabled: saving, children: "Cancelar" }), _jsx(Button, { type: "submit", disabled: saving, children: saving ? "Salvando..." : "Salvar Alterações" })] })] }))] }) }));
}
