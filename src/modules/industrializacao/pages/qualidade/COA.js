import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useState, useMemo, useCallback, memo } from 'react';
import { useTranslation } from 'react-i18next';
import { useChemflowClientes } from '@transbordo/hooks/useChemflowCatalogs';
import { base44 } from '@industrializacao/api/base44Client';
import { useRealtimeEntity } from '@industrializacao/hooks/useRealtimeEntity';
import { useQualityResults } from '@industrializacao/hooks/useQualityResults';
import { useQualityTests } from '@industrializacao/hooks/useQualityTests';
import { useRecipes } from '@industrializacao/hooks/useRecipes';
import { useOutletContext } from 'react-router-dom';
import { Search, Pencil, FileText, Camera, Eye } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { Input } from '@shared/components/ui/input';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@shared/components/ui/tooltip';
import { useToast } from '@shared/components/ui/use-toast';
import { generateCOAPDF } from '@industrializacao/lib/pdfReports';
import { parseValidityDays, resolveQualityValidityDays } from '@industrializacao/lib/qualityValidity';
import { fmtDate } from '@/i18n/formatters';
import COAViewDialog, { formatPackagingLabel } from '@industrializacao/components/qualidade/COAViewDialog';
import QualityAnalysisDialog from '@industrializacao/components/qualidade/QualityAnalysisDialog';
import { usePermissions } from '@industrializacao/lib/rbac/PermissionProvider';
import { useDebouncedValue } from '@shared/hooks/useDebouncedValue';
import { LIST_PROJECTIONS } from '@shared/lib/pagination';
const parseArr = (v) => { if (!v)
    return []; if (Array.isArray(v))
    return v; try {
    const p = typeof v === 'string' ? JSON.parse(v) : v;
    return Array.isArray(p) ? p : [];
}
catch {
    return [];
} };
const QC_STATUS_KEYS = {
    Aprovado: 'quality.fields.approved',
    Reprovado: 'quality.fields.rejected',
    'Com Restrição': 'quality.resultStatus.withRestriction',
    Pendente: 'quality.fields.pending',
};
const STATUS_BADGE_CLASS = {
    Aprovado: 'bg-green-100 text-green-700',
    Reprovado: 'bg-red-100 text-red-700',
    'Com Restrição': 'bg-amber-100 text-amber-700',
    Pendente: 'bg-muted text-foreground',
};
const ROW_STYLE = { contentVisibility: 'auto', containIntrinsicSize: '0 44px' };
const CoaRow = memo(function CoaRow({ result: r, na, language, canIssue, opContainers, hasResults, isGeneratingPdf, translateQcStatus, onView, onEdit, onGeneratePDF, t, }) {
    let packagingCell = na;
    if (opContainers.length === 1) {
        packagingCell = (opContainers[0].container_number || '').trim() || na;
    }
    else if (opContainers.length > 1) {
        const countLabel = t('quality.coaPage.packagingCount', { count: String(opContainers.length).padStart(2, '0') });
        const tooltipText = opContainers.map(formatPackagingLabel).filter(Boolean).join('\n');
        packagingCell = (_jsxs(Tooltip, { children: [_jsx(TooltipTrigger, { asChild: true, children: _jsx("span", { className: "cursor-default underline decoration-dotted underline-offset-2", children: countLabel }) }), _jsx(TooltipContent, { className: "max-w-xs whitespace-pre-line bg-popover text-popover-foreground border shadow-md", children: tooltipText })] }));
    }
    return (_jsxs("tr", { className: "border-b border-border hover:bg-accent/30", style: ROW_STYLE, children: [_jsx("td", { className: "px-4 py-2.5 font-semibold text-sm", style: { color: '#2575D1' }, children: r.op_number }), _jsx("td", { className: "px-4 py-2.5 font-medium text-sm", children: r.product }), _jsx("td", { className: "px-4 py-2.5 text-sm text-muted-foreground", children: r.client }), _jsx("td", { className: "px-4 py-2.5 text-sm", children: _jsxs("span", { className: "inline-flex items-center gap-1.5", children: [r.lot, r.sample_photo_url && (_jsx(Camera, { className: "w-3.5 h-3.5 text-muted-foreground", title: t('quality.coaPage.samplePhotoTitle') }))] }) }), _jsx("td", { className: "px-4 py-2.5 text-sm", children: packagingCell }), _jsx("td", { className: "px-4 py-2.5 text-sm", children: r.date ? fmtDate(r.date, undefined, language) : na }), _jsx("td", { className: "px-4 py-2.5 text-sm", children: r.analyst }), _jsx("td", { className: "px-4 py-2.5 text-center", children: _jsx("span", { className: `text-xs font-semibold px-2.5 py-0.5 rounded-full ${STATUS_BADGE_CLASS[r.status] || STATUS_BADGE_CLASS.Pendente}`, children: translateQcStatus(r.status) }) }), _jsx("td", { className: "px-4 py-2.5 text-center", children: _jsxs("div", { className: "flex items-center justify-center gap-1", children: [_jsx("button", { type: "button", onClick: () => onView(r), className: "p-1 rounded hover:bg-muted", title: t('buttons.view'), children: _jsx(Eye, { className: "w-3.5 h-3.5 text-muted-foreground" }) }), canIssue && (_jsx("button", { type: "button", onClick: () => onEdit(r), className: "p-1 rounded hover:bg-muted", title: t('buttons.edit'), children: _jsx(Pencil, { className: "w-3.5 h-3.5 text-muted-foreground" }) }))] }) }), _jsx("td", { className: "px-4 py-2.5 text-center", children: !hasResults ? (_jsxs("span", { className: "inline-flex items-center gap-1 text-xs text-gray-400 cursor-not-allowed", title: t('quality.coaPage.resultsNotRegistered'), children: [_jsx(FileText, { className: "w-3 h-3 opacity-40" }), " PDF"] })) : (_jsxs("button", { type: "button", onClick: () => onGeneratePDF(r), disabled: isGeneratingPdf, className: "text-xs font-medium px-2 py-1 rounded hover:bg-muted flex items-center gap-1 mx-auto disabled:opacity-50", style: { color: '#2575D1' }, children: [isGeneratingPdf ? _jsx("div", { className: "w-3 h-3 border border-gray-300 border-t-[#2575D1] rounded-full animate-spin" }) : _jsx(FileText, { className: "w-3 h-3" }), "PDF"] })) })] }));
});
export default function COA() {
    const { t, i18n } = useTranslation();
    const { isReadOnly } = useOutletContext();
    const { hasPermission } = usePermissions();
    const canIssue = !isReadOnly && hasPermission('quality_coa.issue_coa');
    const { data: results, loading, reload: load } = useQualityResults();
    const { data: recipes } = useRecipes('-created_date', 500);
    const { data: containers } = useRealtimeEntity('Container', () => base44.entities.Container.list('-created_date', 500, { select: LIST_PROJECTIONS.Container }));
    const { data: productions } = useRealtimeEntity('Production', () => base44.entities.Production.list('-created_date', 500, { select: LIST_PROJECTIONS.Production }));
    const { data: tests } = useQualityTests();
    const [search, setSearch] = useState('');
    const [clientFilter, setClientFilter] = useState('all');
    const [showEdit, setShowEdit] = useState(false);
    const [showView, setShowView] = useState(false);
    const [editing, setEditing] = useState(null);
    const [editingProd, setEditingProd] = useState(null);
    const [viewing, setViewing] = useState(null);
    const [generatingPDF, setGeneratingPDF] = useState(null);
    const { toast } = useToast();
    const na = t('common.notAvailable');
    const translateQcStatus = useCallback((status) => {
        if (!status)
            return status;
        const key = QC_STATUS_KEYS[status];
        return key ? t(key) : status;
    }, [t]);
    const containersByOp = useMemo(() => {
        const map = new Map();
        (containers || []).forEach((c) => {
            const op = (c.op_number || '').trim();
            if (!op)
                return;
            if (!map.has(op))
                map.set(op, []);
            map.get(op).push(c);
        });
        return map;
    }, [containers]);
    const packagingByOp = useMemo(() => {
        const map = new Map();
        (productions || []).forEach((p) => {
            const op = (p.op_number || '').trim();
            if (!op)
                return;
            const values = [];
            if (p.packaging_type?.trim())
                values.push(p.packaging_type.trim());
            if (p.packaging_info?.trim())
                values.push(p.packaging_info.trim());
            if (values.length)
                map.set(op, values);
        });
        return map;
    }, [productions]);
    const productionsById = useMemo(() => {
        const map = new Map();
        (productions || []).forEach((p) => { if (p?.id)
            map.set(p.id, p); });
        return map;
    }, [productions]);
    const productionsByOp = useMemo(() => {
        const map = new Map();
        (productions || []).forEach((p) => {
            const op = (p.op_number || '').trim();
            if (op && !map.has(op))
                map.set(op, p);
        });
        return map;
    }, [productions]);
    const recipesById = useMemo(() => {
        const map = new Map();
        (recipes || []).forEach((r) => { if (r?.id)
            map.set(r.id, r); });
        return map;
    }, [recipes]);
    const recipesByProduct = useMemo(() => {
        const map = new Map();
        (recipes || []).forEach((r) => {
            if (r?.product_name && !map.has(r.product_name))
                map.set(r.product_name, r);
        });
        return map;
    }, [recipes]);
    const testsByProduct = useMemo(() => {
        const map = new Map();
        (tests || []).forEach((item) => {
            if (item?.product && !map.has(item.product))
                map.set(item.product, item);
        });
        return map;
    }, [tests]);
    const hasResultsById = useMemo(() => {
        const map = new Map();
        for (const r of results) {
            const arr = parseArr(r.results);
            map.set(r.id, arr.length > 0 && arr.some((res) => res.result));
        }
        return map;
    }, [results]);
    const { data: clientesCatalog = [] } = useChemflowClientes();
    const clientOptions = useMemo(() => {
        const set = new Set();
        clientesCatalog.forEach((c) => { if (c?.nome?.trim())
            set.add(c.nome.trim()); });
        (recipes || []).forEach((r) => { if (r.client?.trim())
            set.add(r.client.trim()); });
        results.forEach((r) => { if (r.client?.trim())
            set.add(r.client.trim()); });
        return Array.from(set).sort((a, b) => a.localeCompare(b, i18n.language));
    }, [clientesCatalog, recipes, results, i18n.language]);
    const debouncedSearch = useDebouncedValue(search, 250);
    const debouncedClientFilter = useDebouncedValue(clientFilter, 150);
    const filtered = useMemo(() => {
        const q = debouncedSearch.toLowerCase().trim();
        return results.filter((r) => {
            const opContainers = containersByOp.get(r.op_number) || [];
            const packagingTypes = packagingByOp.get(r.op_number) || [];
            const matchSearch = !q || [
                r.product,
                r.lot,
                r.op_number,
                ...opContainers.map((c) => c.container_number),
                ...opContainers.map((c) => c.barril_number),
                ...packagingTypes,
            ].some((v) => (v || '').toLowerCase().includes(q));
            const matchClient = debouncedClientFilter === 'all' || (r.client || '') === debouncedClientFilter;
            return matchSearch && matchClient;
        });
    }, [results, debouncedSearch, debouncedClientFilter, containersByOp, packagingByOp]);
    const aprovados = useMemo(() => results.reduce((n, r) => (r.status === 'Aprovado' ? n + 1 : n), 0), [results]);
    const openEdit = useCallback((r) => {
        const prod = productionsById.get(r.production_id) ||
            productionsByOp.get(r.op_number) ||
            null;
        if (!prod) {
            toast({
                title: t('errors.saveFailed'),
                description: t('quality.coaPage.productionNotFound', {
                    defaultValue: 'Produção vinculada não encontrada. Não é possível editar a análise.',
                }),
                variant: 'destructive',
            });
            return;
        }
        setEditing(r);
        setEditingProd(prod);
        setShowEdit(true);
    }, [productionsById, productionsByOp, toast, t]);
    const resolveCoaShelfLife = useCallback((result, production) => {
        let recipe = null;
        if (production?.recipe_id) {
            recipe = recipesById.get(production.recipe_id) || null;
        }
        if (!recipe && result?.product) {
            recipe = recipesByProduct.get(result.product) || null;
        }
        const validityDays = resolveQualityValidityDays(tests, result?.product, result?.client)
            ?? parseValidityDays(recipe?.validity_days);
        return { recipe, validityDays };
    }, [recipesById, recipesByProduct, tests]);
    const openView = useCallback((r) => {
        setViewing(r);
        setShowView(true);
    }, []);
    const viewingProduction = viewing
        ? (productionsByOp.get(viewing.op_number) || null)
        : null;
    const viewingValidityDays = viewing
        ? resolveCoaShelfLife(viewing, viewingProduction).validityDays
        : null;
    const editingTest = editingProd ? (testsByProduct.get(editingProd.product) || null) : null;
    const emptyContainers = useMemo(() => [], []);
    const handleGeneratePDF = useCallback(async (r) => {
        setGeneratingPDF(r.id);
        try {
            const production = productionsByOp.get(r.op_number) || null;
            const opContainers = containersByOp.get(r.op_number) || [];
            let { recipe, validityDays } = resolveCoaShelfLife(r, production);
            if (!recipe && production?.recipe_id) {
                try {
                    recipe = await base44.entities.Recipe.get(production.recipe_id);
                }
                catch { /* keep null */ }
                if (validityDays == null)
                    validityDays = parseValidityDays(recipe?.validity_days);
            }
            await generateCOAPDF({ ...r, results: parseArr(r.results) }, production, opContainers, recipe, { validityDays });
        }
        catch (_e) {
            toast({ title: t('errors.pdfFailed'), variant: 'destructive' });
        }
        finally {
            setGeneratingPDF(null);
        }
    }, [productionsByOp, containersByOp, resolveCoaShelfLife, toast, t]);
    return (_jsx(TooltipProvider, { delayDuration: 200, children: _jsxs("div", { className: "flex flex-col", style: { height: 'calc(100vh - 48px)' }, children: [_jsxs("div", { className: "mb-4 shrink-0", children: [_jsx("h1", { className: "text-2xl font-bold", children: t('quality.coaPage.title') }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('quality.coaPage.subtitle', { count: results.length }) })] }), _jsxs("div", { className: "bg-card rounded-xl shadow-sm border border-border flex-1 flex flex-col overflow-hidden", children: [_jsxs("div", { className: "p-4 border-b border-border shrink-0 flex items-center gap-3", children: [_jsxs("div", { className: "relative flex-1 max-w-md", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { placeholder: t('quality.coaPage.searchPlaceholder'), value: search, onChange: (e) => setSearch(e.target.value), className: "pl-9" })] }), _jsxs(Select, { value: clientFilter, onValueChange: setClientFilter, children: [_jsx(SelectTrigger, { className: "w-48", children: _jsx(SelectValue, { placeholder: t('quality.fields.client') }) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "all", children: t('quality.coaPage.allClients') }), clientOptions.map((c) => _jsx(SelectItem, { value: c, children: c }, c))] })] })] }), loading ? _jsx("div", { className: "flex items-center justify-center h-32", children: _jsx("div", { className: "w-6 h-6 border-2 border-border border-t-[#2575D1] rounded-full animate-spin" }) }) : (_jsx("div", { className: "flex-1 overflow-auto", children: _jsxs("table", { className: "w-full chemctrl-table", children: [_jsx("thead", { className: "sticky top-0 z-10", children: _jsxs("tr", { className: "border-b border-border bg-muted/50", children: [_jsx("th", { className: "px-4 py-3 text-left", children: t('production.opNumber') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('quality.fields.product') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('quality.fields.client') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('quality.fields.lot') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('quality.coaPage.packagingColumn') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('quality.coaPage.analysisDate') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('quality.fields.analyst') }), _jsx("th", { className: "px-4 py-3 text-center", children: t('quality.coaPage.qcStatus') }), _jsx("th", { className: "px-4 py-3 text-center", children: t('quality.coaPage.editColumn') }), _jsx("th", { className: "px-4 py-3 text-center", children: t('quality.coa') })] }) }), _jsx("tbody", { children: filtered.map((r) => (_jsx(CoaRow, { result: r, na: na, language: i18n.language, canIssue: canIssue, opContainers: containersByOp.get(r.op_number) || emptyContainers, hasResults: hasResultsById.get(r.id) === true, isGeneratingPdf: generatingPDF === r.id, translateQcStatus: translateQcStatus, onView: openView, onEdit: openEdit, onGeneratePDF: handleGeneratePDF, t: t }, r.id))) })] }) })), _jsxs("div", { className: "shrink-0 border-t border-border px-4 py-3 flex items-center gap-6 bg-muted/50/50", children: [_jsxs("div", { className: "flex items-center gap-2", children: [_jsx("span", { className: "text-xs font-semibold uppercase text-muted-foreground", children: t('quality.coaPage.approvedCoas') }), _jsx("span", { className: "text-sm font-bold px-2.5 py-0.5 rounded-full bg-green-100 text-green-700", children: aprovados })] }), _jsxs("div", { className: "flex items-center gap-2", children: [_jsx("span", { className: "text-xs font-semibold uppercase text-muted-foreground", children: t('quality.coaPage.registeredItems') }), _jsx("span", { className: "text-sm font-bold px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-700", style: { color: '#2575D1' }, children: results.length })] })] })] }), _jsx(COAViewDialog, { open: showView, onOpenChange: setShowView, result: viewing, containers: viewing ? (containersByOp.get(viewing.op_number) || []) : [], manufactureDate: viewingProduction?.end_time || null, validityDays: viewingValidityDays }), _jsx(QualityAnalysisDialog, { open: showEdit, onOpenChange: (open) => {
                        setShowEdit(open);
                        if (!open) {
                            setEditing(null);
                            setEditingProd(null);
                        }
                    }, production: editingProd, qualityTest: editingTest, existingResult: editing, onSaved: () => {
                        load();
                        toast({ title: t('quality.coaPage.updated') });
                    } })] }) }));
}
