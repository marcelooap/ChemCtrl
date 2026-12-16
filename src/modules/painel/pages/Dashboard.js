import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRightLeft, BarChart3, Factory, FileText, Filter, Layers, } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, } from 'recharts';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from '@shared/components/ui/select';
import { Card, CardDescription, CardHeader, CardTitle, } from '@shared/components/ui/card';
import { Button } from '@shared/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@shared/components/ui/toggle-group';
import SearchableSelect from '@transbordo/components/cadastro/SearchableSelect';
import { formatNum, formatPercent } from '@transbordo/lib/format';
import { buildPainelTransbordoDashboardView, loadPainelTransbordoDashboard, } from '@painel/lib/dashboardTransbordoData';
import { buildPainelLogisticaDashboardView, enrichRelatorioRowsWithPedidos, fetchPedidosClienteBySaidaIds, loadPainelLogisticaDashboard, } from '@painel/lib/dashboardLogisticaData';
import DashboardLogisticaView from '@painel/components/dashboard/DashboardLogisticaView';
import { usePainelRealtimeReload } from '@painel/hooks/usePainelRealtimeReload';
import { PAINEL_RT } from '@painel/lib/realtimeSources';
import { entities } from '@transbordo/services/entities';
import { useToast } from '@shared/components/ui/use-toast';
const VIEW = Object.freeze({
    TRANSBORDO: 'transbordo',
    LOGISTICA: 'logistica',
});
const COLORS = {
    total: '#1d4ed8',
    convencional: '#f59e0b',
    industrializado: '#00875a',
    filtrado: '#0891b2',
};
const MONTH_KEYS = [
    'january',
    'february',
    'march',
    'april',
    'may',
    'june',
    'july',
    'august',
    'september',
    'october',
    'november',
    'december',
];
const KPI_META = [
    {
        key: 'total',
        icon: Layers,
        color: COLORS.total,
        tint: 'rgba(29, 78, 216, 0.08)',
        ring: 'rgba(29, 78, 216, 0.18)',
        labelKey: 'volumeTotal',
    },
    {
        key: 'convencional',
        icon: ArrowRightLeft,
        color: COLORS.convencional,
        tint: 'rgba(245, 158, 11, 0.10)',
        ring: 'rgba(245, 158, 11, 0.20)',
        labelKey: 'volumeConvencional',
    },
    {
        key: 'industrializado',
        icon: Factory,
        color: COLORS.industrializado,
        tint: 'rgba(0, 135, 90, 0.09)',
        ring: 'rgba(0, 135, 90, 0.18)',
        labelKey: 'volumeIndustrializado',
    },
    {
        key: 'filtrado',
        icon: Filter,
        color: COLORS.filtrado,
        tint: 'rgba(8, 145, 178, 0.09)',
        ring: 'rgba(8, 145, 178, 0.18)',
        labelKey: 'volumeFiltrado',
    },
];
function VolumeKpiCard({ title, value, icon: Icon, color, tint, ring }) {
    const raw = String(value || '0 L');
    const unitMatch = raw.match(/^(.*)\s(L)$/);
    const amount = unitMatch ? unitMatch[1] : raw;
    const unit = unitMatch ? unitMatch[2] : '';
    return (_jsxs("div", { className: "group relative overflow-hidden rounded-2xl border border-border/80 bg-card shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md", style: {
            backgroundImage: `linear-gradient(145deg, ${tint} 0%, transparent 58%)`,
        }, children: [_jsx("div", { className: "absolute inset-y-0 left-0 w-1 rounded-l-2xl", style: { background: color }, "aria-hidden": true }), _jsxs("div", { className: "relative flex flex-col gap-4 p-5 pl-6", children: [_jsxs("div", { className: "flex items-start justify-between gap-3", children: [_jsx("p", { className: "text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground leading-snug pt-0.5", children: title }), _jsx("div", { className: "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-105", style: {
                                    background: tint,
                                    boxShadow: `inset 0 0 0 1px ${ring}`,
                                }, children: _jsx(Icon, { style: { color, width: 18, height: 18 } }) })] }), _jsxs("div", { className: "flex items-baseline gap-1.5 min-w-0", children: [_jsx("span", { className: "text-[1.65rem] font-bold tracking-tight tabular-nums text-foreground truncate leading-none", title: raw, children: amount }), unit ? (_jsx("span", { className: "text-sm font-semibold text-muted-foreground", children: unit })) : null] })] })] }));
}
const EMPTY_DASHBOARD = {
    totals: { total: 0, convencional: 0, industrializado: 0, filtrado: 0 },
    monthly: Array.from({ length: 12 }, (_, monthIndex) => ({
        monthIndex,
        monthLabel: ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'][monthIndex],
        total: 0,
        convencional: 0,
        industrializado: 0,
        filtrado: 0,
    })),
    daily: [],
    distribution: [
        { key: 'convencional', name: 'Convencional', volume: 0, percent: 0 },
        { key: 'industrializado', name: 'Industrializado', volume: 0, percent: 0 },
        { key: 'filtrado', name: 'Filtrado', volume: 0, percent: 0 },
    ],
    operators: [],
};
function ChartCard({ title, subtitle, children, className, action }) {
    return (_jsxs("div", { className: `rounded-2xl border border-border/80 bg-card shadow-sm overflow-hidden ${className || ''}`, children: [_jsxs("div", { className: "flex items-start justify-between gap-3 px-5 pt-5 pb-1", children: [_jsxs("div", { className: "min-w-0", children: [_jsx("h3", { className: "text-sm font-semibold tracking-tight text-foreground", children: title }), subtitle ? (_jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: subtitle })) : null] }), action] }), _jsx("div", { className: "px-5 pb-5 pt-3", children: children })] }));
}
function truncateLabel(name, max = 16) {
    const s = String(name || '—').trim();
    if (s.length <= max)
        return s;
    return `${s.slice(0, max)}…`;
}
function formatLitersCard(value) {
    return `${formatNum(value || 0, 0)} L`;
}
function formatAxisVolume(value) {
    const n = Number(value) || 0;
    const abs = Math.abs(n);
    if (abs >= 1_000_000) {
        return `${formatNum(n / 1_000_000, 1)}M`;
    }
    if (abs >= 1_000) {
        return `${formatNum(n / 1_000, 0)}k`;
    }
    return formatNum(n, 0);
}
const SERIES_COLORS = {
    total: COLORS.total,
    convencional: COLORS.convencional,
    industrializado: COLORS.industrializado,
    filtrado: COLORS.filtrado,
};
function seriesLabel(t, keyOrName) {
    const key = String(keyOrName || '');
    if (SERIES_COLORS[key])
        return t(`painel.dashboard.series.${key}`);
    return key;
}
function ChartTooltip({ active, payload, label, labelFormatter, t }) {
    if (!active || !payload?.length)
        return null;
    const title = typeof labelFormatter === 'function'
        ? labelFormatter(label, payload)
        : label;
    return (_jsxs("div", { className: "rounded-xl border border-border/70 bg-card/95 backdrop-blur-sm px-3.5 py-2.5 shadow-lg min-w-[168px]", children: [title ? (_jsx("p", { className: "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-2", children: title })) : null, _jsx("div", { className: "space-y-1.5", children: payload.map((entry) => (_jsxs("div", { className: "flex items-center justify-between gap-4 text-xs", children: [_jsxs("div", { className: "flex items-center gap-2 min-w-0", children: [_jsx("span", { className: "h-2 w-2 rounded-full shrink-0", style: { background: entry.color || entry.fill } }), _jsx("span", { className: "text-muted-foreground truncate", children: seriesLabel(t, SERIES_COLORS[entry.name]
                                        ? entry.name
                                        : SERIES_COLORS[entry.dataKey]
                                            ? entry.dataKey
                                            : entry.name || entry.dataKey) })] }), _jsx("span", { className: "font-semibold tabular-nums text-foreground", children: formatLitersCard(entry.value) })] }, String(entry.dataKey || entry.name)))) })] }));
}
function renderLegend(props, t) {
    const { payload } = props;
    if (!payload?.length)
        return null;
    return (_jsx("div", { className: "flex flex-wrap items-center justify-center gap-2 pt-3", children: payload.map((entry) => (_jsxs("span", { className: "inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-muted/40 px-2.5 py-1 text-[11px] font-medium text-foreground", children: [_jsx("span", { className: "h-2 w-2 rounded-full", style: { background: entry.color } }), t(`painel.dashboard.series.${entry.value}`)] }, String(entry.value)))) }));
}
export default function Dashboard() {
    const { t } = useTranslation();
    const { toast } = useToast();
    const now = useMemo(() => new Date(), []);
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    const [view, setView] = useState(VIEW.TRANSBORDO);
    const [selectedYear, setSelectedYear] = useState(currentYear);
    const [selectedMonth, setSelectedMonth] = useState(currentMonth);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [yearPayload, setYearPayload] = useState(null);
    const [logisticaPayload, setLogisticaPayload] = useState(null);
    const [clientes, setClientes] = useState([]);
    const [selectedClienteId, setSelectedClienteId] = useState('');
    const [selectedClienteNome, setSelectedClienteNome] = useState('');
    const [generatingPdf, setGeneratingPdf] = useState(false);
    const yearOptions = useMemo(() => {
        const years = new Set([currentYear, selectedYear]);
        for (let y = currentYear; y >= currentYear - 5; y -= 1)
            years.add(y);
        return Array.from(years).sort((a, b) => b - a);
    }, [currentYear, selectedYear]);
    const clienteOptions = useMemo(() => {
        const allLabel = t('painel.dashboard.logistics.filters.clienteAll');
        return [{ id: '', nome: allLabel }, ...(clientes || [])];
    }, [clientes, t]);
    const load = useCallback(async ({ silent = false } = {}) => {
        if (!silent)
            setLoading(true);
        setError(null);
        try {
            if (view === VIEW.LOGISTICA) {
                const data = await loadPainelLogisticaDashboard(selectedYear);
                setLogisticaPayload(data);
            }
            else {
                const data = await loadPainelTransbordoDashboard(selectedYear);
                setYearPayload(data);
            }
        }
        catch (err) {
            console.error('[Painel Dashboard]', err);
            setError(err?.message || t('painel.dashboard.loadErrorDescription'));
            if (view === VIEW.LOGISTICA)
                setLogisticaPayload(null);
            else
                setYearPayload(null);
        }
        finally {
            if (!silent)
                setLoading(false);
        }
    }, [selectedYear, view, t]);
    useEffect(() => {
        load();
    }, [load]);
    useEffect(() => {
        let cancelled = false;
        entities.clientes
            .list('nome', { select: 'id,nome' })
            .then((rows) => {
            if (cancelled)
                return;
            const list = (rows || [])
                .map((row) => ({
                id: String(row?.id || ''),
                nome: String(row?.nome || '').trim(),
            }))
                .filter((row) => row.id && row.nome)
                .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }));
            setClientes(list);
        })
            .catch((err) => {
            console.warn('[Painel Dashboard] clientes:', err?.message || err);
            if (!cancelled)
                setClientes([]);
        });
        return () => {
            cancelled = true;
        };
    }, []);
    const rtSource = view === VIEW.LOGISTICA
        ? PAINEL_RT.dashboardLogistica
        : PAINEL_RT.dashboardTransbordo;
    usePainelRealtimeReload({
        tables: rtSource.tables,
        entities: rtSource.entities,
        onReload: load,
    });
    const dashboard = useMemo(() => {
        if (!yearPayload)
            return EMPTY_DASHBOARD;
        const computed = buildPainelTransbordoDashboardView(yearPayload, {
            year: selectedYear,
            month: selectedMonth,
        });
        return {
            ...EMPTY_DASHBOARD,
            ...computed,
            totals: { ...EMPTY_DASHBOARD.totals, ...(computed?.totals || {}) },
            monthly: Array.isArray(computed?.monthly) && computed.monthly.length === 12
                ? computed.monthly
                : EMPTY_DASHBOARD.monthly,
            daily: Array.isArray(computed?.daily) ? computed.daily : [],
            distribution: Array.isArray(computed?.distribution) && computed.distribution.length
                ? computed.distribution
                : EMPTY_DASHBOARD.distribution,
            operators: Array.isArray(computed?.operators) ? computed.operators : [],
        };
    }, [yearPayload, selectedYear, selectedMonth]);
    const logisticaDashboard = useMemo(() => {
        if (!logisticaPayload)
            return null;
        return buildPainelLogisticaDashboardView(logisticaPayload, {
            year: selectedYear,
            month: selectedMonth,
            t,
            clienteId: selectedClienteId || null,
            clienteNome: selectedClienteNome || null,
        });
    }, [
        logisticaPayload,
        selectedYear,
        selectedMonth,
        selectedClienteId,
        selectedClienteNome,
        t,
    ]);
    const handleClienteFilterChange = useCallback((label, option) => {
        const id = option?.id != null ? String(option.id) : '';
        if (!id) {
            setSelectedClienteId('');
            setSelectedClienteNome('');
            return;
        }
        setSelectedClienteId(id);
        setSelectedClienteNome(String(option?.nome || label || '').trim());
    }, []);
    const handleGeneratePdf = useCallback(async () => {
        if (!logisticaDashboard || generatingPdf)
            return;
        setGeneratingPdf(true);
        try {
            const saidaIds = [
                ...(logisticaDashboard.atrasosIntertankDetail || []),
                ...(logisticaDashboard.atrasosClienteDetail || []),
            ]
                .map((row) => row.saidaId)
                .filter(Boolean);
            let report = logisticaDashboard;
            if (saidaIds.length > 0) {
                const pedidos = await fetchPedidosClienteBySaidaIds(saidaIds);
                report = {
                    ...logisticaDashboard,
                    atrasosIntertankDetail: enrichRelatorioRowsWithPedidos(logisticaDashboard.atrasosIntertankDetail, pedidos),
                    atrasosClienteDetail: enrichRelatorioRowsWithPedidos(logisticaDashboard.atrasosClienteDetail, pedidos),
                };
            }
            const { downloadRelatorioLogisticaPdf } = await import('@painel/lib/pdfRelatorioLogistica');
            const clienteNome = selectedClienteNome ||
                t('painel.dashboard.logistics.filters.clienteAll');
            downloadRelatorioLogisticaPdf(report, { clienteNome });
            toast({
                title: t('painel.dashboard.logistics.report.successTitle'),
                description: t('painel.dashboard.logistics.report.successDescription'),
            });
        }
        catch (err) {
            console.error('[Painel Dashboard] PDF logística:', err);
            toast({
                variant: 'destructive',
                title: t('painel.dashboard.logistics.report.errorTitle'),
                description: err?.message || t('painel.dashboard.logistics.report.errorDescription'),
            });
        }
        finally {
            setGeneratingPdf(false);
        }
    }, [
        logisticaDashboard,
        generatingPdf,
        selectedClienteNome,
        t,
        toast,
    ]);
    const pieData = useMemo(() => (dashboard.distribution || [])
        .filter((d) => (d.volume || 0) > 0)
        .map((item) => ({
        ...item,
        fill: item.key === 'industrializado'
            ? COLORS.industrializado
            : item.key === 'filtrado'
                ? COLORS.filtrado
                : COLORS.convencional,
    })), [dashboard.distribution]);
    const operatorChartData = useMemo(() => (dashboard.operators || []).map((item) => ({
        ...item,
        label: truncateLabel(item.name, 16),
    })), [dashboard.operators]);
    const operatorChartHeight = Math.max(280, operatorChartData.length * 36);
    const hasMonthlyData = (dashboard.monthly || []).some((m) => (m.total || 0) > 0);
    const hasDailyData = (dashboard.daily || []).some((d) => (d.volume || 0) > 0);
    const hasPeriodData = (dashboard.totals?.total || 0) > 0;
    const dailyTickInterval = useMemo(() => {
        const days = dashboard.daily?.length || 0;
        if (days <= 10)
            return 0;
        if (days <= 20)
            return 1;
        return 2;
    }, [dashboard.daily]);
    return (_jsxs("div", { className: "h-full min-h-0 overflow-y-auto w-full space-y-6", children: [_jsxs("div", { className: "flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: t('painel.dashboard.title') }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: t('painel.dashboard.subtitle') }), _jsx("div", { className: "mt-3", children: _jsxs(ToggleGroup, { type: "single", value: view, onValueChange: (v) => v && setView(v), "aria-label": t('painel.dashboard.viewLabel'), className: "justify-start bg-card border border-border rounded-lg p-0.5 w-fit", children: [_jsx(ToggleGroupItem, { value: VIEW.TRANSBORDO, className: "text-xs px-3 h-8 data-[state=on]:bg-[#2575D1] data-[state=on]:text-white", children: t('painel.dashboard.views.transbordo') }), _jsx(ToggleGroupItem, { value: VIEW.LOGISTICA, className: "text-xs px-3 h-8 data-[state=on]:bg-[#2575D1] data-[state=on]:text-white", children: t('painel.dashboard.views.logistica') })] }) })] }), _jsxs("div", { className: "flex flex-col items-stretch gap-2.5 sm:items-end", children: [view === VIEW.LOGISTICA ? (_jsxs("div", { className: "flex flex-col sm:flex-row sm:items-end gap-2.5 w-full sm:w-auto", children: [_jsxs("div", { className: "w-full sm:w-[240px]", children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('painel.dashboard.logistics.filters.cliente') }), _jsx("div", { className: "mt-0.5", children: _jsx(SearchableSelect, { value: selectedClienteNome ||
                                                        t('painel.dashboard.logistics.filters.clienteAll'), onChange: handleClienteFilterChange, options: clienteOptions, getOptionLabel: (c) => c.nome, getOptionValue: (c) => c.id || '__all__', placeholder: t('painel.dashboard.logistics.filters.clientePlaceholder'), typeToSearch: true, inputClassName: "h-8 text-xs bg-card" }) })] }), _jsxs(Button, { type: "button", size: "sm", className: "h-8 gap-1.5 bg-[#2575D1] hover:bg-[#1d5fad] text-white", disabled: loading || generatingPdf || !logisticaDashboard, onClick: handleGeneratePdf, children: [_jsx(FileText, { className: "w-3.5 h-3.5" }), generatingPdf
                                                ? t('painel.dashboard.logistics.report.generating')
                                                : t('painel.dashboard.logistics.report.generate')] })] })) : null, _jsxs("div", { className: "flex flex-col sm:flex-row gap-2.5 w-full sm:w-auto", children: [_jsxs("div", { className: "w-full sm:w-[140px]", children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('painel.dashboard.yearLabel') }), _jsxs(Select, { value: String(selectedYear), onValueChange: (v) => setSelectedYear(Number(v)), children: [_jsx(SelectTrigger, { className: "h-8 text-xs mt-0.5 w-full bg-card", children: _jsx(SelectValue, {}) }), _jsx(SelectContent, { children: yearOptions.map((year) => (_jsx(SelectItem, { value: String(year), className: "text-xs", children: year }, year))) })] })] }), _jsxs("div", { className: "w-full sm:w-[140px]", children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('painel.dashboard.monthLabel') }), _jsxs(Select, { value: String(selectedMonth), onValueChange: (v) => setSelectedMonth(Number(v)), children: [_jsx(SelectTrigger, { className: "h-8 text-xs mt-0.5 w-full bg-card", children: _jsx(SelectValue, {}) }), _jsx(SelectContent, { children: MONTH_KEYS.map((key, index) => (_jsx(SelectItem, { value: String(index), className: "text-xs", children: t(`painel.dashboard.months.${key}`) }, key))) })] })] })] })] })] }), view === VIEW.LOGISTICA ? (_jsx(DashboardLogisticaView, { data: logisticaDashboard, loading: loading, error: error })) : loading ? (_jsx("div", { className: "flex items-center justify-center h-64", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-[#2575D1] rounded-full animate-spin" }) })) : error ? (_jsx(Card, { children: _jsxs(CardHeader, { children: [_jsx(CardTitle, { className: "text-base text-destructive", children: t('painel.dashboard.loadErrorTitle') }), _jsx(CardDescription, { children: error })] }) })) : (_jsxs(_Fragment, { children: [_jsx("div", { className: "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5", children: KPI_META.map(({ key, icon, color, tint, ring, labelKey }) => (_jsx(VolumeKpiCard, { title: t(`painel.dashboard.kpis.${labelKey}`), value: formatLitersCard(dashboard.totals?.[key]), icon: icon, color: color, tint: tint, ring: ring }, key))) }), _jsx(ChartCard, { title: t('painel.dashboard.charts.monthly'), subtitle: t('painel.dashboard.charts.monthlyHint', { year: selectedYear }), children: !hasMonthlyData ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-16", children: t('painel.dashboard.emptyYear') })) : (_jsx(ResponsiveContainer, { width: "100%", height: 340, children: _jsxs(BarChart, { data: dashboard.monthly, barGap: 3, barCategoryGap: "22%", margin: { top: 8, right: 8, left: 0, bottom: 0 }, children: [_jsx(CartesianGrid, { vertical: false, strokeDasharray: "4 6", stroke: "hsl(var(--border))", strokeOpacity: 0.7 }), _jsx(XAxis, { dataKey: "monthLabel", axisLine: false, tickLine: false, tick: { fontSize: 11, fill: '#94a3b8', fontWeight: 500 }, dy: 6 }), _jsx(YAxis, { axisLine: false, tickLine: false, width: 48, tick: { fontSize: 11, fill: '#94a3b8' }, tickFormatter: formatAxisVolume }), _jsx(Tooltip, { cursor: { fill: 'rgba(148, 163, 184, 0.08)', radius: 8 }, content: _jsx(ChartTooltip, { t: t, labelFormatter: (label) => label }) }), _jsx(Legend, { content: (props) => renderLegend(props, t) }), ['total', 'convencional', 'industrializado', 'filtrado'].map((key) => (_jsx(Bar, { dataKey: key, name: key, fill: SERIES_COLORS[key], radius: [5, 5, 2, 2], maxBarSize: 28 }, key)))] }) })) }), _jsx(ChartCard, { title: t('painel.dashboard.charts.daily'), subtitle: t('painel.dashboard.charts.dailyHint', {
                            month: t(`painel.dashboard.months.${MONTH_KEYS[selectedMonth]}`),
                            year: selectedYear,
                        }), children: !hasDailyData ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-16", children: t('painel.dashboard.emptyPeriod') })) : (_jsx(ResponsiveContainer, { width: "100%", height: 300, children: _jsxs(AreaChart, { data: dashboard.daily, margin: { top: 12, right: 12, left: 0, bottom: 0 }, children: [_jsx("defs", { children: _jsxs("linearGradient", { id: "dailyVolumeFill", x1: "0", y1: "0", x2: "0", y2: "1", children: [_jsx("stop", { offset: "0%", stopColor: COLORS.total, stopOpacity: 0.28 }), _jsx("stop", { offset: "55%", stopColor: COLORS.total, stopOpacity: 0.08 }), _jsx("stop", { offset: "100%", stopColor: COLORS.total, stopOpacity: 0 })] }) }), _jsx(CartesianGrid, { vertical: false, strokeDasharray: "4 6", stroke: "hsl(var(--border))", strokeOpacity: 0.7 }), _jsx(XAxis, { dataKey: "dayLabel", axisLine: false, tickLine: false, interval: dailyTickInterval, tick: { fontSize: 11, fill: '#94a3b8', fontWeight: 500 }, dy: 6 }), _jsx(YAxis, { axisLine: false, tickLine: false, width: 48, tick: { fontSize: 11, fill: '#94a3b8' }, tickFormatter: formatAxisVolume }), _jsx(Tooltip, { cursor: {
                                            stroke: 'rgba(148, 163, 184, 0.45)',
                                            strokeWidth: 1,
                                            strokeDasharray: '4 4',
                                        }, content: _jsx(ChartTooltip, { t: t, labelFormatter: (label) => t('painel.dashboard.charts.dailyDayLabel', { day: label }) }) }), _jsx(Area, { type: "monotone", dataKey: "volume", name: "total", stroke: COLORS.total, strokeWidth: 2.5, fill: "url(#dailyVolumeFill)", dot: false, activeDot: {
                                            r: 5,
                                            strokeWidth: 2,
                                            stroke: '#fff',
                                            fill: COLORS.total,
                                        } })] }) })) }), _jsxs("div", { className: "grid grid-cols-1 lg:grid-cols-2 gap-3.5 pb-2", children: [_jsx(ChartCard, { title: t('painel.dashboard.charts.distribution'), children: !hasPeriodData ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-16", children: t('painel.dashboard.emptyPeriod') })) : (_jsxs("div", { className: "grid grid-cols-1 md:grid-cols-[1.05fr_0.95fr] gap-5 items-center", children: [_jsxs("div", { className: "relative h-[280px]", children: [_jsx(ResponsiveContainer, { width: "100%", height: "100%", children: _jsxs(PieChart, { children: [_jsx(Pie, { data: pieData, dataKey: "volume", nameKey: "name", cx: "50%", cy: "50%", innerRadius: 74, outerRadius: 108, paddingAngle: 3, stroke: "hsl(var(--card))", strokeWidth: 3, children: pieData.map((entry) => (_jsx(Cell, { fill: entry.fill, style: { filter: 'drop-shadow(0 1px 1px rgba(15,23,42,0.08))' } }, entry.key))) }), _jsx(Tooltip, { content: ({ active, payload }) => {
                                                                    if (!active || !payload?.length)
                                                                        return null;
                                                                    const item = payload[0]?.payload;
                                                                    if (!item)
                                                                        return null;
                                                                    return (_jsxs("div", { className: "rounded-xl border border-border/70 bg-card/95 backdrop-blur-sm px-3.5 py-2.5 shadow-lg", children: [_jsxs("div", { className: "flex items-center gap-2 mb-1", children: [_jsx("span", { className: "h-2 w-2 rounded-full", style: { background: item.fill } }), _jsx("span", { className: "text-xs font-semibold", children: t(`painel.dashboard.series.${item.key}`) })] }), _jsx("p", { className: "text-sm font-bold tabular-nums", children: formatLitersCard(item.volume) }), _jsxs("p", { className: "text-[11px] text-muted-foreground tabular-nums", children: [formatPercent(item.percent), "%"] })] }));
                                                                } })] }) }), _jsxs("div", { className: "absolute inset-0 flex flex-col items-center justify-center pointer-events-none", children: [_jsx("span", { className: "text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground", children: t('painel.dashboard.totalCenter') }), _jsx("span", { className: "text-base font-bold tabular-nums tracking-tight mt-0.5", children: formatLitersCard(dashboard.totals?.total) })] })] }), _jsx("div", { className: "space-y-2.5", children: (dashboard.distribution || []).map((item) => {
                                                const color = item.key === 'industrializado'
                                                    ? COLORS.industrializado
                                                    : item.key === 'filtrado'
                                                        ? COLORS.filtrado
                                                        : COLORS.convencional;
                                                return (_jsxs("div", { className: "rounded-xl border border-border/70 bg-muted/25 px-3 py-2.5", children: [_jsxs("div", { className: "flex items-center justify-between gap-3", children: [_jsxs("div", { className: "flex items-center gap-2 min-w-0", children: [_jsx("span", { className: "h-2.5 w-2.5 rounded-full shrink-0", style: { background: color } }), _jsx("span", { className: "text-sm font-medium truncate", children: t(`painel.dashboard.series.${item.key}`) })] }), _jsxs("span", { className: "text-[11px] font-semibold tabular-nums text-muted-foreground shrink-0", children: [formatPercent(item.percent), "%"] })] }), _jsx("div", { className: "mt-2 h-1.5 rounded-full bg-border/60 overflow-hidden", children: _jsx("div", { className: "h-full rounded-full transition-all", style: {
                                                                    width: `${Math.min(100, Math.max(0, item.percent || 0))}%`,
                                                                    background: color,
                                                                } }) }), _jsx("p", { className: "mt-1.5 text-sm font-semibold tabular-nums tracking-tight", children: formatLitersCard(item.volume) })] }, item.key));
                                            }) })] })) }), _jsx(ChartCard, { title: t('painel.dashboard.charts.operators'), action: _jsx("div", { className: "h-8 w-8 rounded-lg bg-muted/50 flex items-center justify-center", children: _jsx(BarChart3, { className: "w-4 h-4 text-muted-foreground" }) }), children: !hasPeriodData || operatorChartData.length === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-16", children: t('painel.dashboard.emptyOperators') })) : (_jsx(ResponsiveContainer, { width: "100%", height: operatorChartHeight, children: _jsxs(BarChart, { data: operatorChartData, layout: "vertical", margin: { top: 4, left: 4, right: 56, bottom: 4 }, barCategoryGap: "28%", children: [_jsx(CartesianGrid, { horizontal: false, strokeDasharray: "4 6", stroke: "hsl(var(--border))", strokeOpacity: 0.7 }), _jsx(XAxis, { type: "number", axisLine: false, tickLine: false, tick: { fontSize: 11, fill: '#94a3b8' }, tickFormatter: formatAxisVolume }), _jsx(YAxis, { type: "category", dataKey: "label", width: 118, axisLine: false, tickLine: false, tick: { fontSize: 12, fill: '#64748b', fontWeight: 500 } }), _jsx(Tooltip, { cursor: { fill: 'rgba(148, 163, 184, 0.08)' }, content: _jsx(ChartTooltip, { t: t, labelFormatter: (_label, payload) => payload?.[0]?.payload?.name || '' }) }), _jsx(Bar, { dataKey: "volume", name: "total", fill: COLORS.total, radius: [0, 8, 8, 0], barSize: 18, background: { fill: 'rgba(148, 163, 184, 0.08)', radius: 8 }, children: _jsx(LabelList, { dataKey: "volume", position: "right", formatter: (v) => formatNum(v || 0, 0), style: {
                                                        fill: '#64748b',
                                                        fontSize: 11,
                                                        fontWeight: 600,
                                                    } }) })] }) })) })] })] }))] }));
}
