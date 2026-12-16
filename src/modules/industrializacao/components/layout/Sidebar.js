import { jsx as _jsx } from "react/jsx-runtime";
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { LayoutDashboard, BarChart3, Package, ClipboardList, BookOpen, Plus, Factory, ListOrdered, Shield, FlaskConical, FileCheck, Award, Box, Cylinder, ArrowRightLeft, Truck, Users, Building2, Warehouse, ClipboardCheck, CalendarDays, ShieldCheck, Microscope, PackagePlus, Filter, } from 'lucide-react';
import { canAccessRoute, getUserClient, hasSectionAccess, } from '@industrializacao/lib/permissions';
import { getSidebarNavSpec } from '@industrializacao/lib/rbac/permissionCatalog';
import ModuleSidebar from '@shared/components/layout/ModuleSidebar';
import { useSaidaNovasCount } from '@transbordo/context/SaidaNovasContext';
import { useValidacaoNovasCount } from '@transbordo/context/ValidacaoNovasContext';
import { SAIDA_PATH_INDUSTRIALIZACAO } from '@transbordo/lib/saidaNovas';
import { VALIDACAO_PATH_INDUSTRIALIZACAO } from '@transbordo/lib/validacaoNovas';
const ICONS = {
    LayoutDashboard,
    BarChart3,
    Package,
    ClipboardList,
    BookOpen,
    Plus,
    Factory,
    ListOrdered,
    Shield,
    FlaskConical,
    FileCheck,
    Award,
    Box,
    Cylinder,
    ArrowRightLeft,
    Truck,
    Users,
    Building2,
    Warehouse,
    ClipboardCheck,
    CalendarDays,
    ShieldCheck,
    Microscope,
};
function resolveIcon(name) {
    return ICONS[name] || LayoutDashboard;
}
export default function Sidebar({ collapsed, setCollapsed, user }) {
    const { t } = useTranslation();
    const { count: saidaCount } = useSaidaNovasCount();
    const { count: validacaoCount } = useValidacaoNovasCount();
    const navSpec = useMemo(() => getSidebarNavSpec(), []);
    const isExterno = user?.tipo === 'externo';
    const items = useMemo(() => {
        const badgeForPath = (path) => {
            if (path === SAIDA_PATH_INDUSTRIALIZACAO)
                return saidaCount;
            if (path === VALIDACAO_PATH_INDUSTRIALIZACAO)
                return validacaoCount;
            return 0;
        };
        const mapped = navSpec
            .filter((item) => {
            if (!item.children || !item.sectionKey)
                return true;
            return hasSectionAccess(user, item.sectionKey);
        })
            .map((item) => {
            if (item.children) {
                return {
                    ...item,
                    icon: resolveIcon(item.icon),
                    children: item.children.map((child) => ({
                        ...child,
                        icon: resolveIcon(child.icon),
                        badgeCount: badgeForPath(child.path),
                    })),
                };
            }
            return {
                ...item,
                icon: resolveIcon(item.icon),
                badgeCount: badgeForPath(item.path),
            };
        });
        if (isExterno) {
            const portal = mapped.filter((i) => i.path === '/tela-clientes');
            return [
                ...portal,
                {
                    labelKey: 'sidebar.clientEntradas',
                    icon: PackagePlus,
                    path: '/clientes/entradas',
                },
                {
                    labelKey: 'sidebar.clientFiltracao',
                    icon: Filter,
                    path: '/clientes/filtracao',
                },
            ];
        }
        return mapped;
    }, [isExterno, navSpec, saidaCount, validacaoCount, user]);
    const resolveLabel = (item) => {
        let label = t(item.labelKey);
        if (isExterno && item.path === '/tela-clientes') {
            const clientName = getUserClient(user)?.trim();
            if (clientName)
                label = clientName;
        }
        return label;
    };
    return (_jsx(ModuleSidebar, { collapsed: collapsed, setCollapsed: setCollapsed, logoSrc: "/icons/chemctrl-logo.svg", logoAlt: "ChemCtrl", moduleName: t('sidebar.moduleName'), moduleSubtitle: t('sidebar.appSubtitle'), items: items, canAccessPath: (path) => canAccessRoute(user, path), resolveLabel: resolveLabel, showModulesLink: !isExterno }));
}
