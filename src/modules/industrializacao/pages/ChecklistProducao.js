import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useNavigate } from 'react-router-dom';
import { base44 } from '@industrializacao/api/base44Client';
import { ArrowLeft, ListChecks, Save, CheckCircle, AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { useToast } from '@shared/components/ui/use-toast';
import ConfirmDialog from '@industrializacao/components/ConfirmDialog';
import OperationalChecklistModal from '@industrializacao/components/checklists/OperationalChecklistModal';
import FlammableProductionBanner from '@industrializacao/components/checklists/FlammableProductionBanner';
import ScaleAdjustmentBadge from '@industrializacao/components/production/ScaleAdjustmentBadge';
import { fmtDate, fmtDateTime, fmtNumber, fmtVolume, fmtMass } from '@/i18n/formatters';
import { translateProductionStatus, translatePriority } from '@/i18n/domainMaps';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { CHECKLIST_ETAPAS, isFlammableRecipe } from '@industrializacao/lib/checklists/operationalChecklistConfig';
import { loadRecipeForProduction } from '@industrializacao/lib/checklists/loadRecipeForProduction';
const parseArr = (val) => {
    if (!val)
        return [];
    if (Array.isArray(val))
        return val;
    try {
        const parsed = typeof val === 'string' ? JSON.parse(val) : val;
        return Array.isArray(parsed) ? parsed : [];
    }
    catch (_e) {
        return [];
    }
};
const statusBadgeClasses = {
    'Aguardando Início': 'bg-amber-100 text-amber-700',
    'Em Produção': 'bg-indigo-100 text-indigo-700',
    'Qualidade': 'bg-amber-100 text-amber-700',
    'Envase': 'bg-purple-100 text-purple-700',
    'Finalizado': 'bg-green-100 text-green-700',
    'Cancelado': 'bg-red-100 text-red-700',
};
export default function ChecklistProducao() {
    const { t, i18n } = useTranslation();
    const { id } = useParams();
    const navigate = useNavigate();
    const { toast } = useToast();
    const { user: internalUser } = useInternalAuth();
    const [production, setProduction] = useState(null);
    const [recipe, setRecipe] = useState(null);
    const [loading, setLoading] = useState(true);
    const [confirm, setConfirm] = useState({ open: false, title: '', message: '', onConfirm: () => { }, confirmLabel: t('buttons.yes'), confirmColor: '#2575D1' });
    const [savingProgress, setSavingProgress] = useState(false);
    const [pauseChecklistOpen, setPauseChecklistOpen] = useState(false);
    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const prod = await base44.entities.Production.get(id);
                if (cancelled)
                    return;
                setProduction(prod);
                // Libera a interface assim que a OP carrega; receita ajusta a ordenação em segundo plano.
                setLoading(false);
                const loadedRecipe = await loadRecipeForProduction(prod);
                if (!cancelled)
                    setRecipe(loadedRecipe);
            }
            finally {
                if (!cancelled)
                    setLoading(false);
            }
        })();
        return () => { cancelled = true; };
    }, [id]);
    const grouped = useMemo(() => {
        const rms = parseArr(production?.raw_materials_used);
        if (!rms.length)
            return [];
        const recipeOrder = new Map();
        parseArr(recipe?.raw_materials).forEach((m, i) => {
            const key = (m.mp_code || m.mp_name || '').trim();
            if (key && !recipeOrder.has(key))
                recipeOrder.set(key, i);
        });
        const map = new Map();
        rms.forEach((mp) => {
            const key = mp.mp_code || mp.mp_name;
            if (!map.has(key)) {
                map.set(key, { mp_code: mp.mp_code, mp_name: mp.mp_name, lots: [] });
            }
            map.get(key).lots.push(mp);
        });
        const groups = Array.from(map.values());
        groups.sort((a, b) => {
            const ka = (a.mp_code || a.mp_name || '').trim();
            const kb = (b.mp_code || b.mp_name || '').trim();
            const ia = recipeOrder.has(ka) ? recipeOrder.get(ka) : Number.MAX_SAFE_INTEGER;
            const ib = recipeOrder.has(kb) ? recipeOrder.get(kb) : Number.MAX_SAFE_INTEGER;
            if (ia !== ib)
                return ia - ib;
            return String(ka).localeCompare(String(kb), 'pt-BR');
        });
        return groups.map((g, i) => ({ ...g, seq: i + 1 }));
    }, [production?.raw_materials_used, recipe?.raw_materials]);
    const toggleGroup = (groupIdx) => {
        const group = grouped[groupIdx];
        const allChecked = group.lots.every((l) => l.checked);
        const lotKeys = new Set(group.lots.map((l) => `${l.mp_code || ''}|${l.stock_id || ''}|${l.lot || ''}|${l.qty_operational ?? ''}`));
        const updated = parseArr(production.raw_materials_used).map((mp) => {
            const key = `${mp.mp_code || ''}|${mp.stock_id || ''}|${mp.lot || ''}|${mp.qty_operational ?? ''}`;
            return lotKeys.has(key) ? { ...mp, checked: !allChecked } : mp;
        });
        setProduction({ ...production, raw_materials_used: updated });
    };
    const allMPsChecked = grouped.length > 0 && grouped.every(g => g.lots.every(l => l.checked));
    const uncheckedCount = grouped.filter(g => !g.lots.every(l => l.checked)).length;
    const persistPause = async () => {
        setSavingProgress(true);
        try {
            const operatorName = internalUser?.nome_completo || internalUser?.nome || production.operator || '';
            await base44.entities.Production.update(production.id, {
                raw_materials_used: production.raw_materials_used,
                pause_start_time: new Date().toISOString(),
                operator: operatorName,
            });
            toast({ title: t('production.checklist.saved') });
            navigate('/ordens');
        }
        catch (err) {
            toast({ title: t('production.checklistPage.saveError'), description: err.message, variant: 'destructive' });
            throw err;
        }
        finally {
            setSavingProgress(false);
        }
    };
    const saveProgress = () => {
        setPauseChecklistOpen(true);
    };
    const finalizeProduction = () => {
        if (!allMPsChecked) {
            toast({ title: t('production.checklist.uncheckedWarning', { count: uncheckedCount }), variant: 'destructive' });
            return;
        }
        const nextStep = production.bypass_qc
            ? t('production.checklist.finishConfirm.nextPackaging')
            : t('production.checklist.finishConfirm.nextQuality');
        setConfirm({
            open: true,
            title: t('production.checklist.finishConfirm.title', { op: production.op_number }),
            message: t('production.checklist.finishConfirm.message', {
                product: production.product,
                lot: production.lot,
                nextStep,
            }),
            confirmLabel: t('production.checklistPage.finalizeConfirmLabel'),
            confirmColor: '#22c55e',
            onConfirm: async () => {
                const operatorName = internalUser?.nome_completo || internalUser?.nome || '';
                const nextStatus = production.bypass_qc ? 'Envase' : 'Qualidade';
                const now = new Date().toISOString();
                const updates = {
                    raw_materials_used: production.raw_materials_used,
                    status: nextStatus,
                    end_time: now,
                    pause_start_time: null,
                    operator: operatorName,
                };
                if (nextStatus === 'Qualidade') {
                    updates.qc_start_time = now;
                }
                else {
                    updates.envase_start_time = now;
                }
                await base44.entities.Production.update(production.id, updates);
                toast({ title: t('production.messages.finished') });
                navigate('/ordens');
            },
        });
    };
    const fmt = (n) => fmtNumber(n, { minimumFractionDigits: 3, maximumFractionDigits: 3 }, i18n.language);
    if (loading)
        return _jsx("div", { className: "flex items-center justify-center h-64", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-[#2575D1] rounded-full animate-spin" }) });
    if (!production)
        return _jsx("div", { className: "p-8 text-center text-muted-foreground", children: t('production.checklistPage.notFound') });
    const badgeClass = statusBadgeClasses[production.status] || statusBadgeClasses['Aguardando Início'];
    const hasSavedProgress = parseArr(production.raw_materials_used).some(mp => mp.checked);
    return (_jsxs("div", { className: "h-full min-h-0 overflow-y-auto pb-6", children: [_jsxs("div", { className: "flex items-center gap-3 mb-6", children: [_jsx(Button, { variant: "ghost", size: "sm", onClick: () => navigate('/ordens'), children: _jsx(ArrowLeft, { className: "w-4 h-4" }) }), _jsxs("div", { className: "flex-1", children: [_jsxs("div", { className: "flex items-center gap-3", children: [_jsxs("h1", { className: "text-2xl font-bold", children: ["OP: ", production.op_number] }), _jsx("span", { className: `text-[10px] font-semibold px-3 py-1 rounded-full ${badgeClass}`, children: translateProductionStatus(production.status) })] }), _jsxs("p", { className: "text-sm text-muted-foreground", children: [production.product, " ", production.client ? `— ${production.client}` : ''] })] })] }), isFlammableRecipe(recipe) && _jsx(FlammableProductionBanner, {}), _jsxs("div", { className: "bg-card rounded-xl shadow-sm border border-border p-5 mb-6", children: [_jsx("h3", { className: "text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3", children: t('production.checklistPage.opInfo') }), _jsxs("div", { className: "grid grid-cols-4 gap-4 text-sm", children: [_jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.lot') }), _jsx("p", { className: "font-medium", children: production.lot })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.date') }), _jsx("p", { className: "font-medium", children: fmtDate(production.date, undefined, i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.volume') }), _jsx("p", { className: "font-medium", children: fmtVolume(production.volume, 'L', i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.mass') }), _jsx("p", { className: "font-medium", children: fmtMass(production.mass, 'kg', i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.fields.recipeRevision') }), _jsx("p", { className: "font-medium", children: production.recipe_revision || t('common.notAvailable') })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.fields.packaging') }), _jsx("p", { className: "font-medium", children: production.packaging_info || production.packaging_type || t('common.notAvailable') })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.fields.priority') }), _jsx("p", { className: "font-medium", children: translatePriority(production.priority) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.fields.mixer', { defaultValue: 'Misturador' }) }), _jsx("p", { className: "font-medium", children: production.misturador || t('common.notAvailable') })] }), production.start_time && _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.fields.startTime') }), _jsx("p", { className: "font-medium", children: fmtDateTime(production.start_time, undefined, i18n.language) })] })] })] }), _jsxs("div", { className: "bg-card rounded-xl shadow-sm border border-border p-5", children: [_jsxs("div", { className: "flex items-center gap-2 mb-1", children: [_jsx(ListChecks, { className: "w-4 h-4 text-muted-foreground" }), _jsx("h3", { className: "text-sm font-semibold", children: t('production.checklistPage.checklistTitle') })] }), _jsx("p", { className: "text-xs text-muted-foreground mb-4", children: t('production.checklistPage.clickToToggle') }), _jsx("div", { className: "space-y-3", children: grouped.map((group, gIdx) => {
                            const allChecked = group.lots.every(l => l.checked);
                            const isMultiLot = group.lots.length > 1;
                            const totalQty = group.lots.reduce((s, l) => s + (l.qty_operational || 0), 0);
                            return (_jsx("div", { onClick: () => toggleGroup(gIdx), className: `border-2 rounded-lg p-3 cursor-pointer transition-all ${allChecked
                                    ? 'border-green-500 bg-green-50'
                                    : 'border-border bg-card'}`, children: _jsxs("div", { className: "flex items-start gap-3", children: [_jsx("input", { type: "checkbox", checked: allChecked, onChange: () => { }, onClick: e => e.stopPropagation(), className: "mt-1 w-4 h-4 rounded accent-primary" }), _jsxs("div", { className: "shrink-0 w-10 pt-0.5 text-center", children: [_jsx("p", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground leading-none mb-0.5", children: t('production.checklistPage.seq') }), _jsx("p", { className: "text-sm font-bold tabular-nums", style: { color: '#2575D1' }, children: t('recipes.view.seqOrdinal', { n: group.seq }) })] }), _jsxs("div", { className: "flex-1 min-w-0", children: [_jsxs("div", { className: "flex items-center gap-2 flex-wrap", children: [_jsx("span", { className: "text-xs font-mono px-2 py-0.5 rounded bg-indigo-100 text-indigo-700", children: group.mp_code }), _jsx("span", { className: "text-sm font-semibold", children: group.mp_name })] }), !isMultiLot ? (_jsxs(_Fragment, { children: [_jsx("p", { className: "text-xs text-muted-foreground mt-1", children: t('production.checklistPage.lotLabel', { lot: group.lots[0].lot || t('common.notAvailable') }) }), _jsxs("div", { className: "mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1", children: [_jsx("span", { className: "text-xs text-muted-foreground", children: t('production.checklistPage.qtyOperationalLabel', { value: fmt(group.lots[0].qty_operational) }) }), _jsx(ScaleAdjustmentBadge, { quantity: group.lots[0].qty_operational })] })] })) : (_jsxs("div", { className: "mt-2", children: [_jsx("div", { className: "flex items-center justify-between mb-2", children: _jsx("span", { className: "text-xs text-muted-foreground", children: t('production.checklistPage.totalLabel', { value: fmt(totalQty) }) }) }), _jsx("div", { className: "space-y-2 ml-2", children: group.lots.map((lot, lIdx) => (_jsxs("div", { className: "flex items-start gap-2 pl-3 border-l-2 border-border", children: [_jsx("input", { type: "checkbox", checked: lot.checked || false, onChange: () => { }, onClick: e => e.stopPropagation(), className: "mt-0.5 w-3.5 h-3.5 rounded accent-primary" }), _jsxs("div", { className: "flex-1 min-w-0 text-xs", children: [_jsx("p", { className: "text-muted-foreground", children: t('production.checklistPage.lotLabel', { lot: lot.lot || t('common.notAvailable') }) }), _jsxs("div", { className: "mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1", children: [_jsx("span", { className: "text-muted-foreground", children: t('production.checklistPage.qtyOperationalLabel', { value: fmt(lot.qty_operational) }) }), _jsx(ScaleAdjustmentBadge, { quantity: lot.qty_operational })] })] })] }, lIdx))) }), _jsx("p", { className: "text-xs font-bold mt-2 text-primary", children: t('production.checklistPage.sigmaTotal', { value: fmt(totalQty) }) })] }))] }), allChecked && (_jsx("div", { className: "w-6 h-6 rounded-full flex items-center justify-center bg-green-100", children: _jsx(CheckCircle, { className: "w-4 h-4 text-green-600 dark:text-green-400" }) }))] }) }, gIdx));
                        }) }), !allMPsChecked && uncheckedCount > 0 && (_jsxs("div", { className: "mt-4 flex items-center gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2", children: [_jsx(AlertCircle, { className: "w-3.5 h-3.5" }), " ", t('production.checklistPage.uncheckedInline', { count: uncheckedCount })] })), _jsxs("div", { className: "flex justify-end gap-2 mt-6 pt-4 border-t", children: [_jsx(Button, { variant: "outline", onClick: saveProgress, disabled: savingProgress, className: "gap-2", children: savingProgress ? _jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 mr-2 animate-spin" }), " ", t('production.checklistPage.saving')] }) : _jsxs(_Fragment, { children: [_jsx(Save, { className: "w-4 h-4" }), " ", t('production.actions.saveProgress')] }) }), _jsxs(Button, { onClick: finalizeProduction, className: "gap-2 disabled:opacity-50", style: { background: allMPsChecked ? '#22c55e' : '#94a3b8', color: 'white' }, children: [_jsx(CheckCircle, { className: "w-4 h-4" }), " ", t('production.actions.finish')] })] })] }), _jsx(ConfirmDialog, { open: confirm.open, onOpenChange: (open) => setConfirm(prev => ({ ...prev, open })), title: confirm.title, message: confirm.message, onConfirm: confirm.onConfirm, confirmLabel: confirm.confirmLabel, confirmColor: confirm.confirmColor }), _jsx(OperationalChecklistModal, { open: pauseChecklistOpen, onOpenChange: setPauseChecklistOpen, etapa: CHECKLIST_ETAPAS.PAUSE_PRODUCTION, production: production, recipe: recipe, onCompleted: persistPause })] }));
}
