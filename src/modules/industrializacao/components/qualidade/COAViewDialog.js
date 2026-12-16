import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { fmtDate, fmtNumber } from '@/i18n/formatters';
import { addValidityDays } from '@industrializacao/lib/qualityValidity';
const QC_STATUS_KEYS = {
    Aprovado: 'quality.fields.approved',
    Reprovado: 'quality.fields.rejected',
    'Com Restrição': 'quality.resultStatus.withRestriction',
    Pendente: 'quality.fields.pending',
};
export const formatPackagingLabel = (c) => {
    const plate = (c?.container_number || '').trim();
    const barril = (c?.barril_number || '').trim();
    if (!plate)
        return barril || '';
    return barril ? `${plate} - ${barril}` : plate;
};
export default function COAViewDialog({ open, onOpenChange, result, containers = [], manufactureDate = null, validityDays = null, }) {
    const { t, i18n } = useTranslation();
    const na = t('common.notAvailable');
    const translateQcStatus = useCallback((status) => {
        if (!status)
            return status;
        const key = QC_STATUS_KEYS[status];
        return key ? t(key) : status;
    }, [t]);
    const fmt4 = useCallback((n) => {
        if (n == null)
            return na;
        return fmtNumber(n, { minimumFractionDigits: 4, maximumFractionDigits: 4 }, i18n.language);
    }, [na, i18n.language]);
    const statusBadge = (s) => {
        const c = { Aprovado: 'bg-green-100 text-green-700', Reprovado: 'bg-red-100 text-red-700', 'Com Restrição': 'bg-amber-100 text-amber-700', Pendente: 'bg-muted text-foreground' };
        return _jsx("span", { className: `text-xs font-semibold px-2.5 py-0.5 rounded-full ${c[s] || c.Pendente}`, children: translateQcStatus(s) });
    };
    const results = Array.isArray(result?.results) ? result.results : [];
    const packagingLabels = containers.map(formatPackagingLabel).filter(Boolean);
    const expiryDate = addValidityDays(manufactureDate, validityDays);
    return (_jsx(Dialog, { open: open, onOpenChange: onOpenChange, children: _jsxs(DialogContent, { className: "max-w-3xl max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: t('quality.coaPage.viewTitle', { product: result?.product, lot: result?.lot }) }) }), open && result && (_jsxs("div", { className: "space-y-5", children: [_jsxs("section", { children: [_jsx("h4", { className: "text-sm font-semibold mb-3", style: { color: '#2A5A95' }, children: t('quality.coaPage.coaData') }), _jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm", children: [_jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('quality.fields.product') }), _jsx("p", { className: "font-bold", children: result.product || na })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.opNumber') }), _jsx("p", { className: "font-bold", style: { color: '#2575D1' }, children: result.op_number || na })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('quality.fields.lot') }), _jsx("p", { className: "font-medium", children: result.lot || na })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('quality.fields.client') }), _jsx("p", { className: "font-medium", children: result.client || na })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('quality.coaPage.analysisDate') }), _jsx("p", { className: "font-medium", children: result.date ? fmtDate(result.date, undefined, i18n.language) : na })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('quality.fields.analyst') }), _jsx("p", { className: "font-medium", children: result.analyst || na })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('pdf.coa.fields.mfgDate') }), _jsx("p", { className: "font-medium", children: manufactureDate ? fmtDate(manufactureDate, undefined, i18n.language) : na })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('pdf.coa.fields.expiryDate') }), _jsx("p", { className: "font-medium", children: expiryDate ? fmtDate(expiryDate, undefined, i18n.language) : na })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('quality.coaPage.qcStatus') }), _jsx("div", { className: "mt-0.5", children: statusBadge(result.status) })] })] })] }), _jsxs("section", { children: [_jsx("h4", { className: "text-sm font-semibold mb-2", style: { color: '#2A5A95' }, children: t('quality.coaPage.analyticalResults') }), _jsxs("table", { className: "w-full text-sm border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-muted/50 text-xs font-semibold text-muted-foreground", children: [_jsx("th", { className: "px-3 py-2 text-left", children: t('quality.ensaios.table.analysis').toUpperCase() }), _jsx("th", { className: "px-3 py-2 text-left", children: t('quality.producoesCq.table.method') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('quality.producoesCq.table.unitShort') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('quality.fields.min').toUpperCase() }), _jsx("th", { className: "px-3 py-2 text-right", children: t('quality.fields.max').toUpperCase() }), _jsx("th", { className: "px-3 py-2 text-left", children: t('quality.producoesCq.table.result') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('common.status').toUpperCase() })] }) }), _jsx("tbody", { children: results.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 7, className: "px-3 py-4 text-center text-muted-foreground", children: t('quality.coaPage.resultsNotRegistered') }) })) : results.map((r, idx) => (_jsxs("tr", { className: "border-t", children: [_jsx("td", { className: "px-3 py-2 font-medium", children: r.analysis_name || na }), _jsx("td", { className: "px-3 py-2", children: r.methodology || na }), _jsx("td", { className: "px-3 py-2", children: r.unit || na }), _jsx("td", { className: "px-3 py-2 text-right", children: r.min_limit != null ? fmt4(r.min_limit) : na }), _jsx("td", { className: "px-3 py-2 text-right", children: r.max_limit != null ? fmt4(r.max_limit) : na }), _jsx("td", { className: "px-3 py-2", children: r.result || na }), _jsx("td", { className: "px-3 py-2 text-xs", children: translateQcStatus(r.status) || na })] }, idx))) })] })] }), _jsxs("section", { children: [_jsx("h4", { className: "text-sm font-semibold mb-2", style: { color: '#2A5A95' }, children: t('quality.coaPage.relatedPackaging') }), packagingLabels.length === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground", children: na })) : (_jsx("ul", { className: "text-sm space-y-1", children: packagingLabels.map((label) => (_jsx("li", { className: "font-medium text-foreground", children: label }, label))) }))] }), _jsxs("section", { children: [_jsx("h4", { className: "text-sm font-semibold mb-2", style: { color: '#2A5A95' }, children: t('common.observations') }), _jsx("p", { className: "text-sm text-foreground whitespace-pre-wrap", children: result.observations?.trim() || na })] })] }))] }) }));
}
