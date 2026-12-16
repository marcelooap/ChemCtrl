import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Factory, ArrowLeftRight, Truck, ChevronDown, ChevronUp, ArrowDown } from 'lucide-react';
import { fmtDate, fmtDateTime, fmtNumber } from '@/i18n/formatters';
import { translateCycleStatus, translateProductionStatus, translateQcStatus } from '@/i18n/domainMaps';
function DateBadge({ icon: Icon, label, date, highlighted, emptyText }) {
    const { i18n } = useTranslation();
    const formatted = fmtDate(date, undefined, i18n.language);
    const hasDate = date && formatted !== '—';
    const isHighlight = highlighted && hasDate;
    return (_jsxs("div", { className: `flex items-center gap-2.5 rounded-lg px-3 py-2 border ${isHighlight
            ? 'bg-amber-50 border-amber-300'
            : 'bg-muted border-border'}`, children: [_jsx(Icon, { className: `w-4 h-4 shrink-0 ${isHighlight ? 'text-amber-700' : 'text-muted-foreground'}` }), _jsxs("div", { className: "flex flex-col min-w-0", children: [_jsx("span", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground", children: label }), _jsx("span", { className: `text-sm leading-tight ${isHighlight
                            ? 'font-bold text-amber-700'
                            : !hasDate
                                ? 'font-medium text-muted-foreground'
                                : 'font-medium text-foreground'}`, children: hasDate ? formatted : (emptyText || '—') })] })] }));
}
function Field({ label, value }) {
    const { i18n } = useTranslation();
    const fmtVal = (v) => {
        if (v == null || v === '')
            return '—';
        if (typeof v === 'number' && isFinite(v))
            return fmtNumber(v, { maximumFractionDigits: 3 }, i18n.language);
        const s = String(v);
        const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(T(\d{2}):(\d{2}))?/);
        if (m) {
            const d = `${m[3]}/${m[2]}/${m[1]}`;
            return m[5] ? `${d} ${m[5]}:${m[6]}` : d;
        }
        return s;
    };
    return (_jsxs("div", { className: "flex flex-col gap-0.5 min-w-0", children: [_jsx("span", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground", children: label }), _jsx("span", { className: "text-sm font-medium text-foreground truncate", title: value != null ? String(value) : '', children: fmtVal(value) })] }));
}
function TransbordoCard({ event, container }) {
    const { t, i18n } = useTranslation();
    const f = event.fields;
    const origem = container
        ? `${container.container_number || ''}${container.barril_number ? ' / ' + container.barril_number : ''}`
        : '—';
    return (_jsxs("div", { className: "rounded-lg border overflow-hidden border-purple-200 dark:border-purple-800 bg-purple-50", children: [_jsxs("div", { className: "flex items-center gap-2 px-3 py-1.5 bg-purple-100", children: [_jsx(ArrowLeftRight, { className: "w-3.5 h-3.5 text-purple-700" }), _jsx("span", { className: "text-xs font-bold text-purple-700", children: t('containers.cycleCard.outgoingTransfer') }), _jsx("span", { className: "text-[10px] text-muted-foreground ml-auto", children: fmtDateTime(event.date, undefined, i18n.language) })] }), _jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-4 gap-3 px-3 py-2 bg-card", children: [_jsx(Field, { label: t('containers.cycleCard.origin'), value: origem }), _jsx(Field, { label: t('transfer.viewDialog.destinations'), value: f['Destino(s)'] }), _jsx(Field, { label: t('common.date'), value: fmtDate(event.date, undefined, i18n.language) }), _jsx(Field, { label: t('containers.cycleCard.transferredVolumeL'), value: f['Volume Transferido (L)'] })] })] }));
}
export default function CycleCard({ cycle, index }) {
    const { t } = useTranslation();
    const { header, production, events } = cycle;
    const [expanded, setExpanded] = useState(false);
    const container = production?.container;
    const prod = production?.production;
    const transbordoEvent = events.find(e => e.kind === 'transbordo');
    const hasTransbordo = !!transbordoEvent;
    const exitDate = hasTransbordo ? null : header.endDate;
    const finished = !!exitDate || hasTransbordo;
    const volume = prod?.volume ?? container?.volume;
    const netWeight = container?.net_weight;
    const grossWeight = container?.gross_weight;
    const tare = container?.tare;
    const statusKey = hasTransbordo ? 'Encerrado p/ Transbordo' : (finished ? 'Finalizado' : 'Em andamento');
    const statusLabel = translateCycleStatus(statusKey);
    const statusClass = hasTransbordo
        ? 'bg-purple-100 text-purple-700'
        : finished
            ? 'bg-green-100 text-green-700'
            : 'bg-blue-100 text-blue-700';
    return (_jsxs("div", { className: "rounded-xl border border-border bg-card shadow-sm overflow-hidden", children: [_jsxs("div", { className: `flex items-center justify-between px-4 py-2 cursor-pointer select-none ${finished ? 'bg-green-50' : 'bg-blue-50'}`, onClick: () => setExpanded(p => !p), children: [_jsxs("div", { className: "flex items-center gap-2.5", children: [_jsx("div", { className: "w-7 h-7 rounded-lg flex items-center justify-center text-white text-xs font-bold shrink-0", style: { background: hasTransbordo ? '#4B0082' : (finished ? '#16A34A' : '#2575D1') }, children: String(index + 1).padStart(2, '0') }), _jsxs("span", { className: "text-sm font-bold", children: [t('production.opNumber'), " ", header.op] }), _jsx("span", { className: `text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${statusClass}`, children: statusLabel })] }), _jsx("div", { className: "flex items-center gap-1 text-muted-foreground", children: expanded ? _jsx(ChevronUp, { className: "w-4 h-4" }) : _jsx(ChevronDown, { className: "w-4 h-4" }) })] }), _jsxs("div", { className: "px-4 py-3", children: [_jsxs("div", { className: "grid grid-cols-2 gap-2 mb-3", children: [_jsx(DateBadge, { icon: Factory, label: t('containers.cycleCard.production'), date: header.manufactureDate, highlighted: true }), _jsx(DateBadge, { icon: Truck, label: t('containers.cycleCard.departure'), date: exitDate, highlighted: true, emptyText: hasTransbordo ? t('containers.cycleCard.noDepartureTransfer') : t('containers.cycleCard.pending') })] }), _jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 gap-3", children: [_jsx(Field, { label: t('common.product'), value: header.product }), _jsx(Field, { label: t('common.client'), value: header.client }), _jsx(Field, { label: t('common.lot'), value: header.lot })] }), expanded && (_jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3 pt-3 border-t border-border", children: [_jsx(Field, { label: t('production.tracking.volume'), value: volume }), _jsx(Field, { label: t('packaging.fields.tare'), value: tare }), _jsx(Field, { label: t('containers.cycleCard.liquidKg'), value: netWeight }), _jsx(Field, { label: t('containers.cycleCard.grossKg'), value: grossWeight }), container?.seals && _jsx(Field, { label: t('packaging.fields.seals'), value: container.seals }), container?.operator && _jsx(Field, { label: t('containers.viewDialog.responsible'), value: container.operator }), prod?.status && _jsx(Field, { label: t('containers.cycleCard.opStatus'), value: translateProductionStatus(prod.status) }), prod?.qc_status && _jsx(Field, { label: t('containers.cycleCard.qcStatus'), value: translateQcStatus(prod.qc_status) })] })), expanded && (() => {
                        const originEvents = events.filter((e) => e.kind === 'producao' || e.kind === 'complemento_embalagem');
                        if (originEvents.length === 0)
                            return null;
                        return (_jsxs("div", { className: "mt-3 pt-3 border-t border-border", children: [_jsx("p", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-2", children: t('containers.vasilhames.compositionByOrigin') }), _jsx("div", { className: "space-y-1.5", children: originEvents.map((e, i) => (_jsxs("div", { className: "flex items-center gap-2 text-xs bg-muted/50 rounded px-3 py-1.5 border border-border", children: [_jsxs("span", { className: "text-muted-foreground tabular-nums", children: [String(i + 1).padStart(2, '0'), "-"] }), _jsx("span", { className: "font-semibold", style: { color: '#2575D1' }, children: e.fields['Nº da OP'] || '—' }), _jsx("span", { className: "text-muted-foreground truncate", children: e.type }), _jsxs("span", { className: "ml-auto font-medium shrink-0", children: [fmtNumber(e.fields['Volume Atual (L)'] ?? e.fields['Volume Produzido (L)'] ?? e.fields['Volume Inicial (L)'], { maximumFractionDigits: 3 }), " L"] })] }, i))) })] }));
                    })(), hasTransbordo && transbordoEvent && (_jsxs(_Fragment, { children: [_jsx("div", { className: "flex justify-center py-1.5", children: _jsx(ArrowDown, { className: "w-4 h-4 text-muted-foreground" }) }), _jsx(TransbordoCard, { event: transbordoEvent, container: container })] }))] })] }));
}
