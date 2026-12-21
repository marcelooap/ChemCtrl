import { jsx, jsxs } from "react/jsx-runtime";
import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { formatVolume } from "@transbordo/lib/format";
import {
  getVolumeGoalAnchorYear,
  getWeekRangeMonSat,
  toDateKey
} from "@transbordo/lib/homePeriod";
import { useTransbordoHome } from "@transbordo/hooks/useTransbordoHome";
import {
  VolumeMonthKpiCard,
  WeekVolumeKpiCard,
  StockKpiCard,
  WmsPendingKpiCard
} from "@transbordo/components/home/HomeKpiCards";
import DayTransfersTrackingList, {
  summarizeOrigemDestino
} from "@transbordo/components/home/DayTransfersTrackingList";
import FractionalYardCard from "@transbordo/components/home/FractionalYardCard";
const isSameMonth = (dateStr) => {
  if (!dateStr) return false;
  const d = /* @__PURE__ */ new Date(dateStr + "T00:00:00");
  if (isNaN(d)) return false;
  const now = /* @__PURE__ */ new Date();
  return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
};
const isToday = (dateStr) => {
  if (!dateStr) return false;
  const d = /* @__PURE__ */ new Date(dateStr + "T00:00:00");
  if (isNaN(d)) return false;
  const now = /* @__PURE__ */ new Date();
  return d.getDate() === now.getDate() && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
};
const formatDateBr = (d) => d.toLocaleDateString("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric"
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
  itensWmsNok: 0
});
const DIAS_SEMANA_LABELS = ["Seg.", "Ter.", "Qua.", "Qui.", "Sex.", "Sab."];
const isTransbordoConvencional = (t) => String(t?.origem_modulo || "TRANSBORDO").toUpperCase() !== "INDUSTRIALIZACAO";
const computeVolumeGoalSinceOctober = (transbordos, ref = /* @__PURE__ */ new Date()) => {
  const year = ref.getFullYear();
  const month = ref.getMonth();
  const anchorYear = getVolumeGoalAnchorYear(ref);
  const monthlyTotals = /* @__PURE__ */ new Map();
  for (const t of transbordos || []) {
    if (!isTransbordoConvencional(t) || !t?.data) continue;
    const d = /* @__PURE__ */ new Date(String(t.data).slice(0, 10) + "T00:00:00");
    if (Number.isNaN(d.getTime())) continue;
    const y2 = d.getFullYear();
    const m2 = d.getMonth();
    if (y2 < anchorYear || y2 === anchorYear && m2 < 9) continue;
    if (y2 > year || y2 === year && m2 >= month) continue;
    const key = `${y2}-${m2}`;
    monthlyTotals.set(key, (monthlyTotals.get(key) || 0) + (Number(t.volume_total) || 0));
  }
  const closedMonths = [];
  let y = anchorYear;
  let m = 9;
  while (y < year || y === year && m < month) {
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
function Home() {
  const navigate = useNavigate();
  const {
    transbordos,
    transbordosConvencionaisTotal,
    vasilhames: fracionados,
    estoqueKpis,
    isLoadingCore: loading,
    isLoadingEstoque: loadingEstoque
  } = useTransbordoHome();
  const { totalEmEstoque, custoTotalEstoque, itensComSaldo, itensWmsNok } = estoqueKpis ?? EMPTY_ESTOQUE_KPIS;
  const metrics = useMemo(() => {
    const { monday: semanaInicio, saturday: semanaFim } = getWeekRangeMonSat();
    const dataDia = formatDateBr(/* @__PURE__ */ new Date());
    const transbordosConvencionais = transbordos.filter(isTransbordoConvencional);
    const transbordosMes = transbordosConvencionais.filter(
      (t) => isSameMonth(t.data)
    );
    const volumeTransbordadoMes = transbordosMes.reduce(
      (sum, t) => sum + (t.volume_total || 0),
      0
    );
    const transbordosHoje = transbordosConvencionais.filter(
      (t) => isToday(t.data)
    );
    const volumeTransbordadoHoje = transbordosHoje.reduce(
      (sum, t) => sum + (t.volume_total || 0),
      0
    );
    const transbordosSemana = transbordosConvencionais.filter(
      (t) => isInWeekMonSat(t.data, semanaInicio, semanaFim)
    );
    const volumeTransbordadoSemana = transbordosSemana.reduce(
      (sum, t) => sum + (t.volume_total || 0),
      0
    );
    const volumePorDia = DIAS_SEMANA_LABELS.map((label, offset) => {
      const day = new Date(semanaInicio);
      day.setDate(semanaInicio.getDate() + offset);
      const key = toDateKey(day);
      const volume = transbordosSemana.filter((t) => String(t.data || "").slice(0, 10) === key).reduce((sum, t) => sum + (t.volume_total || 0), 0);
      return { label, volume };
    });
    const volumePorClienteMap = /* @__PURE__ */ new Map();
    for (const t of transbordosSemana) {
      const name = (t.cliente_nome || "").trim() || "Sem cliente";
      volumePorClienteMap.set(
        name,
        (volumePorClienteMap.get(name) || 0) + (Number(t.volume_total) || 0)
      );
    }
    const volumePorCliente = Array.from(volumePorClienteMap.entries()).map(([name, volume]) => ({ name, volume })).sort((a, b) => b.volume - a.volume);
    const volumeGoal = computeVolumeGoalSinceOctober(transbordosConvencionais);
    const operacoes = transbordosHoje.slice().sort(
      (a, b) => new Date(b.created_date || b.created_at || 0) - new Date(a.created_date || a.created_at || 0)
    ).map((t) => ({
      id: t.id,
      numero: t.codigo_transbordo || "-",
      produto: t.produto_nome || "-",
      cliente: t.cliente_nome || "-",
      volumeNum: Number(t.volume_total) || 0,
      volume: `${formatVolume(t.volume_total)} L`,
      operadores: t.operadores || [],
      dePara: summarizeOrigemDestino(t),
      data: t.data ? (/* @__PURE__ */ new Date(t.data + "T00:00:00")).toLocaleDateString("pt-BR") : "-"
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
      dataDia
    };
  }, [transbordos]);
  const weekPeriodText = `Semana operacional: ${formatDateBr(metrics.semanaInicio)} \u2013 ${formatDateBr(metrics.semanaFim)}`;
  return /* @__PURE__ */ jsxs("div", { className: "h-full min-h-0 overflow-y-auto space-y-6", children: [
    /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsx("h1", { className: "text-2xl font-bold text-foreground", children: "Home" }),
      /* @__PURE__ */ jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: "Vis\xE3o geral do sistema" })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4", children: [
      /* @__PURE__ */ jsx(
        VolumeMonthKpiCard,
        {
          title: "Volume transbordado no m\xEAs",
          totalVolumeMonth: metrics.volumeTransbordadoMes,
          volumeToday: metrics.volumeTransbordadoHoje,
          transfersCount: metrics.transbordosMesCount,
          weekVolumeByDay: metrics.volumePorDia,
          volumeGoal: metrics.volumeGoal,
          loading
        }
      ),
      /* @__PURE__ */ jsx(
        WeekVolumeKpiCard,
        {
          title: "Transbordado na semana",
          weekVolume: metrics.volumeTransbordadoSemana,
          transfersCount: metrics.transbordosSemanaCount,
          monthVolume: metrics.volumeTransbordadoMes,
          volumeByClient: metrics.volumePorCliente,
          weekPeriodText,
          loading
        }
      ),
      /* @__PURE__ */ jsx(
        StockKpiCard,
        {
          title: "Em estoque",
          totalUnits: totalEmEstoque,
          totalCost: custoTotalEstoque,
          itemsWithBalance: itensComSaldo,
          loading: loadingEstoque
        }
      ),
      /* @__PURE__ */ jsx(
        WmsPendingKpiCard,
        {
          title: "Status WMS - Pendente",
          nokCount: itensWmsNok,
          loading: loadingEstoque,
          onOpenEstoque: () => navigate("/chemflow/estoque?status_wms=nok")
        }
      )
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm", children: [
      /* @__PURE__ */ jsx("div", { className: "px-5 py-4 border-b border-border flex items-start justify-between gap-4 flex-wrap", children: /* @__PURE__ */ jsxs("div", { className: "min-w-0", children: [
        /* @__PURE__ */ jsxs("div", { className: "flex items-baseline gap-2 flex-wrap", children: [
          /* @__PURE__ */ jsx("h3", { className: "text-sm font-semibold text-foreground", children: "Transbordo do dia" }),
          /* @__PURE__ */ jsxs("span", { className: "text-xs font-medium text-muted-foreground", children: [
            "(",
            loading ? "\u2026" : `${metrics.operacoes.length} ${metrics.operacoes.length === 1 ? "opera\xE7\xE3o" : "opera\xE7\xF5es"}`,
            ")"
          ] })
        ] }),
        /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground mt-1", children: metrics.dataDia })
      ] }) }),
      /* @__PURE__ */ jsx(
        DayTransfersTrackingList,
        {
          operations: metrics.operacoes,
          loading,
          onViewAll: () => navigate("/chemflow/transbordo"),
          totalCount: transbordosConvencionaisTotal
        }
      )
    ] }),
    /* @__PURE__ */ jsx(FractionalYardCard, { items: fracionados, loading })
  ] });
}
export {
  Home as default
};
