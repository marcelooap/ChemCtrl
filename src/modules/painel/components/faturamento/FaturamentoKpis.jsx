import { useTranslation } from 'react-i18next';
import { ArrowLeftRight, Warehouse, CircleDollarSign } from 'lucide-react';
import { Card, CardHeader, CardDescription } from '@shared/components/ui/card';
import { formatCurrency } from '@transbordo/lib/format';
import {
  emptyFaturamentoTotals,
  fromCents,
} from '@painel/lib/faturamentoEmbalados';

function DetailLine({ label, value }) {
  return (
    <div className="flex items-center justify-between gap-2 text-[10px] leading-tight text-muted-foreground">
      <span className="truncate">{label}</span>
      <span className="shrink-0 font-medium tabular-nums text-foreground/80">
        {formatCurrency(fromCents(value || 0))}
      </span>
    </div>
  );
}

export default function FaturamentoKpis({ totals }) {
  const { t } = useTranslation();
  const safe = { ...emptyFaturamentoTotals(), ...(totals || {}) };

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <Card className="shadow-sm">
          <CardHeader className="py-2.5 px-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-[10px] font-semibold uppercase tracking-wider leading-tight">
                {t('painel.faturamento.kpis.movimentacao')}
              </CardDescription>
              <ArrowLeftRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            </div>
            <span className="inline-flex w-fit items-center rounded-md px-2 py-0.5 text-sm font-semibold tabular-nums bg-orange-100 text-orange-800 dark:bg-orange-950/50 dark:text-orange-200">
              {formatCurrency(fromCents(safe.movimentacaoCents))}
            </span>
            <div className="space-y-0.5 pt-0.5 border-t border-border/60">
              <DetailLine
                label={t('painel.faturamento.kpis.movIbc')}
                value={safe.movIbcCents}
              />
              <DetailLine
                label={t('painel.faturamento.kpis.movPalete')}
                value={safe.movPaleteCents}
              />
            </div>
          </CardHeader>
        </Card>

        <Card className="shadow-sm">
          <CardHeader className="py-2.5 px-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-[10px] font-semibold uppercase tracking-wider leading-tight">
                {t('painel.faturamento.kpis.armazenagem')}
              </CardDescription>
              <Warehouse className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            </div>
            <span className="inline-flex w-fit items-center rounded-md px-2 py-0.5 text-sm font-semibold tabular-nums bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-200">
              {formatCurrency(fromCents(safe.armazenagemCents))}
            </span>
            <div className="space-y-0.5 pt-0.5 border-t border-border/60">
              <DetailLine
                label={t('painel.faturamento.kpis.armazenagemPatio')}
                value={safe.armazenagemPatioCents}
              />
              <DetailLine
                label={t('painel.faturamento.kpis.armazenagemTenda')}
                value={safe.armazenagemTendaCents}
              />
            </div>
          </CardHeader>
        </Card>

        <Card className="shadow-sm">
          <CardHeader className="py-2.5 px-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-[10px] font-semibold uppercase tracking-wider leading-tight">
                {t('painel.faturamento.kpis.total')}
              </CardDescription>
              <CircleDollarSign className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            </div>
            <span className="inline-flex w-fit items-center rounded-md px-2 py-0.5 text-sm font-semibold tabular-nums bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
              {formatCurrency(fromCents(safe.totalCents))}
            </span>
          </CardHeader>
        </Card>
      </div>
      {safe.pendencias > 0 ? (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          {t('painel.faturamento.kpis.pendencias', { count: safe.pendencias })}
        </p>
      ) : null}
    </div>
  );
}
