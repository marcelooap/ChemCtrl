import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import Combobox from '@shared/components/ui/combobox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { useToast } from '@shared/components/ui/use-toast';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { AlertTriangle } from 'lucide-react';
import { fmtDate, fmtNumber } from '@/i18n/formatters';
import { STOCK_DESTINATION_KEYS, translateStockDestination } from '@/i18n/domainMaps';
import { deductStock, restoreStock } from '@industrializacao/lib/stockRpc';
import { useSubmitGuard } from '@industrializacao/hooks/useSubmitGuard';
import { comCompensacao } from '@shared/lib/compensacao';
const DESTINATION_VALUES = Object.keys(STOCK_DESTINATION_KEYS);
export default function MovimentacaoEstoqueDialog({ open, onOpenChange, stocks, onSuccess }) {
    const { t, i18n } = useTranslation();
    const { user } = useInternalAuth();
    const { toast } = useToast();
    const [selectedMPKey, setSelectedMPKey] = useState('');
    const [mpSearch, setMpSearch] = useState('');
    const [selectedLot, setSelectedLot] = useState('');
    const [selectedStockId, setSelectedStockId] = useState('');
    const [quantity, setQuantity] = useState('');
    const [destination, setDestination] = useState('');
    const [observations, setObservations] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const { busy: submitBusy, run: runSubmit } = useSubmitGuard();
    const mpOptions = useMemo(() => {
        const map = new Map();
        stocks.forEach(s => {
            const key = `${s.mp_code || ''}|${s.mp_name}|${s.client || ''}`;
            if (!map.has(key)) {
                const codPart = s.mp_code ? `${s.mp_code} — ` : '';
                const clientPart = s.client ? ` (${s.client})` : '';
                const label = `${codPart}${s.mp_name}${clientPart}`;
                map.set(key, {
                    key,
                    label,
                    mp_name: s.mp_name,
                    mp_code: s.mp_code || '',
                    client: s.client || '',
                });
            }
        });
        return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label, i18n.language));
    }, [stocks, i18n.language]);
    const comboboxOptions = useMemo(() => mpOptions.map((o) => ({ value: o.label, label: o.label, item: o })), [mpOptions]);
    const selectedMPOption = mpOptions.find(o => o.key === selectedMPKey);
    const lotsForMP = useMemo(() => {
        if (!selectedMPOption)
            return [];
        const set = new Set();
        stocks
            .filter(s => s.mp_name === selectedMPOption.mp_name && (s.client || '') === selectedMPOption.client)
            .forEach(s => { if (s.lot)
            set.add(s.lot); });
        return Array.from(set).sort();
    }, [stocks, selectedMPOption]);
    const entriesForLot = useMemo(() => {
        if (!selectedMPOption || !selectedLot)
            return [];
        return stocks.filter(s => s.mp_name === selectedMPOption.mp_name &&
            (s.client || '') === selectedMPOption.client &&
            s.lot === selectedLot);
    }, [stocks, selectedMPOption, selectedLot]);
    const selectedStock = stocks.find(s => s.id === selectedStockId);
    const clearMpSelection = () => {
        setSelectedMPKey('');
        setSelectedLot('');
        setSelectedStockId('');
    };
    const handleMPSearchChange = (val) => {
        setMpSearch(val);
        setError('');
        if (!selectedMPKey)
            return;
        const current = mpOptions.find((o) => o.key === selectedMPKey);
        if (!current || current.label !== val)
            clearMpSelection();
    };
    const handleMPSelect = (item) => {
        if (!item)
            return;
        setSelectedMPKey(item.key);
        setMpSearch(item.label);
        setSelectedLot('');
        setSelectedStockId('');
        setError('');
    };
    const handleLotChange = (val) => {
        setSelectedLot(val);
        setSelectedStockId('');
        setError('');
    };
    const handleStockChange = (val) => {
        setSelectedStockId(val);
        setError('');
    };
    const reset = () => {
        setSelectedMPKey('');
        setMpSearch('');
        setSelectedLot('');
        setSelectedStockId('');
        setQuantity('');
        setDestination('');
        setObservations('');
        setError('');
    };
    const handleClose = (val) => {
        if (!val)
            reset();
        onOpenChange(val);
    };
    const handleSave = () => runSubmit(async () => {
        setError('');
        const qty = parseFloat(quantity);
        if (!selectedStockId) {
            setError(t('rawMaterialStock.movementDialog.errors.selectEntry'));
            return;
        }
        if (!destination) {
            setError(t('rawMaterialStock.movementDialog.errors.selectDestination'));
            return;
        }
        if (!qty || qty <= 0) {
            setError(t('rawMaterialStock.movementDialog.errors.invalidQuantity'));
            return;
        }
        const stock = selectedStock;
        const available = stock.current_stock || 0;
        if (qty > available) {
            setError(t('rawMaterialStock.movementDialog.errors.insufficientBalance', {
                available: fmtNumber(available, { minimumFractionDigits: 0, maximumFractionDigits: 3 }, i18n.language),
                unit: stock.unit,
            }));
            return;
        }
        setSaving(true);
        try {
            await comCompensacao(async (compensacao) => {
                const adjusted = await deductStock(stock.id, qty);
                compensacao.registrar('baixa do saldo', () => restoreStock(stock.id, qty));
                const newBalance = Number(adjusted?.balance_after ?? available - qty);
                const balanceBefore = Number(adjusted?.balance_before ?? available);
                await base44.entities.StockMovement.create({
                    stock_id: stock.id,
                    entry_id: stock.entry_id || '',
                    mp_code: stock.mp_code || '',
                    mp_name: stock.mp_name,
                    client: stock.client || '',
                    lot: stock.lot || '',
                    quantity: qty,
                    unit: stock.unit,
                    destination,
                    observations: observations || '',
                    operator: user?.nome_completo || user?.usuario || '',
                    movement_date: new Date().toISOString(),
                    // Data de saída só é preenchida ao aplicar o retorno em solicitação de saída.
                    // Perda em Processo permanece nula (UI exibe "—").
                    data_saida: null,
                    balance_before: balanceBefore,
                    balance_after: newBalance,
                });
            });
            toast({ title: t('rawMaterialStock.movementDialog.success') });
            reset();
            onOpenChange(false);
            if (onSuccess)
                onSuccess();
        }
        catch (e) {
            setError(t('rawMaterialStock.movementDialog.errors.saveFailed', {
                message: e?.message || t('rawMaterialStock.movementDialog.errors.retry'),
            }));
        }
        finally {
            setSaving(false);
        }
    });
    return (_jsx(Dialog, { open: open, onOpenChange: handleClose, children: _jsxs(DialogContent, { className: "max-w-lg max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: t('rawMaterialStock.movementDialog.title') }) }), _jsxs("div", { className: "grid gap-4", children: [_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground", children: [t('rawMaterialStock.movementDialog.rawMaterial'), " *"] }), _jsx(Combobox, { value: mpSearch, onValueChange: handleMPSearchChange, options: comboboxOptions, placeholder: t('rawMaterialStock.movementDialog.searchMp'), onSelect: handleMPSelect })] }), selectedMPKey && (_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground", children: [t('common.lot'), " *"] }), _jsxs(Select, { value: selectedLot, onValueChange: handleLotChange, children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, { placeholder: t('rawMaterialStock.movementDialog.selectLot') }) }), _jsx(SelectContent, { children: lotsForMP.map(l => _jsx(SelectItem, { value: l, children: l }, l)) })] })] })), selectedLot && (_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground", children: [t('rawMaterialStock.movementDialog.entryRecord'), " *"] }), _jsxs(Select, { value: selectedStockId, onValueChange: handleStockChange, children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, { placeholder: t('rawMaterialStock.movementDialog.selectEntry') }) }), _jsx(SelectContent, { children: entriesForLot.map(s => (_jsxs(SelectItem, { value: s.id, children: [s.entry_id, " \u00B7 ", t('rawMaterialStock.movementDialog.entryLabel'), ": ", fmtDate(s.entry_date, undefined, i18n.language), " \u00B7 ", t('rawMaterialStock.movementDialog.balanceLabel'), ": ", fmtNumber(s.current_stock, { minimumFractionDigits: 0, maximumFractionDigits: 3 }, i18n.language), " ", s.unit] }, s.id))) })] })] })), selectedStock && (_jsx("div", { className: "bg-blue-50 rounded-lg p-3 border border-blue-100 text-sm", children: _jsxs("div", { className: "grid grid-cols-3 gap-2 text-xs", children: [_jsxs("div", { children: [_jsx("span", { className: "text-muted-foreground", children: t('rawMaterialStock.movementDialog.initialStock') }), _jsxs("p", { className: "font-semibold", children: [fmtNumber(selectedStock.initial_stock, { minimumFractionDigits: 0, maximumFractionDigits: 3 }, i18n.language), " ", selectedStock.unit] })] }), _jsxs("div", { children: [_jsx("span", { className: "text-muted-foreground", children: t('rawMaterialStock.movementDialog.availableBalance') }), _jsxs("p", { className: "font-bold text-blue-700", children: [fmtNumber(selectedStock.current_stock, { minimumFractionDigits: 0, maximumFractionDigits: 3 }, i18n.language), " ", selectedStock.unit] })] }), _jsxs("div", { children: [_jsx("span", { className: "text-muted-foreground", children: t('rawMaterialStock.movementDialog.supplier') }), _jsx("p", { className: "font-semibold", children: selectedStock.supplier || '—' })] })] }) })), selectedStockId && (_jsxs("div", { className: "grid grid-cols-2 gap-3", children: [_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground", children: [t('rawMaterialStock.movementDialog.quantity'), " *"] }), _jsx(Input, { type: "number", step: "0.001", min: "0", value: quantity, onChange: e => { setQuantity(e.target.value); setError(''); }, placeholder: "0,000" })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('common.unit') }), _jsx(Input, { value: selectedStock?.unit || '', readOnly: true, className: "bg-muted/50 font-semibold" })] })] })), selectedStockId && (_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground", children: [t('rawMaterialStock.movementDialog.destination'), " *"] }), _jsxs(Select, { value: destination, onValueChange: setDestination, children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, { placeholder: t('rawMaterialStock.movementDialog.selectDestination') }) }), _jsx(SelectContent, { children: DESTINATION_VALUES.map((value) => (_jsx(SelectItem, { value: value, children: translateStockDestination(value) }, value))) })] })] })), selectedStockId && (_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('common.observations') }), _jsx("textarea", { className: "w-full border rounded-md px-3 py-2 text-sm", rows: 2, value: observations, onChange: e => setObservations(e.target.value), placeholder: t('rawMaterialStock.movementDialog.observationsPlaceholder') })] })), error && (_jsxs("div", { className: "flex items-center gap-2 text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 border border-red-200", children: [_jsx(AlertTriangle, { className: "w-4 h-4 shrink-0" }), error] }))] }), _jsxs("div", { className: "flex justify-end gap-2 mt-4", children: [_jsx(Button, { variant: "outline", onClick: () => handleClose(false), children: t('buttons.cancel') }), _jsx(Button, { onClick: handleSave, disabled: saving || submitBusy || !selectedStockId || !destination || !quantity, style: { background: '#2575D1' }, className: "text-white", children: saving || submitBusy ? t('rawMaterialStock.movementDialog.registering') : t('rawMaterialStock.movementDialog.registerMovement') })] })] }) }));
}
