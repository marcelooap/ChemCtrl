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
  return (
    <Routes>
      <Route element={<MainLayout />}>
        <Route path="acesso-negado" element={<AcessoNegado />} />
        <Route index element={<Home />} />
        <Route path="operacoes" element={<Filtracao />} />
        <Route path="insumos" element={<Insumos />} />
      </Route>
      <Route path="*" element={<Navigate to="/filtracao" replace />} />
    </Routes>
  );
}
