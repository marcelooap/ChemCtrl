import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { Outlet, Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useInternalAuth, WELCOME_SESSION_KEY } from '@/lib/InternalAuthContext';
import WelcomeModal from '@/components/WelcomeModal';
import { safeSessionStorage } from '@/lib/safeStorage';
function isWelcomePending() {
    return safeSessionStorage.getItem(WELCOME_SESSION_KEY) === '1';
}
const DefaultFallback = () => {
    const { t } = useTranslation();
    return (_jsx("div", { className: "fixed inset-0 flex items-center justify-center bg-background", children: _jsxs("div", { className: "text-center", children: [_jsx("div", { className: "w-10 h-10 border-4 border-border border-t-[#2575D1] rounded-full animate-spin mx-auto mb-3" }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('common.loadingApp') })] }) }));
};
/**
 * Gate de rotas autenticadas da plataforma.
 * Sem sessão válida → Login. Com sessão → renderiza as rotas filhas (Outlet).
 */
export default function ProtectedRoute({ fallback = _jsx(DefaultFallback, {}), unauthenticatedElement }) {
    const { user, loading } = useInternalAuth();
    const location = useLocation();
    const [showWelcome, setShowWelcome] = useState(isWelcomePending);
    useEffect(() => {
        if (!user || !isWelcomePending())
            return;
        setShowWelcome(true);
    }, [user]);
    const closeWelcome = () => {
        safeSessionStorage.removeItem(WELCOME_SESSION_KEY);
        setShowWelcome(false);
    };
    if (loading) {
        return fallback;
    }
    if (!user) {
        return (unauthenticatedElement ?? (_jsx(Navigate, { to: "/login", replace: true, state: { from: location.pathname } })));
    }
    return (_jsxs(_Fragment, { children: [_jsx(Outlet, {}), showWelcome ? _jsx(WelcomeModal, { user: user, onClose: closeWelcome }) : null] }));
}
