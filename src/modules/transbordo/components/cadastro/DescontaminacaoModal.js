import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from "react";
import { FileDown, Plus } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { Label } from "@shared/components/ui/label";
import DateInputBr from "@transbordo/components/cadastro/DateInputBr";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import { useInternalAuth } from "@/lib/InternalAuthContext";
import { getUserDisplayName } from "@shared/lib/userDisplay";
import { generateDescontaminacoesPDF } from "@transbordo/lib/pdfDescontaminacao";
import { currentMonthBounds, todayIso, enrichDescontaminacao, filterDescontaminacoesByPeriod, formatDateBr, normalizePeriod, periodLabel, sortDescontaminacoes, } from "@transbordo/lib/descontaminacao";
function RegistrarDescontaminacaoDialog({ open, onClose, onSave, isotanques }) {
    const [tanka, setTanka] = useState("");
    const [dataDescontaminacao, setDataDescontaminacao] = useState("");
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);
    const tankaOptions = useMemo(() => {
        const unique = [
            ...new Set((isotanques || [])
                .map((it) => (it.nome || it.tanka || it.name || "").trim())
                .filter(Boolean)),
        ];
        return unique
            .sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }))
            .map((t) => ({ id: t, nome: t }));
    }, [isotanques]);
    useEffect(() => {
        if (!open)
            return;
        setTanka("");
        setDataDescontaminacao(todayIso());
        setError("");
        setSaving(false);
    }, [open]);
    const handleSubmit = async (e) => {
        e.preventDefault();
        const tankaNorm = tanka?.trim();
        if (!tankaNorm) {
            setError("Informe o TANKA.");
            return;
        }
        const match = tankaOptions.find((o) => o.nome.toLowerCase() === tankaNorm.toLowerCase());
        if (!match) {
            setError("Tanka não encontrado. Digite ou selecione um tanka cadastrado.");
            return;
        }
        if (!dataDescontaminacao) {
            setError("Informe a data da descontaminação.");
            return;
        }
        setSaving(true);
        setError("");
        try {
            await onSave({
                tanka: match.nome,
                data_descontaminacao: dataDescontaminacao,
            });
            setSaving(false);
        }
        catch (err) {
            setError(err?.message || "Não foi possível registrar a descontaminação.");
            setSaving(false);
        }
    };
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && !saving && onClose(), children: _jsxs(DialogContent, { className: "z-[60] max-w-sm", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: "Registrar Descontamina\u00E7\u00E3o" }) }), _jsxs("form", { onSubmit: handleSubmit, className: "space-y-4", children: [error && _jsx("p", { className: "text-sm text-red-600", children: error }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "TANKA *" }), _jsx(SearchableSelect, { options: tankaOptions, value: tanka, onChange: (label) => setTanka(label || ""), placeholder: "Digite ou selecione o tanka", disabled: saving || tankaOptions.length === 0, inputClassName: "bg-card" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Data da Descontamina\u00E7\u00E3o *" }), _jsx(DateInputBr, { value: dataDescontaminacao, onChange: setDataDescontaminacao, disabled: saving })] }), _jsxs("div", { className: "flex justify-end gap-2 pt-1", children: [_jsx(Button, { type: "button", variant: "ghost", onClick: onClose, disabled: saving, children: "Cancelar" }), _jsx(Button, { type: "submit", disabled: saving || tankaOptions.length === 0, children: saving ? "Salvando..." : "Registrar" })] })] })] }) }));
}
export default function DescontaminacaoModal({ open, onClose, onSave, isotanques, descontaminacoes, }) {
    const { user } = useInternalAuth();
    const month = currentMonthBounds();
    const [de, setDe] = useState(month.start);
    const [ate, setAte] = useState(month.end);
    const [formOpen, setFormOpen] = useState(false);
    useEffect(() => {
        if (open) {
            const bounds = currentMonthBounds();
            setDe(bounds.start);
            setAte(bounds.end);
        }
        setFormOpen(false);
    }, [open]);
    const rows = useMemo(() => {
        const enriched = (descontaminacoes || []).map((item) => enrichDescontaminacao(item, isotanques));
        return sortDescontaminacoes(filterDescontaminacoesByPeriod(enriched, de, ate));
    }, [descontaminacoes, isotanques, de, ate]);
    const period = normalizePeriod(de, ate);
    const countLabel = rows.length === 1
        ? "1 descontaminação no período"
        : `${rows.length} descontaminações no período`;
    const handlePdf = () => {
        generateDescontaminacoesPDF(rows, {
            de: period.from,
            ate: period.to,
            emitidoPor: getUserDisplayName(user),
        });
    };
    const handleSave = async (data) => {
        await onSave(data);
        const saved = String(data.data_descontaminacao || "").slice(0, 10);
        if (saved) {
            setDe((prev) => (prev && saved < prev ? saved : prev));
            setAte((prev) => (prev && saved > prev ? saved : prev));
        }
        setFormOpen(false);
    };
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && onClose(), children: _jsxs(DialogContent, { className: "flex max-h-[88vh] w-[min(96vw,72rem)] max-w-6xl flex-col gap-0 overflow-hidden p-0", children: [_jsxs(DialogHeader, { className: "shrink-0 space-y-1 px-5 pb-3 pt-5 pr-12", children: [_jsx(DialogTitle, { children: "Descontamina\u00E7\u00F5es" }), _jsx("p", { className: "text-sm text-muted-foreground", children: "Descontamina\u00E7\u00F5es do per\u00EDodo. O \u00FAltimo produto \u00E9 o que estava em uso no tanka antes da limpeza." })] }), _jsxs("div", { className: "flex shrink-0 flex-col gap-3 border-y border-border bg-muted/30 px-5 py-3 sm:flex-row sm:items-end sm:justify-between", children: [_jsxs("div", { children: [_jsx("p", { className: "mb-1.5 text-xs font-medium text-muted-foreground", children: "Per\u00EDodo" }), _jsxs("div", { className: "flex flex-wrap items-center gap-2", children: [_jsxs("div", { className: "space-y-1", children: [_jsx(Label, { className: "text-xs text-muted-foreground", children: "De" }), _jsx(DateInputBr, { value: de, onChange: setDe, className: "w-[11.5rem] [&_input]:bg-card" })] }), _jsxs("div", { className: "space-y-1", children: [_jsx(Label, { className: "text-xs text-muted-foreground", children: "At\u00E9" }), _jsx(DateInputBr, { value: ate, onChange: setAte, className: "w-[11.5rem] [&_input]:bg-card" })] })] })] }), _jsxs("div", { className: "flex flex-wrap items-center gap-2", children: [_jsxs(Button, { type: "button", variant: "outline", onClick: handlePdf, className: "h-9 gap-2", children: [_jsx(FileDown, { className: "h-4 w-4" }), "Gerar PDF"] }), _jsxs(Button, { type: "button", onClick: () => setFormOpen(true), className: "h-9 gap-2", children: [_jsx(Plus, { className: "h-4 w-4" }), "Nova Descontamina\u00E7\u00E3o"] })] })] }), _jsx("div", { className: "min-h-0 flex-1 overflow-auto", children: _jsxs("table", { className: "w-full min-w-[760px] text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "sticky top-0 z-10 border-b-2 border-border bg-muted text-left text-xs uppercase tracking-wide text-foreground/70", children: [_jsx("th", { className: "px-5 py-3 font-semibold", children: "Data" }), _jsx("th", { className: "px-5 py-3 font-semibold", children: "Tanka" }), _jsx("th", { className: "px-5 py-3 font-semibold", children: "C\u00F3digo ITKU" }), _jsx("th", { className: "px-5 py-3 font-semibold", children: "Cliente" }), _jsx("th", { className: "px-5 py-3 font-semibold", title: "Produto em uso no tanka antes da descontamina\u00E7\u00E3o", children: "\u00DAltimo produto" })] }) }), _jsx("tbody", { children: rows.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 5, className: "px-5 py-10 text-center text-muted-foreground", children: "Nenhuma descontamina\u00E7\u00E3o no per\u00EDodo selecionado." }) })) : (rows.map((row, i) => (_jsxs("tr", { className: `border-b border-border last:border-0 ${i % 2 === 1 ? "bg-muted/40" : "bg-background"}`, children: [_jsx("td", { className: "px-5 py-3 tabular-nums text-muted-foreground", children: formatDateBr(row.data_descontaminacao) }), _jsx("td", { className: "px-5 py-3", children: _jsx("span", { className: "inline-flex rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-800", children: row.tanka }) }), _jsx("td", { className: "px-5 py-3 font-semibold text-primary", children: row.codigo_itku }), _jsx("td", { className: "px-5 py-3 text-muted-foreground", children: row.cliente_nome }), _jsx("td", { className: "px-5 py-3 font-medium text-foreground", children: row.ultimo_produto })] }, row.id || `${row.tanka}-${row.data_descontaminacao}-${i}`)))) })] }) }), _jsxs("div", { className: "flex shrink-0 items-center justify-between gap-3 border-t border-border px-5 py-3 text-sm", children: [_jsx("span", { className: "text-muted-foreground", children: countLabel }), _jsxs("span", { className: "text-muted-foreground", children: ["Per\u00EDodo:", " ", _jsx("span", { className: "font-medium text-foreground", children: periodLabel(de, ate) })] })] }), _jsx(RegistrarDescontaminacaoDialog, { open: formOpen && open, onClose: () => setFormOpen(false), onSave: handleSave, isotanques: isotanques })] }) }));
}
