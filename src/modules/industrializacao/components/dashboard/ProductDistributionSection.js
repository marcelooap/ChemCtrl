import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React from 'react';
import { useTranslation } from 'react-i18next';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts';
import { fmtNumber, fmtCurrency } from '@/i18n/formatters';
const COLORS = ['#2563eb', '#00875a', '#f59e0b', '#7c3aed', '#0891b2', '#dc2626', '#6b7280', '#ec4899', '#14b8a6', '#f97316'];
export default function ProductDistributionSection({ title, items, total, emptyMessage }) {
    const { t, i18n } = useTranslation();
    const fmtVol = (n) => fmtNumber(n || 0, { minimumFractionDigits: 0, maximumFractionDigits: 0 }, i18n.language);
    const fmtMoney = (n) => fmtCurrency(n || 0, 'BRL', i18n.language);
    const chartData = items.map((item, i) => ({
        name: item.product,
        value: item.volume,
        percent: item.percent,
        fill: COLORS[i % COLORS.length],
    }));
    const totalRevenue = items.reduce((s, item) => s + (item.revenue || 0), 0);
    const totalPercent = items.reduce((s, item) => s + (item.percent || 0), 0);
    const totalFormatted = `${fmtVol(total)} L`;
    return (_jsxs("div", { className: "bg-card rounded-xl border border-border p-5", children: [_jsx("h3", { className: "text-sm font-semibold mb-4", children: title }), items.length === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-12", children: emptyMessage })) : (_jsxs("div", { className: "grid grid-cols-1 lg:grid-cols-2 gap-6 items-center", children: [_jsxs("div", { className: "relative h-[280px]", children: [_jsx(ResponsiveContainer, { width: "100%", height: "100%", children: _jsxs(PieChart, { children: [_jsx(Pie, { data: chartData, dataKey: "value", nameKey: "name", cx: "50%", cy: "50%", innerRadius: 70, outerRadius: 105, paddingAngle: 2, children: chartData.map((entry) => (_jsx(Cell, { fill: entry.fill }, entry.name))) }), _jsx(Tooltip, { formatter: (value, name, props) => [
                                                `${fmtVol(value)} L (${props.payload.percent.toFixed(1)}%)`,
                                                name,
                                            ] })] }) }), _jsxs("div", { className: "absolute inset-0 flex flex-col items-center justify-center pointer-events-none", children: [_jsx("span", { className: "text-xs text-muted-foreground", children: t('dashboard.charts.totalLabel') }), _jsx("span", { className: "text-sm font-bold", children: totalFormatted })] })] }), _jsx("div", { className: "overflow-x-auto", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "border-b border-border text-xs text-muted-foreground uppercase", children: [_jsx("th", { className: "text-left py-2 pr-4", children: t('dashboard.charts.productColumn') }), _jsx("th", { className: "text-right py-2 pr-4", children: t('dashboard.charts.volumeColumn') }), _jsx("th", { className: "text-right py-2 pr-4", children: t('dashboard.charts.revenueColumn') }), _jsx("th", { className: "text-right py-2", children: t('dashboard.charts.percentColumn') })] }) }), _jsx("tbody", { children: items.map((item, i) => (_jsxs("tr", { className: "border-b border-border/50", children: [_jsxs("td", { className: "py-2 pr-4 flex items-center gap-2", children: [_jsx("span", { className: "w-2.5 h-2.5 rounded-full shrink-0", style: { background: COLORS[i % COLORS.length] } }), _jsx("span", { className: "font-medium truncate max-w-[140px]", title: item.product, children: item.product })] }), _jsxs("td", { className: "py-2 pr-4 text-right text-muted-foreground whitespace-nowrap", children: [fmtVol(item.volume), " L"] }), _jsx("td", { className: "py-2 pr-4 text-right text-muted-foreground whitespace-nowrap", children: fmtMoney(item.revenue) }), _jsxs("td", { className: "py-2 text-right font-medium whitespace-nowrap", children: [item.percent.toFixed(1), "%"] })] }, item.product))) }), _jsx("tfoot", { children: _jsxs("tr", { className: "border-t border-border", children: [_jsx("td", { className: "pt-3 pr-4 font-semibold", children: t('dashboard.charts.totalLabel') }), _jsxs("td", { className: "pt-3 pr-4 text-right font-semibold whitespace-nowrap", children: [fmtVol(total), " L"] }), _jsx("td", { className: "pt-3 pr-4 text-right font-semibold whitespace-nowrap", children: fmtMoney(totalRevenue) }), _jsxs("td", { className: "pt-3 text-right font-semibold whitespace-nowrap", children: [totalPercent.toFixed(1), "%"] })] }) })] }) })] }))] }));
}
