import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { entities } from '@transbordo/services/entities';
import { fmtDate, fmtVolume } from '@/i18n/formatters';
import { buildFiltracaoHomeMetrics } from '@filtracao/lib/homeMetrics';
import { listFiltracoesOperacionais } from '@transbordo/lib/filtracao';
import {
  MonthVolumeKpiCard,
  WeekVolumeKpiCard,
  SaeAverageKpiCard,
} from '@filtracao/components/home/HomeKpiCards';
import WeekOperationsCard from '@filtracao/components/home/WeekOperationsCard';

export default function Home() {
  const { t } = useTranslation();
  const [filtracoes, setFiltracoes] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const rows = await listFiltracoesOperacionais(entities, '-created_date');
        if (!cancelled) setFiltracoes(Array.isArray(rows) ? rows : []);
      } catch {
        if (!cancelled) setFiltracoes([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const metrics = useMemo(() => buildFiltracaoHomeMetrics(filtracoes), [filtracoes]);
  const subtitleDate = fmtDate(new Date(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  if (loading && filtracoes.length === 0) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-4 border-border border-t-orange-500 rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="pb-4">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-foreground">
          {t('filtracao.home.title')}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t('filtracao.home.subtitle', { date: subtitleDate })}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
        <MonthVolumeKpiCard
          title={t('filtracao.home.volumeMonth')}
          totalVolumeMonth={metrics.monthVolume}
          pendingVolume={metrics.pendingVolume}
          pendingText={t('filtracao.home.pendingVolume', {
            volume: fmtVolume(Math.round(metrics.pendingVolume)),
            count: metrics.pendingCount,
          })}
          operationsCount={metrics.monthOperationsCount}
          transfersCount={metrics.monthTransfersCount}
          weekVolumeByDay={metrics.weekVolumeByDay}
          volumeGoal={metrics.volumeGoal}
        />
        <WeekVolumeKpiCard
          title={t('filtracao.home.volumeWeek')}
          weekVolume={metrics.weekVolume}
          analyzedWeekCount={metrics.analyzedWeekCount}
          weekPeriodText={t('filtracao.home.weekPeriod', {
            start: fmtDate(metrics.weekStart.toDate()),
            end: fmtDate(metrics.weekEnd.toDate()),
          })}
        />
        <SaeAverageKpiCard
          title={t('filtracao.home.saeAverage')}
          saeAverage={metrics.saeAverage}
          saeSamples={metrics.saeSamples}
          particleAverages={metrics.particleAverages}
        />
      </div>

      <WeekOperationsCard
        title={t('filtracao.home.weekOperations')}
        subtitle={t('filtracao.home.weekPeriod', {
          start: fmtDate(metrics.weekStart.toDate()),
          end: fmtDate(metrics.weekEnd.toDate()),
        })}
        operations={metrics.weekOperations}
      />
    </div>
  );
}
