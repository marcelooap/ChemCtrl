import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { lazy } from 'react';
import { Route, Routes, Navigate } from 'react-router-dom';
import MainLayout from '@filtracao/layouts/MainLayout';
const AcessoNegado = lazy(() => import('@industrializacao/pages/AcessoNegado'));
const Home = lazy(() => import('@filtracao/pages/Home'));
const Filtracao = lazy(() => import('@filtracao/pages/Filtracao'));
const Insumos = lazy(() => import('@filtracao/pages/Insumos'));
/**
 * Rotas internas do módulo Filtração, montadas em `/filtracao/*`.
 */
export default function FiltracaoRoutes() {
    return (_jsxs(Routes, { children: [_jsxs(Route, { element: _jsx(MainLayout, {}), children: [_jsx(Route, { path: "acesso-negado", element: _jsx(AcessoNegado, {}) }), _jsx(Route, { index: true, element: _jsx(Home, {}) }), _jsx(Route, { path: "operacoes", element: _jsx(Filtracao, {}) }), _jsx(Route, { path: "insumos", element: _jsx(Insumos, {}) })] }), _jsx(Route, { path: "*", element: _jsx(Navigate, { to: "/filtracao", replace: true }) })] }));
}
