import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { useRealtimeEntity } from '@industrializacao/hooks/useRealtimeEntity';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { Plus, Search, Pencil, Power, Trash2, EyeOff, Eye, Shield } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { useToast } from '@shared/components/ui/use-toast';
import { translateUserStatus, translateUserType } from '@/i18n/domainMaps';
import { grantDefaultUserPermissions, listProfiles } from '@industrializacao/lib/rbac/rbacApi';
import { Can } from '@industrializacao/lib/rbac/Can';
import { useDebouncedValue } from '@industrializacao/hooks/useDebouncedValue';
import { useSubmitGuard } from '@industrializacao/hooks/useSubmitGuard';
import SearchableSelect from '@transbordo/components/cadastro/SearchableSelect';
import { useChemflowClientes } from '@transbordo/hooks/useChemflowCatalogs';
const emptyForm = {
    nome_completo: '',
    usuario: '',
    senha: '',
    cargo: '',
    perfil_id: '',
    status: 'Ativo',
    tipo: 'interno',
    cliente: '',
};
export default function Usuarios() {
    const { data: clientesCatalog = [] } = useChemflowClientes();
    const { t } = useTranslation();
    const { user: currentUser } = useInternalAuth();
    const { data: users, loading, reload: load } = useRealtimeEntity('Usuario', () => base44.entities.Usuario.list('-created_date', 200));
    const [profiles, setProfiles] = useState([]);
    const [showForm, setShowForm] = useState(false);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState(emptyForm);
    const [editingId, setEditingId] = useState(null);
    const [search, setSearch] = useState('');
    const debouncedSearch = useDebouncedValue(search);
    const [confirmDelete, setConfirmDelete] = useState({ open: false, user: null });
    const [hidePasswords, setHidePasswords] = useState(true);
    const { toast } = useToast();
    const toggleGuard = useSubmitGuard();
    const deleteGuard = useSubmitGuard();
    useEffect(() => {
        listProfiles()
            .then((rows) => setProfiles(Array.isArray(rows) ? rows.filter((p) => p.status !== 'Inativo') : []))
            .catch(() => setProfiles([]));
    }, []);
    const profileById = useMemo(() => {
        const map = {};
        profiles.forEach((p) => { map[p.id] = p; });
        return map;
    }, [profiles]);
    const resolveProfileName = (u) => {
        if (u.perfil_id && profileById[u.perfil_id])
            return profileById[u.perfil_id].nome;
        if (u.perfil?.nome)
            return u.perfil.nome;
        return u.nivel_acesso || t('common.notAvailable');
    };
    const profileBadge = (name) => {
        const colors = {
            Administrador: 'bg-red-100 text-red-700',
            Supervisor: 'bg-amber-100 text-amber-700',
            Operacional: 'bg-blue-100 text-blue-700',
            Visualização: 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200',
            Cliente: 'bg-purple-100 text-purple-700',
        };
        return (_jsx("span", { className: `text-xs font-semibold px-2.5 py-1 rounded-full ${colors[name] || 'bg-slate-100 text-slate-700'}`, children: name }));
    };
    const generateUsername = (nome) => nome.toLowerCase().trim().replace(/\s+/g, '.').replace(/[^a-z0-9.]/g, '');
    const handleNomeChange = (val) => {
        setForm((prev) => {
            const prevAuto = prev.usuario && generateUsername(prev.nome_completo) === prev.usuario;
            return {
                ...prev,
                nome_completo: val,
                usuario: (prevAuto || !prev.usuario) ? generateUsername(val) : prev.usuario,
            };
        });
    };
    const defaultPerfilIdForTipo = (tipo) => {
        if (tipo === 'externo') {
            return profiles.find((p) => p.slug === 'cliente')?.id
                || profiles.find((p) => (p.nome || '').toLowerCase() === 'cliente')?.id
                || '';
        }
        return profiles.find((p) => p.slug === 'operacional')?.id
            || profiles.find((p) => (p.nome || '').toLowerCase() === 'operacional')?.id
            || profiles[0]?.id
            || '';
    };
    const openNew = () => {
        setForm({ ...emptyForm, perfil_id: defaultPerfilIdForTipo('interno') });
        setEditingId(null);
        setShowForm(true);
    };
    const openEdit = (u) => {
        setForm({
            nome_completo: u.nome_completo || '',
            usuario: u.usuario || '',
            // Nunca pré-preencher senha: em branco = manter hash atual
            senha: '',
            cargo: u.cargo || '',
            perfil_id: u.perfil_id || defaultPerfilIdForTipo(u.tipo || 'interno'),
            status: u.status || 'Ativo',
            tipo: u.tipo || 'interno',
            cliente: u.cliente || '',
        });
        setEditingId(u.id);
        setShowForm(true);
    };
    const deleteUser = async (u) => {
        if (u.usuario === currentUser?.usuario) {
            toast({ title: t('users.messages.cannotDeleteSelf'), variant: 'destructive' });
            return;
        }
        setConfirmDelete({ open: true, user: u });
    };
    const confirmDeleteUser = async () => {
        const u = confirmDelete.user;
        try {
            await base44.entities.Usuario.delete(u.id);
            toast({ title: t('users.messages.deleted') });
            setConfirmDelete({ open: false, user: null });
            load();
        }
        catch (err) {
            toast({ title: err.message || t('users.messages.deleteError'), variant: 'destructive' });
        }
    };
    const toggleActive = async (u) => {
        const newStatus = u.status === 'Inativo' ? 'Ativo' : 'Inativo';
        await base44.entities.Usuario.update(u.id, { status: newStatus });
        toast({ title: newStatus === 'Ativo' ? t('users.messages.activated') : t('users.messages.deactivated') });
        load();
    };
    const filtered = users.filter((u) => {
        const q = debouncedSearch.toLowerCase();
        const profileName = resolveProfileName(u);
        return !q || [u.nome_completo, u.usuario, u.cargo, profileName, u.cliente].some((v) => (v || '').toLowerCase().includes(q));
    });
    const handleTipoChange = (newTipo) => {
        setForm((prev) => ({
            ...prev,
            tipo: newTipo,
            cliente: newTipo === 'interno' ? '' : prev.cliente,
            perfil_id: defaultPerfilIdForTipo(newTipo) || prev.perfil_id,
        }));
    };
    const saveUser = async () => {
        if (!form.nome_completo || !form.usuario) {
            toast({ title: t('users.messages.fillRequired'), variant: 'destructive' });
            return;
        }
        if (!editingId && !form.senha) {
            toast({ title: t('users.messages.passwordRequired'), variant: 'destructive' });
            return;
        }
        if (!form.perfil_id) {
            toast({ title: t('users.messages.profileRequired'), variant: 'destructive' });
            return;
        }
        if (form.tipo === 'externo' && !form.cliente) {
            toast({ title: t('users.messages.clientRequired'), variant: 'destructive' });
            return;
        }
        const duplicate = users.find((u) => u.usuario === form.usuario && u.id !== editingId);
        if (duplicate) {
            toast({ title: t('users.messages.duplicateUsername'), variant: 'destructive' });
            return;
        }
        const profile = profileById[form.perfil_id];
        setSaving(true);
        try {
            const data = {
                nome_completo: form.nome_completo,
                usuario: form.usuario,
                cargo: form.cargo,
                perfil_id: form.perfil_id,
                nivel_acesso: profile?.nome || form.nivel_acesso || 'Operacional',
                status: form.status,
                tipo: form.tipo,
                cliente: form.tipo === 'externo' ? form.cliente : null,
            };
            const newPassword = (form.senha || '').trim();
            if (newPassword)
                data.senha = newPassword;
            if (editingId) {
                await base44.entities.Usuario.update(editingId, data);
                toast({ title: t('users.messages.updated') });
            }
            else {
                data.senha = newPassword;
                data.criado_por = currentUser?.nome_completo || 'Sistema';
                const created = await base44.entities.Usuario.create(data);
                if (created?.id) {
                    try {
                        await grantDefaultUserPermissions(created.id);
                    }
                    catch (_) {
                        // Trigger SQL também concede o mínimo; falha da RPC não bloqueia a criação.
                    }
                }
                toast({ title: t('users.messages.created') });
            }
            setShowForm(false);
            setForm(emptyForm);
            setEditingId(null);
            load();
        }
        catch (err) {
            toast({ title: err.message || t('users.messages.saveError'), variant: 'destructive' });
        }
        finally {
            setSaving(false);
        }
    };
    const availableProfiles = form.tipo === 'externo'
        ? profiles.filter((p) => p.slug === 'cliente' || (p.nome || '').toLowerCase() === 'cliente')
        : profiles.filter((p) => p.slug !== 'cliente');
    const displayProfiles = availableProfiles.length ? availableProfiles : profiles;
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden", children: [_jsxs("div", { className: "shrink-0 flex items-center justify-between mb-4", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold", children: t('users.title') }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('users.subtitle', { count: users.length }) })] }), _jsxs("div", { className: "flex items-center gap-2", children: [_jsxs(Button, { variant: "outline", onClick: () => setHidePasswords((v) => !v), title: hidePasswords ? t('users.showPasswordsTitle') : t('users.hidePasswordsTitle'), children: [hidePasswords ? _jsx(Eye, { className: "w-4 h-4 mr-2" }) : _jsx(EyeOff, { className: "w-4 h-4 mr-2" }), hidePasswords ? t('users.showPasswords') : t('users.hidePasswords')] }), _jsx(Can, { permission: "users.create", children: _jsxs(Button, { onClick: openNew, className: "text-white", style: { background: '#2575D1' }, children: [_jsx(Plus, { className: "w-4 h-4 mr-2" }), " ", t('users.addUser')] }) })] })] }), _jsxs("div", { className: "bg-card rounded-xl shadow-sm border border-border flex-1 min-h-0 flex flex-col overflow-hidden", children: [_jsx("div", { className: "shrink-0 p-4 border-b border-border", children: _jsxs("div", { className: "relative w-64", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { placeholder: t('users.searchPlaceholder'), value: search, onChange: (e) => setSearch(e.target.value), className: "pl-9" })] }) }), _jsx("div", { className: "flex-1 min-h-0 overflow-y-auto overflow-x-auto", children: loading ? (_jsx("div", { className: "flex items-center justify-center h-32", children: _jsx("div", { className: "w-6 h-6 border-2 border-border border-t-[#2575D1] rounded-full animate-spin" }) })) : (_jsxs("table", { className: "w-full chemctrl-table", children: [_jsx("thead", { className: "sticky top-0 z-10 bg-card", children: _jsxs("tr", { className: "border-b border-border", children: [_jsx("th", { className: "px-4 py-3 text-left", children: t('common.name') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('users.fields.username') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('users.fields.password') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('users.fields.cargo') }), _jsx("th", { className: "px-4 py-3 text-center", children: t('users.fields.profile') }), _jsx("th", { className: "px-4 py-3 text-center", children: t('users.fields.type') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('users.fields.client') }), _jsx("th", { className: "px-4 py-3 text-center", children: t('users.fields.status') }), _jsx("th", { className: "px-4 py-3 text-center", children: t('common.actions') })] }) }), _jsx("tbody", { children: filtered.map((u) => {
                                        const inactive = u.status === 'Inativo';
                                        return (_jsxs("tr", { className: "border-b border-border", style: { opacity: inactive ? 0.5 : 1 }, children: [_jsx("td", { className: "px-4 py-3", children: _jsxs("div", { className: "flex items-center gap-2", children: [_jsx("div", { className: "w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold text-white", style: { background: '#2575D1' }, children: (u.nome_completo || 'U').charAt(0).toUpperCase() }), _jsx("span", { className: "font-medium text-sm", children: u.nome_completo || t('common.notAvailable') })] }) }), _jsx("td", { className: "px-4 py-3 text-sm text-muted-foreground font-mono", children: u.usuario || t('common.notAvailable') }), _jsx("td", { className: "px-4 py-3 text-sm font-mono", children: hidePasswords
                                                        ? _jsx("span", { className: "text-muted-foreground/60 tracking-widest select-none", children: "\u2022\u2022\u2022\u2022\u2022\u2022" })
                                                        : (u.senha || t('common.notAvailable')) }), _jsx("td", { className: "px-4 py-3 text-sm text-muted-foreground", children: u.cargo || t('common.notAvailable') }), _jsx("td", { className: "px-4 py-3 text-center", children: profileBadge(resolveProfileName(u)) }), _jsx("td", { className: "px-4 py-3 text-center", children: _jsx("span", { className: `text-xs font-medium px-2 py-0.5 rounded-full ${u.tipo === 'externo' ? 'bg-purple-100 text-purple-700' : 'bg-green-100 text-green-700'}`, children: translateUserType(u.tipo || 'interno') }) }), _jsx("td", { className: "px-4 py-3 text-sm text-muted-foreground", children: u.cliente || t('common.notAvailable') }), _jsx("td", { className: "px-4 py-3 text-center", children: _jsx("span", { className: `text-xs font-semibold px-2.5 py-1 rounded-full ${inactive ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`, children: translateUserStatus(inactive ? 'Inativo' : 'Ativo') }) }), _jsx("td", { className: "px-4 py-3 text-center", children: _jsxs("div", { className: "flex items-center justify-center gap-1", children: [_jsx(Can, { permission: "users.edit", children: _jsx("button", { onClick: () => openEdit(u), className: "p-1.5 rounded hover:bg-blue-50", title: t('buttons.edit'), children: _jsx(Pencil, { className: "w-3.5 h-3.5 text-blue-500" }) }) }), _jsx(Can, { permission: "profiles.edit", children: _jsx(Link, { to: `/painel/permissoes?user=${encodeURIComponent(u.id)}`, className: "p-1.5 rounded hover:bg-blue-50 inline-flex", title: t('users.actions.managePermissions'), children: _jsx(Shield, { className: "w-3.5 h-3.5 text-blue-500" }) }) }), _jsx(Can, { permission: "users.edit", children: _jsx("button", { onClick: () => toggleGuard.run(() => toggleActive(u)), disabled: toggleGuard.busy, className: "p-1.5 rounded hover:bg-muted disabled:opacity-50", title: inactive ? t('users.actions.activate') : t('users.actions.deactivate'), children: _jsx(Power, { className: `w-3.5 h-3.5 ${inactive ? 'text-green-500' : 'text-red-400'}` }) }) }), _jsx(Can, { permission: "users.delete", children: _jsx("button", { onClick: () => deleteUser(u), className: "p-1.5 rounded hover:bg-red-50", title: t('buttons.delete'), children: _jsx(Trash2, { className: "w-3.5 h-3.5 text-red-500" }) }) })] }) })] }, u.id));
                                    }) })] })) }), _jsx("div", { className: "shrink-0 border-t border-border bg-muted/50 px-4 py-1.5", children: _jsxs("div", { className: "flex items-center gap-4 text-xs flex-wrap", children: [_jsxs("span", { className: "text-muted-foreground", children: [t('users.footer.total'), ": ", _jsx("span", { className: "font-bold", children: users.length })] }), _jsxs("span", { className: "text-muted-foreground", children: [t('users.footer.internal'), ": ", _jsx("span", { className: "font-bold text-green-600", children: users.filter((u) => u.tipo === 'interno').length })] }), _jsxs("span", { className: "text-muted-foreground", children: [t('users.footer.external'), ": ", _jsx("span", { className: "font-bold text-purple-600", children: users.filter((u) => u.tipo === 'externo').length })] }), _jsxs("span", { className: "text-muted-foreground", children: [t('users.footer.active'), ": ", _jsx("span", { className: "font-bold text-green-600", children: users.filter((u) => u.status === 'Ativo').length })] }), _jsxs("span", { className: "text-muted-foreground", children: [t('users.footer.inactive'), ": ", _jsx("span", { className: "font-bold text-red-600", children: users.filter((u) => u.status === 'Inativo').length })] })] }) })] }), _jsx(Dialog, { open: showForm, onOpenChange: setShowForm, children: _jsxs(DialogContent, { className: "max-w-lg max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { className: "text-base font-bold", children: editingId ? t('users.edit') : t('users.addUser') }) }), _jsxs("div", { className: "grid gap-4", children: [_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: [t('users.fields.fullName'), " *"] }), _jsx(Input, { value: form.nome_completo, onChange: (e) => handleNomeChange(e.target.value), placeholder: t('users.placeholders.fullName') })] }), _jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: [t('users.fields.username'), " *"] }), _jsx(Input, { value: form.usuario, onChange: (e) => setForm({ ...form, usuario: e.target.value }), placeholder: t('users.placeholders.username') })] }), _jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: [t('users.fields.password'), " ", editingId ? t('users.passwordKeepBlank') : '*'] }), _jsx(Input, { type: "password", autoComplete: "new-password", value: form.senha, onChange: (e) => setForm({ ...form, senha: e.target.value }), placeholder: editingId ? t('users.placeholders.passwordNew') : t('users.placeholders.passwordInitial') })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: t('users.fields.cargo') }), _jsx(Input, { value: form.cargo, onChange: (e) => setForm({ ...form, cargo: e.target.value }), placeholder: t('users.placeholders.cargo') })] }), _jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: [t('users.fields.type'), " *"] }), _jsxs(Select, { value: form.tipo, onValueChange: handleTipoChange, children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, {}) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "interno", children: t('users.types.internal') }), _jsx(SelectItem, { value: "externo", children: t('users.types.external') })] })] })] }), _jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: [t('users.fields.profile'), " *"] }), _jsxs(Select, { value: form.perfil_id, onValueChange: (v) => setForm({ ...form, perfil_id: v }), children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, { placeholder: t('users.placeholders.profile') }) }), _jsx(SelectContent, { children: displayProfiles.map((p) => (_jsx(SelectItem, { value: p.id, children: p.nome }, p.id))) })] }), form.tipo === 'externo' && (_jsx("p", { className: "text-xs text-muted-foreground mt-1", children: t('users.externalAccessNote') }))] }), editingId && (_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: t('users.fields.status') }), _jsxs(Select, { value: form.status, onValueChange: (v) => setForm({ ...form, status: v }), children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, {}) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "Ativo", children: t('users.status.active') }), _jsx(SelectItem, { value: "Inativo", children: t('users.status.inactive') })] })] })] })), form.tipo === 'externo' && (_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: [t('users.fields.client'), " *"] }), _jsx(SearchableSelect, { value: form.cliente || '', options: clientesCatalog, getOptionLabel: (c) => c.nome, getOptionValue: (c) => c.id, onChange: (label) => setForm({ ...form, cliente: label }), placeholder: t('users.placeholders.client') })] }))] }), _jsxs("div", { className: "flex justify-end gap-2 mt-4", children: [_jsx(Button, { variant: "outline", onClick: () => setShowForm(false), children: t('buttons.cancel') }), _jsx(Button, { onClick: saveUser, disabled: saving, className: "text-white", style: { background: '#2575D1' }, children: saving ? t('common.saving') : editingId ? t('buttons.save') : t('buttons.register') })] })] }) }), _jsx(Dialog, { open: confirmDelete.open, onOpenChange: (open) => !open && setConfirmDelete({ open: false, user: null }), children: _jsxs(DialogContent, { className: "max-w-sm", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { className: "text-base font-bold", children: t('users.deleteConfirm.title') }) }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('users.deleteConfirm.message', { name: confirmDelete.user?.nome_completo, username: confirmDelete.user?.usuario }) }), _jsxs("div", { className: "flex justify-end gap-2 mt-4", children: [_jsx(Button, { variant: "outline", onClick: () => setConfirmDelete({ open: false, user: null }), disabled: deleteGuard.busy, children: t('buttons.cancel') }), _jsx(Button, { onClick: () => deleteGuard.run(confirmDeleteUser), disabled: deleteGuard.busy, className: "text-white", style: { background: '#dc2626' }, children: deleteGuard.busy ? t('common.saving') : t('buttons.delete') })] })] }) })] }));
}
