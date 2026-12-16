import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Pencil, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { fmtNumber } from '@/i18n/formatters';
function InfoRow({ label, value }) {
    return (_jsxs("div", { className: "flex items-center justify-between border-b border-border pb-2 last:border-0 last:pb-0 gap-4", children: [_jsx("span", { className: "text-muted-foreground shrink-0", children: label }), _jsx("span", { className: "font-medium text-right break-words", children: value })] }));
}
export default function TankViewDialog({ tank, open, onOpenChange, onEdit, onDelete, fmt, }) {
    const { t, i18n } = useTranslation();
    const na = t('common.notAvailable');
    const format = fmt || ((n) => fmtNumber(n || 0, { minimumFractionDigits: 0, maximumFractionDigits: 0 }, i18n.language));
    const formatVol = (n) => fmtNumber(n || 0, { minimumFractionDigits: 0, maximumFractionDigits: 3 }, i18n.language);
    const capacity = tank?.capacity || 26000;
    const volume = tank?.current_volume || 0;
    const fillPercent = Math.min(100, (volume / capacity) * 100);
    const products = (tank?.computed_products || []).filter(Boolean);
    const productLabel = products.length > 0
        ? products.join(', ')
        : (tank?.latest_product || na);
    const origins = Array.isArray(tank?.balance_origins) ? tank.balance_origins : [];
    const source = tank?.balance_source;
    const originsTitle = source === 'stock'
        ? t('containers.tankagePage.viewDialog.originsStock')
        : source === 'production'
            ? t('containers.tankagePage.viewDialog.originsProduction')
            : t('containers.tankagePage.viewDialog.origins');
    return (_jsx(Dialog, { open: open, onOpenChange: onOpenChange, children: _jsxs(DialogContent, { className: "max-w-md max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: t('containers.tankagePage.viewDialog.title') }) }), tank && (_jsxs("div", { className: "space-y-5", children: [_jsxs("div", { className: "p-4 rounded-lg bg-blue-50 dark:bg-blue-950/30", children: [_jsx("p", { className: "text-xs font-semibold text-muted-foreground uppercase tracking-wide", children: t('containers.tankagePage.table.tank') }), _jsx("p", { className: "text-xl font-bold mt-0.5", style: { color: '#2575D1' }, children: tank.name || na })] }), _jsxs("div", { children: [_jsxs("div", { className: "flex items-center gap-2 mb-3", children: [_jsx("div", { className: "w-1 h-4 rounded", style: { background: '#2575D1' } }), _jsx("h4", { className: "text-xs font-bold text-muted-foreground uppercase tracking-wide", children: t('containers.tankagePage.viewDialog.details') })] }), _jsxs("div", { className: "grid gap-y-3 text-sm bg-muted/50 rounded-lg p-4", children: [_jsx(InfoRow, { label: t('containers.fields.client'), value: tank.client || na }), _jsx(InfoRow, { label: t('containers.tankagePage.table.products'), value: productLabel }), _jsx(InfoRow, { label: t('quality.fields.lot'), value: tank.computed_lot || na }), _jsx(InfoRow, { label: t('containers.tankagePage.table.currentVolume'), value: `${format(volume)} L` }), _jsx(InfoRow, { label: t('containers.tankagePage.table.capacity'), value: `${format(capacity)} L` }), _jsx(InfoRow, { label: t('containers.tankagePage.table.occupancy'), value: `${fillPercent.toFixed(1)}%` })] })] }), _jsxs("div", { children: [_jsxs("div", { className: "flex items-center gap-2 mb-3", children: [_jsx("div", { className: "w-1 h-4 rounded", style: { background: '#2575D1' } }), _jsx("h4", { className: "text-xs font-bold text-muted-foreground uppercase tracking-wide", children: originsTitle })] }), origins.length === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground px-1", children: t('containers.tankagePage.viewDialog.noOrigins') })) : (_jsxs("div", { className: "rounded-lg border divide-y bg-card", children: [origins.map((origin, idx) => (_jsxs("div", { className: "flex items-start justify-between gap-3 px-3 py-2.5 text-sm", children: [_jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "font-semibold text-foreground truncate", children: origin.type === 'stock'
                                                                ? t('containers.tankagePage.viewDialog.originStockRow', {
                                                                    id: origin.entry_id || origin.label || na,
                                                                })
                                                                : t('containers.tankagePage.viewDialog.originProductionRow', {
                                                                    op: origin.op_number || origin.label || na,
                                                                }) }), _jsx("p", { className: "text-xs text-muted-foreground mt-0.5 truncate", children: [origin.product, origin.lot].filter(Boolean).join(' · ') || na })] }), _jsxs("span", { className: "font-semibold tabular-nums shrink-0", children: [formatVol(origin.volume), " L"] })] }, `${origin.type}-${origin.entry_id || origin.op_number || origin.label}-${idx}`))), _jsxs("div", { className: "flex items-center justify-between gap-3 px-3 py-2.5 text-sm bg-muted/40", children: [_jsx("span", { className: "font-medium text-muted-foreground", children: t('containers.tankagePage.viewDialog.originsTotal') }), _jsxs("span", { className: "font-bold tabular-nums", children: [formatVol(origins.reduce((s, o) => s + (Number(o.volume) || 0), 0)), " L"] })] })] }))] })] })), _jsxs("div", { className: "flex items-center justify-between gap-2 mt-4 pt-4 border-t", children: [_jsxs("div", { className: "flex items-center gap-1", children: [tank && onEdit && (_jsxs(Button, { variant: "outline", size: "sm", onClick: () => onEdit(tank), className: "gap-1.5", children: [_jsx(Pencil, { className: "w-3.5 h-3.5" }), " ", t('buttons.edit')] })), tank && onDelete && (_jsxs(Button, { variant: "outline", size: "sm", onClick: () => onDelete(tank), className: "gap-1.5 text-red-600 hover:text-red-700", children: [_jsx(Trash2, { className: "w-3.5 h-3.5" }), " ", t('buttons.delete')] }))] }), _jsx(Button, { variant: "outline", onClick: () => onOpenChange(false), children: t('buttons.close') })] })] }) }));
}
