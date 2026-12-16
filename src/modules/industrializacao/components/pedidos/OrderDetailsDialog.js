import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { Button } from '@shared/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { FileText, ArrowDown } from 'lucide-react';
import { generateOrderPDF } from '@industrializacao/lib/pdfReports';
import { fmtDate, fmtVolume } from '@/i18n/formatters';
import { translateOrderStatus } from '@/i18n/domainMaps';
import { toNum, VOLUME_EPS } from '@industrializacao/lib/orderProductionStatus';
import { useSubmitGuard } from '@industrializacao/hooks/useSubmitGuard';
const statusColors = {
    Pendente: 'bg-amber-100 text-amber-700',
    'Em produção': 'bg-blue-100 text-blue-700',
    Finalizado: 'bg-green-100 text-green-700',
    'Aguardando Início': 'bg-muted text-foreground',
    'Em Produção': 'bg-blue-100 text-blue-700',
    Qualidade: 'bg-purple-100 text-purple-700',
    Envase: 'bg-orange-100 text-orange-700',
    Cancelado: 'bg-red-100 text-red-700',
};
const StatusBadge = ({ status }) => (_jsx("span", { className: `text-xs font-semibold px-2.5 py-0.5 rounded-full ${statusColors[status] || 'bg-muted text-foreground'}`, children: translateOrderStatus(status) }));
export default function OrderDetailsDialog({ open, onOpenChange, order, productions }) {
    const { t, i18n } = useTranslation();
    const [containers, setContainers] = useState([]);
    const pdfGuard = useSubmitGuard();
    useEffect(() => {
        if (!open || !order)
            return;
        let cancelled = false;
        const linkedOPs = productions.filter(p => p.order_id === order.id);
        const opNumbers = linkedOPs.map(p => p.op_number).filter(Boolean);
        if (opNumbers.length === 0) {
            setContainers([]);
            return;
        }
        base44.entities.Container.list('-created_date', 500)
            .then(all => {
            if (cancelled)
                return;
            setContainers(all.filter(c => opNumbers.includes(c.op_number)));
        })
            .catch(() => { if (!cancelled)
            setContainers([]); });
        return () => { cancelled = true; };
        // order?.id identifica o pedido; productions só é usado para recalcular
        // os números de OP vinculados no momento em que o diálogo abre.
    }, [open, order?.id]);
    if (!order)
        return null;
    const linkedOPs = productions.filter(p => p.order_id === order.id);
    const totalVolume = linkedOPs.reduce((s, p) => s + (p.volume || 0), 0);
    const volumeInProduction = order.volume_in_production != null
        ? toNum(order.volume_in_production)
        : linkedOPs
            .filter((p) => !['Finalizado', 'Cancelado'].includes(p.status))
            .reduce((s, p) => s + toNum(p.volume), 0);
    const getContainersForOP = (op_number) => containers.filter(c => c.op_number === op_number).map(c => c.container_number).filter(Boolean);
    return (_jsx(Dialog, { open: open, onOpenChange: onOpenChange, children: _jsxs(DialogContent, { className: "max-w-3xl max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: t('orders.details.title', { number: order.order_number }) }) }), _jsxs("div", { children: [_jsxs("div", { className: "grid grid-cols-3 gap-4 text-sm mb-5", children: [_jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('orders.details.order') }), _jsx("p", { className: "font-bold", style: { color: '#2563eb' }, children: order.order_number })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('orders.details.date') }), _jsx("p", { className: "font-medium", children: fmtDate(order.date, undefined, i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('orders.details.status') }), _jsx(StatusBadge, { status: order.status })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('orders.details.product') }), _jsx("p", { className: "font-medium", children: order.product })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('orders.details.client') }), _jsx("p", { className: "font-medium", children: order.client || '—' })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('orders.details.requester') }), _jsx("p", { className: "font-medium", children: order.requester || '—' })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('orders.details.clientOrder') }), _jsx("p", { className: "font-medium", children: order.client_order || '—' })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('orders.details.expectedDate') }), _jsx("p", { className: "font-medium", children: fmtDate(order.expected_date, undefined, i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('orders.details.volumeOrdered') }), _jsx("p", { className: "font-bold", children: fmtVolume(order.volume_ordered, 'L', i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('orders.details.volumeProduced') }), _jsx("p", { className: "font-bold text-green-600", children: fmtVolume(order.volume_produced, 'L', i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('orders.details.volumePending') }), _jsxs("p", { className: "font-bold inline-flex items-center gap-2", children: [volumeInProduction > VOLUME_EPS && (_jsxs("span", { className: "inline-flex items-center gap-0.5 font-semibold text-blue-700", title: t('orders.table.volumeInProduction'), children: [_jsx(ArrowDown, { className: "w-3 h-3 shrink-0", "aria-hidden": true }), fmtVolume(volumeInProduction, 'L', i18n.language)] })), _jsx("span", { className: "text-amber-600", children: fmtVolume(order.volume_pending, 'L', i18n.language) })] })] })] }), order.observations && (_jsxs("div", { className: "mb-4", children: [_jsx("p", { className: "text-xs text-muted-foreground mb-1", children: t('orders.details.observations') }), _jsx("p", { className: "text-sm bg-muted/50 rounded-lg p-3", children: order.observations })] })), _jsx("h4", { className: "text-sm font-bold mb-2", style: { color: '#1f2937' }, children: t('orders.details.linkedOps', { count: linkedOPs.length }) }), linkedOPs.length === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-4 bg-muted/50 rounded-lg", children: t('orders.details.noLinkedOps') })) : (_jsxs("table", { className: "w-full text-sm border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-muted/50 text-xs font-semibold text-muted-foreground", children: [_jsx("th", { className: "px-3 py-2 text-left", children: t('production.opNumber') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('common.status') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('orders.details.finishDate') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('production.tracking.volume') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('orders.details.containers') })] }) }), _jsxs("tbody", { children: [linkedOPs.map((p, i) => {
                                            const opContainers = getContainersForOP(p.op_number);
                                            return (_jsxs("tr", { className: "border-t", children: [_jsx("td", { className: "px-3 py-2 font-medium", style: { color: '#2563eb' }, children: p.op_number }), _jsx("td", { className: "px-3 py-2", children: _jsx(StatusBadge, { status: p.status }) }), _jsx("td", { className: "px-3 py-2", children: fmtDate(p.end_time, undefined, i18n.language) }), _jsx("td", { className: "px-3 py-2 text-right font-medium", children: fmtVolume(p.volume, 'L', i18n.language) }), _jsx("td", { className: "px-3 py-2 text-xs text-muted-foreground", children: opContainers.length > 0 ? opContainers.join(', ') : '—' })] }, i));
                                        }), _jsxs("tr", { className: "border-t-2 bg-muted/50 font-bold", children: [_jsx("td", { colSpan: 3, className: "px-3 py-2", style: { color: '#2563eb' }, children: t('orders.details.totalProducedVolume') }), _jsx("td", { className: "px-3 py-2 text-right", style: { color: '#16a34a' }, children: fmtVolume(totalVolume, 'L', i18n.language) }), _jsx("td", {})] })] })] }))] }), _jsxs("div", { className: "flex justify-between mt-4", children: [_jsxs(Button, { variant: "outline", disabled: pdfGuard.busy, onClick: () => pdfGuard.run(() => generateOrderPDF(order, linkedOPs, containers)), className: "gap-2", children: [_jsx(FileText, { className: "w-4 h-4" }), " ", t('buttons.generatePdf')] }), _jsx(Button, { variant: "outline", onClick: () => onOpenChange(false), children: t('buttons.close') })] })] }) }));
}
