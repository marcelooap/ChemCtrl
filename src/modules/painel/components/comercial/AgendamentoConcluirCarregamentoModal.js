import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle } from 'lucide-react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import DateInputBr from '@shared/components/ui/DateInputBr';
import { Can } from '@industrializacao/lib/rbac/Can';
import { cn } from '@shared/lib/utils';
import { ENCAIXE_HORARIO, formatDateBR, isCarregamentoAtrasado, normalizeBookings, normalizeHoraHHMM, nowBrasiliaHHMM, summarizeSlotBookings, todayISO, } from '@painel/lib/agendamentosCarregamento';
import { listOperadoresAtivos } from '@transbordo/lib/operadoresCadastro';
function resolveInitialOperadorId(booking, operadores) {
    const id = String(booking?.operador_conclusao_id || '').trim();
    if (id && operadores.some((op) => op.id === id))
        return id;
    const nome = String(booking?.operador_conclusao_nome || '').trim().toLowerCase();
    if (!nome)
        return '';
    const byName = operadores.find((op) => String(op.nome || '').trim().toLowerCase() === nome);
    return byName?.id || '';
}
export default function AgendamentoConcluirCarregamentoModal({ open, onClose, bookings, permissionPrefix = 'painel_logistica_agendamentos', onConfirm, onNeedsJustificativa, mode = 'concluir', }) {
    const { t } = useTranslation();
    const isEdit = mode === 'edit';
    const [horaCarregamento, setHoraCarregamento] = useState('');
    const [dataCarregamento, setDataCarregamento] = useState('');
    const [operadores, setOperadores] = useState([]);
    const [operadorId, setOperadorId] = useState('');
    const [loadingOperadores, setLoadingOperadores] = useState(false);
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const savingRef = useRef(false);
    const list = normalizeBookings(bookings);
    const summary = summarizeSlotBookings(list);
    const booking = summary.first;
    const cargaKey = list.map((row) => row.saida_id).filter(Boolean).join('|');
    const selectedOperador = operadores.find((op) => op.id === operadorId) || null;
    useEffect(() => {
        if (!open)
            return;
        const initialHora = (isEdit && normalizeHoraHHMM(booking?.hora_carregamento)) || nowBrasiliaHHMM();
        const initialData = (isEdit && String(booking?.data_carregamento || '').slice(0, 10)) || todayISO();
        setHoraCarregamento(initialHora);
        setDataCarregamento(/^\d{4}-\d{2}-\d{2}$/.test(initialData) ? initialData : todayISO());
        setOperadorId('');
        setError('');
        setSaving(false);
        savingRef.current = false;
        let cancelled = false;
        setLoadingOperadores(true);
        listOperadoresAtivos({ setor: 'Logística' })
            .then((rows) => {
            if (cancelled)
                return;
            const listOps = rows || [];
            setOperadores(listOps);
            if (isEdit) {
                setOperadorId(resolveInitialOperadorId(booking, listOps));
            }
        })
            .catch(() => {
            if (!cancelled)
                setOperadores([]);
        })
            .finally(() => {
            if (!cancelled)
                setLoadingOperadores(false);
        });
        return () => {
            cancelled = true;
        };
    }, [open, cargaKey, isEdit, booking?.id, booking?.hora_carregamento, booking?.data_carregamento, booking?.operador_conclusao_id, booking?.operador_conclusao_nome]);
    if (!booking)
        return null;
    const horarioLabel = booking.horario === ENCAIXE_HORARIO
        ? t('painel.comercial.agendamentos.encaixe')
        : booking.horario;
    const handleSubmit = async (e) => {
        e.preventDefault();
        if (savingRef.current)
            return;
        if (!selectedOperador?.nome) {
            setError(t('painel.comercial.agendamentos.concluir.operadorRequired'));
            return;
        }
        savingRef.current = true;
        setSaving(true);
        setError('');
        try {
            const dataIso = String(dataCarregamento || '').slice(0, 10);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(dataIso)) {
                throw new Error(t('painel.comercial.agendamentos.errors.dataCarregamento'));
            }
            const atrasado = isCarregamentoAtrasado({
                horarioAgendado: booking.horario,
                horaCarregamento,
                dataAgendada: String(booking.data).slice(0, 10),
                dataCarregamento: dataIso,
            });
            if (atrasado) {
                onNeedsJustificativa?.({
                    horaCarregamento,
                    dataCarregamento: dataIso,
                    operador: selectedOperador,
                });
                onClose();
                return;
            }
            await onConfirm({
                horaCarregamento,
                dataCarregamento: dataIso,
                justificativa: null,
                operador: selectedOperador,
            });
            onClose();
        }
        catch (err) {
            setError(err?.message ||
                (isEdit
                    ? t('painel.logistica.carregamentos.editErrorDescription')
                    : t('painel.comercial.agendamentos.errors.concluirFailed')));
        }
        finally {
            savingRef.current = false;
            setSaving(false);
        }
    };
    const canLiberar = Boolean(selectedOperador?.nome) && !saving;
    const submitButton = (_jsx(Button, { type: "submit", disabled: !canLiberar, children: saving
            ? t('painel.comercial.agendamentos.saving')
            : isEdit
                ? t('buttons.save')
                : t('painel.comercial.agendamentos.concluir.confirm') }));
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && !saving && onClose(), children: _jsxs(DialogContent, { className: "sm:max-w-lg", children: [_jsxs(DialogHeader, { children: [_jsx(DialogTitle, { children: isEdit
                                ? t('painel.logistica.carregamentos.editTitle')
                                : t('painel.comercial.agendamentos.concluir.title') }), _jsxs("p", { className: "text-sm text-muted-foreground", children: [t('painel.comercial.agendamentos.modal.slotLabel', {
                                    date: formatDateBR(String(booking.data).slice(0, 10)),
                                    time: horarioLabel,
                                }), summary.codesLabel && summary.codesLabel !== '—'
                                    ? ` · ${summary.codesLabel}`
                                    : ''] })] }), _jsxs("form", { onSubmit: handleSubmit, className: "space-y-4", children: [_jsxs("div", { className: "grid grid-cols-1 gap-4 sm:grid-cols-2", children: [_jsxs("div", { className: "space-y-2", children: [_jsxs(Label, { htmlFor: "ag-data-carregamento", children: [t('painel.comercial.agendamentos.concluir.dataLabel'), _jsx("span", { className: "text-destructive", children: " *" })] }), _jsx(DateInputBr, { value: dataCarregamento, onChange: setDataCarregamento })] }), _jsxs("div", { className: "space-y-2", children: [_jsxs(Label, { htmlFor: "ag-hora-carregamento", children: [t('painel.comercial.agendamentos.concluir.horaLabel'), _jsx("span", { className: "text-destructive", children: " *" })] }), _jsx(Input, { id: "ag-hora-carregamento", type: "time", step: 60, value: horaCarregamento, onChange: (e) => setHoraCarregamento(e.target.value), required: true, className: "tabular-nums" })] })] }), _jsx("p", { className: "text-xs text-muted-foreground", children: isEdit
                                ? t('painel.logistica.carregamentos.editDataHoraHint')
                                : t('painel.comercial.agendamentos.concluir.dataHoraHint') }), _jsxs("div", { className: "space-y-2", children: [_jsxs(Label, { children: [t('painel.comercial.agendamentos.concluir.operadorLabel'), _jsx("span", { className: "text-destructive", children: " *" })] }), loadingOperadores ? (_jsx("p", { className: "text-sm text-muted-foreground", children: t('painel.comercial.agendamentos.concluir.operadorLoading') })) : operadores.length === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground", children: t('painel.comercial.agendamentos.concluir.operadorEmpty') })) : (_jsx("div", { className: "flex flex-wrap gap-2", children: operadores.map((op) => {
                                        const selected = op.id === operadorId;
                                        return (_jsx("button", { type: "button", onClick: () => setOperadorId(op.id), disabled: saving, className: cn('rounded-md border px-3 py-1.5 text-sm font-medium transition-colors', selected
                                                ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                                                : 'border-border bg-card text-foreground hover:bg-muted/60'), children: op.nome }, op.id));
                                    }) }))] }), error ? (_jsxs("div", { className: "flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive", children: [_jsx(AlertCircle, { className: "w-4 h-4 mt-0.5 shrink-0" }), _jsx("span", { children: error })] })) : null, _jsxs(DialogFooter, { children: [_jsx(Button, { type: "button", variant: "outline", onClick: onClose, disabled: saving, children: t('buttons.cancel') }), isEdit ? (submitButton) : (_jsx(Can, { anyOf: [`${permissionPrefix}.edit`, `${permissionPrefix}.view`], children: submitButton }))] })] })] }) }));
}
