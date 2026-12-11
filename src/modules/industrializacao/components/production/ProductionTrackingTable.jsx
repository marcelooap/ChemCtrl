import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Zap, ArrowRight, Eye, Clock, Settings2 } from 'lucide-react';
import moment from 'moment';
import { fmtVolume } from '@/i18n/formatters';
import { translatePackagingType, translateProductionStatus } from '@/i18n/domainMaps';

const STAGE_STEPS = [
  'Aguardando Início',
  'Em Produção',
  'Qualidade',
  'Envase',
  'Finalizado',
];

const STATUS_TO_DOT_COUNT = {
  'Aguardando Início': 1,
  'Em Produção': 2,
  'Qualidade': 3,
  'Envase': 4,
  'Finalizado': 5,
};

const STAGE_STYLES = {
  'Aguardando Início': {
    badge: 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/25',
    dot: 'bg-slate-500 dark:bg-slate-400 border-slate-500 dark:border-slate-400',
  },
  'Em Produção': {
    badge: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
    dot: 'bg-sky-500 dark:bg-sky-400 border-sky-500 dark:border-sky-400',
  },
  Pausada: {
    badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
    dot: 'bg-amber-500 dark:bg-amber-400 border-amber-500 dark:border-amber-400',
  },
  Qualidade: {
    badge: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30',
    dot: 'bg-violet-500 dark:bg-violet-400 border-violet-500 dark:border-violet-400',
  },
  Envase: {
    badge: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30',
    dot: 'bg-orange-500 dark:bg-orange-400 border-orange-500 dark:border-orange-400',
  },
  Finalizado: {
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    dot: 'bg-emerald-500 dark:bg-emerald-400 border-emerald-500 dark:border-emerald-400',
  },
  Cancelado: {
    badge: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
    dot: 'bg-rose-500 dark:bg-rose-400 border-rose-500 dark:border-rose-400',
  },
};

function getStageStyle(status, isPaused) {
  if (isPaused) return STAGE_STYLES.Pausada;
  return STAGE_STYLES[status] || STAGE_STYLES['Aguardando Início'];
}

function fmtHHmm(iso) {
  if (!iso) return null;
  const m = moment(iso);
  return m.isValid() ? m.format('HH:mm') : null;
}

function getStageStatusInfo(p) {
  const isPaused = p.status === 'Em Produção' && Boolean(p.pause_start_time);
  const operator = (p.operator || '').trim();

  if (p.status === 'Aguardando Início') {
    return { text: '-', muted: true, showClock: false };
  }

  if (isPaused) {
    const hhmm = fmtHHmm(p.pause_start_time);
    const who = operator ? ` por ${operator}` : '';
    const when = hhmm ? ` às ${hhmm}` : '';
    return { text: `Pausada${who}${when}`, muted: false, showClock: true, tone: 'amber' };
  }

  if (p.status === 'Em Produção') {
    const wasResumed = (p.total_pause_ms || 0) > 0;
    if (wasResumed) {
      const hhmm = fmtHHmm(p.updated_date || p.start_time);
      const who = operator ? ` por ${operator}` : '';
      const when = hhmm ? ` às ${hhmm}` : '';
      return { text: `Reiniciada${who}${when}`, muted: false, showClock: true, tone: 'cyan' };
    }
    const hhmm = fmtHHmm(p.start_time);
    const who = operator ? ` por ${operator}` : '';
    const when = hhmm ? ` às ${hhmm}` : '';
    return { text: `Iniciada${who}${when}`, muted: false, showClock: true, tone: 'cyan' };
  }

  if (p.status === 'Qualidade') {
    const hhmm = fmtHHmm(p.qc_start_time || p.end_time);
    const when = hhmm ? ` · ${hhmm}` : '';
    return { text: `Aguardando liberação qualidade${when}`, muted: false, showClock: true, tone: 'purple' };
  }

  if (p.status === 'Envase') {
    const hhmm = fmtHHmm(p.envase_start_time || p.updated_date);
    const when = hhmm ? ` às ${hhmm}` : '';
    return { text: `Envase iniciado${when}`, muted: false, showClock: true, tone: 'amber' };
  }

  return { text: '-', muted: true, showClock: false };
}

