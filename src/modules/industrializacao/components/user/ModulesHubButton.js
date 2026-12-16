import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRightLeft, Factory, Filter, LayoutDashboard, LayoutGrid, LayoutList, } from 'lucide-react';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { isAdminUser } from '@industrializacao/lib/permissions';
import { getAccessibleModules, resolveModuleEntryRoute } from '@/lib/modules/access';
import { getModuleByRoute, MODULE_IDS } from '@/lib/modules/catalog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, } from '@shared/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger, } from '@shared/components/ui/tooltip';
import { cn } from '@shared/lib/utils';
const ICONS = {
    Factory,
    ArrowRightLeft,
    Filter,
    [MODULE_IDS.INDUSTRIALIZACAO]: Factory,
    [MODULE_IDS.TRANSBORDO]: ArrowRightLeft,
    [MODULE_IDS.FILTRACAO]: Filter,
};
/** Atalho para módulos autorizados + Painel (admin) a partir da Industrialização. */
export function ModulesHubButton() {
    const { t } = useTranslation();
    const { user } = useInternalAuth();
    const { pathname } = useLocation();
    const accessible = useMemo(() => getAccessibleModules(user), [user]);
    const admin = isAdminUser(user);
    if (user?.tipo === 'externo')
        return null;
    if (!accessible.length && !admin)
        return null;
    return (_jsxs(DropdownMenu, { children: [_jsxs(Tooltip, { children: [_jsx(TooltipTrigger, { asChild: true, children: _jsx(DropdownMenuTrigger, { asChild: true, children: _jsx("button", { type: "button", "aria-label": t('painel.modules.switch'), className: cn('inline-flex h-9 w-9 items-center justify-center rounded-lg', 'text-muted-foreground hover:text-foreground hover:bg-accent/80', 'transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring'), children: _jsx(LayoutGrid, { className: "h-4 w-4" }) }) }) }), _jsx(TooltipContent, { side: "bottom", align: "end", children: t('painel.modules.switch') })] }), _jsxs(DropdownMenuContent, { align: "end", className: "w-56", children: [_jsx(DropdownMenuItem, { asChild: true, children: _jsxs(Link, { to: "/painel/home", className: "flex items-center gap-2 cursor-pointer", children: [_jsx(LayoutList, { className: "h-4 w-4 shrink-0" }), t('moduleSelection.navSelect')] }) }), _jsx(DropdownMenuSeparator, {}), accessible.map((mod) => {
                        const Icon = ICONS[mod.icon] || ICONS[mod.id] || LayoutGrid;
                        const active = getModuleByRoute(pathname)?.id === mod.id;
                        return (_jsx(DropdownMenuItem, { asChild: true, children: _jsxs(Link, { to: resolveModuleEntryRoute(user, mod.id), className: cn('flex items-center gap-2 cursor-pointer', active ? 'bg-accent' : ''), children: [_jsx(Icon, { className: "h-4 w-4 shrink-0" }), t(mod.titleKey)] }) }, mod.id));
                    }), admin && (_jsxs(_Fragment, { children: [_jsx(DropdownMenuSeparator, {}), _jsx(DropdownMenuItem, { asChild: true, children: _jsxs(Link, { to: "/painel/home", className: cn('flex items-center gap-2 cursor-pointer', pathname.startsWith('/painel') ? 'bg-accent' : ''), children: [_jsx(LayoutDashboard, { className: "h-4 w-4 shrink-0" }), t('painel.modules.painel')] }) })] }))] })] }));
}
