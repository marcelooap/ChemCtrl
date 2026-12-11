import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, FlaskConical, Loader2 } from 'lucide-react';
import { base44 } from '@industrializacao/api/base44Client';
import { upsertEntradaFromMp } from '@industrializacao/lib/syncMpEntradaTransbordo';
import { invalidateTransbordoWorkspaceCache } from '@transbordo/services/transbordoWorkspace';
import { useToast } from '@shared/components/ui/use-toast';
import { fmtNumber } from '@/i18n/formatters';
import RawMaterialViewDialog from '@industrializacao/components/estoque/RawMaterialViewDialog';

export default function WmsNokCard({ items = [] }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [releasingId, setReleasingId] = useState(null);
  const [viewingItem, setViewingItem] = useState(null);

  // Ordena do mais antigo para o mais novo e limita a 3 itens
  const sortedOldestFirst = useMemo(() => {
    return [...items].sort((a, b) => {
      const ta = a.created_date ? new Date(a.created_date).getTime() : 0;
      const tb = b.created_date ? new Date(b.created_date).getTime() : 0;
      return ta - tb;
    });
  }, [items]);

  const visibleItems = sortedOldestFirst.slice(0, 3);
  const totalCount = sortedOldestFirst.length;

  const handleRelease = async (item) => {
    setReleasingId(item.id);
    try {
      await base44.entities.RawMaterialStock.update(item.id, { status_wms: true });
      await upsertEntradaFromMp({ ...item, status_wms: true });
      invalidateTransbordoWorkspaceCache();
      toast({ title: `Insumo ${item.mp_code || item.mp_name} liberado no WMS.` });
    } catch (err) {
      toast({
        title: 'Erro ao liberar insumo',
        description: err?.message,
        variant: 'destructive',
      });
    } finally {
      setReleasingId(null);
    }
  };

  return (
    <div className="bg-card rounded-xl border border-border shadow-sm flex flex-col min-h-0">
      {/* Header */}
      <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 flex-wrap min-w-0">
          <h3 className="text-sm font-semibold text-foreground truncate">Matérias Primas - WMS</h3>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400 shrink-0">
            <AlertTriangle className="w-3 h-3 shrink-0" />
            Pendente de liberação no WMS
          </span>
        </div>
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold tabular-nums shrink-0 bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/25">
          {totalCount}
        </span>
      </div>

      {/* Body */}
      <div className="p-4 space-y-2.5 flex-1">
        {visibleItems.length === 0 ? (
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-6 flex items-center justify-center gap-2 text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <p className="text-sm font-medium">Nenhuma matéria-prima com status WMS NOK.</p>
          </div>
        ) : (
          visibleItems.map((s) => {
            const qty = fmtNumber(Math.round(Number(s.current_stock) || 0), {
              minimumFractionDigits: 0,
              maximumFractionDigits: 0,
            });
            const isReleasing = releasingId === s.id;

            return (
              <div
                key={s.id}
                className="rounded-xl border border-rose-500/30 bg-rose-500/[0.06] dark:bg-rose-950/25 px-4 py-3 flex items-center justify-between gap-3 transition-colors hover:border-rose-500/45"
              >
                {/* Left: icon + client/mp info */}
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-lg bg-rose-500/15 border border-rose-500/25 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                    <FlaskConical className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground truncate">
                      {s.client || '—'}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">
                      <span className="font-mono">Cód: {s.mp_code || '—'}</span>
                      <span className="mx-1.5 opacity-50">|</span>
                      <span>MP: {s.mp_name || '—'}</span>
                      <span className="mx-1.5 opacity-50">|</span>
                      <span>Lote: {s.lot || '—'}</span>
                    </p>
                  </div>
                </div>

                {/* Right: qty badge + action buttons */}
                <div className="flex items-center gap-2 shrink-0">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold tabular-nums bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/25">
                    {qty} {s.unit || ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRelease(s)}
                    disabled={isReleasing}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {isReleasing && <Loader2 className="w-3 h-3 animate-spin" />}
                    Liberar WMS
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewingItem(s)}
                    className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-medium border border-border bg-background/70 dark:bg-slate-800/80 text-foreground/90 hover:bg-accent transition-colors cursor-pointer"
                  >
                    Visualizar
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer: only when > 3 items */}
      {totalCount > 3 && (
        <div className="px-5 py-3 border-t border-border flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate('/estoque?wms=nok')}
            className="text-xs font-medium inline-flex items-center gap-1.5 text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
          >
            Ver todas as pendências WMS NOK ({totalCount})
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <RawMaterialViewDialog
        item={viewingItem}
        open={Boolean(viewingItem)}
        onOpenChange={(open) => {
          if (!open) setViewingItem(null);
        }}
      />
    </div>
  );
}
