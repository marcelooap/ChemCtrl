import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { useRealtimeEntity } from '@industrializacao/hooks/useRealtimeEntity';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { Play, Package, RotateCcw, FileCheck, RefreshCw, ClipboardList, Gauge } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import ProductionCard from '@industrializacao/components/ProductionCard';
import ConfirmDialog from '@industrializacao/components/ConfirmDialog';
import EnvaseDialog from '@industrializacao/components/EnvaseDialog';
import OperationalChecklistModal from '@industrializacao/components/checklists/OperationalChecklistModal';
import MisturadorSelectModal from '@industrializacao/components/production/MisturadorSelectModal';
import { waitInterval } from '@industrializacao/lib/brasilTime';
import { fmtDate, fmtNumber, fmtVolume, fmtMass } from '@/i18n/formatters';
import { translateProductionStatus } from '@/i18n/domainMaps';
import { CHECKLIST_ETAPAS } from '@industrializacao/lib/checklists/operationalChecklistConfig';
import { loadRecipeForProduction } from '@industrializacao/lib/checklists/loadRecipeForProduction';
import { useToast } from '@shared/components/ui/use-toast';
import VirtualList from '@shared/components/VirtualList';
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
export default function OrdensProducao() {
    const { t, i18n } = useTranslation();
    const { user, isReadOnly } = useOutletContext();
    const { toast } = useToast();
    const { data: productions, loading, reload: load } = useRealtimeEntity('Production', () => base44.entities.Production.filter({ status: { $notIn: ['Finalizado', 'Cancelado'] } }, '-created_date', 200));
    const [filter, setFilter] = useState('all');
    const [showEnvase, setShowEnvase] = useState(false);
    const [showView, setShowView] = useState(false);
    const [selectedOP, setSelectedOP] = useState(null);
    const [viewingOP, setViewingOP] = useState(null);
    const [confirm, setConfirm] = useState({ open: false, title: '', message: '', onConfirm: () => { }, confirmLabel: t('buttons.yes'), confirmColor: '#2575D1' });
    const [checklist, setChecklist] = useState({
        open: false,
        etapa: null,
        production: null,
        recipe: null,
        onCompleted: null,
    });
    const [envaseRecipe, setEnvaseRecipe] = useState(null);
    const [mixerModal, setMixerModal] = useState({ open: false, production: null });
    const navigate = useNavigate();
    const canAnalyze = user && (user.nivel === 'administrador' || user.nivel === 'supervisor');
    const activeProds = useMemo(() => (productions || []).filter((p) => !['Finalizado', 'Cancelado'].includes(p.status)), [productions]);
    const filtered = useMemo(() => {
        const opNumeric = (op) => {
            const m = String(op || '').match(/(\d+)/);
            return m ? parseInt(m[1], 10) : 0;
        };
        const sortedProds = [...activeProds].sort((a, b) => opNumeric(a.op_number) - opNumeric(b.op_number));
        return filter === 'all' ? sortedProds : sortedProds.filter((p) => p.status === filter);
    }, [activeProds, filter]);
    const useVirtual = filtered.length > 60;
    const openChecklist = async (prod, etapa, onCompleted) => {
        try {
            const recipe = await loadRecipeForProduction(prod);
            setChecklist({
                open: true,
                etapa,
                production: prod,
                recipe,
                onCompleted: () => onCompleted(recipe),
            });
        }
        catch (err) {
            toast({
                title: t('production.operationalChecklist.submitError'),
                description: err?.message,
                variant: 'destructive',
            });
        }
    };
    const finishStartProduction = async (prod, misturador) => {
        const operatorName = user?.nome || user?.full_name || user?.email || '';
        await base44.entities.Production.update(prod.id, {
            status: 'Em Produção',
            start_time: new Date().toISOString(),
            operator: operatorName,
            misturador,
        });
        navigate(`/producao/${prod.id}/checklist`);
    };
    const startProduction = (prod) => {
        openChecklist(prod, CHECKLIST_ETAPAS.START_PRODUCTION, async () => {
            if (prod.misturador) {
                await finishStartProduction(prod, prod.misturador);
                return;
            }
            setMixerModal({ open: true, production: prod });
        });
    };
    const resumeProduction = (prod) => {
        setConfirm({
            open: true,
            title: t('production.orders.resumeConfirm.title', { op: prod.op_number }),
            message: t('production.orders.resumeConfirm.message', {
                product: prod.product,
                lot: prod.lot,
            }),
            confirmLabel: t('production.orders.resumeConfirm.confirmLabel'),
            confirmColor: '#1e40af',
            onConfirm: async () => {
                const operatorName = user?.nome || user?.full_name || user?.email || prod.operator || '';
                const updates = { operator: operatorName };
                if (prod.pause_start_time) {
                    const pauseMs = new Date().getTime() - new Date(prod.pause_start_time).getTime();
                    updates.total_pause_ms = (prod.total_pause_ms || 0) + pauseMs;
                    updates.pause_start_time = null;
                }
                await base44.entities.Production.update(prod.id, updates);
                navigate(`/producao/${prod.id}/checklist`);
            },
        });
    };
    const openView = (prod) => { setViewingOP(prod); setShowView(true); };
    const openEnvase = (prod) => {
        openChecklist(prod, CHECKLIST_ETAPAS.START_FILLING, async (recipe) => {
            setSelectedOP(prod);
            setEnvaseRecipe(recipe || null);
            setShowEnvase(true);
        });
    };
    const fmt3 = (n) => fmtNumber(n, { minimumFractionDigits: 3, maximumFractionDigits: 3 }, i18n.language);
    const totalPendingVolume = activeProds.reduce((s, p) => s + (p.volume || 0), 0);
    if (loading)
        return _jsx("div", { className: "flex items-center justify-center h-64", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-[#2575D1] rounded-full animate-spin" }) });
    const renderActionButton = (prod) => {
        if (isReadOnly)
            return null;
        if (prod.status === 'Aguardando Início') {
            return _jsxs(Button, { onClick: () => startProduction(prod), className: "w-full text-white", style: { background: '#1e40af' }, children: [_jsx(Play, { className: "w-3.5 h-3.5 mr-1.5" }), " ", t('production.actions.start')] });
        }
        if (prod.status === 'Em Produção') {
            return _jsxs(Button, { onClick: () => resumeProduction(prod), className: "w-full text-white", style: { background: '#1e40af' }, children: [_jsx(RotateCcw, { className: "w-3.5 h-3.5 mr-1.5" }), " ", t('production.orders.resume')] });
        }
        if (prod.status === 'Qualidade') {
            if (canAnalyze) {
                return _jsxs(Button, { onClick: () => navigate(`/qualidade/producoes?prod=${prod.id}`), className: "w-full text-white", style: { background: '#6d28d9' }, children: [_jsx(FileCheck, { className: "w-3.5 h-3.5 mr-1.5" }), " ", t('production.orders.analyze')] });
            }
            return _jsx(Button, { disabled: true, className: "w-full text-white", style: { background: '#94a3b8' }, children: t('production.orders.waitingQc') });
        }
        if (prod.status === 'Envase') {
            return _jsxs(Button, { onClick: () => openEnvase(prod), className: "w-full text-white", style: { background: '#f59e0b' }, children: [_jsx(Package, { className: "w-3.5 h-3.5 mr-1.5" }), " ", t('production.orders.registerPackaging')] });
        }
        return null;
    };
    return (_jsxs("div", { className: "h-full min-h-0 overflow-y-auto pb-20", children: [_jsxs("div", { className: "flex items-center justify-between mb-6", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold", children: t('production.ordersTitle') }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('production.orders.openCount', { count: activeProds.length }) })] }), _jsxs("div", { className: "flex items-center gap-3", children: [_jsxs(Button, { variant: "outline", onClick: load, disabled: loading, children: [_jsx(RefreshCw, { className: `w-4 h-4 mr-1.5 ${loading ? 'animate-spin' : ''}` }), " ", t('common.refresh')] }), _jsxs(Select, { value: filter, onValueChange: setFilter, children: [_jsx(SelectTrigger, { className: "w-48", children: _jsx(SelectValue, { placeholder: t('production.orders.allStages') }) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "all", children: t('production.orders.allStages') }), _jsx(SelectItem, { value: "Aguardando In\u00EDcio", children: translateProductionStatus('Aguardando Início') }), _jsx(SelectItem, { value: "Em Produ\u00E7\u00E3o", children: translateProductionStatus('Em Produção') }), _jsx(SelectItem, { value: "Qualidade", children: translateProductionStatus('Qualidade') }), _jsx(SelectItem, { value: "Envase", children: translateProductionStatus('Envase') })] })] })] })] }), useVirtual ? (_jsx(VirtualList, { items: filtered, rowHeight: 220, height: Math.min(720, Math.max(320, filtered.length * 220)), className: "rounded-lg border border-border", renderRow: (prod) => (_jsx("div", { className: "p-2", children: _jsx(ProductionCard, { prod: prod, onView: openView, children: renderActionButton(prod) }) })) })) : (_jsx("div", { className: "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4", children: filtered.map((prod) => (_jsx(ProductionCard, { prod: prod, onView: openView, children: renderActionButton(prod) }, prod.id))) })), filtered.length === 0 && (_jsxs("div", { className: "text-center py-16 text-muted-foreground", children: [_jsx("p", { className: "text-lg font-medium mb-1", children: t('production.orders.emptyTitle') }), _jsx("p", { className: "text-sm", children: t('production.orders.emptyDetail') })] })), _jsx(Dialog, { open: showView, onOpenChange: setShowView, children: _jsxs(DialogContent, { className: "max-w-2xl max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: t('production.orders.viewTitle', { op: viewingOP?.op_number, product: viewingOP?.product }) }) }), viewingOP && (_jsxs("div", { children: [_jsxs("div", { className: "grid grid-cols-4 gap-3 text-sm mb-4 bg-muted/50 rounded-lg p-3", children: [_jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.orders.waitingStart') }), _jsx("p", { className: "font-medium", style: { color: '#1e40af' }, children: waitInterval(viewingOP.created_date, viewingOP.start_time) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.lot') }), _jsx("p", { className: "font-medium", children: viewingOP.lot })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.date') }), _jsx("p", { className: "font-medium", children: fmtDate(viewingOP.date, undefined, i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.volume') }), _jsx("p", { className: "font-medium", children: fmtVolume(viewingOP.volume, 'L', i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.mass') }), _jsx("p", { className: "font-medium", children: fmtMass(viewingOP.mass, 'kg', i18n.language) })] })] }), _jsx("h4", { className: "text-sm font-semibold mb-2", children: t('production.orders.rawMaterials') }), _jsxs("table", { className: "w-full text-sm border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-muted/50 text-xs font-semibold text-muted-foreground", children: [_jsx("th", { className: "px-3 py-2 text-left", children: t('production.orders.code') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('production.orders.rawMaterial') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('common.lot') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('production.orders.qtyOperationalKg') })] }) }), _jsxs("tbody", { children: [parseArr(viewingOP.raw_materials_used).map((mp, i) => (_jsxs("tr", { className: "border-t", children: [_jsx("td", { className: "px-3 py-2 font-mono text-xs", style: { color: '#1e40af' }, children: mp.mp_code }), _jsx("td", { className: "px-3 py-2", children: mp.mp_name }), _jsx("td", { className: "px-3 py-2", children: mp.lot || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-right font-medium", children: fmt3(mp.qty_operational) })] }, i))), _jsxs("tr", { className: "border-t bg-muted/50 font-bold", children: [_jsx("td", { colSpan: 3, className: "px-3 py-2", children: t('production.checklist.total').toUpperCase() }), _jsx("td", { className: "px-3 py-2 text-right", style: { color: '#1e40af' }, children: fmt3(parseArr(viewingOP.raw_materials_used).reduce((s, m) => s + (m.qty_operational || 0), 0)) })] })] })] })] })), _jsx("div", { className: "flex justify-end mt-4", children: _jsx(Button, { variant: "outline", onClick: () => setShowView(false), children: t('buttons.close') }) })] }) }), _jsx(EnvaseDialog, { open: showEnvase, onOpenChange: (open) => {
                    setShowEnvase(open);
                    if (!open)
                        setEnvaseRecipe(null);
                }, production: selectedOP, recipe: envaseRecipe, onSave: load }), _jsx(OperationalChecklistModal, { open: checklist.open, onOpenChange: (open) => setChecklist((prev) => ({ ...prev, open })), etapa: checklist.etapa, production: checklist.production, recipe: checklist.recipe, onCompleted: checklist.onCompleted }), _jsx(MisturadorSelectModal, { open: mixerModal.open, onOpenChange: (open) => setMixerModal((prev) => ({ ...prev, open })), production: mixerModal.production, onConfirm: async (misturador) => {
                    if (!mixerModal.production)
                        return;
                    try {
                        await finishStartProduction(mixerModal.production, misturador);
                    }
                    catch (err) {
                        toast({
                            title: t('production.mixerModal.saveError', {
                                defaultValue: 'Erro ao iniciar produção com o misturador selecionado',
                            }),
                            description: err?.message,
                            variant: 'destructive',
                        });
                        throw err;
                    }
                } }), _jsx(ConfirmDialog, { open: confirm.open, onOpenChange: (open) => setConfirm(prev => ({ ...prev, open })), title: confirm.title, message: confirm.message, onConfirm: confirm.onConfirm, confirmLabel: confirm.confirmLabel, confirmColor: confirm.confirmColor }), _jsx("div", { className: "fixed bottom-0 left-0 right-0 z-30 bg-card border-t border-border shadow-[0_-2px_8px_rgba(0,0,0,0.06)]", children: _jsxs("div", { className: "flex items-center justify-between px-6 py-3", children: [_jsxs("div", { className: "flex items-center gap-8", children: [_jsxs("div", { className: "flex items-center gap-2", children: [_jsx("div", { className: "w-9 h-9 rounded-lg flex items-center justify-center bg-blue-100", children: _jsx(ClipboardList, { className: "w-4 h-4 text-blue-700" }) }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground leading-tight", children: t('production.orders.openOps') }), _jsx("p", { className: "text-lg font-bold leading-tight", children: activeProds.length })] })] }), _jsxs("div", { className: "flex items-center gap-2", children: [_jsx("div", { className: "w-9 h-9 rounded-lg flex items-center justify-center bg-amber-100", children: _jsx(Gauge, { className: "w-4 h-4 text-amber-600" }) }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground leading-tight", children: t('production.orders.pendingVolume') }), _jsx("p", { className: "text-lg font-bold leading-tight", children: fmtVolume(totalPendingVolume, 'L', i18n.language) })] })] })] }), _jsxs(Button, { variant: "outline", size: "sm", onClick: load, disabled: loading, children: [_jsx(RefreshCw, { className: `w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}` }), " ", t('common.refresh')] })] }) })] }));
}
