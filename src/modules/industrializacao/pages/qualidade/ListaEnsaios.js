import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useState, useMemo, useCallback, useEffect, useRef, startTransition } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { useQualityTests } from '@industrializacao/hooks/useQualityTests';
import { propagateAnalysisOnSpecs, removeAnalysisFromSpecs, } from '@industrializacao/lib/qualitySpecComposition';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { Plus, Search, Eye, Pencil, Trash2, Loader2 } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Switch } from '@shared/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { useToast } from '@shared/components/ui/use-toast';
import { cn } from '@shared/lib/utils';
import { useDebouncedValue } from '@shared/hooks/useDebouncedValue';
const ROW_STYLE = { contentVisibility: 'auto', containIntrinsicSize: '0 44px' };
const normalizeName = (name) => (name || '').trim();
const nameKey = (name) => normalizeName(name).toLocaleUpperCase('pt-BR');
const isActiveValue = (value) => value !== false && value !== 'false' && value !== 0;
const STATUS_STORAGE_KEY = 'chemctrl.quality_analyses.status';
const readLocalStatuses = () => {
    try {
        const raw = localStorage.getItem(STATUS_STORAGE_KEY);
        return raw ? JSON.parse(raw) : {};
    }
    catch {
        return {};
    }
};
const writeLocalStatuses = (map) => {
    try {
        localStorage.setItem(STATUS_STORAGE_KEY, JSON.stringify(map));
    }
    catch {
        // ignore quota / private mode
    }
};
const emptyForm = { analysis_name: '', methodology: '', unit: '' };
const DEFAULT_CREATED_BY = 'Marcelo Amaral';
/**
 * Catálogo da Lista de Ensaios. O uso por produto vem do Cadastro CQ
 * (cadastro_analises), já agrupado: uma ficha por ensaio, com analyses[].
 */
