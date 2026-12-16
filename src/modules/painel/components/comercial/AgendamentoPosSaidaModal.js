import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription, } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import AgendamentosGrade from '@painel/components/comercial/AgendamentosGrade';
export default function AgendamentoPosSaidaModal({ open, saida, onScheduled, onClose, onRemoveSchedule, allowRemoveSchedule = false, deferBooking = false, }) {
    const { t } = useTranslation();
    const dismissible = deferBooking && typeof onClose === 'function';
    const showRemove = deferBooking &&
        allowRemoveSchedule &&
        typeof onRemoveSchedule === 'function';
    return (_jsx(Dialog, { open: open, onOpenChange: (next) => {
            if (!next && dismissible)
                onClose();
        }, children: _jsxs(DialogContent, { className: `max-w-4xl max-h-[88vh] overflow-y-auto gap-3 ${dismissible ? '' : '[&>button.absolute]:hidden'}`, onPointerDownOutside: (e) => {
                if (!dismissible)
                    e.preventDefault();
            }, onInteractOutside: (e) => {
                if (!dismissible)
                    e.preventDefault();
            }, onEscapeKeyDown: (e) => {
                if (!dismissible)
                    e.preventDefault();
            }, children: [_jsxs(DialogHeader, { children: [_jsx(DialogTitle, { children: t(deferBooking
                                ? 'painel.comercial.agendamentos.reschedule.title'
                                : 'painel.comercial.agendamentos.afterSave.title', { codigo: saida?.codigo || '—' }) }), _jsx(DialogDescription, { children: t(deferBooking
                                ? 'painel.comercial.agendamentos.reschedule.subtitle'
                                : 'painel.comercial.agendamentos.afterSave.subtitle', { cliente: saida?.cliente_nome || '—' }) })] }), saida ? (_jsx(AgendamentosGrade, { compact: true, hideHeader: true, lockedSaida: saida, deferBooking: deferBooking, permissionPrefix: "painel_comercial_agendamentos", onBooked: onScheduled }, saida.id)) : null, showRemove ? (_jsx(DialogFooter, { className: "sm:justify-end border-t border-border pt-3 mt-1", children: _jsx(Button, { type: "button", variant: "outline", className: "border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800", onClick: onRemoveSchedule, children: t('painel.comercial.agendamentos.reschedule.remove') }) })) : null] }) }));
}
