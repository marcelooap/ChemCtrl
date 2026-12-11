import React, { useMemo, useState } from 'react';
import moment from 'moment';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, AlertTriangle } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { fmtVolume, fmtDate } from '@/i18n/formatters';

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export default function OrdersCalendarDialog({ open, onOpenChange, orders = [] }) {
  const [currentMonth, setCurrentMonth] = useState(() => moment().startOf('month'));
  const [selectedDayKey, setSelectedDayKey] = useState(null);

  const todayKey = moment().format('YYYY-MM-DD');

  // Agrupa pedidos pendentes por data prevista (YYYY-MM-DD)
  const { ordersByDate, withoutDateCount } = useMemo(() => {
    const map = new Map();
    let noDate = 0;
    for (const o of orders) {
      if (!o.expected_date) {
        noDate += 1;
        continue;
      }
      const m = moment(o.expected_date, 'YYYY-MM-DD');
      if (!m.isValid()) {
        noDate += 1;
        continue;
      }
      const key = m.format('YYYY-MM-DD');
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(o);
    }
    return { ordersByDate: map, withoutDateCount: noDate };
  }, [orders]);

  // Dias da grade do mês atual (inclui espaços antes/depois para alinhar semanas)
  const calendarCells = useMemo(() => {
    const startOfMonth = currentMonth.clone().startOf('month');
    const endOfMonth = currentMonth.clone().endOf('month');
    const startWeekday = startOfMonth.day(); // 0 = Dom
    const daysInMonth = endOfMonth.date();

    const cells = [];
    for (let i = 0; i < startWeekday; i++) {
      cells.push({ key: `empty-start-${i}`, empty: true });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const m = startOfMonth.clone().date(day);
      const key = m.format('YYYY-MM-DD');
      cells.push({
        key,
        day,
        date: m,
        isToday: key === todayKey,
        items: ordersByDate.get(key) || [],
      });
    }
    const trailing = (7 - (cells.length % 7)) % 7;
    for (let i = 0; i < trailing; i++) {
      cells.push({ key: `empty-end-${i}`, empty: true });
    }
    return cells;
  }, [currentMonth, ordersByDate, todayKey]);

  const monthLabel = currentMonth
    .toDate()
    .toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const formattedMonthLabel = monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1);

  const selectedItems = selectedDayKey ? ordersByDate.get(selectedDayKey) || [] : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl w-[96vw] max-h-[90vh] flex flex-col overflow-hidden">
        <DialogHeader className="pb-2 border-b border-border">
          <div className="flex items-center justify-between gap-3 pr-6 flex-wrap">
            <DialogTitle className="flex items-center gap-2 text-base font-semibold">
              <CalendarIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              Calendário de Entregas Pendentes
            </DialogTitle>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCurrentMonth((m) => m.clone().subtract(1, 'month'))}
                className="w-7 h-7 rounded-md border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                aria-label="Mês anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-semibold text-foreground min-w-[130px] text-center">
                {formattedMonthLabel}
              </span>
              <button
                type="button"
                onClick={() => setCurrentMonth((m) => m.clone().add(1, 'month'))}
                className="w-7 h-7 rounded-md border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                aria-label="Próximo mês"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setCurrentMonth(moment().startOf('month'))}
                className="ml-1 px-2 py-1 rounded-md border border-border text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
              >
                Hoje
              </button>
            </div>
          </div>
        </DialogHeader>

        <div className="overflow-y-auto flex-1 py-2 space-y-3">
          {/* Legenda */}
          <div className="flex items-center justify-end gap-4 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
              Em atraso
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-cyan-500" />
              No prazo
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
              Hoje
            </span>
          </div>

          {/* Weekday headers */}
          <div className="grid grid-cols-7 gap-1.5 text-center">
            {WEEKDAYS.map((wd) => (
              <div key={wd} className="text-[11px] font-semibold text-muted-foreground uppercase py-1">
                {wd}
              </div>
            ))}
          </div>

          {/* Calendar grid */}
          <div className="grid grid-cols-7 gap-1.5">
            {calendarCells.map((cell) => {
              if (cell.empty) {
                return <div key={cell.key} className="min-h-[96px] rounded-lg bg-muted/15 dark:bg-slate-900/20" />;
              }

              const hasItems = cell.items.length > 0;
              const isSelected = selectedDayKey === cell.key;
              const hasLate = cell.items.some(
                (o) =>
                  o.status !== 'Em produção' &&
                  moment(o.expected_date, 'YYYY-MM-DD').isBefore(moment(), 'day')
              );

              return (
                <div
                  key={cell.key}
                  onClick={() => hasItems && setSelectedDayKey(isSelected ? null : cell.key)}
                  className={`min-h-[96px] rounded-lg border p-2 flex flex-col gap-1.5 transition-colors ${
                    isSelected
                      ? 'border-cyan-500 bg-cyan-500/10'
                      : hasLate
                      ? 'border-rose-500/60 bg-rose-500/[0.06] dark:bg-rose-950/25'
                      : cell.isToday
                      ? 'border-amber-500/60 bg-amber-500/5'
                      : 'border-border bg-card'
                  } ${hasItems ? 'cursor-pointer hover:border-cyan-500/60' : ''}`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-[11px] font-semibold tabular-nums leading-none ${
                        cell.isToday
                          ? 'px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950'
                          : hasLate
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-muted-foreground'
                      }`}
                    >
                      {cell.day}
                    </span>
                    {hasItems && (
                      <span
                        className={`inline-flex items-center gap-0.5 text-[10px] font-semibold tabular-nums ${
                          hasLate
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-cyan-600 dark:text-cyan-400'
                        }`}
                        title={hasLate ? 'Possui pedido(s) em atraso' : undefined}
                      >
                        {hasLate && <AlertTriangle className="w-3 h-3 shrink-0" />}
                        {cell.items.length}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    {cell.items.slice(0, 3).map((o) => {
                      const isLate =
                        o.status !== 'Em produção' &&
                        moment(o.expected_date, 'YYYY-MM-DD').isBefore(moment(), 'day');
                      return (
                        <div
                          key={o.id}
                          title={`${isLate ? '[ATRASADO] ' : ''}${o.product || '—'} · ${fmtVolume(Math.round(o.volume_pending || 0))} (${o.client || '—'})`}
                          className={`rounded-md px-1.5 py-1 text-[10px] leading-snug border ${
                            isLate
                              ? 'bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-500/35'
                              : 'bg-cyan-500/15 text-cyan-800 dark:text-cyan-300 border-cyan-500/30'
                          }`}
                        >
                          <div className="font-semibold break-words whitespace-normal">
                            {o.product || '—'}
                          </div>
                          <div className="tabular-nums font-medium opacity-85 mt-0.5">
                            {fmtVolume(Math.round(o.volume_pending || 0))}
                          </div>
                        </div>
                      );
                    })}
                    {cell.items.length > 3 && (
                      <div className="text-[10px] font-medium text-muted-foreground pl-1">
                        +{cell.items.length - 3} mais
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Selected day details */}
          {selectedDayKey && selectedItems.length > 0 && (
            <div className="rounded-xl border border-border bg-muted/30 dark:bg-slate-900/50 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-foreground">
                  Entregas previstas em{' '}
                  {fmtDate(moment(selectedDayKey, 'YYYY-MM-DD').toDate(), {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })}
                </p>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {selectedItems.length} {selectedItems.length === 1 ? 'pedido' : 'pedidos'}
                </span>
              </div>
              <div className="space-y-1.5">
                {selectedItems.map((o) => {
                  const isLate =
                    o.status !== 'Em produção' &&
                    moment(o.expected_date, 'YYYY-MM-DD').isBefore(moment(), 'day');
                  return (
                    <div
                      key={o.id}
                      className="rounded-lg border border-border bg-card px-3 py-2 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground truncate">{o.product || '—'}</p>
                        <p className="text-muted-foreground truncate">
                          {o.client || '—'}
                          {o.order_number ? ` · Pedido ${o.order_number}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {isLate && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30">
                            <AlertTriangle className="w-3 h-3" />
                            Atrasado
                          </span>
                        )}
                        <span className="font-bold tabular-nums text-cyan-600 dark:text-cyan-400">
                          {fmtVolume(Math.round(o.volume_pending || 0))}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {withoutDateCount > 0 && (
            <p className="text-[11px] text-muted-foreground text-right">
              {withoutDateCount} {withoutDateCount === 1 ? 'pedido pendente' : 'pedidos pendentes'} sem data prevista informada.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
