import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useMemo } from "react";
import { BarChart3, ArrowLeftRight, Package, CheckCircle2, Wallet, AlertTriangle, ArrowRight, } from "lucide-react";
import { formatVolume, formatNum, formatCurrency, } from "@transbordo/lib/format";
/** Até 6 clientes na legenda: 3 linhas × 2 colunas (sem crescer o card). */
const LEGEND_ROWS = 3;
const LEGEND_COLS = 2;
const DONUT_SEGMENT_LIMIT = LEGEND_ROWS * LEGEND_COLS;
const DONUT_COLORS = [
    "#10b981",
    "#34d399",
    "#059669",
    "#6ee7b7",
    "#047857",
    "#a7f3d0",
];
function CircularStatRing({ percent, count, label, strokeClassName }) {
    const size = 96;
    const strokeWidth = 8;
    const radius = (size - strokeWidth) / 2;
    const circumference = 2 * Math.PI * radius;
    const clamped = Math.max(0, Math.min(100, percent));
    const offset = circumference - (clamped / 100) * circumference;
    return (_jsxs("div", { className: "relative inline-flex items-center justify-center shrink-0", style: { width: size, height: size }, children: [_jsxs("svg", { width: size, height: size, viewBox: `0 0 ${size} ${size}`, className: "-rotate-90", "aria-hidden": "true", children: [_jsx("circle", { cx: size / 2, cy: size / 2, r: radius, fill: "none", strokeWidth: strokeWidth, className: "stroke-muted dark:stroke-slate-800" }), _jsx("circle", { cx: size / 2, cy: size / 2, r: radius, fill: "none", strokeWidth: strokeWidth, strokeDasharray: circumference, strokeDashoffset: offset, strokeLinecap: "round", className: `${strokeClassName} transition-all duration-500 ease-out` })] }), _jsxs("div", { className: "absolute inset-0 flex flex-col items-center justify-center px-2 text-center", children: [_jsx("span", { className: "text-xl font-bold leading-none text-foreground tabular-nums", children: count }), _jsx("span", { className: "text-[10px] font-medium leading-tight text-muted-foreground mt-1 whitespace-pre-line", children: label })] })] }));
}
export function VolumeMonthKpiCard({ title = "Volume transbordado no mês", totalVolumeMonth = 0, volumeToday = 0, transfersCount = 0, weekVolumeByDay = [], volumeGoal = 0, loading = false, }) {
    const goalPercent = volumeGoal > 0 ? (totalVolumeMonth / volumeGoal) * 100 : 0;
    const roundedPercent = Math.round(goalPercent);
    const maxDayVolume = useMemo(() => Math.max(...(weekVolumeByDay || []).map((d) => d.volume || 0), 1), [weekVolumeByDay]);
    return (_jsxs("div", { className: "bg-card rounded-xl border border-border p-5 flex flex-col gap-2.5 shadow-sm h-full", children: [_jsxs("div", { className: "flex items-center justify-between gap-2", children: [_jsx("p", { className: "text-xs font-semibold text-muted-foreground uppercase tracking-wider truncate", children: title }), _jsx("div", { className: "w-7 h-7 rounded-md flex items-center justify-center bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 shrink-0", children: _jsx(BarChart3, { className: "w-4 h-4" }) })] }), _jsxs("div", { className: "flex items-stretch justify-between gap-4 flex-1", children: [_jsxs("div", { className: "flex flex-col justify-between min-w-0 flex-1 gap-3", children: [_jsxs("div", { children: [_jsx("p", { className: "text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-cyan-600 dark:text-cyan-400", children: loading ? "…" : `${formatNum(totalVolumeMonth, 0)} L` }), _jsx("p", { className: "text-xs text-muted-foreground mt-1 truncate tabular-nums", children: loading
                                            ? "Carregando..."
                                            : `+ ${formatVolume(volumeToday)} L hoje` })] }), _jsx("div", { className: "flex items-end justify-start gap-1 pt-1", role: "img", "aria-label": "Volume transbordado por dia da semana", children: (weekVolumeByDay || []).map((day) => {
                                    const ratio = (day.volume || 0) / maxDayVolume;
                                    const heightPct = day.volume > 0 && !loading
                                        ? Math.max(12, Math.round(ratio * 100))
                                        : 0;
                                    const cleanLabel = (day.label || "").replace(/\.$/, "");
                                    const formattedVol = `${formatNum(day.volume || 0, 0)} L`;
                                    return (_jsxs("div", { className: "group relative flex flex-col items-center gap-1.5 w-7 shrink-0 cursor-default", children: [!loading && (_jsxs("div", { role: "tooltip", className: "pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-[11px] font-medium text-popover-foreground shadow-md opacity-0 translate-y-1 transition-all duration-150 group-hover:opacity-100 group-hover:translate-y-0 tabular-nums", children: [_jsxs("span", { className: "text-muted-foreground mr-1", children: [cleanLabel, ":"] }), _jsx("span", { className: "font-semibold text-cyan-600 dark:text-cyan-400", children: formattedVol })] })), _jsx("div", { className: "w-[18px] h-14 rounded-t-sm bg-muted/80 dark:bg-slate-800/80 flex items-end overflow-hidden transition-colors group-hover:bg-muted dark:group-hover:bg-slate-700/80", children: _jsx("div", { className: "w-full rounded-t-sm bg-cyan-500 dark:bg-cyan-400 transition-all duration-500 ease-out group-hover:brightness-110", style: { height: `${heightPct}%` } }) }), _jsx("span", { className: "text-[10px] font-medium text-muted-foreground leading-none truncate group-hover:text-foreground transition-colors", children: cleanLabel })] }, day.label));
                                }) })] }), _jsxs("div", { className: "flex flex-col items-center shrink-0", children: [_jsx(CircularStatRing, { percent: loading ? 0 : goalPercent, count: loading ? "…" : transfersCount, label: "Transbordos\nno mês", strokeClassName: "stroke-cyan-500 dark:stroke-cyan-400" }), _jsx("p", { className: "text-xs font-semibold text-cyan-600 dark:text-cyan-400 mt-2 tabular-nums", children: loading
                                    ? "…"
                                    : volumeGoal > 0
                                        ? `${roundedPercent}% da meta`
                                        : "Sem meta" }), _jsx("p", { className: "text-[11px] text-muted-foreground tabular-nums", children: loading
                                    ? "…"
                                    : volumeGoal > 0
                                        ? `de ${formatNum(Math.round(volumeGoal), 0)} L`
                                        : "média desde out." })] })] })] }));
}
export function WeekVolumeKpiCard({ title = "Transbordado na semana", weekVolume = 0, transfersCount = 0, monthVolume = 0, volumeByClient = [], weekPeriodText, loading = false, }) {
    const weekSharePercent = monthVolume > 0 ? (weekVolume / monthVolume) * 100 : 0;
    const roundedPercent = Math.round(weekSharePercent);
    const clientSegments = useMemo(() => {
        const sorted = [...(volumeByClient || [])]
            .filter((c) => (c.volume || 0) > 0)
            .sort((a, b) => (b.volume || 0) - (a.volume || 0));
        if (sorted.length === 0)
            return [];
        const limited = sorted.length <= DONUT_SEGMENT_LIMIT
            ? sorted
            : [
                ...sorted.slice(0, DONUT_SEGMENT_LIMIT - 1),
                {
                    name: `Outros (${sorted.length - (DONUT_SEGMENT_LIMIT - 1)})`,
                    volume: sorted
                        .slice(DONUT_SEGMENT_LIMIT - 1)
                        .reduce((s, c) => s + (c.volume || 0), 0),
                },
            ];
        const total = limited.reduce((s, c) => s + (c.volume || 0), 0) || 1;
        return limited.map((c, i) => ({
            ...c,
            color: DONUT_COLORS[i % DONUT_COLORS.length],
            percent: Math.round(((c.volume || 0) / total) * 100),
        }));
    }, [volumeByClient]);
    const donutBackground = useMemo(() => {
        if (loading || clientSegments.length === 0) {
            return "conic-gradient(#e5e7eb 0deg 360deg)";
        }
        let cursor = 0;
        const stops = clientSegments.map((seg) => {
            const start = cursor;
            const sweep = ((seg.volume || 0) / Math.max(weekVolume, 1)) * 360;
            cursor += sweep;
            return `${seg.color} ${start.toFixed(2)}deg ${cursor.toFixed(2)}deg`;
        });
        if (cursor < 360) {
            stops.push(`#e5e7eb ${cursor.toFixed(2)}deg 360deg`);
        }
        return `conic-gradient(${stops.join(", ")})`;
    }, [clientSegments, loading, weekVolume]);
    return (_jsxs("div", { className: "bg-card rounded-xl border border-border p-5 flex flex-col gap-2.5 shadow-sm h-full", children: [_jsxs("div", { className: "flex items-center justify-between gap-2", children: [_jsx("p", { className: "text-xs font-semibold text-muted-foreground uppercase tracking-wider truncate", children: title }), _jsx("div", { className: "w-7 h-7 rounded-md flex items-center justify-center bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0", children: _jsx(ArrowLeftRight, { className: "w-4 h-4" }) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-emerald-600 dark:text-emerald-400", children: loading ? "…" : `${formatNum(weekVolume, 0)} L` }), _jsx("p", { className: "text-xs text-muted-foreground mt-1 truncate tabular-nums", children: loading
                            ? "Carregando..."
                            : `${transfersCount} transbordo${transfersCount === 1 ? "" : "s"} na semana` })] }), _jsxs("div", { className: "mt-auto flex items-center gap-3 h-14 shrink-0", children: [_jsx("div", { className: "relative w-14 h-14 shrink-0 rounded-full", style: { background: donutBackground }, role: "img", "aria-label": "Volume da semana distribu\u00EDdo por cliente", children: _jsx("div", { className: "absolute inset-[28%] rounded-full bg-card" }) }), _jsx("div", { className: "min-w-0 flex-1 h-full", children: loading ? (_jsx("p", { className: "text-xs text-muted-foreground", children: "Carregando\u2026" })) : clientSegments.length === 0 ? (_jsx("p", { className: "text-xs text-muted-foreground", children: "Sem volume na semana" })) : (_jsx("div", { className: "grid grid-rows-3 grid-flow-col gap-x-3 gap-y-1 h-full content-center", style: { gridTemplateColumns: `repeat(${LEGEND_COLS}, minmax(0, 1fr))` }, children: clientSegments.map((seg) => (_jsxs("div", { className: "flex items-center gap-1 min-w-0 text-[10px] leading-none", children: [_jsx("span", { className: "w-1.5 h-1.5 rounded-full shrink-0", style: { backgroundColor: seg.color }, "aria-hidden": "true" }), _jsx("span", { className: "truncate text-muted-foreground", title: seg.name, children: seg.name }), _jsxs("span", { className: "ml-auto tabular-nums font-semibold text-emerald-600 dark:text-emerald-400 shrink-0 pl-1", children: [seg.percent, "%"] })] }, seg.name))) })) })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsxs("div", { className: "flex items-center justify-between gap-2 text-xs", children: [_jsx("span", { className: "text-muted-foreground tabular-nums", children: loading
                                    ? "Participação no mês: …"
                                    : `${roundedPercent}% do volume do mês` }), _jsx("span", { className: "text-[11px] text-muted-foreground tabular-nums shrink-0", children: loading ? "…" : `de ${formatNum(monthVolume, 0)} L` })] }), weekPeriodText && (_jsx("p", { className: "text-[11px] text-muted-foreground pt-1 border-t border-border/60 truncate", children: weekPeriodText }))] })] }));
}
export function StockKpiCard({ title = "Em estoque", totalUnits = 0, totalCost = 0, itemsWithBalance = 0, loading = false, }) {
    const hasStock = !loading && totalUnits > 0;
    return (_jsxs("div", { className: "bg-card rounded-xl border border-border p-5 flex flex-col gap-2.5 shadow-sm h-full", children: [_jsxs("div", { className: "flex items-center justify-between gap-2", children: [_jsx("p", { className: "text-xs font-semibold text-muted-foreground uppercase tracking-wider truncate", children: title }), _jsx("div", { className: "w-7 h-7 rounded-md flex items-center justify-center bg-amber-500/10 text-amber-600 dark:text-amber-400 shrink-0", children: _jsx(Package, { className: "w-4 h-4" }) })] }), _jsxs("div", { children: [_jsxs("p", { className: "text-2xl sm:text-3xl font-bold tracking-tight text-foreground tabular-nums", children: [loading ? "…" : formatNum(totalUnits, 0), " ", _jsx("span", { className: "text-lg font-semibold text-muted-foreground", children: "un." })] }), _jsx("p", { className: "text-xs text-muted-foreground mt-1 tabular-nums", children: loading ? "Carregando..." : "unidades mistas em estoque" })] }), hasStock ? (_jsxs("div", { className: "mt-auto rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5", children: [_jsxs("div", { className: "flex items-center gap-2 text-amber-700 dark:text-amber-400", children: [_jsx(Wallet, { className: "w-4 h-4 shrink-0" }), _jsxs("p", { className: "text-xs font-semibold tabular-nums", children: ["Custo total: ", formatCurrency(totalCost)] })] }), _jsxs("p", { className: "text-[11px] text-amber-800/80 dark:text-amber-300/80 mt-1 pl-6 truncate", children: [itemsWithBalance, " item", itemsWithBalance === 1 ? "" : "s", " com saldo"] })] })) : (_jsxs("div", { className: "mt-auto rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 flex items-center gap-2 text-emerald-700 dark:text-emerald-400", children: [_jsx(CheckCircle2, { className: "w-4 h-4 shrink-0" }), _jsx("p", { className: "text-xs font-medium", children: loading ? "Carregando estoque…" : "Nenhum item com saldo" })] })), _jsxs("div", { className: "flex items-center justify-between gap-2 text-xs text-muted-foreground pt-2 border-t border-border/60", children: [_jsx("span", { children: "Itens com saldo" }), _jsx("span", { className: "font-medium text-foreground tabular-nums", children: loading ? "…" : itemsWithBalance })] })] }));
}
export function WmsPendingKpiCard({ title = "Status WMS - Pendente", nokCount = 0, loading = false, onOpenEstoque, }) {
    const hasPending = !loading && nokCount > 0;
    return (_jsxs("div", { className: "bg-card rounded-xl border border-border p-5 flex flex-col gap-2.5 shadow-sm h-full", children: [_jsxs("div", { className: "flex items-center justify-between gap-2", children: [_jsx("p", { className: "text-xs font-semibold text-muted-foreground uppercase tracking-wider truncate", children: title }), _jsx("div", { className: "w-7 h-7 rounded-md flex items-center justify-center bg-rose-500/10 text-rose-600 dark:text-rose-400 shrink-0", children: _jsx(AlertTriangle, { className: "w-4 h-4" }) })] }), _jsxs("div", { children: [_jsxs("p", { className: "text-2xl sm:text-3xl font-bold tracking-tight text-foreground tabular-nums", children: [loading ? "…" : formatNum(nokCount, 0), " ", _jsx("span", { className: "text-lg font-semibold text-muted-foreground", children: nokCount === 1 ? "item" : "itens" })] }), _jsx("p", { className: "text-xs text-muted-foreground mt-1", children: loading ? "Carregando..." : "com status WMS NOK" })] }), hasPending ? (_jsxs("div", { className: "mt-auto rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5", children: [_jsxs("div", { className: "flex items-center gap-2 text-rose-700 dark:text-rose-400", children: [_jsx(AlertTriangle, { className: "w-4 h-4 shrink-0" }), _jsx("p", { className: "text-xs font-semibold", children: "Pendente de libera\u00E7\u00E3o no WMS" })] }), _jsxs("p", { className: "text-[11px] text-rose-800/80 dark:text-rose-300/80 mt-1 pl-6 truncate", children: [nokCount, " registro", nokCount === 1 ? "" : "s", " aguardando OK"] })] })) : (_jsxs("div", { className: "mt-auto rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 flex items-center gap-2 text-emerald-700 dark:text-emerald-400", children: [_jsx(CheckCircle2, { className: "w-4 h-4 shrink-0" }), _jsx("p", { className: "text-xs font-medium", children: loading ? "Carregando WMS…" : "Nenhum item com WMS NOK" })] })), _jsx("div", { className: "pt-2 border-t border-border/60", children: _jsxs("button", { type: "button", onClick: onOpenEstoque, disabled: loading || !onOpenEstoque, className: "w-full inline-flex items-center justify-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400 hover:bg-rose-500/15 disabled:opacity-50 transition-colors cursor-pointer", children: ["Ver no Estoque", _jsx(ArrowRight, { className: "w-3.5 h-3.5" })] }) })] }));
}
