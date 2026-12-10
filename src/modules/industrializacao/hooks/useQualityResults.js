/**
 * Lista os certificados de CQ já agrupados (1 objeto virtual por resultado, com results[]).
 * Compatível com o legado (1 row + JSON) e com o modelo pós-053 (1 row por análise).
 *
 * Limita a varredura padrão às páginas mais recentes (5 × 1.000 linhas ≈ 500–1.000 laudos),
 * evitando full-table scans sequenciais de até 30.000 linhas em toda abertura de ProducoesCQ/COA.
 */
import { useMemo } from 'react';
import { base44 } from '@industrializacao/api/base44Client';
import { useRealtimeEntity } from '@industrializacao/hooks/useRealtimeEntity';
import { groupQualityResultRows } from '@industrializacao/lib/qualityResultComposition';

const PAGE_SIZE = 1000;
const DEFAULT_MAX_PAGES = 5;

export async function listQualityResultRows({ maxPages = DEFAULT_MAX_PAGES, select } = {}) {
  const all = [];
  const seen = new Set();
  const limitPages = Math.max(1, Number(maxPages) || DEFAULT_MAX_PAGES);
  for (let page = 0; page < limitPages; page += 1) {
    const batch = await base44.entities.QualityResult.list('-created_date', PAGE_SIZE, {
      offset: page * PAGE_SIZE,
      ...(select ? { select } : {}),
    }) || [];
    for (const row of batch) {
      if (!row?.id || seen.has(row.id)) continue;
      seen.add(row.id);
      all.push(row);
    }
    if (batch.length < PAGE_SIZE) break;
  }
  return all;
}

export function useQualityResults({ maxPages = DEFAULT_MAX_PAGES } = {}) {
  const { data: rows, loading, reload, error } = useRealtimeEntity(
    'QualityResult',
    () => listQualityResultRows({ maxPages }),
    [maxPages],
  );

  const results = useMemo(() => groupQualityResultRows(rows || []), [rows]);

  return { data: results, rows: rows || [], loading, reload, error };
}
