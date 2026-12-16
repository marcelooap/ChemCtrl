import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import RealtimeProvider from '@industrializacao/components/RealtimeProvider';
import AppLayout from '@industrializacao/components/layout/AppLayout';
const Home = lazy(() => import('@industrializacao/pages/Home'));
const Dashboard = lazy(() => import('@industrializacao/pages/Dashboard'));
const EstoqueCliente = lazy(() => import('@industrializacao/pages/EstoqueCliente'));
const TelaClientes = lazy(() => import('@industrializacao/pages/TelaClientes'));
const ClienteEntradas = lazy(() => import('@industrializacao/pages/ClienteEntradas'));
const ClienteFiltracao = lazy(() => import('@industrializacao/pages/ClienteFiltracao'));
const Estoque = lazy(() => import('@industrializacao/pages/Estoque'));
const Pedidos = lazy(() => import('@industrializacao/pages/Pedidos'));
const Receitas = lazy(() => import('@industrializacao/pages/Receitas'));
const NovaProducao = lazy(() => import('@industrializacao/pages/NovaProducao'));
const OrdensProducao = lazy(() => import('@industrializacao/pages/OrdensProducao'));
const ChecklistProducao = lazy(() => import('@industrializacao/pages/ChecklistProducao'));
const Producoes = lazy(() => import('@industrializacao/pages/Producoes'));
const Ensaios = lazy(() => import('@industrializacao/pages/qualidade/Ensaios'));
const ListaEnsaios = lazy(() => import('@industrializacao/pages/qualidade/ListaEnsaios'));
const ProducoesCQ = lazy(() => import('@industrializacao/pages/qualidade/ProducoesCQ'));
const COA = lazy(() => import('@industrializacao/pages/qualidade/COA'));
const EquipamentosLab = lazy(() => import('@industrializacao/pages/qualidade/EquipamentosLab'));
const Vasilhames = lazy(() => import('@industrializacao/pages/Vasilhames'));
const IndSaida = lazy(() => import('@industrializacao/pages/Saida'));
const IndSaidaForm = lazy(() => import('@industrializacao/pages/SaidaForm'));
const IndSaidaView = lazy(() => import('@industrializacao/pages/SaidaView'));
const Tankagem = lazy(() => import('@industrializacao/pages/Tankagem'));
const Transbordo = lazy(() => import('@industrializacao/pages/Transbordo'));
const Inventario = lazy(() => import('@industrializacao/pages/Inventario'));
const InventarioConferencia = lazy(() => import('@industrializacao/pages/InventarioConferencia'));
const Validacao = lazy(() => import('@industrializacao/pages/Validacao'));
const AcessoNegado = lazy(() => import('@industrializacao/pages/AcessoNegado'));
/**
 * Rotas principais do ChemCtrl, montadas na raiz `/*`.
 * Paths relativos (sem `/` inicial) — padrão de descendant routes do RR6.
 * Páginas em lazy; Suspense fica no AppShell (mantém sidebar/topbar sem piscar).
 */
export default function ChemCtrlRoutes() {
    return (_jsx(RealtimeProvider, { children: _jsxs(Routes, { children: [_jsx(Route, { path: "usuarios", element: _jsx(Navigate, { to: "/painel/usuarios", replace: true }) }), _jsx(Route, { path: "perfis", element: _jsx(Navigate, { to: "/painel/permissoes", replace: true }) }), _jsxs(Route, { element: _jsx(AppLayout, {}), children: [_jsx(Route, { index: true, element: _jsx(Home, {}) }), _jsx(Route, { path: "dashboard", element: _jsx(Dashboard, {}) }), _jsx(Route, { path: "estoque-cliente", element: _jsx(EstoqueCliente, {}) }), _jsx(Route, { path: "tela-clientes", element: _jsx(TelaClientes, {}) }), _jsx(Route, { path: "clientes/entradas", element: _jsx(ClienteEntradas, {}) }), _jsx(Route, { path: "clientes/filtracao", element: _jsx(ClienteFiltracao, {}) }), _jsx(Route, { path: "estoque", element: _jsx(Estoque, {}) }), _jsx(Route, { path: "validacao", element: _jsx(Validacao, {}) }), _jsx(Route, { path: "pedidos", element: _jsx(Pedidos, {}) }), _jsx(Route, { path: "receitas", element: _jsx(Receitas, {}) }), _jsx(Route, { path: "nova-producao", element: _jsx(NovaProducao, {}) }), _jsx(Route, { path: "ordens", element: _jsx(OrdensProducao, {}) }), _jsx(Route, { path: "producao/:id/checklist", element: _jsx(ChecklistProducao, {}) }), _jsx(Route, { path: "producoes", element: _jsx(Producoes, {}) }), _jsx(Route, { path: "qualidade/ensaios", element: _jsx(Ensaios, {}) }), _jsx(Route, { path: "qualidade/lista-ensaios", element: _jsx(ListaEnsaios, {}) }), _jsx(Route, { path: "qualidade/equipamentos", element: _jsx(EquipamentosLab, {}) }), _jsx(Route, { path: "qualidade/producoes", element: _jsx(ProducoesCQ, {}) }), _jsx(Route, { path: "qualidade/coa", element: _jsx(COA, {}) }), _jsx(Route, { path: "vasilhames", element: _jsx(Vasilhames, {}) }), _jsx(Route, { path: "saida", element: _jsx(IndSaida, {}) }), _jsx(Route, { path: "saida/novo", element: _jsx(IndSaidaForm, {}) }), _jsx(Route, { path: "saida/editar/:id", element: _jsx(IndSaidaForm, {}) }), _jsx(Route, { path: "saida/visualizar/:id", element: _jsx(IndSaidaView, {}) }), _jsx(Route, { path: "tankagem", element: _jsx(Tankagem, {}) }), _jsx(Route, { path: "transbordo", element: _jsx(Transbordo, {}) }), _jsx(Route, { path: "inventario", element: _jsx(Inventario, {}) }), _jsx(Route, { path: "inventario/:id", element: _jsx(InventarioConferencia, {}) }), _jsx(Route, { path: "acesso-negado", element: _jsx(AcessoNegado, {}) })] })] }) }));
}
