import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { useRealtimeEntity } from '@industrializacao/hooks/useRealtimeEntity';
import { Button } from '@shared/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Checkbox } from '@shared/components/ui/checkbox';
import { Check, ChevronRight, ChevronLeft, Users, Package, Layers } from 'lucide-react';
import { useToast } from '@shared/components/ui/use-toast';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { salvarInventario, isInventarioSalvarRpcMissing } from '@industrializacao/lib/inventoryComposition';
export default function InventoryWizard({ open, onOpenChange, onCreated, inventories = [] }) {
    const { t } = useTranslation();
    const { toast } = useToast();
    const { user: authUser } = useInternalAuth();
    const { data: stocks } = useRealtimeEntity('RawMaterialStock', () => base44.entities.RawMaterialStock.list('-created_date', 500));
    const [step, setStep] = useState(0);
    const [selectedClients, setSelectedClients] = useState([]);
    const [selectedProducts, setSelectedProducts] = useState([]);
    const [selectedLots, setSelectedLots] = useState([]);
    const [saving, setSaving] = useState(false);
    const clients = useMemo(() => {
        const set = new Set();
        stocks.forEach(s => { if (s.client)
            set.add(s.client); });
        return Array.from(set).sort();
    }, [stocks]);
    const products = useMemo(() => {
        const set = new Set();
        stocks
            .filter(s => selectedClients.length === 0 || selectedClients.includes(s.client))
            .forEach(s => { if (s.mp_name)
            set.add(s.mp_name); });
        return Array.from(set).sort();
    }, [stocks, selectedClients]);
    const lots = useMemo(() => {
        const set = new Set();
        stocks
            .filter(s => (selectedClients.length === 0 || selectedClients.includes(s.client)) &&
            (selectedProducts.length === 0 || selectedProducts.includes(s.mp_name)))
            .forEach(s => { if (s.lot)
            set.add(s.lot); });
        return Array.from(set).sort();
    }, [stocks, selectedClients, selectedProducts]);
    const toggle = (value, list, setList) => {
        setList(list.includes(value) ? list.filter(v => v !== value) : [...list, value]);
    };
    const toggleAll = (allItems, list, setList) => {
        setList(list.length === allItems.length ? [] : [...allItems]);
    };
    const reset = () => {
        setStep(0);
        setSelectedClients([]);
        setSelectedProducts([]);
        setSelectedLots([]);
    };
    const handleFinish = async () => {
        setSaving(true);
        try {
            const userName = authUser?.nome || authUser?.full_name || '—';
            const nextNum = inventories.length + 1;
            const inventory_number = `INV-${String(nextNum).padStart(4, '0')}`;
            const matchingStocks = stocks.filter(s => (selectedClients.length === 0 || selectedClients.includes(s.client)) &&
                (selectedProducts.length === 0 || selectedProducts.includes(s.mp_name)) &&
                (selectedLots.length === 0 || selectedLots.includes(s.lot)));
            const items = matchingStocks.map(s => ({
                stock_id: s.id,
                client: s.client || '',
                product: s.mp_name || '',
                lot: s.lot || '',
                unit: s.unit || 'kg',
                packaging_type: s.packaging_type || '',
                packaging_capacity: s.packaging_capacity || 0,
                registered_stock: s.current_stock || 0,
                registered_quantity: s.packaging_quantity || 0,
                physical_packages: 0,
                fractional_qty: 0,
                physical_total: 0,
                difference: 0,
                difference_pct: 0,
            }));
            const header = {
                inventory_number,
                opening_date: new Date().toISOString(),
                opened_by: userName,
                clients: selectedClients.length === 0 ? 'TODOS' : JSON.stringify(selectedClients),
                products: selectedProducts.length === 0 ? 'TODOS' : JSON.stringify(selectedProducts),
                lots: selectedLots.length === 0 ? 'TODOS' : JSON.stringify(selectedLots),
                status: 'Aberto',
            };
            try {
                await salvarInventario({ mode: 'create', header, items });
            }
            catch (err) {
                if (!isInventarioSalvarRpcMissing(err))
                    throw err;
                await base44.entities.Inventory.create({ ...header, items });
            }
            reset();
            onOpenChange(false);
            onCreated && onCreated();
        }
        catch (e) {
            const msg = (e?.message || '').toLowerCase();
            if (msg.includes('could not find the table') || msg.includes('pgrst205') || msg.includes('404')) {
                toast({ title: t('inventory.openWizard.errors.tableMissing'), variant: 'destructive' });
            }
            else {
                toast({ title: t('inventory.openWizard.errors.createFailed', { message: e?.message || t('errors.generic') }), variant: 'destructive' });
            }
        }
        finally {
            setSaving(false);
        }
    };
    const steps = [
        { labelKey: 'inventory.openWizard.steps.client', icon: Users, items: clients, selected: selectedClients, setSelected: setSelectedClients },
        { labelKey: 'inventory.openWizard.steps.product', icon: Package, items: products, selected: selectedProducts, setSelected: setSelectedProducts },
        { labelKey: 'inventory.openWizard.steps.lot', icon: Layers, items: lots, selected: selectedLots, setSelected: setSelectedLots },
    ];
    const current = steps[step];
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => { if (!v)
            reset(); onOpenChange(v); }, children: _jsxs(DialogContent, { className: "max-w-lg max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: t('inventory.openWizard.title', { step: step + 1 }) }) }), _jsx("div", { className: "flex items-center gap-2 mb-4", children: steps.map((s, i) => (_jsxs("div", { className: "flex items-center gap-2 flex-1", children: [_jsx("div", { className: `w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${i <= step ? 'text-white' : 'text-gray-400 bg-muted'}`, style: { background: i <= step ? '#2575D1' : undefined }, children: i < step ? _jsx(Check, { className: "w-3.5 h-3.5" }) : i + 1 }), _jsx("span", { className: `text-xs ${i <= step ? 'font-semibold text-gray-800' : 'text-gray-400'}`, children: t(s.labelKey) }), i < steps.length - 1 && _jsx("div", { className: `flex-1 h-0.5 ${i < step ? 'bg-[#2575D1]' : 'bg-gray-200'}` })] }, i))) }), _jsxs("div", { className: "flex items-center justify-between mb-3", children: [_jsxs("div", { className: "flex items-center gap-2", children: [_jsx(current.icon, { className: "w-4 h-4 text-[#2575D1]" }), _jsx("span", { className: "text-sm font-semibold", children: t('inventory.openWizard.select', { label: t(current.labelKey) }) })] }), _jsx("button", { onClick: () => toggleAll(current.items, current.selected, current.setSelected), className: "text-xs font-medium text-[#2575D1] hover:underline", children: current.selected.length === current.items.length ? t('inventory.openWizard.deselectAll') : t('inventory.openWizard.selectAll') })] }), _jsx("div", { className: "border rounded-lg max-h-64 overflow-y-auto", children: current.items.length === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-6", children: t('inventory.openWizard.noItems') })) : (current.items.map(item => (_jsxs("label", { className: "flex items-center gap-3 px-3 py-2 hover:bg-accent/50 cursor-pointer border-b border-border last:border-0", children: [_jsx(Checkbox, { checked: current.selected.includes(item), onCheckedChange: () => toggle(item, current.selected, current.setSelected) }), _jsx("span", { className: "text-sm", children: item })] }, item)))) }), _jsx("p", { className: "text-xs text-muted-foreground", children: current.selected.length === 0 ? t('inventory.openWizard.allIncluded') : t('inventory.openWizard.selectedCount', { count: current.selected.length }) }), _jsxs("div", { className: "flex justify-between mt-4", children: [_jsxs(Button, { variant: "outline", onClick: () => step === 0 ? onOpenChange(false) : setStep(step - 1), disabled: saving, children: [_jsx(ChevronLeft, { className: "w-4 h-4 mr-1" }), " ", step === 0 ? t('buttons.cancel') : t('buttons.back')] }), step < 2 ? (_jsxs(Button, { onClick: () => setStep(step + 1), style: { background: '#2575D1' }, className: "text-white", children: [t('buttons.next'), " ", _jsx(ChevronRight, { className: "w-4 h-4 ml-1" })] })) : (_jsxs(Button, { onClick: handleFinish, disabled: saving, style: { background: '#2575D1' }, className: "text-white", children: [saving ? _jsx("div", { className: "w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" }) : _jsx(Check, { className: "w-4 h-4 mr-1" }), t('inventory.openWizard.createInventory')] }))] })] }) }));
}
