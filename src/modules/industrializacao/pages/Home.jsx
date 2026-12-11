import React, { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { useRealtimeEntity } from '@industrializacao/hooks/useRealtimeEntity';
import { useOutletContext, useNavigate } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { useToast } from '@shared/components/ui/use-toast';
import moment from 'moment';
import { fmtDate, fmtVolume, fmtCurrency, fmtNumber, getIntlLocale } from '@/i18n/formatters';
import { calcPriceWithoutTax } from '@industrializacao/lib/recipePricing';
import ProductionTrackingTable from '@industrializacao/components/production/ProductionTrackingTable';
import {
  VolumeKpiCard,
  RevenueKpiCard,
  OrdersKpiCard,
  MONTHLY_VOLUME_GOAL,
  MONTHLY_REVENUE_GOAL,
} from '@industrializacao/components/home/HomeKpiCards';
import {
  isContainerFractional,
  productionOfContainer,
  containerDisplayVolume,
} from '@industrializacao/lib/fractionalSupply';

export default function Home() {
  const { t } = useTranslation();
  const { user } = useOutletContext();
  const { toast } = useToast();
  const navigate = useNavigate();
  const { data: productions, loading } = useRealtimeEntity('Production', () => base44.entities.Production.list('-created_date', 200));
  const { data: orders } = useRealtimeEntity('Order', () => base44.entities.Order.list('-created_date', 200));
  const { data: containers } = useRealtimeEntity('Container', () => base44.entities.Container.list('-created_date', 500));
  const { data: transfers } = useRealtimeEntity('Transfer', () => base44.entities.Transfer.list('-created_date', 500));
  const { data: stocks } = useRealtimeEntity('RawMaterialStock', () => base44.entities.RawMaterialStock.list('-created_date', 500));
  const [bypassing, setBypassing] = useState(null);
  const [hideRevenue, setHideRevenue] = useState(true);
  const [hideVolume, setHideVolume] = useState(false);

  const fractionalYard = useMemo(() => {
    return (containers || []).filter((c) => {
      if ((c.status || 'No Pátio') !== 'No Pátio') return false;
      const prod = productionOfContainer(c, productions || []);
      return isContainerFractional(c, prod, transfers || []);
    });
  }, [containers, productions, transfers]);

  const stocksWmsNok = useMemo(
    () => (stocks || []).filter((s) => !s.status_wms),
    [stocks]
  );

  if (loading && productions.length === 0) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-4 border-border border-t-[#2575D1] rounded-full animate-spin" />
      </div>
    );
  }

  const now = moment();
  const startOfMonth = now.clone().startOf('month');
  const finishedThisMonth = productions.filter(p => {
    if (p.status !== 'Finalizado') return false;
    const finishDate = p.end_time || p.updated_date;
    return finishDate && moment(finishDate).isSameOrAfter(startOfMonth);
  });
  const inProgressProds = productions.filter(p => !['Finalizado', 'Cancelado'].includes(p.status));
  const totalVolumeMonth = finishedThisMonth.reduce((s, p) => s + (p.volume || 0), 0);
  const inProgressVolume = inProgressProds.reduce((s, p) => s + (p.volume || 0), 0);
  const revenueMonth = finishedThisMonth.reduce((s, p) => s + ((p.mass || 0) * (p.unit_price || 0)), 0);
  const revenueMonthWithoutTax = calcPriceWithoutTax(revenueMonth);
  const revenueInProcess = inProgressProds.reduce((s, p) => s + ((p.mass || 0) * (p.unit_price || 0)), 0);
  const openOrders = orders.filter(o => o.status !== 'Finalizado' && (o.volume_pending ?? 0) > 0);
  const openVolume = openOrders.reduce((s, o) => s + (o.volume_pending || 0), 0);
  // Atrasado só para pedidos sem OP aberta; Em produção prevalece
  const lateOrders = openOrders.filter(o =>
    o.status !== 'Em produção'
    && o.expected_date
    && moment(o.expected_date, 'YYYY-MM-DD').isBefore(now, 'day')
  );

  // Semana operacional: segunda a sábado (domingo pertence à semana que termina no sábado anterior)
  const weekStart = now.clone().startOf('isoWeek');
  const weekEnd = weekStart.clone().add(5, 'days').endOf('day');
  const getFinishDate = (p) => p.end_time || p.updated_date;
  const finishedThisWeek = productions.filter(p => {
    if (p.status !== 'Finalizado') return false;
    const finishDate = getFinishDate(p);
    return finishDate && moment(finishDate).isBetween(weekStart, weekEnd, undefined, '[]');
  });
  const weekVolume = finishedThisWeek.reduce((s, p) => s + (p.volume || 0), 0);
  const weekVolumeByDay = Array.from({ length: 6 }, (_, offset) => {
    const day = weekStart.clone().add(offset, 'days');
    const label = day.toDate().toLocaleDateString(getIntlLocale(), { weekday: 'short' });
    const volume = finishedThisWeek
      .filter(p => moment(getFinishDate(p)).isSame(day, 'day'))
      .reduce((s, p) => s + (p.volume || 0), 0);
    return { label: label.charAt(0).toUpperCase() + label.slice(1), volume };
  });

  // Série diária de receita no mês para o sparkline do card de receita
  const daysElapsedInMonth = Math.max(2, now.date());
  const revenueByDayMap = new Map();
  finishedThisMonth.forEach((p) => {
    const d = moment(getFinishDate(p));
    if (!d.isValid()) return;
    const dayNum = d.date();
    const rev = (p.mass || 0) * (p.unit_price || 0);
    revenueByDayMap.set(dayNum, (revenueByDayMap.get(dayNum) || 0) + rev);
  });
  const revenueSeries = Array.from({ length: daysElapsedInMonth }, (_, i) => revenueByDayMap.get(i + 1) || 0);

  // Próxima data de entrega prevista entre pedidos em aberto
  const nextExpectedDate = openOrders
    .map((o) => o.expected_date)
    .filter(Boolean)
    .map((d) => moment(d, 'YYYY-MM-DD'))
    .filter((m) => m.isValid())
    .sort((a, b) => a.valueOf() - b.valueOf())[0]?.toDate() || null;

  const handleBypass = async (p) => {
    setBypassing(p.id);
    try {
      if (p.bypass_qc) {
        await base44.entities.Production.update(p.id, { bypass_qc: false });
        toast({ title: t('dashboard.bypass.disabled', { op: p.op_number }) });
      } else {
        const updates = { bypass_qc: true };
        if (p.status === 'Qualidade') {
          updates.status = 'Envase';
        }
        await base44.entities.Production.update(p.id, updates);
        toast({ title: t('dashboard.bypass.enabled', { op: p.op_number }) });
      }
    } catch (err) {
      toast({ title: t('common.error'), description: err?.message, variant: 'destructive' });
    } finally {
      setBypassing(null);
    }
  };

  const subtitleDate = fmtDate(new Date(), { day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="pb-4">
      <div className="mb-6">
        <h1 className="text-2xl font-bold">{t('dashboard.homeTitle')}</h1>
        <p className="text-sm text-muted-foreground">{t('dashboard.subtitle', { date: subtitleDate })}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
        <VolumeKpiCard
          title={t('dashboard.stats.volumeProducedMonth')}
          totalVolumeMonth={totalVolumeMonth}
          inProgressVolume={inProgressVolume}
          finishedOpsCount={finishedThisMonth.length}
          weekVolumeByDay={weekVolumeByDay}
          volumeGoal={MONTHLY_VOLUME_GOAL}
          hidden={hideVolume}
          onToggleEye={() => setHideVolume(h => !h)}
          showLabel={t('common.show')}
          hideLabel={t('common.hide')}
          inProgressText={t('dashboard.stats.inProgressVolume', {
            volume: fmtNumber(inProgressVolume, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
          })}
        />
        <RevenueKpiCard
          title={t('dashboard.stats.revenueGeneratedMonth')}
          revenueMonth={revenueMonth}
          revenueWithoutTaxText={t('dashboard.stats.revenueWithoutTax', {
            amount: fmtCurrency(revenueMonthWithoutTax),
          })}
          revenueSeries={revenueSeries}
          revenueGoal={MONTHLY_REVENUE_GOAL}
          hidden={hideRevenue}
          onToggleEye={() => setHideRevenue(h => !h)}
          showLabel={t('common.show')}
          hideLabel={t('common.hide')}
        />
        <OrdersKpiCard
          title={t('dashboard.stats.openOrders')}
          openOrdersCount={openOrders.length}
          ordersLabel={t('dashboard.stats.ordersLabel')}
          openVolume={openVolume}
          lateOrders={lateOrders}
          nextExpectedDate={nextExpectedDate}
        />
      </div>

      <div className="bg-card rounded-xl border border-border">
        <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-semibold">{t('dashboard.stats.productionsInProgress')}</h3>
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">{inProgressProds.length}</span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {t('dashboard.stats.weekPeriod', { start: fmtDate(weekStart.toDate()), end: fmtDate(weekEnd.toDate()) })}
            </p>
          </div>
          <div className="flex items-start gap-1.5 sm:gap-2 shrink-0 overflow-x-auto">
            {weekVolumeByDay.map((day) => (
              <div key={day.label} className="flex flex-col items-center gap-1 min-w-[3.25rem]">
                <span className="inline-flex items-center justify-center w-full px-2 py-0.5 rounded-md text-[11px] font-semibold bg-orange-100 text-orange-800">
                  {day.label}
                </span>
                <span className="inline-flex items-center justify-center w-full px-2 py-0.5 rounded-md text-[11px] font-semibold bg-primary/10 text-primary tabular-nums">
                  {fmtVolume(Math.round(day.volume))}
                </span>
              </div>
            ))}
            <div className="flex flex-col items-center gap-1 min-w-[3.25rem]">
              <span className="inline-flex items-center justify-center w-full px-2 py-0.5 rounded-md text-[11px] font-semibold bg-green-100 text-green-800">
                {t('common.total')}
              </span>
              <span className="inline-flex items-center justify-center w-full px-2 py-0.5 rounded-md text-[11px] font-semibold bg-green-100 text-green-800 tabular-nums">
                {fmtVolume(Math.round(weekVolume))}
              </span>
            </div>
          </div>
        </div>
        <ProductionTrackingTable
          productions={inProgressProds}
          onBypass={handleBypass}
          bypassing={bypassing}
          onViewAll={() => navigate('/ordens')}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-6">
        {/* Tanques fracionados no pátio */}
        <div className="bg-card rounded-xl border border-border flex flex-col min-h-0">
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border">
            <div>
              <h3 className="text-sm font-semibold">{t('dashboard.fractionalYard.title')}</h3>
              <p className="text-xs text-muted-foreground mt-0.5">{t('dashboard.fractionalYard.subtitle')}</p>
            </div>
            <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-blue-100 text-blue-800">
              {fractionalYard.length}
            </span>
          </div>
          <div className="overflow-auto max-h-[320px]">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10">
                  <th className="px-4 py-3 font-medium">{t('dashboard.fractionalYard.columns.id')}</th>
                  <th className="px-4 py-3 font-medium">{t('dashboard.fractionalYard.columns.packaging')}</th>
                  <th className="px-4 py-3 font-medium">{t('dashboard.fractionalYard.columns.product')}</th>
                  <th className="px-4 py-3 font-medium">{t('dashboard.fractionalYard.columns.client')}</th>
                  <th className="px-4 py-3 font-medium">{t('dashboard.fractionalYard.columns.lot')}</th>
                  <th className="px-4 py-3 font-medium">{t('dashboard.fractionalYard.columns.volume')}</th>
                  <th className="px-4 py-3 font-medium text-center">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {fractionalYard.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                      {t('dashboard.fractionalYard.empty')}
                    </td>
                  </tr>
                ) : (
                  fractionalYard.map((c) => (
                    <tr key={c.id} className="border-b border-border last:border-0 hover:bg-muted/40 transition-colors">
                      <td className="px-4 py-3 font-medium text-primary whitespace-nowrap">
                        {c.registration_id != null ? String(c.registration_id).padStart(2, '0') : '—'}
                      </td>
                      <td className="px-4 py-3 text-foreground whitespace-nowrap">{c.container_number || '—'}</td>
                      <td className="px-4 py-3 text-foreground">{c.product || '—'}</td>
                      <td className="px-4 py-3 text-muted-foreground">{c.client || '—'}</td>
                      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{c.lot || '—'}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-purple-100 text-purple-700">
                          {`${fmtNumber(Math.round(containerDisplayVolume(c, productions) || 0), { minimumFractionDigits: 0, maximumFractionDigits: 0 })} L`}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button
                          type="button"
                          onClick={() => navigate(`/vasilhames?id=${c.id}`)}
                          className="inline-flex items-center justify-center p-1.5 rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                          title={t('dashboard.fractionalYard.openItem')}
                        >
                          <ExternalLink className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* MPs com Status WMS NOK */}
        <div className="bg-card rounded-xl border border-border flex flex-col min-h-0">
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border">
            <div>
              <h3 className="text-sm font-semibold">{t('dashboard.wmsNok.title')}</h3>
              <p className="text-xs text-muted-foreground mt-0.5">{t('dashboard.wmsNok.subtitle')}</p>
            </div>
            <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-orange-100 text-orange-700">
              {stocksWmsNok.length}
            </span>
          </div>
          <div className="overflow-auto max-h-[320px]">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10">
                  <th className="px-4 py-3 font-medium">{t('dashboard.wmsNok.columns.id')}</th>
                  <th className="px-4 py-3 font-medium">{t('dashboard.wmsNok.columns.client')}</th>
                  <th className="px-4 py-3 font-medium">{t('dashboard.wmsNok.columns.code')}</th>
                  <th className="px-4 py-3 font-medium">{t('dashboard.wmsNok.columns.mp')}</th>
                  <th className="px-4 py-3 font-medium">{t('dashboard.wmsNok.columns.qty')}</th>
                  <th className="px-4 py-3 font-medium">{t('dashboard.wmsNok.columns.unit')}</th>
                  <th className="px-4 py-3 font-medium">{t('dashboard.wmsNok.columns.lot')}</th>
                  <th className="px-4 py-3 font-medium text-center">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {stocksWmsNok.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">
                      {t('dashboard.wmsNok.empty')}
                    </td>
                  </tr>
                ) : (
                  stocksWmsNok.map((s) => (
                    <tr key={s.id} className="border-b border-border last:border-0 hover:bg-muted/40 transition-colors">
                      <td className="px-4 py-3 font-medium text-primary whitespace-nowrap">{s.entry_id || '—'}</td>
                      <td className="px-4 py-3 text-foreground whitespace-nowrap">{s.client || '—'}</td>
                      <td className="px-4 py-3 font-mono text-muted-foreground whitespace-nowrap">{s.mp_code || '—'}</td>
                      <td className="px-4 py-3 text-foreground">{s.mp_name || '—'}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-purple-100 text-purple-700">
                          {fmtNumber(Math.round(Number(s.current_stock) || 0), { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{s.unit || '—'}</td>
                      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{s.lot || '—'}</td>
                      <td className="px-4 py-3 text-center">
                        <button
                          type="button"
                          onClick={() => navigate(`/estoque?id=${s.id}`)}
                          className="inline-flex items-center justify-center p-1.5 rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                          title={t('dashboard.wmsNok.openItem')}
                        >
                          <ExternalLink className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
