import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useMemo, useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { base44 } from '@industrializacao/api/base44Client';
import { callRPC } from '@industrializacao/api/rpcClient';
import { useRealtimeEntity } from '@industrializacao/hooks/useRealtimeEntity';
import { useOutletContext } from 'react-router-dom';
import { BarChart3, DollarSign, Trophy, Scale } from 'lucide-react';
import moment from 'moment';
import { fmtDate, fmtNumber, fmtCurrency } from '@/i18n/formatters';
import { calcPriceWithoutTax } from '@industrializacao/lib/recipePricing';
import { ComposedChart, Bar, Line, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, } from 'recharts';
import ExecutiveKpiCard from '@industrializacao/components/dashboard/ExecutiveKpiCard';
import ProductDistributionSection from '@industrializacao/components/dashboard/ProductDistributionSection';
import ClientVolumeRevenueChart from '@industrializacao/components/dashboard/ClientVolumeRevenueChart';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { computeExecutiveKpis, buildMonthlySeries, buildProductDistribution, buildClientVolumeRevenueSeries, buildProducoesFilterUrl, getFinishDate, } from '@industrializacao/lib/dashboardMetrics';
import { canAccessRoute } from '@industrializacao/lib/permissions';
const COLORS = {
    blue: '#2563eb',
    blueCurrent: '#1d4ed8',
    green: '#00875a',
    amber: '#f59e0b',
    purple: '#7c3aed',
    gray: '#9ca3af',
};
const MONTH_KEYS = [
    'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december',
];
function ChartCard({ title, children, className }) {
    return (_jsxs("div", { className: `bg-card rounded-xl border border-border p-5 ${className || ''}`, children: [_jsx("h3", { className: "text-sm font-semibold mb-4", children: title }), children] }));
}
export default function Dashboard() {
    const { t, i18n } = useTranslation();
    const navigate = useNavigate();
    const { user } = useOutletContext();
    const { data: productions, loading } = useRealtimeEntity('Production', () => base44.entities.Production.list('-created_date', 2000));
    const today = useMemo(() => moment(), []);
    const [selectedMonth, setSelectedMonth] = useState(today.month());
    const [selectedYear, setSelectedYear] = useState(today.year());
    const [rpcKpis, setRpcKpis] = useState(null);
    const referenceDate = useMemo(() => {
        const isCurrentPeriod = selectedMonth === today.month() && selectedYear === today.year();
        if (isCurrentPeriod)
            return today.clone().toDate();
        return moment({ year: selectedYear, month: selectedMonth, day: 15 }).toDate();
    }, [selectedMonth, selectedYear, today]);
    useEffect(() => {
        let cancelled = false;
        setRpcKpis(null);
        const from = moment({ year: selectedYear, month: selectedMonth, day: 1 }).startOf('month').toISOString();
        const to = moment({ year: selectedYear, month: selectedMonth, day: 1 }).endOf('month').toISOString();
        callRPC('dashboard_production_kpis', { p_from: from, p_to: to })
            .then((data) => {
            if (!cancelled)
                setRpcKpis(data && typeof data === 'object' ? data : null);
        })
            .catch(() => {
            if (!cancelled)
                setRpcKpis(null);
        });
        return () => { cancelled = true; };
    }, [selectedYear, selectedMonth]);
    const yearOptions = useMemo(() => {
        const years = new Set([today.year(), selectedYear]);
        for (let y = today.year(); y >= today.year() - 5; y -= 1)
            years.add(y);
        productions.forEach((p) => {
            const finishDate = getFinishDate(p);
            if (finishDate)
                years.add(moment(finishDate).year());
        });
        return Array.from(years).sort((a, b) => b - a);
    }, [productions, today, selectedYear]);
    const canNavigate = canAccessRoute(user, '/producoes');
    const fmtVol = (n) => fmtNumber(n || 0, { minimumFractionDigits: 0, maximumFractionDigits: 0 }, i18n.language);
    const kpis = useMemo(() => {
        const client = computeExecutiveKpis(productions, referenceDate);
        if (!rpcKpis)
            return client;
        const volume = Number(rpcKpis.volume) || 0;
        const byProduct = Array.isArray(rpcKpis.by_product) ? rpcKpis.by_product : [];
        const top = byProduct[0];
        return {
            ...client,
            volumeCurrent: volume,
            hasCurrentData: volume > 0 || Number(rpcKpis.finalizadas) > 0 || client.hasCurrentData,
            topProduct: top
                ? {
                    name: top.product || '—',
                    volume: Number(top.volume) || 0,
                    percent: volume > 0 ? ((Number(top.volume) || 0) / volume) * 100 : 0,
                }
                : client.topProduct,
        };
    }, [productions, referenceDate, rpcKpis]);
    const monthlyData = useMemo(() => buildMonthlySeries(productions, selectedYear, referenceDate, i18n.language), [productions, selectedYear, referenceDate, i18n.language]);
    const distribution = useMemo(() => buildProductDistribution(productions, referenceDate, {
        year: selectedYear,
        month: selectedMonth,
    }), [productions, referenceDate, selectedYear, selectedMonth]);
    const clientVolumeRevenue = useMemo(() => buildClientVolumeRevenueSeries(productions, {
        year: selectedYear,
        month: selectedMonth,
        referenceDate,
    }), [productions, selectedYear, selectedMonth, referenceDate]);
    const navigateToProducoes = (product) => {
        if (!canNavigate)
            return;
        navigate(buildProducoesFilterUrl({ product, referenceDate }));
    };
    const getComparison = (change) => (change == null ? null : change);
    if (loading) {
        return (_jsx("div", { className: "flex items-center justify-center h-64", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-[#2575D1] rounded-full animate-spin" }) }));
    }
    const isCurrentPeriod = selectedMonth === today.month() && selectedYear === today.year();
    const subtitleDate = isCurrentPeriod
        ? fmtDate(new Date(), { day: 'numeric', month: 'long', year: 'numeric' }, i18n.language)
        : fmtDate(referenceDate, { month: 'long', year: 'numeric' }, i18n.language);
    const hasMonthlyData = monthlyData.some((m) => m.volume > 0 || m.revenue > 0 || m.avgPricePerKg > 0);
    const emptyMessage = t('dashboard.empty');
    const fmtAvgPrice = (n) => fmtCurrency(n || 0, 'BRL', i18n.language, {
        minimumFractionDigits: 4,
        maximumFractionDigits: 4,
    });
    return (_jsxs("div", { className: "h-full min-h-0 overflow-y-auto", children: [_jsxs("div", { className: "mb-6 flex items-center justify-between gap-4 flex-wrap", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold", children: t('dashboard.title') }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('dashboard.subtitleProduction', { date: subtitleDate }) })] }), _jsxs("div", { className: "bg-card rounded-xl shadow-sm border border-border px-3 py-2 flex items-end gap-2 flex-wrap", children: [_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('dashboard.filters.month') }), _jsxs(Select, { value: String(selectedMonth), onValueChange: (v) => setSelectedMonth(Number(v)), children: [_jsx(SelectTrigger, { className: "h-8 text-xs mt-0.5 w-[140px]", children: _jsx(SelectValue, {}) }), _jsx(SelectContent, { children: MONTH_KEYS.map((key, index) => (_jsx(SelectItem, { value: String(index), className: "text-xs", children: t(`common.months.${key}`) }, key))) })] })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('dashboard.filters.year') }), _jsxs(Select, { value: String(selectedYear), onValueChange: (v) => setSelectedYear(Number(v)), children: [_jsx(SelectTrigger, { className: "h-8 text-xs mt-0.5 w-[100px]", children: _jsx(SelectValue, {}) }), _jsx(SelectContent, { children: yearOptions.map((year) => (_jsx(SelectItem, { value: String(year), className: "text-xs", children: year }, year))) })] })] })] })] }), _jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6", children: [_jsx(ExecutiveKpiCard, { title: t('dashboard.stats.volumeProducedMonth'), value: kpis.hasCurrentData ? `${fmtVol(kpis.volumeCurrent)} L` : '-', subtitle: t('dashboard.stats.massProduced', {
                            mass: fmtNumber(kpis.massCurrent || 0, { minimumFractionDigits: 0, maximumFractionDigits: 0 }, i18n.language),
                        }), comparison: kpis.hasCurrentData ? getComparison(kpis.volumeChange) : undefined, comparisonLabel: kpis.hasCurrentData && kpis.volumeChange != null ? t('dashboard.stats.vsPreviousMonth') : undefined, icon: BarChart3, color: COLORS.blue, clickable: canNavigate, onClick: () => navigateToProducoes() }), _jsx(ExecutiveKpiCard, { title: t('dashboard.stats.revenueMonth'), value: kpis.hasCurrentData ? fmtCurrency(kpis.revenueCurrent, 'BRL', i18n.language) : '-', subtitle: kpis.hasCurrentData
                            ? t('dashboard.stats.revenueWithoutTax', {
                                amount: fmtCurrency(calcPriceWithoutTax(kpis.revenueCurrent), 'BRL', i18n.language),
                            })
                            : undefined, comparison: kpis.hasCurrentData ? getComparison(kpis.revenueChange) : undefined, comparisonLabel: kpis.hasCurrentData && kpis.revenueChange != null ? t('dashboard.stats.vsPreviousMonth') : undefined, icon: DollarSign, color: COLORS.green, clickable: canNavigate, onClick: () => navigateToProducoes() }), _jsx(ExecutiveKpiCard, { title: t('dashboard.stats.topProduct'), value: kpis.topProduct ? kpis.topProduct.name : '-', subtitle: kpis.topProduct
                            ? `${fmtVol(kpis.topProduct.volume)} L · ${t('dashboard.stats.topProductShare', { percent: kpis.topProduct.percent.toFixed(1) })}`
                            : undefined, icon: Trophy, color: COLORS.amber, clickable: canNavigate && !!kpis.topProduct, onClick: () => kpis.topProduct && navigateToProducoes(kpis.topProduct.name) }), _jsx(ExecutiveKpiCard, { title: t('dashboard.stats.avgPricePerKg'), value: `${fmtCurrency(kpis.avgPriceCurrent, 'BRL', i18n.language, {
                            minimumFractionDigits: 4,
                            maximumFractionDigits: 4,
                        })}/${t('common.units.kg')}`, comparison: kpis.massCurrent > 0 ? getComparison(kpis.avgPriceChange) : undefined, comparisonLabel: kpis.massCurrent > 0 && kpis.avgPriceChange != null ? t('dashboard.stats.vsPreviousMonth') : undefined, icon: Scale, color: COLORS.purple, clickable: canNavigate, onClick: () => navigateToProducoes() })] }), _jsxs("div", { className: "grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6", children: [_jsx(ChartCard, { title: t('dashboard.charts.volumeByMonth'), children: !hasMonthlyData ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-16", children: emptyMessage })) : (_jsx(ResponsiveContainer, { width: "100%", height: 280, children: _jsxs(ComposedChart, { data: monthlyData, children: [_jsx(CartesianGrid, { strokeDasharray: "3 3", stroke: "hsl(var(--border))" }), _jsx(XAxis, { dataKey: "monthLabel", tick: { fontSize: 11 }, stroke: "#9ca3af" }), _jsx(YAxis, { tick: { fontSize: 11 }, stroke: "#9ca3af" }), _jsx(Tooltip, { formatter: (v) => [`${fmtVol(v)} L`, t('dashboard.charts.volumeLabel')] }), _jsx(Bar, { dataKey: "volume", name: t('dashboard.charts.volumeLabel'), radius: [4, 4, 0, 0], children: monthlyData.map((entry) => (_jsx(Cell, { fill: entry.isCurrent ? COLORS.blueCurrent : COLORS.blue }, entry.monthIndex))) }), _jsx(Line, { type: "monotone", dataKey: "volume", stroke: COLORS.gray, strokeWidth: 2, strokeDasharray: "5 5", dot: false, name: t('dashboard.charts.trendLabel') })] }) })) }), _jsx(ChartCard, { title: t('dashboard.charts.revenueByMonth'), children: !hasMonthlyData ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-16", children: emptyMessage })) : (_jsx(ResponsiveContainer, { width: "100%", height: 280, children: _jsxs(AreaChart, { data: monthlyData, children: [_jsx("defs", { children: _jsxs("linearGradient", { id: "revenueGradient", x1: "0", y1: "0", x2: "0", y2: "1", children: [_jsx("stop", { offset: "5%", stopColor: COLORS.purple, stopOpacity: 0.35 }), _jsx("stop", { offset: "95%", stopColor: COLORS.purple, stopOpacity: 0.02 })] }) }), _jsx(CartesianGrid, { strokeDasharray: "3 3", stroke: "hsl(var(--border))" }), _jsx(XAxis, { dataKey: "monthLabel", tick: { fontSize: 11 }, stroke: "#9ca3af" }), _jsx(YAxis, { tick: { fontSize: 11 }, stroke: "#9ca3af" }), _jsx(Tooltip, { formatter: (v) => [fmtCurrency(v, 'BRL', i18n.language), t('dashboard.charts.revenueLabel')] }), _jsx(Area, { type: "monotone", dataKey: "revenue", stroke: COLORS.purple, strokeWidth: 2.5, fill: "url(#revenueGradient)", dot: { r: 4, fill: COLORS.purple }, name: t('dashboard.charts.revenueLabel') })] }) })) })] }), _jsxs("div", { className: "grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6", children: [_jsx(ChartCard, { title: t('dashboard.charts.volumeRevenueByClient'), children: _jsx(ClientVolumeRevenueChart, { data: clientVolumeRevenue, user: user, emptyMessage: emptyMessage }) }), _jsx(ChartCard, { title: t('dashboard.charts.avgPricePerKgByMonth'), children: !hasMonthlyData ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-16", children: emptyMessage })) : (_jsx(ResponsiveContainer, { width: "100%", height: 300, children: _jsxs(AreaChart, { data: monthlyData, children: [_jsx("defs", { children: _jsxs("linearGradient", { id: "avgPriceGradient", x1: "0", y1: "0", x2: "0", y2: "1", children: [_jsx("stop", { offset: "5%", stopColor: COLORS.amber, stopOpacity: 0.35 }), _jsx("stop", { offset: "95%", stopColor: COLORS.amber, stopOpacity: 0.02 })] }) }), _jsx(CartesianGrid, { strokeDasharray: "3 3", stroke: "hsl(var(--border))" }), _jsx(XAxis, { dataKey: "monthLabel", tick: { fontSize: 11 }, stroke: "#9ca3af" }), _jsx(YAxis, { tick: { fontSize: 11 }, stroke: "#9ca3af", tickFormatter: (v) => fmtAvgPrice(v) }), _jsx(Tooltip, { formatter: (v) => [
                                            `${fmtAvgPrice(v)}/${t('common.units.kg')}`,
                                            t('dashboard.charts.avgPricePerKgLabel'),
                                        ] }), _jsx(Area, { type: "monotone", dataKey: "avgPricePerKg", stroke: COLORS.amber, strokeWidth: 2.5, fill: "url(#avgPriceGradient)", dot: { r: 4, fill: COLORS.amber }, name: t('dashboard.charts.avgPricePerKgLabel') })] }) })) })] }), _jsx(ProductDistributionSection, { title: t('dashboard.charts.productDistribution'), items: distribution.items, total: distribution.total, emptyMessage: emptyMessage }, `product-dist-${selectedYear}-${selectedMonth}`)] }));
}
