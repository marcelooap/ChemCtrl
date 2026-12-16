import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pencil, Plus, Search, ClipboardList, Copy, Trash2 } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { RowActionButton } from '@shared/components/ui/RowActionButton';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import { useToast } from '@shared/components/ui/use-toast';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, } from '@shared/components/ui/dialog';
import ConfirmDialog from '@shared/components/ConfirmDialog';
import ConfigBackLink from '@painel/components/configuracao/ConfigBackLink';
import { toMotivoAtrasoInput, normalizeMotivoAtraso } from '@painel/lib/agendamentosCarregamento';
import { createJustificativaAtraso, deleteJustificativaAtraso, listJustificativasAtrasoCadastro, updateJustificativaAtraso, } from '@painel/lib/justificativasAtrasoCadastro';
import justificativasSql from '@transbordo/sql/058_t_justificativas_atraso.sql?raw';
export default function JustificativasAtraso() {
    const { t } = useTranslation();
    const { toast } = useToast();
    const [loading, setLoading] = useState(true);
    const [rows, setRows] = useState([]);
    const [search, setSearch] = useState('');
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState(null);
    const [motivo, setMotivo] = useState('');
    const [saving, setSaving] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            setRows(await listJustificativasAtrasoCadastro());
        }
        catch (err) {
            console.error('[JustificativasAtraso] load:', err);
            toast({
                title: t('painel.configuracao.justificativasAtraso.loadError'),
                description: err?.message,
                variant: 'destructive',
            });
            setRows([]);
        }
        finally {
            setLoading(false);
        }
    }, [t, toast]);
    useEffect(() => {
        loadData();
    }, [loadData]);
    const handleCopySql = async () => {
        try {
            await navigator.clipboard.writeText(justificativasSql);
            toast({ title: t('painel.configuracao.justificativasAtraso.sqlCopied') });
        }
        catch {
            toast({
                title: t('painel.configuracao.justificativasAtraso.sqlCopyError'),
                variant: 'destructive',
            });
        }
    };
    const virtualMode = rows.some((r) => r._virtual);
    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q)
            return rows;
        return rows.filter((r) => String(r.motivo || '').toLowerCase().includes(q));
    }, [rows, search]);
    const openNew = () => {
        setEditing(null);
        setMotivo('');
        setModalOpen(true);
    };
    const openEdit = (row) => {
        setEditing(row);
        setMotivo(row.motivo || '');
        setModalOpen(true);
    };
    const handleSave = async (e) => {
        e?.preventDefault?.();
        const trimmed = normalizeMotivoAtraso(motivo);
        if (!trimmed) {
            toast({
                title: t('painel.configuracao.justificativasAtraso.nameRequired'),
                variant: 'destructive',
            });
            return;
        }
        const duplicate = rows.find((r) => r.id !== editing?.id &&
            normalizeMotivoAtraso(r.motivo) === trimmed);
        if (duplicate) {
            toast({
                title: t('painel.configuracao.justificativasAtraso.duplicateName'),
                variant: 'destructive',
            });
            return;
        }
        setSaving(true);
        try {
            if (editing) {
                await updateJustificativaAtraso(editing.id, { motivo: trimmed });
                toast({ title: t('painel.configuracao.justificativasAtraso.updated') });
            }
            else {
                await createJustificativaAtraso(trimmed);
                toast({ title: t('painel.configuracao.justificativasAtraso.created') });
            }
            setModalOpen(false);
            setEditing(null);
            await loadData();
        }
        catch (err) {
            toast({
                title: editing
                    ? t('painel.configuracao.justificativasAtraso.updateError')
                    : t('painel.configuracao.justificativasAtraso.createError'),
                description: err?.message,
                variant: 'destructive',
            });
        }
        finally {
            setSaving(false);
        }
    };
    const handleDelete = async () => {
        if (!deleteTarget)
            return;
        try {
            await deleteJustificativaAtraso(deleteTarget.id);
            toast({ title: t('painel.configuracao.justificativasAtraso.deleted') });
            setDeleteTarget(null);
            await loadData();
        }
        catch (err) {
            toast({
                title: t('painel.configuracao.justificativasAtraso.deleteError'),
                description: err?.message,
                variant: 'destructive',
            });
        }
    };
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden gap-4", children: [_jsxs("div", { className: "shrink-0 space-y-2", children: [_jsx(ConfigBackLink, {}), _jsxs("div", { className: "flex items-start justify-between gap-4 flex-wrap", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: t('painel.configuracao.justificativasAtraso.title') }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: t('painel.configuracao.justificativasAtraso.subtitle') })] }), _jsxs(Button, { onClick: openNew, className: "bg-primary hover:bg-primary/90 gap-2", children: [_jsx(Plus, { className: "w-4 h-4" }), t('painel.configuracao.justificativasAtraso.add')] })] })] }), virtualMode && (_jsxs("div", { className: "shrink-0 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex flex-col sm:flex-row sm:items-center gap-3", children: [_jsx("p", { className: "flex-1", children: t('painel.configuracao.justificativasAtraso.tableMissingBanner') }), _jsxs(Button, { type: "button", variant: "outline", className: "shrink-0 bg-card gap-2", onClick: handleCopySql, children: [_jsx(Copy, { className: "w-4 h-4" }), t('painel.configuracao.justificativasAtraso.copySql')] })] })), _jsxs("div", { className: "relative max-w-md shrink-0", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { value: search, onChange: (e) => setSearch(e.target.value), placeholder: t('painel.configuracao.justificativasAtraso.search'), className: "pl-10 bg-card" })] }), _jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm flex flex-col flex-1 min-h-0 overflow-hidden", children: [_jsx("div", { className: "overflow-auto flex-1 min-h-0", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10", children: [_jsx("th", { className: "px-4 py-3 font-medium", children: t('painel.configuracao.justificativasAtraso.columns.name') }), _jsx("th", { className: "px-4 py-3 font-medium text-right", children: t('painel.configuracao.justificativasAtraso.columns.actions') })] }) }), _jsx("tbody", { children: loading ? (_jsx("tr", { children: _jsx("td", { colSpan: 2, className: "px-4 py-10 text-center text-muted-foreground", children: t('painel.configuracao.justificativasAtraso.loading') }) })) : filtered.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 2, className: "px-4 py-12 text-center", children: _jsxs("div", { className: "flex flex-col items-center gap-2 text-muted-foreground", children: [_jsx(ClipboardList, { className: "w-8 h-8 opacity-50" }), _jsx("p", { children: t('painel.configuracao.justificativasAtraso.empty') })] }) }) })) : (filtered.map((row, i) => (_jsxs("tr", { className: `border-b border-border last:border-0 hover:bg-muted/40 transition-colors ${i % 2 === 1 ? 'bg-muted/20' : ''}`, children: [_jsx("td", { className: "px-4 py-3 font-medium text-foreground uppercase", children: row.motivo }), _jsx("td", { className: "px-4 py-3", children: _jsxs("div", { className: "flex items-center justify-end gap-1", children: [_jsx(RowActionButton, { onClick: () => openEdit(row), title: t('painel.configuracao.justificativasAtraso.edit'), children: _jsx(Pencil, {}) }), _jsx(RowActionButton, { tone: "danger", onClick: () => setDeleteTarget(row), title: t('painel.configuracao.justificativasAtraso.remove'), disabled: row._virtual, children: _jsx(Trash2, {}) })] }) })] }, row.id)))) })] }) }), _jsxs("div", { className: "flex items-center justify-between px-4 py-3 border-t border-border text-sm shrink-0", children: [_jsx("span", { className: "text-muted-foreground", children: t('painel.configuracao.justificativasAtraso.total', { count: rows.length }) }), _jsx("span", { className: "text-muted-foreground", children: t('painel.configuracao.justificativasAtraso.showing', {
                                    count: filtered.length,
                                }) })] })] }), _jsx(Dialog, { open: modalOpen, onOpenChange: (v) => {
                    if (!saving)
                        setModalOpen(v);
                }, children: _jsxs(DialogContent, { className: "max-w-md", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: editing
                                    ? t('painel.configuracao.justificativasAtraso.editTitle')
                                    : t('painel.configuracao.justificativasAtraso.addTitle') }) }), _jsxs("form", { onSubmit: handleSave, className: "space-y-4", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: t('painel.configuracao.justificativasAtraso.nameLabel') }), _jsx(Input, { value: motivo, onChange: (e) => setMotivo(toMotivoAtrasoInput(e.target.value)), placeholder: t('painel.configuracao.justificativasAtraso.namePlaceholder'), className: "uppercase placeholder:normal-case", autoFocus: true })] }), _jsxs(DialogFooter, { children: [_jsx(Button, { type: "button", variant: "ghost", onClick: () => setModalOpen(false), disabled: saving, children: t('buttons.cancel') }), _jsx(Button, { type: "submit", className: "bg-primary hover:bg-primary/90", disabled: saving, children: saving
                                                ? t('common.saving')
                                                : editing
                                                    ? t('buttons.save')
                                                    : t('painel.configuracao.justificativasAtraso.add') })] })] })] }) }), _jsx(ConfirmDialog, { open: !!deleteTarget, onOpenChange: (v) => {
                    if (!v)
                        setDeleteTarget(null);
                }, title: t('painel.configuracao.justificativasAtraso.removeTitle'), message: t('painel.configuracao.justificativasAtraso.removeMessage', {
                    name: deleteTarget?.motivo,
                }), confirmLabel: t('painel.configuracao.justificativasAtraso.remove'), onConfirm: handleDelete })] }));
}
