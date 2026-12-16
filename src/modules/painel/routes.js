import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { lazy } from 'react';
import { Route, Routes, Navigate } from 'react-router-dom';
import AdminRoute from '@/components/AdminRoute';
import MainLayout from '@painel/layouts/MainLayout';
import ScreenAccessRoute from '@/components/ScreenAccessRoute';
import OrdemTransbordoRelatorioRoute from '@/components/OrdemTransbordoRelatorioRoute';
import PageSuspense from '@shared/components/layout/PageSuspense';
const Home = lazy(() => import('@painel/pages/Home'));
const Configuracao = lazy(() => import('@painel/pages/configuracao/Configuracao'));
const Operadores = lazy(() => import('@painel/pages/configuracao/Operadores'));
const Etiquetas = lazy(() => import('@painel/pages/configuracao/Etiquetas'));
const ChecklistExpedicao = lazy(() => import('@painel/pages/configuracao/ChecklistExpedicao'));
const DestinoCarregamentos = lazy(() => import('@painel/pages/configuracao/DestinoCarregamentos'));
const JustificativasAtraso = lazy(() => import('@painel/pages/configuracao/JustificativasAtraso'));
const Misturadores = lazy(() => import('@painel/pages/configuracao/Misturadores'));
const Dashboard = lazy(() => import('@painel/pages/Dashboard'));
const Faturamento = lazy(() => import('@painel/pages/Faturamento'));
const FaturamentoVasilhames = lazy(() => import('@painel/pages/FaturamentoVasilhames'));
const LogisticaAgendamentos = lazy(() => import('@painel/pages/logistica/Agendamentos'));
const LogisticaCarregamentos = lazy(() => import('@painel/pages/logistica/Carregamentos'));
const LogisticaRecebimento = lazy(() => import('@painel/pages/logistica/Recebimento'));
const OrdemTransbordo = lazy(() => import('@painel/pages/operacional/OrdemTransbordo'));
const OrdemTransbordoRelatorio = lazy(() => import('@painel/pages/operacional/OrdemTransbordoRelatorio'));
const QuitacaoOT = lazy(() => import('@painel/pages/operacional/QuitacaoOT'));
const OperacionalEstoque = lazy(() => import('@painel/pages/operacional/Estoque'));
const ReservarMaterial = lazy(() => import('@painel/pages/comercial/ReservarMaterial'));
const SolicitacoesSaida = lazy(() => import('@painel/pages/comercial/SolicitacoesSaida'));
const SolicitacaoSaidaForm = lazy(() => import('@painel/pages/comercial/SolicitacaoSaidaForm'));
const SolicitacaoSaidaView = lazy(() => import('@painel/pages/comercial/SolicitacaoSaidaView'));
const Agendamentos = lazy(() => import('@painel/pages/comercial/Agendamentos'));
const Usuarios = lazy(() => import('@industrializacao/pages/Usuarios'));
const Permissoes = lazy(() => import('@painel/pages/Permissoes'));
/**
 * Rotas internas do Painel, montadas em `/painel/*`.
 * Sem RealtimeProvider global da Industrialização (evita assinar todas as
 * tabelas Ind no hub). Telas usam `usePainelRealtimeReload` com fontes
 * seletivas; `MainLayout` monta `SaidaNovasProvider` para Solicitações.
 * Páginas em lazy; Suspense fica no AppShell (mantém sidebar/topbar sem piscar).
 */
