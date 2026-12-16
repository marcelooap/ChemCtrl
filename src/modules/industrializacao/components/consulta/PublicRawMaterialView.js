import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ShieldCheck, Package, Box } from 'lucide-react';
import publicI18n from '@/i18n/publicI18n';
import { fmtDate, fmtDateTime, fmtNumber } from '@/i18n/formatters';
import { fiscalQtyOf } from '@industrializacao/lib/productionViewUtils';
function asArray(value) {
    if (Array.isArray(value))
        return value;
    if (typeof value === 'string') {
        try {
            const parsed = JSON.parse(value);
            return Array.isArray(parsed) ? parsed : [];
        }
        catch {
            return [];
        }
    }
    return [];
}
function Field({ label, value, mono }) {
    return (_jsxs("div", { children: [_jsx("p", { className: "text-xs text-gray-500", children: label }), _jsx("p", { className: `text-sm font-medium text-gray-800 ${mono ? 'font-mono' : ''}`, children: value ?? '—' })] }));
}
/**
 * Public view for raw-material stock QR labels (sempre em português).
 * Espelha o conteúdo do RawMaterialViewDialog.
 */
export default function PublicRawMaterialView({ data }) {
    const { t, i18n } = useTranslation();
    const [langReady, setLangReady] = useState(i18n.language === 'pt-BR');
    const lang = 'pt-BR';
    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                if (!publicI18n.hasResourceBundle('pt-BR', 'translation')) {
                    const mod = await import('@/i18n/pt-BR.json');
                    publicI18n.addResourceBundle('pt-BR', 'translation', mod.default, true, true);
                }
                await publicI18n.changeLanguage('pt-BR');
            }
            finally {
                if (!cancelled)
                    setLangReady(true);
            }
        })();
        return () => {
            cancelled = true;
            // Mantém consulta de lote de produção em inglês se o usuário navegar de volta
            publicI18n.changeLanguage('en');
        };
    }, []);
    const fmt = (n) => fmtNumber(n, { minimumFractionDigits: 0, maximumFractionDigits: 3 }, lang);
    const productions = asArray(data?.productions);
    const movements = asArray(data?.movements);
    const unit = data?.unit || '';
    const stockProxy = data ? [{ id: data.id, unit: data.unit, density: data.density }] : [];
    const fiscalOf = (c) => fiscalQtyOf({
        stock_id: data?.id,
        qty_fiscal: c.qty_fiscal,
        qty_operational: c.qty_operational,
    }, stockProxy);
    const totalFiscal = productions.reduce((s, c) => s + (fiscalOf(c) || 0), 0);
    const totalOp = productions.reduce((s, c) => s + (Number(c.qty_operational) || 0), 0);
    const totalMoved = movements.reduce((s, m) => s + (Number(m.quantity) || 0), 0);
    if (!langReady) {
        return (_jsx("div", { className: "min-h-screen flex items-center justify-center bg-gradient-to-b from-gray-50 to-gray-100", style: { colorScheme: 'light' }, children: _jsx("div", { className: "w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin" }) }));
    }
    return (_jsx("div", { className: "min-h-screen bg-gradient-to-b from-gray-50 to-gray-100 py-4 px-4 sm:py-8", style: { colorScheme: 'light' }, children: _jsxs("div", { className: "max-w-2xl mx-auto", children: [_jsxs("div", { className: "bg-white rounded-2xl shadow-lg border border-gray-200 overflow-hidden mb-4", children: [_jsxs("div", { className: "px-6 py-4 flex items-center justify-between", style: { background: '#1e56a0' }, children: [_jsx("span", { className: "text-white text-lg font-bold", children: t('publicTraceability.header.brand') }), _jsx("span", { className: "text-white text-xs font-medium opacity-90", children: t('publicTraceability.rawMaterial.subtitle') })] }), _jsxs("div", { className: "px-6 py-5", children: [_jsxs("div", { className: "flex items-center gap-2 mb-1", children: [_jsx(ShieldCheck, { className: "w-4 h-4", style: { color: '#00875a' } }), _jsx("p", { className: "text-xs font-semibold uppercase tracking-wider text-gray-500", children: t('publicTraceability.rawMaterial.verified') })] }), _jsxs("h1", { className: "text-xl font-bold text-gray-800 flex items-center gap-2", children: [_jsx(Box, { className: "w-5 h-5 text-gray-400 shrink-0" }), _jsxs("span", { children: [_jsx("span", { style: { color: '#2563eb' }, children: data.entry_id || '—' }), ' · ', _jsx("span", { className: "font-bold", children: data.mp_code || '—' }), ' – ', data.mp_name || '—'] })] }), _jsx("p", { className: "text-sm text-gray-500 mt-1", children: t('publicTraceability.lotLabel', { lot: data.lot || '—' }) })] })] }), _jsxs("div", { className: "bg-white rounded-2xl shadow-sm border border-gray-200 p-6 mb-4", children: [_jsxs("h2", { className: "text-sm font-semibold text-gray-900 mb-4 flex items-center gap-2", children: [_jsx(Package, { className: "w-4 h-4 text-gray-400" }), t('publicTraceability.rawMaterial.sections.info')] }), _jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 gap-4", children: [_jsx(Field, { label: t('publicTraceability.rawMaterial.fields.regId'), value: data.entry_id }), _jsx(Field, { label: t('publicTraceability.rawMaterial.fields.entryDate'), value: fmtDate(data.entry_date, undefined, lang) }), _jsx(Field, { label: t('publicTraceability.rawMaterial.fields.code'), value: data.mp_code, mono: true }), _jsx(Field, { label: t('publicTraceability.rawMaterial.fields.name'), value: data.mp_name }), _jsx(Field, { label: t('publicTraceability.fields.client'), value: data.client }), _jsx(Field, { label: t('publicTraceability.fields.lotNumber'), value: data.lot }), _jsx(Field, { label: t('publicTraceability.rawMaterial.fields.supplier'), value: data.supplier }), _jsx(Field, { label: t('publicTraceability.fields.mfgDate'), value: fmtDate(data.manufacture_date, undefined, lang) }), _jsx(Field, { label: t('publicTraceability.fields.expiryDate'), value: fmtDate(data.expiry_date, undefined, lang) }), _jsx(Field, { label: t('publicTraceability.rawMaterial.fields.unit'), value: data.unit }), _jsx(Field, { label: t('publicTraceability.rawMaterial.fields.initialStock'), value: `${fmt(data.initial_stock)} ${unit}` }), _jsx(Field, { label: t('publicTraceability.rawMaterial.fields.currentBalance'), value: `${fmt(data.current_stock)} ${unit}` }), _jsx(Field, { label: t('publicTraceability.rawMaterial.fields.unitPrice'), value: (Number(data.unit_price) || 0).toFixed(4) }), _jsx(Field, { label: t('publicTraceability.rawMaterial.fields.packagingType'), value: data.packaging_type }), _jsx(Field, { label: t('publicTraceability.rawMaterial.fields.packagingCapacity'), value: `${fmt(data.packaging_capacity)} kg` }), _jsx(Field, { label: t('publicTraceability.rawMaterial.fields.packagingQuantity'), value: fmt(data.packaging_quantity) })] }), _jsxs("div", { className: "mt-4", children: [_jsx("p", { className: "text-xs text-gray-500", children: t('publicTraceability.rawMaterial.fields.observations') }), _jsx("p", { className: "text-sm font-medium text-gray-800 whitespace-pre-wrap", children: data.observations?.trim() || '—' })] })] }), _jsxs("div", { className: "bg-white rounded-2xl shadow-sm border border-gray-200 p-6 mb-4", children: [_jsx("h2", { className: "text-sm font-semibold text-gray-900 mb-3", children: t('publicTraceability.rawMaterial.sections.ops') }), productions.length === 0 ? (_jsx("p", { className: "text-sm text-gray-500 text-center py-4", children: t('publicTraceability.rawMaterial.noOps') })) : (_jsx("div", { className: "overflow-x-auto", children: _jsxs("table", { className: "w-full text-sm border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-xs font-semibold text-gray-500 bg-gray-50", children: [_jsx("th", { className: "px-3 py-2 text-left", children: t('publicTraceability.rawMaterial.fields.op') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('publicTraceability.fields.product') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('publicTraceability.rawMaterial.fields.date') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('publicTraceability.rawMaterial.fields.fiscalQty') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('publicTraceability.rawMaterial.fields.operationalQty') })] }) }), _jsxs("tbody", { children: [productions.map((c, i) => (_jsxs("tr", { className: "border-t border-gray-100", children: [_jsx("td", { className: "px-3 py-2 font-medium", style: { color: '#2563eb' }, children: c.op_number || '—' }), _jsx("td", { className: "px-3 py-2", children: c.product || '—' }), _jsx("td", { className: "px-3 py-2", children: fmtDate(c.date, undefined, lang) }), _jsxs("td", { className: "px-3 py-2 text-right", children: [fmt(fiscalOf(c)), " ", unit] }), _jsxs("td", { className: "px-3 py-2 text-right", children: [fmt(c.qty_operational), " kg"] })] }, i))), _jsxs("tr", { className: "border-t-2 bg-gray-50 font-bold", children: [_jsx("td", { colSpan: 3, className: "px-3 py-2", style: { color: '#2563eb' }, children: t('publicTraceability.rawMaterial.totalConsumed') }), _jsxs("td", { className: "px-3 py-2 text-right", style: { color: '#2563eb' }, children: [fmt(totalFiscal), " ", unit] }), _jsxs("td", { className: "px-3 py-2 text-right", style: { color: '#2563eb' }, children: [fmt(totalOp), " kg"] })] })] })] }) }))] }), _jsxs("div", { className: "bg-white rounded-2xl shadow-sm border border-gray-200 p-6 mb-4", children: [_jsx("h2", { className: "text-sm font-semibold text-gray-900 mb-3", children: t('publicTraceability.rawMaterial.sections.movements') }), movements.length === 0 ? (_jsx("p", { className: "text-sm text-gray-500 text-center py-3 border border-gray-100 rounded-lg", children: t('publicTraceability.rawMaterial.noMovements') })) : (_jsx("div", { className: "overflow-x-auto", children: _jsxs("table", { className: "w-full text-sm border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-xs font-semibold text-gray-500 bg-gray-50", children: [_jsx("th", { className: "px-3 py-2 text-left", children: t('publicTraceability.rawMaterial.fields.date') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('publicTraceability.rawMaterial.fields.destination') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('publicTraceability.rawMaterial.fields.quantity') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('publicTraceability.rawMaterial.fields.balanceBefore') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('publicTraceability.rawMaterial.fields.balanceAfter') })] }) }), _jsxs("tbody", { children: [movements.map((m, i) => (_jsxs("tr", { className: "border-t border-gray-100", children: [_jsx("td", { className: "px-3 py-2 whitespace-nowrap text-xs", children: fmtDateTime(m.movement_date, undefined, lang) }), _jsx("td", { className: "px-3 py-2", children: _jsx("span", { className: "text-xs font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-700", children: m.destination || '—' }) }), _jsxs("td", { className: "px-3 py-2 text-right font-semibold text-red-600 whitespace-nowrap", children: ["-", fmt(m.quantity), " ", m.unit || unit] }), _jsxs("td", { className: "px-3 py-2 text-right text-xs", children: [fmt(m.balance_before), " ", m.unit || unit] }), _jsxs("td", { className: "px-3 py-2 text-right font-semibold text-blue-700 text-xs", children: [fmt(m.balance_after), " ", m.unit || unit] })] }, i))), _jsxs("tr", { className: "border-t-2 bg-gray-50 font-bold", children: [_jsx("td", { colSpan: 2, className: "px-3 py-2 text-red-600", children: t('publicTraceability.rawMaterial.totalMoved') }), _jsxs("td", { className: "px-3 py-2 text-right text-red-600", children: ["-", fmt(totalMoved), " ", unit] }), _jsx("td", { colSpan: 2 })] })] })] }) }))] }), _jsxs("p", { className: "text-center text-xs text-gray-400 mt-6 leading-relaxed", children: [t('publicTraceability.footer'), _jsx("br", {}), t('publicTraceability.rawMaterial.footerSub')] })] }) }));
}
