import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ExternalLink, Timer, Truck, UserRound, Building2, } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, } from 'recharts';
import { RowActionButton } from '@shared/components/ui/RowActionButton';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, } from '@shared/components/ui/dialog';
import { usePermissions } from '@industrializacao/lib/rbac/PermissionProvider';
import { formatNum, formatPercent } from '@transbordo/lib/format';
import { formatAtrasoDuration } from '@painel/lib/dashboardLogisticaMetrics';
const CARREGAMENTOS_PATH = '/painel/logistica/carregamentos';
const COLORS = {
    pontual: '#059669',
    atraso: '#dc2626',
    intertank: '#f59e0b',
    cliente: '#2563eb',
    naoInformado: '#94a3b8',
    total: '#1d4ed8',
    indicador: '#d97706',
};
function KpiCard({ title, value, subtitle, percent, percentLabel, breakdown, icon: Icon, color, tint, ring, }) {
    return (_jsxs("div", { className: "group relative overflow-hidden rounded-2xl border border-border/80 bg-card shadow-sm", style: { backgroundImage: `linear-gradient(145deg, ${tint} 0%, transparent 58%)` }, children: [_jsx("div", { className: "absolute inset-y-0 left-0 w-1 rounded-l-2xl", style: { background: color } }), _jsxs("div", { className: "relative flex flex-col gap-3 p-5 pl-6", children: [_jsxs("div", { className: "flex items-start justify-between gap-3", children: [_jsx("p", { className: "text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground leading-snug pt-0.5", children: title }), _jsx("div", { className: "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", style: { background: tint, boxShadow: `inset 0 0 0 1px ${ring}` }, children: _jsx(Icon, { style: { color, width: 18, height: 18 } }) })] }), _jsxs("div", { className: "flex items-end gap-2.5 flex-wrap", children: [_jsx("p", { className: "text-[1.65rem] font-bold tracking-tight tabular-nums leading-none", children: value }), percent != null ? (_jsx("span", { className: "inline-flex items-center rounded-lg px-2 py-1 text-sm font-bold tabular-nums leading-none", style: {
                                    color,
                                    background: tint,
                                    boxShadow: `inset 0 0 0 1px ${ring}`,
                                }, children: percent })) : null] }), percentLabel ? (_jsx("p", { className: "text-[11px] font-medium text-muted-foreground -mt-1.5", children: percentLabel })) : null, breakdown ? (_jsx("div", { className: "flex flex-wrap gap-x-3 gap-y-1 text-xs", children: breakdown.map((item) => (_jsxs("span", { className: "tabular-nums text-muted-foreground", children: [_jsx("span", { className: "font-semibold text-foreground", children: item.value }), ' ', item.label] }, item.label))) })) : null, subtitle ? (_jsx("p", { className: `text-muted-foreground ${percent || breakdown ? 'text-[11px]' : 'text-xs'}`, children: subtitle })) : null] })] }));
}
function ChartCard({ title, subtitle, children }) {
    return (_jsxs("div", { className: "rounded-2xl border border-border/80 bg-card shadow-sm overflow-hidden", children: [_jsxs("div", { className: "px-5 pt-5 pb-1", children: [_jsx("h3", { className: "text-sm font-semibold tracking-tight", children: title }), subtitle ? (_jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: subtitle })) : null] }), _jsx("div", { className: "px-5 pb-5 pt-3", children: children })] }));
}
function ChartTooltipBox({ title, rows }) {
    return (_jsxs("div", { className: "rounded-xl border border-border/70 bg-card/95 backdrop-blur-sm px-3.5 py-2.5 shadow-lg min-w-[168px]", children: [title ? (_jsx("p", { className: "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-2", children: title })) : null, _jsx("div", { className: "space-y-1.5", children: rows.map((row) => (_jsxs("div", { className: "flex items-center justify-between gap-4 text-xs", children: [_jsxs("div", { className: "flex items-center gap-2 min-w-0", children: [row.color ? (_jsx("span", { className: "h-2 w-2 rounded-full shrink-0", style: { background: row.color } })) : null, _jsx("span", { className: "text-muted-foreground truncate", children: row.label })] }), _jsx("span", { className: "font-semibold tabular-nums", children: row.value })] }, row.label))) })] }));
}
function MetricPill({ label, value, tone, hint }) {
    const tones = {
        green: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        red: 'bg-red-50 text-red-800 border-red-200',
        amber: 'bg-amber-50 text-amber-800 border-amber-200',
        blue: 'bg-sky-50 text-sky-800 border-sky-200',
        slate: 'bg-slate-50 text-slate-700 border-slate-200',
    };
    return (_jsxs("div", { className: `rounded-xl border px-4 py-3 ${tones[tone] || tones.slate}`, children: [_jsx("p", { className: "text-[11px] font-semibold uppercase tracking-wide opacity-80", children: label }), _jsx("p", { className: "text-xl font-bold tabular-nums mt-1", children: value }), hint ? (_jsx("p", { className: "text-[11px] mt-1.5 opacity-70 leading-snug", children: hint })) : null] }));
}
export default function DashboardLogisticaView({ data, loading, error }) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { canAccessPath } = usePermissions();
    const canOpenCarregamentos = canAccessPath(CARREGAMENTOS_PATH);
    /** @type {[{ type: 'motivo'|'responsavel', key: string, title: string }|null, Function]} */
    const [saidasDrill, setSaidasDrill] = useState(null);
    const openCarregamentoSaida = (saidaCodigo) => {
        const code = String(saidaCodigo || '').trim();
        if (!canOpenCarregamentos || !code || code === '—')
            return;
        const params = new URLSearchParams({ q: code });
        navigate(`${CARREGAMENTOS_PATH}?${params.toString()}`);
    };
    useEffect(() => {
        setSaidasDrill(null);
    }, [data?.year, data?.month, data?.clienteId, data?.clienteNome]);
    const totals = data?.totals || {
        total: 0,
        pontuais: 0,
        atrasados: 0,
        atrasosIntertank: 0,
        atrasosCliente: 0,
        atrasosNaoInformado: 0,
        agendados: 0,
        encaixes: 0,
        pontualidadePct: 0,
        atrasoPct: 0,
        intertankPctOfAtrasos: 0,
        clientePctOfAtrasos: 0,
        indicadorLogisticaPct: 0,
        horasAtrasoTotal: 0,
        mediaMinutosAtraso: 0,
    };
    const responsibilityCards = useMemo(() => (data?.responsibilityDistribution || []).filter((d) => d.key === 'intertank' || d.key === 'cliente'), [data?.responsibilityDistribution]);
    const pieData = useMemo(() => responsibilityCards.filter((d) => (d.value || 0) > 0), [responsibilityCards]);
    const motivosChartData = useMemo(() => {
        return (data?.motivosResumo || []).map((item) => {
            const label = item.motivo === 'SEM JUSTIFICATIVA INFORMADA'
                ? t('painel.dashboard.logistics.analysis.semJustificativa')
                : item.label || item.motivo;
            const short = label.length > 28 ? `${label.slice(0, 26)}…` : label;
            return {
                ...item,
                label,
                shortLabel: short,
                fill: item.intertank >= item.cliente && item.intertank >= item.nao_informado
                    ? COLORS.intertank
                    : item.cliente >= item.nao_informado
                        ? COLORS.cliente
                        : COLORS.naoInformado,
            };
        });
    }, [data?.motivosResumo, t]);
    const saidasDrillRows = useMemo(() => {
        if (!saidasDrill)
            return [];
        const rows = (data?.atrasos || []).filter((r) => {
            if (saidasDrill.type === 'motivo')
                return r.motivoKey === saidasDrill.key;
            return r.responsavel === saidasDrill.key;
        });
        return rows.flatMap((r) => Array.isArray(r.saidas) && r.saidas.length > 0 ? r.saidas : [r]);
    }, [data?.atrasos, saidasDrill]);
    const motivosChartHeight = Math.max(220, motivosChartData.length * 42 + 48);
    const hasMonthly = (data?.monthly || []).some((m) => (m.total || 0) > 0);
    const hasIndicadorMensal = (data?.monthlyIndicadorLogistica || []).some((m) => m.indicadorLogisticaPct != null);
    const hasAtrasosMensais = (data?.monthlyAtrasos || []).some((m) => (m.total || 0) > 0);
    if (loading) {
        return (_jsx("div", { className: "flex items-center justify-center h-64", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-[#2575D1] rounded-full animate-spin" }) }));
    }
    if (error) {
        return (_jsxs("div", { className: "rounded-2xl border border-destructive/30 bg-card p-5", children: [_jsx("p", { className: "text-sm font-semibold text-destructive", children: t('painel.dashboard.loadErrorTitle') }), _jsx("p", { className: "text-sm text-muted-foreground mt-1", children: error })] }));
    }
    return (_jsxs("div", { className: "space-y-6", children: [_jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3.5", children: [_jsx(KpiCard, { title: t('painel.dashboard.logistics.kpis.total'), value: formatNum(totals.total, 0), subtitle: t('painel.dashboard.logistics.kpis.totalHint'), breakdown: [
                            {
                                value: formatNum(totals.agendados, 0),
                                label: t('painel.dashboard.logistics.kpis.agendados'),
                            },
                            {
                                value: formatNum(totals.encaixes, 0),
                                label: t('painel.dashboard.logistics.kpis.encaixes'),
                            },
                        ], icon: Truck, color: COLORS.total, tint: "rgba(29, 78, 216, 0.08)", ring: "rgba(29, 78, 216, 0.18)" }), _jsx(KpiCard, { title: t('painel.dashboard.logistics.kpis.pontuais'), value: formatNum(totals.pontuais, 0), percent: `${formatPercent(totals.pontualidadePct)}%`, percentLabel: t('painel.dashboard.logistics.kpis.ofTotal'), icon: CheckCircle2, color: COLORS.pontual, tint: "rgba(5, 150, 105, 0.10)", ring: "rgba(5, 150, 105, 0.20)" }), _jsx(KpiCard, { title: t('painel.dashboard.logistics.kpis.atrasados'), value: formatNum(totals.atrasados, 0), percent: `${formatPercent(totals.atrasoPct)}%`, percentLabel: t('painel.dashboard.logistics.kpis.ofTotal'), icon: AlertTriangle, color: COLORS.atraso, tint: "rgba(220, 38, 38, 0.08)", ring: "rgba(220, 38, 38, 0.18)" }), _jsx(KpiCard, { title: t('painel.dashboard.logistics.kpis.intertank'), value: formatNum(totals.atrasosIntertank, 0), percent: `${formatPercent(totals.intertankPctOfAtrasos)}%`, percentLabel: t('painel.dashboard.logistics.kpis.ofLate'), icon: Building2, color: COLORS.intertank, tint: "rgba(245, 158, 11, 0.10)", ring: "rgba(245, 158, 11, 0.20)" }), _jsx(KpiCard, { title: t('painel.dashboard.logistics.kpis.cliente'), value: formatNum(totals.atrasosCliente, 0), percent: `${formatPercent(totals.clientePctOfAtrasos)}%`, percentLabel: t('painel.dashboard.logistics.kpis.ofLate'), icon: UserRound, color: COLORS.cliente, tint: "rgba(37, 99, 235, 0.09)", ring: "rgba(37, 99, 235, 0.18)" })] }), _jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-3", children: [_jsx(MetricPill, { label: t('painel.dashboard.logistics.perf.horasAtraso'), value: `${formatNum(totals.horasAtrasoTotal, 1)} h`, tone: "slate", hint: totals.atrasados > 0
                            ? t('painel.dashboard.logistics.perf.mediaAtraso', {
                                value: formatAtrasoDuration(totals.mediaMinutosAtraso),
                            })
                            : null }), _jsx(MetricPill, { label: t('painel.dashboard.logistics.perf.indicadorLogistica'), value: `${formatPercent(totals.indicadorLogisticaPct)}%`, tone: "amber", hint: t('painel.dashboard.logistics.perf.indicadorLogisticaHint') })] }), _jsx(ChartCard, { title: t('painel.dashboard.logistics.charts.indicadorLogistica'), subtitle: t('painel.dashboard.logistics.charts.indicadorLogisticaHint'), children: !hasIndicadorMensal ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-16", children: t('painel.dashboard.logistics.emptyYear') })) : (_jsx(ResponsiveContainer, { width: "100%", height: 280, children: _jsxs(LineChart, { data: data.monthlyIndicadorLogistica, margin: { top: 8, right: 16, left: 0, bottom: 0 }, children: [_jsx(CartesianGrid, { vertical: false, strokeDasharray: "4 6", stroke: "hsl(var(--border))" }), _jsx(XAxis, { dataKey: "monthLabel", axisLine: false, tickLine: false, tick: { fontSize: 11, fill: '#94a3b8' } }), _jsx(YAxis, { domain: [0, 100], ticks: [0, 25, 50, 75, 100], unit: "%", axisLine: false, tickLine: false, width: 48, tick: { fontSize: 11, fill: '#94a3b8' } }), _jsx(Tooltip, { cursor: { stroke: 'rgba(148,163,184,0.35)', strokeWidth: 1 }, content: ({ active, payload, label }) => {
                                    if (!active || !payload?.length)
                                        return null;
                                    const row = payload[0]?.payload;
                                    if (row?.indicadorLogisticaPct == null)
                                        return null;
                                    return (_jsx(ChartTooltipBox, { title: label, rows: [
                                            {
                                                label: t('painel.dashboard.logistics.perf.indicadorLogistica'),
                                                value: `${formatPercent(row.indicadorLogisticaPct)}%`,
                                                color: COLORS.indicador,
                                            },
                                            {
                                                label: t('painel.dashboard.logistics.kpis.agendados'),
                                                value: row.agendados,
                                            },
                                            {
                                                label: t('painel.dashboard.logistics.charts.atrasoIntk'),
                                                value: row.atrasosIntertankAgendados ?? 0,
                                                color: COLORS.intertank,
                                            },
                                        ] }));
                                } }), _jsx(Line, { type: "monotone", dataKey: "indicadorLogisticaPct", name: t('painel.dashboard.logistics.perf.indicadorLogistica'), stroke: COLORS.indicador, strokeWidth: 2.5, dot: { r: 4, fill: COLORS.indicador, strokeWidth: 0 }, activeDot: { r: 6 }, connectNulls: false })] }) })) }), _jsx(ChartCard, { title: t('painel.dashboard.logistics.charts.monthly'), subtitle: t('painel.dashboard.logistics.charts.monthlyHint'), children: !hasMonthly ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-16", children: t('painel.dashboard.logistics.emptyYear') })) : (_jsx(ResponsiveContainer, { width: "100%", height: 320, children: _jsxs(BarChart, { data: data.monthly, barGap: 3, barCategoryGap: "22%", children: [_jsx(CartesianGrid, { vertical: false, strokeDasharray: "4 6", stroke: "hsl(var(--border))" }), _jsx(XAxis, { dataKey: "monthLabel", axisLine: false, tickLine: false, tick: { fontSize: 11, fill: '#94a3b8' } }), _jsx(YAxis, { allowDecimals: false, axisLine: false, tickLine: false, width: 40, tick: { fontSize: 11, fill: '#94a3b8' } }), _jsx(Tooltip, { cursor: { fill: 'rgba(148,163,184,0.08)' }, content: ({ active, payload, label }) => {
                                    if (!active || !payload?.length)
                                        return null;
                                    const row = payload[0]?.payload;
                                    return (_jsx(ChartTooltipBox, { title: label, rows: [
                                            { label: t('painel.dashboard.logistics.charts.total'), value: row.total, color: COLORS.total },
                                            { label: t('painel.dashboard.logistics.charts.dentro'), value: row.dentro, color: COLORS.pontual },
                                            { label: t('painel.dashboard.logistics.charts.fora'), value: row.fora, color: COLORS.atraso },
                                            { label: t('painel.dashboard.logistics.perf.pontualidade'), value: `${formatPercent(row.pontualidadePct)}%` },
                                        ] }));
                                } }), _jsx(Legend, { formatter: (v) => v === 'dentro'
                                    ? t('painel.dashboard.logistics.charts.dentro')
                                    : t('painel.dashboard.logistics.charts.fora') }), _jsx(Bar, { dataKey: "dentro", name: "dentro", fill: COLORS.pontual, radius: [5, 5, 2, 2], maxBarSize: 28 }), _jsx(Bar, { dataKey: "fora", name: "fora", fill: COLORS.atraso, radius: [5, 5, 2, 2], maxBarSize: 28 })] }) })) }), _jsxs("div", { className: "grid grid-cols-1 lg:grid-cols-2 gap-3.5", children: [_jsx(ChartCard, { title: t('painel.dashboard.logistics.charts.responsibility'), children: pieData.length === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-16", children: t('painel.dashboard.logistics.emptyLate') })) : (_jsxs("div", { className: "grid grid-cols-1 md:grid-cols-2 gap-4 items-center", children: [_jsxs("div", { className: "relative h-[260px]", children: [_jsx(ResponsiveContainer, { width: "100%", height: "100%", children: _jsxs(PieChart, { children: [_jsx(Pie, { data: pieData, dataKey: "value", nameKey: "name", cx: "50%", cy: "50%", innerRadius: 68, outerRadius: 100, paddingAngle: 3, stroke: "hsl(var(--card))", strokeWidth: 3, cursor: "pointer", onClick: (_, index) => {
                                                            const item = pieData[index];
                                                            if (!item?.key || !(item.value > 0))
                                                                return;
                                                            setSaidasDrill({
                                                                type: 'responsavel',
                                                                key: item.key,
                                                                title: item.name,
                                                            });
                                                        }, children: pieData.map((entry) => (_jsx(Cell, { fill: entry.color }, entry.key))) }), _jsx(Tooltip, { content: ({ active, payload }) => {
                                                            if (!active || !payload?.length)
                                                                return null;
                                                            const item = payload[0]?.payload;
                                                            return (_jsx(ChartTooltipBox, { title: item.name, rows: [
                                                                    { label: t('painel.dashboard.logistics.charts.count'), value: item.value, color: item.color },
                                                                    { label: '%', value: `${formatPercent(item.percent)}%` },
                                                                ] }));
                                                        } })] }) }), _jsxs("div", { className: "absolute inset-0 flex flex-col items-center justify-center pointer-events-none", children: [_jsx("span", { className: "text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground", children: t('painel.dashboard.logistics.charts.lateTotal') }), _jsx("span", { className: "text-base font-bold tabular-nums", children: totals.atrasados })] })] }), _jsx("div", { className: "space-y-2.5", children: responsibilityCards.map((item) => {
                                        const active = saidasDrill?.type === 'responsavel' &&
                                            saidasDrill.key === item.key;
                                        const clickable = (item.value || 0) > 0;
                                        return (_jsxs("button", { type: "button", disabled: !clickable, onClick: () => {
                                                if (!clickable)
                                                    return;
                                                setSaidasDrill({
                                                    type: 'responsavel',
                                                    key: item.key,
                                                    title: item.name,
                                                });
                                            }, className: `w-full text-left rounded-xl border px-3 py-2.5 transition-colors ${active
                                                ? 'border-[#2575D1] bg-sky-50'
                                                : clickable
                                                    ? 'border-border/70 bg-muted/25 hover:bg-muted/45 cursor-pointer'
                                                    : 'border-border/70 bg-muted/25 opacity-60 cursor-default'}`, children: [_jsxs("div", { className: "flex items-center justify-between gap-3", children: [_jsxs("div", { className: "flex items-center gap-2", children: [_jsx("span", { className: "h-2.5 w-2.5 rounded-full", style: { background: item.color } }), _jsx("span", { className: "text-sm font-medium", children: item.name })] }), _jsxs("span", { className: "text-[11px] font-semibold text-muted-foreground", children: [formatPercent(item.percent), "%"] })] }), _jsx("p", { className: "mt-1.5 text-sm font-semibold tabular-nums", children: item.value })] }, item.key));
                                    }) })] })) }), _jsx(ChartCard, { title: t('painel.dashboard.logistics.charts.atrasosMensais'), subtitle: t('painel.dashboard.logistics.charts.atrasosMensaisHint'), children: !hasAtrasosMensais ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-16", children: t('painel.dashboard.logistics.emptyLate') })) : (_jsx(ResponsiveContainer, { width: "100%", height: 280, children: _jsxs(BarChart, { data: data.monthlyAtrasos, barGap: 3, barCategoryGap: "22%", children: [_jsx(CartesianGrid, { vertical: false, strokeDasharray: "4 6", stroke: "hsl(var(--border))" }), _jsx(XAxis, { dataKey: "monthLabel", axisLine: false, tickLine: false, tick: { fontSize: 11, fill: '#94a3b8' } }), _jsx(YAxis, { allowDecimals: false, axisLine: false, tickLine: false, width: 40, tick: { fontSize: 11, fill: '#94a3b8' } }), _jsx(Tooltip, { cursor: { fill: 'rgba(148,163,184,0.08)' }, content: ({ active, payload, label }) => {
                                            if (!active || !payload?.length)
                                                return null;
                                            const row = payload[0]?.payload;
                                            const total = row.total || 0;
                                            const pctOf = (n) => (total > 0 ? Math.round((n / total) * 1000) / 10 : 0);
                                            return (_jsx(ChartTooltipBox, { title: label, rows: [
                                                    { label: t('painel.dashboard.logistics.charts.lateTotal'), value: total },
                                                    { label: 'Intertank', value: `${row.intertank} (${formatPercent(pctOf(row.intertank))}%)`, color: COLORS.intertank },
                                                    { label: t('painel.dashboard.logistics.kpis.clienteShort'), value: `${row.cliente} (${formatPercent(pctOf(row.cliente))}%)`, color: COLORS.cliente },
                                                ] }));
                                        } }), _jsx(Legend, {}), _jsx(Bar, { dataKey: "intertank", name: "Intertank", fill: COLORS.intertank, radius: [5, 5, 2, 2], maxBarSize: 28 }), _jsx(Bar, { dataKey: "cliente", name: t('painel.dashboard.logistics.kpis.clienteShort'), fill: COLORS.cliente, radius: [5, 5, 2, 2], maxBarSize: 28 })] }) })) })] }), _jsxs("section", { className: "rounded-2xl border border-border/80 bg-card shadow-sm overflow-hidden", children: [_jsxs("div", { className: "px-5 pt-5 pb-3 border-b border-border/60", children: [_jsxs("div", { className: "flex items-center gap-2", children: [_jsx(Timer, { className: "w-4 h-4 text-muted-foreground" }), _jsx("h3", { className: "text-sm font-semibold", children: t('painel.dashboard.logistics.analysis.title') })] }), _jsx("p", { className: "text-xs text-muted-foreground mt-1", children: t('painel.dashboard.logistics.analysis.subtitle') })] }), _jsx("div", { className: "p-5 space-y-5", children: _jsxs("div", { children: [_jsx("div", { className: "flex items-end justify-between gap-3 mb-2", children: _jsxs("div", { children: [_jsx("h4", { className: "text-xs font-semibold uppercase tracking-wide text-muted-foreground", children: t('painel.dashboard.logistics.analysis.motivosTitle') }), _jsx("p", { className: "text-[11px] text-muted-foreground mt-0.5", children: t('painel.dashboard.logistics.analysis.motivosChartHint') })] }) }), motivosChartData.length === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground py-8 text-center", children: t('painel.dashboard.logistics.emptyLate') })) : (_jsx("div", { className: "rounded-xl border border-border/70 bg-muted/10 px-2 py-3", children: _jsx(ResponsiveContainer, { width: "100%", height: motivosChartHeight, children: _jsxs(BarChart, { data: motivosChartData, layout: "vertical", margin: { top: 4, right: 28, left: 4, bottom: 4 }, barCategoryGap: "28%", children: [_jsx(CartesianGrid, { horizontal: false, strokeDasharray: "4 6", stroke: "hsl(var(--border))" }), _jsx(XAxis, { type: "number", allowDecimals: false, axisLine: false, tickLine: false, tick: { fontSize: 11, fill: '#94a3b8' } }), _jsx(YAxis, { type: "category", dataKey: "shortLabel", width: 168, axisLine: false, tickLine: false, tick: { fontSize: 11, fill: '#64748b', fontWeight: 500 } }), _jsx(Tooltip, { cursor: { fill: 'rgba(148,163,184,0.10)' }, content: ({ active, payload }) => {
                                                        if (!active || !payload?.length)
                                                            return null;
                                                        const item = payload[0]?.payload;
                                                        return (_jsx(ChartTooltipBox, { title: item.label, rows: [
                                                                {
                                                                    label: t('painel.dashboard.logistics.charts.count'),
                                                                    value: item.count,
                                                                    color: item.fill,
                                                                },
                                                                {
                                                                    label: '%',
                                                                    value: `${formatPercent(item.percent)}%`,
                                                                },
                                                            ] }));
                                                    } }), _jsxs(Bar, { dataKey: "count", name: "count", radius: [0, 6, 6, 0], barSize: 18, cursor: "pointer", onClick: (entry) => {
                                                        const item = entry?.motivo ? entry : entry?.payload;
                                                        if (!item?.motivo)
                                                            return;
                                                        setSaidasDrill({
                                                            type: 'motivo',
                                                            key: item.motivo,
                                                            title: item.motivo === 'SEM JUSTIFICATIVA INFORMADA'
                                                                ? t('painel.dashboard.logistics.analysis.semJustificativa')
                                                                : item.label || item.motivo,
                                                        });
                                                    }, children: [motivosChartData.map((entry) => (_jsx(Cell, { fill: saidasDrill?.type === 'motivo' &&
                                                                saidasDrill.key === entry.motivo
                                                                ? COLORS.total
                                                                : entry.fill }, entry.motivo))), _jsx(LabelList, { dataKey: "count", position: "right", style: { fill: '#64748b', fontSize: 11, fontWeight: 600 } })] })] }) }) }))] }) })] }), _jsx(Dialog, { open: Boolean(saidasDrill), onOpenChange: (open) => {
                    if (!open)
                        setSaidasDrill(null);
                }, children: _jsxs(DialogContent, { className: "flex max-h-[90vh] w-[min(960px,calc(100vw-1.5rem))] max-w-4xl flex-col gap-0 overflow-hidden p-0", children: [_jsxs(DialogHeader, { className: "space-y-1 border-b border-border px-6 py-4 text-left", children: [_jsx(DialogTitle, { children: saidasDrill?.type === 'responsavel'
                                        ? t('painel.dashboard.logistics.analysis.modalResponsavelTitle')
                                        : t('painel.dashboard.logistics.analysis.modalTitle') }), _jsxs(DialogDescription, { children: [saidasDrill?.title, saidasDrillRows.length > 0
                                            ? ` · ${saidasDrillRows.length} ${t('painel.dashboard.logistics.analysis.modalCount')}`
                                            : null] })] }), _jsx("div", { className: "min-h-0 flex-1 overflow-auto px-6 py-4", children: _jsx("div", { className: "overflow-x-auto rounded-xl border border-border/70", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { className: "bg-muted/40 sticky top-0", children: _jsxs("tr", { className: "text-left text-[11px] uppercase tracking-wide text-muted-foreground", children: [_jsx("th", { className: "px-3 py-2.5 font-semibold", children: t('painel.dashboard.logistics.table.saida') }), _jsx("th", { className: "px-3 py-2.5 font-semibold", children: t('painel.dashboard.logistics.table.data') }), _jsx("th", { className: "px-3 py-2.5 font-semibold", children: t('painel.dashboard.logistics.table.cliente') }), _jsx("th", { className: "px-3 py-2.5 font-semibold", children: t('painel.dashboard.logistics.table.agendamento') }), _jsx("th", { className: "px-3 py-2.5 font-semibold", children: t('painel.dashboard.logistics.table.real') }), _jsx("th", { className: "px-3 py-2.5 font-semibold", children: t('painel.dashboard.logistics.table.atraso') }), _jsx("th", { className: "px-3 py-2.5 font-semibold", children: t('painel.dashboard.logistics.table.operador') }), _jsx("th", { className: "px-3 py-2.5 font-semibold text-right", children: t('painel.dashboard.logistics.table.acoes') })] }) }), _jsx("tbody", { children: saidasDrillRows.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 8, className: "px-3 py-10 text-center text-muted-foreground", children: t('painel.dashboard.logistics.emptyLate') }) })) : (saidasDrillRows.map((row) => {
                                                const saidaCode = String(row.saidaCodigo || '').trim();
                                                const canNavigate = canOpenCarregamentos &&
                                                    Boolean(saidaCode) &&
                                                    saidaCode !== '—';
                                                return (_jsxs("tr", { className: "border-t border-border/60", children: [_jsx("td", { className: "px-3 py-2.5 whitespace-nowrap font-medium tabular-nums", children: row.saidaCodigo || '—' }), _jsx("td", { className: "px-3 py-2.5 whitespace-nowrap tabular-nums", children: row.dataLabel }), _jsx("td", { className: "px-3 py-2.5 max-w-[180px] truncate", title: row.cliente, children: row.cliente }), _jsx("td", { className: "px-3 py-2.5 whitespace-nowrap", children: row.horarioAgendado }), _jsx("td", { className: "px-3 py-2.5 whitespace-nowrap", children: row.horarioReal }), _jsx("td", { className: "px-3 py-2.5 whitespace-nowrap font-medium text-red-700", children: row.atrasoLabel }), _jsx("td", { className: "px-3 py-2.5 max-w-[160px] truncate", title: row.operador, children: row.operador || '—' }), _jsx("td", { className: "px-3 py-2.5 text-right", children: _jsx(RowActionButton, { disabled: !canNavigate, title: canNavigate
                                                                    ? t('painel.dashboard.logistics.analysis.openCarregamento')
                                                                    : canOpenCarregamentos
                                                                        ? t('painel.dashboard.logistics.analysis.openCarregamentoMissing')
                                                                        : t('painel.dashboard.logistics.analysis.openCarregamentoDenied'), onClick: () => openCarregamentoSaida(saidaCode), children: _jsx(ExternalLink, {}) }) })] }, row.id));
                                            })) })] }) }) })] }) })] }));
}
