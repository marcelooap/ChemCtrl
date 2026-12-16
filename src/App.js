import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Suspense, lazy } from 'react';
import { Toaster } from '@shared/components/ui/toaster';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClientInstance } from '@/lib/query-client';
import { BrowserRouter as Router, Route, Routes, Navigate, useLocation } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import ProtectedRoute from '@/components/ProtectedRoute';
import GuestRoute from '@/components/GuestRoute';
import ModuleAccessRoute from '@/components/ModuleAccessRoute';
import ModuleErrorBoundary from '@/components/ModuleErrorBoundary';
import { InternalAuthProvider, useInternalAuth } from '@/lib/InternalAuthContext';
import { PermissionProvider } from '@industrializacao/lib/rbac/PermissionProvider';
import ScrollToTop from './components/ScrollToTop';
import { UpdateProvider } from '@/pwa/context/UpdateProvider';
import { UpdateModal } from '@/pwa/components/UpdateModal';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { TooltipProvider } from '@shared/components/ui/tooltip';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n';
import { MODULE_IDS } from '@/lib/modules/catalog';
// Plataforma
import Login from '@/pages/Login';
import PlaceholderPage from '@/pages/PlaceholderPage';
import PlatformLayout from '@/layouts/PlatformLayout';
// Módulos (lazy) — industrialização também lazy (Onda 3 / bundle)
const ChemCtrlRoutes = lazy(() => import('@industrializacao/routes'));
const ChemFlowRoutes = lazy(() => import('@transbordo/routes'));
const FiltracaoRoutes = lazy(() => import('@filtracao/routes'));
const PainelRoutes = lazy(() => import('@painel/routes'));
const ConsultaPublica = lazy(() => import('@industrializacao/pages/ConsultaPublica'));
const ConsultaPublicaProduto = lazy(() => import('@transbordo/pages/ConsultaPublicaProduto'));
const ConsultaPublicaEntrada = lazy(() => import('@transbordo/pages/ConsultaPublicaEntrada'));
const ConsultaEquipamento = lazy(() => import('@industrializacao/pages/ConsultaEquipamento'));
/** Bookmarks antigos `/chemblend/*` → rotas do ChemCtrl na raiz. */
function LegacyChemblendPrefixRedirect() {
    const { pathname, search, hash } = useLocation();
    const stripped = pathname.replace(/^\/chemblend/, '') || '/';
    const next = stripped.startsWith('/') ? stripped : `/${stripped}`;
    return _jsx(Navigate, { to: `${next}${search}${hash}`, replace: true });
}
function ModuleLoadingFallback() {
    return (_jsx("div", { className: "fixed inset-0 flex items-center justify-center bg-background/80 backdrop-blur-[1px]", children: _jsx("div", { className: "h-7 w-7 animate-spin rounded-full border-2 border-muted-foreground/25 border-t-primary/80" }) }));
}
/** Rotas desconhecidas: sem sessão → Login; com sessão → 404. */
function CatchAllRoute() {
    const { user, loading } = useInternalAuth();
    if (loading) {
        return _jsx(ModuleLoadingFallback, {});
    }
    if (!user) {
        return _jsx(Navigate, { to: "/login", replace: true });
    }
    return _jsx(PageNotFound, {});
}
const AuthenticatedApp = () => {
    return (_jsxs(Routes, { children: [_jsx(Route, { path: "/consulta/:token", element: _jsx(ModuleErrorBoundary, { title: "Consulta p\u00FAblica", homeTo: "/login", children: _jsx(Suspense, { fallback: _jsx(ModuleLoadingFallback, {}), children: _jsx(ConsultaPublica, {}) }) }) }), _jsx(Route, { path: "/consulta-equipamento/:token", element: _jsx(ModuleErrorBoundary, { title: "Consulta de equipamento", homeTo: "/login", children: _jsx(Suspense, { fallback: _jsx(ModuleLoadingFallback, {}), children: _jsx(ConsultaEquipamento, {}) }) }) }), _jsx(Route, { path: "/consulta-entrada/:token", element: _jsx(ModuleErrorBoundary, { title: "Consulta de recebimento", homeTo: "/login", children: _jsx(Suspense, { fallback: _jsx(ModuleLoadingFallback, {}), children: _jsx(ConsultaPublicaEntrada, {}) }) }) }), _jsx(Route, { path: "/consulta-produto/:token", element: _jsx(ModuleErrorBoundary, { title: "Consulta de produto", homeTo: "/login", children: _jsx(Suspense, { fallback: _jsx(ModuleLoadingFallback, {}), children: _jsx(ConsultaPublicaProduto, {}) }) }) }), _jsx(Route, { element: _jsx(GuestRoute, {}), children: _jsx(Route, { path: "/login", element: _jsx(ModuleErrorBoundary, { title: "Login", homeTo: "/login", children: _jsx(Login, {}) }) }) }), _jsxs(Route, { element: _jsx(ProtectedRoute, {}), children: [_jsx(Route, { path: "/selecionar-modulo", element: _jsx(Navigate, { to: "/painel/home", replace: true }) }), _jsx(Route, { path: "/apps", element: _jsx(Navigate, { to: "/painel/home", replace: true }) }), _jsx(Route, { path: "/chemblend/*", element: _jsx(LegacyChemblendPrefixRedirect, {}) }), _jsx(Route, { path: "/chemflow/filtracao", element: _jsx(Navigate, { to: "/filtracao", replace: true }) }), _jsx(Route, { element: _jsx(ModuleAccessRoute, { moduleId: MODULE_IDS.TRANSBORDO }), children: _jsx(Route, { path: "/chemflow/*", element: _jsx(ModuleErrorBoundary, { title: "N\u00E3o foi poss\u00EDvel abrir o Convencional", homeTo: "/painel/home", children: _jsx(Suspense, { fallback: _jsx(ModuleLoadingFallback, {}), children: _jsx(ChemFlowRoutes, {}) }) }) }) }), _jsx(Route, { element: _jsx(ModuleAccessRoute, { moduleId: MODULE_IDS.FILTRACAO }), children: _jsx(Route, { path: "/filtracao/*", element: _jsx(ModuleErrorBoundary, { title: "N\u00E3o foi poss\u00EDvel abrir a Filtra\u00E7\u00E3o", homeTo: "/painel/home", children: _jsx(Suspense, { fallback: _jsx(ModuleLoadingFallback, {}), children: _jsx(FiltracaoRoutes, {}) }) }) }) }), _jsx(Route, { path: "/painel/*", element: _jsx(ModuleErrorBoundary, { title: "N\u00E3o foi poss\u00EDvel abrir o Painel", homeTo: "/painel/home", children: _jsx(Suspense, { fallback: _jsx(ModuleLoadingFallback, {}), children: _jsx(PainelRoutes, {}) }) }) }), _jsxs(Route, { element: _jsx(PlatformLayout, {}), children: [_jsx(Route, { path: "comercial/fichado", element: _jsx(PlaceholderPage, { title: "Fichado" }) }), _jsx(Route, { path: "comercial/solicitar-saida", element: _jsx(PlaceholderPage, { title: "Solicitar sa\u00EDda" }) }), _jsx(Route, { path: "comercial/composicao-carga", element: _jsx(PlaceholderPage, { title: "Composi\u00E7\u00E3o de carga" }) }), _jsx(Route, { path: "faturamento", element: _jsx(PlaceholderPage, { title: "Faturamento" }) }), _jsx(Route, { path: "usuarios/permissoes", element: _jsx(PlaceholderPage, { title: "Controle de permiss\u00E3o" }) })] }), _jsx(Route, { element: _jsx(ModuleAccessRoute, { moduleId: MODULE_IDS.INDUSTRIALIZACAO }), children: _jsx(Route, { path: "/*", element: _jsx(ModuleErrorBoundary, { title: "N\u00E3o foi poss\u00EDvel abrir a Industrializa\u00E7\u00E3o", homeTo: "/painel/home", children: _jsx(Suspense, { fallback: _jsx(ModuleLoadingFallback, {}), children: _jsx(ChemCtrlRoutes, {}) }) }) }) })] }), _jsx(Route, { path: "*", element: _jsx(CatchAllRoute, {}) })] }));
};
function App() {
    return (_jsx(I18nextProvider, { i18n: i18n, children: _jsx(ThemeProvider, { children: _jsx(TooltipProvider, { delayDuration: 300, children: _jsxs(QueryClientProvider, { client: queryClientInstance, children: [_jsx(ModuleErrorBoundary, { title: "ChemCtrl", homeTo: "/login", children: _jsxs(Router, { future: {
                                    // Navegação em transition: mantém a tela atual até a próxima estar pronta
                                    // (evita fallback/piscar do Suspense em rotas lazy).
                                    v7_startTransition: true,
                                }, children: [_jsx(ScrollToTop, {}), _jsx(InternalAuthProvider, { children: _jsx(PermissionProvider, { children: _jsxs(UpdateProvider, { children: [_jsx(AuthenticatedApp, {}), _jsx(UpdateModal, {})] }) }) })] }) }), _jsx(Toaster, {})] }) }) }) }));
}
export default App;
