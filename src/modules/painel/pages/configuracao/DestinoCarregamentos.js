import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pencil, Plus, Search, MapPin, Copy, Trash2 } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { RowActionButton } from '@shared/components/ui/RowActionButton';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import { useToast } from '@shared/components/ui/use-toast';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, } from '@shared/components/ui/dialog';
import ConfirmDialog from '@shared/components/ConfirmDialog';
import ConfigBackLink from '@painel/components/configuracao/ConfigBackLink';
import { createDestino, deleteDestino, listDestinosCadastro, renameDestinoComHistorico, } from '@transbordo/lib/saidaDestinos';
import destinosSql from '@transbordo/sql/057_t_saida_destinos.sql?raw';
export default function DestinoCarregamentos() {
    const { t } = useTranslation();
    const { toast } = useToast();
    const [loading, setLoading] = useState(true);
    const [rows, setRows] = useState([]);
    const [search, setSearch] = useState('');
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState(null);
    const [nome, setNome] = useState('');
    const [saving, setSaving] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            setRows(await listDestinosCadastro());
        }
        catch (err) {
            console.error('[DestinoCarregamentos] load:', err);
            toast({
                title: t('painel.configuracao.destinos.loadError'),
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
            await navigator.clipboard.writeText(destinosSql);
            toast({ title: t('painel.configuracao.destinos.sqlCopied') });
        }
        catch {
            toast({
                title: t('painel.configuracao.destinos.sqlCopyError'),
                variant: 'destructive',
            });
        }
    };
    const virtualMode = rows.some((r) => r._virtual);
    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q)
            return rows;
        return rows.filter((r) => String(r.nome || '').toLowerCase().includes(q));
    }, [rows, search]);
    const openNew = () => {
        setEditing(null);
        setNome('');
        setModalOpen(true);
    };
    const openEdit = (row) => {
        setEditing(row);
        setNome(row.nome || '');
        setModalOpen(true);
    };
    const handleSave = async (e) => {
        e?.preventDefault?.();
        const trimmed = nome.trim().replace(/\s+/g, ' ');
        if (!trimmed) {
            toast({
                title: t('painel.configuracao.destinos.nameRequired'),
                variant: 'destructive',
            });
            return;
        }
        const duplicate = rows.find((r) => r.id !== editing?.id &&
            String(r.nome || '').trim().toLowerCase() === trimmed.toLowerCase());
        if (duplicate) {
            toast({
                title: t('painel.configuracao.destinos.duplicateName'),
                variant: 'destructive',
            });
            return;
        }
        setSaving(true);
        try {
            if (editing) {
                await renameDestinoComHistorico(editing, trimmed);
                toast({ title: t('painel.configuracao.destinos.updated') });
            }
            else {
                await createDestino(trimmed);
                toast({ title: t('painel.configuracao.destinos.created') });
            }
            setModalOpen(false);
            setEditing(null);
            await loadData();
        }
        catch (err) {
            toast({
                title: editing
                    ? t('painel.configuracao.destinos.updateError')
                    : t('painel.configuracao.destinos.createError'),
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
            await deleteDestino(deleteTarget.id);
            toast({ title: t('painel.configuracao.destinos.deleted') });
            setDeleteTarget(null);
            await loadData();
        }
        catch (err) {
            toast({
                title: t('painel.configuracao.destinos.deleteError'),
                description: err?.message,
                variant: 'destructive',
            });
        }
    };
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden gap-4", children: [_jsxs("div", { className: "shrink-0 space-y-2", children: [_jsx(ConfigBackLink, {}), _jsxs("div", { className: "flex items-start justify-between gap-4 flex-wrap", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: t('painel.configuracao.destinos.title') }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: t('painel.configuracao.destinos.subtitle') })] }), _jsxs(Button, { onClick: openNew, className: "bg-primary hover:bg-primary/90 gap-2", children: [_jsx(Plus, { className: "w-4 h-4" }), t('painel.configuracao.destinos.add')] })] })] }), virtualMode && (_jsxs("div", { className: "shrink-0 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex flex-col sm:flex-row sm:items-center gap-3", children: [_jsx("p", { className: "flex-1", children: t('painel.configuracao.destinos.tableMissingBanner') }), _jsxs(Button, { type: "button", variant: "outline", className: "shrink-0 bg-card gap-2", onClick: handleCopySql, children: [_jsx(Copy, { className: "w-4 h-4" }), t('painel.configuracao.destinos.copySql')] })] })), _jsxs("div", { className: "relative max-w-md shrink-0", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { value: search, onChange: (e) => setSearch(e.target.value), placeholder: t('painel.configuracao.destinos.search'), className: "pl-10 bg-card" })] }), _jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm flex flex-col flex-1 min-h-0 overflow-hidden", children: [_jsx("div", { className: "overflow-auto flex-1 min-h-0", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10", children: [_jsx("th", { className: "px-4 py-3 font-medium", children: t('painel.configuracao.destinos.columns.name') }), _jsx("th", { className: "px-4 py-3 font-medium text-right", children: t('painel.configuracao.destinos.columns.actions') })] }) }), _jsx("tbody", { children: loading ? (_jsx("tr", { children: _jsx("td", { colSpan: 2, className: "px-4 py-10 text-center text-muted-foreground", children: t('painel.configuracao.destinos.loading') }) })) : filtered.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 2, className: "px-4 py-12 text-center", children: _jsxs("div", { className: "flex flex-col items-center gap-2 text-muted-foreground", children: [_jsx(MapPin, { className: "w-8 h-8 opacity-50" }), _jsx("p", { children: t('painel.configuracao.destinos.empty') })] }) }) })) : (filtered.map((row, i) => (_jsxs("tr", { className: `border-b border-border last:border-0 hover:bg-muted/40 transition-colors ${i % 2 === 1 ? 'bg-muted/20' : ''}`, children: [_jsx("td", { className: "px-4 py-3 font-medium text-foreground", children: row.nome }), _jsx("td", { className: "px-4 py-3", children: _jsxs("div", { className: "flex items-center justify-end gap-1", children: [_jsx(RowActionButton, { onClick: () => openEdit(row), title: t('painel.configuracao.destinos.edit'), children: _jsx(Pencil, {}) }), _jsx(RowActionButton, { tone: "danger", onClick: () => setDeleteTarget(row), title: t('painel.configuracao.destinos.remove'), disabled: row._virtual, children: _jsx(Trash2, {}) })] }) })] }, row.id)))) })] }) }), _jsxs("div", { className: "flex items-center justify-between px-4 py-3 border-t border-border text-sm shrink-0", children: [_jsx("span", { className: "text-muted-foreground", children: t('painel.configuracao.destinos.total', { count: rows.length }) }), _jsx("span", { className: "text-muted-foreground", children: t('painel.configuracao.destinos.showing', { count: filtered.length }) })] })] }), _jsx(Dialog, { open: modalOpen, onOpenChange: (v) => {
                    if (!saving)
                        setModalOpen(v);
                }, children: _jsxs(DialogContent, { className: "max-w-md", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: editing
                                    ? t('painel.configuracao.destinos.editTitle')
                                    : t('painel.configuracao.destinos.addTitle') }) }), _jsxs("form", { onSubmit: handleSave, className: "space-y-4", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: t('painel.configuracao.destinos.nameLabel') }), _jsx(Input, { value: nome, onChange: (e) => setNome(e.target.value), placeholder: t('painel.configuracao.destinos.namePlaceholder'), autoFocus: true }), editing && (_jsx("p", { className: "text-xs text-muted-foreground", children: t('painel.configuracao.destinos.renameHint') }))] }), _jsxs(DialogFooter, { children: [_jsx(Button, { type: "button", variant: "ghost", onClick: () => setModalOpen(false), disabled: saving, children: t('buttons.cancel') }), _jsx(Button, { type: "submit", className: "bg-primary hover:bg-primary/90", disabled: saving, children: saving
                                                ? t('common.saving')
                                                : editing
                                                    ? t('buttons.save')
                                                    : t('painel.configuracao.destinos.add') })] })] })] }) }), _jsx(ConfirmDialog, { open: !!deleteTarget, onOpenChange: (v) => {
                    if (!v)
                        setDeleteTarget(null);
                }, title: t('painel.configuracao.destinos.removeTitle'), message: t('painel.configuracao.destinos.removeMessage', {
                    name: deleteTarget?.nome,
                }), confirmLabel: t('painel.configuracao.destinos.remove'), onConfirm: handleDelete })] }));
}
