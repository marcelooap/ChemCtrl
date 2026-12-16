import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { Box, FileText } from 'lucide-react';
import { generateStockPDF } from '@industrializacao/lib/pdfReports.js';
import { fiscalQtyOf } from '@industrializacao/lib/productionViewUtils';
import { fmtDate, fmtDateTime, fmtNumber } from '@/i18n/formatters';
import { translateStockDestination } from '@/i18n/domainMaps';
import LotBlockHistorySection from '@shared/components/estoque/LotBlockHistorySection';
import LotBlockedIndicator from '@shared/components/estoque/LotBlockedIndicator';
const DEST_COLORS = {
    'Perda em Processo': 'bg-red-100 text-red-700',
    'Retorno de MP Não Aplicada': 'bg-yellow-100 text-yellow-700',
};
export default function RawMaterialViewDialog({ item, open, onOpenChange, readOnly = false }) {
    const { t, i18n } = useTranslation();
    const [consumption, setConsumption] = useState([]);
    const [loadingConsumption, setLoadingConsumption] = useState(false);
    const [movements, setMovements] = useState([]);
    const [loadingMovements, setLoadingMovements] = useState(false);
    useEffect(() => {
        if (!item || !open)
            return;
        let cancelled = false;
        const itemId = item.id;
        setLoadingConsumption(true);
        setConsumption([]);
        base44.entities.Production.list('-created_date', 500)
            .then(allProductions => {
            if (cancelled)
                return;
            const used = [];
            const prods = Array.isArray(allProductions) ? allProductions : [];
            prods.forEach(prod => {
                if (prod.status === 'Cancelado')
                    return;
                let rmu = prod.raw_materials_used || [];
                if (typeof rmu === 'string') {
                    try {
                        rmu = JSON.parse(rmu);
                    }
                    catch {
                        rmu = [];
                    }
                }
                if (!Array.isArray(rmu))
                    rmu = [];
                rmu.forEach(mp => {
                    if (mp.stock_id === itemId) {
                        used.push({
                            op_number: prod.op_number,
                            product: prod.product,
                            date: prod.date,
                            // Converte pela unidade atual da nota (qty_operational em kg é a fonte da verdade).
                            qty_fiscal: fiscalQtyOf(mp, [item]),
                            qty_operational: mp.qty_operational,
                        });
                    }
                });
            });
            setConsumption(used);
        })
            .catch(() => { if (!cancelled)
            setConsumption([]); })
            .finally(() => { if (!cancelled)
            setLoadingConsumption(false); });
        setLoadingMovements(true);
        setMovements([]);
        base44.entities.StockMovement.filter({ stock_id: itemId }, '-movement_date', 200)
            .then(data => { if (!cancelled)
            setMovements(Array.isArray(data) ? data : []); })
            .catch(() => { if (!cancelled)
            setMovements([]); })
            .finally(() => { if (!cancelled)
            setLoadingMovements(false); });
        return () => { cancelled = true; };
    }, [item?.id, open]);
    const fmt = (n) => fmtNumber(n, { minimumFractionDigits: 0, maximumFractionDigits: 3 }, i18n.language);
    const fmtVol = (n) => fmtNumber(Math.round(parseFloat(n) || 0), { maximumFractionDigits: 0 }, i18n.language);
    const tankEntries = useMemo(() => {
        if (!item)
            return [];
        let entries = item.tank_entries;
        if (typeof entries === 'string') {
            try {
                entries = JSON.parse(entries);
            }
            catch {
                entries = [];
            }
        }
        if (!Array.isArray(entries))
            entries = [];
        if (entries.length === 0 && item.tank_name) {
            entries = [{ tank_name: item.tank_name, volume: item.tank_volume, mass: item.tank_mass }];
        }
        return entries.filter((e) => (e?.tank_name || '').trim());
    }, [item]);
    return (_jsx(Dialog, { open: open, onOpenChange: onOpenChange, children: _jsxs(DialogContent, { className: "max-w-2xl max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsxs(DialogTitle, { className: "flex items-center gap-2 text-sm", children: [_jsx(Box, { className: "w-4 h-4 text-muted-foreground" }), _jsx("span", { style: { color: '#2563eb' }, children: item?.entry_id }), ' · ', _jsx("span", { className: "font-bold", children: item?.mp_code }), ' – ', item?.mp_name] }) }), item && (_jsxs("div", { children: [_jsxs("div", { className: "grid grid-cols-3 gap-4 text-sm mb-5", children: [_jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.viewDialog.regId') }), _jsx("p", { className: "font-medium", style: { color: '#2563eb' }, children: item.entry_id })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.viewDialog.entryDate') }), _jsx("p", { className: "font-medium", children: fmtDate(item.entry_date, undefined, i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.code') }), _jsx("p", { className: "font-bold", children: item.mp_code })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.name') }), _jsx("p", { className: "font-medium", children: item.mp_name })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.client') }), _jsx("p", { className: "font-medium", children: item.client || '—' })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.lot') }), _jsxs("p", { className: "font-medium inline-flex items-center gap-1.5", children: [item.lot || '—', item.bloqueado ? _jsx(LotBlockedIndicator, {}) : null] })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.form.invoice') }), _jsx("p", { className: "font-medium", children: item.nota_fiscal || '—' })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.form.supplier') }), _jsx("p", { className: "font-medium", children: item.supplier || '—' })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.viewDialog.manufactureDate') }), _jsx("p", { className: "font-medium", children: fmtDate(item.manufacture_date, undefined, i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.viewDialog.expiryDate') }), _jsx("p", { className: "font-medium", children: fmtDate(item.expiry_date, undefined, i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.unit') }), _jsx("p", { className: "font-medium", children: item.unit })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.form.initialStock') }), _jsxs("p", { className: "font-bold", children: [fmt(item.initial_stock), " ", item.unit] })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.form.currentBalance') }), _jsxs("p", { className: "font-bold", style: { color: '#2563eb' }, children: [fmt(item.current_stock), " ", item.unit] })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.viewDialog.unitPrice') }), _jsx("p", { className: "font-medium", children: (item.unit_price || 0).toFixed(4) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.viewDialog.packagingType') }), _jsx("p", { className: "font-medium", children: item.packaging_type || '—' })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.viewDialog.packagingCapacity') }), _jsxs("p", { className: "font-medium", children: [fmt(item.packaging_capacity), " kg"] })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.viewDialog.packagingQuantity') }), _jsx("p", { className: "font-medium", children: fmt(item.packaging_quantity) })] })] }), _jsxs("div", { className: "mb-5", children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.form.observations') }), _jsx("p", { className: "font-medium text-sm whitespace-pre-wrap", children: item.observations?.trim() || '—' })] }), tankEntries.length > 0 && (_jsxs("div", { className: "mb-5", children: [_jsx("h4", { className: "text-sm font-bold mb-2 text-foreground", children: t('rawMaterialStock.viewDialog.tanksSection') }), _jsxs("table", { className: "w-full text-sm border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-xs font-semibold text-muted-foreground bg-muted/50", children: [_jsx("th", { className: "px-3 py-2 text-left", children: t('rawMaterialStock.viewDialog.tank') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('rawMaterialStock.viewDialog.tankVolume') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('rawMaterialStock.viewDialog.tankMass') })] }) }), _jsxs("tbody", { children: [tankEntries.map((te, i) => (_jsxs("tr", { className: "border-t", children: [_jsx("td", { className: "px-3 py-2 font-medium", style: { color: '#2563eb' }, children: te.tank_name }), _jsxs("td", { className: "px-3 py-2 text-right", children: [fmtVol(te.volume), " L"] }), _jsxs("td", { className: "px-3 py-2 text-right", children: [fmt(parseFloat(te.mass) || 0), " kg"] })] }, i))), tankEntries.length > 1 && (_jsxs("tr", { className: "border-t-2 bg-muted/50 font-bold", children: [_jsx("td", { className: "px-3 py-2", style: { color: '#2563eb' }, children: t('rawMaterialStock.viewDialog.tanksTotal') }), _jsxs("td", { className: "px-3 py-2 text-right", style: { color: '#2563eb' }, children: [fmtVol(tankEntries.reduce((s, te) => s + (parseFloat(te.volume) || 0), 0)), " L"] }), _jsxs("td", { className: "px-3 py-2 text-right", style: { color: '#2563eb' }, children: [fmt(tankEntries.reduce((s, te) => s + (parseFloat(te.mass) || 0), 0)), " kg"] })] }))] })] })] })), _jsx("h4", { className: "text-sm font-bold mb-2 text-foreground", children: t('rawMaterialStock.viewDialog.opsSection') }), loadingConsumption ? (_jsx("div", { className: "flex items-center justify-center h-16", children: _jsx("div", { className: "w-5 h-5 border-2 border-border border-t-[#2575D1] rounded-full animate-spin" }) })) : consumption.length === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-4", children: t('rawMaterialStock.viewDialog.noOps') })) : (_jsxs("table", { className: "w-full text-sm border rounded-lg overflow-hidden mb-5", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-xs font-semibold text-muted-foreground bg-muted/50", children: [_jsx("th", { className: "px-3 py-2 text-left", children: t('production.opNumber') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('common.product') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('common.date') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('rawMaterialStock.viewDialog.fiscalQty') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('rawMaterialStock.viewDialog.operationalQtyKg') })] }) }), _jsxs("tbody", { children: [consumption.map((c, i) => (_jsxs("tr", { className: "border-t", children: [_jsx("td", { className: "px-3 py-2 font-medium", style: { color: '#2563eb' }, children: c.op_number }), _jsx("td", { className: "px-3 py-2", children: c.product }), _jsx("td", { className: "px-3 py-2", children: fmtDate(c.date, undefined, i18n.language) }), _jsxs("td", { className: "px-3 py-2 text-right", children: [fmt(c.qty_fiscal), " ", item.unit] }), _jsxs("td", { className: "px-3 py-2 text-right", children: [fmt(c.qty_operational), " kg"] })] }, i))), _jsxs("tr", { className: "border-t-2 bg-muted/50 font-bold", children: [_jsx("td", { colSpan: 3, className: "px-3 py-2", style: { color: '#2563eb' }, children: t('rawMaterialStock.viewDialog.totalConsumed') }), _jsxs("td", { className: "px-3 py-2 text-right", style: { color: '#2563eb' }, children: [fmt(consumption.reduce((s, c) => s + (c.qty_fiscal || 0), 0)), " ", item.unit] }), _jsxs("td", { className: "px-3 py-2 text-right", style: { color: '#2563eb' }, children: [fmt(consumption.reduce((s, c) => s + (c.qty_operational || 0), 0)), " kg"] })] })] })] })), _jsx("h4", { className: "text-sm font-bold mb-2 text-foreground", children: t('rawMaterialStock.viewDialog.movementsSection') }), loadingMovements ? (_jsx("div", { className: "flex items-center justify-center h-12", children: _jsx("div", { className: "w-5 h-5 border-2 border-border border-t-[#2575D1] rounded-full animate-spin" }) })) : movements.length === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-3 border rounded-lg", children: t('rawMaterialStock.viewDialog.noMovements') })) : (_jsxs("table", { className: "w-full text-sm border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-xs font-semibold text-muted-foreground bg-muted/50", children: [_jsx("th", { className: "px-3 py-2 text-left", children: t('common.date') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('rawMaterialStock.movementDialog.destination') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('common.quantity') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('rawMaterialStock.movementDialog.balanceLabel') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('common.total') })] }) }), _jsxs("tbody", { children: [movements.map((m, i) => (_jsxs("tr", { className: "border-t", children: [_jsx("td", { className: "px-3 py-2 whitespace-nowrap text-xs", children: fmtDateTime(m.movement_date, undefined, i18n.language) }), _jsx("td", { className: "px-3 py-2", children: _jsx("span", { className: `text-xs font-semibold px-2 py-0.5 rounded-full ${DEST_COLORS[m.destination] || 'bg-muted text-foreground'}`, children: translateStockDestination(m.destination) }) }), _jsxs("td", { className: "px-3 py-2 text-right font-semibold text-red-600 whitespace-nowrap", children: ["-", fmt(m.quantity), " ", m.unit] }), _jsxs("td", { className: "px-3 py-2 text-right text-xs", children: [fmt(m.balance_before), " ", m.unit] }), _jsxs("td", { className: "px-3 py-2 text-right font-semibold text-blue-700 text-xs", children: [fmt(m.balance_after), " ", m.unit] })] }, i))), _jsxs("tr", { className: "border-t-2 bg-muted/50 font-bold", children: [_jsx("td", { colSpan: 2, className: "px-3 py-2 text-red-600", children: t('rawMaterialStock.viewDialog.totalMoved') }), _jsxs("td", { className: "px-3 py-2 text-right text-red-600", children: ["-", fmt(movements.reduce((s, m) => s + (m.quantity || 0), 0)), " ", item.unit] }), _jsx("td", { colSpan: 2 })] })] })] })), _jsx(LotBlockHistorySection, { estoqueProdutosId: item.estoque_produtos_id, bloqueado: !!item.bloqueado, open: open })] })), _jsxs("div", { className: "flex justify-between mt-4", children: [!readOnly && item && (_jsxs(Button, { variant: "outline", onClick: () => generateStockPDF(item, consumption, movements), className: "gap-2", children: [_jsx(FileText, { className: "w-4 h-4" }), " ", t('buttons.generatePdf')] })), _jsx(Button, { variant: "outline", onClick: () => onOpenChange(false), children: t('buttons.close') })] })] }) }));
}
