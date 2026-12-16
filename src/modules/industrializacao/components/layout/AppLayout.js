import { jsx as _jsx } from "react/jsx-runtime";
import React, { useEffect, useMemo } from 'react';
import { useLocation, Navigate } from 'react-router-dom';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import Sidebar from './Sidebar';
import { canAccessRoute, isReadOnly, getRoleLabel } from '@industrializacao/lib/permissions';
import AppShell from '@shared/components/layout/AppShell';
import { SystemManualMenu } from '@industrializacao/components/user/SystemManualMenu';
import { reconcileStuckEnvaseProductions } from '@industrializacao/lib/envaseCompletion';
import { createSupabaseEntities } from '@industrializacao/api/supabaseClient';
import { SaidaNovasProvider } from '@transbordo/context/SaidaNovasContext';
import { ValidacaoNovasProvider } from '@transbordo/context/ValidacaoNovasContext';
/** Rotina de autocorreção: no máximo 1x a cada 10 min por usuário (evita refazer N consultas a cada remontagem). */
const ENVASE_RECONCILE_INTERVAL_MS = 10 * 60 * 1000;
/** Adia a rotina para não competir com as consultas de abertura da tela. */
const ENVASE_RECONCILE_DELAY_MS = 4000;
let lastEnvaseReconcile = { userKey: '', at: 0 };
export default function AppLayout() {
    const { user } = useInternalAuth();
    const location = useLocation();
    const userKey = user ? String(user.id ?? user.email ?? 'session') : '';
    useEffect(() => {
        if (!userKey)
            return undefined;
        const sameUserRecently = lastEnvaseReconcile.userKey === userKey &&
            Date.now() - lastEnvaseReconcile.at < ENVASE_RECONCILE_INTERVAL_MS;
        if (sameUserRecently)
            return undefined;
        const timer = setTimeout(() => {
            lastEnvaseReconcile = { userKey, at: Date.now() };
            reconcileStuckEnvaseProductions(createSupabaseEntities());
        }, ENVASE_RECONCILE_DELAY_MS);
        return () => clearTimeout(timer);
    }, [userKey]);
    const readOnly = user ? isReadOnly(user, location.pathname) : false;
    const outletContext = useMemo(() => ({ user, isReadOnly: readOnly }), [user, readOnly]);
    const topBarProps = useMemo(() => ({
        userMenuExtras: user?.tipo === 'externo' ? null : _jsx(SystemManualMenu, {}),
        getRoleLabel,
    }), [user?.tipo]);
    if (!user) {
        return _jsx(Navigate, { to: "/login", replace: true });
    }
    if (location.pathname !== '/acesso-negado' && !canAccessRoute(user, location.pathname)) {
        return _jsx(Navigate, { to: "/acesso-negado", replace: true, state: { from: location.pathname } });
    }
    return (_jsx(SaidaNovasProvider, { onlyIndustrializacao: true, children: _jsx(ValidacaoNovasProvider, { onlyIndustrializacao: true, children: _jsx(AppShell, { sidebar: ({ collapsed, setCollapsed }) => (_jsx(Sidebar, { collapsed: collapsed, setCollapsed: setCollapsed, user: user })), topBarProps: topBarProps, outletContext: outletContext, requireAuth: false, contentClassName: "overflow-y-auto" }) }) }));
}
