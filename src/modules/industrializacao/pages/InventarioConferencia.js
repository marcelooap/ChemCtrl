import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { useParams, useNavigate } from 'react-router-dom';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { ArrowLeft, Save, CheckCircle, Lock } from 'lucide-react';
import { useToast } from '@shared/components/ui/use-toast';
import ConfirmDialog from '@industrializacao/components/ConfirmDialog';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { fmtDateTime, fmtNumber } from '@/i18n/formatters';
import { loadInventoryDocument, salvarInventario, isInventarioSalvarRpcMissing, inventoryScopeText, } from '@industrializacao/lib/inventoryComposition';
const parseArr = (v) => { if (!v)
    return []; if (Array.isArray(v))
    return v; try {
    const p = typeof v === 'string' ? JSON.parse(v) : v;
    return Array.isArray(p) ? p : [];
}
catch {
    return [];
} };
export default function InventarioConferencia() {
    const { t, i18n } = useTranslation();
    const { id } = useParams();
    const navigate = useNavigate();
    const { toast } = useToast();
    const { user: authUser } = useInternalAuth();
    const [inventory, setInventory] = useState(null);
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [showFinish, setShowFinish] = useState(false);
    const fmt = (n) => fmtNumber(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 }, i18n.language);
    useEffect(() => {
        let cancelled = false;
        loadInventoryDocument(id).then(inv => {
            if (cancelled)
                return;
            setInventory(inv);
            setItems(parseArr(inv?.items));
            setLoading(false);
        }).catch(() => { if (!cancelled)
            setLoading(false); });
        return () => { cancelled = true; };
    }, [id]);
    const isFinished = inventory?.status === 'Finalizado';
    const calcPhysicalTotal = (it) => (it.physical_packages || 0) * (it.packaging_capacity || 0) + (it.fractional_qty || 0);
    const calcDifference = (it) => calcPhysicalTotal(it) - (it.registered_stock || 0);
    const calcDiffPct = (it) => {
        const reg = it.registered_stock || 0;
        return reg > 0 ? (calcDifference(it) / reg) * 100 : 0;
    };
    const formatFilterValue = (value) => {
        if (value === 'TODOS')
            return t('inventory.page.allItems');
        return value;
    };
    const updateItem = (idx, field, value) => {
        setItems(prev => prev.map((it, i) => {
            if (i !== idx)
                return it;
            const updated = { ...it, [field]: parseFloat(value) || 0 };
            updated.physical_total = calcPhysicalTotal(updated);
            updated.difference = calcDifference(updated);
            updated.difference_pct = calcDiffPct(updated);
            return updated;
        }));
    };
    const persistInventory = async (extra = {}) => {
        if (inventory?._is_grouped && inventory.inventario_id) {
            const header = {
                inventory_number: inventory.inventory_number,
                opening_date: inventory.opening_date,
                start_date: inventory.start_date,
                closing_date: inventory.closing_date,
                opened_by: inventory.opened_by,
                started_by: inventory.started_by,
                closed_by: inventory.closed_by,
                clients: inventory.clients,
                products: inventory.products,
                lots: inventory.lots,
                status: inventory.status,
                created_by_id: inventory.created_by_id,
                ...extra,
            };
            try {
                await salvarInventario({
                    inventarioId: inventory.inventario_id,
                    mode: 'replace',
                    header,
                    items,
                });
                return;
            }
            catch (err) {
                if (!isInventarioSalvarRpcMissing(err))
                    throw err;
            }
            await Promise.all(items.map((it) => base44.entities.Inventory.update(it.line_id, {
                physical_packages: it.physical_packages,
                fractional_qty: it.fractional_qty,
                physical_total: it.physical_total,
                difference: it.difference,
                difference_pct: it.difference_pct,
            })));
            if (Object.keys(extra).length) {
                await base44.entities.Inventory.updateMany({ inventario_id: inventory.inventario_id }, extra);
            }
            return;
        }
        await base44.entities.Inventory.update(id, { items, ...extra });
    };
    const handleSave = async () => {
        setSaving(true);
        try {
            await persistInventory();
            toast({ title: t('inventory.messages.saved') });
        }
        catch (e) {
            toast({ title: t('inventory.conferencePage.saveError'), variant: 'destructive' });
        }
        finally {
            setSaving(false);
        }
    };
    const handleFinish = async () => {
        try {
            const userName = authUser?.nome || authUser?.full_name || t('common.notAvailable');
            await persistInventory({
                status: 'Finalizado',
                closing_date: new Date().toISOString(),
                closed_by: userName,
            });
            toast({ title: t('inventory.messages.completed') });
            navigate('/inventario');
        }
        catch (e) {
            toast({ title: t('inventory.conferencePage.finishError'), variant: 'destructive' });
        }
    };
    if (loading)
        return _jsx("div", { className: "flex items-center justify-center h-64", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-[#2575D1] rounded-full animate-spin" }) });
    if (!inventory)
        return _jsx("div", { className: "p-8 text-center text-muted-foreground", children: t('inventory.conferencePage.notFound') });
    const clientsLabel = inventoryScopeText(inventory, 'clients');
    const clients = clientsLabel === 'TODOS' ? formatFilterValue('TODOS') : clientsLabel;
    const totalRegistered = items.reduce((s, it) => s + (it.registered_stock || 0), 0);
    const totalPhysical = items.reduce((s, it) => s + calcPhysicalTotal(it), 0);
    const totalDiff = totalPhysical - totalRegistered;
    return (_jsxs("div", { className: "flex flex-col", style: { height: 'calc(100vh - 48px)' }, children: [_jsxs("div", { className: "flex items-center justify-between mb-4", children: [_jsxs("div", { className: "flex items-center gap-3", children: [_jsx(Button, { variant: "ghost", size: "sm", onClick: () => navigate('/inventario'), children: _jsx(ArrowLeft, { className: "w-4 h-4" }) }), _jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold", children: inventory.inventory_number }), _jsxs("p", { className: "text-sm text-muted-foreground", children: [clients, " \u00B7", ' ', t('inventory.conferencePage.openedBy', {
                                                user: inventory.opened_by || t('common.notAvailable'),
                                                date: fmtDateTime(inventory.opening_date, undefined, i18n.language),
                                            })] })] })] }), isFinished ? (_jsxs("div", { className: "flex items-center gap-2 text-sm font-semibold text-green-600", children: [_jsx(Lock, { className: "w-4 h-4" }), " ", t('inventory.conferencePage.finished')] })) : (_jsxs("div", { className: "flex gap-2", children: [_jsxs(Button, { variant: "outline", onClick: handleSave, disabled: saving, children: [saving ? _jsx("div", { className: "w-4 h-4 border-2 border-border border-t-[#2575D1] rounded-full animate-spin" }) : _jsx(Save, { className: "w-4 h-4 mr-1" }), t('buttons.save')] }), _jsxs(Button, { onClick: () => setShowFinish(true), style: { background: '#16a34a' }, className: "text-white hover:opacity-90", children: [_jsx(CheckCircle, { className: "w-4 h-4 mr-1" }), " ", t('buttons.finish')] })] }))] }), _jsxs("div", { className: "bg-card rounded-xl shadow-sm border border-border flex-1 flex flex-col overflow-hidden", children: [_jsx("div", { className: "flex-1 overflow-auto", children: _jsxs("table", { className: "w-full chemctrl-table", children: [_jsx("thead", { className: "sticky top-0 z-10", children: _jsxs("tr", { className: "border-b", children: [_jsx("th", { className: "px-3 py-3 text-left", children: t('common.client') }), _jsx("th", { className: "px-3 py-3 text-left", children: t('common.product') }), _jsx("th", { className: "px-3 py-3 text-left", children: t('common.lot') }), _jsx("th", { className: "px-3 py-3 text-left", children: t('inventory.conferencePage.packaging') }), _jsx("th", { className: "px-3 py-3 text-right", children: t('inventory.conferencePage.capacityKg') }), _jsx("th", { className: "px-3 py-3 text-right", children: t('inventory.conferencePage.registeredStockKg') }), _jsx("th", { className: "px-3 py-3 text-right", children: t('inventory.conferencePage.expectedPackages') }), _jsx("th", { className: "px-3 py-3 text-right", children: t('inventory.conferencePage.physicalPackages') }), _jsx("th", { className: "px-3 py-3 text-right", children: t('inventory.conferencePage.fractionalKg') }), _jsx("th", { className: "px-3 py-3 text-right", children: t('inventory.conferencePage.physicalQtyKg') }), _jsx("th", { className: "px-3 py-3 text-right", children: t('inventory.conferencePage.differenceKg') }), _jsx("th", { className: "px-3 py-3 text-right", children: t('inventory.conferencePage.diffPercent') })] }) }), _jsx("tbody", { children: items.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 12, className: "text-center py-8 text-sm text-muted-foreground", children: t('inventory.messages.noItems') }) })) : items.map((it, idx) => {
                                        const physTotal = calcPhysicalTotal(it);
                                        const diff = calcDifference(it);
                                        const diffPct = calcDiffPct(it);
                                        const diffColor = diff > 0 ? '#16a34a' : diff < 0 ? '#dc2626' : '#666';
                                        return (_jsxs("tr", { className: "border-b hover:bg-accent/30", children: [_jsx("td", { className: "px-3 py-2 text-sm", children: it.client || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-sm font-medium", children: it.product || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-sm font-mono", children: it.lot || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-sm", children: it.packaging_type || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-sm text-right", children: fmt(it.packaging_capacity) }), _jsx("td", { className: "px-3 py-2 text-sm text-right font-medium", children: fmt(it.registered_stock) }), _jsx("td", { className: "px-3 py-2 text-sm text-right", children: fmt(it.registered_quantity) }), _jsx("td", { className: "px-3 py-2", children: _jsx(Input, { type: "number", step: "1", value: it.physical_packages || '', disabled: isFinished, onChange: e => updateItem(idx, 'physical_packages', e.target.value), className: "h-8 text-sm w-20 text-right" }) }), _jsx("td", { className: "px-3 py-2", children: _jsx(Input, { type: "number", step: "0.001", value: it.fractional_qty || '', disabled: isFinished, onChange: e => updateItem(idx, 'fractional_qty', e.target.value), className: "h-8 text-sm w-24 text-right" }) }), _jsx("td", { className: "px-3 py-2 text-sm text-right font-bold", children: fmt(physTotal) }), _jsxs("td", { className: "px-3 py-2 text-sm text-right font-bold", style: { color: diffColor }, children: [diff >= 0 ? '+' : '', fmt(diff)] }), _jsxs("td", { className: "px-3 py-2 text-sm text-right font-semibold", style: { color: diffColor }, children: [diffPct >= 0 ? '+' : '', fmt(diffPct), "%"] })] }, idx));
                                    }) })] }) }), _jsxs("div", { className: "px-4 py-3 border-t border-border flex items-center gap-6 text-sm bg-muted/50/50", children: [_jsx("span", { children: t('inventory.conferencePage.itemsCount', { count: items.length }) }), _jsx("span", { children: t('inventory.conferencePage.registeredTotal', { value: fmt(totalRegistered) }) }), _jsx("span", { children: t('inventory.conferencePage.physicalTotal', { value: fmt(totalPhysical) }) }), _jsx("span", { style: { color: totalDiff > 0 ? '#16a34a' : totalDiff < 0 ? '#dc2626' : '#666' }, children: t('inventory.conferencePage.totalDifference', { value: `${totalDiff >= 0 ? '+' : ''}${fmt(totalDiff)}` }) })] })] }), _jsx(ConfirmDialog, { open: showFinish, onOpenChange: setShowFinish, title: t('inventory.conferencePage.finishTitle'), message: t('inventory.conferencePage.finishMessage'), onConfirm: handleFinish, confirmLabel: t('inventory.conferencePage.finishConfirmLabel'), confirmColor: "#16a34a" })] }));
}
