import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, LogOut, PanelLeft, PanelLeftClose } from 'lucide-react';
import { cn } from '@shared/lib/utils';
import { useInternalAuth } from '@/lib/InternalAuthContext';
export function SidebarFooter({ collapsed, onToggleCollapse, showModulesLink = true, }) {
    const { t } = useTranslation();
    const { logout } = useInternalAuth();
    return (_jsxs("div", { className: "border-t border-white/10 p-3 shrink-0 space-y-1", children: [showModulesLink && (_jsxs(Link, { to: "/painel/home", title: collapsed ? t('moduleSelection.navSelect') : undefined, className: cn('flex items-center gap-2 w-full rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-colors', collapsed ? 'justify-center px-0 py-2' : 'px-2 py-1.5'), children: [_jsx(ArrowLeft, { className: "w-4 h-4 shrink-0" }), _jsx("span", { className: cn('text-sm font-medium whitespace-nowrap transition-all duration-200 overflow-hidden', collapsed ? 'max-w-0 opacity-0' : 'max-w-[10rem] opacity-100'), children: t('moduleSelection.navSelect') })] })), _jsxs("div", { className: cn('flex items-center gap-2', collapsed ? 'justify-center' : 'justify-between px-1'), children: [_jsx("button", { type: "button", onClick: onToggleCollapse, "aria-label": collapsed ? t('sidebar.footer.expand') : t('sidebar.footer.collapse'), className: "w-8 h-8 rounded-lg flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 transition-colors shrink-0", children: collapsed ? (_jsx(PanelLeft, { className: "w-4 h-4" })) : (_jsx(PanelLeftClose, { className: "w-4 h-4" })) }), _jsxs("button", { type: "button", onClick: logout, "aria-label": t('sidebar.footer.logout'), className: cn('flex items-center gap-2 rounded-lg text-white/60 hover:text-red-400 hover:bg-white/10 transition-all duration-200 shrink-0 overflow-hidden', collapsed
                            ? 'w-0 opacity-0 p-0 pointer-events-none'
                            : 'w-auto opacity-100 px-2 py-1.5'), children: [_jsx(LogOut, { className: "w-4 h-4 shrink-0" }), _jsx("span", { className: cn('text-sm font-medium whitespace-nowrap transition-all duration-200', collapsed ? 'max-w-0 opacity-0' : 'max-w-[4rem] opacity-100'), children: t('sidebar.footer.logout') })] })] })] }));
}
