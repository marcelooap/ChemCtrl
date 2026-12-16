import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Blend, Copy, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { RowActionButton } from '@shared/components/ui/RowActionButton';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import { useToast } from '@shared/components/ui/use-toast';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, } from '@shared/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from '@shared/components/ui/select';
import ConfirmDialog from '@shared/components/ConfirmDialog';
import ConfigBackLink from '@painel/components/configuracao/ConfigBackLink';
import { createMisturador, deleteMisturador, listClientesCadastrados, listMisturadoresCadastro, normalizeCliente, normalizeMisturador, updateMisturador, } from '@painel/lib/misturadoresCadastro';
import misturadoresSql from '@industrializacao/sql/077_ind_misturadores.sql?raw';
export default function Misturadores() {
    const { t } = useTranslation();
    const { toast } = useToast();
    const [loading, setLoading] = useState(true);
    const [rows, setRows] = useState([]);
    const [clientes, setClientes] = useState([]);
    const [search, setSearch] = useState('');
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState(null);
    const [nome, setNome] = useState('');
    const [cliente, setCliente] = useState('');
    const [saving, setSaving] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            const [misturadoresData, clientesData] = await Promise.all([
                listMisturadoresCadastro(),
                listClientesCadastrados(),
            ]);
            setRows(misturadoresData);
            setClientes(clientesData);
        }
        catch (err) {
            console.error('[Misturadores] load:', err);
            toast({
                title: t('painel.configuracao.misturadores.loadError', {
                    defaultValue: 'Erro ao carregar misturadores',
                }),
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
            await navigator.clipboard.writeText(misturadoresSql);
            toast({
                title: t('painel.configuracao.misturadores.sqlCopied', {
                    defaultValue: 'SQL copiado para a área de transferência.',
                }),
            });
        }
        catch {
            toast({
                title: t('painel.configuracao.misturadores.sqlCopyError', {
                    defaultValue: 'Não foi possível copiar o SQL.',
                }),
                variant: 'destructive',
            });
        }
    };
    const virtualMode = rows.some((r) => r._virtual);
    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q)
            return rows;
        return rows.filter((r) => String(r.nome || '').toLowerCase().includes(q) ||
            String(r.cliente || '').toLowerCase().includes(q));
    }, [rows, search]);
    const openNew = () => {
        setEditing(null);
        setNome('');
        setCliente('');
        setModalOpen(true);
    };
    const openEdit = (row) => {
        setEditing(row);
        setNome(row.nome || '');
        setCliente(row.cliente || '');
        setModalOpen(true);
    };
    const handleSave = async (e) => {
        e?.preventDefault?.();
        const trimmed = normalizeMisturador(nome);
        if (!trimmed) {
            toast({
                title: t('painel.configuracao.misturadores.nameRequired', {
                    defaultValue: 'Informe o nome do misturador.',
                }),
                variant: 'destructive',
            });
            return;
        }
        const duplicate = rows.find((r) => r.id !== editing?.id && normalizeMisturador(r.nome) === trimmed);
        if (duplicate) {
            toast({
                title: t('painel.configuracao.misturadores.duplicateName', {
                    defaultValue: 'Já existe um misturador com este nome.',
                }),
                variant: 'destructive',
            });
            return;
        }
        const cleanCliente = normalizeCliente(cliente) || null;
        setSaving(true);
        try {
            if (editing) {
                await updateMisturador(editing.id, { nome: trimmed, cliente: cleanCliente });
                toast({
                    title: t('painel.configuracao.misturadores.updated', {
                        defaultValue: 'Misturador atualizado com sucesso.',
                    }),
                });
            }
            else {
                await createMisturador(trimmed, cleanCliente);
                toast({
                    title: t('painel.configuracao.misturadores.created', {
                        defaultValue: 'Misturador cadastrado com sucesso.',
                    }),
                });
            }
            setModalOpen(false);
            setEditing(null);
            await loadData();
        }
        catch (err) {
            toast({
                title: editing
                    ? t('painel.configuracao.misturadores.updateError', {
                        defaultValue: 'Erro ao atualizar misturador',
                    })
                    : t('painel.configuracao.misturadores.createError', {
                        defaultValue: 'Erro ao cadastrar misturador',
                    }),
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
            await deleteMisturador(deleteTarget.id);
            toast({
                title: t('painel.configuracao.misturadores.deleted', {
                    defaultValue: 'Misturador excluído com sucesso.',
                }),
            });
            setDeleteTarget(null);
            await loadData();
        }
        catch (err) {
            toast({
                title: t('painel.configuracao.misturadores.deleteError', {
                    defaultValue: 'Erro ao excluir misturador',
                }),
                description: err?.message,
                variant: 'destructive',
            });
        }
    };
    return (_jsxs("div", { className: "h-full min-h-0 overflow-y-auto w-full space-y-6 pb-8", children: [_jsxs("div", { className: "space-y-2", children: [_jsx(ConfigBackLink, {}), _jsxs("div", { className: "flex flex-wrap items-center justify-between gap-3", children: [_jsxs("div", { children: [_jsxs("h1", { className: "text-2xl font-bold text-foreground flex items-center gap-2", children: [_jsx(Blend, { className: "h-6 w-6 text-[#2575D1]" }), t('painel.configuracao.misturadores.title', { defaultValue: 'Misturadores' })] }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: t('painel.configuracao.misturadores.subtitle', {
                                            defaultValue: 'Cadastre, atualize ou exclua os misturadores exibidos ao iniciar uma ordem de produção.',
                                        }) })] }), _jsxs(Button, { onClick: openNew, disabled: virtualMode, className: "gap-1.5 text-white", style: { background: '#2575D1' }, children: [_jsx(Plus, { className: "h-4 w-4" }), t('painel.configuracao.misturadores.newButton', {
                                        defaultValue: 'Novo Misturador',
                                    })] })] })] }), virtualMode && (_jsxs("div", { className: "rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3", children: [_jsx("p", { className: "text-xs text-amber-800 dark:text-amber-200", children: t('painel.configuracao.misturadores.virtualNotice', {
                            defaultValue: 'A tabela ind_misturadores ainda não foi criada no Supabase. Exibindo lista padrão em modo somente leitura.',
                        }) }), _jsxs(Button, { variant: "outline", size: "sm", onClick: handleCopySql, className: "gap-1.5 shrink-0", children: [_jsx(Copy, { className: "h-3.5 w-3.5" }), t('painel.configuracao.misturadores.copySql', { defaultValue: 'Copiar SQL' })] })] })), _jsxs("div", { className: "rounded-xl border border-border bg-card shadow-sm overflow-hidden", children: [_jsxs("div", { className: "p-4 border-b border-border flex flex-wrap items-center justify-between gap-3", children: [_jsxs("div", { className: "relative w-full sm:w-72", children: [_jsx(Search, { className: "h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" }), _jsx(Input, { value: search, onChange: (e) => setSearch(e.target.value), placeholder: t('painel.configuracao.misturadores.searchPlaceholder', {
                                            defaultValue: 'Buscar misturador ou cliente...',
                                        }), className: "pl-9" })] }), _jsxs("span", { className: "text-xs text-muted-foreground", children: [filtered.length, ' ', filtered.length === 1
                                        ? t('painel.configuracao.misturadores.countSingular', {
                                            defaultValue: 'misturador',
                                        })
                                        : t('painel.configuracao.misturadores.countPlural', {
                                            defaultValue: 'misturadores',
                                        })] })] }), loading ? (_jsx("div", { className: "flex items-center justify-center py-12", children: _jsx("div", { className: "w-7 h-7 border-4 border-border border-t-[#2575D1] rounded-full animate-spin" }) })) : filtered.length === 0 ? (_jsx("div", { className: "px-6 py-12 text-center text-sm text-muted-foreground", children: t('painel.configuracao.misturadores.empty', {
                            defaultValue: 'Nenhum misturador encontrado.',
                        }) })) : (_jsx("div", { className: "overflow-x-auto", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "border-b border-border bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground", children: [_jsx("th", { className: "px-4 py-3 text-left", children: t('painel.configuracao.misturadores.colMixer', { defaultValue: 'Misturador' }) }), _jsx("th", { className: "px-4 py-3 text-left", children: t('common.client', { defaultValue: 'Cliente' }) }), _jsx("th", { className: "px-4 py-3 text-right w-28", children: t('common.actions', { defaultValue: 'Ações' }) })] }) }), _jsx("tbody", { className: "divide-y divide-border", children: filtered.map((row) => (_jsxs("tr", { className: "hover:bg-muted/40 transition-colors", children: [_jsx("td", { className: "px-4 py-3", children: _jsxs("div", { className: "flex items-center gap-3 min-w-0", children: [_jsx("div", { className: "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2575D1]/10 text-[#2575D1]", children: _jsx(Blend, { className: "h-4 w-4" }) }), _jsx("span", { className: "font-medium text-foreground truncate", children: row.nome })] }) }), _jsx("td", { className: "px-4 py-3 text-muted-foreground", children: row.cliente ? (_jsx("span", { className: "text-foreground", children: row.cliente })) : (_jsx("span", { className: "text-xs italic text-muted-foreground", children: t('painel.configuracao.misturadores.allClients', {
                                                        defaultValue: 'Sem cliente (demais)',
                                                    }) })) }), _jsx("td", { className: "px-4 py-3", children: _jsxs("div", { className: "flex items-center justify-end gap-1", children: [_jsx(RowActionButton, { onClick: () => openEdit(row), disabled: virtualMode, title: t('buttons.edit', { defaultValue: 'Editar' }), "aria-label": t('buttons.edit', { defaultValue: 'Editar' }), children: _jsx(Pencil, { className: "h-4 w-4" }) }), _jsx(RowActionButton, { onClick: () => setDeleteTarget(row), disabled: virtualMode, title: t('buttons.delete', { defaultValue: 'Excluir' }), "aria-label": t('buttons.delete', { defaultValue: 'Excluir' }), className: "text-destructive hover:text-destructive", children: _jsx(Trash2, { className: "h-4 w-4" }) })] }) })] }, row.id))) })] }) }))] }), _jsx(Dialog, { open: modalOpen, onOpenChange: (open) => { if (!saving)
                    setModalOpen(open); }, children: _jsxs(DialogContent, { className: "sm:max-w-md", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: editing
                                    ? t('painel.configuracao.misturadores.editTitle', {
                                        defaultValue: 'Editar Misturador',
                                    })
                                    : t('painel.configuracao.misturadores.newTitle', {
                                        defaultValue: 'Novo Misturador',
                                    }) }) }), _jsxs("form", { onSubmit: handleSave, className: "space-y-4", children: [_jsxs("div", { className: "space-y-2", children: [_jsx(Label, { htmlFor: "misturador-nome", children: t('painel.configuracao.misturadores.nameLabel', {
                                                defaultValue: 'Nome do Misturador',
                                            }) }), _jsx(Input, { id: "misturador-nome", value: nome, onChange: (e) => setNome(e.target.value), placeholder: "Ex.: A-11156-4", autoFocus: true, disabled: saving })] }), _jsxs("div", { className: "space-y-2", children: [_jsx(Label, { htmlFor: "misturador-cliente", children: t('common.client', { defaultValue: 'Cliente' }) }), _jsxs(Select, { value: cliente || '__none__', onValueChange: (v) => setCliente(v === '__none__' ? '' : v), disabled: saving, children: [_jsx(SelectTrigger, { id: "misturador-cliente", className: "w-full", children: _jsx(SelectValue, { placeholder: t('painel.configuracao.misturadores.clientPlaceholder', {
                                                            defaultValue: 'Sem cliente (disponível para os demais)',
                                                        }) }) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "__none__", children: t('painel.configuracao.misturadores.allClients', {
                                                                defaultValue: 'Sem cliente (demais)',
                                                            }) }), cliente && !clientes.some((c) => c.toUpperCase() === cliente.toUpperCase()) && (_jsx(SelectItem, { value: cliente, children: cliente })), clientes.map((c) => (_jsx(SelectItem, { value: c, children: c }, c)))] })] })] }), _jsxs(DialogFooter, { className: "gap-2 sm:gap-0", children: [_jsx(Button, { type: "button", variant: "outline", onClick: () => setModalOpen(false), disabled: saving, children: t('buttons.cancel', { defaultValue: 'Cancelar' }) }), _jsx(Button, { type: "submit", disabled: saving, className: "text-white", style: { background: '#2575D1' }, children: saving
                                                ? t('common.saving', { defaultValue: 'Salvando...' })
                                                : t('buttons.save', { defaultValue: 'Salvar' }) })] })] })] }) }), _jsx(ConfirmDialog, { open: Boolean(deleteTarget), onOpenChange: (open) => { if (!open)
                    setDeleteTarget(null); }, title: t('painel.configuracao.misturadores.deleteTitle', {
                    defaultValue: 'Excluir misturador',
                }), message: t('painel.configuracao.misturadores.deleteMessage', {
                    defaultValue: 'Deseja realmente excluir o misturador "{{name}}"?',
                    name: deleteTarget?.nome || '',
                }), onConfirm: handleDelete, confirmLabel: t('buttons.delete', { defaultValue: 'Excluir' }), confirmColor: "#dc2626" })] }));
}
