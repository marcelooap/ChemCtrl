import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from "react";
import moment from "moment";
import { BarChart3, Trophy, User, } from "lucide-react";
import { ComposedChart, Bar, Line, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, } from "recharts";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from "@shared/components/ui/select";
import { entities } from "@transbordo/services/entities";
import { formatVolume, formatPercent } from "@transbordo/lib/format";
import { computeDashboardKpis, buildMonthlyVolumeSeries, buildClientVolumeSeries, buildOperatorVolumeSeries, } from "@transbordo/lib/dashboardMetrics";
import KpiCard from "@transbordo/components/dashboard/KpiCard";
const COLORS = {
    blue: "#2563eb",
    blueCurrent: "#1d4ed8",
    green: "#00875a",
    amber: "#f59e0b",
    teal: "#0891b2",
    gray: "#9ca3af",
};
const PIE_COLORS = [
    "#2563eb",
    "#00875a",
    "#f59e0b",
    "#7c3aed",
    "#0891b2",
    "#dc2626",
    "#6b7280",
    "#ec4899",
    "#14b8a6",
    "#f97316",
];
const MONTH_LABELS = [
    "Janeiro",
    "Fevereiro",
    "Março",
    "Abril",
    "Maio",
    "Junho",
    "Julho",
    "Agosto",
    "Setembro",
    "Outubro",
    "Novembro",
    "Dezembro",
];
function ChartCard({ title, children, className }) {
    return (_jsxs("div", { className: `bg-card rounded-xl border border-border p-5 ${className || ""}`, children: [_jsx("h3", { className: "text-sm font-semibold mb-4", children: title }), children] }));
}
function truncateLabel(name, max = 14) {
    const s = (name || "—").trim();
    if (s.length <= max)
        return s;
    return `${s.slice(0, max)}…`;
}
export default function Dashboard() {
    const [transbordos, setTransbordos] = useState([]);
    const [produtos, setProdutos] = useState([]);
    const [loading, setLoading] = useState(true);
    const today = useMemo(() => moment(), []);
    const [selectedMonth, setSelectedMonth] = useState(today.month());
    const [selectedYear, setSelectedYear] = useState(today.year());
    useEffect(() => {
        let cancelled = false;
        const load = async () => {
            try {
                const [trans, prods] = await Promise.all([
                    entities.transbordos.list("-created_date"),
                    entities.produtos.list(),
                ]);
                if (!cancelled) {
                    setTransbordos(trans || []);
                    setProdutos(prods || []);
                }
            }
            catch (err) {
                console.error("Erro ao carregar dashboard ChemFlow:", err);
            }
            finally {
                if (!cancelled)
                    setLoading(false);
            }
        };
        load();
        return () => {
            cancelled = true;
        };
    }, []);
    const referenceDate = useMemo(() => {
        const isCurrentPeriod = selectedMonth === today.month() && selectedYear === today.year();
        if (isCurrentPeriod)
            return today.clone().toDate();
        return moment({ year: selectedYear, month: selectedMonth, day: 15 }).toDate();
    }, [selectedMonth, selectedYear, today]);
    const yearOptions = useMemo(() => {
        const years = new Set([today.year(), selectedYear]);
        for (let y = today.year(); y >= today.year() - 5; y -= 1)
            years.add(y);
        for (const t of transbordos) {
            if (!t?.data)
                continue;
            const m = moment(t.data);
            if (m.isValid())
                years.add(m.year());
        }
        return Array.from(years).sort((a, b) => b - a);
    }, [transbordos, today, selectedYear]);
    const kpis = useMemo(() => computeDashboardKpis(transbordos, produtos, referenceDate), [transbordos, produtos, referenceDate]);
    const monthlyData = useMemo(() => buildMonthlyVolumeSeries(transbordos, produtos, selectedYear, referenceDate), [transbordos, produtos, selectedYear, referenceDate]);
    const clientData = useMemo(() => buildClientVolumeSeries(transbordos, {
        year: selectedYear,
        month: selectedMonth,
    }), [transbordos, selectedYear, selectedMonth]);
    const operatorData = useMemo(() => buildOperatorVolumeSeries(transbordos, {
        year: selectedYear,
        month: selectedMonth,
    }), [transbordos, selectedYear, selectedMonth]);
    const pieData = useMemo(() => clientData.map((item, i) => ({
        ...item,
        label: truncateLabel(item.name, 18),
        fill: PIE_COLORS[i % PIE_COLORS.length],
    })), [clientData]);
    const operatorChartData = useMemo(() => operatorData.map((item) => ({
        ...item,
        label: truncateLabel(item.name, 12),
    })), [operatorData]);
    const hasMonthlyData = monthlyData.some((m) => m.volume > 0 || m.volumeFiltered > 0);
    const clientTotal = clientData.reduce((s, c) => s + c.volume, 0);
    const isCurrentPeriod = selectedMonth === today.month() && selectedYear === today.year();
    const subtitleDate = isCurrentPeriod
        ? `${today.date()} de ${MONTH_LABELS[today.month()]} de ${today.year()}`
        : `${MONTH_LABELS[selectedMonth]} de ${selectedYear}`;
    if (loading) {
        return (_jsx("div", { className: "flex items-center justify-center h-64", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-[#2575D1] rounded-full animate-spin" }) }));
    }
    return (_jsxs("div", { className: "h-full min-h-0 overflow-y-auto", children: [_jsxs("div", { className: "mb-6 flex items-center justify-between gap-4 flex-wrap", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold", children: "Dashboard" }), _jsxs("p", { className: "text-sm text-muted-foreground", children: ["Indicadores de transbordo \u00B7 ", subtitleDate] })] }), _jsxs("div", { className: "bg-card rounded-xl shadow-sm border border-border px-3 py-2 flex items-end gap-2 flex-wrap", children: [_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: "M\u00EAs" }), _jsxs(Select, { value: String(selectedMonth), onValueChange: (v) => setSelectedMonth(Number(v)), children: [_jsx(SelectTrigger, { className: "h-8 text-xs mt-0.5 w-[140px]", children: _jsx(SelectValue, {}) }), _jsx(SelectContent, { children: MONTH_LABELS.map((label, index) => (_jsx(SelectItem, { value: String(index), className: "text-xs", children: label }, label))) })] })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: "Ano" }), _jsxs(Select, { value: String(selectedYear), onValueChange: (v) => setSelectedYear(Number(v)), children: [_jsx(SelectTrigger, { className: "h-8 text-xs mt-0.5 w-[100px]", children: _jsx(SelectValue, {}) }), _jsx(SelectContent, { children: yearOptions.map((year) => (_jsx(SelectItem, { value: String(year), className: "text-xs", children: year }, year))) })] })] })] })] }), _jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 mb-6", children: [_jsx(KpiCard, { title: "Volume no m\u00EAs", value: kpis.hasCurrentData ? `${formatVolume(kpis.volumeCurrent)} L` : "-", subtitle: kpis.hasCurrentData
                            ? `Filtrado: ${formatVolume(kpis.volumeFiltered)} L (${formatPercent(kpis.filteredPercent)}%)`
                            : undefined, comparison: kpis.hasCurrentData ? kpis.volumeChange : undefined, comparisonLabel: kpis.hasCurrentData && kpis.volumeChange != null ? "vs mês anterior" : undefined, icon: BarChart3, color: COLORS.blue }), _jsx(KpiCard, { title: "Produto com maior volume", value: kpis.topProduct ? kpis.topProduct.name : "-", subtitle: kpis.topProduct
                            ? `${formatVolume(kpis.topProduct.volume)} L · ${formatPercent(kpis.topProduct.percent)}% do mês`
                            : undefined, icon: Trophy, color: COLORS.amber }), _jsx(KpiCard, { title: "Operador com maior volume", value: kpis.topOperator ? kpis.topOperator.name : "-", subtitle: kpis.topOperator
                            ? `${formatVolume(kpis.topOperator.volume)} L · ${formatPercent(kpis.topOperator.percent)}% do mês`
                            : undefined, icon: User, color: COLORS.green })] }), _jsx("div", { className: "mb-6", children: _jsx(ChartCard, { title: "Volume transbordado por m\u00EAs", children: !hasMonthlyData ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-16", children: "Nenhum transbordo registrado neste ano." })) : (_jsx(ResponsiveContainer, { width: "100%", height: 300, children: _jsxs(ComposedChart, { data: monthlyData, children: [_jsx(CartesianGrid, { strokeDasharray: "3 3", stroke: "hsl(var(--border))" }), _jsx(XAxis, { dataKey: "monthLabel", tick: { fontSize: 11 }, stroke: "#9ca3af" }), _jsx(YAxis, { tick: { fontSize: 11 }, stroke: "#9ca3af", tickFormatter: (v) => formatVolume(v) }), _jsx(Tooltip, { formatter: (value, name) => [
                                        `${formatVolume(value)} L`,
                                        name === "volume"
                                            ? "Volume total"
                                            : name === "volumeFiltered"
                                                ? "Volume filtrado"
                                                : "Tendência",
                                    ] }), _jsx(Legend, { formatter: (value) => value === "volume"
                                        ? "Volume total"
                                        : value === "volumeFiltered"
                                            ? "Volume filtrado"
                                            : "Tendência" }), _jsx(Bar, { dataKey: "volume", name: "volume", radius: [4, 4, 0, 0], children: monthlyData.map((entry) => (_jsx(Cell, { fill: entry.isCurrent ? COLORS.blueCurrent : COLORS.blue }, entry.monthIndex))) }), _jsx(Bar, { dataKey: "volumeFiltered", name: "volumeFiltered", fill: COLORS.teal, radius: [4, 4, 0, 0] }), _jsx(Line, { type: "monotone", dataKey: "volume", stroke: COLORS.gray, strokeWidth: 2, strokeDasharray: "5 5", dot: false, name: "tendencia", legendType: "line" })] }) })) }) }), _jsxs("div", { className: "grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6", children: [_jsx(ChartCard, { title: "Volume transbordado por cliente", children: pieData.length === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-16", children: "Nenhum dado no per\u00EDodo selecionado." })) : (_jsxs("div", { className: "grid grid-cols-1 md:grid-cols-2 gap-4 items-center", children: [_jsxs("div", { className: "relative h-[280px]", children: [_jsx(ResponsiveContainer, { width: "100%", height: "100%", children: _jsxs(PieChart, { children: [_jsx(Pie, { data: pieData, dataKey: "volume", nameKey: "name", cx: "50%", cy: "50%", innerRadius: 70, outerRadius: 105, paddingAngle: 2, children: pieData.map((entry) => (_jsx(Cell, { fill: entry.fill }, entry.name))) }), _jsx(Tooltip, { formatter: (value, _name, props) => [
                                                            `${formatVolume(value)} L (${formatPercent(props.payload.percent)}%)`,
                                                            props.payload.name,
                                                        ] })] }) }), _jsxs("div", { className: "absolute inset-0 flex flex-col items-center justify-center pointer-events-none", children: [_jsx("span", { className: "text-xs text-muted-foreground", children: "Total" }), _jsxs("span", { className: "text-sm font-bold", children: [formatVolume(clientTotal), " L"] })] })] }), _jsx("div", { className: "overflow-x-auto max-h-[280px] overflow-y-auto", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { className: "sticky top-0 bg-card", children: _jsxs("tr", { className: "border-b border-border text-xs text-muted-foreground uppercase", children: [_jsx("th", { className: "text-left py-2 pr-3", children: "Cliente" }), _jsx("th", { className: "text-right py-2 pr-3", children: "Volume" }), _jsx("th", { className: "text-right py-2", children: "%" })] }) }), _jsx("tbody", { children: pieData.map((item, i) => (_jsxs("tr", { className: "border-b border-border/50", children: [_jsxs("td", { className: "py-2 pr-3 flex items-center gap-2 min-w-0", children: [_jsx("span", { className: "w-2.5 h-2.5 rounded-full shrink-0", style: { background: PIE_COLORS[i % PIE_COLORS.length] } }), _jsx("span", { className: "font-medium truncate", title: item.name, children: item.name })] }), _jsxs("td", { className: "py-2 pr-3 text-right text-muted-foreground whitespace-nowrap", children: [formatVolume(item.volume), " L"] }), _jsxs("td", { className: "py-2 text-right font-medium whitespace-nowrap", children: [formatPercent(item.percent), "%"] })] }, item.name))) })] }) })] })) }), _jsx(ChartCard, { title: "Volume transbordado por operador", children: operatorChartData.length === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-16", children: "Nenhum dado no per\u00EDodo selecionado." })) : (_jsx(ResponsiveContainer, { width: "100%", height: 300, children: _jsxs(ComposedChart, { data: operatorChartData, layout: "vertical", margin: { left: 8 }, children: [_jsx(CartesianGrid, { strokeDasharray: "3 3", stroke: "hsl(var(--border))" }), _jsx(XAxis, { type: "number", tick: { fontSize: 11 }, stroke: "#9ca3af", tickFormatter: (v) => formatVolume(v) }), _jsx(YAxis, { type: "category", dataKey: "label", width: 90, tick: { fontSize: 11 }, stroke: "#9ca3af" }), _jsx(Tooltip, { formatter: (value) => [`${formatVolume(value)} L`, "Volume"], labelFormatter: (_label, payload) => payload?.[0]?.payload?.name || "" }), _jsx(Bar, { dataKey: "volume", name: "Volume", radius: [0, 4, 4, 0], barSize: 18, children: operatorChartData.map((entry, i) => (_jsx(Cell, { fill: PIE_COLORS[i % PIE_COLORS.length] }, entry.name))) })] }) })) })] })] }));
}
