import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter
} from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { useToast } from "@shared/components/ui/use-toast";
import { FileDown, FileText, FlaskConical, Loader2 } from "lucide-react";
import {
  formatVolume,
  formatMass,
  parseDensidade,
  roundMass
} from "@transbordo/lib/format";
import {
  aggregateComposicaoByLote,
  alignComposicaoKgToDensidade,
  loteExibidoDoVasilhame,
  getLoteEnvaseDate,
  LOTE_APORTE_ANTERIOR,
  repairVolumeFromDestinosPatch,
  resolveFracionadoFromTransbordos,
  resolveVasilhameDisplayMetrics,
  resolveVasilhameNumeroOp
} from "@transbordo/lib/vasilhameComposicao";
import { isDestinoEmbalagemUnitaria, isVasilhameLegadoEmbalado } from "@transbordo/lib/tiposEmbalagem";
import { entities } from "@transbordo/services/entities";
import { listTbVasilhameExitHistory } from "@transbordo/lib/vasilhameExitHistory";
import {
  collectConvencionalItemsForVasilhame,
  resolveVasilhameExpedidoDisplay
} from "@transbordo/lib/vasilhamePatio";
import { withNomeProdutoVasilhame } from "@transbordo/lib/produtoNomeVasilhame";
import {
  listAjustesManuais,
  formatAjusteDateTime
} from "@transbordo/lib/estoqueAjusteManual";
import { enviarVasilhameParaFiltracao } from "@transbordo/lib/filtracao";
const formatDate = (d) => {
  if (!d) return "\u2014";
  if (d instanceof Date) {
    if (Number.isNaN(d.getTime())) return "\u2014";
    return d.toLocaleDateString("pt-BR");
  }
  const raw = String(d);
  const date = raw.includes("T") ? new Date(raw) : /* @__PURE__ */ new Date(`${raw.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleDateString("pt-BR");
};
function InfoItem({ label, value, highlight }) {
  return /* @__PURE__ */ jsxs("div", { className: "space-y-0.5", children: [
    /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground", children: label }),
    /* @__PURE__ */ jsx("p", { className: `text-sm font-medium ${highlight || "text-foreground"}`, children: value || "\u2014" })
  ] });
}
function Section({ title, children }) {
  return /* @__PURE__ */ jsxs("div", { className: "space-y-3", children: [
    /* @__PURE__ */ jsx("h3", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2", children: title }),
    /* @__PURE__ */ jsx("div", { className: "grid grid-cols-3 gap-4 pl-2", children })
  ] });
}
function VasilhameViewDialog({
  open,
  onClose,
  vasilhame,
  saidas: saidasProp,
  transbordos = []
}) {
  const { toast } = useToast();
  const runPdf = async (load, generate) => {
    try {
      generate(await load());
    } catch (err) {
      toast({
        title: "Erro ao gerar PDF",
        description: err?.message || "Tente novamente.",
        variant: "destructive"
      });
    }
  };
  const [fetchedSaidas, setFetchedSaidas] = useState([]);
  const [loadingSaidas, setLoadingSaidas] = useState(false);
  const [ajustes, setAjustes] = useState([]);
  const [filtracaoStatus, setFiltracaoStatus] = useState("idle");
  const [sendingFiltracao, setSendingFiltracao] = useState(false);
  const saidas = Array.isArray(saidasProp) ? saidasProp : fetchedSaidas;
  const isUnitario = Boolean(
    vasilhame && (isDestinoEmbalagemUnitaria(vasilhame.tipo) || isVasilhameLegadoEmbalado(vasilhame.tipo))
  );
  const isTipoVasilhame = (vasilhame?.tipo || "") === "Vasilhame";
  const isFracionado = Boolean(
    vasilhame && resolveFracionadoFromTransbordos(vasilhame, transbordos)
  );
  useEffect(() => {
    if (Array.isArray(saidasProp)) return void 0;
    if (!open || !vasilhame?.id || !isUnitario) {
      setFetchedSaidas([]);
      setLoadingSaidas(false);
      return void 0;
    }
    let cancelled = false;
    setLoadingSaidas(true);
    entities.saidas.list("-created_date").then((list) => {
      if (!cancelled) setFetchedSaidas(list || []);
    }).catch(() => {
      if (!cancelled) setFetchedSaidas([]);
    }).finally(() => {
      if (!cancelled) setLoadingSaidas(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, vasilhame?.id, isUnitario, saidasProp]);
  useEffect(() => {
    if (!open || !vasilhame?.id) {
      setAjustes([]);
      return void 0;
    }
    let cancelled = false;
    listAjustesManuais({ vasilhameId: vasilhame.id, limit: 100 }).then((rows) => {
      if (!cancelled) setAjustes(rows || []);
    }).catch(() => {
      if (!cancelled) setAjustes([]);
    });
    return () => {
      cancelled = true;
    };
  }, [open, vasilhame?.id]);
  useEffect(() => {
    if (!open || !vasilhame?.id || !isTipoVasilhame) {
      setFiltracaoStatus("idle");
      return void 0;
    }
    let cancelled = false;
    setFiltracaoStatus("checking");
    entities.filtracoes.filter({ vasilhame_id: vasilhame.id }).then((rows) => {
      if (cancelled) return;
      setFiltracaoStatus(rows?.length > 0 ? "present" : "absent");
    }).catch(() => {
      if (!cancelled) setFiltracaoStatus("absent");
    });
    return () => {
      cancelled = true;
    };
  }, [open, vasilhame?.id, isTipoVasilhame]);
  const handleEnviarFiltracao = async () => {
    if (!vasilhame?.id || sendingFiltracao) return;
    setSendingFiltracao(true);
    try {
      const result = await enviarVasilhameParaFiltracao(entities, {
        ...vasilhame,
        fracionado: isFracionado
      });
      if (result.status === "created") {
        setFiltracaoStatus("present");
        toast({
          title: "Enviado para Filtra\xE7\xE3o",
          description: `Tanque ${vasilhame.placa || vasilhame.codigo || ""} dispon\xEDvel na tela de Filtra\xE7\xE3o para lan\xE7ar resultados.`
        });
      } else if (result.status === "already_exists") {
        setFiltracaoStatus("present");
        toast({
          title: "J\xE1 na Filtra\xE7\xE3o",
          description: "Este tanque j\xE1 possui registro na tela de Filtra\xE7\xE3o."
        });
      } else if (result.status === "fracionado") {
        toast({
          title: "Tanque fracionado",
          description: "Complete o vasilhame (remova a tag Fracionado) antes de enviar para Filtra\xE7\xE3o.",
          variant: "destructive"
        });
      } else if (result.status === "tipo_invalido") {
        toast({
          title: "Tipo n\xE3o eleg\xEDvel",
          description: "Apenas embalagens do tipo Vasilhame entram na Filtra\xE7\xE3o.",
          variant: "destructive"
        });
      } else if (result.status === "cabecalho_validacao") {
        toast({
          title: "Tanque n\xE3o eleg\xEDvel",
          description: "Este registro \xE9 um cabe\xE7alho de valida\xE7\xE3o e n\xE3o entra na Filtra\xE7\xE3o.",
          variant: "destructive"
        });
      } else {
        toast({
          title: "N\xE3o foi poss\xEDvel enviar",
          description: "Verifique o registro do tanque e tente novamente.",
          variant: "destructive"
        });
      }
    } catch (err) {
      console.error("[Transbordo] Falha ao enviar vasilhame para filtra\xE7\xE3o:", err);
      toast({
        title: "Erro ao enviar",
        description: "N\xE3o foi poss\xEDvel criar o registro de filtra\xE7\xE3o.",
        variant: "destructive"
      });
    } finally {
      setSendingFiltracao(false);
    }
  };
  const display = useMemo(() => {
    if (!vasilhame) return null;
    const nomeTela = withNomeProdutoVasilhame(vasilhame);
    const destinosPatch = repairVolumeFromDestinosPatch(nomeTela, transbordos);
    const aligned = destinosPatch ? { ...nomeTela, ...destinosPatch } : nomeTela;
    const base = resolveVasilhameExpedidoDisplay(aligned, {
      linkedItems: collectConvencionalItemsForVasilhame(saidas, aligned.id),
      transbordos
    });
    const metrics = resolveVasilhameDisplayMetrics(base, {
      transbordos,
      densidade: base.densidade
    });
    const dens = parseDensidade(metrics.densidade || base.densidade);
    const isLiquidoGranel = !isDestinoEmbalagemUnitaria(base.tipo || vasilhame.tipo) && !isVasilhameLegadoEmbalado(base.tipo || vasilhame.tipo);
    const pesoLiquido = metrics.massa;
    const composicao = isLiquidoGranel && dens > 0 && Array.isArray(base.composicao) ? alignComposicaoKgToDensidade(
      base.composicao,
      dens,
      metrics.volume
    ) : base.composicao;
    const tara = Number(base.tara ?? vasilhame.tara) || 0;
    return {
      ...base,
      volume: metrics.volume,
      composicao,
      peso_liquido: pesoLiquido,
      peso_bruto: roundMass(tara + pesoLiquido),
      fracionado: resolveFracionadoFromTransbordos(base, transbordos)
    };
  }, [vasilhame, saidas, transbordos]);
  if (!vasilhame || !display) return null;
  const status = vasilhame.status || (vasilhame.data_saida ? "Expedido" : "No P\xE1tio");
  const composicaoAtual = display.composicao || vasilhame.composicao || [];
  const loteDominante = loteExibidoDoVasilhame(display) || loteExibidoDoVasilhame(vasilhame) || "\u2014";
  const composicaoAgg = aggregateComposicaoByLote(composicaoAtual).filter(
    (c) => (c.lote || "").trim() !== LOTE_APORTE_ANTERIOR
  );
  const historico = composicaoAtual.filter(
    (c) => (c.quantidade_l || 0) > 0 && (c.lote || "").trim() !== LOTE_APORTE_ANTERIOR
  );
  const exitRows = isUnitario ? listTbVasilhameExitHistory(vasilhame, saidas) : [];
  const exitStatusLabel = {
    fiscal: "Fiscal",
    patio: "P\xE1tio",
    pending: "Aguardando",
    cancelled: "Cancelado"
  };
  const exitStatusClass = {
    fiscal: "bg-green-100 text-green-700",
    patio: "bg-blue-100 text-blue-700",
    pending: "bg-amber-100 text-amber-800",
    cancelled: "bg-muted text-muted-foreground"
  };
  return /* @__PURE__ */ jsx(Dialog, { open, onOpenChange: (v) => !v && onClose(), children: /* @__PURE__ */ jsxs(DialogContent, { className: "max-w-2xl max-h-[90vh] overflow-y-auto", children: [
    /* @__PURE__ */ jsx(DialogHeader, { children: /* @__PURE__ */ jsx(DialogTitle, { children: "Detalhe do Vasilhame" }) }),
    /* @__PURE__ */ jsxs("div", { className: "grid grid-cols-3 gap-4 rounded-lg bg-primary/10 p-4", children: [
      /* @__PURE__ */ jsx(InfoItem, { label: "N\xBA PLACA", value: vasilhame.placa, highlight: "text-foreground text-lg font-bold" }),
      /* @__PURE__ */ jsx(InfoItem, { label: "N\xBA BARRIL", value: vasilhame.barril, highlight: "text-foreground text-lg font-bold" }),
      /* @__PURE__ */ jsx(InfoItem, { label: "ID REGISTRO", value: vasilhame.codigo, highlight: "text-primary text-lg font-bold" })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "space-y-6", children: [
      /* @__PURE__ */ jsxs(Section, { title: "DADOS DA OP", children: [
        /* @__PURE__ */ jsx(
          InfoItem,
          {
            label: "N\xBA OP",
            value: resolveVasilhameNumeroOp(vasilhame, transbordos) || null
          }
        ),
        /* @__PURE__ */ jsx(InfoItem, { label: "Lote (maior volume)", value: loteDominante }),
        /* @__PURE__ */ jsx(InfoItem, { label: "Produto", value: display.produto_nome }),
        /* @__PURE__ */ jsx(InfoItem, { label: "Cliente", value: vasilhame.cliente_nome }),
        /* @__PURE__ */ jsxs("div", { className: "space-y-0.5", children: [
          /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground", children: "Status" }),
          /* @__PURE__ */ jsx(
            "span",
            {
              className: `inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${status === "No P\xE1tio" ? "bg-amber-100 text-amber-800" : "bg-green-100 text-green-800"}`,
              children: status
            }
          )
        ] }),
        /* @__PURE__ */ jsx(InfoItem, { label: "Data Sa\xEDda", value: formatDate(vasilhame.data_saida) })
      ] }),
      /* @__PURE__ */ jsxs(Section, { title: "DADOS DA EMBALAGEM", children: [
        /* @__PURE__ */ jsx(InfoItem, { label: "Tipo", value: vasilhame.tipo }),
        /* @__PURE__ */ jsxs("div", { className: "space-y-0.5", children: [
          /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground", children: "Volume (L)" }),
          /* @__PURE__ */ jsxs("p", { className: "text-sm font-medium text-primary font-bold inline-flex items-center gap-2 flex-wrap", children: [
            /* @__PURE__ */ jsx("span", { children: formatVolume(display.volume, { empty: "\u2014" }) }),
            resolveFracionadoFromTransbordos(display, transbordos) && /* @__PURE__ */ jsx("span", { className: "inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-primary/10 text-blue-800", children: "Fracionado" })
          ] })
        ] }),
        /* @__PURE__ */ jsx(InfoItem, { label: "Tara (kg)", value: formatMass(vasilhame.tara, { empty: "\u2014" }) }),
        /* @__PURE__ */ jsx(InfoItem, { label: "Peso L\xEDquido (kg)", value: formatMass(display.peso_liquido, { empty: "\u2014" }), highlight: "text-green-600 font-bold" }),
        /* @__PURE__ */ jsx(InfoItem, { label: "Peso Bruto (kg)", value: formatMass(display.peso_bruto, { empty: "\u2014" }), highlight: "text-foreground font-bold" }),
        /* @__PURE__ */ jsx(InfoItem, { label: "Menor Teste", value: formatDate(vasilhame.menor_teste) })
      ] }),
      /* @__PURE__ */ jsxs(Section, { title: "LOG\xCDSTICA", children: [
        /* @__PURE__ */ jsx(InfoItem, { label: "Lacres", value: vasilhame.lacres }),
        /* @__PURE__ */ jsx(InfoItem, { label: "Eslinga", value: vasilhame.eslinga }),
        /* @__PURE__ */ jsx(InfoItem, { label: "GPS", value: vasilhame.gps }),
        /* @__PURE__ */ jsx(InfoItem, { label: "Respons\xE1vel", value: vasilhame.responsavel }),
        /* @__PURE__ */ jsxs("div", { className: "col-span-3 space-y-0.5", children: [
          /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground", children: "Observa\xE7\xE3o" }),
          /* @__PURE__ */ jsx("p", { className: "text-sm font-medium text-foreground whitespace-pre-wrap", children: String(vasilhame.observacao || "").trim() || "\u2014" })
        ] })
      ] }),
      composicaoAgg.length > 0 && /* @__PURE__ */ jsxs("div", { className: "space-y-3", children: [
        /* @__PURE__ */ jsx("h3", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2", children: "COMPOSI\xC7\xC3O POR LOTE" }),
        /* @__PURE__ */ jsx("div", { className: "pl-2", children: /* @__PURE__ */ jsxs("table", { className: "w-full text-sm border border-border rounded-lg overflow-hidden", children: [
          /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { className: "bg-muted/40 text-xs text-muted-foreground uppercase", children: [
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Lote" }),
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-right font-medium", children: "Volume (L)" }),
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-right font-medium", children: "Massa (kg)" }),
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Data de Envase" })
          ] }) }),
          /* @__PURE__ */ jsxs("tbody", { children: [
            composicaoAgg.map((c, i) => /* @__PURE__ */ jsxs("tr", { className: "border-t border-border", children: [
              /* @__PURE__ */ jsxs("td", { className: "px-4 py-2 font-medium text-foreground", children: [
                c.lote || "\u2014",
                i === 0 && composicaoAgg.length > 1 && /* @__PURE__ */ jsx("span", { className: "ml-2 text-xs text-primary font-medium", children: "(maior volume)" })
              ] }),
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2 text-right text-foreground/80", children: formatVolume(c.quantidade_l, { empty: "\u2014" }) }),
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2 text-right text-foreground/80", children: formatMass(c.quantidade_kg, { empty: "\u2014" }) }),
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2 text-muted-foreground", children: formatDate(getLoteEnvaseDate(c)) })
            ] }, i)),
            /* @__PURE__ */ jsxs("tr", { className: "border-t-2 border-border bg-muted/40", children: [
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2 font-bold text-foreground", children: "Total" }),
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2 text-right font-bold text-primary", children: formatVolume(
                composicaoAgg.reduce((s, c) => s + (c.quantidade_l || 0), 0),
                { empty: "\u2014" }
              ) }),
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2 text-right font-bold text-green-600", children: formatMass(
                composicaoAgg.reduce((s, c) => s + (c.quantidade_kg || 0), 0),
                { empty: "\u2014" }
              ) }),
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2" })
            ] })
          ] })
        ] }) })
      ] }),
      ajustes.length > 0 && /* @__PURE__ */ jsxs("div", { className: "space-y-3", children: [
        /* @__PURE__ */ jsx("h3", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2", children: "AJUSTES MANUAIS" }),
        /* @__PURE__ */ jsx("div", { className: "pl-2", children: /* @__PURE__ */ jsxs("table", { className: "w-full text-sm border border-border rounded-lg overflow-hidden", children: [
          /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { className: "bg-muted/40 text-xs text-muted-foreground uppercase", children: [
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Data/Hora" }),
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Tipo" }),
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-right font-medium", children: "Volume (L)" }),
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Usu\xE1rio" }),
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Justificativa" })
          ] }) }),
          /* @__PURE__ */ jsx("tbody", { children: ajustes.map((a) => {
            const isUp = a.tipo_ajuste === "aumentar";
            const vol = Number(a.volume_l);
            const volAbs = Number.isFinite(vol) ? Math.abs(vol) : Math.abs(Number(a.quantidade_signed) || 0);
            return /* @__PURE__ */ jsxs("tr", { className: "border-t border-border", children: [
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2 text-muted-foreground whitespace-nowrap", children: formatAjusteDateTime(a.created_at) }),
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2", children: /* @__PURE__ */ jsx(
                "span",
                {
                  className: `inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${isUp ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`,
                  children: isUp ? "Entrada (+)" : "Sa\xEDda (\u2212)"
                }
              ) }),
              /* @__PURE__ */ jsx(
                "td",
                {
                  className: `px-4 py-2 text-right tabular-nums ${isUp ? "text-emerald-700" : "text-red-700"}`,
                  children: `${isUp ? "+" : "\u2212"}${formatVolume(volAbs, {
                    empty: "\u2014"
                  })}`
                }
              ),
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2 text-muted-foreground", children: a.usuario_nome || "\u2014" }),
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2 text-muted-foreground", children: a.justificativa || "\u2014" })
            ] }, a.id);
          }) })
        ] }) })
      ] }),
      historico.length > 1 && /* @__PURE__ */ jsxs("div", { className: "space-y-3", children: [
        /* @__PURE__ */ jsx("h3", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2", children: "HIST\xD3RICO DE ENVASES / LOTES" }),
        /* @__PURE__ */ jsx("div", { className: "pl-2", children: /* @__PURE__ */ jsxs("table", { className: "w-full text-sm border border-border rounded-lg overflow-hidden", children: [
          /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { className: "bg-muted/40 text-xs text-muted-foreground uppercase", children: [
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Lote" }),
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-right font-medium", children: "Volume (L)" }),
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-right font-medium", children: "Massa (kg)" }),
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Transbordo" }),
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Data" })
          ] }) }),
          /* @__PURE__ */ jsx("tbody", { children: historico.map((c, i) => /* @__PURE__ */ jsxs("tr", { className: "border-t border-border", children: [
            /* @__PURE__ */ jsx("td", { className: "px-4 py-2 font-medium text-foreground", children: c.lote || "\u2014" }),
            /* @__PURE__ */ jsx("td", { className: "px-4 py-2 text-right text-foreground/80", children: formatVolume(c.quantidade_l, { empty: "\u2014" }) }),
            /* @__PURE__ */ jsx("td", { className: "px-4 py-2 text-right text-foreground/80", children: formatMass(c.quantidade_kg, { empty: "\u2014" }) }),
            /* @__PURE__ */ jsx("td", { className: "px-4 py-2 text-muted-foreground", children: c.transbordo_codigo || "\u2014" }),
            /* @__PURE__ */ jsx("td", { className: "px-4 py-2 text-muted-foreground", children: c.data ? formatDate(c.data) : "\u2014" })
          ] }, i)) })
        ] }) })
      ] }),
      isUnitario && /* @__PURE__ */ jsxs("div", { className: "space-y-3", children: [
        /* @__PURE__ */ jsx("h3", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2", children: "HIST\xD3RICO DE SA\xCDDA" }),
        /* @__PURE__ */ jsx("p", { className: "pl-2 text-xs text-muted-foreground", children: "Embalagens (IBC, bombona ou tambor) j\xE1 expedidas deste lote." }),
        /* @__PURE__ */ jsx("div", { className: "pl-2", children: /* @__PURE__ */ jsxs("table", { className: "w-full text-sm border border-border rounded-lg overflow-hidden", children: [
          /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { className: "bg-muted/40 text-xs text-muted-foreground uppercase", children: [
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Documento" }),
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Data" }),
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-right font-medium", children: "Qtd." }),
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-right font-medium", children: "Volume (L)" }),
            /* @__PURE__ */ jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Status" })
          ] }) }),
          /* @__PURE__ */ jsx("tbody", { children: loadingSaidas ? /* @__PURE__ */ jsx("tr", { children: /* @__PURE__ */ jsx("td", { colSpan: 5, className: "px-4 py-6 text-center text-muted-foreground text-xs", children: "Carregando..." }) }) : exitRows.length === 0 ? /* @__PURE__ */ jsx("tr", { children: /* @__PURE__ */ jsx("td", { colSpan: 5, className: "px-4 py-6 text-center text-muted-foreground text-xs", children: "Nenhuma sa\xEDda registrada para estas embalagens." }) }) : /* @__PURE__ */ jsxs(Fragment, { children: [
            exitRows.map((row) => /* @__PURE__ */ jsxs("tr", { className: "border-t border-border", children: [
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2 font-medium text-foreground", children: row.codigo || "Sa\xEDda de p\xE1tio" }),
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2 text-muted-foreground", children: row.date ? formatDate(row.date) : "\u2014" }),
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2 text-right text-foreground", children: row.qty || "\u2014" }),
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2 text-right text-foreground/80", children: formatVolume(row.volume, { empty: "\u2014" }) }),
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2", children: /* @__PURE__ */ jsx(
                "span",
                {
                  className: `inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${exitStatusClass[row.status] || "bg-muted"}`,
                  children: exitStatusLabel[row.status] || row.status
                }
              ) })
            ] }, row.key)),
            /* @__PURE__ */ jsxs("tr", { className: "border-t-2 border-border bg-muted/40", children: [
              /* @__PURE__ */ jsx("td", { colSpan: 2, className: "px-4 py-2 font-bold text-foreground", children: "Total expedido" }),
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2 text-right font-bold text-primary", children: exitRows.reduce((s, r) => s + (Number(r.qty) || 0), 0) }),
              /* @__PURE__ */ jsx("td", { className: "px-4 py-2 text-right font-bold text-primary", children: formatVolume(
                exitRows.reduce((s, r) => s + (Number(r.volume) || 0), 0),
                { empty: "\u2014" }
              ) }),
              /* @__PURE__ */ jsx("td", {})
            ] })
          ] }) })
        ] }) })
      ] })
    ] }),
    /* @__PURE__ */ jsxs(DialogFooter, { className: "flex-wrap gap-2 sm:justify-between", children: [
      /* @__PURE__ */ jsx("div", { className: "flex flex-wrap gap-2", children: isTipoVasilhame && /* @__PURE__ */ jsxs(
        Button,
        {
          type: "button",
          variant: filtracaoStatus === "present" ? "outline" : "secondary",
          disabled: sendingFiltracao || filtracaoStatus === "checking" || filtracaoStatus === "present" || isFracionado,
          title: isFracionado ? "Complete o vasilhame antes de enviar para Filtra\xE7\xE3o" : filtracaoStatus === "present" ? "Este tanque j\xE1 est\xE1 na tela de Filtra\xE7\xE3o" : "Envia este tanque para a tela de Filtra\xE7\xE3o (mesmo se o produto n\xE3o estiver marcado como filtrado)",
          onClick: handleEnviarFiltracao,
          children: [
            sendingFiltracao || filtracaoStatus === "checking" ? /* @__PURE__ */ jsx(Loader2, { className: "w-4 h-4 animate-spin" }) : /* @__PURE__ */ jsx(FlaskConical, { className: "w-4 h-4" }),
            filtracaoStatus === "present" ? "J\xE1 na Filtra\xE7\xE3o" : isFracionado ? "Fracionado \u2014 n\xE3o eleg\xEDvel" : "Enviar para Filtra\xE7\xE3o"
          ]
        }
      ) }),
      /* @__PURE__ */ jsxs("div", { className: "flex flex-wrap gap-2", children: [
        /* @__PURE__ */ jsxs(Button, { type: "button", variant: "default", onClick: () => runPdf(
          () => import("@transbordo/lib/pdfBoleta"),
          (m) => m.generateBoletaPDF(display)
        ), children: [
          /* @__PURE__ */ jsx(FileDown, { className: "w-4 h-4" }),
          "Gerar Boleta"
        ] }),
        /* @__PURE__ */ jsxs(
          Button,
          {
            type: "button",
            variant: "outline",
            onClick: () => runPdf(
              () => import("@transbordo/lib/pdfFiscal"),
              (m) => m.generateRelatorioFiscalPDF(display)
            ),
            children: [
              /* @__PURE__ */ jsx(FileText, { className: "w-4 h-4" }),
              "Relat\xF3rio Fiscal"
            ]
          }
        ),
        /* @__PURE__ */ jsx(Button, { type: "button", variant: "outline", onClick: onClose, children: "Fechar" })
      ] })
    ] })
  ] }) });
}
export {
  VasilhameViewDialog as default
};
