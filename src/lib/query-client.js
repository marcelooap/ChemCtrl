import { QueryClient } from '@tanstack/react-query';

/**
 * Política central de TTL por criticidade (ms):
 * - config: perfis, checklists, templates, misturadores (10 min)
 * - catalog: clientes, produtos, tankas, operadores, destinos (5 min)
 * - operational: listas operacionais (saídas, transbordos, ordens) (20 s)
 * - critical: saldos de estoque, reservas, validações pendentes (sempre fresco = 0)
 */
export const QUERY_STALE_TIMES = Object.freeze({
	config: 10 * 60_000,
	catalog: 5 * 60_000,
	operational: 20_000,
	critical: 0,
});

export const queryClientInstance = new QueryClient({
	defaultOptions: {
		queries: {
			refetchOnWindowFocus: false,
			retry: 1,
			staleTime: QUERY_STALE_TIMES.operational,
			gcTime: 10 * 60_000,
		},
	},
});
