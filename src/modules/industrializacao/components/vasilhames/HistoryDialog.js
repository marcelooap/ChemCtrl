import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { History, X, Loader2, Search } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import ProductCombobox from '@shared/components/ui/ProductCombobox';
import HistoryCycles from './HistoryCycles';
import { buildContainerCycles } from '@industrializacao/lib/containerHistory';
export default function HistoryDialog({ open, onOpenChange, containers, transfers, productions, recipes, containerOrigins = [] }) {
    const { t } = useTranslation();
    const [selectedId, setSelectedId] = useState('');
    const [cycles, setCycles] = useState(null);
    const [showTimeline, setShowTimeline] = useState(false);
    const [searching, setSearching] = useState(false);
    const options = (containers || [])
        .filter(c => c.container_number)
        .map(c => ({
        value: c.id,
        label: `${c.container_number}${c.barril_number ? ' - ' + c.barril_number : ''}`,
    }))
        .sort((a, b) => a.label.localeCompare(b.label));
    const selectedContainer = (containers || []).find(c => c.id === selectedId);
    const handleSearch = () => {
        if (!selectedContainer)
            return;
        setSearching(true);
        setTimeout(() => {
            const result = buildContainerCycles(selectedContainer, containers, transfers, productions, recipes, containerOrigins);
            setCycles(result);
            setShowTimeline(true);
            setSearching(false);
        }, 120);
    };
    const resetAndClose = () => {
        onOpenChange(false);
        setTimeout(() => { setShowTimeline(false); setSelectedId(''); setCycles(null); }, 200);
    };
    const backToSearch = () => {
        setShowTimeline(false);
        setCycles(null);
    };
    return (_jsxs(_Fragment, { children: [open && !showTimeline && (_jsx("div", { className: "fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm", children: _jsxs("div", { className: "bg-background rounded-xl shadow-xl border border-border max-w-md w-full p-6 relative animate-in fade-in zoom-in-95 duration-150", children: [_jsx("button", { onClick: resetAndClose, className: "absolute right-4 top-4 opacity-70 hover:opacity-100 transition-opacity", children: _jsx(X, { className: "w-4 h-4" }) }), _jsxs("div", { className: "flex items-center gap-2 mb-1", children: [_jsx(History, { className: "w-5 h-5", style: { color: '#4B0082' } }), _jsx("h2", { className: "text-lg font-semibold", children: t('containers.historyDialog.title') })] }), _jsx("p", { className: "text-xs text-muted-foreground mb-4", children: t('containers.historyDialog.subtitle') }), _jsxs("div", { className: "space-y-4", children: [_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: t('containers.historyDialog.container') }), _jsx(ProductCombobox, { value: selectedId, onChange: setSelectedId, options: options, placeholder: t('containers.historyDialog.searchPlaceholder') })] }), _jsx(Button, { onClick: handleSearch, disabled: !selectedId || searching, className: "w-full", style: { background: '#2575D1', color: 'white' }, children: searching ? _jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 mr-2 animate-spin" }), " ", t('containers.historyDialog.searching')] }) : _jsxs(_Fragment, { children: [_jsx(Search, { className: "w-4 h-4 mr-2" }), " ", t('containers.historyDialog.search')] }) })] })] }) })), open && showTimeline && (_jsx("div", { className: "fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm", children: _jsxs("div", { className: "bg-background rounded-xl shadow-xl border border-border max-w-5xl w-full max-h-[92vh] flex flex-col relative animate-in fade-in zoom-in-95 duration-150", children: [_jsxs("div", { className: "flex items-center justify-between px-6 py-4 border-b border-border", children: [_jsxs("div", { className: "flex items-center gap-2", children: [_jsx(History, { className: "w-5 h-5", style: { color: '#4B0082' } }), _jsx("h2", { className: "text-lg font-semibold", children: t('containers.historyDialog.title') }), selectedContainer && (_jsxs("span", { className: "text-sm font-normal text-muted-foreground", children: [selectedContainer.container_number, selectedContainer.barril_number ? ' - ' + selectedContainer.barril_number : ''] }))] }), _jsx("button", { onClick: resetAndClose, className: "opacity-70 hover:opacity-100 transition-opacity", children: _jsx(X, { className: "w-5 h-5" }) })] }), _jsx("div", { className: "overflow-y-auto flex-1 px-6 py-5", children: searching ? (_jsx("div", { className: "flex justify-center py-16", children: _jsx(Loader2, { className: "w-6 h-6 animate-spin", style: { color: '#2575D1' } }) })) : (_jsx(HistoryCycles, { cycles: cycles })) }), _jsxs("div", { className: "flex justify-between px-6 py-3 border-t border-border", children: [_jsx(Button, { variant: "outline", onClick: backToSearch, children: t('containers.historyDialog.newSearch') }), _jsx(Button, { variant: "outline", onClick: resetAndClose, children: t('buttons.close') })] })] }) }))] }));
}
