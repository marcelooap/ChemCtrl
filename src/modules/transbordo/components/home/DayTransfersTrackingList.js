import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { ArrowRight } from "lucide-react";
import { formatVolume } from "@transbordo/lib/format";
import { labelTipoEmbalagem } from "@transbordo/lib/tiposEmbalagem";
const ORIGEM_LABELS = {
    entrada: "Granel",
    granel: "Granel",
    tanka: "Tanka",
    vasilhame: "Vasilhame",
    embalado: "Embalado",
};
function labelOrigemTipo(tipo) {
    const key = String(tipo || "").trim().toLowerCase();
    if (!key)
        return "Granel";
    return ORIGEM_LABELS[key] || tipo;
}
function labelDestinoTipo(tipoEmbalagem) {
    const raw = String(tipoEmbalagem || "").trim();
    if (!raw)
        return "—";
    const lower = raw.toLowerCase();
    if (lower === "tankagem" || lower === "tanka")
        return "Tanka";
    if (lower === "vasilhame" || lower === "vasilhames")
        return "Vasilhame";
    if (lower.includes("ibc") || lower.includes("one way"))
        return "IBC";
    if (lower.includes("bombona"))
        return "Bombona";
    if (lower.includes("tambor"))
        return "Tambor";
    return labelTipoEmbalagem(raw) || raw;
}
function uniqueLabels(labels) {
    const seen = new Set();
    const out = [];
    for (const label of labels) {
        const key = String(label || "").trim();
        if (!key || key === "—" || seen.has(key))
            continue;
        seen.add(key);
        out.push(key);
    }
    return out;
}
export function summarizeOrigemDestino(transbordo) {
    const origens = Array.isArray(transbordo?.origens) ? transbordo.origens : [];
    const destinos = Array.isArray(transbordo?.destinos)
        ? transbordo.destinos
        : Array.isArray(transbordo?.destinations)
            ? transbordo.destinations
            : [];
    const fromLabels = uniqueLabels(origens.map((o) => labelOrigemTipo(o?.tipo_origem)));
    const toLabels = uniqueLabels(destinos.map((d) => labelDestinoTipo(d?.tipo_embalagem)));
    return {
        from: fromLabels.length ? fromLabels.join(", ") : "—",
        to: toLabels.length ? toLabels.join(", ") : "—",
        fromList: fromLabels,
        toList: toLabels,
    };
}
function TypeChip({ label, tone = "muted" }) {
    const toneClass = tone === "from"
        ? "bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/25"
        : tone === "to"
            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25"
            : "bg-muted text-muted-foreground border-border";
    return (_jsx("span", { className: `inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold leading-5 border truncate max-w-[9.5rem] shrink-0 ${toneClass}`, title: label, children: label }));
}
function DeParaCell({ from, to, fromList = [], toList = [] }) {
    const origins = fromList.length ? fromList : from && from !== "—" ? [from] : [];
    const dests = toList.length ? toList : to && to !== "—" ? [to] : [];
    return (_jsxs("div", { className: "flex items-center gap-1.5 min-w-0 flex-nowrap overflow-hidden", children: [origins.length === 0 ? (_jsx(TypeChip, { label: "\u2014" })) : (origins.slice(0, 2).map((label) => (_jsx(TypeChip, { label: label, tone: "from" }, `from-${label}`)))), _jsx(ArrowRight, { className: "w-3.5 h-3.5 text-muted-foreground shrink-0" }), dests.length === 0 ? (_jsx(TypeChip, { label: "\u2014" })) : (dests.slice(0, 2).map((label) => (_jsx(TypeChip, { label: label, tone: "to" }, `to-${label}`)))), (origins.length > 2 || dests.length > 2) && (_jsx("span", { className: "text-xs text-muted-foreground shrink-0", children: "+" }))] }));
}
function shortOperatorName(nome) {
    const parts = String(nome || "")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    if (parts.length <= 1)
        return parts[0] || "—";
    return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}
