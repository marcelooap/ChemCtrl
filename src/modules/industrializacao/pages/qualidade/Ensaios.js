import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { useRecipes } from '@industrializacao/hooks/useRecipes';
import { useQualityTests } from '@industrializacao/hooks/useQualityTests';
import { useQualityAnalysisCatalog } from '@industrializacao/hooks/useQualityAnalysisCatalog';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { Plus, Search, Eye, Pencil, Trash2, X, FileText, Loader2 } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { useToast } from '@shared/components/ui/use-toast';
import Combobox from '@shared/components/ui/combobox';
import PtBRInput from '@shared/components/ui/pt-br-input';
import { generateEnsaioPDF } from '@industrializacao/lib/pdfReports';
import { fmtDate, fmtNumber, todayDateInputValue } from '@/i18n/formatters';
import ConfirmDialog from '@industrializacao/components/ConfirmDialog';
import RevisionExpiryCell from '@industrializacao/components/RevisionExpiryCell';
import { useSubmitGuard } from '@industrializacao/hooks/useSubmitGuard';
import { useDebouncedValue } from '@shared/hooks/useDebouncedValue';
import { loadProdutosIndustrializacao, buildIndPaSelectOptions, } from '@industrializacao/lib/cadastroProdutosOptions';
import { parseValidityDays } from '@industrializacao/lib/qualityValidity';
import { displayEnsaioCode, isCqEspTecSalvarRpcMissing, salvarEnsaio, } from '@industrializacao/lib/qualitySpecComposition';
const ROW_STYLE = { contentVisibility: 'auto', containIntrinsicSize: '0 44px' };
const emptyAnalysis = { analysis_name: '', methodology: '', specification: '', unit: '', min_limit: null, max_limit: null };
const DEFAULT_CREATED_BY = 'Marcelo Amaral';
const parseArr = (v) => Array.isArray(v) ? v : (typeof v === 'string' ? (() => { try {
    return JSON.parse(v);
}
catch {
    return [];
} })() : []);
const isTextSpec = (name) => {
    const n = (name || '').toUpperCase().trim();
    return n === 'COR' || n === 'ASPECTO';
};
const normalizeCreatedBy = (value) => (value || '').trim();
export default function Ensaios() {
    const { t, i18n } = useTranslation();
    const { user } = useInternalAuth();
    const currentUserName = user?.nome_completo || user?.nome || user?.full_name || '';
    const { data: tests, loading, reload: load } = useQualityTests();
    const [search, setSearch] = useState('');
    const [showForm, setShowForm] = useState(false);
    const [showView, setShowView] = useState(false);
    const { data: recipes } = useRecipes('-created_date', 500, { enabled: showForm });
    const { options: analysisNameOptions, entries: catalogEntries, findByName } = useQualityAnalysisCatalog(tests);
    const debouncedSearch = useDebouncedValue(search, 250);
    const pdfGuard = useSubmitGuard();
    const backfillCreatedByRef = useRef(false);
    const fmtSpec = useCallback((a) => {
        if (isTextSpec(a.analysis_name))
            return a.specification || t('common.notAvailable');
        const opts = { minimumFractionDigits: 4, maximumFractionDigits: 4 };
        const min = a.min_limit != null ? fmtNumber(a.min_limit, opts, i18n.language) : '';
        const max = a.max_limit != null ? fmtNumber(a.max_limit, opts, i18n.language) : '';
        if (min && max)
            return `${min} — ${max}`;
        if (min)
            return `≥ ${min}`;
        if (max)
            return `≤ ${max}`;
        return t('common.notAvailable');
    }, [t, i18n.language]);
    const regNumMap = useMemo(() => {
        const asc = [...tests].sort((a, b) => new Date(a.created_date) - new Date(b.created_date));
        const map = {};
        asc.forEach((item, i) => { map[item.id] = i + 1; });
        return map;
    }, [tests]);
    const [editing, setEditing] = useState(null);
    const [viewing, setViewing] = useState(null);
    const [form, setForm] = useState({ product: '', client: '', revision: 'Rev.01', revision_date: new Date().toISOString().split('T')[0], validity_days: '', analyses: [{ ...emptyAnalysis }] });
    const [saving, setSaving] = useState(false);
    const [renewTarget, setRenewTarget] = useState(null);
    const { toast } = useToast();
    const [catalogProdutos, setCatalogProdutos] = useState([]);
    useEffect(() => {
        let cancelled = false;
        loadProdutosIndustrializacao()
            .then((rows) => {
            if (!cancelled)
                setCatalogProdutos(rows || []);
        })
            .catch(() => {
            if (!cancelled)
                setCatalogProdutos([]);
        });
        return () => {
            cancelled = true;
        };
    }, []);
    // Removido backfill automático em montagem (mutava registros linha a linha a cada visita).
    const methodologyOptions = useMemo(() => {
        const set = new Set();
        catalogEntries.forEach((entry) => { if (entry.methodology)
            set.add(entry.methodology); });
        return Array.from(set).map((v) => ({ value: v, label: v, item: { methodology: v } }));
    }, [catalogEntries]);
    const unitOptions = useMemo(() => {
        const set = new Set();
        catalogEntries.forEach((entry) => { if (entry.unit)
            set.add(entry.unit); });
        return Array.from(set).map((v) => ({ value: v, label: v, item: { unit: v } }));
    }, [catalogEntries]);
    const productOptions = useMemo(() => {
        return buildIndPaSelectOptions({
            produtos: catalogProdutos,
            recipes,
            currentProductName: form.product,
        }).map((o) => ({
            ...o,
            // Combobox onSelect espera item com product_name/client
            product_name: o.produto || o.value,
            client: o.cliente_nome || o.item?.recipe?.client || '',
        }));
    }, [catalogProdutos, recipes, form.product]);
    const handleProductSelect = useCallback((selected) => {
        if (!selected)
            return;
        setForm((prev) => ({
            ...prev,
            product: selected.product_name || selected.value || prev.product,
            client: selected.client || selected.cliente_nome || prev.client,
        }));
    }, []);
    const filtered = useMemo(() => {
        const q = debouncedSearch.toLowerCase().trim();
        if (!q)
            return tests;
        return tests.filter((item) => [item.product, item.client, item.created_by].some((v) => (v || '').toLowerCase().includes(q)));
    }, [tests, debouncedSearch]);
    const totalAnalyses = useMemo(() => tests.reduce((s, item) => s + (item.analyses || []).length, 0), [tests]);
    const emptyForm = () => ({ product: '', client: '', revision: 'Rev.01', revision_date: new Date().toISOString().split('T')[0], validity_days: '', analyses: [{ ...emptyAnalysis }] });
    const openNew = () => { setEditing(null); setForm(emptyForm()); setShowForm(true); };
    const openEdit = (item) => {
        setEditing(item);
        const a = parseArr(item.analyses);
        setForm({
            ...item,
            validity_days: item.validity_days ?? '',
            analyses: a.length ? a : [{ ...emptyAnalysis }],
        });
        setShowForm(true);
    };
    const addAnalysis = () => setForm(prev => ({ ...prev, analyses: [...prev.analyses, { ...emptyAnalysis }] }));
    const removeAnalysis = (idx) => setForm(prev => ({ ...prev, analyses: prev.analyses.filter((_, i) => i !== idx) }));
    const updateAnalysis = useCallback((idx, field, val) => {
        setForm((prev) => {
            const analyses = [...prev.analyses];
            analyses[idx] = { ...analyses[idx], [field]: val };
            return { ...prev, analyses };
        });
    }, []);
    const applyCatalogToAnalysis = useCallback((current, nameOrEntry) => {
        const entry = typeof nameOrEntry === 'object' && nameOrEntry
            ? nameOrEntry
            : findByName(nameOrEntry);
        const analysisName = entry?.analysis_name
            || (typeof nameOrEntry === 'string' ? nameOrEntry : current.analysis_name)
            || '';
        if (!analysisName.trim()) {
            return { ...current, analysis_name: '', methodology: '', unit: '' };
        }
        const next = {
            ...current,
            analysis_name: analysisName,
        };
        if (entry) {
            next.methodology = entry.methodology || '';
            next.unit = entry.unit || '';
        }
        if (isTextSpec(analysisName)) {
            next.min_limit = null;
            next.max_limit = null;
        }
        else {
            next.specification = '';
        }
        return next;
    }, [findByName]);
    const handleAnalysisNameChange = (idx, value) => {
        setForm((prev) => {
            const analyses = [...prev.analyses];
            analyses[idx] = applyCatalogToAnalysis(analyses[idx], value);
            return { ...prev, analyses };
        });
    };
    const handleAnalysisNameSelect = (idx, item) => {
        setForm((prev) => {
            const analyses = [...prev.analyses];
            analyses[idx] = applyCatalogToAnalysis(analyses[idx], item);
            return { ...prev, analyses };
        });
    };
    const save = async () => {
        if (!form.product) {
            toast({ title: t('quality.ensaios.messages.productRequired'), variant: 'destructive' });
            return;
        }
        const validityDays = parseValidityDays(form.validity_days);
        if (validityDays == null) {
            toast({ title: t('quality.ensaios.messages.validityRequired'), variant: 'destructive' });
            return;
        }
        const header = {
            product: form.product,
            client: form.client || '',
            revision: form.revision || '',
            revision_date: form.revision_date || null,
            validity_days: validityDays,
            created_by: editing
                ? (editing.created_by || DEFAULT_CREATED_BY)
                : (currentUserName || DEFAULT_CREATED_BY),
            created_by_id: editing ? (editing.created_by_id || null) : (user?.id || null),
        };
        const legacyBody = {
            product: header.product,
            client: header.client,
            revision: header.revision,
            revision_date: header.revision_date,
            validity_days: header.validity_days,
            analyses: form.analyses,
            created_by: header.created_by,
            created_by_id: header.created_by_id,
        };
        setSaving(true);
        try {
            try {
                await salvarEnsaio({
                    ensaioId: editing?.ensaio_id || null,
                    header,
                    analyses: form.analyses,
                    mode: editing ? 'replace' : 'create',
                });
            }
            catch (err) {
                if (!isCqEspTecSalvarRpcMissing(err) || editing?._is_grouped)
                    throw err;
                if (editing) {
                    await base44.entities.QualityTest.update(editing.id, legacyBody);
                }
                else {
                    await base44.entities.QualityTest.create(legacyBody);
                }
            }
            setShowForm(false);
            load();
            toast({ title: editing ? t('quality.ensaios.messages.updated') : t('quality.ensaios.messages.created') });
        }
        catch (err) {
            toast({ title: t('quality.ensaios.messages.saveError'), description: err.message, variant: 'destructive' });
        }
        finally {
            setSaving(false);
        }
    };
    const confirmRenewRevision = async () => {
        if (!renewTarget?.id)
            return;
        const revision_date = todayDateInputValue();
        if (renewTarget.ensaio_id && renewTarget._is_grouped) {
            await base44.entities.QualityTest.updateMany({ ensaio_id: renewTarget.ensaio_id }, { revision_date });
        }
        else {
            await base44.entities.QualityTest.update(renewTarget.id, { revision_date });
        }
        if (editing?.id === renewTarget.id) {
            setEditing((prev) => (prev ? { ...prev, revision_date } : prev));
            setForm((prev) => ({ ...prev, revision_date }));
        }
        if (viewing?.id === renewTarget.id) {
            setViewing((prev) => (prev ? { ...prev, revision_date } : prev));
        }
        toast({ title: t('common.revisionExpiry.renewed') });
    };
    const remove = async (item) => {
        if (!confirm(t('quality.ensaios.messages.deleteConfirm')))
            return;
        try {
            if (item.ensaio_id && item._is_grouped) {
                await base44.entities.QualityTest.deleteMany({ ensaio_id: item.ensaio_id });
            }
            else {
                await base44.entities.QualityTest.delete(item.id);
            }
            load();
            toast({ title: t('quality.ensaios.messages.deleted') });
        }
        catch (err) {
            toast({ title: t('quality.ensaios.messages.deleteError'), description: err.message, variant: 'destructive' });
        }
    };
    const resolveCreatedBy = (item) => item?.created_by || DEFAULT_CREATED_BY;
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden", children: [_jsxs("div", { className: "shrink-0 flex items-center justify-between mb-4", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold", children: t('quality.ensaios.title') }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('quality.ensaios.subtitle', { count: tests.length }) })] }), _jsxs(Button, { onClick: openNew, style: { background: '#2575D1' }, className: "text-white hover:opacity-90", children: [_jsx(Plus, { className: "w-4 h-4 mr-2" }), " ", t('quality.ensaios.newTest')] })] }), _jsxs("div", { className: "bg-card rounded-xl shadow-sm border border-border flex-1 min-h-0 flex flex-col overflow-hidden", children: [_jsx("div", { className: "shrink-0 p-4 border-b border-border", children: _jsxs("div", { className: "relative max-w-md", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { placeholder: t('quality.ensaios.searchPlaceholder'), value: search, onChange: e => setSearch(e.target.value), className: "pl-9" })] }) }), loading ? _jsx("div", { className: "flex items-center justify-center h-32", children: _jsx("div", { className: "w-6 h-6 border-2 border-border border-t-[#2575D1] rounded-full animate-spin" }) }) : (_jsx("div", { className: "flex-1 min-h-0 overflow-y-auto overflow-x-auto", children: _jsxs("table", { className: "w-full chemctrl-table", children: [_jsx("thead", { className: "sticky top-0 z-10", children: _jsxs("tr", { className: "border-b border-border bg-muted/50/50", children: [_jsx("th", { className: "px-4 py-3 text-left", children: t('quality.ensaios.table.id') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('quality.fields.product') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('quality.fields.client') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('quality.ensaios.table.revision') }), _jsx("th", { className: "px-4 py-3 text-left whitespace-nowrap", children: t('quality.ensaios.table.revisionDate') }), _jsx("th", { className: "px-4 py-3 text-left whitespace-nowrap", children: t('common.revisionExpiry.column') }), _jsx("th", { className: "px-4 py-3 text-right", children: t('quality.ensaios.table.validity') }), _jsx("th", { className: "px-4 py-3 text-right", children: t('quality.ensaios.table.analyses') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('quality.ensaios.table.createdBy') }), _jsx("th", { className: "px-4 py-3 text-center", children: t('common.actions') })] }) }), _jsx("tbody", { children: filtered.map((item) => (_jsxs("tr", { className: "border-b border-border hover:bg-accent/30", style: ROW_STYLE, children: [_jsx("td", { className: "px-4 py-2.5 font-semibold text-sm", style: { color: '#2575D1' }, children: displayEnsaioCode(item, regNumMap) }), _jsx("td", { className: "px-4 py-2.5 font-medium text-sm", children: item.product }), _jsx("td", { className: "px-4 py-2.5 text-sm text-muted-foreground", children: item.client }), _jsx("td", { className: "px-4 py-2.5 text-sm", children: item.revision }), _jsx("td", { className: "px-4 py-2.5 text-sm whitespace-nowrap", children: item.revision_date ? fmtDate(item.revision_date, undefined, i18n.language) : t('common.notAvailable') }), _jsx("td", { className: "px-4 py-2.5", children: _jsx(RevisionExpiryCell, { revisionDate: item.revision_date, onRenew: () => setRenewTarget(item) }) }), _jsx("td", { className: "px-4 py-2.5 text-right text-sm tabular-nums", children: parseValidityDays(item.validity_days) ?? t('common.notAvailable') }), _jsx("td", { className: "px-4 py-2.5 text-right font-medium text-sm", children: (item.analyses || []).length }), _jsx("td", { className: "px-4 py-2.5 text-sm text-muted-foreground whitespace-nowrap", children: resolveCreatedBy(item) }), _jsx("td", { className: "px-4 py-2.5 text-center", children: _jsxs("div", { className: "flex items-center justify-center gap-1", children: [_jsx("button", { onClick: () => { setViewing({ ...item, analyses: parseArr(item.analyses) }); setShowView(true); }, className: "p-1 rounded hover:bg-muted", children: _jsx(Eye, { className: "w-3.5 h-3.5 text-muted-foreground" }) }), _jsx("button", { onClick: () => openEdit(item), className: "p-1 rounded hover:bg-muted", children: _jsx(Pencil, { className: "w-3.5 h-3.5 text-muted-foreground" }) }), _jsx("button", { onClick: () => remove(item), className: "p-1 rounded hover:bg-muted", children: _jsx(Trash2, { className: "w-3.5 h-3.5 text-red-400" }) })] }) })] }, item.id))) })] }) })), _jsxs("div", { className: "shrink-0 px-4 py-3 border-t border-border flex items-center gap-6 text-xs text-muted-foreground", children: [_jsxs("span", { children: [t('quality.ensaios.footer.registered'), ": ", _jsx("strong", { children: tests.length })] }), _jsxs("span", { children: [t('quality.ensaios.footer.totalAnalyses'), ": ", _jsx("strong", { children: totalAnalyses })] }), _jsxs("span", { children: [t('quality.ensaios.footer.displayed'), ": ", filtered.length] })] })] }), _jsx(ConfirmDialog, { open: !!renewTarget, onOpenChange: (open) => { if (!open)
                    setRenewTarget(null); }, title: t('common.revisionExpiry.confirmQuality.title'), message: t('common.revisionExpiry.confirmQuality.message'), onConfirm: confirmRenewRevision }), showForm && (_jsx(Dialog, { open: showForm, onOpenChange: setShowForm, children: _jsxs(DialogContent, { className: "max-w-4xl max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: editing ? t('quality.ensaios.form.editTitle', { product: editing.product }) : t('quality.ensaios.newTest') }) }), _jsxs("div", { className: "grid gap-4", children: [_jsxs("div", { className: "grid grid-cols-2 gap-3", children: [_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground", children: [t('quality.fields.product'), " * ", _jsx("span", { className: "text-muted-foreground/60", children: t('quality.ensaios.form.productHint') })] }), _jsx(Combobox, { value: form.product, onValueChange: v => setForm(prev => ({ ...prev, product: v })), options: productOptions, onSelect: handleProductSelect, placeholder: t('quality.ensaios.form.productPlaceholder') })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('quality.ensaios.form.clientAuto') }), _jsx(Input, { value: form.client, readOnly: true, className: "bg-muted/50" })] })] }), _jsxs("div", { className: "grid grid-cols-1 gap-3 sm:grid-cols-3", children: [_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('quality.ensaios.table.revision') }), _jsx(Input, { value: form.revision, onChange: e => setForm(prev => ({ ...prev, revision: e.target.value })) })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('quality.ensaios.form.revisionDate') }), _jsx(Input, { type: "date", value: form.revision_date, onChange: e => setForm(prev => ({ ...prev, revision_date: e.target.value })) })] }), _jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground", children: [t('quality.ensaios.form.validityDays'), " *"] }), _jsx(Input, { type: "number", min: 1, step: 1, inputMode: "numeric", value: form.validity_days ?? '', onChange: e => setForm(prev => ({ ...prev, validity_days: e.target.value })) }), _jsx("p", { className: "text-xs text-muted-foreground mt-1", children: t('quality.ensaios.form.validityHint') })] })] }), _jsxs("div", { className: "flex items-center justify-between", children: [_jsx("h4", { className: "text-sm font-semibold", children: t('quality.sections.analyses') }), _jsxs(Button, { variant: "outline", size: "sm", onClick: addAnalysis, children: [_jsx(Plus, { className: "w-3 h-3 mr-1" }), " ", t('quality.ensaios.form.addAnalysis')] })] }), _jsx("div", { className: "border rounded-lg overflow-hidden", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-muted/50 text-xs font-semibold text-muted-foreground", children: [_jsx("th", { className: "px-3 py-2 text-left", children: t('quality.ensaios.table.analysis').toUpperCase() }), _jsx("th", { className: "px-3 py-2 text-left", children: t('quality.ensaios.table.methodology').toUpperCase() }), _jsx("th", { className: "px-3 py-2 text-left", children: t('quality.fields.unit').toUpperCase() }), _jsx("th", { className: "px-3 py-2 text-left", children: t('quality.fields.specification').toUpperCase() }), _jsx("th", { className: "px-3 py-2 w-8" })] }) }), _jsx("tbody", { children: form.analyses.map((a, idx) => (_jsxs("tr", { className: "border-t", children: [_jsx("td", { className: "px-2 py-1 align-top", children: _jsx(Combobox, { value: a.analysis_name, onValueChange: (v) => handleAnalysisNameChange(idx, v), options: analysisNameOptions, onSelect: (selected) => handleAnalysisNameSelect(idx, selected), placeholder: t('quality.ensaios.form.analysisPlaceholder'), inputClassName: "h-8 text-xs" }) }), _jsx("td", { className: "px-2 py-1 align-top", children: _jsx(Combobox, { value: a.methodology, onValueChange: v => updateAnalysis(idx, 'methodology', v), options: methodologyOptions, onSelect: (selected) => updateAnalysis(idx, 'methodology', selected.methodology), placeholder: t('quality.ensaios.form.methodologyPlaceholder'), inputClassName: "h-8 text-xs" }) }), _jsx("td", { className: "px-2 py-1 align-top", children: _jsx(Combobox, { value: a.unit, onValueChange: v => updateAnalysis(idx, 'unit', v), options: unitOptions, onSelect: (selected) => updateAnalysis(idx, 'unit', selected.unit), placeholder: t('quality.ensaios.form.unitPlaceholder'), inputClassName: "h-8 text-xs" }) }), _jsx("td", { className: "px-2 py-1 align-top", children: isTextSpec(a.analysis_name) ? (_jsx(Input, { value: a.specification || '', onChange: e => updateAnalysis(idx, 'specification', e.target.value), className: "h-8 text-xs", placeholder: t('quality.ensaios.form.specPlaceholder') })) : (_jsxs("div", { className: "flex gap-1", children: [_jsx(PtBRInput, { value: a.min_limit, onChange: v => updateAnalysis(idx, 'min_limit', v), placeholder: t('quality.ensaios.form.minPlaceholder'), className: "flex h-8 w-full rounded-md border border-input bg-background px-2 py-1 text-xs" }), _jsx(PtBRInput, { value: a.max_limit, onChange: v => updateAnalysis(idx, 'max_limit', v), placeholder: t('quality.ensaios.form.maxPlaceholder'), className: "flex h-8 w-full rounded-md border border-input bg-background px-2 py-1 text-xs" })] })) }), _jsx("td", { className: "px-1", children: _jsx("button", { onClick: () => removeAnalysis(idx), className: "p-1 hover:bg-muted rounded", children: _jsx(X, { className: "w-3 h-3 text-red-400" }) }) })] }, idx))) })] }) })] }), _jsxs("div", { className: "flex justify-end gap-2 mt-4", children: [_jsx(Button, { variant: "outline", onClick: () => setShowForm(false), disabled: saving, children: t('buttons.cancel') }), _jsx(Button, { onClick: save, disabled: saving, style: { background: '#2575D1' }, className: "text-white", children: saving ? _jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 mr-2 animate-spin" }), " ", t('common.saving')] }) : editing ? t('buttons.save') : t('buttons.register') })] })] }) })), showView && (_jsx(Dialog, { open: showView, onOpenChange: setShowView, children: _jsxs(DialogContent, { className: "max-w-3xl", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: viewing?.product }) }), viewing && (_jsxs("div", { children: [_jsxs("div", { className: "grid grid-cols-4 gap-3 text-sm mb-4", children: [_jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('quality.fields.client') }), _jsx("p", { className: "font-medium", children: viewing.client })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('quality.ensaios.table.revision') }), _jsx("p", { className: "font-medium", children: viewing.revision })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.date') }), _jsx("p", { className: "font-medium", children: viewing.revision_date ? fmtDate(viewing.revision_date, undefined, i18n.language) : t('common.notAvailable') })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('quality.ensaios.table.createdBy') }), _jsx("p", { className: "font-medium", children: resolveCreatedBy(viewing) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('quality.ensaios.form.validityDays') }), _jsx("p", { className: "font-medium", children: parseValidityDays(viewing.validity_days) != null ? `${parseValidityDays(viewing.validity_days)} ${t('common.days')}` : t('common.notAvailable') })] })] }), _jsxs("table", { className: "w-full text-sm border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-muted/50 text-xs font-semibold text-muted-foreground", children: [_jsx("th", { className: "px-3 py-2 text-left", children: t('quality.ensaios.table.analysis') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('quality.fields.method') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('quality.fields.unit') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('quality.fields.specification') })] }) }), _jsx("tbody", { children: (viewing.analyses || []).map((a, i) => (_jsxs("tr", { className: "border-t", children: [_jsx("td", { className: "px-3 py-2 font-medium", children: a.analysis_name }), _jsx("td", { className: "px-3 py-2", children: a.methodology }), _jsx("td", { className: "px-3 py-2", children: a.unit || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2", children: fmtSpec(a) })] }, i))) })] })] })), _jsxs("div", { className: "flex justify-between mt-4", children: [_jsxs(Button, { variant: "outline", disabled: pdfGuard.busy, onClick: () => pdfGuard.run(() => generateEnsaioPDF(viewing)), className: "gap-2", children: [_jsx(FileText, { className: "w-4 h-4" }), " ", t('buttons.generatePdf')] }), _jsx(Button, { variant: "outline", onClick: () => setShowView(false), children: t('buttons.close') })] })] }) }))] }));
}