function StageDots({ status, isPaused }) {
  const filledCount = STATUS_TO_DOT_COUNT[status] ?? 1;
  const activeColor = getStageStyle(status, isPaused).dot;

  return (
    <div className="flex items-center gap-1.5 mt-1.5" aria-label={`Etapa ${filledCount} de ${STAGE_STEPS.length}`}>
      {STAGE_STEPS.map((step, idx) => {
        const filled = idx < filledCount;
        return (
          <span
            key={step}
            title={translateProductionStatus(step)}
            className={`w-2 h-2 rounded-full border transition-colors ${
              filled
                ? activeColor
                : 'bg-transparent border-muted-foreground/35 dark:border-slate-600'
            }`}
          />
        );
      })}
    </div>
  );
}

const FILTER_OPTIONS = [
  { id: 'all', label: 'Todas' },
  { id: 'running', label: 'Em Execução' },
  { id: 'waiting', label: 'Aguardando' },
  { id: 'paused', label: 'Pausadas' },
];

export default function ProductionTrackingTable({
  productions,
  onBypass,
  bypassing,
  showClient = true,
  showBypass = true,
  onViewAll,
  onManage,
  onView,
  totalOrdersCount,
  maxRows = 10,
  highlightProdId = null,
}) {
  const { t, i18n } = useTranslation();
  const highlightRef = useRef(null);
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    if (highlightProdId && highlightRef.current) {
      highlightRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightProdId]);

  const filteredProductions = useMemo(() => {
    const list = productions || [];
    if (filter === 'all') return list;
    if (filter === 'waiting') return list.filter((p) => p.status === 'Aguardando Início');
    if (filter === 'paused') return list.filter((p) => p.status === 'Em Produção' && Boolean(p.pause_start_time));
    if (filter === 'running') {
      return list.filter(
        (p) =>
          (p.status === 'Em Produção' && !p.pause_start_time) ||
          p.status === 'Qualidade' ||
          p.status === 'Envase'
      );
    }
    return list;
  }, [productions, filter]);

  if (!productions || productions.length === 0) {
    return (
      <div className="px-5 py-8 text-center text-sm text-muted-foreground">
        {t('production.tracking.empty')}
      </div>
    );
  }

  const visibleRows = filteredProductions.slice(0, maxRows);

  return (
    <div>
      <div className="p-4 space-y-3">
        {visibleRows.length === 0 ? (
          <div className="py-6 text-center text-sm text-muted-foreground">
            Nenhuma produção encontrada neste filtro.
          </div>
        ) : (
          visibleRows.map((p) => {
            const isPaused = p.status === 'Em Produção' && Boolean(p.pause_start_time);
            const stageInfo = getStageStatusInfo(p);
            const stageLabel = isPaused ? 'Produção pausada' : translateProductionStatus(p.status);
            const isHighlighted = highlightProdId === p.id;

            return (
              <div
                key={p.id}
                ref={isHighlighted ? highlightRef : undefined}
                className={`rounded-xl border border-border bg-muted/25 dark:bg-slate-900/50 hover:bg-muted/45 dark:hover:bg-slate-800/60 transition-colors px-4 py-3.5 ${
                  isHighlighted ? 'ring-2 ring-primary bg-primary/5' : ''
                }`}
              >
                <div className="flex flex-col xl:flex-row xl:items-center gap-3 xl:gap-4">
                  {/* Info columns */}
                  <div
                    className={`grid grid-cols-2 sm:grid-cols-3 ${
                      showClient ? 'lg:grid-cols-6' : 'lg:grid-cols-5'
                    } gap-3 flex-1 min-w-0 items-center`}
                  >
                    {/* Nº OP */}
                    <div className="min-w-0">
                      <p className="text-[11px] text-muted-foreground mb-1">{t('production.opNumber')}</p>
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border border-cyan-500/25">
                        {p.op_number}
                      </span>
                    </div>

                    {/* Produto */}
                    <div className="min-w-0">
                      <p className="text-[11px] text-muted-foreground mb-1">{t('common.product')}</p>
                      <p className="text-sm font-medium text-foreground truncate" title={p.product}>
                        {p.product}
                      </p>
                    </div>

                    {/* Cliente */}
                    {showClient && (
                      <div className="min-w-0">
                        <p className="text-[11px] text-muted-foreground mb-1">{t('common.client')}</p>
                        <p className="text-sm text-foreground/90 truncate" title={p.client}>
                          {p.client}
                        </p>
                      </div>
                    )}

                    {/* Volume */}
                    <div className="min-w-0">
                      <p className="text-[11px] text-muted-foreground mb-1">{t('production.tracking.volume')}</p>
                      <p className="text-sm font-bold tabular-nums text-cyan-600 dark:text-cyan-400">
                        {fmtVolume(p.volume || 0, 'L', i18n.language)}
                      </p>
                    </div>

                    {/* Embalagem */}
                    <div className="min-w-0">
                      <p className="text-[11px] text-muted-foreground mb-1">{t('production.tracking.packaging')}</p>
                      <p className="text-sm text-foreground/90 truncate" title={translatePackagingType(p.packaging_type)}>
                        {translatePackagingType(p.packaging_type)}
                      </p>
                    </div>

                    {/* Etapa + Bolinhas */}
                    <div className="min-w-0">
                      <span
                        className={`inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-md text-[11px] font-medium border ${getStageStyle(p.status, isPaused).badge}`}
                      >
                        {stageLabel}
                      </span>
                      <StageDots status={p.status} isPaused={isPaused} />
                    </div>
                  </div>

                  {/* Status / Horário ao lado */}
                  <div className="xl:w-64 shrink-0 flex items-center gap-1.5 text-xs">
                    {stageInfo.showClock && (
                      <Clock className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span
                      className={`truncate ${
                        stageInfo.muted
                          ? 'text-muted-foreground'
                          : stageInfo.tone === 'amber'
                          ? 'text-amber-700 dark:text-amber-400 font-medium'
                          : 'text-muted-foreground'
                      }`}
                      title={stageInfo.text}
                    >
                      {stageInfo.text}
                    </span>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 shrink-0 justify-end">
                    {onView && (
                      <button
                        type="button"
                        onClick={() => onView(p)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-border bg-background/60 hover:bg-accent text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                        title={t('clients.screen.view')}
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {showBypass && (
                      <button
                        type="button"
                        onClick={() => onBypass?.(p)}
                        disabled={bypassing === p.id}
                        className={`inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border disabled:opacity-50 transition-colors cursor-pointer ${
                          p.bypass_qc
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25'
                            : 'border-border bg-background/60 dark:bg-slate-800/70 text-foreground/85 hover:bg-accent hover:text-foreground'
                        }`}
                      >
                        {bypassing === p.id ? (
                          <div className="w-3.5 h-3.5 border border-border border-t-current rounded-full animate-spin" />
                        ) : (
                          <Zap className="w-3.5 h-3.5" />
                        )}
                        {p.bypass_qc ? t('production.tracking.bypassActive') : 'By-pass'}
                      </button>
                    )}
                    {onManage && (
                      <button
                        type="button"
                        onClick={() => onManage(p)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-border bg-background/60 dark:bg-slate-800/70 text-foreground/85 hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
                      >
                        <Settings2 className="w-3.5 h-3.5" />
                        Gerenciar OP
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer: Ver todas + Filtros */}
      {(onViewAll || productions.length > 0) && (
        <div className="px-5 py-3 border-t border-border flex items-center justify-between gap-3 flex-wrap">
          {onViewAll ? (
            <button
              type="button"
              onClick={onViewAll}
              className="text-xs font-medium inline-flex items-center gap-1.5 text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
            >
              {t('production.tracking.viewAll')}
              {typeof totalOrdersCount === 'number' ? ` (${totalOrdersCount})` : ''}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-1.5 flex-wrap">
            {FILTER_OPTIONS.map((opt) => {
              const active = filter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilter(opt.id)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                    active
                      ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border-cyan-500/35'
                      : 'bg-transparent text-muted-foreground border-border hover:text-foreground hover:bg-muted/60'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
