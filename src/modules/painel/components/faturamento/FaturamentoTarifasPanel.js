import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp, Pencil, Save, Trash2, X } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import DateInputBr from '@shared/components/ui/DateInputBr';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from '@shared/components/ui/alert-dialog';
import { Can } from '@industrializacao/lib/rbac/Can';
import { formatTarifaRate, parseRateInput, rateInputValue, todayISO, } from '@painel/lib/faturamentoTarifas';
/**
 * Painel de tarifas vigentes + histórico (editar/excluir só para admin autorizado).
 */
export default function FaturamentoTarifasPanel({ tarifas = [], clientes = [], vigente, saving = false, canManageHistory = false, onSave, onDelete, }) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [cliente, setCliente] = useState('');
    const [mov, setMov] = useState('');
    const [tenda, setTenda] = useState('');
    const [patio, setPatio] = useState('');
    const [vigencia, setVigencia] = useState(todayISO());
    const [editingId, setEditingId] = useState(null);
    const [deleteTarget, setDeleteTarget] = useState(null);
    useEffect(() => {
        if (editingId)
            return;
        if (!vigente)
            return;
        setCliente(vigente.cliente || '');
        setMov(rateInputValue(vigente.movimentacao_palete));
        setTenda(rateInputValue(vigente.armazenagem_tenda));
        setPatio(rateInputValue(vigente.armazenagem_patio));
    }, [vigente, editingId]);
    const resetFormFromVigente = () => {
        setEditingId(null);
        setVigencia(todayISO());
        if (!vigente) {
            setCliente('');
            setMov('');
            setTenda('');
            setPatio('');
            return;
        }
        setCliente(vigente.cliente || '');
        setMov(rateInputValue(vigente.movimentacao_palete));
        setTenda(rateInputValue(vigente.armazenagem_tenda));
        setPatio(rateInputValue(vigente.armazenagem_patio));
    };
    const handleEdit = (row) => {
        if (!row)
            return;
        setOpen(true);
        setEditingId(row.id || null);
        setCliente(row.cliente || '');
        setVigencia(row.vigencia_inicio || todayISO());
        setMov(rateInputValue(row.movimentacao_palete));
        setTenda(rateInputValue(row.armazenagem_tenda));
        setPatio(rateInputValue(row.armazenagem_patio));
    };
    const handleSave = async () => {
        const ok = await onSave?.({
            id: editingId || undefined,
            cliente: cliente || null,
            vigencia_inicio: vigencia || todayISO(),
            movimentacao_palete: parseRateInput(mov),
            armazenagem_tenda: parseRateInput(tenda),
            armazenagem_patio: parseRateInput(patio),
        });
        if (ok !== false) {
            setEditingId(null);
            setVigencia(todayISO());
        }
    };
    const handleConfirmDelete = async () => {
        if (!deleteTarget?.id)
            return;
        const target = deleteTarget;
        const ok = await onDelete?.(target);
        if (ok === false)
            return;
        setDeleteTarget(null);
        if (editingId && target.id === editingId) {
            resetFormFromVigente();
        }
    };
    return (_jsxs("div", { className: "rounded-xl border border-border bg-card shadow-sm overflow-hidden", children: [_jsxs("button", { type: "button", onClick: () => setOpen((v) => !v), className: "w-full flex items-center justify-between gap-3 px-5 py-3 text-left hover:bg-muted/40 transition-colors", children: [_jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "text-sm font-semibold text-foreground", children: t('painel.faturamento.tarifas.title') }), _jsxs("p", { className: "text-xs text-muted-foreground mt-0.5 truncate", children: [vigente?.vigencia_inicio
                                        ? t('painel.faturamento.tarifas.current', {
                                            date: formatDateBR(vigente.vigencia_inicio),
                                        })
                                        : t('painel.faturamento.tarifas.subtitle'), vigente
                                        ? ` · ${formatTarifaRate(vigente.movimentacao_palete)} / ${formatTarifaRate(vigente.armazenagem_tenda)} / ${formatTarifaRate(vigente.armazenagem_patio)}`
                                        : ''] })] }), open ? (_jsx(ChevronUp, { className: "h-4 w-4 text-muted-foreground shrink-0" })) : (_jsx(ChevronDown, { className: "h-4 w-4 text-muted-foreground shrink-0" }))] }), open ? (_jsxs("div", { className: "border-t border-border px-5 py-4 space-y-4", children: [_jsx("p", { className: "text-xs text-muted-foreground", children: editingId
                            ? t('painel.faturamento.tarifas.editingHint')
                            : t('painel.faturamento.tarifas.subtitle') }), _jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3", children: [_jsxs("div", { className: "space-y-1", children: [_jsx(Label, { className: "text-[11px] text-muted-foreground", children: "Cliente" }), _jsxs("select", { value: cliente, onChange: (e) => setCliente(e.target.value), className: "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring", children: [_jsx("option", { value: "", children: "Todos (padr\u00E3o)" }), (clientes || []).map((c) => {
                                                const nome = c?.nome || c?.cliente_nome || '';
                                                if (!nome)
                                                    return null;
                                                return (_jsx("option", { value: nome, children: nome }, c.id || nome));
                                            })] })] }), _jsxs("div", { className: "space-y-1", children: [_jsx(Label, { className: "text-[11px] text-muted-foreground", children: t('painel.faturamento.tarifas.movimentacao') }), _jsx(Input, { value: mov, onChange: (e) => setMov(e.target.value), inputMode: "decimal" })] }), _jsxs("div", { className: "space-y-1", children: [_jsx(Label, { className: "text-[11px] text-muted-foreground", children: t('painel.faturamento.tarifas.tenda') }), _jsx(Input, { value: tenda, onChange: (e) => setTenda(e.target.value), inputMode: "decimal" })] }), _jsxs("div", { className: "space-y-1", children: [_jsx(Label, { className: "text-[11px] text-muted-foreground", children: t('painel.faturamento.tarifas.patio') }), _jsx(Input, { value: patio, onChange: (e) => setPatio(e.target.value), inputMode: "decimal" })] }), _jsxs("div", { className: "space-y-1", children: [_jsx(Label, { className: "text-[11px] text-muted-foreground", children: t('painel.faturamento.tarifas.vigencia') }), _jsx(DateInputBr, { value: vigencia, onChange: setVigencia })] })] }), _jsx(Can, { permission: "painel_faturamento.edit", children: _jsxs("div", { className: "flex justify-end gap-2", children: [editingId ? (_jsxs(Button, { type: "button", variant: "outline", onClick: resetFormFromVigente, disabled: saving, className: "gap-2", children: [_jsx(X, { className: "h-4 w-4" }), t('painel.faturamento.tarifas.cancelEdit')] })) : null, _jsxs(Button, { type: "button", onClick: handleSave, disabled: saving, className: "gap-2", children: [_jsx(Save, { className: "h-4 w-4" }), saving
                                            ? t('painel.faturamento.tarifas.saving')
                                            : editingId
                                                ? t('painel.faturamento.tarifas.update')
                                                : t('painel.faturamento.tarifas.save')] })] }) }), _jsxs("div", { children: [_jsx("p", { className: "text-xs font-semibold text-foreground mb-2", children: t('painel.faturamento.tarifas.history') }), tarifas.length === 0 ? (_jsx("p", { className: "text-xs text-muted-foreground", children: t('painel.faturamento.tarifas.emptyHistory') })) : (_jsx("div", { className: "overflow-x-auto rounded-lg border border-border", children: _jsxs("table", { className: "w-full text-xs", children: [_jsx("thead", { className: "bg-muted/50 text-muted-foreground", children: _jsxs("tr", { children: [_jsx("th", { className: "px-3 py-2 text-left font-medium", children: t('painel.faturamento.tarifas.vigencia') }), _jsx("th", { className: "px-3 py-2 text-left font-medium", children: "Cliente" }), _jsx("th", { className: "px-3 py-2 text-right font-medium", children: t('painel.faturamento.tarifas.movimentacao') }), _jsx("th", { className: "px-3 py-2 text-right font-medium", children: t('painel.faturamento.tarifas.tenda') }), _jsx("th", { className: "px-3 py-2 text-right font-medium", children: t('painel.faturamento.tarifas.patio') }), canManageHistory ? (_jsx("th", { className: "px-3 py-2 text-right font-medium w-[1%] whitespace-nowrap", children: t('painel.faturamento.tarifas.actions') })) : null] }) }), _jsx("tbody", { children: tarifas.map((row) => (_jsxs("tr", { className: `border-t border-border ${editingId && row.id === editingId ? 'bg-primary/5' : ''}`, children: [_jsx("td", { className: "px-3 py-2", children: formatDateBR(row.vigencia_inicio) }), _jsx("td", { className: "px-3 py-2", children: row.cliente || 'Todos (padrão)' }), _jsx("td", { className: "px-3 py-2 text-right tabular-nums", children: formatTarifaRate(row.movimentacao_palete) }), _jsx("td", { className: "px-3 py-2 text-right tabular-nums", children: formatTarifaRate(row.armazenagem_tenda) }), _jsx("td", { className: "px-3 py-2 text-right tabular-nums", children: formatTarifaRate(row.armazenagem_patio) }), canManageHistory ? (_jsx("td", { className: "px-2 py-1.5 text-right whitespace-nowrap", children: _jsxs("div", { className: "inline-flex items-center gap-1", children: [_jsx(Button, { type: "button", variant: "ghost", size: "icon", className: "h-7 w-7", title: t('painel.faturamento.tarifas.edit'), onClick: () => handleEdit(row), disabled: saving, children: _jsx(Pencil, { className: "h-3.5 w-3.5" }) }), _jsx(Button, { type: "button", variant: "ghost", size: "icon", className: "h-7 w-7 text-destructive hover:text-destructive", title: t('painel.faturamento.tarifas.delete'), onClick: () => setDeleteTarget(row), disabled: saving || tarifas.length <= 1, children: _jsx(Trash2, { className: "h-3.5 w-3.5" }) })] }) })) : null] }, row.id || row.vigencia_inicio))) })] }) }))] })] })) : null, _jsx(AlertDialog, { open: Boolean(deleteTarget), onOpenChange: (next) => {
                    if (!next)
                        setDeleteTarget(null);
                }, children: _jsxs(AlertDialogContent, { children: [_jsxs(AlertDialogHeader, { children: [_jsx(AlertDialogTitle, { children: t('painel.faturamento.tarifas.deleteTitle') }), _jsx(AlertDialogDescription, { children: t('painel.faturamento.tarifas.deleteDescription', {
                                        date: formatDateBR(deleteTarget?.vigencia_inicio),
                                    }) })] }), _jsxs(AlertDialogFooter, { children: [_jsx(AlertDialogCancel, { disabled: saving, children: t('painel.faturamento.tarifas.cancelEdit') }), _jsx(AlertDialogAction, { onClick: handleConfirmDelete, disabled: saving, className: "bg-destructive text-destructive-foreground hover:bg-destructive/90", children: t('painel.faturamento.tarifas.delete') })] })] }) })] }));
}
function formatDateBR(iso) {
    const s = String(iso || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s))
        return '—';
    const [y, m, d] = s.split('-');
    return `${d}/${m}/${y}`;
}
