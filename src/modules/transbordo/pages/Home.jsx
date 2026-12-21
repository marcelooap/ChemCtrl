import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { formatVolume } from "@transbordo/lib/format";
import {
  getVolumeGoalAnchorYear,
  getWeekRangeMonSat,
  toDateKey,
} from "@transbordo/lib/homePeriod";
import { useTransbordoHome } from "@transbordo/hooks/useTransbordoHome";
import {
  VolumeMonthKpiCard,
  WeekVolumeKpiCard,
  StockKpiCard,
  WmsPendingKpiCard,
} from "@transbordo/components/home/HomeKpiCards";
import DayTransfersTrackingList, {
  summarizeOrigemDestino,
} from "@transbordo/components/home/DayTransfersTrackingList";
import FractionalYardCard from "@transbordo/components/home/FractionalYardCard";

const isSameMonth = (dateStr) => {
  if (!dateStr) return false;
  const d = new Date(dateStr + "T00:00:00");
  if (isNaN(d)) return false;
  const now = new Date();
  return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
};

const isToday = (dateStr) => {
  if (!dateStr) return false;
  const d = new Date(dateStr + "T00:00:00");
  if (isNaN(d)) return false;
  const now = new Date();
  return (
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear()
  );
};

const formatDateBr = (d) =>
  d.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

const isInWeekMonSat = (dateStr, monday, saturday) => {
  if (!dateStr) return false;
  const key = String(dateStr).slice(0, 10);
  return key >= toDateKey(monday) && key <= toDateKey(saturday);
};

const EMPTY_ESTOQUE_KPIS = Object.freeze({
  totalEmEstoque: 0,
  custoTotalEstoque: 0,
  itensComSaldo: 0,
  itensWmsNok: 0,
});

const DIAS_SEMANA_LABELS = ["Seg.", "Ter.", "Qua.", "Qui.", "Sex.", "Sab."];

/** Transbordo operacional do módulo convencional (exclui Industrialização). */
const isTransbordoConvencional = (t) =>
  String(t?.origem_modulo || "TRANSBORDO").toUpperCase() !== "INDUSTRIALIZACAO";

/**
 * Meta mensal = média de volume mensal convencional desde outubro
 * (meses fechados até o mês anterior ao atual).
 */
const computeVolumeGoalSinceOctober = (transbordos, ref = new Date()) => {
  const year = ref.getFullYear();
  const month = ref.getMonth(); // 0-11
  const anchorYear = getVolumeGoalAnchorYear(ref);

  const monthlyTotals = new Map();
  for (const t of transbordos || []) {
    if (!isTransbordoConvencional(t) || !t?.data) continue;
    const d = new Date(String(t.data).slice(0, 10) + "T00:00:00");
    if (Number.isNaN(d.getTime())) continue;
    const y = d.getFullYear();
    const m = d.getMonth();
    // Desde out/anchorYear até o mês anterior ao atual (não inclui o mês corrente).
    if (y < anchorYear || (y === anchorYear && m < 9)) continue;
    if (y > year || (y === year && m >= month)) continue;
    const key = `${y}-${m}`;
    monthlyTotals.set(key, (monthlyTotals.get(key) || 0) + (Number(t.volume_total) || 0));
  }

  // Garante meses fechados sem volume (contam como 0 na média).
  const closedMonths = [];
  let y = anchorYear;
  let m = 9;
  while (y < year || (y === year && m < month)) {
    closedMonths.push(`${y}-${m}`);
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
  }

  if (closedMonths.length === 0) return 0;

  const sum = closedMonths.reduce(
    (acc, key) => acc + (monthlyTotals.get(key) || 0),
    0
  );
  return sum / closedMonths.length;
};

