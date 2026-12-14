/**
 * Prefetch de chunks de rota por intenção (hover/foco em links do menu).
 *
 * As páginas são `lazy()`; sem isso o 1º clique em cada item do menu espera o download
 * do chunk. Ao passar o mouse/foco sobre o link, o mesmo `import()` é disparado — o
 * navegador guarda o módulo, então o `lazy()` da rota resolve instantaneamente no clique.
 * Apenas código estático é baixado: nenhuma consulta ao banco e nenhuma regra de permissão
 * é afetada (o acesso continua validado pelas rotas/guards).
 */

/** pathname -> loader do chunk da página (mesmos specifiers usados nos `routes.jsx`). */
const ROUTE_LOADERS = {
  // Industrialização (raiz)
  '/dashboard': () => import('@industrializacao/pages/Dashboard'),
  '/estoque-cliente': () => import('@industrializacao/pages/EstoqueCliente'),
  '/tela-clientes': () => import('@industrializacao/pages/TelaClientes'),
  '/estoque': () => import('@industrializacao/pages/Estoque'),
  '/validacao': () => import('@industrializacao/pages/Validacao'),
  '/pedidos': () => import('@industrializacao/pages/Pedidos'),
  '/programacao': () => import('@industrializacao/pages/Programacao'),
  '/receitas': () => import('@industrializacao/pages/Receitas'),
  '/nova-producao': () => import('@industrializacao/pages/NovaProducao'),
  '/ordens': () => import('@industrializacao/pages/OrdensProducao'),
  '/producoes': () => import('@industrializacao/pages/Producoes'),
  '/vasilhames': () => import('@industrializacao/pages/Vasilhames'),
  '/saida': () => import('@industrializacao/pages/Saida'),
  '/tankagem': () => import('@industrializacao/pages/Tankagem'),
  '/transbordo': () => import('@industrializacao/pages/Transbordo'),
  '/inventario': () => import('@industrializacao/pages/Inventario'),
  '/qualidade/ensaios': () => import('@industrializacao/pages/qualidade/Ensaios'),
  '/qualidade/lista-ensaios': () => import('@industrializacao/pages/qualidade/ListaEnsaios'),
  '/qualidade/producoes': () => import('@industrializacao/pages/qualidade/ProducoesCQ'),
  '/qualidade/coa': () => import('@industrializacao/pages/qualidade/COA'),

  // Transbordo (/chemflow)
  '/chemflow/dashboard': () => import('@transbordo/pages/Dashboard'),
  '/chemflow/entrada': () => import('@transbordo/pages/Entrada'),
  '/chemflow/saida': () => import('@transbordo/pages/Saida'),
  '/chemflow/transbordo': () => import('@transbordo/pages/Transbordo'),
  '/chemflow/validacao': () => import('@transbordo/pages/Validacao'),
  '/chemflow/vasilhames': () => import('@transbordo/pages/Vasilhames'),
  '/chemflow/estoque': () => import('@transbordo/pages/Estoque'),
  '/chemflow/estoque-envio': () => import('@transbordo/pages/EstoqueEnvio'),
  '/chemflow/tankagem': () => import('@transbordo/pages/Tankagem'),

  // Filtração
  '/filtracao': () => import('@filtracao/pages/Home'),
  '/filtracao/operacoes': () => import('@filtracao/pages/Filtracao'),
  '/filtracao/insumos': () => import('@filtracao/pages/Insumos'),

  // Painel (/painel)
  '/painel/dashboard': () => import('@painel/pages/Dashboard'),
  '/painel/faturamento/embalados': () => import('@painel/pages/Faturamento'),
  '/painel/faturamento/vasilhames': () => import('@painel/pages/FaturamentoVasilhames'),
  '/painel/comercial/reservar-material': () => import('@painel/pages/comercial/ReservarMaterial'),
  '/painel/comercial/solicitacoes-saida': () => import('@painel/pages/comercial/SolicitacoesSaida'),
  '/painel/comercial/agendamentos': () => import('@painel/pages/comercial/Agendamentos'),
  '/painel/logistica/agendamentos': () => import('@painel/pages/logistica/Agendamentos'),
  '/painel/logistica/carregamentos': () => import('@painel/pages/logistica/Carregamentos'),
  '/painel/logistica/recebimento': () => import('@painel/pages/logistica/Recebimento'),
  '/painel/operacional/ordem-transbordo': () => import('@painel/pages/operacional/OrdemTransbordo'),
  '/painel/operacional/estoque': () => import('@painel/pages/operacional/Estoque'),
  '/painel/quitacao-ot': () => import('@painel/pages/operacional/QuitacaoOT'),
};

const started = new Set();
let installed = false;

/** Dispara (uma única vez) o download do chunk da rota; falhas são silenciosas. */
export function prefetchRoute(pathname) {
  const key = String(pathname || '').replace(/\/+$/, '') || '/';
  if (started.has(key)) return;
  const loader = ROUTE_LOADERS[key];
  if (!loader) return;
  started.add(key);
  loader().catch(() => {
    // Falha de rede: libera para nova tentativa; o `lazy()` da rota tratará o erro real.
    started.delete(key);
  });
}

function shouldSkipPrefetch() {
  const connection = typeof navigator !== 'undefined' ? navigator.connection : undefined;
  return Boolean(connection?.saveData);
}

function handleIntent(event) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const anchor = target.closest('a[href]');
  if (!anchor || anchor.target === '_blank') return;
  let url;
  try {
    url = new URL(anchor.href, window.location.origin);
  } catch {
    return;
  }
  if (url.origin !== window.location.origin) return;
  prefetchRoute(url.pathname);
}

/** Registra os listeners globais (idempotente). Retorna função de limpeza. */
export function installRoutePrefetch() {
  if (installed || typeof document === 'undefined' || shouldSkipPrefetch()) {
    return () => {};
  }
  installed = true;
  const options = { passive: true, capture: true };
  document.addEventListener('pointerover', handleIntent, options);
  document.addEventListener('focusin', handleIntent, options);
  return () => {
    document.removeEventListener('pointerover', handleIntent, options);
    document.removeEventListener('focusin', handleIntent, options);
    installed = false;
  };
}
