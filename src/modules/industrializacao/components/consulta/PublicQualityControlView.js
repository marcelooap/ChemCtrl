import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle, XCircle, AlertTriangle } from 'lucide-react';
const TEXT_ANALYSES = new Set(['COR', 'ASPECTO']);
function isTextAnalysis(name) {
    return TEXT_ANALYSES.has(String(name || '').toUpperCase().trim());
}
function fmtNum(value) {
    if (value == null || value === '')
        return '—';
    const n = Number(value);
    if (!Number.isFinite(n))
        return String(value);
    return n.toLocaleString('en-US', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 3,
    });
}
function formatSpec(row) {
    if (isTextAnalysis(row?.analysis_name)) {
        return row?.specification || '—';
    }
    const min = row?.min_limit != null ? fmtNum(row.min_limit) : '';
    const max = row?.max_limit != null ? fmtNum(row.max_limit) : '';
    if (min && max)
        return `${min} – ${max}`;
    if (min)
        return `≥ ${min}`;
    if (max)
        return `≤ ${max}`;
    return row?.specification || '—';
}
/** Status final do CQ a partir dos ensaios (mesma regra do COA). */
export function resolveQualityFinalStatus(result) {
    const rows = Array.isArray(result?.results) ? result.results : [];
    const statuses = rows.map((r) => r?.status);
    if (statuses.some((s) => s === 'Reprovado'))
        return 'Reprovado';
    if (statuses.length > 0 && statuses.every((s) => s === 'Aprovado'))
        return 'Aprovado';
    return result?.status || '—';
}
function StatusBadge({ status }) {
    const { t } = useTranslation();
    if (status === 'Aprovado') {
        return (_jsxs("span", { className: "inline-flex items-center gap-1.5 text-sm font-bold px-3 py-1.5 rounded-lg bg-green-100 text-green-700", children: [_jsx(CheckCircle, { className: "w-4 h-4" }), t('publicTraceability.coa.statusApproved')] }));
    }
    if (status === 'Reprovado') {
        return (_jsxs("span", { className: "inline-flex items-center gap-1.5 text-sm font-bold px-3 py-1.5 rounded-lg bg-red-100 text-red-700", children: [_jsx(XCircle, { className: "w-4 h-4" }), t('publicTraceability.coa.statusRejected')] }));
    }
    if (status === 'Com Restrição') {
        return (_jsxs("span", { className: "inline-flex items-center gap-1.5 text-sm font-bold px-3 py-1.5 rounded-lg bg-amber-100 text-amber-800", children: [_jsx(AlertTriangle, { className: "w-4 h-4" }), t('publicTraceability.coa.statusRestricted')] }));
    }
    return (_jsx("span", { className: "inline-flex items-center text-sm font-medium px-3 py-1.5 rounded-lg bg-gray-100 text-gray-600", children: status || '—' }));
}
function rowStatusClass(status) {
    if (status === 'Aprovado')
        return 'text-green-600 font-semibold';
    if (status === 'Reprovado')
        return 'text-red-600 font-semibold';
    return 'text-gray-600';
}
/**
 * Visualização pública do Controle de Qualidade (sem PDF Intertank / sem download).
 * Usa os mesmos dados do certificado já gravados para o lote.
 */
export default function PublicQualityControlView({ result }) {
    const { t } = useTranslation();
    const rows = Array.isArray(result?.results) ? result.results : [];
    const finalStatus = resolveQualityFinalStatus(result);
    return (_jsxs("div", { className: "flex flex-col gap-4 p-4 sm:p-5 overflow-auto", children: [_jsxs("div", { className: "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3", children: [_jsxs("div", { children: [_jsx("h3", { className: "text-sm font-semibold text-gray-900", children: t('publicTraceability.coa.qcTitle') }), _jsx("p", { className: "text-xs text-gray-500 mt-0.5", children: t('publicTraceability.coa.qcSubtitle', {
                                    lot: result?.lot || '—',
                                    product: result?.product || '—',
                                }) })] }), _jsxs("div", { className: "flex flex-col items-start sm:items-end gap-1", children: [_jsx("p", { className: "text-[11px] font-semibold uppercase tracking-wide text-gray-500", children: t('publicTraceability.coa.finalResult') }), _jsx(StatusBadge, { status: finalStatus })] })] }), _jsx("div", { className: "rounded-xl border border-gray-200 overflow-x-auto", children: _jsxs("table", { className: "w-full min-w-[640px] text-sm border-collapse", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-[11px] font-semibold uppercase tracking-wide text-gray-500 bg-gray-50", children: [_jsx("th", { className: "px-3 py-2.5 text-left whitespace-nowrap", children: t('publicTraceability.coa.columns.analysis') }), _jsx("th", { className: "px-3 py-2.5 text-left whitespace-nowrap", children: t('publicTraceability.coa.columns.methodology') }), _jsx("th", { className: "px-3 py-2.5 text-left whitespace-nowrap", children: t('publicTraceability.coa.columns.unit') }), _jsx("th", { className: "px-3 py-2.5 text-left whitespace-nowrap", children: t('publicTraceability.coa.columns.specification') }), _jsx("th", { className: "px-3 py-2.5 text-left whitespace-nowrap", children: t('publicTraceability.coa.columns.result') }), _jsx("th", { className: "px-3 py-2.5 text-left whitespace-nowrap", children: t('publicTraceability.coa.columns.status') })] }) }), _jsx("tbody", { children: rows.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 6, className: "px-3 py-8 text-center text-gray-500", children: t('publicTraceability.coa.noRows') }) })) : (rows.map((row, index) => (_jsxs("tr", { className: "border-t border-gray-100", children: [_jsx("td", { className: "px-3 py-2.5 font-medium text-gray-800 whitespace-nowrap", children: row?.analysis_name || '—' }), _jsx("td", { className: "px-3 py-2.5 text-gray-700", children: row?.methodology || '—' }), _jsx("td", { className: "px-3 py-2.5 text-gray-700 whitespace-nowrap", children: isTextAnalysis(row?.analysis_name) ? '—' : row?.unit || '—' }), _jsx("td", { className: "px-3 py-2.5 text-gray-700 whitespace-nowrap", children: formatSpec(row) }), _jsx("td", { className: "px-3 py-2.5 text-gray-800 font-medium whitespace-nowrap", children: row?.result || '—' }), _jsx("td", { className: `px-3 py-2.5 text-xs whitespace-nowrap ${rowStatusClass(row?.status)}`, children: row?.status || '—' })] }, `${row?.analysis_name || 'row'}-${index}`)))) })] }) })] }));
}
