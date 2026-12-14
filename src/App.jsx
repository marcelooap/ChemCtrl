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
  return <Navigate to={`${next}${search}${hash}`} replace />;
}

function ModuleLoadingFallback() {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-background/80 backdrop-blur-[1px]">
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-muted-foreground/25 border-t-primary/80" />
    </div>
  );
}

/** Rotas desconhecidas: sem sessão → Login; com sessão → 404. */
function CatchAllRoute() {
  const { user, loading } = useInternalAuth();

  if (loading) {
    return <ModuleLoadingFallback />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <PageNotFound />;
}

const AuthenticatedApp = () => {
  return (
    <Routes>
      {/* Público: consulta por token (industrialização) */}
      <Route
        path="/consulta/:token"
        element={
          <ModuleErrorBoundary title="Consulta pública" homeTo="/login">
            <Suspense fallback={<ModuleLoadingFallback />}>
              <ConsultaPublica />
            </Suspense>
          </ModuleErrorBoundary>
        }
      />
      <Route
        path="/consulta-equipamento/:token"
        element={
          <ModuleErrorBoundary title="Consulta de equipamento" homeTo="/login">
            <Suspense fallback={<ModuleLoadingFallback />}>
              <ConsultaEquipamento />
            </Suspense>
          </ModuleErrorBoundary>
        }
      />
      {/* Público: recebimento do Transbordo (QR da etiqueta de entrada) */}
      <Route
        path="/consulta-entrada/:token"
        element={
          <ModuleErrorBoundary title="Consulta de recebimento" homeTo="/login">
            <Suspense fallback={<ModuleLoadingFallback />}>
              <ConsultaPublicaEntrada />
            </Suspense>
          </ModuleErrorBoundary>
        }
      />
      {/* Público: FDS do produto transbordo (etiqueta convencional) */}
      <Route
        path="/consulta-produto/:token"
        element={
          <ModuleErrorBoundary title="Consulta de produto" homeTo="/login">
            <Suspense fallback={<ModuleLoadingFallback />}>
              <ConsultaPublicaProduto />
            </Suspense>
          </ModuleErrorBoundary>
        }
      />

      {/* Público: Login — se já autenticado, vai para seleção / módulo */}
      <Route element={<GuestRoute />}>
        <Route
          path="/login"
          element={
            <ModuleErrorBoundary title="Login" homeTo="/login">
              <Login />
            </ModuleErrorBoundary>
          }
        />
      </Route>

      {/* Protegido: exige sessão válida */}
      <Route element={<ProtectedRoute />}>
        <Route path="/selecionar-modulo" element={<Navigate to="/painel/home" replace />} />
        <Route path="/apps" element={<Navigate to="/painel/home" replace />} />
        <Route path="/chemblend/*" element={<LegacyChemblendPrefixRedirect />} />

        {/* Bookmark legado: Filtração saiu do Convencional */}
        <Route path="/chemflow/filtracao" element={<Navigate to="/filtracao" replace />} />

        {/* Convencional (legado: Transbordo) — acesso por módulo do perfil */}
        <Route element={<ModuleAccessRoute moduleId={MODULE_IDS.TRANSBORDO} />}>
          <Route
            path="/chemflow/*"
            element={
              <ModuleErrorBoundary title="Não foi possível abrir o Convencional" homeTo="/painel/home">
                <Suspense fallback={<ModuleLoadingFallback />}>
                  <ChemFlowRoutes />
                </Suspense>
              </ModuleErrorBoundary>
            }
          />
        </Route>

        {/* Filtração — acesso por módulo do perfil */}
        <Route element={<ModuleAccessRoute moduleId={MODULE_IDS.FILTRACAO} />}>
          <Route
            path="/filtracao/*"
            element={
              <ModuleErrorBoundary title="Não foi possível abrir a Filtração" homeTo="/painel/home">
                <Suspense fallback={<ModuleLoadingFallback />}>
                  <FiltracaoRoutes />
                </Suspense>
              </ModuleErrorBoundary>
            }
          />
        </Route>

        {/* Painel — hub pós-login (home aberta; áreas admin internas) */}
        <Route
          path="/painel/*"
          element={
            <ModuleErrorBoundary title="Não foi possível abrir o Painel" homeTo="/painel/home">
              <Suspense fallback={<ModuleLoadingFallback />}>
                <PainelRoutes />
              </Suspense>
            </ModuleErrorBoundary>
          }
        />

        {/* Placeholders da plataforma */}
        <Route element={<PlatformLayout />}>
          <Route path="comercial/fichado" element={<PlaceholderPage title="Fichado" />} />
          <Route path="comercial/solicitar-saida" element={<PlaceholderPage title="Solicitar saída" />} />
          <Route path="comercial/composicao-carga" element={<PlaceholderPage title="Composição de carga" />} />
          <Route path="faturamento" element={<PlaceholderPage title="Faturamento" />} />
          <Route path="usuarios/permissoes" element={<PlaceholderPage title="Controle de permissão" />} />
        </Route>

        {/* Industrialização — acesso por módulo do perfil */}
        <Route element={<ModuleAccessRoute moduleId={MODULE_IDS.INDUSTRIALIZACAO} />}>
          <Route
            path="/*"
            element={
              <ModuleErrorBoundary title="Não foi possível abrir a Industrialização" homeTo="/painel/home">
                <Suspense fallback={<ModuleLoadingFallback />}>
                  <ChemCtrlRoutes />
                </Suspense>
              </ModuleErrorBoundary>
            }
          />
        </Route>
      </Route>

      <Route path="*" element={<CatchAllRoute />} />
    </Routes>
  );
};

function App() {
  return (
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <TooltipProvider delayDuration={300}>
          <QueryClientProvider client={queryClientInstance}>
            <ModuleErrorBoundary title="ChemCtrl" homeTo="/login">
              <Router
                future={{
                  // Navegação em transition: mantém a tela atual até a próxima estar pronta
                  // (evita fallback/piscar do Suspense em rotas lazy).
                  v7_startTransition: true,
                }}
              >
                <ScrollToTop />
                <InternalAuthProvider>
                  <PermissionProvider>
                    <UpdateProvider>
                      <AuthenticatedApp />
                      <UpdateModal />
                    </UpdateProvider>
                  </PermissionProvider>
                </InternalAuthProvider>
              </Router>
            </ModuleErrorBoundary>
            <Toaster />
          </QueryClientProvider>
        </TooltipProvider>
      </ThemeProvider>
    </I18nextProvider>
  );
}

export default App;
