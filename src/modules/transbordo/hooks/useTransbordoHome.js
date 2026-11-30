import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  loadTransbordoHomeCore,
  loadTransbordoHomeEstoque,
  loadTransbordoWorkspaceLists,
  TRANSBORDO_HOME_QUERY_KEY,
} from '@transbordo/services/transbordoWorkspace';

const HOME_STALE_MS = 60_000;

export const TRANSBORDO_HOME_CORE_QUERY_KEY = [...TRANSBORDO_HOME_QUERY_KEY, 'core'];
export const TRANSBORDO_HOME_ESTOQUE_QUERY_KEY = [
  ...TRANSBORDO_HOME_QUERY_KEY,
  'estoque',
];

/**
 * Dados enxutos da Home do Transbordo (núcleo e estoque em paralelo).
 * Em segundo plano aquece o workspace completo para as demais telas.
 */
export function useTransbordoHome(options = {}) {
  const enabled = options.enabled !== false;

  const coreQuery = useQuery({
    queryKey: TRANSBORDO_HOME_CORE_QUERY_KEY,
    queryFn: () => loadTransbordoHomeCore(),
    enabled,
    staleTime: HOME_STALE_MS,
  });

  const estoqueQuery = useQuery({
    queryKey: TRANSBORDO_HOME_ESTOQUE_QUERY_KEY,
    queryFn: () => loadTransbordoHomeEstoque(),
    enabled,
    staleTime: HOME_STALE_MS,
  });

  useEffect(() => {
    if (!enabled || !coreQuery.isSuccess) return undefined;
    // Após o núcleo pintar, aquece o cache compartilhado sem bloquear a UI.
    const timer = window.setTimeout(() => {
      void loadTransbordoWorkspaceLists().catch(() => {});
    }, 150);
    return () => window.clearTimeout(timer);
  }, [enabled, coreQuery.isSuccess]);

  return {
    transbordos: coreQuery.data?.transbordos ?? [],
    vasilhames: coreQuery.data?.vasilhames ?? [],
    estoque: estoqueQuery.data ?? [],
    isLoadingCore: coreQuery.isLoading,
    isLoadingEstoque: estoqueQuery.isLoading,
    /** Compat: true só enquanto o núcleo ainda não pintou. */
    isLoading: coreQuery.isLoading,
  };
}
