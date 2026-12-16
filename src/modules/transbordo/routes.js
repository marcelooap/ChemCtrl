import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { lazy } from 'react';
import { Route, Routes, Navigate } from 'react-router-dom';
import MainLayout from '@transbordo/layouts/MainLayout';
const AcessoNegado = lazy(() => import('@industrializacao/pages/AcessoNegado'));
const Home = lazy(() => import('@transbordo/pages/Home'));
const Dashboard = lazy(() => import('@transbordo/pages/Dashboard'));
const Entrada = lazy(() => import('@transbordo/pages/Entrada'));
const Transbordo = lazy(() => import('@transbordo/pages/Transbordo'));
const Validacao = lazy(() => import('@transbordo/pages/Validacao'));
const Cadastro = lazy(() => import('@transbordo/pages/Cadastro'));
const Vasilhames = lazy(() => import('@transbordo/pages/Vasilhames'));
const Tankagem = lazy(() => import('@transbordo/pages/Tankagem'));
const Saida = lazy(() => import('@transbordo/pages/Saida'));
const SaidaForm = lazy(() => import('@transbordo/pages/SaidaForm'));
const SaidaView = lazy(() => import('@transbordo/pages/SaidaView'));
const Estoque = lazy(() => import('@transbordo/pages/Estoque'));
const EstoqueEnvio = lazy(() => import('@transbordo/pages/EstoqueEnvio'));
/**
 * Rotas internas do ChemFlow, montadas em `/chemflow/*`.
 * Paths relativos (sem `/` inicial) e `index` para a Home — padrão correto
 * de descendant routes do React Router 6.
 * Páginas em lazy; Suspense fica no AppShell (mantém sidebar/topbar sem piscar).
 */
export default function ChemFlowRoutes() {
    return (_jsxs(Routes, { children: [_jsx(Route, { path: "filtracao", element: _jsx(Navigate, { to: "/filtracao", replace: true }) }), _jsxs(Route, { element: _jsx(MainLayout, {}), children: [_jsx(Route, { path: "acesso-negado", element: _jsx(AcessoNegado, {}) }), _jsx(Route, { index: true, element: _jsx(Home, {}) }), _jsx(Route, { path: "dashboard", element: _jsx(Dashboard, {}) }), _jsx(Route, { path: "cadastro", element: _jsx(Cadastro, {}) }), _jsx(Route, { path: "entrada", element: _jsx(Entrada, {}) }), _jsx(Route, { path: "saida", element: _jsx(Saida, {}) }), _jsx(Route, { path: "saida/novo", element: _jsx(SaidaForm, {}) }), _jsx(Route, { path: "saida/editar/:id", element: _jsx(SaidaForm, {}) }), _jsx(Route, { path: "saida/visualizar/:id", element: _jsx(SaidaView, {}) }), _jsx(Route, { path: "transbordo", element: _jsx(Transbordo, {}) }), _jsx(Route, { path: "validacao", element: _jsx(Validacao, {}) }), _jsx(Route, { path: "vasilhames", element: _jsx(Vasilhames, {}) }), _jsx(Route, { path: "estoque", element: _jsx(Estoque, {}) }), _jsx(Route, { path: "estoque-envio", element: _jsx(EstoqueEnvio, {}) }), _jsx(Route, { path: "tankagem", element: _jsx(Tankagem, {}) })] }), _jsx(Route, { path: "*", element: _jsx(Navigate, { to: "/chemflow", replace: true }) })] }));
}
