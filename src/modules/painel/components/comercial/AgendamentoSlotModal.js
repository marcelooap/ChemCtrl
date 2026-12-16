import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { formatMass } from '@transbordo/lib/format';
import { Can } from '@industrializacao/lib/rbac/Can';
import { ENCAIXE_HORARIO, formatDateBR, normalizeBookings, listLinhasSlotSaida, summarizeSlotBookings, } from '@painel/lib/agendamentosCarregamento';
export default function AgendamentoSlotModal({ open, onClose, slot, bookings = [], saidas = [], scheduledSaidaIds = new Set(), permissionPrefix = 'painel_comercial_agendamentos', onBook, }) {
    const { t } = useTranslation();
    const [search, setSearch] = useState('');
    const [selectedIds, setSelectedIds] = useState(() => new Set());
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const savingRef = useRef(false);
    const slotBookings = normalizeBookings(bookings);
    const summary = summarizeSlotBookings(slotBookings);
    const occupied = slotBookings.length > 0;
    const slotSaidaKey = slotBookings
        .map((b) => String(b.saida_id || ''))
        .filter(Boolean)
        .sort()
        .join(',');
    const slotSaidaIds = useMemo(() => new Set(slotSaidaKey ? slotSaidaKey.split(',') : []), [slotSaidaKey]);
    useEffect(() => {
        if (!open)
            return;
        setSearch('');
        setError('');
        setSaving(false);
        savingRef.current = false;
        setSelectedIds(new Set(slotSaidaKey ? slotSaidaKey.split(',') : []));
    }, [open, slot?.key, slotSaidaKey]);
    const availableSaidas = useMemo(() => {
        return (saidas || []).filter((s) => {
            if (!s?.id)
                return false;
            if (slotSaidaIds.has(String(s.id)))
                return true;
            return !scheduledSaidaIds.has(String(s.id));
        });
    }, [saidas, scheduledSaidaIds, slotSaidaIds]);
    const filteredSaidas = useMemo(() => {
        const base = occupied
            ? availableSaidas.filter((s) => slotSaidaIds.has(String(s.id)))
            : availableSaidas;
        const q = search.trim().toLowerCase();
        if (!q)
            return base;
        return base.filter((s) => {
            const linhas = listLinhasSlotSaida(s);
            const hay = [
                s.codigo,
                s.cliente_nome,
                s.pedido_cliente,
                ...linhas.flatMap((linha) => [linha.produto, linha.vasilhame]),
            ]
                .join(' ')
                .toLowerCase();
            return hay.includes(q);
        });
    }, [availableSaidas, search, occupied, slotSaidaIds]);
    const pedidosClienteLabel = useMemo(() => {
        if (!occupied)
            return '';
        const pedidos = [];
        const seen = new Set();
        for (const s of availableSaidas || []) {
            if (!slotSaidaIds.has(String(s.id)))
                continue;
            const pedido = String(s?.pedido_cliente || '').trim();
            if (!pedido)
                continue;
            const key = pedido.toLowerCase();
            if (seen.has(key))
                continue;
            seen.add(key);
            pedidos.push(pedido);
        }
        return pedidos.join(', ');
    }, [availableSaidas, occupied, slotSaidaIds]);
    if (!slot)
        return null;
    const horarioLabel = slot.horario === ENCAIXE_HORARIO
        ? t('painel.comercial.agendamentos.encaixe')
        : slot.horario;
    const isEncaixe = slot.tipo === 'encaixe' || slot.horario === ENCAIXE_HORARIO;
    // Uma saída por horário regular; no encaixe, uma saída por card.
    const selectSaida = (saidaId) => {
        const key = String(saidaId);
        setSelectedIds((prev) => {
            if (prev.has(key) && prev.size === 1)
                return new Set();
            return new Set([key]);
        });
    };
    const handleBook = async () => {
        if (savingRef.current)
            return;
        const selected = availableSaidas.filter((s) => selectedIds.has(String(s.id)));
        if (selected.length === 0) {
            setError(t('painel.comercial.agendamentos.errors.selectSaida'));
            return;
        }
        if (selected.length > 1) {
            setError(t('painel.comercial.agendamentos.errors.singleSaida'));
            return;
        }
        savingRef.current = true;
        setSaving(true);
        setError('');
        try {
            await onBook(selected);
            onClose();
        }
        catch (err) {
            setError(err?.message || t('painel.comercial.agendamentos.errors.saveFailed'));
        }
        finally {
            savingRef.current = false;
            setSaving(false);
        }
    };
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && !saving && onClose(), children: _jsxs(DialogContent, { className: "sm:max-w-4xl max-h-[90vh] overflow-y-auto", children: [_jsxs(DialogHeader, { children: [_jsx(DialogTitle, { children: occupied
                                ? t('painel.comercial.agendamentos.modal.editTitle')
                                : t('painel.comercial.agendamentos.modal.title') }), _jsxs("p", { className: "text-sm text-muted-foreground", children: [t('painel.comercial.agendamentos.modal.slotLabel', {
                                    date: formatDateBR(slot.dateIso),
                                    time: horarioLabel,
                                }), pedidosClienteLabel
                                    ? ` · ${t('painel.comercial.agendamentos.modal.pedidoCliente', {
                                        pedido: pedidosClienteLabel,
                                    })}`
                                    : null] })] }), occupied ? (_jsxs("div", { className: "rounded-lg border border-red-200 bg-red-50/70 px-3 py-2.5 text-sm", children: [_jsxs("p", { className: "text-xs font-medium uppercase tracking-wide text-red-700/80", children: [t('painel.comercial.agendamentos.occupied'), ' · ', t('painel.comercial.agendamentos.saidasCount', { count: summary.count })] }), _jsx("p", { className: "mt-0.5 font-semibold text-red-900", children: summary.codesLabel }), _jsx("p", { className: "text-xs text-red-800/80", children: summary.clientesLabel })] })) : null, occupied ? null : (_jsx("p", { className: "text-xs text-muted-foreground", children: isEncaixe
                        ? t('painel.comercial.agendamentos.modal.encaixeSingleHint')
                        : t('painel.comercial.agendamentos.modal.singleHint') })), _jsxs("div", { className: "relative", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { value: search, onChange: (e) => setSearch(e.target.value), placeholder: t('painel.comercial.agendamentos.modal.searchPlaceholder'), className: "pl-10", autoFocus: true })] }), _jsx("div", { className: "rounded-lg border border-border overflow-hidden", children: _jsx("div", { className: "max-h-[320px] overflow-y-auto", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0", children: [occupied ? null : _jsx("th", { className: "w-10 px-3 py-2" }), _jsx("th", { className: "px-3 py-2 font-medium", children: t('painel.comercial.agendamentos.columns.codigo') }), _jsx("th", { className: "px-3 py-2 font-medium", children: t('painel.comercial.agendamentos.columns.cliente') }), _jsx("th", { className: "px-3 py-2 font-medium", children: t('painel.comercial.agendamentos.columns.produto') }), _jsx("th", { className: "px-3 py-2 font-medium whitespace-nowrap", children: t('painel.comercial.agendamentos.columns.vasilhame') }), _jsx("th", { className: "px-3 py-2 font-medium text-right", children: t('painel.comercial.agendamentos.columns.quantidade') })] }) }), _jsx("tbody", { children: filteredSaidas.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: occupied ? 5 : 6, className: "px-3 py-8 text-center text-muted-foreground", children: t('painel.comercial.agendamentos.modal.emptySaidas') }) })) : (filteredSaidas.flatMap((s) => {
                                        const checked = selectedIds.has(String(s.id));
                                        const lines = listLinhasSlotSaida(s);
                                        const rowTone = occupied
                                            ? ''
                                            : checked
                                                ? 'cursor-pointer bg-primary/5'
                                                : 'cursor-pointer hover:bg-muted/40';
                                        return lines.map((linha, index) => (_jsxs("tr", { onClick: occupied ? undefined : () => selectSaida(s.id), className: `border-b border-border last:border-0 transition-colors ${rowTone}`, children: [occupied ? null : (_jsx("td", { className: "px-3 py-2.5", children: _jsx("input", { type: "radio", name: "agendamento-saida", checked: checked, onChange: () => selectSaida(s.id), onClick: (e) => e.stopPropagation(), className: "accent-primary", "aria-label": s.codigo || s.id }) })), _jsx("td", { className: "px-3 py-2.5 font-medium text-primary", children: s.codigo || '—' }), _jsx("td", { className: "px-3 py-2.5 text-foreground", children: s.cliente_nome || '—' }), _jsx("td", { className: `px-3 py-2.5 ${linha.aguardando
                                                        ? 'text-muted-foreground text-center'
                                                        : 'text-muted-foreground'}`, children: linha.produto }), _jsx("td", { className: `px-3 py-2.5 whitespace-nowrap ${linha.vasilhame === '—' ? 'text-muted-foreground' : 'text-foreground'}`, children: linha.vasilhame }), _jsx("td", { className: "px-3 py-2.5 text-right tabular-nums", children: formatMass(linha.quantidade, { empty: '—' }) })] }, `${s.id}-${linha.vasilhame}-${index}`)));
                                    })) })] }) }) }), error ? (_jsxs("div", { className: "flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive", children: [_jsx(AlertCircle, { className: "w-4 h-4 mt-0.5 shrink-0" }), _jsx("span", { children: error })] })) : null, occupied ? null : (_jsx(DialogFooter, { className: "gap-2 sm:justify-end", children: _jsxs("div", { className: "flex gap-2", children: [_jsx(Button, { type: "button", variant: "outline", onClick: onClose, disabled: saving, children: t('buttons.cancel') }), _jsx(Can, { anyOf: [`${permissionPrefix}.create`, `${permissionPrefix}.view`], children: _jsx(Button, { type: "button", onClick: handleBook, disabled: saving || selectedIds.size === 0, children: saving
                                        ? t('painel.comercial.agendamentos.saving')
                                        : t('painel.comercial.agendamentos.modal.confirm') }) })] }) }))] }) }));
}
