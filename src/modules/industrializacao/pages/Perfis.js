import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Copy, Pencil, Trash2, Search, Save, ChevronDown, ChevronRight, Shield, } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { useToast } from '@shared/components/ui/use-toast';
import { Can } from '@industrializacao/lib/rbac/Can';
import { ADMIN_PROTECTED_KEYS, RBAC_ADMIN_SLUG, getAllPermissionKeys, permissionKey, permissionModules, } from '@industrializacao/lib/rbac/permissionCatalog';
import { createProfile, deleteProfile, duplicateProfile, getProfilePermissions, getProfileModules, listProfiles, replaceProfilePermissions, replaceProfileModules, updateProfileMeta, } from '@industrializacao/lib/rbac/rbacApi';
import { APP_MODULES } from '@/lib/modules/catalog';
import { cn } from '@shared/lib/utils';
const ALL_KEYS = getAllPermissionKeys();
function profilesEqual(a, b) {
    if (a.size !== b.size)
        return false;
    for (const k of a)
        if (!b.has(k))
            return false;
    return true;
}
export default function Perfis() {
    const { t } = useTranslation();
    const { toast } = useToast();
    const [profiles, setProfiles] = useState([]);
    const [loading, setLoading] = useState(true);
    const [selectedId, setSelectedId] = useState(null);
    const [permSet, setPermSet] = useState(() => new Set());
    const [savedPermSet, setSavedPermSet] = useState(() => new Set());
    const [moduleSet, setModuleSet] = useState(() => new Set());
    const [savedModuleSet, setSavedModuleSet] = useState(() => new Set());
    const [loadingPerms, setLoadingPerms] = useState(false);
    const [saving, setSaving] = useState(false);
    const [search, setSearch] = useState('');
    const [expandedModules, setExpandedModules] = useState(() => Object.fromEntries(permissionModules.map((m) => [m.id, false])));
    const [mobileShowPanel, setMobileShowPanel] = useState(false);
    const [metaDialog, setMetaDialog] = useState({ open: false, mode: 'create', nome: '', descricao: '', status: 'Ativo' });
    const [dupDialog, setDupDialog] = useState({ open: false, nome: '' });
    const [deleteDialog, setDeleteDialog] = useState({ open: false });
    const [discardDialog, setDiscardDialog] = useState({ open: false, nextId: null });
    const selected = profiles.find((p) => p.id === selectedId) || null;
    const dirty = !profilesEqual(permSet, savedPermSet)
        || !profilesEqual(moduleSet, savedModuleSet);
    const totalKeys = ALL_KEYS.length;
    const loadProfiles = useCallback(async (preferId) => {
        setLoading(true);
        try {
            const rows = await listProfiles();
            const list = Array.isArray(rows) ? rows : [];
            setProfiles(list);
            const nextId = preferId && list.some((p) => p.id === preferId)
                ? preferId
                : (list[0]?.id || null);
            setSelectedId(nextId);
        }
        catch (err) {
            toast({ title: err.message || t('profiles.messages.loadError'), variant: 'destructive' });
        }
        finally {
            setLoading(false);
        }
    }, [t, toast]);
    useEffect(() => {
        loadProfiles();
    }, [loadProfiles]);
    useEffect(() => {
        if (!selectedId) {
            setPermSet(new Set());
            setSavedPermSet(new Set());
            setModuleSet(new Set());
            setSavedModuleSet(new Set());
            return;
        }
        let cancelled = false;
        (async () => {
            setLoadingPerms(true);
            try {
                const [keys, mods] = await Promise.all([
                    getProfilePermissions(selectedId),
                    getProfileModules(selectedId).catch(() => []),
                ]);
                if (cancelled)
                    return;
                const nextPerms = new Set(Array.isArray(keys) ? keys : []);
                setPermSet(nextPerms);
                setSavedPermSet(new Set(nextPerms));
                const nextMods = new Set(Array.isArray(mods) ? mods : []);
                setModuleSet(nextMods);
                setSavedModuleSet(new Set(nextMods));
            }
            catch (err) {
                if (!cancelled) {
                    toast({ title: err.message || t('profiles.messages.loadPermsError'), variant: 'destructive' });
                }
            }
            finally {
                if (!cancelled)
                    setLoadingPerms(false);
            }
        })();
        return () => { cancelled = true; };
    }, [selectedId, t, toast]);
    const selectProfile = (id) => {
        if (id === selectedId) {
            setMobileShowPanel(true);
            return;
        }
        if (dirty) {
            setDiscardDialog({ open: true, nextId: id });
            return;
        }
        setSelectedId(id);
        setMobileShowPanel(true);
    };
    const togglePermission = (key) => {
        setPermSet((prev) => {
            const next = new Set(prev);
            if (next.has(key))
                next.delete(key);
            else
                next.add(key);
            return next;
        });
    };
    const toggleAppModule = (moduleId) => {
        setModuleSet((prev) => {
            const next = new Set(prev);
            if (next.has(moduleId))
                next.delete(moduleId);
            else
                next.add(moduleId);
            return next;
        });
    };
    const setModuleKeys = (keys, enabled) => {
        setPermSet((prev) => {
            const next = new Set(prev);
            keys.forEach((k) => {
                if (enabled)
                    next.add(k);
                else
                    next.delete(k);
            });
            return next;
        });
    };
    const filteredModules = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q)
            return permissionModules;
        return permissionModules
            .map((mod) => {
            const moduleLabel = t(mod.labelKey).toLowerCase();
            const resources = mod.resources
                .map((res) => {
                const resLabel = t(res.labelKey).toLowerCase();
                const actions = res.actions.filter((action) => {
                    const aLabel = t(action.labelKey).toLowerCase();
                    const key = permissionKey(res.id, action.key).toLowerCase();
                    return moduleLabel.includes(q)
                        || resLabel.includes(q)
                        || aLabel.includes(q)
                        || key.includes(q);
                });
                if (!actions.length && !resLabel.includes(q) && !moduleLabel.includes(q))
                    return null;
                return { ...res, actions: actions.length ? actions : res.actions };
            })
                .filter(Boolean);
            if (!resources.length)
                return null;
            return { ...mod, resources };
        })
            .filter(Boolean);
    }, [search, t]);
    useEffect(() => {
        if (!search.trim())
            return;
        setExpandedModules((prev) => {
            const next = { ...prev };
            filteredModules.forEach((m) => { next[m.id] = true; });
            return next;
        });
    }, [search, filteredModules]);
    const isAdminProfile = selected?.slug === RBAC_ADMIN_SLUG
        || selected?.id === 'perfil_administrador'
        || (selected?.nome || '').trim().toLowerCase() === 'administrador';
    const isSystemProfile = Boolean(selected?.is_system) || isAdminProfile;
    const savePermissions = async () => {
        if (!selectedId)
            return;
        // Proteção só do perfil Administrador — não aplicar a Supervisor/Operacional/etc.
        if (isAdminProfile) {
            const missing = ADMIN_PROTECTED_KEYS.filter((k) => !permSet.has(k));
            if (missing.length) {
                toast({ title: t('profiles.messages.adminProtected'), variant: 'destructive' });
                return;
            }
        }
        setSaving(true);
        try {
            const [permResult, modResult] = await Promise.all([
                replaceProfilePermissions(selectedId, Array.from(permSet)),
                replaceProfileModules(selectedId, Array.from(moduleSet)),
            ]);
            if (permResult?.success === false) {
                throw new Error(permResult.error || t('profiles.messages.saveError'));
            }
            if (modResult?.success === false) {
                throw new Error(modResult.error || t('profiles.messages.saveError'));
            }
            setSavedPermSet(new Set(permSet));
            setSavedModuleSet(new Set(moduleSet));
            await loadProfiles(selectedId);
            toast({ title: t('profiles.messages.saved') });
        }
        catch (err) {
            toast({ title: err.message || t('profiles.messages.saveError'), variant: 'destructive' });
        }
        finally {
            setSaving(false);
        }
    };
    const openCreate = () => {
        setMetaDialog({ open: true, mode: 'create', nome: '', descricao: '', status: 'Ativo' });
    };
    const openEditMeta = () => {
        if (!selected)
            return;
        setMetaDialog({
            open: true,
            mode: 'edit',
            nome: selected.nome || '',
            descricao: selected.descricao || '',
            status: selected.status || 'Ativo',
        });
    };
    const saveMeta = async () => {
        if (!metaDialog.nome.trim()) {
            toast({ title: t('profiles.messages.nameRequired'), variant: 'destructive' });
            return;
        }
        try {
            if (metaDialog.mode === 'create') {
                const result = await createProfile({
                    nome: metaDialog.nome.trim(),
                    descricao: metaDialog.descricao || '',
                    status: metaDialog.status,
                });
                if (result?.success === false)
                    throw new Error(result.error);
                setMetaDialog((d) => ({ ...d, open: false }));
                await loadProfiles(result?.perfil?.id || result?.id);
                toast({ title: t('profiles.messages.created') });
            }
            else {
                const result = await updateProfileMeta(selectedId, {
                    nome: metaDialog.nome.trim(),
                    descricao: metaDialog.descricao || '',
                    status: metaDialog.status,
                });
                if (result?.success === false)
                    throw new Error(result.error);
                setMetaDialog((d) => ({ ...d, open: false }));
                await loadProfiles(selectedId);
                toast({ title: t('profiles.messages.updated') });
            }
        }
        catch (err) {
            toast({ title: err.message || t('profiles.messages.saveError'), variant: 'destructive' });
        }
    };
    const confirmDuplicate = async () => {
        if (!selectedId || !dupDialog.nome.trim()) {
            toast({ title: t('profiles.messages.nameRequired'), variant: 'destructive' });
            return;
        }
        try {
            const result = await duplicateProfile(selectedId, dupDialog.nome.trim());
            if (result?.success === false)
                throw new Error(result.error);
            setDupDialog({ open: false, nome: '' });
            await loadProfiles(result?.perfil?.id || result?.id);
            toast({ title: t('profiles.messages.duplicated') });
        }
        catch (err) {
            toast({ title: err.message || t('profiles.messages.saveError'), variant: 'destructive' });
        }
    };
    const confirmDelete = async () => {
        if (!selectedId)
            return;
        try {
            const result = await deleteProfile(selectedId);
            if (result?.success === false)
                throw new Error(result.error);
            setDeleteDialog({ open: false });
            setSelectedId(null);
            await loadProfiles();
            toast({ title: t('profiles.messages.deleted') });
        }
        catch (err) {
            toast({ title: err.message || t('profiles.messages.deleteError'), variant: 'destructive' });
        }
    };
    const grantedCount = (profile) => Number(profile.permissions_count ?? profile.permission_count ?? 0);
    const usersCount = (profile) => Number(profile.users_count ?? profile.user_count ?? 0);
    const percent = (profile) => {
        const count = selectedId === profile.id ? permSet.size : grantedCount(profile);
        if (!totalKeys)
            return 0;
        return Math.round((count / totalKeys) * 100);
    };
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden", children: [_jsxs("div", { className: "shrink-0 flex items-center justify-between mb-4 gap-3 flex-wrap", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold", children: t('profiles.title') }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('profiles.subtitle') })] }), _jsxs("div", { className: "flex items-center gap-2 flex-wrap", children: [_jsx(Can, { permission: "profiles.create", children: _jsxs(Button, { onClick: openCreate, className: "text-white", style: { background: '#2575D1' }, children: [_jsx(Plus, { className: "w-4 h-4 mr-2" }), " ", t('profiles.new')] }) }), _jsx(Can, { permission: "profiles.create", children: _jsxs(Button, { variant: "outline", disabled: !selected, onClick: () => setDupDialog({ open: true, nome: selected ? `${selected.nome} (cópia)` : '' }), children: [_jsx(Copy, { className: "w-4 h-4 mr-2" }), " ", t('profiles.duplicate')] }) })] })] }), _jsxs("div", { className: "flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 overflow-hidden", children: [_jsx("div", { className: cn('lg:col-span-4 bg-card rounded-xl border border-border shadow-sm flex flex-col min-h-0 overflow-hidden', mobileShowPanel ? 'hidden lg:flex' : 'flex'), children: _jsx("div", { className: "flex-1 min-h-0 overflow-y-auto", children: loading ? (_jsx("div", { className: "flex items-center justify-center h-32", children: _jsx("div", { className: "w-6 h-6 border-2 border-border border-t-[#2575D1] rounded-full animate-spin" }) })) : profiles.length === 0 ? (_jsx("div", { className: "p-6 text-sm text-muted-foreground text-center", children: t('profiles.empty') })) : (_jsxs("table", { className: "w-full chemctrl-table text-sm", children: [_jsx("thead", { className: "sticky top-0 z-10 bg-card", children: _jsxs("tr", { className: "border-b border-border", children: [_jsx("th", { className: "px-3 py-2 text-left", children: t('profiles.columns.name') }), _jsx("th", { className: "px-2 py-2 text-center", children: t('profiles.columns.users') }), _jsx("th", { className: "px-2 py-2 text-center", children: t('profiles.columns.perms') }), _jsx("th", { className: "px-2 py-2 text-center", children: t('profiles.columns.status') })] }) }), _jsx("tbody", { children: profiles.map((p) => {
                                            const active = p.id === selectedId;
                                            const pct = percent(p);
                                            return (_jsxs("tr", { onClick: () => selectProfile(p.id), className: cn('border-b border-border cursor-pointer transition-colors', active ? 'bg-blue-50 dark:bg-blue-950/30' : 'hover:bg-muted/50'), children: [_jsxs("td", { className: "px-3 py-2.5", children: [_jsx("div", { className: "font-medium", children: p.nome }), _jsxs("div", { className: "text-[10px] text-muted-foreground mt-0.5", children: [pct, "%"] })] }), _jsx("td", { className: "px-2 py-2.5 text-center tabular-nums", children: usersCount(p) }), _jsx("td", { className: "px-2 py-2.5 text-center tabular-nums", children: selectedId === p.id ? permSet.size : grantedCount(p) }), _jsx("td", { className: "px-2 py-2.5 text-center", children: _jsx("span", { className: cn('text-[10px] font-semibold px-2 py-0.5 rounded-full', p.status === 'Inativo' ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'), children: p.status === 'Inativo' ? t('users.status.inactive') : t('users.status.active') }) })] }, p.id));
                                        }) })] })) }) }), _jsx("div", { className: cn('lg:col-span-8 bg-card rounded-xl border border-border shadow-sm flex flex-col min-h-0 overflow-hidden', mobileShowPanel ? 'flex' : 'hidden lg:flex'), children: !selected ? (_jsxs("div", { className: "flex-1 flex flex-col items-center justify-center text-muted-foreground gap-2 p-8", children: [_jsx(Shield, { className: "w-10 h-10 opacity-30" }), _jsx("p", { className: "text-sm", children: t('profiles.selectHint') })] })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "shrink-0 border-b border-border p-4 flex flex-col gap-3", children: [_jsxs("div", { className: "flex items-start justify-between gap-3 flex-wrap", children: [_jsxs("div", { children: [_jsxs("button", { type: "button", className: "lg:hidden text-xs text-[#2575D1] mb-1", onClick: () => setMobileShowPanel(false), children: ["\u2190 ", t('profiles.backToList')] }), _jsxs("h2", { className: "text-lg font-semibold flex items-center gap-2", children: [selected.nome, isSystemProfile && (_jsx("span", { className: "text-[10px] font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-700", children: t('profiles.systemBadge') }))] }), _jsx("p", { className: "text-xs text-muted-foreground", children: t('profiles.permSummary', {
                                                                granted: permSet.size,
                                                                total: totalKeys,
                                                                percent: totalKeys ? Math.round((permSet.size / totalKeys) * 100) : 0,
                                                            }) })] }), _jsxs("div", { className: "flex items-center gap-2 flex-wrap", children: [_jsx(Can, { permission: "profiles.edit", children: _jsxs(Button, { variant: "outline", size: "sm", onClick: openEditMeta, children: [_jsx(Pencil, { className: "w-3.5 h-3.5 mr-1.5" }), " ", t('profiles.editName')] }) }), _jsx(Can, { permission: "profiles.delete", children: _jsxs(Button, { variant: "outline", size: "sm", disabled: isSystemProfile || usersCount(selected) > 0, onClick: () => setDeleteDialog({ open: true }), children: [_jsx(Trash2, { className: "w-3.5 h-3.5 mr-1.5" }), " ", t('buttons.delete')] }) }), _jsx(Can, { permission: "profiles.edit", children: _jsxs(Button, { size: "sm", disabled: !dirty || saving || loadingPerms, onClick: savePermissions, className: "text-white", style: { background: '#2575D1' }, children: [_jsx(Save, { className: "w-3.5 h-3.5 mr-1.5" }), saving ? t('common.saving') : t('profiles.savePermissions')] }) })] })] }), _jsxs("div", { className: "relative max-w-md", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { className: "pl-9", placeholder: t('profiles.searchPermission'), value: search, onChange: (e) => setSearch(e.target.value) })] })] }), _jsx("div", { className: "flex-1 min-h-0 overflow-y-auto p-4 space-y-3", children: loadingPerms ? (_jsx("div", { className: "flex items-center justify-center h-32", children: _jsx("div", { className: "w-6 h-6 border-2 border-border border-t-[#2575D1] rounded-full animate-spin" }) })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "border border-border rounded-lg overflow-hidden", children: [_jsxs("div", { className: "px-3 py-2 bg-muted/40", children: [_jsx("p", { className: "text-sm font-semibold", children: t('profiles.accessModules.title') }), _jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: t('profiles.accessModules.subtitle') })] }), _jsx("div", { className: "p-3 grid grid-cols-1 sm:grid-cols-2 gap-2", children: APP_MODULES.map((mod) => {
                                                            const checked = moduleSet.has(mod.id);
                                                            return (_jsxs("label", { className: "flex items-start gap-2.5 rounded-md border border-border px-3 py-2.5 text-sm hover:bg-muted/50 cursor-pointer", children: [_jsx("input", { type: "checkbox", className: "mt-0.5 rounded border-border", checked: checked, disabled: loadingPerms, onChange: () => toggleAppModule(mod.id) }), _jsxs("span", { children: [_jsx("span", { className: "font-medium block", children: t(mod.titleKey) }), _jsx("span", { className: "text-xs text-muted-foreground", children: t(`profiles.accessModules.hints.${mod.id}`) })] })] }, mod.id));
                                                        }) })] }), filteredModules.map((mod) => {
                                                const moduleKeys = mod.resources.flatMap((res) => res.actions.map((a) => permissionKey(res.id, a.key)));
                                                const allOn = moduleKeys.every((k) => permSet.has(k));
                                                const isOpen = expandedModules[mod.id];
                                                return (_jsxs("div", { className: "border border-border rounded-lg overflow-hidden", children: [_jsxs("div", { className: "flex items-center gap-2 px-3 py-2 bg-muted/40", children: [_jsxs("button", { type: "button", className: "flex items-center gap-2 flex-1 text-left", onClick: () => setExpandedModules((p) => ({ ...p, [mod.id]: !p[mod.id] })), children: [isOpen ? _jsx(ChevronDown, { className: "w-4 h-4" }) : _jsx(ChevronRight, { className: "w-4 h-4" }), _jsx("span", { className: "text-sm font-semibold", children: t(mod.labelKey) }), _jsxs("span", { className: "text-[10px] text-muted-foreground", children: [moduleKeys.filter((k) => permSet.has(k)).length, "/", moduleKeys.length] })] }), _jsxs(Can, { permission: "profiles.edit", children: [_jsx(Button, { type: "button", variant: "ghost", size: "sm", className: "h-7 text-xs", onClick: () => setModuleKeys(moduleKeys, true), children: t('profiles.selectAll') }), _jsx(Button, { type: "button", variant: "ghost", size: "sm", className: "h-7 text-xs", onClick: () => setModuleKeys(moduleKeys, false), disabled: allOn && isAdminProfile && moduleKeys.some((k) => ADMIN_PROTECTED_KEYS.includes(k)), children: t('profiles.deselectAll') })] })] }), isOpen && (_jsx("div", { className: "p-3 space-y-4", children: mod.resources.map((res) => (_jsxs("div", { children: [_jsx("p", { className: "text-xs font-medium text-muted-foreground mb-2", children: t(res.labelKey) }), _jsx("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-1.5", children: res.actions.map((action) => {
                                                                            const key = permissionKey(res.id, action.key);
                                                                            const checked = permSet.has(key);
                                                                            return (_jsxs("label", { className: "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted/50 cursor-pointer", children: [_jsx("input", { type: "checkbox", className: "rounded border-border", checked: checked, onChange: () => togglePermission(key) }), _jsx("span", { children: t(action.labelKey) })] }, key));
                                                                        }) })] }, res.id))) }))] }, mod.id));
                                            })] })) })] })) })] }), _jsx(Dialog, { open: metaDialog.open, onOpenChange: (open) => setMetaDialog((d) => ({ ...d, open })), children: _jsxs(DialogContent, { className: "max-w-md", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: metaDialog.mode === 'create' ? t('profiles.new') : t('profiles.editName') }) }), _jsxs("div", { className: "grid gap-3", children: [_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: [t('profiles.fields.name'), " *"] }), _jsx(Input, { value: metaDialog.nome, onChange: (e) => setMetaDialog((d) => ({ ...d, nome: e.target.value })) })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: t('profiles.fields.description') }), _jsx(Input, { value: metaDialog.descricao, onChange: (e) => setMetaDialog((d) => ({ ...d, descricao: e.target.value })) })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: t('profiles.fields.status') }), _jsxs(Select, { value: metaDialog.status, onValueChange: (v) => setMetaDialog((d) => ({ ...d, status: v })), children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, {}) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "Ativo", children: t('users.status.active') }), _jsx(SelectItem, { value: "Inativo", children: t('users.status.inactive') })] })] })] })] }), _jsxs("div", { className: "flex justify-end gap-2 mt-4", children: [_jsx(Button, { variant: "outline", onClick: () => setMetaDialog((d) => ({ ...d, open: false })), children: t('buttons.cancel') }), _jsx(Button, { onClick: saveMeta, className: "text-white", style: { background: '#2575D1' }, children: t('buttons.save') })] })] }) }), _jsx(Dialog, { open: dupDialog.open, onOpenChange: (open) => setDupDialog((d) => ({ ...d, open })), children: _jsxs(DialogContent, { className: "max-w-sm", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: t('profiles.duplicate') }) }), _jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: [t('profiles.fields.name'), " *"] }), _jsx(Input, { value: dupDialog.nome, onChange: (e) => setDupDialog((d) => ({ ...d, nome: e.target.value })) })] }), _jsxs("div", { className: "flex justify-end gap-2 mt-4", children: [_jsx(Button, { variant: "outline", onClick: () => setDupDialog({ open: false, nome: '' }), children: t('buttons.cancel') }), _jsx(Button, { onClick: confirmDuplicate, className: "text-white", style: { background: '#2575D1' }, children: t('profiles.duplicate') })] })] }) }), _jsx(Dialog, { open: deleteDialog.open, onOpenChange: (open) => !open && setDeleteDialog({ open: false }), children: _jsxs(DialogContent, { className: "max-w-sm", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: t('profiles.deleteConfirm.title') }) }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('profiles.deleteConfirm.message', { name: selected?.nome }) }), _jsxs("div", { className: "flex justify-end gap-2 mt-4", children: [_jsx(Button, { variant: "outline", onClick: () => setDeleteDialog({ open: false }), children: t('buttons.cancel') }), _jsx(Button, { onClick: confirmDelete, className: "text-white", style: { background: '#dc2626' }, children: t('buttons.delete') })] })] }) }), _jsx(Dialog, { open: discardDialog.open, onOpenChange: (open) => !open && setDiscardDialog({ open: false, nextId: null }), children: _jsxs(DialogContent, { className: "max-w-sm", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: t('profiles.discard.title') }) }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('profiles.discard.message') }), _jsxs("div", { className: "flex justify-end gap-2 mt-4", children: [_jsx(Button, { variant: "outline", onClick: () => setDiscardDialog({ open: false, nextId: null }), children: t('buttons.cancel') }), _jsx(Button, { onClick: () => {
                                        const next = discardDialog.nextId;
                                        setDiscardDialog({ open: false, nextId: null });
                                        setSelectedId(next);
                                        setMobileShowPanel(true);
                                    }, className: "text-white", style: { background: '#2575D1' }, children: t('profiles.discard.confirm') })] })] }) })] }));
}
