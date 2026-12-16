import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Factory, ArrowRightLeft, Filter, ArrowRight, LogOut, LayoutGrid } from 'lucide-react';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { getAccessibleModules } from '@/lib/modules/access';
import { MODULE_IDS } from '@/lib/modules/catalog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, } from '@shared/components/ui/card';
import { Button } from '@shared/components/ui/button';
const ICONS = {
    Factory,
    ArrowRightLeft,
    Filter,
    [MODULE_IDS.INDUSTRIALIZACAO]: Factory,
    [MODULE_IDS.TRANSBORDO]: ArrowRightLeft,
    [MODULE_IDS.FILTRACAO]: Filter,
};
function resolveIcon(mod) {
    return ICONS[mod.icon] || ICONS[mod.id] || LayoutGrid;
}
/**
 * Tela pós-login: seleção de módulo autorizado.
 * Auto-redireciona se houver exatamente um módulo (ou usuário externo).
 */
export default function ModuleSelection() {
    const { t } = useTranslation();
    const { user, logout } = useInternalAuth();
    const navigate = useNavigate();
    const modules = useMemo(() => getAccessibleModules(user), [user]);
    useEffect(() => {
        if (!user)
            return;
        if (user.tipo === 'externo') {
            navigate('/tela-clientes', { replace: true });
            return;
        }
        if (modules.length === 1) {
            navigate(modules[0].route, { replace: true });
        }
    }, [user, modules, navigate]);
    if (!user) {
        return _jsx(Navigate, { to: "/login", replace: true });
    }
    // Enquanto redireciona (1 módulo / externo)
    if (user.tipo === 'externo' || modules.length === 1) {
        return (_jsx("div", { className: "fixed inset-0 flex items-center justify-center bg-background", children: _jsx("div", { className: "w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin" }) }));
    }
    return (_jsxs("div", { className: "min-h-screen bg-background flex flex-col", children: [_jsxs("header", { className: "border-b border-border px-4 sm:px-6 py-4 flex items-center justify-between gap-3", children: [_jsxs("div", { className: "flex items-center gap-3 min-w-0", children: [_jsx("img", { src: "/icons/chemctrl-logo.svg", alt: "ChemCtrl", className: "w-9 h-9 rounded-full object-cover shrink-0" }), _jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "text-sm font-semibold text-foreground truncate", children: "ChemCtrl" }), _jsx("p", { className: "text-xs text-muted-foreground truncate", children: user.nome || user.full_name || user.usuario })] })] }), _jsxs(Button, { type: "button", variant: "outline", size: "sm", onClick: logout, className: "shrink-0", children: [_jsx(LogOut, { className: "w-4 h-4" }), _jsx("span", { className: "hidden sm:inline", children: t('moduleSelection.logout') })] })] }), _jsx("main", { className: "flex-1 flex flex-col items-center px-4 sm:px-6 py-10 sm:py-14", children: _jsxs("div", { className: "w-full max-w-4xl space-y-8", children: [_jsxs("div", { className: "text-center space-y-1.5", children: [_jsx("h1", { className: "text-2xl sm:text-3xl font-bold text-foreground", children: t('moduleSelection.title') }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('moduleSelection.subtitle') })] }), modules.length === 0 ? (_jsxs(Card, { className: "max-w-lg mx-auto", children: [_jsxs(CardHeader, { children: [_jsx(CardTitle, { className: "text-lg", children: t('moduleSelection.emptyTitle') }), _jsx(CardDescription, { children: t('moduleSelection.emptyDescription') })] }), _jsx(CardContent, { children: _jsxs(Button, { type: "button", variant: "outline", onClick: logout, children: [_jsx(LogOut, { className: "w-4 h-4" }), t('moduleSelection.logout')] }) })] })) : (_jsx("div", { className: "grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6", children: modules.map((mod) => {
                                const Icon = resolveIcon(mod);
                                return (_jsx(Link, { to: mod.route, className: "group block min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl", children: _jsxs(Card, { className: "h-full transition-colors group-hover:border-[#2575D1]/40 group-hover:bg-accent/30", children: [_jsx(CardHeader, { className: "pb-3 pt-6 px-6", children: _jsxs("div", { className: "flex items-start justify-between gap-4", children: [_jsxs("div", { className: "min-w-0", children: [_jsx(CardTitle, { className: "text-xl", children: t(mod.titleKey) }), _jsx(CardDescription, { className: "mt-2 text-sm leading-relaxed", children: t(mod.descriptionKey) })] }), _jsx("div", { className: "w-12 h-12 rounded-xl flex items-center justify-center shrink-0", style: { background: mod.accent }, children: _jsx(Icon, { className: "w-6 h-6 text-white" }) })] }) }), _jsx(CardContent, { className: "px-6 pb-6", children: _jsxs("div", { className: "flex items-center justify-between gap-3", children: [_jsx("span", { className: "text-xs font-medium text-emerald-600 dark:text-emerald-400", children: t('moduleSelection.accessGranted') }), _jsxs("span", { className: "inline-flex items-center gap-1.5 text-sm font-medium", style: { color: mod.accent }, children: [t('moduleSelection.openModule'), _jsx(ArrowRight, { className: "w-4 h-4" })] })] }) })] }) }, mod.id));
                            }) }))] }) })] }));
}