export default function Home() {
  const navigate = useNavigate();
  const {
    transbordos,
    transbordosConvencionaisTotal,
    vasilhames: fracionados,
    estoqueKpis,
    isLoadingCore: loading,
    isLoadingEstoque: loadingEstoque,
  } = useTransbordoHome();
  const { totalEmEstoque, custoTotalEstoque, itensComSaldo, itensWmsNok } =
    estoqueKpis ?? EMPTY_ESTOQUE_KPIS;

  const metrics = useMemo(() => {
    const { monday: semanaInicio, saturday: semanaFim } = getWeekRangeMonSat();
    const dataDia = formatDateBr(new Date());

    const transbordosConvencionais = transbordos.filter(isTransbordoConvencional);

    const transbordosMes = transbordosConvencionais.filter((t) =>
      isSameMonth(t.data)
    );
    const volumeTransbordadoMes = transbordosMes.reduce(
      (sum, t) => sum + (t.volume_total || 0),
      0
    );

    const transbordosHoje = transbordosConvencionais.filter((t) =>
      isToday(t.data)
    );
    const volumeTransbordadoHoje = transbordosHoje.reduce(
      (sum, t) => sum + (t.volume_total || 0),
      0
    );

    const transbordosSemana = transbordosConvencionais.filter((t) =>
      isInWeekMonSat(t.data, semanaInicio, semanaFim)
    );
    const volumeTransbordadoSemana = transbordosSemana.reduce(
      (sum, t) => sum + (t.volume_total || 0),
      0
    );

    const volumePorDia = DIAS_SEMANA_LABELS.map((label, offset) => {
      const day = new Date(semanaInicio);
      day.setDate(semanaInicio.getDate() + offset);
      const key = toDateKey(day);
      const volume = transbordosSemana
        .filter((t) => String(t.data || "").slice(0, 10) === key)
        .reduce((sum, t) => sum + (t.volume_total || 0), 0);
      return { label, volume };
    });

    const volumePorClienteMap = new Map();
    for (const t of transbordosSemana) {
      const name = (t.cliente_nome || "").trim() || "Sem cliente";
      volumePorClienteMap.set(
        name,
        (volumePorClienteMap.get(name) || 0) + (Number(t.volume_total) || 0)
      );
    }
    const volumePorCliente = Array.from(volumePorClienteMap.entries())
      .map(([name, volume]) => ({ name, volume }))
      .sort((a, b) => b.volume - a.volume);

    const volumeGoal = computeVolumeGoalSinceOctober(transbordosConvencionais);

    const operacoes = transbordosHoje
      .slice()
      .sort(
        (a, b) =>
          new Date(b.created_date || b.created_at || 0) -
          new Date(a.created_date || a.created_at || 0)
      )
      .map((t) => ({
        id: t.id,
        numero: t.codigo_transbordo || "-",
        produto: t.produto_nome || "-",
        cliente: t.cliente_nome || "-",
        volumeNum: Number(t.volume_total) || 0,
        volume: `${formatVolume(t.volume_total)} L`,
        operadores: t.operadores || [],
        dePara: summarizeOrigemDestino(t),
        data: t.data
          ? new Date(t.data + "T00:00:00").toLocaleDateString("pt-BR")
          : "-",
      }));

    return {
      volumeTransbordadoMes,
      volumeTransbordadoHoje,
      volumeTransbordadoSemana,
      transbordosMesCount: transbordosMes.length,
      transbordosSemanaCount: transbordosSemana.length,
      volumePorDia,
      volumePorCliente,
      volumeGoal,
      semanaInicio,
      semanaFim,
      operacoes,
      dataDia,
    };
  }, [transbordos]);

  const weekPeriodText = `Semana operacional: ${formatDateBr(metrics.semanaInicio)} – ${formatDateBr(metrics.semanaFim)}`;

  return (
    <div className="h-full min-h-0 overflow-y-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Home</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Visão geral do sistema</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <VolumeMonthKpiCard
          title="Volume transbordado no mês"
          totalVolumeMonth={metrics.volumeTransbordadoMes}
          volumeToday={metrics.volumeTransbordadoHoje}
          transfersCount={metrics.transbordosMesCount}
          weekVolumeByDay={metrics.volumePorDia}
          volumeGoal={metrics.volumeGoal}
          loading={loading}
        />
        <WeekVolumeKpiCard
          title="Transbordado na semana"
          weekVolume={metrics.volumeTransbordadoSemana}
          transfersCount={metrics.transbordosSemanaCount}
          monthVolume={metrics.volumeTransbordadoMes}
          volumeByClient={metrics.volumePorCliente}
          weekPeriodText={weekPeriodText}
          loading={loading}
        />
        <StockKpiCard
          title="Em estoque"
          totalUnits={totalEmEstoque}
          totalCost={custoTotalEstoque}
          itemsWithBalance={itensComSaldo}
          loading={loadingEstoque}
        />
        <WmsPendingKpiCard
          title="Status WMS - Pendente"
          nokCount={itensWmsNok}
          loading={loadingEstoque}
          onOpenEstoque={() =>
            navigate("/chemflow/estoque?status_wms=nok")
          }
        />
      </div>

      <div className="bg-card rounded-xl border border-border shadow-sm">
        <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-foreground">
                Transbordo do dia
              </h3>
              <span className="text-xs font-medium text-muted-foreground">
                ({loading
                  ? "…"
                  : `${metrics.operacoes.length} ${
                      metrics.operacoes.length === 1
                        ? "operação"
                        : "operações"
                    }`})
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {metrics.dataDia}
            </p>
          </div>
        </div>
        <DayTransfersTrackingList
          operations={metrics.operacoes}
          loading={loading}
          onViewAll={() => navigate("/chemflow/transbordo")}
          totalCount={transbordosConvencionaisTotal}
        />
      </div>

      <FractionalYardCard items={fracionados} loading={loading} />
    </div>
  );
}
