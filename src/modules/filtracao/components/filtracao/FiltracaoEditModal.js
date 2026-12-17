import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { Label } from "@shared/components/ui/label";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import NumberInputBr from "@transbordo/components/NumberInputBr";
import { PARTICULA_TAMANHOS, formatParticulaCount, calcSaePorParticula, calcSaeFinal, } from "@transbordo/lib/filtracao";
function toInputValue(v) {
    return v === null || v === undefined || v === "" ? "" : String(v);
}
function parseOptionalNumber(v) {
    if (v === "" || v === null || v === undefined)
        return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}
const EMPTY_PARTICULAS = {
    particulas_6: "",
    particulas_14: "",
    particulas_21: "",
    particulas_38: "",
    particulas_70: "",
};
export default function FiltracaoEditModal({ open, onClose, onSave, filtracao, elementos = [], mode = "editar", }) {
    const [sae, setSae] = useState("");
    const [filtroId, setFiltroId] = useState("");
    const [particulas, setParticulas] = useState(EMPTY_PARTICULAS);
    const [saving, setSaving] = useState(false);
    useEffect(() => {
        if (!open || !filtracao)
            return;
        setSae(toInputValue(filtracao.sae));
        const emUso = elementos.find((e) => e.status === "Em uso");
        setFiltroId(mode === "lancar"
            ? emUso?.id || filtracao.filtro_id || ""
            : filtracao.filtro_id || emUso?.id || "");
        setParticulas({
            particulas_6: toInputValue(filtracao.particulas_6),
            particulas_14: toInputValue(filtracao.particulas_14),
            particulas_21: toInputValue(filtracao.particulas_21),
            particulas_38: toInputValue(filtracao.particulas_38),
            particulas_70: toInputValue(filtracao.particulas_70),
        });
    }, [open, filtracao, elementos, mode]);
    const filtroOptions = [
        { id: "", codigo: "Sem filtro", status: "" },
        ...[...elementos].sort((a, b) => {
            const aUso = a.status === "Em uso" ? 0 : 1;
            const bUso = b.status === "Em uso" ? 0 : 1;
            if (aUso !== bUso)
                return aUso - bUso;
            return String(a.codigo || "").localeCompare(String(b.codigo || ""));
        }),
    ];
    const selectedFiltroLabel = (() => {
        if (!filtroId)
            return "Sem filtro";
        const el = elementos.find((e) => e.id === filtroId);
        if (!el)
            return filtracao?.filtro_codigo || "Sem filtro";
        return el.status === "Em uso" ? `${el.codigo} (Em uso)` : el.codigo;
    })();
    const handleParticulaChange = (key, value) => {
        const next = { ...particulas, [key]: value === "" ? "" : value };
        setParticulas(next);
        const calculado = calcSaeFinal(next);
        setSae(calculado != null ? String(calculado) : "");
    };
    const handleSave = async () => {
        setSaving(true);
        try {
            const el = elementos.find((e) => e.id === filtroId);
            await onSave({
                sae: parseOptionalNumber(sae) !== null
                    ? Math.round(parseOptionalNumber(sae))
                    : null,
                filtro_id: filtroId || null,
                filtro_codigo: el?.codigo || "",
                particulas_6: parseOptionalNumber(particulas.particulas_6),
                particulas_14: parseOptionalNumber(particulas.particulas_14),
                particulas_21: parseOptionalNumber(particulas.particulas_21),
                particulas_38: parseOptionalNumber(particulas.particulas_38),
                particulas_70: parseOptionalNumber(particulas.particulas_70),
            });
        }
        finally {
            setSaving(false);
        }
    };
    if (!filtracao)
        return null;
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && onClose(), children: _jsxs(DialogContent, { className: "max-w-lg", onOpenAutoFocus: (event) => event.preventDefault(), children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: mode === "lancar"
                            ? "Lançar resultado da análise"
                            : "Editar Filtração" }) }), _jsxs("div", { className: "space-y-4", children: [_jsxs("div", { className: "rounded-lg bg-muted/50 p-3 text-sm grid grid-cols-2 gap-2", children: [_jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: "ID" }), _jsx("p", { className: "font-medium text-primary", children: filtracao.codigo || "—" })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: "Placa / Barril" }), _jsxs("p", { className: "font-medium text-foreground", children: [filtracao.placa || "—", filtracao.barril ? ` / ${filtracao.barril}` : ""] })] }), _jsxs("div", { className: "col-span-2", children: [_jsx("p", { className: "text-xs text-muted-foreground", children: "Produto" }), _jsx("p", { className: "font-medium text-foreground", children: [filtracao.produto_codigo, filtracao.produto_nome]
                                                .filter(Boolean)
                                                .join(" — ") || "—" })] })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Filtro (elemento filtrante)" }), _jsx(SearchableSelect, { value: selectedFiltroLabel, openOnFocus: false, onChange: (_label, option) => {
                                        setFiltroId(option?.id || "");
                                    }, options: filtroOptions, getOptionLabel: (o) => !o.id
                                        ? "Sem filtro"
                                        : o.status === "Em uso"
                                            ? `${o.codigo} (Em uso)`
                                            : o.codigo, getOptionValue: (o) => o.id || "none", placeholder: "Selecione o cartucho" })] }), _jsxs("div", { className: "space-y-2", children: [_jsx(Label, { children: "Contagem de part\u00EDculas" }), _jsx("div", { className: "grid grid-cols-2 sm:grid-cols-3 gap-3", children: PARTICULA_TAMANHOS.map(({ key, label, max }) => {
                                        const saeParticula = calcSaePorParticula(key, particulas[key]);
                                        return (_jsxs("div", { className: "space-y-1.5", children: [_jsxs("div", { className: "flex items-center justify-between gap-1", children: [_jsxs(Label, { htmlFor: `filtracao-${key}`, className: "text-xs text-muted-foreground", children: [label, max != null && (_jsxs("span", { className: "ml-1 font-normal text-muted-foreground/80", children: ["(m\u00E1x. ", formatParticulaCount(max), ")"] }))] }), saeParticula != null && (_jsxs("span", { className: "shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary", children: ["SAE ", saeParticula] }))] }), _jsx(NumberInputBr, { id: `filtracao-${key}`, decimals: 3, trimTrailingZeros: true, min: 0, value: particulas[key], onChange: (v) => handleParticulaChange(key, v), placeholder: "0", className: "bg-card" })] }, key));
                                    }) })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { htmlFor: "filtracao-sae", children: "SAE final" }), _jsx(NumberInputBr, { id: "filtracao-sae", decimals: 0, min: 0, value: sae, onChange: (v) => setSae(v === "" ? "" : v), placeholder: "Calculado automaticamente", className: "bg-card" }), _jsx("p", { className: "text-xs text-muted-foreground", children: "Atualiza com o maior SAE das part\u00EDculas. Voc\u00EA pode editar manualmente." })] })] }), _jsxs(DialogFooter, { children: [_jsx(Button, { type: "button", variant: "ghost", onClick: onClose, disabled: saving, children: "Cancelar" }), _jsx(Button, { type: "button", className: "bg-primary hover:bg-primary/90", onClick: handleSave, disabled: saving, children: saving
                                ? "Salvando..."
                                : mode === "lancar"
                                    ? "Lançar resultado"
                                    : "Salvar" })] })] }) }));
}
