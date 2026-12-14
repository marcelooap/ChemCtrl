import moment from 'moment';
import {
  PARTICULA_TAMANHOS,
  filtracaoTemSae,
  filtracaoResultadoLancadoEm,
} from '@transbordo/lib/filtracao';
import { getIntlLocale } from '@/i18n/formatters';

export const MONTHLY_VOLUME_GOAL = 60_000;

function toMoment(value) {
  if (!value) return null;
  const m = moment(value);
  return m.isValid() ? m : null;
}

/** Data de referência da operação (resultado SAE ou data operacional). */
export function getFiltracaoEventDate(row) {
  if (filtracaoTemSae(row)) {
    const launched = toMoment(filtracaoResultadoLancadoEm(row));
    if (launched) return launched;
  }
  return (
    toMoment(row?.data_operacao)
    || toMoment(row?.updated_at)
    || toMoment(row?.created_at)
    || toMoment(row?.created_date)
  );
}

function average(values) {
  if (!values.length) return null;
  const sum = values.reduce((acc, n) => acc + n, 0);
  return sum / values.length;
}

function numericField(row, key) {
  const raw = row?.[key];
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function operationKey(row) {
  const codigo = String(row?.codigo || '').trim();
  if (codigo) return codigo.toUpperCase();
  const vasilhameId = String(row?.vasilhame_id || '').trim();
  if (vasilhameId) return `VAS:${vasilhameId}`;
  return String(row?.id || '').trim();
}

/**
 * Uma linha por operação (mesmo ID/código): soma volumes e média de SAE/partículas
 * quando houver resultado lançado; caso contrário SAE/partículas ficam null ("—").
 */
export function aggregateOperationsByCodigo(rows = []) {
  const groups = new Map();

  for (const row of rows || []) {
    const key = operationKey(row);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }

  const operations = [];

  for (const [key, group] of groups) {
    const sorted = [...group].sort(
      (a, b) => filtracaoResultadoLancadoEm(b) - filtracaoResultadoLancadoEm(a)
    );
    const base = sorted[0];
    const withResult = sorted.filter((row) => filtracaoTemSae(row));
    const hasResultado = withResult.length > 0;
    const resultSource = hasResultado ? withResult : [];

    const saeAvg = hasResultado
      ? average(
        resultSource
          .map((row) => numericField(row, 'sae'))
          .filter((n) => n !== null)
      )
      : null;

    const particleFields = {};
    for (const { key: particleKey } of PARTICULA_TAMANHOS) {
      particleFields[particleKey] = hasResultado
        ? average(
          resultSource
            .map((row) => numericField(row, particleKey))
            .filter((n) => n !== null)
        )
        : null;
    }

    // Data mais recente do grupo (para exibição e ordenação: mais recente primeiro).
    let latestTs = 0;
    let dataExibicao = null;
    for (const row of sorted) {
      const event = getFiltracaoEventDate(row);
      const fallback = event || toMoment(
        row?.data_operacao
        || row?.resultado_lancado_em
        || row?.updated_at
        || row?.created_at
        || row?.created_date
      );
      if (!fallback) continue;
      const ts = fallback.valueOf();
      if (ts >= latestTs) {
        latestTs = ts;
        dataExibicao = fallback.toDate();
      }
    }
    if (!latestTs) {
      latestTs = Math.max(
        ...sorted.map((row) => filtracaoResultadoLancadoEm(row) || 0),
        0
      );
      if (latestTs > 0) dataExibicao = new Date(latestTs);
    }

    operations.push({
      id: base.id || key,
      codigo: base.codigo || key,
      data_operacao: base.data_operacao || null,
      data_exibicao: dataExibicao,
      resultado_lancado_em: base.resultado_lancado_em,
      placa: base.placa,
      barril: base.barril,
      produto_nome: base.produto_nome,
      produto_codigo: base.produto_codigo,
      cliente_nome: base.cliente_nome,
      lote: base.lote,
      composicao: base.composicao,
      volume: sorted.reduce((sum, row) => sum + (Number(row.volume) || 0), 0),
      sae: saeAvg,
      hasResultado,
      ...particleFields,
      _sort: latestTs,
    });
  }

  return operations.sort((a, b) => {
    const byDate = (b._sort || 0) - (a._sort || 0);
    if (byDate !== 0) return byDate;
    return String(a.codigo || '').localeCompare(String(b.codigo || ''), 'pt-BR');
  });
}

/**
 * Agrega métricas da Home do módulo Filtração.
 * Volume mensal/semanal considera apenas tanques com resultado SAE lançado.
 */
export function buildFiltracaoHomeMetrics(filtracoes = [], now = moment()) {
  const startOfMonth = now.clone().startOf('month');
  const weekStart = now.clone().startOf('isoWeek');
  const weekEnd = weekStart.clone().add(5, 'days').endOf('day');

  const analyzed = (filtracoes || []).filter((row) => filtracaoTemSae(row));
  const pending = (filtracoes || []).filter((row) => !filtracaoTemSae(row));

  const analyzedThisMonth = analyzed.filter((row) => {
    const d = getFiltracaoEventDate(row);
    return d && d.isSameOrAfter(startOfMonth);
  });

  const analyzedThisWeek = analyzed.filter((row) => {
    const d = getFiltracaoEventDate(row);
    return d && d.isBetween(weekStart, weekEnd, undefined, '[]');
  });

  const monthRows = (filtracoes || []).filter((row) => {
    const d = getFiltracaoEventDate(row);
    return d && d.isSameOrAfter(startOfMonth);
  });

  const weekRows = (filtracoes || []).filter((row) => {
    const d = getFiltracaoEventDate(row);
    return d && d.isBetween(weekStart, weekEnd, undefined, '[]');
  });

  const monthOperations = aggregateOperationsByCodigo(monthRows);
  const monthOperationsCount = monthOperations.length;
  const monthTransfersCount = monthRows.length;

  const monthVolume = analyzedThisMonth.reduce((s, row) => s + (Number(row.volume) || 0), 0);
  const weekVolume = analyzedThisWeek.reduce((s, row) => s + (Number(row.volume) || 0), 0);
  const pendingVolume = pending.reduce((s, row) => s + (Number(row.volume) || 0), 0);

  const weekVolumeByDay = Array.from({ length: 6 }, (_, offset) => {
    const day = weekStart.clone().add(offset, 'days');
    const label = day.toDate().toLocaleDateString(getIntlLocale(), { weekday: 'short' });
    const volume = analyzedThisWeek
      .filter((row) => getFiltracaoEventDate(row)?.isSame(day, 'day'))
      .reduce((s, row) => s + (Number(row.volume) || 0), 0);
    return {
      label: label.charAt(0).toUpperCase() + label.slice(1),
      volume,
    };
  });

  const saeValues = analyzedThisMonth
    .map((row) => numericField(row, 'sae'))
    .filter((n) => n !== null);
  const saeAverage = average(saeValues);

  const particleAverages = PARTICULA_TAMANHOS.map(({ key, label, short }) => {
    const values = analyzedThisMonth
      .map((row) => numericField(row, key))
      .filter((n) => n !== null);
    return {
      key,
      label,
      short,
      average: average(values),
      samples: values.length,
    };
  });

  const weekOperations = aggregateOperationsByCodigo(weekRows);

  const weekProductMap = new Map();
  for (const row of analyzedThisWeek) {
    const name = String(row?.produto_nome || row?.produto_codigo || '').trim();
    if (!name) continue;
    const key = name.toUpperCase();
    const prev = weekProductMap.get(key) || { name, volume: 0, count: 0 };
    prev.volume += Number(row.volume) || 0;
    prev.count += 1;
    weekProductMap.set(key, prev);
  }
  const weekProducts = Array.from(weekProductMap.values()).sort(
    (a, b) => b.volume - a.volume || a.name.localeCompare(b.name, 'pt-BR')
  );

  return {
    monthVolume,
    weekVolume,
    pendingCount: pending.length,
    pendingVolume,
    analyzedMonthCount: analyzedThisMonth.length,
    analyzedWeekCount: analyzedThisWeek.length,
    monthOperationsCount,
    monthTransfersCount,
    weekVolumeByDay,
    weekProducts,
    saeAverage,
    saeSamples: saeValues.length,
    particleAverages,
    weekOperations,
    weekStart,
    weekEnd,
    volumeGoal: MONTHLY_VOLUME_GOAL,
  };
}
