import { useMemo } from "react";
import {
  BarChart3,
  ArrowLeftRight,
  Package,
  CheckCircle2,
  Wallet,
  AlertTriangle,
  ArrowRight,
} from "lucide-react";
import {
  formatVolume,
  formatNum,
  formatCurrency,
} from "@transbordo/lib/format";

/** Até 6 clientes na legenda: 3 linhas × 2 colunas (sem crescer o card). */
const LEGEND_ROWS = 3;
const LEGEND_COLS = 2;
const DONUT_SEGMENT_LIMIT = LEGEND_ROWS * LEGEND_COLS;
const DONUT_COLORS = [
  "#10b981",
  "#34d399",
  "#059669",
  "#6ee7b7",
  "#047857",
  "#a7f3d0",
];

function CircularStatRing({ percent, count, label, strokeClassName }) {
  const size = 96;
  const strokeWidth = 8;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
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
          className={`${strokeClassName} transition-all duration-500 ease-out`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center px-2 text-center">
        <span className="text-xl font-bold leading-none text-foreground tabular-nums">
          {count}
        </span>
        <span className="text-[10px] font-medium leading-tight text-muted-foreground mt-1 whitespace-pre-line">
          {label}
        </span>
      </div>
    </div>
  );
}

export function VolumeMonthKpiCard({
  title = "Volume transbordado no mês",
  totalVolumeMonth = 0,
  volumeToday = 0,
  transfersCount = 0,
  weekVolumeByDay = [],
  volumeGoal = 0,
  loading = false,
}) {
  const goalPercent = volumeGoal > 0 ? (totalVolumeMonth / volumeGoal) * 100 : 0;
  const roundedPercent = Math.round(goalPercent);
  const maxDayVolume = useMemo(
    () => Math.max(...(weekVolumeByDay || []).map((d) => d.volume || 0), 1),
    [weekVolumeByDay]
  );

  return (
    <div className="bg-card rounded-xl border border-border p-5 flex flex-col gap-2.5 shadow-sm h-full">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider truncate">
          {title}
        </p>
        <div className="w-7 h-7 rounded-md flex items-center justify-center bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 shrink-0">
          <BarChart3 className="w-4 h-4" />
        </div>
      </div>

      <div className="flex items-stretch justify-between gap-4 flex-1">
        <div className="flex flex-col justify-between min-w-0 flex-1 gap-3">
          <div>
            <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-cyan-600 dark:text-cyan-400">
              {loading ? "…" : `${formatNum(totalVolumeMonth, 0)} L`}
            </p>
            <p className="text-xs text-muted-foreground mt-1 truncate tabular-nums">
              {loading
                ? "Carregando..."
                : `+ ${formatVolume(volumeToday)} L hoje`}
            </p>
          </div>

          <div
            className="flex items-end justify-start gap-1 pt-1"
            role="img"
            aria-label="Volume transbordado por dia da semana"
          >
            {(weekVolumeByDay || []).map((day) => {
              const ratio = (day.volume || 0) / maxDayVolume;
              const heightPct =
                day.volume > 0 && !loading
                  ? Math.max(12, Math.round(ratio * 100))
                  : 0;
              const cleanLabel = (day.label || "").replace(/\.$/, "");
              const formattedVol = `${formatNum(day.volume || 0, 0)} L`;
              return (
                <div
                  key={day.label}
                  className="group relative flex flex-col items-center gap-1.5 w-7 shrink-0 cursor-default"
                >
                  {!loading && (
                    <div
                      role="tooltip"
                      className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-[11px] font-medium text-popover-foreground shadow-md opacity-0 translate-y-1 transition-all duration-150 group-hover:opacity-100 group-hover:translate-y-0 tabular-nums"
                    >
                      <span className="text-muted-foreground mr-1">
                        {cleanLabel}:
                      </span>
                      <span className="font-semibold text-cyan-600 dark:text-cyan-400">
                        {formattedVol}
                      </span>
                    </div>
                  )}
                  <div className="w-[18px] h-14 rounded-t-sm bg-muted/80 dark:bg-slate-800/80 flex items-end overflow-hidden transition-colors group-hover:bg-muted dark:group-hover:bg-slate-700/80">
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

        <div className="flex flex-col items-center shrink-0">
          <CircularStatRing
            percent={loading ? 0 : goalPercent}
            count={loading ? "…" : transfersCount}
            label={"Transbordos\nno mês"}
            strokeClassName="stroke-cyan-500 dark:stroke-cyan-400"
          />
          <p className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 mt-2 tabular-nums">
            {loading
              ? "…"
              : volumeGoal > 0
                ? `${roundedPercent}% da meta`
                : "Sem meta"}
          </p>
          <p className="text-[11px] text-muted-foreground tabular-nums">
            {loading
              ? "…"
              : volumeGoal > 0
                ? `de ${formatNum(Math.round(volumeGoal), 0)} L`
                : "média desde out."}
          </p>
        </div>
      </div>
    </div>
  );
}

export function WeekVolumeKpiCard({
  title = "Transbordado na semana",
  weekVolume = 0,
  transfersCount = 0,
  monthVolume = 0,
  volumeByClient = [],
  weekPeriodText,
  loading = false,
}) {
  const weekSharePercent =
    monthVolume > 0 ? (weekVolume / monthVolume) * 100 : 0;
  const roundedPercent = Math.round(weekSharePercent);

  const clientSegments = useMemo(() => {
    const sorted = [...(volumeByClient || [])]
      .filter((c) => (c.volume || 0) > 0)
      .sort((a, b) => (b.volume || 0) - (a.volume || 0));

    if (sorted.length === 0) return [];

    const limited =
      sorted.length <= DONUT_SEGMENT_LIMIT
        ? sorted
        : [
            ...sorted.slice(0, DONUT_SEGMENT_LIMIT - 1),
            {
              name: `Outros (${sorted.length - (DONUT_SEGMENT_LIMIT - 1)})`,
              volume: sorted
                .slice(DONUT_SEGMENT_LIMIT - 1)
                .reduce((s, c) => s + (c.volume || 0), 0),
            },
          ];

    const total = limited.reduce((s, c) => s + (c.volume || 0), 0) || 1;
    return limited.map((c, i) => ({
      ...c,
      color: DONUT_COLORS[i % DONUT_COLORS.length],
      percent: Math.round(((c.volume || 0) / total) * 100),
    }));
  }, [volumeByClient]);

  const donutBackground = useMemo(() => {
    if (loading || clientSegments.length === 0) {
      return "conic-gradient(#e5e7eb 0deg 360deg)";
    }
    let cursor = 0;
    const stops = clientSegments.map((seg) => {
      const start = cursor;
      const sweep = ((seg.volume || 0) / Math.max(weekVolume, 1)) * 360;
      cursor += sweep;
      return `${seg.color} ${start.toFixed(2)}deg ${cursor.toFixed(2)}deg`;
    });
    if (cursor < 360) {
      stops.push(`#e5e7eb ${cursor.toFixed(2)}deg 360deg`);
    }
    return `conic-gradient(${stops.join(", ")})`;
  }, [clientSegments, loading, weekVolume]);

  return (
    <div className="bg-card rounded-xl border border-border p-5 flex flex-col gap-2.5 shadow-sm h-full">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider truncate">
          {title}
        </p>
        <div className="w-7 h-7 rounded-md flex items-center justify-center bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0">
          <ArrowLeftRight className="w-4 h-4" />
        </div>
      </div>

      <div>
        <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-emerald-600 dark:text-emerald-400">
          {loading ? "…" : `${formatNum(weekVolume, 0)} L`}
        </p>
        <p className="text-xs text-muted-foreground mt-1 truncate tabular-nums">
          {loading
            ? "Carregando..."
            : `${transfersCount} transbordo${transfersCount === 1 ? "" : "s"} na semana`}
        </p>
      </div>

      <div className="mt-auto flex items-center gap-3 h-14 shrink-0">
        <div
          className="relative w-14 h-14 shrink-0 rounded-full"
          style={{ background: donutBackground }}
          role="img"
          aria-label="Volume da semana distribuído por cliente"
        >
          <div className="absolute inset-[28%] rounded-full bg-card" />
        </div>

        <div className="min-w-0 flex-1 h-full">
          {loading ? (
            <p className="text-xs text-muted-foreground">Carregando…</p>
          ) : clientSegments.length === 0 ? (
            <p className="text-xs text-muted-foreground">Sem volume na semana</p>
          ) : (
            <div
              className="grid grid-rows-3 grid-flow-col gap-x-3 gap-y-1 h-full content-center"
              style={{ gridTemplateColumns: `repeat(${LEGEND_COLS}, minmax(0, 1fr))` }}
            >
              {clientSegments.map((seg) => (
                <div
                  key={seg.name}
                  className="flex items-center gap-1 min-w-0 text-[10px] leading-none"
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: seg.color }}
                    aria-hidden="true"
                  />
                  <span
                    className="truncate text-muted-foreground"
                    title={seg.name}
                  >
                    {seg.name}
                  </span>
                  <span className="ml-auto tabular-nums font-semibold text-emerald-600 dark:text-emerald-400 shrink-0 pl-1">
                    {seg.percent}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground tabular-nums">
            {loading
              ? "Participação no mês: …"
              : `${roundedPercent}% do volume do mês`}
          </span>
          <span className="text-[11px] text-muted-foreground tabular-nums shrink-0">
            {loading ? "…" : `de ${formatNum(monthVolume, 0)} L`}
          </span>
        </div>
        {weekPeriodText && (
          <p className="text-[11px] text-muted-foreground pt-1 border-t border-border/60 truncate">
            {weekPeriodText}
          </p>
        )}
      </div>
    </div>
  );
}

export function StockKpiCard({
  title = "Em estoque",
  totalUnits = 0,
  totalCost = 0,
  itemsWithBalance = 0,
  loading = false,
}) {
  const hasStock = !loading && totalUnits > 0;

  return (
    <div className="bg-card rounded-xl border border-border p-5 flex flex-col gap-2.5 shadow-sm h-full">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider truncate">
          {title}
        </p>
        <div className="w-7 h-7 rounded-md flex items-center justify-center bg-amber-500/10 text-amber-600 dark:text-amber-400 shrink-0">
          <Package className="w-4 h-4" />
        </div>
      </div>

      <div>
        <p className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground tabular-nums">
          {loading ? "…" : formatNum(totalUnits, 0)}{" "}
          <span className="text-lg font-semibold text-muted-foreground">
            un.
          </span>
        </p>
        <p className="text-xs text-muted-foreground mt-1 tabular-nums">
          {loading ? "Carregando..." : "unidades mistas em estoque"}
        </p>
      </div>

      {hasStock ? (
        <div className="mt-auto rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
            <Wallet className="w-4 h-4 shrink-0" />
            <p className="text-xs font-semibold tabular-nums">
              Custo total: {formatCurrency(totalCost)}
            </p>
          </div>
          <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80 mt-1 pl-6 truncate">
            {itemsWithBalance} item{itemsWithBalance === 1 ? "" : "s"} com saldo
          </p>
        </div>
      ) : (
        <div className="mt-auto rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <p className="text-xs font-medium">
            {loading ? "Carregando estoque…" : "Nenhum item com saldo"}
          </p>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground pt-2 border-t border-border/60">
        <span>Itens com saldo</span>
        <span className="font-medium text-foreground tabular-nums">
          {loading ? "…" : itemsWithBalance}
        </span>
      </div>
    </div>
  );
}

export function WmsPendingKpiCard({
  title = "Status WMS - Pendente",
  nokCount = 0,
  loading = false,
  onOpenEstoque,
}) {
  const hasPending = !loading && nokCount > 0;

  return (
    <div className="bg-card rounded-xl border border-border p-5 flex flex-col gap-2.5 shadow-sm h-full">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider truncate">
          {title}
        </p>
        <div className="w-7 h-7 rounded-md flex items-center justify-center bg-rose-500/10 text-rose-600 dark:text-rose-400 shrink-0">
          <AlertTriangle className="w-4 h-4" />
        </div>
      </div>

      <div>
        <p className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground tabular-nums">
          {loading ? "…" : formatNum(nokCount, 0)}{" "}
          <span className="text-lg font-semibold text-muted-foreground">
            {nokCount === 1 ? "item" : "itens"}
          </span>
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          {loading ? "Carregando..." : "com status WMS NOK"}
        </p>
      </div>

      {hasPending ? (
        <div className="mt-auto rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <p className="text-xs font-semibold">
              Pendente de liberação no WMS
            </p>
          </div>
          <p className="text-[11px] text-rose-800/80 dark:text-rose-300/80 mt-1 pl-6 truncate">
            {nokCount} registro{nokCount === 1 ? "" : "s"} aguardando OK
          </p>
        </div>
      ) : (
        <div className="mt-auto rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <p className="text-xs font-medium">
            {loading ? "Carregando WMS…" : "Nenhum item com WMS NOK"}
          </p>
        </div>
      )}

      <div className="pt-2 border-t border-border/60">
        <button
          type="button"
          onClick={onOpenEstoque}
          disabled={loading || !onOpenEstoque}
          className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400 hover:bg-rose-500/15 disabled:opacity-50 transition-colors cursor-pointer"
        >
          Ver no Estoque
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
