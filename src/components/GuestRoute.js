import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Navigate, Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { resolvePostLoginRoute } from '@/lib/modules/access';
const DefaultFallback = () => {
    const { t } = useTranslation();
    return (_jsx("div", { className: "fixed inset-0 flex items-center justify-center bg-background", children: _jsxs("div", { className: "text-center", children: [_jsx("div", { className: "w-10 h-10 border-4 border-border border-t-[#2575D1] rounded-full animate-spin mx-auto mb-3" }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('common.loadingApp') })] }) }));
};
/**
 * Gate de rotas públicas (ex.: Login).
 * Se já houver sessão válida, redireciona para seleção de módulo / módulo único.
 */
export default function GuestRoute({ fallback = _jsx(DefaultFallback, {}) }) {
    const { user, loading } = useInternalAuth();
    if (loading) {
        return fallback;
    }
    if (user) {
        return _jsx(Navigate, { to: resolvePostLoginRoute(user), replace: true });
    }
    return _jsx(Outlet, {});
}
