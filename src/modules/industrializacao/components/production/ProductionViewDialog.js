import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, QrCode, ArrowUpRight, Pencil, Loader2, Truck } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { Checkbox } from '@shared/components/ui/checkbox';
import { Input } from '@shared/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { fmtDateTime, fmtNumber, fmtVolume, fmtMass, fmtCurrency } from '@/i18n/formatters';
import { translateProductionStatus } from '@/i18n/domainMaps';
import { parseArr, stockUnitOf, stockDensityOf, fiscalQtyOf, operationalKgOf, liveLotOf, isTransferDestinationContainer, containerLiveNetWeight, resolveProductDensity, convertToKg, convertFromKg, round3, formatContainerPackagingForProduction, } from '@industrializacao/lib/productionViewUtils';
import FractionalBadge from '@industrializacao/components/production/FractionalBadge';
import { isComplementPending } from '@industrializacao/lib/fractionalSupply';
import { packagingRowsForProduction, originShareKey } from '@industrializacao/lib/containerOrigins';
import { useSubmitGuard } from '@industrializacao/hooks/useSubmitGuard';
import { base44 } from '@industrializacao/api/base44Client';
import { invalidate } from '@industrializacao/lib/queryCache';
const StatusBadge = ({ status }) => {
    const c = {
        'Aguardando Início': 'bg-muted text-foreground',
        'Em Produção': 'bg-blue-100 text-blue-700',
        'Qualidade': 'bg-amber-100 text-amber-700',
        'Envase': 'bg-purple-100 text-purple-700',
        'Finalizado': 'bg-green-100 text-green-700',
        'Cancelado': 'bg-red-100 text-red-700',
    };
    return _jsx("span", { className: `text-xs font-semibold px-2.5 py-0.5 rounded-full ${c[status] || 'bg-muted'}`, children: translateProductionStatus(status) });
};
export default function ProductionViewDialog({ production, containers = [], origins = [], packagingRows: packagingRowsProp, stocks = [], recipes = [], transfers = [], productions = [], open, onOpenChange, simplified = false, canEditMp = false, savingMp = false, onSaveMp, onGeneratePdf, onGenerateTanksPdf, onShowQr, 
/** Chamado quando o dialog hidrata a OP completa (ex.: lista sem raw_materials_used). */
onProductionHydrated, }) {
    const { t, i18n } = useTranslation();
    const fmt = (n) => fmtNumber(n, { minimumFractionDigits: 0 }, i18n.language);
    const fmtGross = (n) => fmtNumber(n, { minimumFractionDigits: 0, maximumFractionDigits: 0 }, i18n.language);
    const fmtMoney = (n) => fmtCurrency(n, 'BRL', i18n.language);
    const [selectedIds, setSelectedIds] = useState(() => new Set());
    const [editingMp, setEditingMp] = useState(false);
    const [draftMps, setDraftMps] = useState([]);
    const [detail, setDetail] = useState(production || null);
    const [loadingDetail, setLoadingDetail] = useState(false);
    const { busy: submitBusy, run: runSubmit } = useSubmitGuard();
    const onHydratedRef = useRef(onProductionHydrated);
    onHydratedRef.current = onProductionHydrated;
    const hydrateAttemptedRef = useRef('');
    // Preferir detalhe hidratado (com MPs) sobre o registro projetado da lista.
    const viewProduction = detail?.id === production?.id ? (detail || production) : production;
    const unitOf = (mp) => stockUnitOf(mp, stocks);
    const lotOf = (mp) => liveLotOf(mp, stocks);
    const densityOf = (mp) => stockDensityOf(mp, stocks);
    const fiscalOf = (mp) => (editingMp ? (mp.qty_fiscal || 0) : fiscalQtyOf(mp, stocks));
    const operationalOf = (mp) => (editingMp ? (mp.qty_operational || 0) : operationalKgOf(mp, stocks));
    // Preferir prop explícita do parent (mesmo vazia) para não misturar com cálculo local
    // enquanto o parent ainda não limpou embalagens da OP anterior.
    const packagingRows = packagingRowsProp != null
        ? packagingRowsProp
        : packagingRowsForProduction(containers, origins, viewProduction);
    const rawMaterials = editingMp ? draftMps : parseArr(viewProduction?.raw_materials_used);
    const canShowEditMp = !simplified
        && canEditMp
        && !!onSaveMp
        && viewProduction
        && viewProduction.status !== 'Cancelado'
        && parseArr(viewProduction.raw_materials_used).length > 0;
    useEffect(() => {
        if (!production) {
            setDetail(null);
            return;
        }
        setDetail((prev) => {
            if (!prev || prev.id !== production.id)
                return production;
            const incomingMps = parseArr(production.raw_materials_used);
            const prevMps = parseArr(prev.raw_materials_used);
            // Não descartar MPs já hidratadas quando a lista reenvia o registro projetado.
            if (incomingMps.length === 0 && prevMps.length > 0) {
                return { ...production, raw_materials_used: prev.raw_materials_used };
            }
            return {
                ...prev,
                ...production,
                raw_materials_used: incomingMps.length > 0 ? production.raw_materials_used : prev.raw_materials_used,
            };
        });
    }, [production]);
    useEffect(() => {
        if (!open) {
            setSelectedIds(new Set());
            setEditingMp(false);
            setDraftMps([]);
            setLoadingDetail(false);
            hydrateAttemptedRef.current = '';
            return;
        }
        if (!production?.id)
            return;
        if (parseArr(production.raw_materials_used).length > 0)
            return;
        if (hydrateAttemptedRef.current === production.id)
            return;
        hydrateAttemptedRef.current = production.id;
        let cancelled = false;
        setLoadingDetail(true);
        invalidate('Production');
        base44.entities.Production.get(production.id)
            .then((full) => {
            if (cancelled || !full)
                return;
            setDetail(full);
            onHydratedRef.current?.(full);
        })
            .catch(() => {
            /* mantém o registro parcial da lista */
        })
            .finally(() => {
            if (!cancelled)
                setLoadingDetail(false);
        });
        return () => { cancelled = true; };
    }, [open, production?.id, production?.raw_materials_used]);
    const startEditMp = () => {
        setDraftMps(parseArr(viewProduction.raw_materials_used).map((m) => ({
            ...m,
            qty_fiscal: fiscalQtyOf(m, stocks),
            qty_operational: operationalKgOf(m, stocks),
        })));
        setEditingMp(true);
    };
    const cancelEditMp = () => {
        setEditingMp(false);
        setDraftMps([]);
    };
    const handleQtyFiscalChange = (index, rawVal) => {
        const val = Math.max(0, parseFloat(rawVal) || 0);
        setDraftMps((prev) => {
            const next = [...prev];
            const mp = { ...next[index] };
            const unit = unitOf(mp);
            const dens = densityOf(mp);
            mp.qty_fiscal = round3(val);
            mp.qty_operational = round3(convertToKg(val, unit, dens));
            next[index] = mp;
            return next;
        });
    };
    const handleQtyOperationalChange = (index, rawVal) => {
        const val = Math.max(0, parseFloat(rawVal) || 0);
        setDraftMps((prev) => {
            const next = [...prev];
            const mp = { ...next[index] };
            const unit = unitOf(mp);
            const dens = densityOf(mp);
            mp.qty_operational = round3(val);
            mp.qty_fiscal = round3(convertFromKg(val, unit, dens));
            next[index] = mp;
            return next;
        });
    };
    /** Available stock lots for a MP row (excludes lots already used by sibling rows). */
    const availableStocksForRow = (mp, index) => {
        const usedByOthers = new Set(draftMps
            .filter((row, j) => j !== index && row.mp_code === mp.mp_code)
            .map((row) => row.stock_id)
            .filter(Boolean));
        return stocks.filter((s) => {
            if (s.mp_code !== mp.mp_code)
                return false;
            if (s.id === mp.stock_id)
                return true;
            if (usedByOthers.has(s.id))
                return false;
            return (s.current_stock || 0) > 0;
        });
    };
    const handleLotChange = (index, stockId) => {
        const stock = stocks.find((s) => s.id === stockId);
        if (!stock)
            return;
        setDraftMps((prev) => {
            const next = [...prev];
            const mp = { ...next[index] };
            const opKg = parseFloat(mp.qty_operational) || 0;
            const unit = stock.unit || 'kg';
            const dens = stock.density || 1;
            // Keep operational mass; recalculate fiscal for the new stock unit/density
            mp.stock_id = stockId;
            mp.lot = stock.lot || '';
            mp.qty_operational = round3(opKg);
            mp.qty_fiscal = round3(convertFromKg(opKg, unit, dens));
            next[index] = mp;
            return next;
        });
    };
    const handleSaveMp = () => runSubmit(async () => {
        if (!onSaveMp)
            return;
        try {
            await onSaveMp(draftMps);
            setEditingMp(false);
            setDraftMps([]);
        }
        catch (_err) {
            // Parent already toasted; keep edit mode so the user can adjust
        }
    });
    const toggleSelect = (key) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(key))
                next.delete(key);
            else
                next.add(key);
            return next;
        });
    };
    const selectedRows = packagingRows.filter((row) => selectedIds.has(originShareKey(row)));
    const hasSelection = selectedRows.length > 0;
    const allSelected = packagingRows.length > 0 && selectedRows.length === packagingRows.length;
    const selectAllPackaging = () => {
        if (allSelected) {
            setSelectedIds(new Set());
            return;
        }
        setSelectedIds(new Set(packagingRows.map((row) => originShareKey(row))));
    };
    const handleGenerateTanksPdf = () => {
        if (!hasSelection || !onGenerateTanksPdf)
            return;
        onGenerateTanksPdf(selectedRows);
    };
    const handleGenerateOpFiscalPdf = () => {
        if (!onGenerateTanksPdf)
            return;
        onGenerateTanksPdf([]);
    };
    const rowLiveNet = (row) => {
        const dens = resolveProductDensity(viewProduction, row.container, recipes);
        const vol = parseFloat(row.volume) || 0;
        if (vol <= 0)
            return 0;
        if (dens)
            return Math.round(vol * dens);
        // Fallback: scale container net
        const cVol = parseFloat(row.container?.volume) || 0;
        const cNet = containerLiveNetWeight(row.container, viewProduction, recipes);
        if (cVol > 0)
            return Math.round(cNet * (vol / cVol));
        return Math.round(parseFloat(row.container?.net_weight) || 0);
    };
    const rowLiveGross = (row) => {
        const net = rowLiveNet(row);
        // Gross only includes tare once per physical container — for origin rows show net only + proportional tare of full container when single origin
        const originsOnSame = packagingRows.filter((r) => r.container?.id === row.container?.id);
        if (originsOnSame.length <= 1) {
            return Math.round(net + (parseFloat(row.container?.tare) || 0));
        }
        return net;
    };
    return (_jsx(Dialog, { open: open, onOpenChange: onOpenChange, children: _jsxs(DialogContent, { className: "max-w-3xl max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsxs(DialogTitle, { children: [viewProduction?.op_number, " \u00B7 ", viewProduction?.product] }) }), viewProduction && (_jsxs("div", { children: [_jsxs("div", { className: "grid grid-cols-3 gap-4 text-sm mb-4", children: [_jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.opNumber') }), _jsx("p", { className: "font-bold", style: { color: '#2575D1' }, children: viewProduction.op_number })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.lot') }), _jsx("p", { className: "font-medium", children: viewProduction.lot })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.list.finishDate') }), _jsx("p", { className: "font-medium", children: viewProduction.end_time ? fmtDateTime(viewProduction.end_time, undefined, i18n.language) : t('common.notAvailable') })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.product') }), _jsx("p", { className: "font-bold", children: viewProduction.product })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.client') }), _jsx("p", { className: "font-medium", children: viewProduction.client })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.volume') }), _jsx("p", { className: "font-medium", children: fmtVolume(viewProduction.volume, 'L', i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.mass') }), _jsx("p", { className: "font-bold", children: fmtMass(viewProduction.mass, 'kg', i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.list.revision') }), _jsx("p", { className: "font-medium", children: viewProduction.recipe_revision })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.list.clientOrder') }), _jsx("p", { className: "font-medium", children: viewProduction.client_order || t('common.notAvailable') })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.list.stage') }), isComplementPending(viewProduction) ? (_jsx(FractionalBadge, { production: viewProduction })) : (_jsx(StatusBadge, { status: viewProduction.status }))] }), !simplified && (_jsxs(_Fragment, { children: [_jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.fields.unitPrice') }), _jsx("p", { className: "font-bold", style: { color: '#2575D1' }, children: t('production.list.unitPricePerKg', { price: fmtCurrency(viewProduction.unit_price || 0, 'BRL', i18n.language) }) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.fields.totalValue') }), _jsx("p", { className: "font-bold", children: fmtMoney(viewProduction.total_value) })] })] })), viewProduction.fractional_supply && (_jsxs(_Fragment, { children: [_jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.fractional.volumeApontado') }), _jsx("p", { className: "font-medium", children: fmtVolume(viewProduction.volume_apontado ?? viewProduction.volume, 'L', i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.fractional.volumePendente') }), _jsx("p", { className: "font-medium", children: fmtVolume(viewProduction.volume_pendente ?? 0, 'L', i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.fractional.complementStatus') }), _jsx("p", { className: "font-medium", children: viewProduction.complement_status === 'Pendente' ? t('production.fractional.complementStatusPending') : t('production.fractional.complementStatusComplete') })] })] }))] }), _jsxs("div", { className: "flex items-center gap-3 mt-4 mb-2 flex-wrap", children: [_jsx("h4", { className: "text-sm font-semibold", children: t('production.list.rawMaterialsUsed') }), loadingDetail && (_jsxs("span", { className: "inline-flex items-center gap-1.5 text-xs text-muted-foreground", children: [_jsx(Loader2, { className: "w-3.5 h-3.5 animate-spin" }), t('common.loading', { defaultValue: 'Carregando…' })] })), canShowEditMp && (editingMp ? (_jsxs("div", { className: "flex items-center gap-2", children: [_jsx(Button, { type: "button", size: "sm", variant: "outline", onClick: cancelEditMp, disabled: savingMp || submitBusy, className: "h-7 text-xs", children: t('buttons.cancel') }), _jsx(Button, { type: "button", size: "sm", onClick: handleSaveMp, disabled: savingMp || submitBusy, className: "h-7 text-xs text-white hover:opacity-90", style: { background: '#2575D1' }, children: savingMp || submitBusy
                                                ? _jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-3.5 h-3.5 mr-1 animate-spin" }), " ", t('common.saving')] })
                                                : t('buttons.save') })] })) : (_jsxs(Button, { type: "button", size: "sm", variant: "outline", onClick: startEditMp, className: "h-7 text-xs gap-1.5", children: [_jsx(Pencil, { className: "w-3.5 h-3.5" }), t('production.actions.editMp')] })))] }), _jsxs("table", { className: `w-full text-sm border rounded-lg overflow-hidden ${!simplified && packagingRows.length === 0 ? 'mb-3' : 'mb-4'}`, children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-muted/50 text-xs font-semibold text-muted-foreground", children: [_jsx("th", { className: "px-3 py-2 text-left", children: t('common.code') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('production.list.mpShort') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('common.lot') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('production.checklist.qtyFiscal') }), _jsxs("th", { className: "px-3 py-2 text-right", children: [t('production.checklist.qtyOperational'), " (kg)"] })] }) }), _jsxs("tbody", { children: [rawMaterials.map((m, i) => {
                                            const unit = unitOf(m);
                                            const lotOptions = editingMp ? availableStocksForRow(m, i) : [];
                                            return (_jsxs("tr", { className: "border-t", children: [_jsx("td", { className: "px-3 py-2 font-mono text-xs", style: { color: '#2575D1' }, children: m.mp_code }), _jsx("td", { className: "px-3 py-2", children: m.mp_name }), _jsx("td", { className: "px-3 py-2", children: editingMp ? (_jsxs(Select, { value: m.stock_id || undefined, onValueChange: (v) => handleLotChange(i, v), disabled: savingMp, children: [_jsx(SelectTrigger, { className: "h-8 text-xs min-w-[10rem] max-w-[14rem]", children: _jsx(SelectValue, { placeholder: t('production.newProduction.selectLot') }) }), _jsx(SelectContent, { children: lotOptions.map((s) => (_jsx(SelectItem, { value: s.id, children: t('production.newProduction.lotOption', {
                                                                            id: s.entry_id || s.id,
                                                                            lot: s.lot || t('common.notAvailable'),
                                                                            balance: fmt(s.current_stock || 0),
                                                                            unit: s.unit || 'kg',
                                                                        }) }, s.id))) })] })) : (lotOf(m) || t('common.notAvailable')) }), _jsx("td", { className: "px-3 py-2 text-right", children: editingMp ? (_jsxs("div", { className: "inline-flex items-center justify-end gap-1", children: [_jsx(Input, { type: "number", step: "0.001", min: "0", value: m.qty_fiscal ?? '', onChange: (e) => handleQtyFiscalChange(i, e.target.value), disabled: savingMp, className: "h-8 w-[7.5rem] text-xs text-right" }), _jsx("span", { className: "text-xs text-muted-foreground min-w-[1.5rem]", children: unit })] })) : (_jsxs(_Fragment, { children: [fmt(fiscalOf(m)), " ", unit] })) }), _jsx("td", { className: "px-3 py-2 text-right font-medium", children: editingMp ? (_jsxs("div", { className: "inline-flex items-center justify-end gap-1", children: [_jsx(Input, { type: "number", step: "0.001", min: "0", value: m.qty_operational ?? '', onChange: (e) => handleQtyOperationalChange(i, e.target.value), disabled: savingMp, className: "h-8 w-[7.5rem] text-xs text-right" }), _jsx("span", { className: "text-xs text-muted-foreground", children: "kg" })] })) : (_jsxs(_Fragment, { children: [fmt(operationalOf(m)), " kg"] })) })] }, i));
                                        }), (() => {
                                            const mps = rawMaterials;
                                            const units = mps.map(unitOf);
                                            const sameUnit = units.length > 0 && units.every(u => u === units[0]);
                                            const tFiscal = mps.reduce((s, m) => s + (fiscalOf(m) || 0), 0);
                                            const tOp = mps.reduce((s, m) => s + (operationalOf(m) || 0), 0);
                                            return (_jsxs("tr", { className: "border-t bg-muted/50 font-bold", style: { color: '#2575D1' }, children: [_jsx("td", { colSpan: 3, className: "px-3 py-2", children: t('production.checklist.total').toUpperCase() }), _jsxs("td", { className: "px-3 py-2 text-right", children: [fmt(tFiscal), sameUnit ? ' ' + units[0] : ''] }), _jsxs("td", { className: "px-3 py-2 text-right", children: [fmt(tOp), " kg"] })] }));
                                        })()] })] }), !simplified && packagingRows.length === 0 && (_jsx("div", { className: "flex justify-end mb-4", children: _jsxs(Button, { size: "sm", onClick: handleGenerateOpFiscalPdf, className: "gap-2 text-white hover:opacity-90", style: { background: '#2575D1' }, children: [_jsx(FileText, { className: "w-4 h-4" }), " ", t('production.actions.generateTanksPdf')] }) })), viewProduction.fractional_supply && parseArr(viewProduction.supply_complements).length > 0 && (_jsxs("div", { className: "mt-4 mb-4", children: [_jsx("h4", { className: "text-sm font-semibold mb-3", children: t('production.fractional.historyTitle') }), _jsx("div", { className: "space-y-3", children: parseArr(viewProduction.supply_complements).map((entry, i) => (_jsxs("div", { className: "border rounded-lg p-3 text-sm", children: [_jsxs("div", { className: "flex items-center justify-between mb-2", children: [_jsx("span", { className: "font-semibold", children: entry.type === 'complement'
                                                            ? t('production.fractional.historyComplement')
                                                            : t('production.fractional.historyInitial') }), _jsx("span", { className: "text-xs text-muted-foreground", children: entry.date ? fmtDateTime(entry.date, undefined, i18n.language) : t('common.notAvailable') })] }), entry.user && _jsx("p", { className: "text-xs text-muted-foreground mb-2", children: entry.user }), _jsx("div", { className: "space-y-1", children: parseArr(entry.entries).map((e, j) => (_jsxs("div", { className: "flex items-center gap-2 text-xs bg-muted/30 rounded px-2 py-1", children: [_jsx("span", { className: "font-mono", style: { color: '#2575D1' }, children: e.mp_code }), _jsx("span", { children: e.mp_name }), _jsx("span", { className: "text-muted-foreground", children: e.lot }), _jsxs("span", { className: "ml-auto font-medium", children: [fmt(e.qty_operational), " kg"] })] }, j))) })] }, i))) })] })), packagingRows.length > 0 ? (_jsxs(_Fragment, { children: [_jsx("h4", { className: "text-sm font-semibold mb-2 mt-4", children: t('production.list.packagedContainers') }), _jsxs("table", { className: "w-full text-sm border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-muted/50 text-xs font-semibold text-muted-foreground", children: [!simplified && (_jsx("th", { className: "px-2 py-2 text-center w-10", children: _jsx("span", { className: "sr-only", children: t('production.list.selectPackaging') }) })), _jsx("th", { className: "px-3 py-2 text-left", children: t('production.list.packagingNumber') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('production.opNumber') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('common.type') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('production.packaging.volume') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('production.packaging.netWeight') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('production.packaging.grossWeight') })] }) }), _jsxs("tbody", { children: [packagingRows.map((row, i) => {
                                                    const c = row.container;
                                                    const seq = String(i + 1).padStart(2, '0');
                                                    const fromTransfer = isTransferDestinationContainer(c);
                                                    const liveNet = rowLiveNet(row);
                                                    const liveGross = rowLiveGross(row);
                                                    const key = originShareKey(row);
                                                    const isSelected = selectedIds.has(key);
                                                    const multiOrigin = packagingRows.filter((r) => r.container?.id === c?.id).length > 1;
                                                    return (_jsxs("tr", { className: `border-t ${isSelected ? 'bg-blue-50/40' : ''}`, children: [!simplified && (_jsx("td", { className: "px-2 py-2 text-center", children: _jsx(Checkbox, { checked: isSelected, onCheckedChange: () => toggleSelect(key), "aria-label": t('production.list.selectPackagingItem', { label: c?.container_number || seq }), className: "rounded-full" }) })), _jsx("td", { className: "px-3 py-2 font-medium", children: _jsxs("span", { className: "inline-flex items-center gap-1", children: [_jsxs("span", { className: "text-muted-foreground tabular-nums", children: [seq, "-"] }), formatContainerPackagingForProduction(c, viewProduction, origins) || c?.container_number || t('common.notAvailable'), (c?.status === 'Expedido' || Boolean(c?.departure_date)) && (_jsx(Truck, { className: "w-3.5 h-3.5 shrink-0 text-muted-foreground", "aria-label": t('containers.status.shipped'), title: t('containers.status.shipped') })), fromTransfer && (_jsx(ArrowUpRight, { className: "w-3.5 h-3.5 shrink-0", style: { color: '#4B0082' }, title: t('containers.vasilhames.transferDest') }))] }) }), _jsx("td", { className: "px-3 py-2 font-medium", style: { color: multiOrigin ? '#2575D1' : undefined }, children: row.op_number || c?.op_number || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2", children: c?.type || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-right", children: (parseFloat(row.volume) || 0) <= 0
                                                                    ? t('production.list.emptyContainer')
                                                                    : (_jsxs("span", { className: "inline-flex items-center justify-end gap-1", children: [_jsx(FractionalBadge, { production: viewProduction, container: c, transfers: transfers, variant: "container" }), fmt(row.volume)] })) }), _jsx("td", { className: "px-3 py-2 text-right", children: fmt(liveNet) }), _jsx("td", { className: "px-3 py-2 text-right", children: fmtGross(liveGross) })] }, key));
                                                }), _jsxs("tr", { className: "border-t bg-muted/50 font-bold", style: { color: '#2575D1' }, children: [_jsx("td", { colSpan: simplified ? 3 : 4, className: "px-3 py-2", children: t('production.checklist.total').toUpperCase() }), _jsxs("td", { className: "px-3 py-2 text-right", children: [fmt(packagingRows.reduce((s, r) => s + (parseFloat(r.volume) || 0), 0)), " L"] }), _jsxs("td", { className: "px-3 py-2 text-right", children: [fmt(packagingRows.reduce((s, r) => s + rowLiveNet(r), 0)), " kg"] }), _jsxs("td", { className: "px-3 py-2 text-right", children: [fmtGross(packagingRows.reduce((s, r) => s + rowLiveGross(r), 0)), " kg"] })] })] })] }), !simplified && (_jsxs("div", { className: "flex items-center justify-between gap-2 mt-3 flex-wrap", children: [_jsx(Button, { type: "button", size: "sm", onClick: selectAllPackaging, className: "shrink-0 text-white hover:opacity-90", style: { background: '#2575D1' }, children: allSelected
                                                ? t('production.list.deselectAllPackaging')
                                                : t('production.list.selectAllPackaging') }), _jsxs(Button, { size: "sm", onClick: handleGenerateTanksPdf, disabled: !hasSelection, className: "gap-2 shrink-0 text-white hover:opacity-90", style: { background: '#2575D1' }, children: [_jsx(FileText, { className: "w-4 h-4" }), " ", t('production.actions.generateTanksPdf')] })] }))] })) : (viewProduction.packaging_info || viewProduction.packaging_type) ? (_jsxs("div", { className: "mt-4", children: [_jsx("h4", { className: "text-sm font-semibold mb-2", children: t('production.list.suggestedPackaging') }), _jsx("p", { className: "text-sm bg-muted/50 rounded-lg px-3 py-2 font-medium", children: viewProduction.packaging_info || viewProduction.packaging_type })] })) : null] })), _jsxs("div", { className: simplified ? 'flex justify-end mt-4' : 'flex justify-between mt-4', children: [!simplified && (_jsxs("div", { className: "flex gap-2 flex-wrap", children: [_jsxs(Button, { variant: "outline", onClick: onGeneratePdf, className: "gap-2", children: [_jsx(FileText, { className: "w-4 h-4" }), " ", t('production.actions.generatePdf')] }), onGenerateTanksPdf && packagingRows.length > 0 && (_jsxs(Button, { variant: "outline", onClick: handleGenerateTanksPdf, disabled: !hasSelection, className: "gap-2", title: !hasSelection
                                        ? t('production.list.selectPackaging', {
                                            defaultValue: 'Selecione a(s) embalagem(ns) para gerar o relatório',
                                        })
                                        : undefined, children: [_jsx(FileText, { className: "w-4 h-4" }), " ", t('production.actions.generateTanksPdf')] })), viewProduction?.public_token && (_jsxs(Button, { variant: "outline", onClick: onShowQr, className: "gap-2", children: [_jsx(QrCode, { className: "w-4 h-4" }), " ", t('production.list.qrCode')] }))] })), _jsx(Button, { variant: "outline", onClick: () => onOpenChange(false), children: t('buttons.close') })] })] }) }));
}
