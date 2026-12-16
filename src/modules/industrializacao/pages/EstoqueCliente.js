import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useChemflowClientes } from '@transbordo/hooks/useChemflowCatalogs';
import { base44 } from '@industrializacao/api/base44Client';
import { useOutletContext } from 'react-router-dom';
import { Package, Box as BoxIcon, Cylinder, FileText, Search, FileSpreadsheet } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { canUseClientFilter, getUserClient } from '@industrializacao/lib/permissions';
import { generateClientStockPDF } from '@industrializacao/lib/pdfReports';
import { exportEstoqueClienteExcel } from '@industrializacao/lib/exportEstoqueClienteExcel';
import { useToast } from '@shared/components/ui/use-toast';
import { useRealtimeEntity } from '@industrializacao/hooks/useRealtimeEntity';
import { useRecipes } from '@industrializacao/hooks/useRecipes';
import { fmtDate, fmtNumber, fmtVolume, fmtMass, fmtPercent } from '@/i18n/formatters';
import { translateStockExpiryStatus, translateContainerStatus } from '@/i18n/domainMaps';
import { containerDisplayVolume, containerDisplayNetWeight, containerDisplayGrossWeight } from '@industrializacao/lib/fractionalSupply';
import moment from 'moment';
import { useDebouncedValue } from '@industrializacao/hooks/useDebouncedValue';
import { LIST_PROJECTIONS } from '@shared/lib/pagination';
import { listTankas, normalizeTankaRow, } from '@transbordo/lib/cadastroTankaCentral';
const parseArr = (val) => {
    if (!val)
        return [];
    if (Array.isArray(val))
        return val;
    try {
        const parsed = typeof val === 'string' ? JSON.parse(val) : val;
        return Array.isArray(parsed) ? parsed : [];
    }
    catch {
        return [];
    }
};
function SummaryCard({ title, count, icon: Icon, color }) {
    return (_jsxs("div", { className: "bg-card rounded-xl border border-border p-5 flex items-center gap-4", children: [_jsx("div", { className: "w-12 h-12 rounded-lg flex items-center justify-center shrink-0", style: { background: color }, children: _jsx(Icon, { className: "w-5 h-5 text-white" }) }), _jsxs("div", { children: [_jsx("p", { className: "text-xs font-semibold text-gray-500 uppercase tracking-wider", children: title }), _jsx("p", { className: "text-2xl font-bold", children: count })] })] }));
}
export default function EstoqueCliente() {
    const { t, i18n } = useTranslation();
    const { user } = useOutletContext();
    const { toast } = useToast();
    const externoClient = getUserClient(user);
    const showClientFilter = canUseClientFilter(user);
    const { data: stocks, loading } = useRealtimeEntity('RawMaterialStock', () => externoClient
        ? base44.entities.RawMaterialStock.filter({ client: externoClient }, '-created_date', 2000)
        : base44.entities.RawMaterialStock.list('-created_date', 2000), [externoClient]);
    const { data: containers } = useRealtimeEntity('Container', () => externoClient
        ? base44.entities.Container.filter({ client: externoClient }, '-created_date', 500)
        : base44.entities.Container.list('-created_date', 500), [externoClient]);
    const { data: productions } = useRealtimeEntity('Production', () => externoClient
        ? base44.entities.Production.filter({ client: externoClient }, '-created_date', 500, { select: LIST_PROJECTIONS.Production })
        : base44.entities.Production.list('-created_date', 500, {
            select: LIST_PROJECTIONS.Production,
        }), [externoClient]);
    const { data: recipes } = useRecipes('-updated_date', 500);
    const { data: tanks } = useRealtimeEntity('Tank', async () => {
        const rows = await listTankas(externoClient ? { clienteNome: externoClient } : {});
        return (rows || []).map(normalizeTankaRow);
    }, [externoClient]);
    const [selectedClient, setSelectedClient] = useState('all');
    const [generating, setGenerating] = useState(false);
    const [search, setSearch] = useState('');
    const debouncedSearch = useDebouncedValue(search);
    const fmt = (n) => fmtNumber(n, { minimumFractionDigits: 0 }, i18n.language);
    const effectiveClient = externoClient || (showClientFilter && selectedClient !== 'all' ? selectedClient : null);
    const { data: clientesCatalog = [] } = useChemflowClientes({ enabled: showClientFilter });
    const clientList = useMemo(() => {
        const allClients = new Set();
        clientesCatalog.forEach(c => { if (c?.nome?.trim())
            allClients.add(c.nome.trim()); });
        [...stocks, ...containers, ...tanks].forEach(i => { if (i.client)
            allClients.add(i.client); });
        return Array.from(allClients).sort((a, b) => a.localeCompare(b, i18n.language));
    }, [clientesCatalog, stocks, containers, tanks, i18n.language]);
    const filteredStocks = useMemo(() => {
        let result = stocks;
        if (effectiveClient)
            result = result.filter(s => s.client === effectiveClient);
        const q = debouncedSearch.toLowerCase();
        if (q)
            result = result.filter(s => [s.mp_name, s.mp_code, s.lot, s.supplier].some(v => (v || '').toLowerCase().includes(q)));
        const lotMap = {};
        const lotOrder = [];
        result.forEach(s => {
            const key = `${s.mp_code || s.mp_name}||${s.lot || 'Sem Lote'}`;
            if (!lotMap[key]) {
                lotMap[key] = { ...s, initial_stock: 0, current_stock: 0, _count: 0 };
                lotOrder.push(key);
            }
            lotMap[key].initial_stock += (s.initial_stock || 0);
            lotMap[key].current_stock += (s.current_stock || 0);
            lotMap[key]._count += 1;
        });
        return lotOrder.map(k => lotMap[k]).filter(s => (s.current_stock || 0) > 0);
    }, [stocks, effectiveClient, debouncedSearch]);
    const filteredContainers = useMemo(() => {
        let result = containers.filter(c => c.status === 'No Pátio');
        if (effectiveClient)
            result = result.filter(c => c.client === effectiveClient);
        const q = debouncedSearch.toLowerCase();
        if (q)
            result = result.filter(c => [c.container_number, c.barril_number, c.lot, c.product].some(v => (v || '').toLowerCase().includes(q)));
        return result;
    }, [containers, effectiveClient, debouncedSearch]);
    const tanksWithData = useMemo(() => {
        return tanks.map(tank => {
            let volume = 0;
            let latestLot = tank.lot || '';
            let latestDate = 0;
            const products = new Set();
            stocks.forEach(s => {
                if (!s.tank_storage)
                    return;
                const tankEntries = parseArr(s.tank_entries);
                if (tankEntries.length) {
                    tankEntries.forEach(te => {
                        if (te.tank_name === tank.name && te.volume) {
                            volume += te.volume;
                            if (s.mp_name)
                                products.add(s.mp_name);
                            const d = new Date(s.created_date || s.entry_date || 0).getTime();
                            if (d > latestDate) {
                                latestDate = d;
                                latestLot = s.lot || latestLot;
                            }
                        }
                    });
                }
                if (!tankEntries.length && s.tank_name === tank.name && s.tank_volume) {
                    volume += s.tank_volume;
                    if (s.mp_name)
                        products.add(s.mp_name);
                    const d = new Date(s.created_date || s.entry_date || 0).getTime();
                    if (d > latestDate) {
                        latestDate = d;
                        latestLot = s.lot || latestLot;
                    }
                }
            });
            containers.forEach(c => {
                const isTank = (c.type || '').toLowerCase().includes('tank');
                if (isTank && c.container_number === tank.name && c.volume) {
                    volume += c.volume;
                    if (c.product)
                        products.add(c.product);
                    const d = new Date(c.created_date || 0).getTime();
                    if (d > latestDate) {
                        latestDate = d;
                        latestLot = c.lot || latestLot;
                    }
                }
            });
            return { ...tank, current_volume: volume, computed_lot: latestLot, computed_products: Array.from(products) };
        });
    }, [tanks, stocks, containers]);
    const filteredTanks = useMemo(() => {
        let result = tanksWithData;
        if (effectiveClient)
            result = result.filter(t => t.client === effectiveClient);
        const q = debouncedSearch.toLowerCase();
        if (q)
            result = result.filter(t => [t.name, t.computed_lot, ...t.computed_products].some(v => (v || '').toLowerCase().includes(q)));
        return result;
    }, [tanksWithData, effectiveClient, debouncedSearch]);
    const getMPStatus = (item) => {
        if (!item.expiry_date)
            return null;
        if (moment(item.expiry_date).isBefore(moment()))
            return 'Vencido';
        return 'Válido';
    };
    const handlePDF = async () => {
        setGenerating(true);
        try {
            generateClientStockPDF({
                client: effectiveClient || t('clients.stock.allClientsLabel'),
                stocks: filteredStocks,
                containers: filteredContainers,
                tanks: filteredTanks,
            });
            toast({ title: t('clients.stock.reportSuccess') });
        }
        catch (e) {
            toast({ title: t('clients.stock.reportError'), variant: 'destructive' });
        }
        finally {
            setGenerating(false);
        }
    };
    const handleExcel = async () => {
        setGenerating(true);
        try {
            await exportEstoqueClienteExcel({
                client: effectiveClient || t('clients.stock.allClientsLabel'),
                stocks: filteredStocks,
                containers: filteredContainers,
                recipes,
                productions,
            });
            toast({ title: t('clients.stock.excelSuccess') });
        }
        catch (e) {
            toast({ title: t('clients.stock.excelError'), variant: 'destructive' });
        }
        finally {
            setGenerating(false);
        }
    };
    if (loading)
        return _jsx("div", { className: "flex items-center justify-center h-64", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-[#2575D1] rounded-full animate-spin" }) });
    return (_jsxs("div", { className: "h-full min-h-0 overflow-y-auto", children: [_jsxs("div", { className: "flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold", children: t('clients.stock.title') }), _jsx("p", { className: "text-sm text-muted-foreground", children: effectiveClient
                                    ? t('clients.stock.subtitleClient', { client: effectiveClient })
                                    : t('clients.stock.subtitleAll') })] }), _jsxs("div", { className: "flex flex-col sm:flex-row gap-3", children: [showClientFilter && (_jsx("div", { className: "w-full sm:w-56", children: _jsxs(Select, { value: selectedClient, onValueChange: setSelectedClient, children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, { placeholder: t('clients.screen.allClients') }) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "all", children: t('clients.screen.allClients') }), clientList.map(c => _jsx(SelectItem, { value: c, children: c }, c))] })] }) })), _jsxs(Button, { onClick: handlePDF, disabled: generating || (filteredStocks.length === 0 && filteredContainers.length === 0 && filteredTanks.length === 0), className: "flex items-center gap-2 whitespace-nowrap", style: { background: '#2575D1' }, children: [_jsx(FileText, { className: "w-4 h-4" }), generating ? t('clients.stock.generating') : t('clients.stock.generatePdf')] }), _jsxs(Button, { onClick: handleExcel, disabled: generating || (filteredStocks.length === 0 && filteredContainers.length === 0 && filteredTanks.length === 0), className: "flex items-center gap-2 whitespace-nowrap", style: { background: '#16a34a' }, children: [_jsx(FileSpreadsheet, { className: "w-4 h-4" }), generating ? t('clients.stock.generating') : t('clients.stock.exportExcel')] })] })] }), _jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6", children: [_jsx(SummaryCard, { title: t('clients.stock.rawMaterials'), count: filteredStocks.length, icon: Package, color: "#2563eb" }), _jsx(SummaryCard, { title: t('clients.stock.containers'), count: filteredContainers.length, icon: BoxIcon, color: "#f59e0b" }), _jsx(SummaryCard, { title: t('clients.stock.tankage'), count: filteredTanks.length, icon: Cylinder, color: "#7c3aed" })] }), _jsxs("div", { className: "mb-4 relative max-w-sm", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" }), _jsx(Input, { placeholder: t('clients.stock.searchAll'), value: search, onChange: e => setSearch(e.target.value), className: "pl-9" })] }), _jsxs("div", { className: "bg-card rounded-xl border border-border mb-6", children: [_jsxs("div", { className: "px-5 py-4 border-b border-border flex items-center gap-2", children: [_jsx(Package, { className: "w-4 h-4", style: { color: '#2575D1' } }), _jsx("h3", { className: "text-sm font-semibold", children: t('clients.screen.rawMaterialStock') }), _jsx("span", { className: "text-xs font-bold px-2 py-0.5 rounded-full bg-muted text-gray-600", children: filteredStocks.length })] }), filteredStocks.length === 0 ? (_jsx("div", { className: "p-8 text-center text-sm text-muted-foreground", children: t('clients.screen.noStock') })) : (_jsx("div", { className: "overflow-x-auto max-h-96 overflow-y-auto", children: _jsxs("table", { className: "w-full chemctrl-table", children: [_jsx("thead", { className: "sticky top-0", children: _jsxs("tr", { children: [_jsx("th", { className: "px-3 py-2 text-left", children: t('clients.screen.mpCode') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('common.product') }), !effectiveClient && _jsx("th", { className: "px-3 py-2 text-left", children: t('common.client') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('common.lot') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('clients.stock.supplier') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('clients.screen.initialBalance') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('clients.screen.currentBalance') }), _jsx("th", { className: "px-3 py-2 text-center", children: t('clients.screen.unitShort') }), _jsx("th", { className: "px-3 py-2 text-center", children: t('clients.stock.expiry') }), _jsx("th", { className: "px-3 py-2 text-center", children: t('common.status') })] }) }), _jsx("tbody", { children: filteredStocks.map(item => {
                                        const status = getMPStatus(item);
                                        return (_jsxs("tr", { className: "border-b border-border hover:bg-accent/30", children: [_jsx("td", { className: "px-3 py-2 font-mono text-sm text-muted-foreground", children: item.mp_code || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-sm font-medium text-foreground", children: item.mp_name }), !effectiveClient && _jsx("td", { className: "px-3 py-2 text-sm text-muted-foreground", children: item.client || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-sm text-muted-foreground", children: item.lot || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-sm text-muted-foreground", children: item.supplier || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-right text-sm text-foreground", children: fmt(item.initial_stock) }), _jsx("td", { className: "px-3 py-2 text-right text-sm font-bold text-foreground", children: fmt(item.current_stock) }), _jsx("td", { className: "px-3 py-2 text-center text-sm font-bold text-foreground", children: item.unit }), _jsx("td", { className: "px-3 py-2 text-center text-sm text-muted-foreground", children: item.expiry_date ? fmtDate(item.expiry_date, undefined, i18n.language) : t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-center", children: status === null ? (_jsx("span", { className: "text-sm", style: { color: '#9CA3AF' }, children: t('common.notAvailable') })) : status === 'Vencido' ? (_jsx("span", { className: "text-xs font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-700", children: translateStockExpiryStatus(status) })) : (_jsx("span", { className: "text-xs font-semibold px-2 py-0.5 rounded-full bg-green-100 text-green-700", children: translateStockExpiryStatus(status) })) })] }, item.id));
                                    }) })] }) }))] }), _jsxs("div", { className: "bg-card rounded-xl border border-border mb-6", children: [_jsxs("div", { className: "px-5 py-4 border-b border-border flex items-center gap-2", children: [_jsx(BoxIcon, { className: "w-4 h-4", style: { color: '#2575D1' } }), _jsx("h3", { className: "text-sm font-semibold", children: t('clients.stock.containers') }), _jsx("span", { className: "text-xs font-bold px-2 py-0.5 rounded-full bg-muted text-gray-600", children: filteredContainers.length })] }), filteredContainers.length === 0 ? (_jsx("div", { className: "p-8 text-center text-sm text-muted-foreground", children: t('clients.stock.noContainers') })) : (_jsx("div", { className: "overflow-x-auto max-h-96 overflow-y-auto", children: _jsxs("table", { className: "w-full chemctrl-table", children: [_jsx("thead", { className: "sticky top-0", children: _jsxs("tr", { children: [_jsx("th", { className: "px-3 py-2 text-left", children: t('clients.screen.packagingNumber') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('clients.stock.barrel') }), !effectiveClient && _jsx("th", { className: "px-3 py-2 text-left", children: t('common.client') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('common.product') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('common.lot') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('common.type') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('production.packaging.volume') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('production.packaging.netWeight') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('production.packaging.grossWeight') }), _jsx("th", { className: "px-3 py-2 text-center", children: t('common.status') })] }) }), _jsx("tbody", { children: filteredContainers.map(c => (_jsxs("tr", { className: "border-b border-border hover:bg-accent/30", children: [_jsx("td", { className: "px-3 py-2 text-sm font-bold text-foreground", children: c.container_number || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-sm text-muted-foreground", children: c.barril_number || t('common.notAvailable') }), !effectiveClient && _jsx("td", { className: "px-3 py-2 text-sm text-muted-foreground", children: c.client || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-sm font-medium text-foreground", children: c.product || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-sm text-muted-foreground", children: c.lot || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-sm text-muted-foreground", children: c.type || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-right text-sm font-bold text-primary", children: fmtVolume(containerDisplayVolume(c, productions), 'L', i18n.language) }), _jsx("td", { className: "px-3 py-2 text-right text-sm text-green-600 dark:text-green-400", children: fmtMass(containerDisplayNetWeight(c, productions, recipes), 'kg', i18n.language) }), _jsx("td", { className: "px-3 py-2 text-right text-sm text-foreground", children: fmtMass(containerDisplayGrossWeight(c, productions, recipes), 'kg', i18n.language) }), _jsx("td", { className: "px-3 py-2 text-center", children: _jsx("span", { className: `text-xs font-semibold px-2 py-0.5 rounded-full ${c.status === 'No Pátio' ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'}`, children: c.status ? translateContainerStatus(c.status) : t('common.notAvailable') }) })] }, c.id))) })] }) }))] }), _jsxs("div", { className: "bg-card rounded-xl border border-border", children: [_jsxs("div", { className: "px-5 py-4 border-b border-border flex items-center gap-2", children: [_jsx(Cylinder, { className: "w-4 h-4", style: { color: '#2575D1' } }), _jsx("h3", { className: "text-sm font-semibold", children: t('clients.stock.tankage') }), _jsx("span", { className: "text-xs font-bold px-2 py-0.5 rounded-full bg-muted text-gray-600", children: filteredTanks.length })] }), filteredTanks.length === 0 ? (_jsx("div", { className: "p-8 text-center text-sm text-muted-foreground", children: t('clients.stock.noTanks') })) : (_jsx("div", { className: "overflow-x-auto", children: _jsxs("table", { className: "w-full chemctrl-table", children: [_jsx("thead", { className: "sticky top-0", children: _jsxs("tr", { children: [_jsx("th", { className: "px-3 py-2 text-left", children: t('clients.stock.tank') }), !effectiveClient && _jsx("th", { className: "px-3 py-2 text-left", children: t('common.client') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('common.product') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('common.lot') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('clients.stock.currentVolumeL') }), _jsx("th", { className: "px-3 py-2 text-center", children: t('clients.stock.occupation') })] }) }), _jsx("tbody", { children: filteredTanks.map(tank => {
                                        const volume = tank.current_volume || 0;
                                        const capacity = tank.capacity || 26000;
                                        const pct = Math.min(100, Math.round((volume / capacity) * 100));
                                        return (_jsxs("tr", { className: "border-b border-border hover:bg-accent/30", children: [_jsx("td", { className: "px-3 py-2 text-sm font-bold text-foreground", children: tank.name || t('common.notAvailable') }), !effectiveClient && _jsx("td", { className: "px-3 py-2 text-sm text-muted-foreground", children: tank.client || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-sm font-medium text-foreground", children: tank.computed_products.join(', ') || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-sm text-muted-foreground", children: tank.computed_lot || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-right text-sm font-bold text-primary", children: fmt(volume) }), _jsx("td", { className: "px-3 py-2", children: _jsxs("div", { className: "flex items-center gap-2", children: [_jsx("div", { className: "flex-1 h-4 bg-muted rounded-full overflow-hidden min-w-[60px]", children: _jsx("div", { className: "h-full rounded-full transition-all bg-green-600", style: { width: `${pct}%` } }) }), _jsx("span", { className: "text-xs font-medium text-muted-foreground shrink-0", children: fmtPercent(pct / 100, { maximumFractionDigits: 0 }, i18n.language) })] }) })] }, tank.id));
                                    }) })] }) }))] })] }));
}
