import { useQuery } from '@tanstack/react-query';
import {
  loadTransbordoHomeCore,
  loadTransbordoHomeEstoqueKpis,
  TRANSBORDO_HOME_QUERY_KEY,
} from '@transbordo/services/transbordoWorkspace';

const HOME_STALE_MS = 60_000;

export const TRANSBORDO_HOME_CORE_QUERY_KEY = [...TRANSBORDO_HOME_QUERY_KEY, 'core'];
export const TRANSBORDO_HOME_ESTOQUE_KPIS_QUERY_KEY = [
  ...TRANSBORDO_HOME_QUERY_KEY,
  'estoque-kpis',
];

/**
 * Dados enxutos da Home do Transbordo (núcleo e KPIs de estoque em paralelo).
 * As listas completas do workspace são carregadas por cada tela ao ser aberta.
 */
export function useTransbordoHome(options = {}) {
  const enabled = options.enabled !== false;

  const coreQuery = useQuery({
    queryKey: TRANSBORDO_HOME_CORE_QUERY_KEY,
    queryFn: () => loadTransbordoHomeCore(),
    enabled,
    staleTime: HOME_STALE_MS,
  });

  const estoqueKpisQuery = useQuery({
    queryKey: TRANSBORDO_HOME_ESTOQUE_KPIS_QUERY_KEY,
    queryFn: () => loadTransbordoHomeEstoqueKpis(),
    enabled,
    staleTime: HOME_STALE_MS,
  });

  return {
    transbordos: coreQuery.data?.transbordos ?? [],
    transbordosConvencionaisTotal: coreQuery.data?.transbordosConvencionaisTotal ?? 0,
    vasilhames: coreQuery.data?.vasilhames ?? [],
    estoqueKpis: estoqueKpisQuery.data ?? null,
    isLoadingCore: coreQuery.isLoading,
    isLoadingEstoque: estoqueKpisQuery.isLoading,
    /** Compat: true só enquanto o núcleo ainda não pintou. */
    isLoading: coreQuery.isLoading,
  };
}
