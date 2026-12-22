import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import Combobox from '@shared/components/ui/combobox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { Switch } from '@shared/components/ui/switch';
import SearchableSelect from '@transbordo/components/cadastro/SearchableSelect';
import { useChemflowClientes } from '@transbordo/hooks/useChemflowCatalogs';
import { fmtNumber, fmtMass, getIntlLocale } from '@/i18n/formatters';
import { calcPackagingQty } from '@industrializacao/lib/stockUtils';
import { computeTankCurrentVolume, getTankConference, parseLocaleNumber, round3, } from '@industrializacao/lib/mpStockForm';
function formatVolumeInput(value, language) {
    if (value == null || value === '')
        return '';
    const n = typeof value === 'number' ? value : parseLocaleNumber(value);
    if (n == null)
        return '';
    return n.toLocaleString(getIntlLocale(language), {
        maximumFractionDigits: 3,
        useGrouping: false,
    });
}
/** Mantém a vírgula (ou o ponto) enquanto o usuário digita, com até 3 casas. */
function sanitizeVolumeDraft(raw) {
    const cleaned = String(raw).replace(/[^\d.,]/g, '');
    if (!cleaned)
        return '';
    const commaAt = cleaned.indexOf(',');
    if (commaAt !== -1) {
        const intPart = cleaned.slice(0, commaAt).replace(/[.,]/g, '');
        const decPart = cleaned.slice(commaAt + 1).replace(/[.,]/g, '').slice(0, 3);
        return `${intPart},${decPart}`;
    }
    const dotAt = cleaned.indexOf('.');
    if (dotAt !== -1) {
        const intPart = cleaned.slice(0, dotAt).replace(/\./g, '');
        const decPart = cleaned.slice(dotAt + 1).replace(/\./g, '').slice(0, 3);
        return `${intPart}.${decPart}`;
    }
    return cleaned;
}
function DensityInput({ value, onValueChange, ariaLabel }) {
    const [text, setText] = useState(() => value == null || value === '' ? '' : String(value).replace('.', ','));
    const [focused, setFocused] = useState(false);
    useEffect(() => {
        if (!focused)
            setText(value == null || value === '' ? '' : String(value).replace('.', ','));
    }, [value, focused]);
    return (_jsxs("div", { className: "relative", children: [_jsx(Input, { type: "text", inputMode: "decimal", autoComplete: "off", value: text, "aria-label": ariaLabel, className: "pr-14 text-blue-700 font-semibold tabular-nums", placeholder: "0,000", onFocus: () => setFocused(true), onBlur: () => {
                    setFocused(false);
                    const parsed = parseLocaleNumber(text);
                    if (parsed == null) {
                        onValueChange('');
                        setText('');
                        return;
                    }
                    onValueChange(parsed);
                    setText(String(parsed).replace('.', ','));
                }, onChange: (e) => {
                    const next = e.target.value.replace(/[^\d.,]/g, '');
                    setText(next);
                    if (!next || next === ',' || next === '.') {
                        onValueChange('');
                        return;
                    }
                    const parsed = parseLocaleNumber(next);
                    onValueChange(parsed == null ? '' : parsed);
                } }), _jsx("span", { className: "pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground", children: "g/mL" })] }));
}
function TankVolumeInput({ value, onValueChange, ariaLabel }) {
    const { i18n } = useTranslation();
    const [text, setText] = useState(() => formatVolumeInput(value, i18n.language));
    const [focused, setFocused] = useState(false);
    useEffect(() => {
        if (!focused)
            setText(formatVolumeInput(value, i18n.language));
    }, [value, focused, i18n.language]);
    return (_jsx(Input, { type: "text", inputMode: "decimal", autoComplete: "off", value: text, "aria-label": ariaLabel, className: "text-right tabular-nums", placeholder: (0).toLocaleString(getIntlLocale(i18n.language), {
            minimumFractionDigits: 3,
            maximumFractionDigits: 3,
            useGrouping: false,
        }), onFocus: () => setFocused(true), onBlur: () => {
            setFocused(false);
            setText(formatVolumeInput(value, i18n.language));
        }, onChange: (e) => {
            const next = sanitizeVolumeDraft(e.target.value);
            setText(next);
            if (!next || next === ',' || next === '.') {
                onValueChange('');
                return;
            }
            const parsed = parseLocaleNumber(next);
            onValueChange(parsed == null ? '' : round3(parsed));
        } }));
}
function SummaryItem({ label, value }) {
    return (_jsxs("span", { className: "text-sm text-foreground/80 min-w-0 truncate", children: [_jsxs("span", { className: "text-muted-foreground", children: [label, ":"] }), ' ', _jsx("span", { title: value && value !== '—' ? String(value) : undefined, children: value || '—' })] }));
}
function MpEntryFormFields({ form, onChange, mpOptions, tanks, stockItems, containers, editingId, pendingItems, isEditing, }) {
    const { t } = useTranslation();
    const { data: clientesCatalog = [] } = useChemflowClientes();
    const clientTanks = useMemo(() => {
        const client = (form.client || '').trim();
        if (!client)
            return [];
        return (tanks || []).filter((tank) => (tank.client || '').trim() === client);
    }, [tanks, form.client]);
    const { conferenceUnit, initialStockQty, tankConferenceTotal, tankConferenceDiff, tankConferenceStatus, } = getTankConference(form);
    const stockForPackaging = isEditing
        ? (parseFloat(form.current_stock) || 0)
        : (parseFloat(form.initial_stock) || 0);
    const applyDensity = (nextDensity) => {
        onChange({
            ...form,
            density: nextDensity,
            tank_entries: (form.tank_entries || []).map((entry) => {
                const vol = parseLocaleNumber(entry.volume) || 0;
                return {
                    ...entry,
                    mass: round3((parseLocaleNumber(nextDensity) || 0) * vol),
                };
            }),
        });
    };
    const handleMPSelect = (selected) => {
        if (!selected)
            return;
        const nextClient = selected.client || form.client;
        const nextDensity = selected.density || form.density;
        const clientChanged = (nextClient || '').trim() !== (form.client || '').trim();
        onChange({
            ...form,
            mp_name: selected.mp_name || form.mp_name,
            mp_code: selected.mp_code || form.mp_code,
            client: nextClient,
            density: nextDensity,
            tank_entries: (form.tank_entries || []).map((entry) => {
                const vol = parseLocaleNumber(entry.volume) || 0;
                return {
                    ...entry,
                    tank_name: clientChanged ? '' : entry.tank_name,
                    mass: round3((parseLocaleNumber(nextDensity) || 0) * vol),
                };
            }),
        });
    };
    const addTankEntry = () => onChange({ ...form, tank_entries: [...(form.tank_entries || []), { tank_name: '', volume: '', mass: 0 }] });
    const updateTankEntry = (idx, patch) => onChange({
        ...form,
        tank_entries: (form.tank_entries || []).map((e, i) => (i === idx ? { ...e, ...patch } : e)),
    });
    const removeTankEntry = (idx) => onChange({ ...form, tank_entries: (form.tank_entries || []).filter((_, i) => i !== idx) });
    return (_jsxs("div", { className: "grid gap-4", children: [_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground", children: [t('rawMaterialStock.form.entryDate'), " *"] }), _jsx(Input, { type: "date", value: form.entry_date, onChange: (e) => onChange({ ...form, entry_date: e.target.value }) })] }), _jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground", children: [t('rawMaterialStock.form.rawMaterial'), " * ", _jsx("span", { className: "text-muted-foreground/60", children: t('rawMaterialStock.form.selectOrType') })] }), _jsx(Combobox, { value: form.mp_name, onValueChange: (v) => onChange({ ...form, mp_name: v }), options: mpOptions, placeholder: t('rawMaterialStock.form.mpPlaceholder'), onSelect: handleMPSelect })] }), _jsxs("div", { className: "grid grid-cols-2 gap-3", children: [_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('rawMaterialStock.form.code') }), _jsx(Input, { value: form.mp_code, onChange: (e) => onChange({ ...form, mp_code: e.target.value }), placeholder: t('rawMaterialStock.form.autoFill') })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('rawMaterialStock.form.name') }), _jsx(Input, { value: form.mp_name, onChange: (e) => onChange({ ...form, mp_name: e.target.value }), placeholder: t('rawMaterialStock.form.autoFill') })] })] }), _jsxs("div", { className: "grid grid-cols-2 gap-3", children: [_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('rawMaterialStock.form.client') }), _jsx(SearchableSelect, { value: form.client || '', options: clientesCatalog, getOptionLabel: (c) => c.nome, getOptionValue: (c) => c.id, onChange: (label) => {
                                    onChange({
                                        ...form,
                                        client: label,
                                        tank_entries: (form.tank_entries || []).map((entry) => ({ ...entry, tank_name: '' })),
                                    });
                                }, placeholder: t('rawMaterialStock.form.autoFill') })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('rawMaterialStock.form.lot') }), _jsx(Input, { value: form.lot, onChange: (e) => onChange({ ...form, lot: e.target.value }) })] })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('rawMaterialStock.form.invoice') }), _jsx(Input, { value: form.nota_fiscal || '', onChange: (e) => onChange({ ...form, nota_fiscal: e.target.value }), placeholder: t('rawMaterialStock.form.invoicePlaceholder') })] }), _jsxs("div", { className: "grid grid-cols-2 gap-3", children: [_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('rawMaterialStock.form.supplier') }), _jsx(Input, { value: form.supplier, onChange: (e) => onChange({ ...form, supplier: e.target.value }) })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('rawMaterialStock.form.unitPrice') }), _jsx(Input, { type: "number", step: "0.0001", value: form.unit_price, onChange: (e) => onChange({ ...form, unit_price: e.target.value }) })] })] }), _jsxs("div", { className: "grid grid-cols-2 gap-3", children: [_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('rawMaterialStock.form.manufactureDate') }), _jsx(Input, { type: "date", value: form.manufacture_date, onChange: (e) => onChange({ ...form, manufacture_date: e.target.value }) })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('rawMaterialStock.form.expiryDate') }), _jsx(Input, { type: "date", value: form.expiry_date, onChange: (e) => onChange({ ...form, expiry_date: e.target.value }) })] })] }), _jsxs("div", { className: `grid gap-3 ${isEditing ? 'grid-cols-3' : 'grid-cols-2'}`, children: [_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground", children: [t('rawMaterialStock.form.initialStock'), " *"] }), _jsx(Input, { type: "number", value: form.initial_stock, onChange: (e) => onChange({ ...form, initial_stock: e.target.value }) })] }), isEditing && (_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('rawMaterialStock.form.currentBalance') }), _jsx(Input, { type: "number", value: form.current_stock, onChange: (e) => onChange({ ...form, current_stock: e.target.value }) })] })), _jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground", children: [t('rawMaterialStock.form.unit'), " *"] }), _jsxs(Select, { value: form.unit, onValueChange: (v) => onChange({ ...form, unit: v }), children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, {}) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "kg", children: t('common.units.kg') }), _jsx(SelectItem, { value: "L", children: t('common.units.L') }), _jsx(SelectItem, { value: "gal", children: "gal" }), _jsx(SelectItem, { value: "lb", children: "lb" })] })] })] })] }), (_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground", children: [t('rawMaterialStock.form.density'), ['l', 'gal'].includes(String(form.unit || '').toLowerCase()) ? ' *' : ''] }), _jsx(DensityInput, { value: form.density, ariaLabel: t('rawMaterialStock.form.density'), onValueChange: applyDensity }), _jsx("p", { className: "text-[11px] text-muted-foreground mt-1.5 leading-snug", children: t('rawMaterialStock.form.densityHint') })] })), _jsxs("div", { className: "border-t pt-3 mt-1", children: [_jsx("p", { className: "text-xs font-semibold text-muted-foreground mb-2", children: t('rawMaterialStock.form.packaging') }), _jsxs("div", { className: "grid grid-cols-3 gap-3", children: [_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('rawMaterialStock.form.packagingType') }), _jsxs(Select, { value: form.packaging_type || '', onValueChange: (v) => onChange({ ...form, packaging_type: v }), children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, { placeholder: t('rawMaterialStock.form.selectOption') }) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "One Way (IBC)", children: t('rawMaterialStock.packagingTypes.oneWayIbc') }), _jsx(SelectItem, { value: "Bombona", children: t('rawMaterialStock.packagingTypes.canister') }), _jsx(SelectItem, { value: "Tambor", children: t('rawMaterialStock.packagingTypes.drum') }), _jsx(SelectItem, { value: "Sacaria", children: t('rawMaterialStock.packagingTypes.bag') }), _jsx(SelectItem, { value: "Contentor", children: t('rawMaterialStock.packagingTypes.container') }), _jsx(SelectItem, { value: "Tankagem", children: t('rawMaterialStock.packagingTypes.tankage') })] })] })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('rawMaterialStock.form.capacity') }), _jsx(Input, { type: "number", step: "0.001", value: form.packaging_capacity || '', onChange: (e) => onChange({ ...form, packaging_capacity: e.target.value }), placeholder: t('rawMaterialStock.form.capacityPlaceholder') })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('rawMaterialStock.form.packagingQty') }), _jsx(Input, { value: calcPackagingQty(stockForPackaging, form.packaging_capacity), readOnly: true, className: "bg-muted/50 font-semibold" })] })] })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('rawMaterialStock.form.observations') }), _jsx("textarea", { className: "w-full border rounded-md px-3 py-2 text-sm", rows: 2, value: form.observations || '', onChange: (e) => onChange({ ...form, observations: e.target.value }), placeholder: t('rawMaterialStock.form.notesPlaceholder') })] }), _jsxs("div", { className: "flex items-center justify-between gap-3 p-4 border rounded-lg bg-muted/30", children: [_jsxs("div", { children: [_jsx("p", { className: "text-sm font-medium", children: t('rawMaterialStock.form.tankStorage') }), _jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: t('rawMaterialStock.form.tankStorageHint') })] }), _jsx(Switch, { checked: form.tank_storage || false, onCheckedChange: (checked) => onChange({
                            ...form,
                            tank_storage: checked,
                            tank_entries: checked
                                ? (form.tank_entries && form.tank_entries.length > 0 ? form.tank_entries : [{ tank_name: '', volume: '', mass: 0 }])
                                : [],
                        }) })] }), form.tank_storage && (_jsxs("div", { className: "p-3 bg-blue-50 dark:bg-blue-950/30 rounded-lg border border-blue-100 dark:border-blue-900 space-y-3", children: [(form.tank_entries || []).map((entry, idx) => {
                        const currentVolume = computeTankCurrentVolume(entry.tank_name, stockItems, containers, editingId, pendingItems, form.mp_name);
                        const entryVolume = parseLocaleNumber(entry.volume) || 0;
                        const finalVolume = currentVolume + entryVolume;
                        return (_jsxs("div", { className: "grid grid-cols-2 gap-3 pb-3 border-b border-blue-100 dark:border-blue-900 last:border-0 last:pb-0", children: [_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground", children: [t('rawMaterialStock.form.tank'), " *"] }), _jsxs(Select, { value: entry.tank_name || '', onValueChange: (v) => updateTankEntry(idx, { tank_name: v }), disabled: !form.client, children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, { placeholder: form.client ? t('rawMaterialStock.form.selectTank') : t('rawMaterialStock.form.selectClientFirst') }) }), _jsx(SelectContent, { children: clientTanks.length === 0 ? (_jsx(SelectItem, { value: "__none", disabled: true, children: form.client
                                                            ? t('rawMaterialStock.form.noTanksForClient')
                                                            : t('rawMaterialStock.form.selectClientFirst') })) : (clientTanks.map((tank) => (_jsx(SelectItem, { value: tank.name, children: tank.name }, tank.id)))) })] })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('rawMaterialStock.form.volume') }), _jsx(TankVolumeInput, { value: entry.volume, ariaLabel: t('rawMaterialStock.form.volume'), onValueChange: (vol) => {
                                                const mass = round3((parseLocaleNumber(form.density) || 0) * (parseLocaleNumber(vol) || 0));
                                                updateTankEntry(idx, { volume: vol, mass });
                                            } }), entry.tank_name && (_jsxs("p", { className: "text-[11px] text-muted-foreground mt-1.5 leading-snug", children: [t('rawMaterialStock.form.tankCurrentVolume'), ":", ' ', _jsxs("span", { className: "font-semibold text-foreground", children: [fmtNumber(currentVolume), " L"] }), ' → ', t('rawMaterialStock.form.tankFinalVolume'), ":", ' ', _jsxs("span", { className: "font-semibold text-blue-700 dark:text-blue-400", children: [fmtNumber(finalVolume), " L"] })] }))] }), _jsxs("div", { className: "col-span-2 flex items-center justify-between text-xs", children: [_jsx("span", { className: "text-muted-foreground", children: t('rawMaterialStock.form.massCalc', {
                                                mass: fmtMass(entry.mass || 0),
                                                density: form.density || 0,
                                                volume: fmtNumber(parseLocaleNumber(entry.volume) || 0),
                                            }) }), _jsx("button", { type: "button", onClick: () => removeTankEntry(idx), className: "text-red-500 hover:text-red-700 font-medium", children: t('buttons.remove') })] })] }, idx));
                    }), _jsxs("div", { className: `rounded-md border px-3 py-2 text-xs ${tankConferenceStatus === 'match'
                            ? 'border-green-200 bg-green-50 text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-300'
                            : tankConferenceStatus === 'over'
                                ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'
                                : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300'}`, children: [_jsx("p", { className: "font-semibold mb-0.5", children: t('rawMaterialStock.form.tankConference') }), _jsx("p", { children: t('rawMaterialStock.form.tankConferenceSummary', {
                                    allocated: fmtNumber(tankConferenceTotal),
                                    initialStock: fmtNumber(initialStockQty),
                                    unit: conferenceUnit,
                                }) }), _jsx("p", { className: "mt-0.5", children: tankConferenceStatus === 'match'
                                    ? t('rawMaterialStock.form.tankConferenceMatch')
                                    : tankConferenceStatus === 'over'
                                        ? t('rawMaterialStock.form.tankConferenceOver', {
                                            diff: fmtNumber(Math.abs(tankConferenceDiff)),
                                            unit: conferenceUnit,
                                        })
                                        : t('rawMaterialStock.form.tankConferenceUnder', {
                                            diff: fmtNumber(Math.abs(tankConferenceDiff)),
                                            unit: conferenceUnit,
                                        }) })] }), _jsxs(Button, { variant: "outline", size: "sm", onClick: addTankEntry, className: "w-full border-blue-200 text-blue-600 hover:bg-blue-50 dark:border-blue-800 dark:text-blue-400 dark:hover:bg-blue-950/40", children: [_jsx(Plus, { className: "w-4 h-4 mr-1" }), " ", t('rawMaterialStock.form.addTank')] })] }))] }));
}
export default function MpEntryCard({ form, index = 0, collapsed = false, showChrome = false, canRemove = false, onChange, onToggleCollapse, onRemove, mpOptions, tanks, stockItems, containers, editingId, pendingItems, isEditing = false, }) {
    const { t } = useTranslation();
    const fields = (_jsx(MpEntryFormFields, { form: form, onChange: onChange, mpOptions: mpOptions, tanks: tanks, stockItems: stockItems, containers: containers, editingId: editingId, pendingItems: pendingItems, isEditing: isEditing }));
    if (!showChrome)
        return fields;
    const mpDisplay = [form.mp_code, form.mp_name].filter(Boolean).join(' — ');
    const qtyDisplay = form.initial_stock !== '' && form.initial_stock != null
        ? `${fmtNumber(form.initial_stock)} ${form.unit || ''}`.trim()
        : '';
    if (collapsed) {
        return (_jsx("div", { className: "rounded-lg border border-border bg-muted/40 px-4 py-3", children: _jsxs("div", { className: "flex items-start justify-between gap-3", children: [_jsxs("div", { className: "min-w-0 flex-1 space-y-2", children: [_jsx("span", { className: "inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-primary/10 text-primary", children: t('rawMaterialStock.form.mpBlock', { index: index + 1 }) }), _jsxs("div", { className: "flex flex-wrap items-center gap-x-4 gap-y-1", children: [_jsx(SummaryItem, { label: t('rawMaterialStock.form.rawMaterial'), value: mpDisplay }), _jsx(SummaryItem, { label: t('rawMaterialStock.form.invoiceShort'), value: form.nota_fiscal }), _jsx(SummaryItem, { label: t('rawMaterialStock.form.lot'), value: form.lot }), _jsx(SummaryItem, { label: t('common.quantity'), value: qtyDisplay })] })] }), _jsxs("div", { className: "flex items-center gap-1 shrink-0", children: [onToggleCollapse && (_jsx("button", { type: "button", onClick: onToggleCollapse, className: "text-muted-foreground hover:text-foreground transition-colors p-1", title: t('rawMaterialStock.form.expandMp'), "aria-label": t('rawMaterialStock.form.expandMp'), children: _jsx(ChevronDown, { className: "w-4 h-4" }) })), canRemove && (_jsx("button", { type: "button", onClick: onRemove, className: "text-red-400 hover:text-red-600 transition-colors p-1", title: t('rawMaterialStock.form.removeMp'), "aria-label": t('rawMaterialStock.form.removeMp'), children: _jsx(Trash2, { className: "w-4 h-4" }) }))] })] }) }));
    }
    return (_jsxs("div", { className: "p-4 rounded-lg border border-border bg-muted/40 space-y-4", children: [_jsxs("div", { className: "flex items-center justify-between gap-3", children: [_jsx("span", { className: "inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-primary/10 text-primary", children: t('rawMaterialStock.form.mpBlock', { index: index + 1 }) }), _jsxs("div", { className: "flex items-center gap-1 shrink-0", children: [onToggleCollapse && (_jsx("button", { type: "button", onClick: onToggleCollapse, className: "text-muted-foreground hover:text-foreground transition-colors p-1", title: t('rawMaterialStock.form.collapseMp'), "aria-label": t('rawMaterialStock.form.collapseMp'), children: _jsx(ChevronUp, { className: "w-4 h-4" }) })), canRemove && (_jsx("button", { type: "button", onClick: onRemove, className: "text-red-400 hover:text-red-600 transition-colors p-1", title: t('rawMaterialStock.form.removeMp'), "aria-label": t('rawMaterialStock.form.removeMp'), children: _jsx(Trash2, { className: "w-4 h-4" }) }))] })] }), fields] }));
}
