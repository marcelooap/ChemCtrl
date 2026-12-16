import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, AlertTriangle, Building2, ClipboardList } from 'lucide-react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { Label } from '@shared/components/ui/label';
import Combobox from '@shared/components/ui/combobox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from '@shared/components/ui/select';
import { Can } from '@industrializacao/lib/rbac/Can';
import { cn } from '@shared/lib/utils';
import { ENCAIXE_HORARIO, formatDateBR, JUSTIFICATIVA_ATRASO_MOTIVOS_FALLBACK, JUSTIFICATIVA_ATRASO_RESPONSAVEIS, normalizeBookings, normalizeMotivoAtraso, summarizeSlotBookings, toMotivoAtrasoInput, } from '@painel/lib/agendamentosCarregamento';
import { listJustificativasAtrasoAtivas } from '@painel/lib/justificativasAtrasoCadastro';
export default function AgendamentoJustificativaAtrasoModal({ open, onClose, bookings, pendingPayload, permissionPrefix = 'painel_logistica_agendamentos', onConfirm, mode = 'concluir', }) {
    const { t } = useTranslation();
    const isEdit = mode === 'edit';
    const [responsavel, setResponsavel] = useState('');
    const [motivo, setMotivo] = useState('');
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const [motivosCadastro, setMotivosCadastro] = useState([
        ...JUSTIFICATIVA_ATRASO_MOTIVOS_FALLBACK,
    ]);
    const savingRef = useRef(false);
    const list = normalizeBookings(bookings);
    const summary = summarizeSlotBookings(list);
    const booking = summary.first;
    const motivoOptions = useMemo(() => motivosCadastro.map((label) => {
        const value = normalizeMotivoAtraso(label);
        return { value, label: value };
    }), [motivosCadastro]);
    useEffect(() => {
        if (!open)
            return;
        const initialResponsavel = String(pendingPayload?.justificativa?.responsavel ||
            booking?.justificativa_atraso_responsavel ||
            '').trim();
        const initialMotivo = toMotivoAtrasoInput(pendingPayload?.justificativa?.motivo ||
            booking?.justificativa_atraso_motivo ||
            '');
        setResponsavel(isEdit && JUSTIFICATIVA_ATRASO_RESPONSAVEIS.some((o) => o.value === initialResponsavel)
            ? initialResponsavel
            : '');
        setMotivo(isEdit ? initialMotivo : '');
        setError('');
        setSaving(false);
        savingRef.current = false;
        let cancelled = false;
        (async () => {
            try {
                const ativos = await listJustificativasAtrasoAtivas();
                if (!cancelled && ativos.length)
                    setMotivosCadastro(ativos);
            }
            catch (err) {
                console.error('[JustificativaAtraso] load motivos:', err);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [
        open,
        booking?.id,
        booking?.justificativa_atraso_responsavel,
        booking?.justificativa_atraso_motivo,
        pendingPayload?.horaCarregamento,
        pendingPayload?.dataCarregamento,
        pendingPayload?.justificativa?.responsavel,
        pendingPayload?.justificativa?.motivo,
        isEdit,
    ]);
    if (!booking || !pendingPayload)
        return null;
    const horarioLabel = booking.horario === ENCAIXE_HORARIO
        ? t('painel.comercial.agendamentos.encaixe')
        : booking.horario;
    const handleSubmit = async (e) => {
        e.preventDefault();
        if (savingRef.current)
            return;
        const motivoNormalizado = normalizeMotivoAtraso(motivo);
        if (!responsavel || !motivoNormalizado) {
            setError(t('painel.comercial.agendamentos.justificativa.required'));
            return;
        }
        savingRef.current = true;
        setSaving(true);
        setError('');
        try {
            await onConfirm({
                horaCarregamento: pendingPayload.horaCarregamento,
                dataCarregamento: pendingPayload.dataCarregamento,
                justificativa: { responsavel, motivo: motivoNormalizado },
                quantidadesCarregadas: pendingPayload.quantidadesCarregadas || null,
                operador: pendingPayload.operador || null,
            });
            onClose();
        }
        catch (err) {
            setError(err?.message || t('painel.comercial.agendamentos.errors.concluirFailed'));
        }
        finally {
            savingRef.current = false;
            setSaving(false);
        }
    };
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && !saving && onClose(), children: _jsxs(DialogContent, { className: "sm:max-w-lg", children: [_jsxs(DialogHeader, { className: "space-y-2", children: [_jsxs(DialogTitle, { className: "flex items-center gap-2", children: [_jsx(AlertTriangle, { className: "h-5 w-5 text-amber-600" }), t('painel.comercial.agendamentos.justificativa.title')] }), _jsx("p", { className: "text-sm text-muted-foreground", children: isEdit
                                ? t('painel.logistica.carregamentos.editJustificativaSubtitle')
                                : t('painel.comercial.agendamentos.justificativa.subtitle') }), _jsxs("p", { className: "text-sm text-muted-foreground", children: [t('painel.comercial.agendamentos.modal.slotLabel', {
                                    date: formatDateBR(String(booking.data).slice(0, 10)),
                                    time: horarioLabel,
                                }), summary.codesLabel && summary.codesLabel !== '—'
                                    ? ` · ${summary.codesLabel}`
                                    : '', ' · ', formatDateBR(pendingPayload.dataCarregamento), " ", pendingPayload.horaCarregamento] })] }), _jsxs("form", { onSubmit: handleSubmit, className: "space-y-4", children: [_jsxs("div", { className: cn('rounded-xl border p-4 space-y-3', responsavel ? 'border-amber-300 bg-amber-50/40' : 'border-border bg-card'), children: [_jsxs("div", { className: "flex items-center gap-2", children: [_jsx("div", { className: "flex h-9 w-9 items-center justify-center rounded-lg bg-amber-100 text-amber-700", children: _jsx(Building2, { className: "h-4 w-4" }) }), _jsxs("div", { children: [_jsx("p", { className: "text-sm font-semibold text-foreground", children: t('painel.comercial.agendamentos.justificativa.responsavelTitle') }), _jsx("p", { className: "text-xs text-muted-foreground", children: t('painel.comercial.agendamentos.justificativa.responsavelHint') })] })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: t('painel.comercial.agendamentos.justificativa.responsavelLabel') }), _jsxs(Select, { value: responsavel, onValueChange: setResponsavel, disabled: saving, children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, { placeholder: t('painel.comercial.agendamentos.justificativa.responsavelPlaceholder') }) }), _jsx(SelectContent, { children: JUSTIFICATIVA_ATRASO_RESPONSAVEIS.map((opt) => (_jsx(SelectItem, { value: opt.value, children: t(opt.labelKey) }, opt.value))) })] })] })] }), _jsxs("div", { className: cn('rounded-xl border p-4 space-y-3', motivo ? 'border-[#2575D1]/30 bg-[#2575D1]/5' : 'border-border bg-card'), children: [_jsxs("div", { className: "flex items-center gap-2", children: [_jsx("div", { className: "flex h-9 w-9 items-center justify-center rounded-lg bg-blue-100 text-[#2575D1]", children: _jsx(ClipboardList, { className: "h-4 w-4" }) }), _jsxs("div", { children: [_jsx("p", { className: "text-sm font-semibold text-foreground", children: t('painel.comercial.agendamentos.justificativa.motivoTitle') }), _jsx("p", { className: "text-xs text-muted-foreground", children: t('painel.comercial.agendamentos.justificativa.motivoHint') })] })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { htmlFor: "justificativa-motivo", children: t('painel.comercial.agendamentos.justificativa.motivoLabel') }), _jsx(Combobox, { id: "justificativa-motivo", value: motivo, onValueChange: (value) => setMotivo(toMotivoAtrasoInput(value)), options: motivoOptions, placeholder: t('painel.comercial.agendamentos.justificativa.motivoPlaceholder'), disabled: saving, inputClassName: "uppercase placeholder:normal-case" })] })] }), error ? (_jsxs("div", { className: "flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive", children: [_jsx(AlertCircle, { className: "mt-0.5 h-4 w-4 shrink-0" }), _jsx("span", { children: error })] })) : null, _jsxs(DialogFooter, { children: [_jsx(Button, { type: "button", variant: "outline", onClick: onClose, disabled: saving, children: t('buttons.cancel') }), isEdit ? (_jsx(Button, { type: "submit", disabled: saving || !responsavel || !normalizeMotivoAtraso(motivo), children: saving
                                        ? t('painel.comercial.agendamentos.saving')
                                        : t('buttons.save') })) : (_jsx(Can, { anyOf: [`${permissionPrefix}.edit`, `${permissionPrefix}.view`], children: _jsx(Button, { type: "submit", disabled: saving || !responsavel || !normalizeMotivoAtraso(motivo), children: saving
                                            ? t('painel.comercial.agendamentos.saving')
                                            : t('painel.comercial.agendamentos.justificativa.confirm') }) }))] })] })] }) }));
}
