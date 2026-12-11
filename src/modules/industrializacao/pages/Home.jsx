import React, { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { useRealtimeEntity } from '@industrializacao/hooks/useRealtimeEntity';
import { useOutletContext, useNavigate } from 'react-router-dom';
import { useToast } from '@shared/components/ui/use-toast';
import moment from 'moment';
import { fmtDate, fmtCurrency, fmtNumber, getIntlLocale } from '@/i18n/formatters';
import { calcPriceWithoutTax } from '@industrializacao/lib/recipePricing';
import ProductionTrackingTable from '@industrializacao/components/production/ProductionTrackingTable';
import EditProductionDialog from '@industrializacao/components/production/EditProductionDialog';
import {
  VolumeKpiCard,
  RevenueKpiCard,
  OrdersKpiCard,
  MONTHLY_VOLUME_GOAL,
  MONTHLY_REVENUE_GOAL,
} from '@industrializacao/components/home/HomeKpiCards';
import WmsNokCard from '@industrializacao/components/home/WmsNokCard';
import FractionalYardCard from '@industrializacao/components/home/FractionalYardCard';
import OrdersCalendarDialog from '@industrializacao/components/home/OrdersCalendarDialog';
import {
  isContainerFractional,
  productionOfContainer,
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
  const [editingProd, setEditingProd] = useState(null);
  const [showOrdersCalendar, setShowOrdersCalendar] = useState(false);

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
          onOpenCalendar={() => setShowOrdersCalendar(true)}
        />
      </div>

      <OrdersCalendarDialog
        open={showOrdersCalendar}
        onOpenChange={setShowOrdersCalendar}
        orders={openOrders}
      />

      <div className="bg-card rounded-xl border border-border shadow-sm">
        <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-foreground">{t('dashboard.stats.productionsInProgress')}</h3>
              <span className="text-xs font-medium text-muted-foreground">
                ({inProgressProds.length} {inProgressProds.length === 1 ? 'OP Ativa' : 'OPs Ativas'})
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {t('dashboard.stats.weekPeriod', { start: fmtDate(weekStart.toDate()), end: fmtDate(weekEnd.toDate()) })}
            </p>
          </div>
        </div>
        <ProductionTrackingTable
          productions={inProgressProds}
          onBypass={handleBypass}
          bypassing={bypassing}
          onViewAll={() => navigate('/ordens')}
          onManage={(p) => setEditingProd(p)}
          totalOrdersCount={productions.length}
        />
      </div>

      <EditProductionDialog
        open={Boolean(editingProd)}
        onOpenChange={(open) => { if (!open) setEditingProd(null); }}
        production={editingProd}
        containers={containers}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-6">
        {/* Tanques fracionados no pátio */}
        <FractionalYardCard items={fractionalYard} productions={productions} />

        {/* MPs com Status WMS NOK */}
        <WmsNokCard items={stocksWmsNok} />
      </div>
    </div>
  );
}
