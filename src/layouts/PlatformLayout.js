import { jsx as _jsx } from "react/jsx-runtime";
import AppShell from '@shared/components/layout/AppShell';
import PlatformSidebar from '@/components/layout/PlatformSidebar';
/**
 * Shell da plataforma ChemCtrl (hub pós-login): sidebar + topbar + Outlet.
 */
export default function PlatformLayout() {
    return (_jsx(AppShell, { sidebar: ({ collapsed, setCollapsed }) => (_jsx(PlatformSidebar, { collapsed: collapsed, setCollapsed: setCollapsed })), contentClassName: "overflow-y-auto" }));
}
