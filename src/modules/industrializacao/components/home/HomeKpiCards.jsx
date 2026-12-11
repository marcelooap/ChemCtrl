import React, { useId, useMemo } from 'react';
import { BarChart3, ClipboardList, Eye, EyeOff, AlertTriangle, Calendar, CheckCircle2 } from 'lucide-react';
import { fmtVolume, fmtCurrency, fmtNumber, fmtDate } from '@/i18n/formatters';

export const MONTHLY_VOLUME_GOAL = 1_040_000;
export const MONTHLY_REVENUE_GOAL = 635_180;

/**
 * Gera path SVG suave (Catmull-Rom -> Cubic Bezier) para o sparkline de receita.
 */
function buildSmoothPath(points) {
  if (!points.length) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

function CircularGoalRing({ percent, count, label, hidden }) {
  const size = 96;
  const strokeWidth = 8;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = hidden ? 0 : Math.max(0, Math.min(100, percent));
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
          className="stroke-cyan-500 dark:stroke-cyan-400 transition-all duration-500 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center px-2 text-center">
        <span className="text-xl font-bold leading-none text-foreground tabular-nums">
          {hidden ? '••' : count}
        </span>
        <span className="text-[10px] font-medium leading-tight text-muted-foreground mt-1 whitespace-pre-line">
          {label}
        </span>
      </div>
    </div>
  );
}

