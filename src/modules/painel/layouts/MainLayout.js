import { jsx as _jsx } from "react/jsx-runtime";
import { useMemo } from 'react';
import { Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Home, LayoutDashboard, Receipt, Briefcase, Truck, Users, Shield, PackagePlus, ClipboardList, Calendar, CalendarClock, PackageCheck, Inbox, Settings, Container, ArrowLeftRight, ClipboardCheck, Warehouse, } from 'lucide-react';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { canAccessRoute, hasSectionAccess, isAdminUser, } from '@industrializacao/lib/permissions';
import { SECTION_ACCESS_KEYS } from '@industrializacao/lib/rbac/permissionCatalog';
import AppShell from '@shared/components/layout/AppShell';
import ModuleSidebar from '@shared/components/layout/ModuleSidebar';
import { SaidaNovasProvider } from '@transbordo/context/SaidaNovasContext';
/**
 * Layout do Painel — hub de módulos para usuários internos.
 * Telas de negócio seguem permissões individuais; Usuários/Permissões ficam para admin.
 * Usuários externos não acessam o Painel.
 */
export default function MainLayout() {
    const { t } = useTranslation();
    const { user } = useInternalAuth();
    const admin = isAdminUser(user);
    const items = useMemo(() => {
        const base = [
            { path: '/painel/home', label: t('painel.nav.home'), icon: Home, end: true },
        ];
        const business = [
            { path: '/painel/dashboard', label: t('painel.nav.dashboard'), icon: LayoutDashboard },
            {
                groupId: 'faturamento',
                label: t('painel.nav.faturamento'),
                icon: Receipt,
                children: [
                    {
                        path: '/painel/faturamento/embalados',
                        label: t('painel.nav.faturamentoEmbalados'),
                        icon: PackageCheck,
                    },
                    {
                        path: '/painel/faturamento/vasilhames',
                        label: t('painel.nav.faturamentoVasilhames'),
                        icon: Container,
                    },
                ],
            },
            {
                groupId: 'comercial',
                label: t('painel.nav.comercial'),
                icon: Briefcase,
                children: [
                    {
                        path: '/painel/comercial/reservar-material',
                        label: t('painel.nav.reservarMaterial'),
                        icon: PackagePlus,
                    },
                    {
                        path: '/painel/comercial/solicitacoes-saida',
                        label: t('painel.nav.solicitacoesSaida'),
                        icon: ClipboardList,
                    },
                    {
                        path: '/painel/comercial/agendamentos',
                        label: t('painel.nav.agendamentos'),
                        icon: Calendar,
                    },
                ],
            },
            {
                groupId: 'logistica',
                label: t('painel.nav.logistica'),
                icon: Truck,
                children: [
                    {
                        path: '/painel/logistica/agendamentos',
                        label: t('painel.nav.logisticaAgendamentos'),
                        icon: CalendarClock,
                    },
                    {
                        path: '/painel/logistica/carregamentos',
                        label: t('painel.nav.logisticaCarregamentos'),
                        icon: PackageCheck,
                    },
                    {
                        path: '/painel/logistica/recebimento',
                        label: t('painel.nav.logisticaRecebimento'),
                        icon: Inbox,
                    },
                ],
            },
            {
                groupId: 'operacional',
                label: t('painel.nav.operacional'),
                icon: Container,
                children: [
                    {
                        path: '/painel/operacional/ordem-transbordo',
                        label: t('painel.nav.ordemTransbordo'),
                        icon: ArrowLeftRight,
                    },
                    {
                        path: '/painel/operacional/estoque',
                        label: t('painel.nav.estoque'),
                        icon: Warehouse,
                    },
                ],
            },
            {
                path: '/painel/quitacao-ot',
                label: t('painel.nav.quitacaoOt'),
                icon: ClipboardCheck,
            },
        ];
        const adminItems = admin && hasSectionAccess(user, SECTION_ACCESS_KEYS.usersPermissions)
            ? [{
                    groupId: 'usersPermissions',
                    sectionKey: SECTION_ACCESS_KEYS.usersPermissions,
                    label: t('painel.nav.usersAndPermissions'),
                    icon: Users,
                    children: [
                        { path: '/painel/usuarios', label: t('painel.nav.users'), icon: Users },
                        { path: '/painel/permissoes', label: t('painel.nav.permissions'), icon: Shield },
                    ],
                }]
            : [];
        const configItem = hasSectionAccess(user, SECTION_ACCESS_KEYS.configuracao)
            ? {
                path: '/painel/configuracao',
                sectionKey: SECTION_ACCESS_KEYS.configuracao,
                label: t('painel.nav.configuracao'),
                icon: Settings,
            }
            : null;
        const withSectionKeys = business.map((item) => {
            if (!item.groupId)
                return item;
            const sectionKey = SECTION_ACCESS_KEYS[item.groupId] || null;
            return { ...item, sectionKey };
        }).filter((item) => {
            if (!item.sectionKey)
                return true;
            return hasSectionAccess(user, item.sectionKey);
        });
        return [...base, ...withSectionKeys, ...adminItems, ...(configItem ? [configItem] : [])];
    }, [t, admin, user]);
    if (user?.tipo === 'externo') {
        return _jsx(Navigate, { to: "/tela-clientes", replace: true });
    }
    return (_jsx(SaidaNovasProvider, { channelKey: "painel", children: _jsx(AppShell, { contentClassName: "overflow-hidden", sidebar: ({ collapsed, setCollapsed }) => (_jsx(ModuleSidebar, { collapsed: collapsed, setCollapsed: setCollapsed, logoSrc: "/icons/chemctrl-logo.svg", logoAlt: "ChemCtrl", moduleName: t('sidebar.moduleName'), moduleSubtitle: t('painel.subtitle'), items: items, canAccessPath: (path) => path === '/painel/home' || canAccessRoute(user, path), showModulesLink: false })) }) }));
}