export default function PainelRoutes() {
    return (_jsxs(Routes, { children: [_jsxs(Route, { element: _jsx(MainLayout, {}), children: [_jsx(Route, { index: true, element: _jsx(Navigate, { to: "home", replace: true }) }), _jsx(Route, { path: "home", element: _jsx(Home, {}) }), _jsx(Route, { path: "comercial", element: _jsx(Navigate, { to: "/painel/comercial/reservar-material", replace: true }) }), _jsx(Route, { path: "logistica", element: _jsx(Navigate, { to: "/painel/logistica/agendamentos", replace: true }) }), _jsx(Route, { path: "operacional", element: _jsx(Navigate, { to: "/painel/operacional/ordem-transbordo", replace: true }) }), _jsx(Route, { path: "comercial/composicao-carga", element: _jsx(Navigate, { to: "/painel/comercial/agendamentos", replace: true }) }), _jsx(Route, { path: "comercial/composicao-carga/*", element: _jsx(Navigate, { to: "/painel/comercial/agendamentos", replace: true }) }), _jsxs(Route, { element: _jsx(ScreenAccessRoute, {}), children: [_jsx(Route, { path: "dashboard", element: _jsx(Dashboard, {}) }), _jsx(Route, { path: "faturamento", element: _jsx(Navigate, { to: "/painel/faturamento/embalados", replace: true }) }), _jsx(Route, { path: "faturamento/embalados", element: _jsx(Faturamento, {}) }), _jsx(Route, { path: "faturamento/vasilhames", element: _jsx(FaturamentoVasilhames, {}) }), _jsx(Route, { path: "configuracao", element: _jsx(Configuracao, {}) }), _jsx(Route, { path: "configuracao/operadores", element: _jsx(Operadores, {}) }), _jsx(Route, { path: "configuracao/etiquetas", element: _jsx(Etiquetas, {}) }), _jsx(Route, { path: "configuracao/checklist-expedicao", element: _jsx(ChecklistExpedicao, {}) }), _jsx(Route, { path: "configuracao/destino-carregamentos", element: _jsx(DestinoCarregamentos, {}) }), _jsx(Route, { path: "configuracao/justificativas-atraso", element: _jsx(JustificativasAtraso, {}) }), _jsx(Route, { path: "configuracao/misturadores", element: _jsx(Misturadores, {}) }), _jsx(Route, { path: "comercial/reservar-material", element: _jsx(ReservarMaterial, {}) }), _jsx(Route, { path: "comercial/solicitacoes-saida", element: _jsx(SolicitacoesSaida, {}) }), _jsx(Route, { path: "comercial/solicitacoes-saida/novo", element: _jsx(SolicitacaoSaidaForm, {}) }), _jsx(Route, { path: "comercial/solicitacoes-saida/editar/:id", element: _jsx(SolicitacaoSaidaForm, {}) }), _jsx(Route, { path: "comercial/solicitacoes-saida/visualizar/:id", element: _jsx(SolicitacaoSaidaView, {}) }), _jsx(Route, { path: "comercial/agendamentos", element: _jsx(Agendamentos, {}) }), _jsx(Route, { path: "logistica/agendamentos", element: _jsx(LogisticaAgendamentos, {}) }), _jsx(Route, { path: "logistica/carregamentos", element: _jsx(LogisticaCarregamentos, {}) }), _jsx(Route, { path: "logistica/recebimento", element: _jsx(LogisticaRecebimento, {}) }), _jsx(Route, { path: "operacional/ordem-transbordo", element: _jsx(OrdemTransbordo, {}) }), _jsx(Route, { path: "operacional/estoque", element: _jsx(OperacionalEstoque, {}) }), _jsx(Route, { path: "operacional/quitacao-ot", element: _jsx(Navigate, { to: "/painel/quitacao-ot", replace: true }) }), _jsx(Route, { path: "quitacao-ot", element: _jsx(QuitacaoOT, {}) })] }), _jsxs(Route, { element: _jsx(AdminRoute, {}), children: [_jsx(Route, { path: "usuarios", element: _jsx(Usuarios, {}) }), _jsx(Route, { path: "permissoes", element: _jsx(Permissoes, {}) }), _jsx(Route, { path: "perfis", element: _jsx(Navigate, { to: "/painel/permissoes", replace: true }) })] })] }), _jsxs(Route, { element: _jsx(OrdemTransbordoRelatorioRoute, {}), children: [_jsx(Route, { path: "operacional/ordem-transbordo/relatorio/:destino/:id", element: _jsx(PageSuspense, { children: _jsx(OrdemTransbordoRelatorio, {}) }) }), _jsx(Route, { path: "logistica/recebimento/relatorio/:destino/:id", element: _jsx(PageSuspense, { children: _jsx(OrdemTransbordoRelatorio, {}) }) })] }), _jsx(Route, { path: "*", element: _jsx(Navigate, { to: "/painel/home", replace: true }) })] }));
}
