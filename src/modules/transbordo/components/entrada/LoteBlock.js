import { jsxs as _jsxs, jsx as _jsx } from "react/jsx-runtime";
import { Input } from "@shared/components/ui/input";
import { Label } from "@shared/components/ui/label";
import { Button } from "@shared/components/ui/button";
import { Checkbox } from "@shared/components/ui/checkbox";
import { Switch } from "@shared/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from "@shared/components/ui/select";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import DateInputBr from "@transbordo/components/cadastro/DateInputBr";
import NumberInputBr from "@transbordo/components/NumberInputBr";
import { ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { formatCurrency, formatNum, formatMass, formatVolume, roundMass, roundVolume, } from "@transbordo/lib/format";
import { TIPOS_RECEBIMENTO, resolveTipoRecebimento, } from "@transbordo/lib/tipoRecebimento";
import { TIPOS_EMBALAGEM_ENTRADA } from "@transbordo/lib/tiposEmbalagem";
import { applyTipoRecebimento } from "@transbordo/lib/entradaForm";
const UNIDADES = ["kg", "L", "lb", "gal", "unid."];
const INPUT_EDITABLE = "bg-card";
const emptyLote = () => ({
    produto_id: "",
    produto_nome: "",
    produto_codigo: "",
    nota_fiscal: "",
    lote: "",
    fornecedor: "",
    densidade: "",
    quantidade: "",
    quantidade_nf: "",
    unidade_medida: "",
    data_fabricacao: "",
    data_validade: "",
    validade_indeterminada: false,
    preco_unitario: "",
    tipo_recebimento: "granel",
    embalado: false,
    tipo_embalagem: "",
    peso_liquido: "",
    quantidade_embalagens: "",
    local_armazenagem: "",
    qtd_paletes: "",
    placa: "",
    barril: "",
    volume: "",
    tara: "",
    lacres: "",
    eslinga: "",
    gps: "",
    menor_teste: "",
    fracionado: false,
    vasilhame_existente_id: null,
    vasilhame_id: null,
    peso_bruto: "",
});
export { emptyLote, UNIDADES };
const formatMoeda = (v) => formatCurrency(v);
function SummaryItem({ label, value }) {
    return (_jsxs("span", { className: "text-sm text-foreground/80 min-w-0 truncate", children: [_jsxs("span", { className: "text-muted-foreground", children: [label, ":"] }), " ", _jsx("span", { title: value && value !== "—" ? String(value) : undefined, children: value || "—" })] }));
}
function qtdEmbalagensFromPeso(quantidade, peso) {
    const total = Number(quantidade) || 0;
    const pesoNum = Number(peso) || 0;
    if (total <= 0 || pesoNum <= 0)
        return "";
    return total / pesoNum;
}
function pesoLiquidoFromQtd(quantidade, qtdEmb) {
    const total = Number(quantidade) || 0;
    const qtd = Number(qtdEmb) || 0;
    if (total <= 0 || qtd <= 0)
        return "";
    return total / qtd;
}
function recalcVasilhame(lote, densOverride) {
    const dens = densOverride != null
        ? densOverride
        : parseFloat(String(lote.densidade || "0").replace(",", ".")) || 0;
    const volume = roundVolume(lote.volume || 0);
    const tara = roundMass(lote.tara || 0);
    const pesoLiquido = roundMass(volume * dens);
    const pesoBruto = roundMass(tara + pesoLiquido);
    const volumeValue = lote.volume === "" || lote.volume == null ? "" : volume;
    return {
        ...lote,
        volume: volumeValue,
        peso_liquido: dens > 0 && volume > 0 ? pesoLiquido : "",
        peso_bruto: dens > 0 && volume > 0 ? pesoBruto : "",
        quantidade: volume > 0 ? String(volume) : "",
        unidade_medida: "L",
    };
}
export default function LoteBlock({ index, lote, onChange, onRemove, readOnly, produtos, vasilhames = [], clienteSelected = false, canRemove, collapsed = false, onToggleCollapse, hideTipoSelect = false, hideProduto = false, lockTipo = false, allowedTipos = null, }) {
    const update = (field, value) => {
        onChange({ ...lote, [field]: value });
    };
    const tipo = resolveTipoRecebimento(lote);
    const isEmbalado = tipo === "embalado";
    const isVasilhame = tipo === "vasilhame";
    const produtoSelecionado = produtos.find((p) => p.id === lote.produto_id);
    const densidadeTabelada = produtoSelecionado?.densidade_tabelada || false;
    const densidadeNum = parseFloat(String(lote.densidade || "0").replace(",", ".")) || 0;
    const fracionadoVasilhames = vasilhames.filter((v) => v.fracionado === true &&
        (v.status || "No Pátio") === "No Pátio" &&
        (v.produto_id === lote.produto_id ||
            (lote.produto_nome &&
                v.produto_nome?.toLowerCase() === lote.produto_nome.toLowerCase())));
    const selectedFracionado = fracionadoVasilhames.find((v) => (lote.vasilhame_existente_id &&
        v.id === lote.vasilhame_existente_id) ||
        (v.placa &&
            v.placa === lote.placa &&
            String(v.barril || "") === String(lote.barril || ""))) ||
        fracionadoVasilhames.find((v) => v.placa && v.placa === lote.placa);
    const vasilhameCadastrados = (() => {
        const unique = fracionadoVasilhames.filter((v, i, arr) => v.placa &&
            arr.findIndex((x) => x.placa === v.placa && x.barril === v.barril) === i);
        return unique;
    })();
    const handleProdutoChange = (label, item) => {
        if (item) {
            const updates = {
                produto_id: item.id,
                produto_nome: item.produto,
                produto_codigo: item.codigo || "",
            };
            if (item.densidade_tabelada) {
                updates.densidade = item.densidade || "";
            }
            let next = { ...lote, ...updates };
            if (isVasilhame) {
                next = recalcVasilhame(next, parseFloat(String(next.densidade || "0").replace(",", ".")) || 0);
            }
            onChange(next);
        }
        else {
            onChange({ ...lote, produto_id: "", produto_nome: "", produto_codigo: "" });
        }
    };
    const handleTipoChange = (value) => {
        let next = applyTipoRecebimento(lote, value);
        if (value === "vasilhame") {
            next = recalcVasilhame(next);
        }
        onChange(next);
    };
    const updateVasilhameField = (field, value) => {
        const updated = { ...lote, [field]: value };
        onChange(recalcVasilhame(updated));
    };
    const handleQuantidadeChange = (value) => {
        const quantidade = value === "" ? "" : value;
        const next = { ...lote, quantidade };
        if (isEmbalado && Number(quantidade) > 0 && Number(lote.peso_liquido) > 0) {
            next.quantidade_embalagens = qtdEmbalagensFromPeso(quantidade, lote.peso_liquido);
        }
        onChange(next);
    };
    const handlePesoLiquidoChange = (value) => {
        const peso = value === "" ? "" : value;
        const next = { ...lote, peso_liquido: peso };
        if (peso === "") {
            next.quantidade_embalagens = "";
        }
        else if (Number(lote.quantidade) > 0 && Number(peso) > 0) {
            next.quantidade_embalagens = qtdEmbalagensFromPeso(lote.quantidade, peso);
        }
        onChange(next);
    };
    const handleQtdEmbalagensChange = (value) => {
        const qtdEmb = value === "" ? "" : value;
        const next = { ...lote, quantidade_embalagens: qtdEmb };
        if (Number(qtdEmb) > 0 && Number(lote.quantidade) > 0) {
            next.peso_liquido = pesoLiquidoFromQtd(lote.quantidade, qtdEmb);
        }
        onChange(next);
    };
    const produtoDisplay = lote.produto_codigo && lote.produto_nome
        ? `${lote.produto_codigo} - ${lote.produto_nome}`
        : lote.produto_nome || "";
    // ── Cálculos do bloco ──
    const lQtd = parseFloat(lote.quantidade) || 0;
    const lPreco = parseFloat(lote.preco_unitario) || 0;
    const lCustoTotal = lQtd * lPreco;
    const qtdDisplay = lote.quantidade !== "" && lote.quantidade != null
        ? formatNum(lQtd, 3)
        : "";
    if (collapsed) {
        return (_jsx("div", { className: "rounded-lg border border-border bg-muted/40/40 px-4 py-3", children: _jsxs("div", { className: "flex items-start justify-between gap-3", children: [_jsxs("div", { className: "min-w-0 flex-1 space-y-2", children: [_jsxs("div", { className: "flex items-center gap-2 flex-wrap", children: [_jsxs("span", { className: "inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-primary/10 text-primary", children: ["Bloco ", index + 1] }), _jsx("span", { className: "text-xs text-muted-foreground", children: TIPOS_RECEBIMENTO.find((t) => t.value === tipo)?.label || "Granel" })] }), _jsxs("div", { className: "flex flex-wrap items-center gap-x-4 gap-y-1", children: [_jsx(SummaryItem, { label: "Produto", value: produtoDisplay }), _jsx(SummaryItem, { label: "Nota", value: lote.nota_fiscal }), _jsx(SummaryItem, { label: "Lote", value: lote.lote }), _jsx(SummaryItem, { label: isVasilhame ? "Volume" : "Quantidade", value: isVasilhame
                                            ? lote.volume
                                                ? `${formatVolume(lote.volume)} L`
                                                : ""
                                            : qtdDisplay }), !isVasilhame && (_jsx(SummaryItem, { label: "Unidade", value: lote.unidade_medida })), isVasilhame && (_jsx(SummaryItem, { label: "Placa", value: lote.placa }))] })] }), _jsxs("div", { className: "flex items-center gap-1 shrink-0", children: [onToggleCollapse && (_jsx("button", { type: "button", onClick: onToggleCollapse, className: "text-muted-foreground hover:text-foreground transition-colors p-1", title: "Expandir bloco", "aria-label": "Expandir bloco", children: _jsx(ChevronDown, { className: "w-4 h-4" }) })), canRemove && !readOnly && (_jsx("button", { type: "button", onClick: onRemove, className: "text-red-400 hover:text-red-600 transition-colors p-1", title: "Remover bloco", "aria-label": "Remover bloco", children: _jsx(Trash2, { className: "w-4 h-4" }) }))] })] }) }));
    }
    return (_jsxs("div", { className: "p-4 rounded-lg border border-border bg-muted/40/40 space-y-4", children: [_jsxs("div", { className: "flex items-center justify-between gap-3", children: [_jsxs("div", { className: "flex items-center gap-3 min-w-0 flex-wrap", children: [_jsxs("span", { className: "inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-primary/10 text-primary shrink-0", children: ["Bloco ", index + 1] }), !hideTipoSelect && (_jsxs("div", { className: "flex items-center gap-2 min-w-0", children: [_jsx(Label, { htmlFor: `tipo-recebimento-${index}`, className: "text-xs text-muted-foreground whitespace-nowrap", children: "Tipo" }), _jsxs(Select, { value: tipo, onValueChange: handleTipoChange, disabled: readOnly || lockTipo, children: [_jsx(SelectTrigger, { id: `tipo-recebimento-${index}`, className: `h-8 w-[140px] text-xs ${INPUT_EDITABLE}`, children: _jsx(SelectValue, { placeholder: "Selecione" }) }), _jsx(SelectContent, { children: (allowedTipos
                                                    ? TIPOS_RECEBIMENTO.filter((t) => allowedTipos.includes(t.value))
                                                    : TIPOS_RECEBIMENTO).map((t) => (_jsx(SelectItem, { value: t.value, className: "text-xs", children: t.label }, t.value))) })] })] }))] }), _jsxs("div", { className: "flex items-center gap-1 shrink-0", children: [onToggleCollapse && (_jsx("button", { type: "button", onClick: onToggleCollapse, className: "text-muted-foreground hover:text-foreground transition-colors p-1", title: "Minimizar bloco", "aria-label": "Minimizar bloco", children: _jsx(ChevronUp, { className: "w-4 h-4" }) })), canRemove && !readOnly && (_jsxs(Button, { type: "button", variant: "ghost", size: "sm", onClick: onRemove, className: "text-red-500 hover:text-red-700 h-7 px-2", children: [_jsx(Trash2, { className: "w-3.5 h-3.5" }), "Remover"] }))] })] }), !hideProduto && (_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Produto *" }), _jsx(SearchableSelect, { value: produtoDisplay, onChange: handleProdutoChange, options: produtos, getOptionLabel: (p) => `${p.codigo || ""} - ${p.produto}`, getOptionValue: (p) => p.id, placeholder: clienteSelected
                            ? "Selecione um produto"
                            : "Selecione um cliente primeiro", disabled: readOnly || !clienteSelected, inputClassName: INPUT_EDITABLE })] })), _jsxs("div", { className: "grid grid-cols-2 gap-3", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Nota Fiscal *" }), _jsx(Input, { value: lote.nota_fiscal || "", onChange: (e) => update("nota_fiscal", e.target.value), placeholder: "Ex: NF-001234", disabled: readOnly, className: INPUT_EDITABLE })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Lote *" }), _jsx(Input, { value: lote.lote || "", onChange: (e) => update("lote", e.target.value), placeholder: "Ex: L-2026-001", disabled: readOnly, className: INPUT_EDITABLE })] }), _jsxs("div", { className: "space-y-1.5 col-span-2", children: [_jsx(Label, { children: "Fornecedor" }), _jsx(Input, { value: lote.fornecedor || "", onChange: (e) => update("fornecedor", e.target.value), placeholder: "Nome do fornecedor", disabled: readOnly, className: INPUT_EDITABLE })] })] }), !isVasilhame && (_jsxs("div", { className: `grid gap-3 ${isEmbalado ? "grid-cols-2" : "grid-cols-3"}`, children: [!isEmbalado && (_jsxs("div", { className: "space-y-1.5", children: [_jsxs(Label, { children: ["Densidade ", densidadeTabelada ? "(Tabelada)" : "*"] }), _jsx(NumberInputBr, { decimals: 4, value: lote.densidade || "", onChange: (v) => update("densidade", v === "" ? "" : v), placeholder: densidadeTabelada ? "Automático" : "Ex: 0,7900", disabled: readOnly || densidadeTabelada, className: densidadeTabelada ? "bg-muted/40" : INPUT_EDITABLE })] })), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Quantidade *" }), _jsx(NumberInputBr, { decimals: 3, min: 0, value: lote.quantidade || "", onChange: handleQuantidadeChange, placeholder: "0", disabled: readOnly, className: INPUT_EDITABLE }), lote.quantidade_nf != null &&
                                lote.quantidade_nf !== "" &&
                                String(lote.quantidade_nf) !== String(lote.quantidade) && (_jsxs("p", { className: "text-xs text-amber-700", children: ["Ajustado pela pesagem (NF: ", formatNum(lote.quantidade_nf, 0), " ", lote.unidade_medida || "", ")"] }))] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Unidade *" }), _jsx(SearchableSelect, { value: lote.unidade_medida || "", onChange: (label) => update("unidade_medida", label), options: UNIDADES.map((u) => ({ value: u })), getOptionLabel: (u) => u.value, getOptionValue: (u) => u.value, placeholder: "Selecione", disabled: readOnly, inputClassName: INPUT_EDITABLE })] })] })), isVasilhame && (_jsxs("div", { className: "space-y-1.5", children: [_jsxs(Label, { children: ["Densidade ", densidadeTabelada ? "(Tabelada)" : "*"] }), _jsx(NumberInputBr, { decimals: 4, value: lote.densidade || "", onChange: (v) => {
                            const dens = v === ""
                                ? 0
                                : parseFloat(String(v).replace(",", ".")) || 0;
                            onChange(recalcVasilhame({ ...lote, densidade: v === "" ? "" : v }, dens));
                        }, placeholder: densidadeTabelada ? "Automático" : "Ex: 0,7900", disabled: readOnly || densidadeTabelada, className: densidadeTabelada ? "bg-muted/40" : INPUT_EDITABLE })] })), _jsxs("div", { className: "grid grid-cols-2 gap-3", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Data de Fabrica\u00E7\u00E3o" }), _jsx(DateInputBr, { value: lote.data_fabricacao || "", onChange: (v) => update("data_fabricacao", v), disabled: readOnly, className: INPUT_EDITABLE })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsxs("div", { className: "flex items-center justify-between gap-2 min-h-5", children: [_jsx(Label, { children: "Data de Validade" }), _jsxs("label", { htmlFor: `validade-indeterminada-${index}`, className: "flex items-center gap-1.5 cursor-pointer select-none", children: [_jsx(Checkbox, { id: `validade-indeterminada-${index}`, checked: !!lote.validade_indeterminada, onCheckedChange: (checked) => {
                                                    const indeterminada = checked === true;
                                                    onChange({
                                                        ...lote,
                                                        validade_indeterminada: indeterminada,
                                                        data_validade: indeterminada ? "" : lote.data_validade,
                                                    });
                                                }, disabled: readOnly }), _jsx("span", { className: "text-xs text-muted-foreground whitespace-nowrap", children: "Indeterminado" })] })] }), _jsx(DateInputBr, { value: lote.validade_indeterminada ? "" : lote.data_validade || "", onChange: (v) => onChange({
                                    ...lote,
                                    data_validade: v,
                                    validade_indeterminada: false,
                                }), disabled: readOnly || !!lote.validade_indeterminada, className: lote.validade_indeterminada ? "bg-muted/40" : INPUT_EDITABLE })] })] }), _jsxs("div", { className: "grid grid-cols-2 gap-3", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Pre\u00E7o Unit\u00E1rio (R$)" }), _jsx(NumberInputBr, { decimals: 4, min: 0, value: lote.preco_unitario || "", onChange: (v) => update("preco_unitario", v === "" ? "" : v), placeholder: "0,0000", disabled: readOnly, className: INPUT_EDITABLE })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Custo Total (R$)" }), _jsx(Input, { value: formatMoeda(lCustoTotal), disabled: true, className: "bg-muted/40 font-medium" })] })] }), isEmbalado && (_jsxs("div", { className: "grid grid-cols-2 gap-3 p-3 rounded-lg border border-border", children: [_jsxs("div", { className: "col-span-2 space-y-1.5", children: [_jsx(Label, { children: "Tipo de Embalagem *" }), _jsxs(Select, { value: lote.tipo_embalagem || undefined, onValueChange: (value) => update("tipo_embalagem", value), disabled: readOnly, children: [_jsx(SelectTrigger, { className: `h-10 ${INPUT_EDITABLE}`, children: _jsx(SelectValue, { placeholder: "Selecione" }) }), _jsxs(SelectContent, { children: [lote.tipo_embalagem &&
                                                !TIPOS_EMBALAGEM_ENTRADA.includes(lote.tipo_embalagem) && (_jsx(SelectItem, { value: lote.tipo_embalagem, children: lote.tipo_embalagem })), TIPOS_EMBALAGEM_ENTRADA.map((tipoEmb) => (_jsx(SelectItem, { value: tipoEmb, children: tipoEmb }, tipoEmb)))] })] })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Peso L\u00EDquido *" }), _jsx(NumberInputBr, { decimals: 3, min: 0, value: lote.peso_liquido || "", onChange: handlePesoLiquidoChange, placeholder: "0", disabled: readOnly, className: INPUT_EDITABLE })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Qtd. Embalagens *" }), _jsx(NumberInputBr, { decimals: 3, min: 0, trimTrailingZeros: true, value: lote.quantidade_embalagens || "", onChange: handleQtdEmbalagensChange, placeholder: "0", disabled: readOnly, className: INPUT_EDITABLE })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Local Armazenagem *" }), _jsxs(Select, { value: lote.local_armazenagem || undefined, onValueChange: (value) => update("local_armazenagem", value), disabled: readOnly, children: [_jsx(SelectTrigger, { className: `h-10 ${INPUT_EDITABLE}`, children: _jsx(SelectValue, { placeholder: "Selecione" }) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "Tenda", children: "Tenda" }), _jsx(SelectItem, { value: "P\u00E1tio", children: "P\u00E1tio" })] })] })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Qtd Paletes *" }), _jsx(NumberInputBr, { decimals: 0, min: 0, value: lote.qtd_paletes || "", onChange: (v) => update("qtd_paletes", v === "" ? "" : v), placeholder: "0", disabled: readOnly, className: INPUT_EDITABLE })] })] })), isVasilhame && (_jsxs("div", { className: "grid grid-cols-3 gap-3 p-3 rounded-lg border border-border", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "N\u00BA da Placa *" }), _jsx(SearchableSelect, { value: lote.placa || "", onChange: (label, item) => {
                                    if (item) {
                                        const isFracionadoPatio = item.fracionado === true &&
                                            (item.status || "No Pátio") === "No Pátio";
                                        const sameTank = lote.vasilhame_existente_id === item.id;
                                        const updated = {
                                            ...lote,
                                            placa: item.placa,
                                            barril: item.barril || lote.barril || "",
                                            tara: item.tara != null ? roundMass(item.tara) : lote.tara,
                                            vasilhame_existente_id: isFracionadoPatio ? item.id : null,
                                            fracionado: isFracionadoPatio
                                                ? sameTank
                                                    ? !!lote.fracionado
                                                    : false
                                                : false,
                                        };
                                        onChange(recalcVasilhame(updated));
                                    }
                                    else {
                                        onChange(recalcVasilhame({
                                            ...lote,
                                            placa: label,
                                            vasilhame_existente_id: null,
                                        }));
                                    }
                                }, options: vasilhameCadastrados, getOptionLabel: (v) => {
                                    const base = `${v.placa || ""} - ${v.barril || ""}`;
                                    return `${base} (Fracionado · ${formatVolume(v.volume)} L)`;
                                }, getOptionValue: (v) => v.id, placeholder: "Digite ou selecione fracionado...", disabled: readOnly, inputClassName: INPUT_EDITABLE }), selectedFracionado && (_jsxs("p", { className: "text-xs text-primary font-medium", children: ["Tanque no p\u00E1tio (fracionado) \u2014 volume atual:", " ", formatVolume(selectedFracionado.volume), " L. O volume informado ser\u00E1 somado a este registro. Deixe \"Fracionado\" desmarcado se o tanque estiver sendo completado."] }))] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "N\u00BA do Barril" }), _jsx(Input, { value: lote.barril || "", onChange: (e) => updateVasilhameField("barril", e.target.value), placeholder: "N\u00BA barril", disabled: readOnly, className: INPUT_EDITABLE })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Volume (L) *" }), _jsx(NumberInputBr, { decimals: 3, trimTrailingZeros: true, value: lote.volume || "", onChange: (v) => updateVasilhameField("volume", v === "" ? "" : roundVolume(v)), placeholder: "0", disabled: readOnly, className: INPUT_EDITABLE })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Tara (kg)" }), _jsx(NumberInputBr, { decimals: 0, value: lote.tara || "", onChange: (v) => updateVasilhameField("tara", v === "" ? "" : roundMass(v)), placeholder: "0", disabled: readOnly, className: INPUT_EDITABLE })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Lacres" }), _jsx(Input, { value: lote.lacres || "", onChange: (e) => update("lacres", e.target.value), placeholder: "N\u00BA lacres", disabled: readOnly, className: INPUT_EDITABLE })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Peso L\u00EDquido (kg) - auto" }), _jsx(Input, { value: densidadeNum > 0 && (parseFloat(lote.volume) || 0) > 0
                                    ? formatMass(lote.peso_liquido || 0)
                                    : "", disabled: true, className: "bg-muted/40 font-medium" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Peso Bruto (kg) - auto" }), _jsx(Input, { value: densidadeNum > 0 && (parseFloat(lote.volume) || 0) > 0
                                    ? formatMass(lote.peso_bruto || 0)
                                    : "", disabled: true, className: "bg-muted/40 font-medium" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Eslinga" }), _jsx(Input, { value: lote.eslinga || "", onChange: (e) => update("eslinga", e.target.value), placeholder: "Eslinga", disabled: readOnly, className: INPUT_EDITABLE })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "GPS" }), _jsx(Input, { value: lote.gps || "", onChange: (e) => update("gps", e.target.value), placeholder: "GPS", disabled: readOnly, className: INPUT_EDITABLE })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Menor Teste" }), _jsx(Input, { type: "date", value: lote.menor_teste || "", onChange: (e) => update("menor_teste", e.target.value), disabled: readOnly, className: INPUT_EDITABLE })] }), _jsxs("div", { className: "col-span-3 flex items-center gap-2 pt-1", children: [_jsx(Switch, { checked: lote.fracionado || false, onCheckedChange: (checked) => update("fracionado", checked), disabled: readOnly }), _jsx(Label, { className: "cursor-pointer", onClick: () => !readOnly && update("fracionado", !lote.fracionado), children: "Fracionado (desmarque ao completar o tanque)" })] })] }))] }));
}
