import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { useRealtimeEntity } from '@industrializacao/hooks/useRealtimeEntity';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import { Eye, Package, Box as BoxIcon, Factory, Layers, Scale, Boxes, Cylinder, Container, Drum, } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { Input } from '@shared/components/ui/input';
import { Button } from '@shared/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import ProductionTrackingTable from '@industrializacao/components/production/ProductionTrackingTable';
import ProductionViewDialog from '@industrializacao/components/production/ProductionViewDialog';
import { EtapaBadge } from '@industrializacao/components/production/ProductionBadges';
import RawMaterialViewDialog from '@industrializacao/components/estoque/RawMaterialViewDialog';
import ContainerViewDialog from '@industrializacao/components/vasilhames/ContainerViewDialog';
import { canUseClientFilter, getUserClient, matchesClient } from '@industrializacao/lib/permissions';
import { summarizePatioContainers } from '@industrializacao/lib/containerUtils';
import { calcPackagingQty } from '@industrializacao/lib/stockUtils';
import { useDebouncedValue } from '@industrializacao/hooks/useDebouncedValue';
import moment from 'moment';
import { fmtNumber, fmtVolume, fmtMass } from '@/i18n/formatters';
import { translatePackagingType, translateStockExpiryStatus } from '@/i18n/domainMaps';
function MiniKpi({ label, value, icon: Icon, iconClass, bgClass }) {
    return (_jsxs("div", { className: "bg-card rounded-xl border border-border p-4 flex items-center gap-3", children: [_jsx("div", { className: `w-11 h-11 rounded-lg flex items-center justify-center shrink-0 ${bgClass}`, children: _jsx(Icon, { className: `w-5 h-5 ${iconClass}` }) }), _jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "text-2xl font-bold text-foreground leading-none", children: value }), _jsx("p", { className: "text-xs text-muted-foreground mt-1 truncate", children: label })] })] }));
}
export default function TelaClientes() {
    const { t, i18n } = useTranslation();
    const { user } = useOutletContext();
    const [searchParams] = useSearchParams();
    const highlightProdId = searchParams.get('prod');
    const { data: allProductions, loading } = useRealtimeEntity('Production', () => base44.entities.Production.list('-created_date', 500));
    const { data: allStocks } = useRealtimeEntity('RawMaterialStock', () => base44.entities.RawMaterialStock.list('-created_date', 500));
    const { data: allContainers } = useRealtimeEntity('Container', () => base44.entities.Container.list('-created_date', 500));
    const [selectedClient, setSelectedClient] = useState('all');
    const [searchMP, setSearchMP] = useState('');
    const debouncedSearchMP = useDebouncedValue(searchMP);
    const [searchContainer, setSearchContainer] = useState('');
    const debouncedSearchContainer = useDebouncedValue(searchContainer);
    const [searchHistory, setSearchHistory] = useState('');
    const debouncedSearchHistory = useDebouncedValue(searchHistory);
    const [showStockDialog, setShowStockDialog] = useState(false);
    const [showContainersDialog, setShowContainersDialog] = useState(false);
    const [showHistoryDialog, setShowHistoryDialog] = useState(false);
    const [viewingProd, setViewingProd] = useState(null);
    const [viewContainers, setViewContainers] = useState([]);
    const [viewingMP, setViewingMP] = useState(null);
    const [viewingContainer, setViewingContainer] = useState(null);
    const fmt = (n) => fmtNumber(n, { minimumFractionDigits: 0, maximumFractionDigits: 3 }, i18n.language);
    const fmtInt = (n) => fmtNumber(n, { minimumFractionDigits: 0, maximumFractionDigits: 0 }, i18n.language);
    const externoClient = getUserClient(user);
    const showClientFilter = canUseClientFilter(user);
    const effectiveClient = externoClient || (showClientFilter && selectedClient !== 'all' ? selectedClient : null);
    const clientList = useMemo(() => {
        const allClients = new Set();
        [...allProductions, ...allStocks, ...allContainers].forEach(i => { if (i.client)
            allClients.add(i.client); });
        return Array.from(allClients).sort((a, b) => a.localeCompare(b, i18n.language));
    }, [allProductions, allStocks, allContainers, i18n.language]);
    const productions = useMemo(() => (effectiveClient ? allProductions.filter((p) => matchesClient(p, effectiveClient)) : allProductions), [allProductions, effectiveClient]);
    const stocks = useMemo(() => (effectiveClient ? allStocks.filter((s) => matchesClient(s, effectiveClient)) : allStocks), [allStocks, effectiveClient]);
    const containers = useMemo(() => (effectiveClient ? allContainers.filter((c) => matchesClient(c, effectiveClient)) : allContainers), [allContainers, effectiveClient]);
    const inProgressProds = useMemo(() => productions.filter(p => !['Finalizado', 'Cancelado'].includes(p.status)), [productions]);
    const patiotContainers = useMemo(() => containers.filter(c => c.status === 'No Pátio'), [containers]);
    const stocksWithBalance = useMemo(() => stocks.filter(s => (s.current_stock || 0) > 0), [stocks]);
    const stockKpis = useMemo(() => {
        const distinctMps = new Set(stocksWithBalance.map(s => s.mp_code).filter(Boolean)).size;
        const totalStored = stocksWithBalance.reduce((s, i) => s + (i.current_stock || 0), 0);
        const totalPackaging = stocksWithBalance.reduce((s, i) => s + calcPackagingQty(i.current_stock, i.packaging_capacity), 0);
        return {
            distinctMps,
            totalLots: stocksWithBalance.length,
            totalStored,
            totalPackaging,
        };
    }, [stocksWithBalance]);
    const containerKpis = useMemo(() => summarizePatioContainers(patiotContainers), [patiotContainers]);
    const filteredStocks = useMemo(() => {
        const q = debouncedSearchMP.toLowerCase();
        const base = stocksWithBalance;
        if (!q)
            return base;
        return base.filter(s => [s.mp_name, s.mp_code, s.lot, s.client].some(v => (v || '').toLowerCase().includes(q)));
    }, [stocksWithBalance, debouncedSearchMP]);
    const filteredContainers = useMemo(() => {
        const q = debouncedSearchContainer.toLowerCase();
        if (!q)
            return patiotContainers;
        return patiotContainers.filter(c => [c.container_number, c.barril_number, c.lot, c.product].some(v => (v || '').toLowerCase().includes(q)));
    }, [patiotContainers, debouncedSearchContainer]);
    const filteredHistoryProds = useMemo(() => {
        const q = debouncedSearchHistory.toLowerCase();
        if (!q)
            return productions;
        return productions.filter((p) => [p.op_number, p.product, p.client, p.lot, p.packaging_type, p.status].some((v) => (v || '').toLowerCase().includes(q)));
    }, [productions, debouncedSearchHistory]);
    const stockDialogTotals = useMemo(() => ({
        currentStock: filteredStocks.reduce((s, i) => s + (i.current_stock || 0), 0),
        packaging: filteredStocks.reduce((s, i) => s + calcPackagingQty(i.current_stock, i.packaging_capacity), 0),
    }), [filteredStocks]);
    const containersDialogTotalVolume = useMemo(() => filteredContainers.reduce((s, c) => s + (c.volume || 0), 0), [filteredContainers]);
    const getMPStatus = (item) => {
        if (!item.expiry_date)
            return null;
        if (moment(item.expiry_date).isBefore(moment()))
            return 'Vencido';
        return 'Válido';
    };
    const handleViewProd = (p) => {
        setViewingProd(p);
        setViewContainers(allContainers.filter((c) => c.op_number === p.op_number && matchesClient(c, effectiveClient || p.client)));
    };
    if (loading)
        return _jsx("div", { className: "flex items-center justify-center h-64", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-[#2575D1] rounded-full animate-spin" }) });
    return (_jsxs("div", { children: [_jsxs("div", { className: "flex items-center justify-between mb-6", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold", children: t('clients.screen.title') }), _jsx("p", { className: "text-sm text-muted-foreground", children: effectiveClient
                                    ? t('clients.screen.subtitleClient', { client: effectiveClient })
                                    : t('clients.screen.subtitleAll') })] }), showClientFilter && (_jsx("div", { className: "w-64", children: _jsxs(Select, { value: selectedClient, onValueChange: setSelectedClient, children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, { placeholder: t('clients.screen.allClients') }) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "all", children: t('clients.screen.allClients') }), clientList.map(c => _jsx(SelectItem, { value: c, children: c }, c))] })] }) }))] }), _jsxs("div", { className: "bg-card rounded-xl border border-border mb-6", children: [_jsxs("div", { className: "px-5 py-4 border-b border-border flex items-center gap-2", children: [_jsx(Factory, { className: "w-4 h-4", style: { color: '#2575D1' } }), _jsx("h3", { className: "text-sm font-semibold", children: t('clients.screen.productionsInProgress') }), _jsx("span", { className: "text-xs font-bold px-2 py-0.5 rounded-full bg-muted text-gray-600", children: inProgressProds.length }), _jsx(Button, { variant: "outline", size: "sm", className: "ml-auto shrink-0", onClick: () => setShowHistoryDialog(true), children: t('clients.screen.productionHistory') })] }), _jsx(ProductionTrackingTable, { productions: inProgressProds, showBypass: false, showClient: !effectiveClient, highlightProdId: highlightProdId, maxRows: highlightProdId ? inProgressProds.length : 10, onView: handleViewProd })] }), _jsxs("div", { className: "grid grid-cols-1 md:grid-cols-2 gap-6", children: [_jsxs("div", { className: "bg-card rounded-xl border border-border h-full flex flex-col", children: [_jsxs("div", { className: "px-5 py-4 border-b border-border flex items-center gap-2", children: [_jsx(Package, { className: "w-4 h-4", style: { color: '#2575D1' } }), _jsx("h3", { className: "text-sm font-semibold", children: t('clients.screen.rawMaterialStock') }), _jsx("span", { className: "text-xs font-bold px-2 py-0.5 rounded-full bg-muted text-gray-600", children: stocksWithBalance.length })] }), _jsx("div", { className: "p-5 flex-1", children: _jsxs("div", { className: "grid grid-cols-2 gap-3", children: [_jsx(MiniKpi, { label: t('clients.screen.kpiDistinctMps'), value: stockKpis.distinctMps, icon: Package, iconClass: "text-blue-600", bgClass: "bg-blue-100" }), _jsx(MiniKpi, { label: t('clients.screen.kpiTotalLots'), value: stockKpis.totalLots, icon: Layers, iconClass: "text-purple-600", bgClass: "bg-purple-100" }), _jsx(MiniKpi, { label: t('clients.screen.kpiTotalStored'), value: fmtInt(stockKpis.totalStored), icon: Scale, iconClass: "text-green-600", bgClass: "bg-green-100" }), _jsx(MiniKpi, { label: t('clients.screen.kpiTotalPackaging'), value: fmt(stockKpis.totalPackaging), icon: Boxes, iconClass: "text-amber-600", bgClass: "bg-amber-100" })] }) }), _jsx("div", { className: "px-5 py-4 border-t border-border", children: _jsx(Button, { variant: "outline", onClick: () => setShowStockDialog(true), className: "w-full", children: t('clients.screen.viewStock') }) })] }), _jsxs("div", { className: "bg-card rounded-xl border border-border h-full flex flex-col", children: [_jsxs("div", { className: "px-5 py-4 border-b border-border flex items-center gap-2", children: [_jsx(BoxIcon, { className: "w-4 h-4", style: { color: '#2575D1' } }), _jsx("h3", { className: "text-sm font-semibold", children: t('clients.screen.containersInYard') }), _jsx("span", { className: "text-xs font-bold px-2 py-0.5 rounded-full bg-muted text-gray-600", children: containerKpis.total })] }), _jsx("div", { className: "p-5 flex-1", children: _jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 gap-3", children: [_jsx(MiniKpi, { label: t('clients.screen.kpiTotalContainers'), value: containerKpis.total, icon: BoxIcon, iconClass: "text-blue-600", bgClass: "bg-blue-100" }), _jsx(MiniKpi, { label: t('clients.screen.kpiDistinctProducts'), value: containerKpis.distinctProducts, icon: Package, iconClass: "text-purple-600", bgClass: "bg-purple-100" }), _jsx(MiniKpi, { label: t('clients.screen.kpiTotalVolume'), value: `${fmtInt(containerKpis.totalVolume)} L`, icon: Cylinder, iconClass: "text-green-600", bgClass: "bg-green-100" }), _jsx(MiniKpi, { label: t('clients.screen.kpiIbcCount'), value: containerKpis.ibc, icon: Container, iconClass: "text-amber-600", bgClass: "bg-amber-100" }), _jsx(MiniKpi, { label: t('clients.screen.kpiContentorCount'), value: containerKpis.contentor, icon: BoxIcon, iconClass: "text-purple-600", bgClass: "bg-purple-100" }), _jsx(MiniKpi, { label: t('clients.screen.kpiDrumCount'), value: containerKpis.drum, icon: Drum, iconClass: "text-cyan-600", bgClass: "bg-cyan-100" })] }) }), _jsx("div", { className: "px-5 py-4 border-t border-border", children: _jsx(Button, { variant: "outline", onClick: () => setShowContainersDialog(true), className: "w-full", children: t('clients.screen.viewContainers') }) })] })] }), _jsx(ProductionViewDialog, { production: viewingProd, containers: viewContainers, stocks: stocks, open: !!viewingProd, onOpenChange: (open) => { if (!open)
                    setViewingProd(null); }, simplified: true }), _jsx(Dialog, { open: showHistoryDialog, onOpenChange: setShowHistoryDialog, children: _jsxs(DialogContent, { className: "max-w-5xl max-h-[90vh] flex flex-col", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: t('clients.screen.productionHistory') }) }), _jsx("div", { className: "relative mb-3", children: _jsx(Input, { placeholder: t('common.searchPlaceholder'), value: searchHistory, onChange: (e) => setSearchHistory(e.target.value), className: "h-9 text-sm" }) }), filteredHistoryProds.length === 0 ? (_jsx("div", { className: "p-8 text-center text-sm text-muted-foreground", children: t('clients.screen.noProductions') })) : (_jsx("div", { className: "overflow-x-auto flex-1 min-h-0 overflow-y-auto", children: _jsxs("table", { className: "w-full chemctrl-table", children: [_jsx("thead", { className: "sticky top-0 z-10 bg-card", children: _jsxs("tr", { children: [_jsx("th", { className: "px-3 py-2 text-left text-xs font-semibold", children: t('production.opNumber') }), _jsx("th", { className: "px-3 py-2 text-left text-xs font-semibold", children: t('common.product') }), !effectiveClient && (_jsx("th", { className: "px-3 py-2 text-left text-xs font-semibold", children: t('common.client') })), _jsx("th", { className: "px-3 py-2 text-right text-xs font-semibold", children: t('production.tracking.volume') }), _jsx("th", { className: "px-3 py-2 text-left text-xs font-semibold", children: t('production.tracking.packaging') }), _jsx("th", { className: "px-3 py-2 text-left text-xs font-semibold", children: t('production.tracking.stage') }), _jsx("th", { className: "px-3 py-2 text-center text-xs font-semibold", children: t('clients.screen.view') })] }) }), _jsx("tbody", { children: filteredHistoryProds.map((p) => (_jsxs("tr", { className: "border-b border-border hover:bg-accent/30", children: [_jsx("td", { className: "px-3 py-2 font-bold text-sm font-mono text-primary", children: p.op_number }), _jsx("td", { className: "px-3 py-2 text-sm text-foreground", children: p.product }), !effectiveClient && (_jsx("td", { className: "px-3 py-2 text-sm text-muted-foreground", children: p.client })), _jsx("td", { className: "px-3 py-2 text-right font-bold text-sm text-foreground", children: fmtVolume(p.volume || 0, 'L', i18n.language) }), _jsx("td", { className: "px-3 py-2 text-sm text-foreground", children: translatePackagingType(p.packaging_type) }), _jsx("td", { className: "px-3 py-2", children: _jsx(EtapaBadge, { status: p.status }) }), _jsx("td", { className: "px-3 py-2 text-center", children: _jsx("button", { onClick: () => handleViewProd(p), className: "p-1 rounded hover:bg-accent", title: t('clients.screen.view'), children: _jsx(Eye, { className: "w-3.5 h-3.5 text-muted-foreground hover:text-foreground" }) }) })] }, p.id))) })] }) }))] }) }), _jsx(Dialog, { open: showStockDialog, onOpenChange: setShowStockDialog, children: _jsxs(DialogContent, { className: "max-w-5xl max-h-[90vh] flex flex-col", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: t('clients.screen.rawMaterialStock') }) }), _jsx("div", { className: "relative mb-3", children: _jsx(Input, { placeholder: t('common.searchPlaceholder'), value: searchMP, onChange: e => setSearchMP(e.target.value), className: "h-9 text-sm" }) }), filteredStocks.length === 0 ? (_jsx("div", { className: "p-8 text-center text-sm text-muted-foreground", children: t('clients.screen.noStock') })) : (_jsxs(_Fragment, { children: [_jsx("div", { className: "overflow-x-auto flex-1 min-h-0 overflow-y-auto", children: _jsxs("table", { className: "w-full chemctrl-table", children: [_jsx("thead", { className: "sticky top-0 z-10 bg-card", children: _jsxs("tr", { children: [_jsx("th", { className: "px-3 py-2 text-left text-xs font-semibold", children: t('clients.screen.id') }), _jsx("th", { className: "px-3 py-2 text-left text-xs font-semibold", children: t('clients.screen.mpCode') }), _jsx("th", { className: "px-3 py-2 text-left text-xs font-semibold", children: t('common.product') }), _jsx("th", { className: "px-3 py-2 text-left text-xs font-semibold", children: t('common.lot') }), _jsx("th", { className: "px-3 py-2 text-right text-xs font-semibold", children: t('clients.screen.initialBalance') }), _jsx("th", { className: "px-3 py-2 text-right text-xs font-semibold", children: t('clients.screen.currentBalance') }), _jsx("th", { className: "px-3 py-2 text-center text-xs font-semibold", children: t('clients.screen.unitShort') }), _jsx("th", { className: "px-3 py-2 text-center text-xs font-semibold", children: t('common.status') }), _jsx("th", { className: "px-3 py-2 text-center text-xs font-semibold", children: t('clients.screen.view') })] }) }), _jsx("tbody", { children: filteredStocks.map(item => {
                                                    const status = getMPStatus(item);
                                                    return (_jsxs("tr", { className: "border-b border-border hover:bg-accent/30", children: [_jsx("td", { className: "px-3 py-2 text-sm font-medium text-primary", children: item.entry_id || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 font-mono text-sm text-muted-foreground", children: item.mp_code || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-sm font-medium text-foreground", children: item.mp_name }), _jsx("td", { className: "px-3 py-2 text-sm text-muted-foreground", children: item.lot || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-right text-sm text-foreground", children: fmt(item.initial_stock) }), _jsx("td", { className: "px-3 py-2 text-right text-sm font-bold text-foreground", children: fmt(item.current_stock) }), _jsx("td", { className: "px-3 py-2 text-center text-sm font-bold text-foreground", children: item.unit }), _jsx("td", { className: "px-3 py-2 text-center", children: status === null ? (_jsx("span", { className: "text-sm text-muted-foreground", children: t('common.notAvailable') })) : status === 'Vencido' ? (_jsx("span", { className: "text-xs font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-700", children: translateStockExpiryStatus(status) })) : (_jsx("span", { className: "text-xs font-semibold px-2 py-0.5 rounded-full bg-green-100 text-green-700", children: translateStockExpiryStatus(status) })) }), _jsx("td", { className: "px-3 py-2 text-center", children: _jsx("button", { onClick: () => setViewingMP(item), className: "p-1 rounded hover:bg-accent", children: _jsx(Eye, { className: "w-3.5 h-3.5 text-muted-foreground hover:text-foreground" }) }) })] }, item.id));
                                                }) })] }) }), _jsx("div", { className: "shrink-0 border-t border-border bg-muted/50 px-4 py-3 mt-auto", children: _jsxs("div", { className: "flex flex-wrap items-center justify-between gap-3 text-sm", children: [_jsxs("span", { className: "text-muted-foreground", children: [t('clients.screen.dialogTotalCurrentStock'), ":", ' ', _jsx("span", { className: "font-bold text-foreground", children: fmt(stockDialogTotals.currentStock) })] }), _jsxs("span", { className: "text-muted-foreground", children: [t('clients.screen.dialogTotalPackaging'), ":", ' ', _jsx("span", { className: "font-bold text-foreground", children: fmt(stockDialogTotals.packaging) })] })] }) })] }))] }) }), _jsx(Dialog, { open: showContainersDialog, onOpenChange: setShowContainersDialog, children: _jsxs(DialogContent, { className: "max-w-5xl max-h-[90vh] flex flex-col", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: t('clients.screen.containersInYard') }) }), _jsx("div", { className: "relative mb-3", children: _jsx(Input, { placeholder: t('common.searchPlaceholder'), value: searchContainer, onChange: e => setSearchContainer(e.target.value), className: "h-9 text-sm" }) }), filteredContainers.length === 0 ? (_jsx("div", { className: "p-8 text-center text-sm text-muted-foreground", children: t('clients.screen.noContainers') })) : (_jsxs(_Fragment, { children: [_jsx("div", { className: "overflow-x-auto flex-1 min-h-0 overflow-y-auto", children: _jsxs("table", { className: "w-full chemctrl-table", children: [_jsx("thead", { className: "sticky top-0 z-10 bg-card", children: _jsxs("tr", { children: [_jsx("th", { className: "px-3 py-2 text-left text-xs font-semibold", children: t('clients.screen.packagingNumber') }), _jsx("th", { className: "px-3 py-2 text-left text-xs font-semibold", children: t('common.product') }), _jsx("th", { className: "px-3 py-2 text-right text-xs font-semibold", children: t('production.packaging.volume') }), _jsx("th", { className: "px-3 py-2 text-right text-xs font-semibold", children: t('clients.screen.massKg') }), _jsx("th", { className: "px-3 py-2 text-left text-xs font-semibold", children: t('common.lot') }), _jsx("th", { className: "px-3 py-2 text-center text-xs font-semibold", children: t('clients.screen.view') })] }) }), _jsx("tbody", { children: filteredContainers.map(c => (_jsxs("tr", { className: "border-b border-border hover:bg-accent/30", children: [_jsx("td", { className: "px-3 py-2 text-sm font-bold text-foreground", children: c.container_number || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-sm text-foreground", children: c.product || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-right text-sm font-bold text-primary", children: fmtVolume(c.volume, 'L', i18n.language) }), _jsx("td", { className: "px-3 py-2 text-right text-sm font-bold text-green-600 dark:text-green-400", children: fmtMass(c.net_weight, 'kg', i18n.language) }), _jsx("td", { className: "px-3 py-2 text-sm text-muted-foreground", children: c.lot || t('common.notAvailable') }), _jsx("td", { className: "px-3 py-2 text-center", children: _jsx("button", { onClick: () => setViewingContainer(c), className: "p-1 rounded hover:bg-accent", children: _jsx(Eye, { className: "w-3.5 h-3.5 text-muted-foreground hover:text-foreground" }) }) })] }, c.id))) })] }) }), _jsx("div", { className: "shrink-0 border-t border-border bg-muted/50 px-4 py-3 mt-auto", children: _jsx("div", { className: "flex flex-wrap items-center justify-end gap-3 text-sm", children: _jsxs("span", { className: "text-muted-foreground", children: [t('clients.screen.dialogTotalVolume'), ":", ' ', _jsx("span", { className: "font-bold text-foreground", children: fmtVolume(containersDialogTotalVolume, 'L', i18n.language) })] }) }) })] }))] }) }), _jsx(RawMaterialViewDialog, { item: viewingMP, open: !!viewingMP, onOpenChange: (open) => { if (!open)
                    setViewingMP(null); }, readOnly: true }), _jsx(ContainerViewDialog, { container: viewingContainer, open: !!viewingContainer, onOpenChange: (open) => { if (!open)
                    setViewingContainer(null); }, readOnly: true, productions: productions })] }));
}
