import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { FileDown, FileText } from 'lucide-react';
import { generateMovimentacaoPDF } from '@industrializacao/lib/pdfMovimentacao.js';
import { fmtDate, fmtDateTime, fmtNumber } from '@/i18n/formatters';
import { translateStockDestination } from '@/i18n/domainMaps';
const DEST_COLORS = {
    'Perda em Processo': 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
    'Retorno de MP Não Aplicada': 'bg-yellow-100 text-yellow-800 dark:bg-yellow-950/40 dark:text-yellow-300',
};
export default function MovimentacaoFiscalViewDialog({ movement, stock, open, onOpenChange }) {
    const { t, i18n } = useTranslation();
    const itemForPdf = useMemo(() => {
        if (!movement)
            return null;
        return {
            entry_id: stock?.entry_id || movement.entry_id || '',
            entry_date: stock?.entry_date || null,
            mp_code: stock?.mp_code || movement.mp_code || '',
            mp_name: stock?.mp_name || movement.mp_name || '',
            client: stock?.client || movement.client || '',
            lot: stock?.lot || movement.lot || '',
            supplier: stock?.supplier || '',
            unit: stock?.unit || movement.unit || '',
            manufacture_date: stock?.manufacture_date || null,
            expiry_date: stock?.expiry_date || null,
            packaging_type: stock?.packaging_type || '',
            packaging_capacity: stock?.packaging_capacity || 0,
            packaging_quantity: stock?.packaging_quantity || 0,
            initial_stock: stock?.initial_stock || 0,
            current_stock: stock?.current_stock || 0,
            unit_price: stock?.unit_price || 0,
        };
    }, [movement, stock]);
    if (!movement)
        return null;
    const unit = movement.unit || stock?.unit || '';
    const qty = fmtNumber(movement.quantity, { minimumFractionDigits: 0, maximumFractionDigits: 3 }, i18n.language);
    return (_jsx(Dialog, { open: open, onOpenChange: onOpenChange, children: _jsxs(DialogContent, { className: "max-w-lg max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsxs(DialogTitle, { className: "flex items-center gap-2 text-sm", children: [_jsx(FileText, { className: "w-4 h-4 text-muted-foreground" }), _jsx("span", { className: "text-primary", children: movement.entry_id || '—' }), _jsx("span", { className: "text-muted-foreground", children: "\u00B7" }), _jsx("span", { children: t('rawMaterialStock.fiscalView.title') })] }) }), _jsxs("div", { className: "space-y-5", children: [_jsxs("div", { className: "grid grid-cols-2 gap-4 text-sm", children: [_jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.table.reg') }), _jsx("p", { className: "font-medium text-primary", children: movement.entry_id || '—' })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.date') }), _jsx("p", { className: "font-medium", children: fmtDateTime(movement.movement_date, undefined, i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.table.code') }), _jsx("p", { className: "font-mono font-medium", children: movement.mp_code || '—' })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.fiscalTable.product') }), _jsx("p", { className: "font-medium", children: movement.mp_name || '—' })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.client') }), _jsx("p", { className: "font-medium", children: movement.client || '—' })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.lot') }), _jsx("p", { className: "font-mono font-medium", children: movement.lot || '—' })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.quantity') }), _jsxs("p", { className: "font-semibold text-red-600", children: ["-", qty, " ", unit] })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.fiscalTable.type') }), _jsx("span", { className: `inline-flex mt-0.5 text-xs font-semibold px-2 py-0.5 rounded-full ${DEST_COLORS[movement.destination] || 'bg-muted text-foreground'}`, children: translateStockDestination(movement.destination) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.fiscalTable.departureDate') }), _jsx("p", { className: "font-medium", children: movement.destination === 'Perda em Processo' || !movement.data_saida
                                                ? '—'
                                                : fmtDate(movement.data_saida, undefined, i18n.language) })] }), _jsxs("div", { children: [_jsxs("p", { className: "text-xs text-muted-foreground", children: [t('rawMaterialStock.movementDialog.balanceLabel'), " (", t('rawMaterialStock.fiscalView.before'), ")"] }), _jsxs("p", { className: "font-medium", children: [fmtNumber(movement.balance_before, undefined, i18n.language), " ", unit] })] }), _jsxs("div", { children: [_jsxs("p", { className: "text-xs text-muted-foreground", children: [t('rawMaterialStock.movementDialog.balanceLabel'), " (", t('rawMaterialStock.fiscalView.after'), ")"] }), _jsxs("p", { className: "font-medium text-blue-700 dark:text-blue-400", children: [fmtNumber(movement.balance_after, undefined, i18n.language), " ", unit] })] }), _jsxs("div", { className: "col-span-2", children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.operator') }), _jsx("p", { className: "font-medium", children: movement.operator || '—' })] }), _jsxs("div", { className: "col-span-2", children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('rawMaterialStock.form.observations') }), _jsx("p", { className: "font-medium text-sm whitespace-pre-wrap", children: movement.observations?.trim() || '—' })] })] }), _jsxs("div", { className: "flex justify-between gap-2 pt-1", children: [_jsxs(Button, { variant: "outline", className: "gap-2 text-blue-600 border-blue-200 hover:bg-blue-50 hover:text-blue-800", onClick: () => generateMovimentacaoPDF(itemForPdf, movement), children: [_jsx(FileDown, { className: "w-4 h-4" }), t('rawMaterialStock.fiscalView.downloadPdf')] }), _jsx(Button, { variant: "outline", onClick: () => onOpenChange(false), children: t('buttons.close') })] })] })] }) }));
}