function OperatorPills({ operadores = [] }) {
    if (!operadores.length) {
        return _jsx("span", { className: "text-sm text-muted-foreground", children: "\u2014" });
    }
    return (_jsxs("div", { className: "flex items-center gap-1.5 flex-nowrap min-w-0 overflow-hidden", children: [operadores.slice(0, 2).map((nome) => (_jsx("span", { className: "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium leading-5 bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border border-cyan-500/25 whitespace-nowrap shrink-0", title: nome, children: shortOperatorName(nome) }, nome))), operadores.length > 2 && (_jsxs("span", { className: "text-xs text-muted-foreground shrink-0", children: ["+", operadores.length - 2] }))] }));
}
/**
 * Lista de transbordos do dia no mesmo layout de
 * ProductionTrackingTable (Produções em andamento).
 */
export default function DayTransfersTrackingList({ operations = [], loading = false, onViewAll, totalCount, maxRows = 10, }) {
    if (loading) {
        return (_jsx("div", { className: "px-5 py-8 text-center text-sm text-muted-foreground", children: "Carregando transbordos..." }));
    }
    if (!operations.length) {
        return (_jsx("div", { className: "px-5 py-8 text-center text-sm text-muted-foreground", children: "Nenhum transbordo hoje." }));
    }
    const visibleRows = operations.slice(0, maxRows);
    return (_jsxs("div", { children: [_jsx("div", { className: "p-3 space-y-2", children: visibleRows.map((op, idx) => (_jsx("div", { className: "rounded-lg border border-border bg-muted/25 dark:bg-slate-900/50 hover:bg-muted/45 dark:hover:bg-slate-800/60 transition-colors px-3.5 py-2", children: _jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-[5.25rem_minmax(0,1.05fr)_minmax(0,1.2fr)_minmax(0,1.1fr)_6.5rem_minmax(0,1fr)] gap-x-4 gap-y-1.5 items-start min-w-0", children: [_jsxs("div", { className: "min-w-0 flex flex-col items-start gap-1", children: [_jsx("p", { className: "text-[11px] text-muted-foreground leading-none", children: "C\u00F3digo" }), _jsx("span", { className: "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold leading-5 bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border border-cyan-500/25", children: op.numero })] }), _jsxs("div", { className: "min-w-0 flex flex-col items-start gap-1", children: [_jsx("p", { className: "text-[11px] text-muted-foreground leading-none", children: "De \u2192 Para" }), _jsx(DeParaCell, { from: op.dePara?.from, to: op.dePara?.to, fromList: op.dePara?.fromList, toList: op.dePara?.toList })] }), _jsxs("div", { className: "min-w-0 flex flex-col items-start gap-1", children: [_jsx("p", { className: "text-[11px] text-muted-foreground leading-none", children: "Produto" }), _jsx("p", { className: "text-sm text-foreground/90 truncate leading-5 w-full", title: op.produto, children: op.produto || "\u2014" })] }), _jsxs("div", { className: "min-w-0 flex flex-col items-start gap-1", children: [_jsx("p", { className: "text-[11px] text-muted-foreground leading-none", children: "Cliente" }), _jsx("p", { className: "text-sm text-foreground/90 truncate leading-5 w-full", title: op.cliente, children: op.cliente })] }), _jsxs("div", { className: "min-w-0 flex flex-col items-start gap-1", children: [_jsx("p", { className: "text-[11px] text-muted-foreground leading-none", children: "Volume" }), _jsx("p", { className: "text-sm font-bold tabular-nums text-cyan-600 dark:text-cyan-400 leading-5", children: typeof op.volumeNum === "number"
                                            ? `${formatVolume(op.volumeNum)} L`
                                            : op.volume })] }), _jsxs("div", { className: "min-w-0 flex flex-col items-start gap-1", children: [_jsx("p", { className: "text-[11px] text-muted-foreground leading-none", children: "Operadores" }), _jsx(OperatorPills, { operadores: op.operadores })] })] }) }, op.id || `${op.numero}-${idx}`))) }), onViewAll && (_jsx("div", { className: "px-5 py-2.5 border-t border-border", children: _jsxs("button", { type: "button", onClick: onViewAll, className: "text-xs font-medium inline-flex items-center gap-1.5 text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer", children: ["Ver todos", typeof totalCount === "number" ? ` (${totalCount})` : "", _jsx(ArrowRight, { className: "w-3.5 h-3.5" })] }) }))] }));
}
