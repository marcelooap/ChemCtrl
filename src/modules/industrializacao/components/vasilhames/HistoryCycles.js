import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDown } from 'lucide-react';
import CycleCard from './CycleCard';
export default function HistoryCycles({ cycles }) {
    const { t } = useTranslation();
    if (!cycles || cycles.length === 0) {
        return (_jsx("div", { className: "text-center py-16 text-muted-foreground", children: t('containers.historyCycles.empty') }));
    }
    return (_jsxs("div", { className: "space-y-1", children: [_jsx("div", { className: "text-sm text-muted-foreground mb-3", children: t('containers.historyCycles.count', { count: cycles.length }) }), cycles.map((cycle, i) => (_jsxs(React.Fragment, { children: [_jsx(CycleCard, { cycle: cycle, index: i }), i < cycles.length - 1 && (_jsx("div", { className: "flex justify-center py-1.5", children: _jsx(ArrowDown, { className: "w-5 h-5 text-muted-foreground" }) }))] }, cycle.containerId + '-' + i)))] }));
}