export function VolumeKpiCard({
  title,
  totalVolumeMonth,
  inProgressVolume,
  finishedOpsCount,
  weekVolumeByDay,
  volumeGoal = MONTHLY_VOLUME_GOAL,
  hidden,
  onToggleEye,
  showLabel,
  hideLabel,
  inProgressText,
}) {
  const goalPercent = volumeGoal > 0 ? (totalVolumeMonth / volumeGoal) * 100 : 0;
  const roundedPercent = Math.round(goalPercent);
  const maxDayVolume = useMemo(
    () => Math.max(...(weekVolumeByDay || []).map((d) => d.volume || 0), 1),
    [weekVolumeByDay]
  );

  return (
    <div className="bg-card rounded-xl border border-border p-5 flex flex-col gap-2.5 shadow-sm">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider truncate">
          {title}
        </p>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleEye}
            className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
            title={hidden ? showLabel : hideLabel}
            aria-label={hidden ? showLabel : hideLabel}
          >
            {hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
          <div className="w-7 h-7 rounded-md flex items-center justify-center bg-cyan-500/10 text-cyan-600 dark:text-cyan-400">
            <BarChart3 className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Main content: left (value + weekly bars) | right (circular ring + goal) */}
      <div className="flex items-stretch justify-between gap-4 flex-1">
        {/* Left column */}
        <div className="flex flex-col justify-between min-w-0 flex-1 gap-3">
          <div>
            <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-cyan-600 dark:text-cyan-400">
              {hidden ? '••••••' : fmtVolume(Math.round(totalVolumeMonth))}
            </p>
            <p className="text-xs text-muted-foreground mt-1 truncate tabular-nums">
              {hidden ? '+ ••••••' : inProgressText}
            </p>
          </div>

          {/* Weekly level bar chart */}
          <div className="flex items-end justify-between gap-1.5 pt-1" role="img" aria-label="Volume produzido por dia da semana">
            {(weekVolumeByDay || []).map((day) => {
              const ratio = hidden ? 0 : (day.volume || 0) / maxDayVolume;
              const heightPct = day.volume > 0 && !hidden ? Math.max(12, Math.round(ratio * 100)) : 0;
              const cleanLabel = (day.label || '').replace(/\.$/, '');
              const formattedVol = fmtVolume(Math.round(day.volume || 0));
              return (
                <div
                  key={day.label}
                  className="group relative flex flex-col items-center gap-1.5 flex-1 min-w-0 cursor-default"
                >
                  {!hidden && (
                    <div
                      role="tooltip"
                      className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-[11px] font-medium text-popover-foreground shadow-md opacity-0 translate-y-1 transition-all duration-150 group-hover:opacity-100 group-hover:translate-y-0 tabular-nums"
                    >
                      <span className="text-muted-foreground mr-1">{cleanLabel}:</span>
                      <span className="font-semibold text-cyan-600 dark:text-cyan-400">{formattedVol}</span>
                    </div>
                  )}
                  <div className="w-full max-w-[18px] h-14 rounded-t-sm bg-muted/80 dark:bg-slate-800/80 flex items-end overflow-hidden transition-colors group-hover:bg-muted dark:group-hover:bg-slate-700/80">
                    <div
                      className="w-full rounded-t-sm bg-cyan-500 dark:bg-cyan-400 transition-all duration-500 ease-out group-hover:brightness-110"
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

        {/* Right column: circular progress ring */}
        <div className="flex flex-col items-center shrink-0">
          <CircularGoalRing
            percent={goalPercent}
            count={finishedOpsCount}
            label={'OPs\nFinalizadas'}
            hidden={hidden}
          />
          <p className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 mt-2 tabular-nums">
            {hidden ? '••% da meta' : `${roundedPercent}% da meta`}
          </p>
          <p className="text-[11px] text-muted-foreground tabular-nums">
            {hidden ? 'de ••••••' : `de ${fmtVolume(volumeGoal)}`}
          </p>
        </div>
      </div>
    </div>
  );
}

export function RevenueKpiCard({
  title,
  revenueMonth,
  revenueWithoutTaxText,
  revenueSeries,
  revenueGoal = MONTHLY_REVENUE_GOAL,
  hidden,
  onToggleEye,
  showLabel,
  hideLabel,
}) {
  const gradientId = useId();
  const goalPercent = revenueGoal > 0 ? (revenueMonth / revenueGoal) * 100 : 0;
  const clampedPercent = hidden ? 0 : Math.max(0, Math.min(100, goalPercent));
  const roundedPercent = Math.round(goalPercent);

  const { linePath, areaPath } = useMemo(() => {
    const values = (revenueSeries && revenueSeries.length >= 2) ? revenueSeries : [0, 0];
    const width = 280;
    const height = 64;
    const padX = 4;
    const padTop = 8;
    const padBottom = 6;
    const maxVal = Math.max(...values, 1);
    const usableW = width - padX * 2;
    const usableH = height - padTop - padBottom;

    const pts = values.map((val, idx) => ({
      x: padX + (idx / (values.length - 1)) * usableW,
      y: padTop + usableH - (val / maxVal) * usableH,
    }));

    const line = buildSmoothPath(pts);
    const last = pts[pts.length - 1];
    const first = pts[0];
    const area = `${line} L ${last.x.toFixed(2)} ${height} L ${first.x.toFixed(2)} ${height} Z`;
    return { linePath: line, areaPath: area };
  }, [revenueSeries]);

  return (
    <div className="bg-card rounded-xl border border-border p-5 flex flex-col gap-2.5 shadow-sm">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider truncate">
          {title}
        </p>
        <button
          type="button"
          onClick={onToggleEye}
          className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer shrink-0"
          title={hidden ? showLabel : hideLabel}
          aria-label={hidden ? showLabel : hideLabel}
        >
          {hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>

      {/* Main Value */}
      <div>
        <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-emerald-600 dark:text-emerald-400">
          {hidden ? '••••••' : fmtCurrency(revenueMonth)}
        </p>
        {revenueWithoutTaxText && (
          <p className="text-xs text-muted-foreground mt-1 truncate tabular-nums">
            {hidden ? '••••••' : revenueWithoutTaxText}
          </p>
        )}
      </div>

      {/* Sparkline Area Chart */}
      <div className={`w-full h-14 mt-auto transition-all duration-300 ${hidden ? 'opacity-25 blur-[2px] select-none' : ''}`}>
        <svg
          viewBox="0 0 280 64"
          preserveAspectRatio="none"
          className="w-full h-full overflow-visible"
          role="img"
          aria-label="Evolução da receita no mês"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d={areaPath}
            fill={`url(#${gradientId})`}
            className="text-emerald-500 dark:text-emerald-400"
          />
          <path
            d={linePath}
            fill="none"
            strokeWidth="2.25"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-emerald-500 dark:stroke-emerald-400"
          />
        </svg>
      </div>

      {/* Progress Bar & Goal */}
      <div className="space-y-2">
        <div
          className="w-full h-2 rounded-full bg-muted dark:bg-slate-800 overflow-hidden"
          role="progressbar"
          aria-valuenow={hidden ? 0 : Math.min(100, roundedPercent)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-full bg-emerald-500 dark:bg-emerald-400 transition-all duration-500 ease-out"
            style={{ width: `${clampedPercent}%` }}
          />
        </div>
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground tabular-nums">
            {hidden ? 'Meta mensal: ••••' : `Meta mensal: ${roundedPercent}% atingida`}
          </span>
          <span className="text-[11px] text-muted-foreground tabular-nums shrink-0">
            {hidden ? 'de ••••••' : `de ${fmtCurrency(revenueGoal)}`}
          </span>
        </div>
      </div>
    </div>
  );
}

export function OrdersKpiCard({
  title,
  openOrdersCount,
  ordersLabel,
  openVolume,
  lateOrders,
  nextExpectedDate,
  onOpenCalendar,
}) {
  const lateVolume = useMemo(
    () => (lateOrders || []).reduce((s, o) => s + (o.volume_pending || 0), 0),
    [lateOrders]
  );

  const lateClients = useMemo(() => {
    const names = Array.from(
      new Set((lateOrders || []).map((o) => (o.client || '').trim()).filter(Boolean))
    );
    if (names.length === 0) return null;
    if (names.length <= 2) return names.join(', ');
    return `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
  }, [lateOrders]);

  return (
    <div className="bg-card rounded-xl border border-border p-5 flex flex-col gap-2.5 shadow-sm">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider truncate">
          {title}
        </p>
        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenCalendar && (
            <button
              type="button"
              onClick={onOpenCalendar}
              className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
              title="Calendário de entregas"
              aria-label="Calendário de entregas"
            >
              <Calendar className="w-4 h-4" />
            </button>
          )}
          <div className="w-7 h-7 rounded-md flex items-center justify-center bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <ClipboardList className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Main Value */}
      <div>
        <p className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground tabular-nums">
          {openOrdersCount}{' '}
          <span className="text-lg font-semibold text-muted-foreground">{ordersLabel}</span>
        </p>
        <p className="text-xs text-muted-foreground mt-1 tabular-nums">
          {fmtNumber(openVolume, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} L pendentes
        </p>
      </div>

      {/* Late Orders Alert Callout */}
      {lateOrders.length > 0 ? (
        <div className="mt-auto rounded-lg border border-amber-500/30 bg-amber-500/10 dark:bg-amber-500/10 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <p className="text-xs font-semibold tabular-nums">
              {lateOrders.length} {lateOrders.length === 1 ? 'Pedido em Atraso' : 'Pedidos em Atraso'} ({fmtVolume(Math.round(lateVolume))})
            </p>
          </div>
          {lateClients && (
            <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80 mt-1 pl-6 truncate">
              Cliente: {lateClients}
            </p>
          )}
        </div>
      ) : (
        <div className="mt-auto rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <p className="text-xs font-medium">Nenhum pedido em atraso</p>
        </div>
      )}

      {/* Footer: next expected date */}
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground pt-2 border-t border-border/60">
        <span className="inline-flex items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5 shrink-0" />
          <span>Próxima entrega prevista</span>
        </span>
        <span className="font-medium text-foreground tabular-nums">
          {nextExpectedDate ? fmtDate(nextExpectedDate, { day: 'numeric', month: 'long', year: 'numeric' }) : '—'}
        </span>
      </div>
    </div>
  );
}
