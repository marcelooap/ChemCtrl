import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp, Pencil, Save, Trash2, X } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import DateInputBr from '@shared/components/ui/DateInputBr';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from '@shared/components/ui/alert-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from '@shared/components/ui/select';
import { Can } from '@industrializacao/lib/rbac/Can';
import { CAPACIDADES_NOMINAIS_PADRAO, formatTarifaRate, getTarifasVigentesPorCapacidade, parseRateInput, rateInputValue, todayISO, } from '@painel/lib/faturamentoTarifasVasilhames';
function formatDateBR(iso) {
    const s = String(iso || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s))
        return '—';
    const [y, m, d] = s.split('-');
    return `${d}/${m}/${y}`;
}
function formatCapacidade(litros) {
    const n = Number(litros);
    if (!Number.isFinite(n))
        return '—';
    return `${n.toLocaleString('pt-BR')} L`;
}
export default function FaturamentoVasilhamesTarifasPanel({ tarifas = [], saving = false, canManageHistory = false, onSave, onDelete, }) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [capacidade, setCapacidade] = useState(String(CAPACIDADES_NOMINAIS_PADRAO[0]));
    const [tarifa, setTarifa] = useState('');
    const [vigencia, setVigencia] = useState(todayISO());
    const [vigenciaFim, setVigenciaFim] = useState('');
    const [editingId, setEditingId] = useState(null);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const vigentes = useMemo(() => getTarifasVigentesPorCapacidade(tarifas), [tarifas]);
    const vigenteSummary = useMemo(() => {
        const parts = CAPACIDADES_NOMINAIS_PADRAO.map((cap) => {
            const row = vigentes.get(cap);
            if (!row)
                return null;
            return `${formatCapacidade(cap)} ${formatTarifaRate(row.tarifa_diaria)}`;
        }).filter(Boolean);
        return parts.join(' · ');
    }, [vigentes]);
    useEffect(() => {
        if (editingId)
            return;
        const row = vigentes.get(Number(capacidade));
        setTarifa(row ? rateInputValue(row.tarifa_diaria) : '');
    }, [vigentes, capacidade, editingId]);
    const resetForm = () => {
        setEditingId(null);
        setVigencia(todayISO());
        setVigenciaFim('');
        setCapacidade(String(CAPACIDADES_NOMINAIS_PADRAO[0]));
        const row = vigentes.get(CAPACIDADES_NOMINAIS_PADRAO[0]);
        setTarifa(row ? rateInputValue(row.tarifa_diaria) : '');
    };
    const handleEdit = (row) => {
        if (!row)
            return;
        setOpen(true);
        setEditingId(row.id || null);
        setCapacidade(String(row.capacidade_litros));
        setVigencia(row.vigencia_inicio || todayISO());
        setVigenciaFim(row.vigencia_fim || '');
        setTarifa(rateInputValue(row.tarifa_diaria));
    };
    const handleSave = async () => {
        const ok = await onSave?.({
            id: editingId || undefined,
            capacidade_litros: Number(capacidade),
            tarifa_diaria: parseRateInput(tarifa),
            vigencia_inicio: vigencia || todayISO(),
            vigencia_fim: vigenciaFim || null,
        });
        if (ok !== false)
            resetForm();
    };
    const handleConfirmDelete = async () => {
        if (!deleteTarget?.id)
            return;
        const target = deleteTarget;
        const ok = await onDelete?.(target);
        if (ok === false)
            return;
        setDeleteTarget(null);
        if (editingId && target.id === editingId)
            resetForm();
    };
    const capacidadeOptions = useMemo(() => {
        const set = new Set(CAPACIDADES_NOMINAIS_PADRAO.map(Number));
        for (const row of tarifas || []) {
            const n = Number(row.capacidade_litros);
            if (Number.isFinite(n) && n > 0)
                set.add(n);
        }
        return [...set].sort((a, b) => a - b);
    }, [tarifas]);
    return (_jsxs("div", { className: "rounded-xl border border-border bg-card shadow-sm overflow-hidden", children: [_jsxs("button", { type: "button", onClick: () => setOpen((v) => !v), className: "w-full flex items-center justify-between gap-3 px-5 py-3 text-left hover:bg-muted/40 transition-colors", children: [_jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "text-sm font-semibold text-foreground", children: t('painel.faturamentoVasilhames.tarifas.title') }), _jsx("p", { className: "text-xs text-muted-foreground mt-0.5 truncate", children: vigenteSummary
                                    ? t('painel.faturamentoVasilhames.tarifas.currentSummary', {
                                        summary: vigenteSummary,
                                    })
                                    : t('painel.faturamentoVasilhames.tarifas.subtitle') })] }), open ? (_jsx(ChevronUp, { className: "h-4 w-4 text-muted-foreground shrink-0" })) : (_jsx(ChevronDown, { className: "h-4 w-4 text-muted-foreground shrink-0" }))] }), open ? (_jsxs("div", { className: "border-t border-border px-5 py-4 space-y-4", children: [_jsx("p", { className: "text-xs text-muted-foreground", children: editingId
                            ? t('painel.faturamentoVasilhames.tarifas.editingHint')
                            : t('painel.faturamentoVasilhames.tarifas.subtitle') }), _jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3", children: [_jsxs("div", { className: "space-y-1", children: [_jsx(Label, { className: "text-[11px] text-muted-foreground", children: t('painel.faturamentoVasilhames.tarifas.capacidade') }), _jsxs(Select, { value: capacidade, onValueChange: setCapacidade, disabled: Boolean(editingId), children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, {}) }), _jsx(SelectContent, { children: capacidadeOptions.map((cap) => (_jsx(SelectItem, { value: String(cap), children: formatCapacidade(cap) }, cap))) })] })] }), _jsxs("div", { className: "space-y-1", children: [_jsx(Label, { className: "text-[11px] text-muted-foreground", children: t('painel.faturamentoVasilhames.tarifas.tarifaDiaria') }), _jsx(Input, { value: tarifa, onChange: (e) => setTarifa(e.target.value), inputMode: "decimal" })] }), _jsxs("div", { className: "space-y-1", children: [_jsx(Label, { className: "text-[11px] text-muted-foreground", children: t('painel.faturamentoVasilhames.tarifas.vigenciaInicio') }), _jsx(DateInputBr, { value: vigencia, onChange: setVigencia })] }), _jsxs("div", { className: "space-y-1", children: [_jsx(Label, { className: "text-[11px] text-muted-foreground", children: t('painel.faturamentoVasilhames.tarifas.vigenciaFim') }), _jsx(DateInputBr, { value: vigenciaFim, onChange: setVigenciaFim })] })] }), _jsx(Can, { permission: "painel_faturamento.edit", children: _jsxs("div", { className: "flex justify-end gap-2", children: [editingId ? (_jsxs(Button, { type: "button", variant: "outline", onClick: resetForm, disabled: saving, className: "gap-2", children: [_jsx(X, { className: "h-4 w-4" }), t('painel.faturamentoVasilhames.tarifas.cancelEdit')] })) : null, _jsxs(Button, { type: "button", onClick: handleSave, disabled: saving, className: "gap-2", children: [_jsx(Save, { className: "h-4 w-4" }), saving
                                            ? t('painel.faturamentoVasilhames.tarifas.saving')
                                            : editingId
                                                ? t('painel.faturamentoVasilhames.tarifas.update')
                                                : t('painel.faturamentoVasilhames.tarifas.save')] })] }) }), _jsxs("div", { children: [_jsx("p", { className: "text-xs font-semibold text-foreground mb-2", children: t('painel.faturamentoVasilhames.tarifas.history') }), tarifas.length === 0 ? (_jsx("p", { className: "text-xs text-muted-foreground", children: t('painel.faturamentoVasilhames.tarifas.emptyHistory') })) : (_jsx("div", { className: "overflow-x-auto rounded-lg border border-border", children: _jsxs("table", { className: "w-full text-xs", children: [_jsx("thead", { className: "bg-muted/50 text-muted-foreground", children: _jsxs("tr", { children: [_jsx("th", { className: "px-3 py-2 text-left font-medium", children: t('painel.faturamentoVasilhames.tarifas.capacidade') }), _jsx("th", { className: "px-3 py-2 text-left font-medium", children: t('painel.faturamentoVasilhames.tarifas.vigenciaInicio') }), _jsx("th", { className: "px-3 py-2 text-left font-medium", children: t('painel.faturamentoVasilhames.tarifas.vigenciaFim') }), _jsx("th", { className: "px-3 py-2 text-right font-medium", children: t('painel.faturamentoVasilhames.tarifas.tarifaDiaria') }), canManageHistory ? (_jsx("th", { className: "px-3 py-2 text-right font-medium w-[1%] whitespace-nowrap", children: t('painel.faturamentoVasilhames.tarifas.actions') })) : null] }) }), _jsx("tbody", { children: tarifas.map((row) => (_jsxs("tr", { className: `border-t border-border ${editingId && row.id === editingId ? 'bg-primary/5' : ''}`, children: [_jsx("td", { className: "px-3 py-2", children: formatCapacidade(row.capacidade_litros) }), _jsx("td", { className: "px-3 py-2", children: formatDateBR(row.vigencia_inicio) }), _jsx("td", { className: "px-3 py-2", children: row.vigencia_fim ? formatDateBR(row.vigencia_fim) : '—' }), _jsx("td", { className: "px-3 py-2 text-right tabular-nums", children: formatTarifaRate(row.tarifa_diaria) }), canManageHistory ? (_jsx("td", { className: "px-2 py-1.5 text-right whitespace-nowrap", children: _jsxs("div", { className: "inline-flex items-center gap-1", children: [_jsx(Button, { type: "button", variant: "ghost", size: "icon", className: "h-7 w-7", title: t('painel.faturamentoVasilhames.tarifas.edit'), onClick: () => handleEdit(row), disabled: saving, children: _jsx(Pencil, { className: "h-3.5 w-3.5" }) }), _jsx(Button, { type: "button", variant: "ghost", size: "icon", className: "h-7 w-7 text-destructive hover:text-destructive", title: t('painel.faturamentoVasilhames.tarifas.delete'), onClick: () => setDeleteTarget(row), disabled: saving || tarifas.length <= 1, children: _jsx(Trash2, { className: "h-3.5 w-3.5" }) })] }) })) : null] }, row.id || `${row.capacidade_litros}-${row.vigencia_inicio}`))) })] }) }))] })] })) : null, _jsx(AlertDialog, { open: Boolean(deleteTarget), onOpenChange: (next) => {
                    if (!next)
                        setDeleteTarget(null);
                }, children: _jsxs(AlertDialogContent, { children: [_jsxs(AlertDialogHeader, { children: [_jsx(AlertDialogTitle, { children: t('painel.faturamentoVasilhames.tarifas.deleteTitle') }), _jsx(AlertDialogDescription, { children: t('painel.faturamentoVasilhames.tarifas.deleteDescription', {
                                        capacidade: formatCapacidade(deleteTarget?.capacidade_litros),
                                        date: formatDateBR(deleteTarget?.vigencia_inicio),
                                    }) })] }), _jsxs(AlertDialogFooter, { children: [_jsx(AlertDialogCancel, { disabled: saving, children: t('painel.faturamentoVasilhames.tarifas.cancelEdit') }), _jsx(AlertDialogAction, { onClick: handleConfirmDelete, disabled: saving, className: "bg-destructive text-destructive-foreground hover:bg-destructive/90", children: t('painel.faturamentoVasilhames.tarifas.delete') })] })] }) })] }));
}
