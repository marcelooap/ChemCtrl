import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Flame } from 'lucide-react';
/**
 * Banner permanente para OPs de produto inflamável (necessita_n2).
 * Sem botão de fechar — permanece durante toda a produção.
 */
export default function FlammableProductionBanner() {
    const { t } = useTranslation();
    return (_jsx("div", { role: "alert", className: "mb-6 w-full rounded-xl border-2 border-amber-500 bg-amber-50 px-4 py-3.5 shadow-sm", children: _jsxs("div", { className: "flex items-start gap-3", children: [_jsx("div", { className: "flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-amber-200", children: _jsx(AlertTriangle, { className: "h-5 w-5 text-amber-800", "aria-hidden": true }) }), _jsxs("div", { className: "min-w-0 flex-1", children: [_jsxs("div", { className: "flex items-center gap-2", children: [_jsx(Flame, { className: "h-4 w-4 text-red-600", "aria-hidden": true }), _jsx("p", { className: "text-sm font-bold uppercase tracking-wide text-amber-950", children: t('production.operationalChecklist.banner.title') })] }), _jsx("p", { className: "mt-1.5 text-xs font-medium text-amber-900", children: t('production.operationalChecklist.banner.intro') }), _jsxs("ul", { className: "mt-2 list-disc space-y-0.5 pl-4 text-xs font-semibold text-amber-950", children: [_jsx("li", { children: t('production.operationalChecklist.banner.itemN2') }), _jsx("li", { children: t('production.operationalChecklist.banner.itemO2') }), _jsx("li", { children: t('production.operationalChecklist.banner.itemGrounding') }), _jsx("li", { children: t('production.operationalChecklist.banner.itemMaintain') })] })] })] }) }));
}
