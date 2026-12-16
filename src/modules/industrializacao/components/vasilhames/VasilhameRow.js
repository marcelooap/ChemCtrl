import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, Pencil, Truck, Printer, ArrowUpRight, Trash2 } from 'lucide-react';
import { Checkbox } from '@shared/components/ui/checkbox';
import FractionalBadge from '@industrializacao/components/production/FractionalBadge';
import { isAggregatedUnitContainer } from '@industrializacao/lib/packagingTypes';
import { containerDisplayVolume } from '@industrializacao/lib/fractionalSupply';
import { calcInclusiveCalendarDays, fmtDate, fmtNumber, todayDateInputValue, toDateInputValue, } from '@/i18n/formatters';
const CONTAINER_STATUS_KEYS = {
    'No Pátio': 'containers.status.yard',
    Expedido: 'containers.status.shipped',
};
const STATUS_CLASSES = {
    'No Pátio': 'bg-amber-100 text-amber-700',
    Expedido: 'bg-green-100 text-green-700',
};
export function ContainerStatusBadge({ status }) {
    const { t } = useTranslation();
    const key = CONTAINER_STATUS_KEYS[status];
    return (_jsx("span", { className: `text-xs font-semibold px-2 py-0.5 rounded-full ${STATUS_CLASSES[status] || 'bg-muted'}`, children: key ? t(key) : status }));
}
export function PatioDaysBadge({ days }) {
    if (days == null)
        return _jsx("span", { className: "text-muted-foreground", children: "\u2014" });
    return (_jsx("span", { className: "inline-flex px-2 py-0.5 rounded-full text-xs font-semibold bg-sky-100 text-sky-700", children: days }));
}
/**
 * Linha da tabela de Vasilhames (Industrialização).
 * Memoizada: digitar na busca / marcar um checkbox re-renderiza só as linhas afetadas
 * em vez das ~500 linhas da lista.
 */
function VasilhameRowImpl({ container: c, rowMeta, production, productions, transfers, isHighlighted, highlightRef, isSelected, canEdit, canDelete, onToggleSelect, onPrintLabel, onView, onEdit, onDelete, onDepart, }) {
    const { t, i18n } = useTranslation();
    const lang = i18n.language;
    const na = t('common.notAvailable');
    const fmtVolume = (n) => fmtNumber(n || 0, { minimumFractionDigits: 0, maximumFractionDigits: 0 }, lang);
    return (_jsxs("tr", { ref: isHighlighted ? highlightRef : undefined, className: `border-b border-border hover:bg-accent/30 ${isSelected ? 'bg-blue-50/40' : ''} ${isHighlighted ? 'bg-primary/10 ring-2 ring-inset ring-primary' : ''}`, children: [_jsx("td", { className: "px-3 py-2.5 text-center", children: _jsx(Checkbox, { checked: isSelected, onCheckedChange: () => onToggleSelect(c.id), "aria-label": t('containers.vasilhames.selectItem', { label: c.container_number || c.id }) }) }), _jsx("td", { className: "px-4 py-2.5 font-semibold text-sm", style: { color: '#2575D1' }, children: (rowMeta?.displayOpNumber || c.op_number || rowMeta?.primaryOpNumber) ? (_jsxs("span", { className: "inline-flex items-center gap-1", children: [rowMeta?.displayOpNumber || c.op_number || rowMeta?.primaryOpNumber, (rowMeta?.extraOriginCount ?? 0) > 0 && (_jsxs("span", { className: "text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-700", children: ["+", rowMeta.extraOriginCount] }))] })) : (_jsx("span", { className: "text-muted-foreground", children: t('containers.vasilhames.manual') })) }), _jsx("td", { className: "px-4 py-2.5 text-sm whitespace-nowrap", children: c.created_date ? fmtDate(c.created_date, undefined, lang) : na }), _jsx("td", { className: "px-4 py-2.5 text-sm font-medium", children: _jsxs("span", { className: "inline-flex items-center gap-1", children: [c.container_number, rowMeta?.transferRel && (_jsx(ArrowUpRight, { className: "w-3.5 h-3.5", style: { color: '#4B0082' }, title: rowMeta.transferRel.role === 'origem'
                                ? t('containers.vasilhames.transferOrigin')
                                : t('containers.vasilhames.transferDest') }))] }) }), _jsx("td", { className: "px-4 py-2.5 text-sm font-medium", children: c.barril_number || na }), _jsx("td", { className: "px-4 py-2.5 text-sm", children: c.product }), _jsx("td", { className: "px-4 py-2.5 text-sm text-muted-foreground", children: c.client }), _jsx("td", { className: "px-4 py-2.5 text-sm", children: c.lot }), _jsx("td", { className: "px-4 py-2.5 text-right text-sm font-medium", children: _jsxs("span", { className: "inline-flex items-center justify-end gap-1", children: [_jsx(FractionalBadge, { production: production, container: c, transfers: transfers, fractional: rowMeta?.showFractionalBadge, variant: "container" }), fmtVolume(rowMeta?.displayVolume ?? containerDisplayVolume(c, productions))] }) }), _jsx("td", { className: "px-4 py-2.5 text-center", children: _jsx(ContainerStatusBadge, { status: c.status }) }), _jsx("td", { className: "px-4 py-2.5 text-center", children: _jsx(PatioDaysBadge, { days: calcInclusiveCalendarDays(c.created_date, c.departure_date) }) }), _jsx("td", { className: "px-4 py-2.5 text-sm", children: c.departure_date ? fmtDate(c.departure_date, undefined, lang) : na }), _jsx("td", { className: "px-4 py-2.5 text-center", children: _jsxs("div", { className: "flex items-center justify-center gap-1", children: [_jsx("button", { onClick: () => onPrintLabel(c), className: "p-1 rounded hover:bg-muted", title: t('containers.vasilhames.printLabel'), children: _jsx(Printer, { className: "w-3.5 h-3.5 text-muted-foreground" }) }), _jsx("button", { onClick: () => onView(c), className: "p-1 rounded hover:bg-muted", children: _jsx(Eye, { className: "w-3.5 h-3.5 text-muted-foreground" }) }), canEdit && (_jsx("button", { onClick: () => onEdit(c), className: "p-1 rounded hover:bg-muted", children: _jsx(Pencil, { className: "w-3.5 h-3.5 text-muted-foreground" }) })), canDelete && (_jsx("button", { onClick: () => onDelete(c), className: "p-1 rounded hover:bg-red-50", title: t('containers.vasilhames.delete'), children: _jsx(Trash2, { className: "w-3.5 h-3.5 text-red-500" }) })), canEdit && (_jsx("button", { onClick: () => onDepart(c, {
                                date: c.departure_date
                                    ? toDateInputValue(c.departure_date)
                                    : todayDateInputValue(),
                                qty: isAggregatedUnitContainer(c) ? '1' : '',
                            }), className: "p-1 rounded hover:bg-muted", title: t('containers.actions.depart'), children: _jsx(Truck, { className: "w-3.5 h-3.5 text-green-600" }) }))] }) })] }));
}
const VasilhameRow = React.memo(VasilhameRowImpl);
export default VasilhameRow;
