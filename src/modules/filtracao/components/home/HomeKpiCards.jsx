import { useMemo } from 'react';
import { BarChart3, CalendarDays, FlaskConical, Gauge, Package } from 'lucide-react';
import { fmtNumber, fmtVolume } from '@/i18n/formatters';
import { formatParticulaCount } from '@transbordo/lib/filtracao';
import { MONTHLY_VOLUME_GOAL } from '@filtracao/lib/homeMetrics';

function CircularGoalRing({ percent, count, label }) {
  const size = 96;
  const strokeWidth = 8;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className="stroke-muted dark:stroke-slate-800"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className="stroke-orange-500 dark:stroke-orange-400 transition-all duration-500 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center px-2 text-center">
        <span className="text-xl font-bold leading-none text-foreground tabular-nums">{count}</span>
        <span className="text-[10px] font-medium leading-tight text-muted-foreground mt-1 whitespace-pre-line">
          {label}
        </span>
      </div>
    </div>
  );
}

export function MonthVolumeKpiCard({
  title,
  totalVolumeMonth,
  pendingVolume,
  pendingText,
  operationsCount = 0,
  transfersCount = 0,
  weekVolumeByDay,
  volumeGoal = MONTHLY_VOLUME_GOAL,
}) {
  const goalPercent = volumeGoal > 0 ? (totalVolumeMonth / volumeGoal) * 100 : 0;
  const roundedPercent = Math.round(goalPercent);
  const maxDayVolume = useMemo(
    () => Math.max(...(weekVolumeByDay || []).map((d) => d.volume || 0), 1),
    [weekVolumeByDay]
  );

  return (
    <div className="bg-card rounded-xl border border-border p-5 flex flex-col gap-2.5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider truncate">
          {title}
        </p>
        <div className="w-7 h-7 rounded-md flex items-center justify-center bg-orange-500/10 text-orange-600 dark:text-orange-400 shrink-0">
          <BarChart3 className="w-4 h-4" />
        </div>
      </div>

      <div className="flex items-stretch justify-between gap-4 flex-1">
        <div className="flex flex-col justify-between min-w-0 flex-1 gap-3">
          <div>
            <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-orange-600 dark:text-orange-400">
              {fmtVolume(Math.round(totalVolumeMonth))}
            </p>
            <p className="text-xs text-muted-foreground mt-1 truncate tabular-nums">
              {pendingText || `Pendentes: ${fmtVolume(Math.round(pendingVolume || 0))}`}
            </p>
          </div>

          <div
            className="flex items-end justify-start gap-1 pt-1"
            role="img"
            aria-label="Volume filtrado por dia da semana"
          >
            {(weekVolumeByDay || []).map((day) => {
              const ratio = (day.volume || 0) / maxDayVolume;
              const heightPct = day.volume > 0 ? Math.max(12, Math.round(ratio * 100)) : 0;
              const cleanLabel = (day.label || '').replace(/\.$/, '');
              const formattedVol = fmtVolume(Math.round(day.volume || 0));
              return (
                <div
                  key={day.label}
                  className="group relative flex flex-col items-center gap-1.5 w-7 shrink-0 cursor-default"
                >
                  <div
                    role="tooltip"
                    className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-[11px] font-medium text-popover-foreground shadow-md opacity-0 translate-y-1 transition-all duration-150 group-hover:opacity-100 group-hover:translate-y-0 tabular-nums"
                  >
                    <span className="text-muted-foreground mr-1">{cleanLabel}:</span>
                    <span className="font-semibold text-orange-600 dark:text-orange-400">{formattedVol}</span>
                  </div>
                  <div className="w-[18px] h-14 rounded-t-sm bg-muted/80 dark:bg-slate-800/80 flex items-end overflow-hidden transition-colors group-hover:bg-muted dark:group-hover:bg-slate-700/80">
                    <div
                      className="w-full rounded-t-sm bg-orange-500 dark:bg-orange-400 transition-all duration-500 ease-out group-hover:brightness-110"
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-medium text-muted-foreground leading-none truncate group-hover:text-foreground transition-colors">
                    {cleanLabel}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col items-center shrink-0">
          <CircularGoalRing
            percent={goalPercent}
            count={operationsCount}
            label={'Operações\nno mês'}
          />
          <p className="text-[11px] text-muted-foreground mt-1.5 tabular-nums text-center">
            {transfersCount} {transfersCount === 1
              ? 'transbordo registrado'
              : 'transbordos registrados'}
          </p>
          <p className="text-xs font-semibold text-orange-600 dark:text-orange-400 mt-1 tabular-nums">
            {`${roundedPercent}% da meta`}
          </p>
          <p className="text-[11px] text-muted-foreground tabular-nums">
            {`de ${fmtVolume(volumeGoal)}`}
          </p>
        </div>
      </div>
    </div>
  );
}

export function WeekVolumeKpiCard({
  title,
  weekVolume,
  analyzedWeekCount,
  weekProducts = [],
  weekPeriodText,
}) {
  return (
    <div className="bg-card rounded-xl border border-border p-5 flex flex-col gap-2.5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider truncate">
          {title}
        </p>
        <div className="w-7 h-7 rounded-md flex items-center justify-center bg-sky-500/10 text-sky-600 dark:text-sky-400 shrink-0">
          <CalendarDays className="w-4 h-4" />
        </div>
      </div>

      <div>
        <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-sky-600 dark:text-sky-400">
          {fmtVolume(Math.round(weekVolume))}
        </p>
        <p className="text-xs text-muted-foreground mt-1 tabular-nums">
          {analyzedWeekCount} {analyzedWeekCount === 1 ? 'análise na semana' : 'análises na semana'}
        </p>
      </div>

      <div className="mt-auto space-y-2 pt-1">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          <Package className="w-3.5 h-3.5" />
          Produtos filtrados
        </div>
        {weekProducts.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nenhum produto filtrado nesta semana.</p>
        ) : (
          <ul className="space-y-1.5 max-h-[7.5rem] overflow-y-auto pr-1">
            {weekProducts.map((product) => (
              <li
                key={product.name}
                className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/40 px-2.5 py-1.5"
              >
                <span className="text-xs font-medium text-foreground truncate" title={product.name}>
                  {product.name}
                </span>
                <span className="text-[11px] tabular-nums text-muted-foreground shrink-0">
                  {fmtVolume(Math.round(product.volume || 0))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {weekPeriodText && (
        <p className="text-[11px] text-muted-foreground pt-1 border-t border-border/60">
          {weekPeriodText}
        </p>
      )}
    </div>
  );
}

export function SaeAverageKpiCard({
  title,
  saeAverage,
  saeSamples,
  particleAverages,
}) {
  return (
    <div className="bg-card rounded-xl border border-border p-5 flex flex-col gap-2.5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider truncate">
          {title}
        </p>
        <div className="w-7 h-7 rounded-md flex items-center justify-center bg-violet-500/10 text-violet-600 dark:text-violet-400 shrink-0">
          <FlaskConical className="w-4 h-4" />
        </div>
      </div>

      <div>
        <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-violet-600 dark:text-violet-400">
          {saeAverage == null ? '—' : formatParticulaCount(saeAverage)}
        </p>
        <p className="text-xs text-muted-foreground mt-1 inline-flex items-center gap-1.5">
          <Gauge className="w-3.5 h-3.5" />
          Média SAE (resultado final)
          {saeSamples > 0 ? ` · ${saeSamples} amostra${saeSamples === 1 ? '' : 's'}` : ''}
        </p>
      </div>

      <div className="mt-auto grid grid-cols-5 gap-1.5 pt-1">
        {(particleAverages || []).map((item) => (
          <div
            key={item.key}
            className="rounded-lg border border-border/70 bg-muted/40 px-1.5 py-2 text-center"
          >
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">
              {item.short} μm
            </p>
            <p className="text-sm font-bold tabular-nums text-foreground mt-1 leading-none">
              {item.average == null
                ? '—'
                : fmtNumber(item.average, {
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 1,
                  })}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
