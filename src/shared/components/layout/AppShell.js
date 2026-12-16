import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { memo, useMemo, useState } from 'react';
import { Outlet, Navigate, useLocation } from 'react-router-dom';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { AppTopBar } from '@shared/components/layout/AppTopBar';
import PageSuspense from '@shared/components/layout/PageSuspense';
/** Isola o Outlet: providers de badge/realtime acima não re-renderizam a página. */
const MemoOutlet = memo(function MemoOutlet({ context }) {
    const location = useLocation();
    return (_jsx(PageSuspense, { children: _jsx("div", { className: "flex min-h-0 flex-1 flex-col", children: _jsx(Outlet, { context: context }) }, location.pathname) }));
});
/**
 * Shared application chrome: fixed sidebar + topbar + scrollable main.
 * Modules pass their own Sidebar element; page content comes from <Outlet />.
 * Auto-recolhimento da sidebar (3s apos o mouse sair) fica em ModuleSidebar.
 */
export default function AppShell({ sidebar, topBarProps, banner = null, outletContext, requireAuth = true, 
/** Tailwind overflow class for the page content area. */
contentClassName = 'overflow-y-auto', }) {
    const { user } = useInternalAuth();
    const [collapsed, setCollapsed] = useState(true);
    const fallbackOutletContext = useMemo(() => ({ user }), [user]);
    const resolvedOutletContext = outletContext ?? fallbackOutletContext;
    if (requireAuth && !user) {
        return _jsx(Navigate, { to: "/login", replace: true });
    }
    const sidebarProps = {
        collapsed,
        setCollapsed,
        user,
    };
    const sidebarNode = typeof sidebar === 'function'
        ? sidebar(sidebarProps)
        : React.isValidElement(sidebar)
            ? React.cloneElement(sidebar, sidebarProps)
            : null;
    return (_jsxs("div", { className: "h-screen overflow-hidden bg-background", children: [sidebarNode, _jsx("main", { className: `flex flex-col h-screen min-h-0 transition-[margin-left] duration-200 ease-out ${collapsed ? 'ml-16' : 'ml-64'}`, children: _jsxs("div", { className: "flex flex-col flex-1 min-h-0 p-4 sm:p-6 w-full overflow-hidden", children: [_jsx(AppTopBar, { ...(topBarProps || {}) }), banner, _jsx("div", { className: `flex min-h-0 flex-1 flex-col ${contentClassName}`, children: _jsx(MemoOutlet, { context: resolvedOutletContext }) })] }) })] }));
}
