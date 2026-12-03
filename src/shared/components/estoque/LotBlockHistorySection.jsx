import { useEffect, useState } from 'react';
import { listarBloqueiosLote } from '@industrializacao/lib/lotBlockRpc';

function formatDate(value) {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleDateString('pt-BR');
  } catch {
    return '—';
  }
}

function formatTime(value) {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

/**
 * Seção de histórico de bloqueios/desbloqueios + status atual.
 * Usada nos diálogos de visualização de estoque (MP e Transbordo).
 */
export default function LotBlockHistorySection({
  estoqueProdutosId,
  bloqueado = false,
  open = true,
  compact = false,
  hideHeader = false,
}) {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !estoqueProdutosId) {
      setEvents([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    listarBloqueiosLote(estoqueProdutosId)
      .then((data) => {
        if (!cancelled) setEvents(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setEvents([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [estoqueProdutosId, open]);

  return (
    <div className={compact ? 'space-y-3' : 'mb-5 space-y-3'}>
      {!hideHeader ? (
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h4 className="text-sm font-bold text-foreground">
            HISTÓRICO DE BLOQUEIOS E DESBLOQUEIOS
          </h4>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-muted-foreground font-medium">STATUS:</span>
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                bloqueado
                  ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
              }`}
            >
              {bloqueado ? 'BLOQUEADO' : 'DISPONÍVEL'}
            </span>
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="flex items-center justify-center h-12">
          <div className="w-5 h-5 border-2 border-border border-t-[#2575D1] rounded-full animate-spin" />
        </div>
      ) : events.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-3 border rounded-lg">
          Nenhuma ocorrência de bloqueio registrada.
        </p>
      ) : (
        <ol className="space-y-3">
          {events.map((ev, idx) => {
            const isBlock = String(ev.tipo_evento || '').toUpperCase() === 'BLOQUEIO';
            const badgeClass = isBlock
              ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800'
              : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
            return (
              <li
                key={ev.id || idx}
                className="rounded-lg border border-border bg-muted/20 p-3 text-sm"
              >
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs font-bold text-muted-foreground tabular-nums">
                    {idx + 1}.
                  </span>
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${badgeClass}`}>
                    {isBlock ? 'BLOQUEIO' : 'DESBLOQUEIO'}
                  </span>
                </div>
                <ul className="space-y-1 text-sm text-foreground pl-1">
                  <li>
                    <span className="text-muted-foreground">
                      {isBlock ? 'Motivo:' : 'Justificativa:'}
                    </span>{' '}
                    {ev.motivo || '—'}
                  </li>
                  <li>
                    <span className="text-muted-foreground">Responsável:</span>{' '}
                    {ev.usuario_nome || '—'}
                  </li>
                  <li>
                    <span className="text-muted-foreground">Data:</span>{' '}
                    {formatDate(ev.created_at)}
                  </li>
                  <li>
                    <span className="text-muted-foreground">Horário:</span>{' '}
                    {formatTime(ev.created_at)}
                  </li>
                </ul>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
