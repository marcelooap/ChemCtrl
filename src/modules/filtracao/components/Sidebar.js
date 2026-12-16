import { jsx as _jsx } from "react/jsx-runtime";
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Filter, LayoutDashboard, Package } from 'lucide-react';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { canAccessRoute } from '@industrializacao/lib/permissions';
import { APP_MODULE_IDS, getSidebarNavSpec } from '@industrializacao/lib/rbac/permissionCatalog';
import ModuleSidebar from '@shared/components/layout/ModuleSidebar';
const ICONS = {
    LayoutDashboard,
    Filter,
    Package,
};
function resolveIcon(name) {
    return ICONS[name] || Filter;
}
export default function Sidebar({ collapsed, setCollapsed }) {
    const { t } = useTranslation();
    const { user } = useInternalAuth();
    const navSpec = useMemo(() => getSidebarNavSpec(APP_MODULE_IDS.FILTRACAO), []);
    const items = useMemo(() => navSpec.map((item) => ({
        ...item,
        label: t(item.labelKey),
        icon: resolveIcon(item.icon),
        end: item.path === '/filtracao',
    })), [navSpec, t]);
    return (_jsx(ModuleSidebar, { collapsed: collapsed, setCollapsed: setCollapsed, logoSrc: "/icons/chemctrl-logo.svg", logoAlt: "ChemCtrl", moduleName: t('sidebar.moduleName'), moduleSubtitle: t('sidebar.filtracaoSubtitle'), items: items, canAccessPath: (path) => canAccessRoute(user, path), showModulesLink: true }));
}
