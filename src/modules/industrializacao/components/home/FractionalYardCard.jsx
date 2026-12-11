import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Package, ExternalLink, CheckCircle2 } from 'lucide-react';
import { fmtNumber } from '@/i18n/formatters';
import { containerDisplayVolume } from '@industrializacao/lib/fractionalSupply';

export default function FractionalYardCard({ items = [], productions = [] }) {
  const navigate = useNavigate();
  const visibleItems = items.slice(0, 3);

  return (
    <div className="bg-card rounded-xl border border-border shadow-sm flex flex-col min-h-0">
      {/* Header */}
      <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-2 min-w-0">
          <h3 className="text-sm font-semibold text-foreground truncate">
            Tanques Fracionados no Pátio
          </h3>
          <span className="text-xs font-medium text-muted-foreground tabular-nums">
            ({items.length})
          </span>
        </div>
        <button
          type="button"
          onClick={() => navigate('/vasilhames')}
          className="text-xs font-medium inline-flex items-center gap-1.5 text-cyan-600 dark:text-cyan-400 hover:underline shrink-0 cursor-pointer"
        >
          Visualizar Pátio
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Body: max 3 horizontal rows */}
      <div className="p-4 space-y-2.5 flex-1">
        {visibleItems.length === 0 ? (
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-6 flex items-center justify-center gap-2 text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <p className="text-sm font-medium">Nenhum tanque fracionado no pátio.</p>
          </div>
        ) : (
          visibleItems.map((c) => {
            const regId = c.registration_id != null ? String(c.registration_id).padStart(2, '0') : '—';
            const vol = fmtNumber(Math.round(containerDisplayVolume(c, productions) || 0), {
              minimumFractionDigits: 0,
              maximumFractionDigits: 0,
            });

            return (
              <div
                key={c.id}
                onClick={() => navigate(`/vasilhames?id=${c.id}`)}
                className="group rounded-xl border border-border bg-muted/25 dark:bg-slate-900/50 hover:bg-muted/45 dark:hover:bg-slate-800/60 px-4 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer"
              >
                {/* Left: icon + horizontal details */}
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-lg bg-cyan-500/15 border border-cyan-500/25 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                    <Package className="w-4 h-4" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-mono text-muted-foreground tabular-nums">
                        {regId}
                      </span>
                      <span className="text-sm font-semibold text-foreground truncate">
                        {c.container_number || '—'}
                      </span>
                      {c.product && (
                        <>
                          <span className="text-muted-foreground/50 text-xs">•</span>
                          <span className="text-xs font-medium text-foreground/85 truncate">
                            {c.product}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">
                      <span>{c.client || '—'}</span>
                      <span className="mx-1.5 opacity-50">|</span>
                      <span>Lote: {c.lot || '—'}</span>
                    </p>
                  </div>
                </div>

                {/* Right: volume badge + open icon */}
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold tabular-nums bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/25">
                    {vol} L
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 text-muted-foreground group-hover:text-cyan-600 dark:group-hover:text-cyan-400 transition-colors" />
                </div>
              </div>
            );
          })
        )}
      </div>

      {items.length > 3 && (
        <div className="px-5 py-3 border-t border-border flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate('/vasilhames')}
            className="text-xs font-medium inline-flex items-center gap-1.5 text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
          >
            Ver todos os tanques fracionados ({items.length})
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