export default function ListaEnsaios() {
    const { t } = useTranslation();
    const { toast } = useToast();
    const { user } = useInternalAuth();
    const currentUserName = user?.nome_completo || user?.nome || user?.full_name || '';
    const { data: tests, rows: specRows, loading: loadingTests, reload: reloadTests } = useQualityTests();
    const [catalog, setCatalog] = useState([]);
    const [catalogAvailable, setCatalogAvailable] = useState(false);
    const [loadingCatalog, setLoadingCatalog] = useState(true);
    const [localStatuses, setLocalStatuses] = useState(() => readLocalStatuses());
    const [togglingKey, setTogglingKey] = useState(null);
    const syncingRef = useRef(false);
    const backfillCreatedByRef = useRef(false);
    const [search, setSearch] = useState('');
    const debouncedSearch = useDebouncedValue(search, 250);
    const [showForm, setShowForm] = useState(false);
    const [showView, setShowView] = useState(false);
    const [editing, setEditing] = useState(null);
    const [viewing, setViewing] = useState(null);
    const [form, setForm] = useState(emptyForm);
    const [saving, setSaving] = useState(false);
    const loadCatalog = useCallback(async ({ silent = false } = {}) => {
        if (!silent)
            setLoadingCatalog(true);
        try {
            const rows = await base44.entities.QualityAnalysis.list('analysis_name', 500);
            startTransition(() => {
                setCatalog(rows || []);
                setCatalogAvailable(true);
            });
            return rows || [];
        }
        catch {
            startTransition(() => {
                setCatalog([]);
                setCatalogAvailable(false);
            });
            return [];
        }
        finally {
            if (!silent)
                setLoadingCatalog(false);
        }
    }, []);
    useEffect(() => {
        loadCatalog();
    }, [loadCatalog]);
    // Removido backfill automático em montagem (mutava catálogo linha a linha a cada visita).
    /** Seed / sync catalog from analyses already registered in Cadastro CQ (idle, sem spinner). */
    useEffect(() => {
        if (!catalogAvailable || loadingTests || syncingRef.current)
            return;
        const existingKeys = new Set(catalog.map((c) => nameKey(c.analysis_name)));
        const toCreate = [];
        const seen = new Set();
        for (const test of tests) {
            for (const a of test.analyses || []) {
                const name = normalizeName(a.analysis_name);
                if (!name)
                    continue;
                const key = nameKey(name);
                if (existingKeys.has(key) || seen.has(key))
                    continue;
                seen.add(key);
                toCreate.push({
                    analysis_name: name,
                    methodology: normalizeName(a.methodology) || null,
                    unit: normalizeName(a.unit) || null,
                    is_active: localStatuses[key] !== false,
                    created_by: DEFAULT_CREATED_BY,
                });
            }
        }
        if (toCreate.length === 0)
            return;
        let cancelled = false;
        syncingRef.current = true;
        const timer = setTimeout(async () => {
            try {
                for (const row of toCreate) {
                    if (cancelled)
                        return;
                    try {
                        await base44.entities.QualityAnalysis.create(row);
                    }
                    catch {
                        // Unique conflict or race — ignore and continue
                    }
                }
                if (!cancelled)
                    await loadCatalog({ silent: true });
            }
            finally {
                syncingRef.current = false;
            }
        }, 0);
        return () => {
            cancelled = true;
            clearTimeout(timer);
            syncingRef.current = false;
        };
    }, [catalogAvailable, catalog, tests, loadingTests, loadCatalog, localStatuses]);
    const usageByKey = useMemo(() => {
        const map = new Map();
        for (const test of tests) {
            for (const a of test.analyses || []) {
                const name = normalizeName(a.analysis_name);
                if (!name)
                    continue;
                const key = nameKey(name);
                let entry = map.get(key);
                if (!entry) {
                    entry = {
                        analysis_name: name,
                        methodologies: new Map(),
                        units: new Map(),
                        products: new Map(),
                    };
                    map.set(key, entry);
                }
                if (a.methodology) {
                    const m = normalizeName(a.methodology);
                    entry.methodologies.set(m, (entry.methodologies.get(m) || 0) + 1);
                }
                if (a.unit) {
                    const u = normalizeName(a.unit);
                    entry.units.set(u, (entry.units.get(u) || 0) + 1);
                }
                if (test.product) {
                    entry.products.set(test.product, {
                        product: test.product,
                        client: test.client || '',
                        methodology: a.methodology || '',
                        unit: a.unit || '',
                        testId: test.id,
                    });
                }
            }
        }
        return map;
    }, [tests]);
    const pickMostCommon = (freqMap) => {
        let best = '';
        let bestCount = -1;
        for (const [value, count] of freqMap.entries()) {
            if (count > bestCount) {
                best = value;
                bestCount = count;
            }
        }
        return best;
    };
    const rows = useMemo(() => {
        const map = new Map();
        for (const [key, usage] of usageByKey.entries()) {
            map.set(key, {
                key,
                id: null,
                analysis_name: usage.analysis_name,
                methodology: pickMostCommon(usage.methodologies),
                unit: pickMostCommon(usage.units),
                productCount: usage.products.size,
                products: Array.from(usage.products.values()).sort((a, b) => a.product.localeCompare(b.product, 'pt-BR')),
                is_active: localStatuses[key] !== false,
                created_by: DEFAULT_CREATED_BY,
                fromCatalog: false,
            });
        }
        for (const item of catalog) {
            const key = nameKey(item.analysis_name);
            const usage = usageByKey.get(key);
            const existing = map.get(key);
            const active = isActiveValue(item.is_active);
            if (existing) {
                existing.id = item.id;
                existing.analysis_name = item.analysis_name || existing.analysis_name;
                existing.methodology = item.methodology || existing.methodology;
                existing.unit = item.unit || existing.unit;
                existing.is_active = active;
                existing.created_by = item.created_by || DEFAULT_CREATED_BY;
                existing.fromCatalog = true;
            }
            else {
                map.set(key, {
                    key,
                    id: item.id,
                    analysis_name: item.analysis_name,
                    methodology: item.methodology || '',
                    unit: item.unit || '',
                    productCount: usage?.products.size || 0,
                    products: usage
                        ? Array.from(usage.products.values()).sort((a, b) => a.product.localeCompare(b.product, 'pt-BR'))
                        : [],
                    is_active: active,
                    created_by: item.created_by || DEFAULT_CREATED_BY,
                    fromCatalog: true,
                });
            }
        }
        return Array.from(map.values())
            .sort((a, b) => a.analysis_name.localeCompare(b.analysis_name, 'pt-BR'))
            .map((row, index) => ({
            ...row,
            displayId: String(index + 1).padStart(2, '0'),
        }));
    }, [catalog, usageByKey, localStatuses]);
    const filtered = useMemo(() => {
        const q = debouncedSearch.trim().toLowerCase();
        if (!q)
            return rows;
        return rows.filter((row) => [row.analysis_name, row.methodology, row.unit, row.created_by]
            .some((v) => (v || '').toLowerCase().includes(q)));
    }, [rows, debouncedSearch]);
    const loading = loadingTests || loadingCatalog;
    const openNew = () => {
        setEditing(null);
        setForm(emptyForm);
        setShowForm(true);
    };
    const openEdit = (row) => {
        setEditing(row);
        setForm({
            analysis_name: row.analysis_name || '',
            methodology: row.methodology || '',
            unit: row.unit || '',
        });
        setShowForm(true);
    };
    const openView = (row) => {
        setViewing(row);
        setShowView(true);
    };
    const propagateToTests = (originalName, next) => propagateAnalysisOnSpecs(specRows, originalName, next);
    const removeFromTests = (analysisName) => removeAnalysisFromSpecs(specRows, analysisName);
    const persistLocalStatus = (key, active) => {
        setLocalStatuses((prev) => {
            const next = { ...prev, [key]: active };
            writeLocalStatuses(next);
            return next;
        });
    };
    const toggleStatus = async (row, nextActive) => {
        setTogglingKey(row.key);
        try {
            if (catalogAvailable && row.id) {
                await base44.entities.QualityAnalysis.update(row.id, { is_active: nextActive });
                setCatalog((prev) => prev.map((item) => (item.id === row.id ? { ...item, is_active: nextActive } : item)));
            }
            else if (catalogAvailable) {
                const created = await base44.entities.QualityAnalysis.create({
                    analysis_name: row.analysis_name,
                    methodology: row.methodology || null,
                    unit: row.unit || null,
                    is_active: nextActive,
                    created_by: currentUserName || null,
                    created_by_id: user?.id || null,
                });
                if (created?.id) {
                    setCatalog((prev) => [...prev, created]);
                }
                else {
                    await loadCatalog();
                }
            }
            else {
                persistLocalStatus(row.key, nextActive);
            }
            toast({
                title: nextActive
                    ? t('quality.listaEnsaios.messages.statusInUse')
                    : t('quality.listaEnsaios.messages.statusOutOfUse'),
            });
        }
        catch (err) {
            toast({
                title: t('quality.listaEnsaios.messages.statusError'),
                description: err.message,
                variant: 'destructive',
            });
        }
        finally {
            setTogglingKey(null);
        }
    };
    const save = async () => {
        const analysisName = normalizeName(form.analysis_name);
        if (!analysisName) {
            toast({ title: t('quality.listaEnsaios.messages.nameRequired'), variant: 'destructive' });
            return;
        }
        const payload = {
            analysis_name: analysisName,
            methodology: normalizeName(form.methodology) || null,
            unit: normalizeName(form.unit) || null,
        };
        const duplicate = rows.find((r) => nameKey(r.analysis_name) === nameKey(analysisName) && (!editing || r.key !== editing.key));
        if (duplicate) {
            toast({ title: t('quality.listaEnsaios.messages.duplicate'), variant: 'destructive' });
            return;
        }
        setSaving(true);
        try {
            if (editing) {
                if (catalogAvailable && editing.id) {
                    await base44.entities.QualityAnalysis.update(editing.id, payload);
                }
                else if (catalogAvailable && !editing.id) {
                    const created = await base44.entities.QualityAnalysis.create({
                        ...payload,
                        is_active: editing.is_active !== false,
                        created_by: currentUserName || null,
                        created_by_id: user?.id || null,
                    });
                    editing.id = created?.id || null;
                }
                await propagateToTests(editing.analysis_name, payload);
                toast({ title: t('quality.listaEnsaios.messages.updated') });
            }
            else if (catalogAvailable) {
                await base44.entities.QualityAnalysis.create({
                    ...payload,
                    is_active: true,
                    created_by: currentUserName || null,
                    created_by_id: user?.id || null,
                });
                toast({ title: t('quality.listaEnsaios.messages.created') });
            }
            else {
                toast({
                    title: t('quality.listaEnsaios.messages.catalogUnavailable'),
                    variant: 'destructive',
                });
                return;
            }
            setShowForm(false);
            await Promise.all([loadCatalog(), reloadTests()]);
        }
        catch (err) {
            toast({
                title: t('quality.listaEnsaios.messages.saveError'),
                description: err.message,
                variant: 'destructive',
            });
        }
        finally {
            setSaving(false);
        }
    };
    const remove = async (row) => {
        const confirmMsg = row.productCount > 0
            ? t('quality.listaEnsaios.messages.deleteConfirmWithProducts', { count: row.productCount })
            : t('quality.listaEnsaios.messages.deleteConfirm');
        if (!confirm(confirmMsg))
            return;
        try {
            if (catalogAvailable && row.id) {
                await base44.entities.QualityAnalysis.delete(row.id);
            }
            await removeFromTests(row.analysis_name);
            await Promise.all([loadCatalog(), reloadTests()]);
            toast({ title: t('quality.listaEnsaios.messages.deleted') });
        }
        catch (err) {
            toast({
                title: t('quality.listaEnsaios.messages.deleteError'),
                description: err.message,
                variant: 'destructive',
            });
        }
    };
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden", children: [_jsxs("div", { className: "shrink-0 flex items-center justify-between mb-4", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold", children: t('quality.listaEnsaios.title') }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('quality.listaEnsaios.subtitle', { count: rows.length }) })] }), _jsxs(Button, { onClick: openNew, style: { background: '#2575D1' }, className: "text-white hover:opacity-90", disabled: !catalogAvailable, title: !catalogAvailable ? t('quality.listaEnsaios.messages.catalogUnavailable') : undefined, children: [_jsx(Plus, { className: "w-4 h-4 mr-2" }), t('quality.listaEnsaios.newAnalysis')] })] }), _jsxs("div", { className: "bg-card rounded-xl shadow-sm border border-border flex-1 min-h-0 flex flex-col overflow-hidden", children: [_jsx("div", { className: "shrink-0 p-4 border-b border-border", children: _jsxs("div", { className: "relative max-w-md", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { placeholder: t('quality.listaEnsaios.searchPlaceholder'), value: search, onChange: (e) => setSearch(e.target.value), className: "pl-9" })] }) }), loading ? (_jsx("div", { className: "flex items-center justify-center h-32", children: _jsx("div", { className: "w-6 h-6 border-2 border-border border-t-[#2575D1] rounded-full animate-spin" }) })) : (_jsx("div", { className: "flex-1 min-h-0 overflow-y-auto overflow-x-auto", children: _jsxs("table", { className: "w-full chemctrl-table", children: [_jsx("thead", { className: "sticky top-0 z-10", children: _jsxs("tr", { className: "border-b border-border bg-muted/50", children: [_jsx("th", { className: "px-4 py-3 text-left", children: t('quality.listaEnsaios.table.id') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('quality.listaEnsaios.table.analysis') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('quality.listaEnsaios.table.methodology') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('quality.listaEnsaios.table.unit') }), _jsx("th", { className: "px-4 py-3 text-right", children: t('quality.listaEnsaios.table.productCount') }), _jsx("th", { className: "px-4 py-3 text-center", children: t('quality.listaEnsaios.table.status') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('quality.listaEnsaios.table.createdBy') }), _jsx("th", { className: "px-4 py-3 text-center", children: t('common.actions') })] }) }), _jsx("tbody", { children: filtered.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 8, className: "px-4 py-10 text-center text-sm text-muted-foreground", children: t('quality.listaEnsaios.empty') }) })) : filtered.map((row) => (_jsxs("tr", { className: "border-b border-border hover:bg-accent/30", style: { ...ROW_STYLE, opacity: row.is_active ? 1 : 0.45 }, children: [_jsx("td", { className: "px-4 py-2.5 font-semibold text-sm", style: { color: '#2575D1' }, children: row.displayId }), _jsx("td", { className: "px-4 py-2.5 font-medium text-sm", children: row.analysis_name }), _jsx("td", { className: "px-4 py-2.5 text-sm text-muted-foreground", children: row.methodology || t('common.notAvailable') }), _jsx("td", { className: "px-4 py-2.5 text-sm", children: row.unit || t('common.notAvailable') }), _jsx("td", { className: "px-4 py-2.5 text-right font-medium text-sm", children: row.productCount }), _jsx("td", { className: "px-4 py-2.5", children: _jsxs("div", { className: "flex items-center justify-center gap-2", children: [_jsx(Switch, { checked: row.is_active, disabled: togglingKey === row.key, onCheckedChange: (checked) => toggleStatus(row, checked), className: "data-[state=checked]:bg-emerald-500 data-[state=unchecked]:bg-orange-500", "aria-label": row.is_active
                                                                ? t('quality.listaEnsaios.status.inUse')
                                                                : t('quality.listaEnsaios.status.outOfUse') }), _jsx("span", { className: cn('text-xs font-semibold whitespace-nowrap', row.is_active ? 'text-emerald-600' : 'text-orange-600'), children: row.is_active
                                                                ? t('quality.listaEnsaios.status.inUse')
                                                                : t('quality.listaEnsaios.status.outOfUse') })] }) }), _jsx("td", { className: "px-4 py-2.5 text-sm text-muted-foreground whitespace-nowrap", children: row.created_by || t('common.notAvailable') }), _jsx("td", { className: "px-4 py-2.5 text-center", children: _jsxs("div", { className: "flex items-center justify-center gap-1", children: [_jsx("button", { type: "button", onClick: () => openView(row), className: "p-1 rounded hover:bg-muted", title: t('buttons.view'), children: _jsx(Eye, { className: "w-3.5 h-3.5 text-muted-foreground" }) }), _jsx("button", { type: "button", onClick: () => openEdit(row), className: "p-1 rounded hover:bg-muted", title: t('buttons.edit'), children: _jsx(Pencil, { className: "w-3.5 h-3.5 text-muted-foreground" }) }), _jsx("button", { type: "button", onClick: () => remove(row), className: "p-1 rounded hover:bg-muted", title: t('buttons.delete'), children: _jsx(Trash2, { className: "w-3.5 h-3.5 text-red-400" }) })] }) })] }, row.key))) })] }) })), _jsxs("div", { className: "shrink-0 px-4 py-3 border-t border-border flex items-center gap-6 text-xs text-muted-foreground", children: [_jsxs("span", { children: [t('quality.listaEnsaios.footer.registered'), ": ", _jsx("strong", { children: rows.length })] }), _jsxs("span", { children: [t('quality.listaEnsaios.footer.displayed'), ": ", filtered.length] })] })] }), showForm && (_jsx(Dialog, { open: showForm, onOpenChange: setShowForm, children: _jsxs(DialogContent, { className: "max-w-lg", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: editing
                                    ? t('quality.listaEnsaios.form.editTitle')
                                    : t('quality.listaEnsaios.newAnalysis') }) }), _jsxs("div", { className: "grid gap-3", children: [_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground", children: [t('quality.listaEnsaios.table.analysis'), " *"] }), _jsx(Input, { value: form.analysis_name, onChange: (e) => setForm((prev) => ({ ...prev, analysis_name: e.target.value })), placeholder: t('quality.listaEnsaios.form.analysisPlaceholder') })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('quality.listaEnsaios.table.methodology') }), _jsx(Input, { value: form.methodology, onChange: (e) => setForm((prev) => ({ ...prev, methodology: e.target.value })), placeholder: t('quality.listaEnsaios.form.methodologyPlaceholder') })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('quality.listaEnsaios.table.unit') }), _jsx(Input, { value: form.unit, onChange: (e) => setForm((prev) => ({ ...prev, unit: e.target.value })), placeholder: t('quality.listaEnsaios.form.unitPlaceholder') })] }), editing && editing.productCount > 0 && (_jsx("p", { className: "text-xs text-muted-foreground", children: t('quality.listaEnsaios.form.propagateHint', { count: editing.productCount }) }))] }), _jsxs("div", { className: "flex justify-end gap-2 mt-4", children: [_jsx(Button, { variant: "outline", onClick: () => setShowForm(false), disabled: saving, children: t('buttons.cancel') }), _jsx(Button, { onClick: save, disabled: saving, style: { background: '#2575D1' }, className: "text-white", children: saving ? (_jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 mr-2 animate-spin" }), t('common.saving')] })) : editing ? t('buttons.save') : t('buttons.register') })] })] }) })), showView && (_jsx(Dialog, { open: showView, onOpenChange: setShowView, children: _jsxs(DialogContent, { className: "max-w-4xl", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: viewing?.analysis_name }) }), viewing && (_jsxs("div", { children: [_jsxs("div", { className: "grid grid-cols-5 gap-3 text-sm mb-4", children: [_jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('quality.listaEnsaios.table.id') }), _jsx("p", { className: "font-medium", style: { color: '#2575D1' }, children: viewing.displayId })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('quality.listaEnsaios.table.methodology') }), _jsx("p", { className: "font-medium", children: viewing.methodology || t('common.notAvailable') })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('quality.listaEnsaios.table.unit') }), _jsx("p", { className: "font-medium", children: viewing.unit || t('common.notAvailable') })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('quality.listaEnsaios.table.status') }), _jsx("p", { className: cn('font-medium', viewing.is_active ? 'text-emerald-600' : 'text-orange-600'), children: viewing.is_active
                                                        ? t('quality.listaEnsaios.status.inUse')
                                                        : t('quality.listaEnsaios.status.outOfUse') })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('quality.listaEnsaios.table.createdBy') }), _jsx("p", { className: "font-medium", children: viewing.created_by || t('common.notAvailable') })] })] }), _jsx("h4", { className: "text-sm font-semibold mb-2", children: t('quality.listaEnsaios.view.productsTitle', { count: viewing.productCount }) }), viewing.products.length === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground", children: t('quality.listaEnsaios.view.noProducts') })) : (_jsx("div", { className: "border rounded-lg overflow-hidden", children: _jsx("div", { className: "max-h-[13.75rem] overflow-auto", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { className: "sticky top-0 z-10", children: _jsxs("tr", { className: "bg-muted/50 text-xs font-semibold text-muted-foreground", children: [_jsx("th", { className: "px-3 py-2 text-left", children: t('quality.fields.product') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('quality.fields.client') }), _jsx("th", { className: "px-3 py-2 text-left whitespace-nowrap", children: t('quality.listaEnsaios.table.methodology') }), _jsx("th", { className: "px-3 py-2 text-left whitespace-nowrap", children: t('quality.listaEnsaios.table.unit') })] }) }), _jsx("tbody", { children: viewing.products.map((p) => (_jsxs("tr", { className: "border-t bg-card", children: [_jsx("td", { className: "px-3 py-2 font-medium whitespace-nowrap", children: p.product }), _jsx("td", { className: "px-3 py-2 text-muted-foreground whitespace-nowrap", children: p.client || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 whitespace-nowrap", children: p.methodology || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 whitespace-nowrap", children: p.unit || t('common.notAvailable') })] }, `${p.testId}-${p.product}`))) })] }) }) }))] })), _jsx("div", { className: "flex justify-end mt-4", children: _jsx(Button, { variant: "outline", onClick: () => setShowView(false), children: t('buttons.close') }) })] }) }))] }));
}
