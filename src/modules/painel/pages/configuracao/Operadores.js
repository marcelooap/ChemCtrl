import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pencil, Plus, Power, Search, HardHat, Copy, Trash2 } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { RowActionButton } from '@shared/components/ui/RowActionButton';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import { useToast } from '@shared/components/ui/use-toast';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, } from '@shared/components/ui/dialog';
import ConfirmDialog from '@shared/components/ConfirmDialog';
import { createOperador, deleteOperador, listOperadoresCadastro, renameOperadorComHistorico, setOperadorAtivo, } from '@transbordo/lib/operadoresCadastro';
import ConfigBackLink from '@painel/components/configuracao/ConfigBackLink';
import operadoresSql from '@transbordo/sql/025_t_operadores.sql?raw';
import operadoresSetorSql from '@transbordo/sql/061_t_operadores_setor.sql?raw';
export default function Operadores() {
    const { t } = useTranslation();
    const { toast } = useToast();
    const [loading, setLoading] = useState(true);
    const [rows, setRows] = useState([]);
    const [search, setSearch] = useState('');
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState(null);
    const [nome, setNome] = useState('');
    const [setor, setSetor] = useState('');
    const [saving, setSaving] = useState(false);
    const [toggleTarget, setToggleTarget] = useState(null);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            setRows(await listOperadoresCadastro());
        }
        catch (err) {
            console.error('[Operadores] load:', err);
            toast({
                title: t('painel.configuracao.operadores.loadError'),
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
            const script = `${operadoresSql.trim()}\n\n${operadoresSetorSql.trim()}\n`;
            await navigator.clipboard.writeText(script);
            toast({ title: t('painel.configuracao.operadores.sqlCopied') });
        }
        catch {
            toast({
                title: t('painel.configuracao.operadores.sqlCopyError'),
                variant: 'destructive',
            });
        }
    };
    const virtualMode = rows.some((r) => r._virtual);
    const idMap = useMemo(() => {
        const sortedAll = [...rows].sort((a, b) => {
            const da = new Date(a.created_at || a.created_date || 0).getTime();
            const db = new Date(b.created_at || b.created_date || 0).getTime();
            if (da !== db)
                return da - db;
            return String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR', {
                sensitivity: 'base',
            });
        });
        const map = {};
        sortedAll.forEach((row, i) => {
            map[row.id] = String(i + 1).padStart(2, '0');
        });
        return map;
    }, [rows]);
    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        const list = !q
            ? [...rows]
            : rows.filter((r) => {
                const nomeMatch = String(r.nome || '').toLowerCase().includes(q);
                const setorMatch = String(r.setor || '').toLowerCase().includes(q);
                const idMatch = String(idMap[r.id] || '').includes(q);
                return nomeMatch || setorMatch || idMatch;
            });
        return list.sort((a, b) => Number(idMap[b.id] || 0) - Number(idMap[a.id] || 0));
    }, [rows, search, idMap]);
    const openNew = () => {
        setEditing(null);
        setNome('');
        setSetor('');
        setModalOpen(true);
    };
    const openEdit = (row) => {
        setEditing(row);
        setNome(row.nome || '');
        setSetor(row.setor || '');
        setModalOpen(true);
    };
    const handleSave = async (e) => {
        e?.preventDefault?.();
        const trimmed = nome.trim();
        if (!trimmed) {
            toast({
                title: t('painel.configuracao.operadores.nameRequired'),
                variant: 'destructive',
            });
            return;
        }
        const duplicate = rows.find((r) => r.id !== editing?.id &&
            String(r.nome || '').trim().toLowerCase() === trimmed.toLowerCase());
        if (duplicate) {
            toast({
                title: t('painel.configuracao.operadores.duplicateName'),
                variant: 'destructive',
            });
            return;
        }
        setSaving(true);
        try {
            if (editing) {
                await renameOperadorComHistorico(editing, trimmed, { setor });
                toast({ title: t('painel.configuracao.operadores.updated') });
            }
            else {
                await createOperador(trimmed, { setor });
                toast({ title: t('painel.configuracao.operadores.created') });
            }
            setModalOpen(false);
            setEditing(null);
            await loadData();
        }
        catch (err) {
            toast({
                title: editing
                    ? t('painel.configuracao.operadores.updateError')
                    : t('painel.configuracao.operadores.createError'),
                description: err?.message,
                variant: 'destructive',
            });
        }
        finally {
            setSaving(false);
        }
    };
    const handleToggle = async () => {
        if (!toggleTarget)
            return;
        const nextAtivo = toggleTarget.ativo === false;
        await setOperadorAtivo(toggleTarget.id, nextAtivo);
        toast({
            title: nextAtivo
                ? t('painel.configuracao.operadores.activated')
                : t('painel.configuracao.operadores.inactivated'),
        });
        setToggleTarget(null);
        await loadData();
    };
    const handleDelete = async () => {
        if (!deleteTarget)
            return;
        try {
            await deleteOperador(deleteTarget.id);
            toast({ title: t('painel.configuracao.operadores.deleted') });
            setDeleteTarget(null);
            await loadData();
        }
        catch (err) {
            toast({
                title: t('painel.configuracao.operadores.deleteError'),
                description: err?.message,
                variant: 'destructive',
            });
        }
    };
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden gap-4", children: [_jsxs("div", { className: "shrink-0 space-y-2", children: [_jsx(ConfigBackLink, {}), _jsxs("div", { className: "flex items-start justify-between gap-4 flex-wrap", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: t('painel.configuracao.operadores.title') }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: t('painel.configuracao.operadores.subtitle') })] }), _jsxs(Button, { onClick: openNew, className: "bg-primary hover:bg-primary/90 gap-2", children: [_jsx(Plus, { className: "w-4 h-4" }), t('painel.configuracao.operadores.add')] })] })] }), virtualMode && (_jsxs("div", { className: "shrink-0 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex flex-col sm:flex-row sm:items-center gap-3", children: [_jsx("p", { className: "flex-1", children: t('painel.configuracao.operadores.tableMissingBanner') }), _jsxs(Button, { type: "button", variant: "outline", className: "shrink-0 bg-card gap-2", onClick: handleCopySql, children: [_jsx(Copy, { className: "w-4 h-4" }), t('painel.configuracao.operadores.copySql')] })] })), _jsxs("div", { className: "relative max-w-md shrink-0", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { value: search, onChange: (e) => setSearch(e.target.value), placeholder: t('painel.configuracao.operadores.search'), className: "pl-10 bg-card" })] }), _jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm flex flex-col flex-1 min-h-0 overflow-hidden", children: [_jsx("div", { className: "overflow-auto flex-1 min-h-0", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10", children: [_jsx("th", { className: "px-4 py-3 font-medium w-16", children: t('painel.configuracao.operadores.columns.id') }), _jsx("th", { className: "px-4 py-3 font-medium", children: t('painel.configuracao.operadores.columns.name') }), _jsx("th", { className: "px-4 py-3 font-medium", children: t('painel.configuracao.operadores.columns.setor') }), _jsx("th", { className: "px-4 py-3 font-medium", children: t('painel.configuracao.operadores.columns.status') }), _jsx("th", { className: "px-4 py-3 font-medium text-right", children: t('painel.configuracao.operadores.columns.actions') })] }) }), _jsx("tbody", { children: loading ? (_jsx("tr", { children: _jsx("td", { colSpan: 5, className: "px-4 py-10 text-center text-muted-foreground", children: t('painel.configuracao.operadores.loading') }) })) : filtered.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 5, className: "px-4 py-12 text-center", children: _jsxs("div", { className: "flex flex-col items-center gap-2 text-muted-foreground", children: [_jsx(HardHat, { className: "w-8 h-8 opacity-50" }), _jsx("p", { children: t('painel.configuracao.operadores.empty') })] }) }) })) : (filtered.map((row, i) => {
                                        const ativo = row.ativo !== false;
                                        return (_jsxs("tr", { className: `border-b border-border last:border-0 hover:bg-muted/40 transition-colors ${i % 2 === 1 ? 'bg-muted/20' : ''} ${ativo ? '' : 'opacity-60'}`, children: [_jsx("td", { className: "px-4 py-3", children: _jsx("span", { className: "font-semibold text-primary tabular-nums", children: idMap[row.id] || '—' }) }), _jsx("td", { className: "px-4 py-3 font-medium text-foreground", children: row.nome }), _jsx("td", { className: "px-4 py-3 text-foreground", children: row.setor || (_jsx("span", { className: "text-muted-foreground", children: "\u2014" })) }), _jsx("td", { className: "px-4 py-3", children: _jsx("span", { className: `inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${ativo
                                                            ? 'bg-green-100 text-green-800'
                                                            : 'bg-red-100 text-red-800'}`, children: ativo
                                                            ? t('painel.configuracao.operadores.statusActive')
                                                            : t('painel.configuracao.operadores.statusInactive') }) }), _jsx("td", { className: "px-4 py-3", children: _jsxs("div", { className: "flex items-center justify-end gap-1", children: [_jsx(RowActionButton, { onClick: () => openEdit(row), title: t('painel.configuracao.operadores.edit'), children: _jsx(Pencil, {}) }), _jsx(RowActionButton, { tone: ativo ? 'danger' : 'success', onClick: () => setToggleTarget(row), title: ativo
                                                                    ? t('painel.configuracao.operadores.inactivate')
                                                                    : t('painel.configuracao.operadores.activate'), children: _jsx(Power, {}) }), _jsx(RowActionButton, { tone: "danger", onClick: () => setDeleteTarget(row), title: t('painel.configuracao.operadores.remove'), disabled: row._virtual, children: _jsx(Trash2, {}) })] }) })] }, row.id));
                                    })) })] }) }), _jsxs("div", { className: "flex items-center justify-between px-4 py-3 border-t border-border text-sm shrink-0", children: [_jsx("span", { className: "text-muted-foreground", children: t('painel.configuracao.operadores.total', { count: rows.length }) }), _jsx("span", { className: "text-muted-foreground", children: t('painel.configuracao.operadores.showing', { count: filtered.length }) })] })] }), _jsx(Dialog, { open: modalOpen, onOpenChange: (v) => {
                    if (!saving)
                        setModalOpen(v);
                }, children: _jsxs(DialogContent, { className: "max-w-md", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: editing
                                    ? t('painel.configuracao.operadores.editTitle')
                                    : t('painel.configuracao.operadores.addTitle') }) }), _jsxs("form", { onSubmit: handleSave, className: "space-y-4", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: t('painel.configuracao.operadores.nameLabel') }), _jsx(Input, { value: nome, onChange: (e) => setNome(e.target.value), placeholder: t('painel.configuracao.operadores.namePlaceholder'), autoFocus: true }), editing && (_jsx("p", { className: "text-xs text-muted-foreground", children: t('painel.configuracao.operadores.renameHint') }))] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: t('painel.configuracao.operadores.setorLabel') }), _jsx(Input, { value: setor, onChange: (e) => setSetor(e.target.value), placeholder: t('painel.configuracao.operadores.setorPlaceholder') })] }), _jsxs(DialogFooter, { children: [_jsx(Button, { type: "button", variant: "ghost", onClick: () => setModalOpen(false), disabled: saving, children: t('buttons.cancel') }), _jsx(Button, { type: "submit", className: "bg-primary hover:bg-primary/90", disabled: saving, children: saving
                                                ? t('common.saving')
                                                : editing
                                                    ? t('buttons.save')
                                                    : t('painel.configuracao.operadores.add') })] })] })] }) }), _jsx(ConfirmDialog, { open: !!toggleTarget, onOpenChange: (v) => {
                    if (!v)
                        setToggleTarget(null);
                }, title: toggleTarget?.ativo === false
                    ? t('painel.configuracao.operadores.activateTitle')
                    : t('painel.configuracao.operadores.inactivateTitle'), message: toggleTarget?.ativo === false
                    ? t('painel.configuracao.operadores.activateMessage', {
                        name: toggleTarget?.nome,
                    })
                    : t('painel.configuracao.operadores.inactivateMessage', {
                        name: toggleTarget?.nome,
                    }), confirmLabel: toggleTarget?.ativo === false
                    ? t('painel.configuracao.operadores.activate')
                    : t('painel.configuracao.operadores.inactivate'), onConfirm: handleToggle }), _jsx(ConfirmDialog, { open: !!deleteTarget, onOpenChange: (v) => {
                    if (!v)
                        setDeleteTarget(null);
                }, title: t('painel.configuracao.operadores.removeTitle'), message: t('painel.configuracao.operadores.removeMessage', {
                    name: deleteTarget?.nome,
                }), confirmLabel: t('painel.configuracao.operadores.remove'), onConfirm: handleDelete })] }));
}
