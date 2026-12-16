import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Navigate, useLocation } from 'react-router-dom';
import AppShell from '@shared/components/layout/AppShell';
import Sidebar from '@filtracao/components/Sidebar';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { canAccessRoute } from '@industrializacao/lib/permissions';
import { isChemFlowConfigured, CHEMFLOW_CONFIG_ERROR, } from '@/services/supabase/chemflow';
const EMPTY_TOP_BAR_PROPS = {};
export default function MainLayout() {
    const { user } = useInternalAuth();
    const location = useLocation();
    if (user && !canAccessRoute(user, location.pathname)) {
        return _jsx(Navigate, { to: "/filtracao/acesso-negado", replace: true, state: { from: location.pathname } });
    }
    const banner = !isChemFlowConfigured ? (_jsxs("div", { role: "alert", className: "mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-100", children: [_jsx("p", { className: "font-medium", children: "Filtra\u00E7\u00E3o sem conex\u00E3o com o banco" }), _jsx("p", { className: "mt-1 opacity-90", children: CHEMFLOW_CONFIG_ERROR })] })) : null;
    return (_jsx(AppShell, { sidebar: ({ collapsed, setCollapsed }) => (_jsx(Sidebar, { collapsed: collapsed, setCollapsed: setCollapsed })), banner: banner, contentClassName: "overflow-hidden", topBarProps: EMPTY_TOP_BAR_PROPS }));
}
