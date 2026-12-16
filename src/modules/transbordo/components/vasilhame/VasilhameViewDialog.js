import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { useToast } from "@shared/components/ui/use-toast";
import { FileDown, FileText, FlaskConical, Loader2 } from "lucide-react";
import { formatVolume, formatMass, parseDensidade, roundMass, } from "@transbordo/lib/format";
import { aggregateComposicaoByLote, alignComposicaoKgToDensidade, loteExibidoDoVasilhame, getLoteEnvaseDate, LOTE_APORTE_ANTERIOR, repairVolumeFromDestinosPatch, resolveFracionadoFromTransbordos, resolveVasilhameDisplayMetrics, resolveVasilhameNumeroOp, } from "@transbordo/lib/vasilhameComposicao";
import { isDestinoEmbalagemUnitaria, isVasilhameLegadoEmbalado } from "@transbordo/lib/tiposEmbalagem";
import { entities } from "@transbordo/services/entities";
import { listTbVasilhameExitHistory } from "@transbordo/lib/vasilhameExitHistory";
import { collectConvencionalItemsForVasilhame, resolveVasilhameExpedidoDisplay, } from "@transbordo/lib/vasilhamePatio";
import { listAjustesManuais, formatAjusteDateTime, } from "@transbordo/lib/estoqueAjusteManual";
import { enviarVasilhameParaFiltracao } from "@transbordo/lib/filtracao";
const formatDate = (d) => {
    if (!d)
        return "—";
    if (d instanceof Date) {
        if (Number.isNaN(d.getTime()))
            return "—";
        return d.toLocaleDateString("pt-BR");
    }
    const raw = String(d);
    const date = raw.includes("T")
        ? new Date(raw)
        : new Date(`${raw.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(date.getTime()))
        return raw;
    return date.toLocaleDateString("pt-BR");
};
function InfoItem({ label, value, highlight }) {
    return (_jsxs("div", { className: "space-y-0.5", children: [_jsx("p", { className: "text-xs text-muted-foreground", children: label }), _jsx("p", { className: `text-sm font-medium ${highlight || "text-foreground"}`, children: value || "—" })] }));
}
function Section({ title, children }) {
    return (_jsxs("div", { className: "space-y-3", children: [_jsx("h3", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2", children: title }), _jsx("div", { className: "grid grid-cols-3 gap-4 pl-2", children: children })] }));
}
export default function VasilhameViewDialog({ open, onClose, vasilhame, saidas: saidasProp, transbordos = [], }) {
    const { toast } = useToast();
    /** Carrega o módulo de PDF sob demanda (jsPDF fora do bundle da tela) e gera o relatório. */
    const runPdf = async (load, generate) => {
        try {
            generate(await load());
        }
        catch (err) {
            toast({
                title: "Erro ao gerar PDF",
                description: err?.message || "Tente novamente.",
                variant: "destructive",
            });
        }
    };
    const [fetchedSaidas, setFetchedSaidas] = useState([]);
    const [loadingSaidas, setLoadingSaidas] = useState(false);
    const [ajustes, setAjustes] = useState([]);
    const [filtracaoStatus, setFiltracaoStatus] = useState("idle"); // idle|checking|absent|present
    const [sendingFiltracao, setSendingFiltracao] = useState(false);
    const saidas = Array.isArray(saidasProp) ? saidasProp : fetchedSaidas;
    const isUnitario = Boolean(vasilhame &&
        (isDestinoEmbalagemUnitaria(vasilhame.tipo) || isVasilhameLegadoEmbalado(vasilhame.tipo)));
    const isTipoVasilhame = (vasilhame?.tipo || "") === "Vasilhame";
    const isFracionado = Boolean(vasilhame && resolveFracionadoFromTransbordos(vasilhame, transbordos));
    useEffect(() => {
        if (Array.isArray(saidasProp))
            return undefined;
        if (!open || !vasilhame?.id || !isUnitario) {
            setFetchedSaidas([]);
            setLoadingSaidas(false);
            return undefined;
        }
        let cancelled = false;
        setLoadingSaidas(true);
        entities.saidas
            .list("-created_date")
            .then((list) => {
            if (!cancelled)
                setFetchedSaidas(list || []);
        })
            .catch(() => {
            if (!cancelled)
                setFetchedSaidas([]);
        })
            .finally(() => {
            if (!cancelled)
                setLoadingSaidas(false);
        });
        return () => {
            cancelled = true;
        };
    }, [open, vasilhame?.id, isUnitario, saidasProp]);
    useEffect(() => {
        if (!open || !vasilhame?.id) {
            setAjustes([]);
            return undefined;
        }
        let cancelled = false;
        listAjustesManuais({ vasilhameId: vasilhame.id, limit: 100 })
            .then((rows) => {
            if (!cancelled)
                setAjustes(rows || []);
        })
            .catch(() => {
            if (!cancelled)
                setAjustes([]);
        });
        return () => {
            cancelled = true;
        };
    }, [open, vasilhame?.id]);
    useEffect(() => {
        if (!open || !vasilhame?.id || !isTipoVasilhame) {
            setFiltracaoStatus("idle");
            return undefined;
        }
        let cancelled = false;
        setFiltracaoStatus("checking");
        entities.filtracoes
            .filter({ vasilhame_id: vasilhame.id })
            .then((rows) => {
            if (cancelled)
                return;
            setFiltracaoStatus(rows?.length > 0 ? "present" : "absent");
        })
            .catch(() => {
            if (!cancelled)
                setFiltracaoStatus("absent");
        });
        return () => {
            cancelled = true;
        };
    }, [open, vasilhame?.id, isTipoVasilhame]);
    const handleEnviarFiltracao = async () => {
        if (!vasilhame?.id || sendingFiltracao)
            return;
        setSendingFiltracao(true);
        try {
            const result = await enviarVasilhameParaFiltracao(entities, {
                ...vasilhame,
                fracionado: isFracionado,
            });
            if (result.status === "created") {
                setFiltracaoStatus("present");
                toast({
                    title: "Enviado para Filtração",
                    description: `Tanque ${vasilhame.placa || vasilhame.codigo || ""} disponível na tela de Filtração para lançar resultados.`,
                });
            }
            else if (result.status === "already_exists") {
                setFiltracaoStatus("present");
                toast({
                    title: "Já na Filtração",
                    description: "Este tanque já possui registro na tela de Filtração.",
                });
            }
            else if (result.status === "fracionado") {
                toast({
                    title: "Tanque fracionado",
                    description: "Complete o vasilhame (remova a tag Fracionado) antes de enviar para Filtração.",
                    variant: "destructive",
                });
            }
            else if (result.status === "tipo_invalido") {
                toast({
                    title: "Tipo não elegível",
                    description: "Apenas embalagens do tipo Vasilhame entram na Filtração.",
                    variant: "destructive",
                });
            }
            else {
                toast({
                    title: "Não foi possível enviar",
                    description: "Verifique o registro do tanque e tente novamente.",
                    variant: "destructive",
                });
            }
        }
        catch (err) {
            console.error("[Transbordo] Falha ao enviar vasilhame para filtração:", err);
            toast({
                title: "Erro ao enviar",
                description: "Não foi possível criar o registro de filtração.",
                variant: "destructive",
            });
        }
        finally {
            setSendingFiltracao(false);
        }
    };
    const display = useMemo(() => {
        if (!vasilhame)
            return null;
        const destinosPatch = repairVolumeFromDestinosPatch(vasilhame, transbordos);
        const aligned = destinosPatch
            ? { ...vasilhame, ...destinosPatch }
            : vasilhame;
        const base = resolveVasilhameExpedidoDisplay(aligned, {
            linkedItems: collectConvencionalItemsForVasilhame(saidas, aligned.id),
            transbordos,
        });
        // Mesma fonte da grade: composição/OP prevalecem sobre volume persistido
        // corrompido (massa gravada como litros) — boleta e fiscal usam este payload.
        const metrics = resolveVasilhameDisplayMetrics(base, {
            transbordos,
            densidade: base.densidade,
        });
        const dens = parseDensidade(metrics.densidade || base.densidade);
        const isLiquidoGranel = !isDestinoEmbalagemUnitaria(base.tipo || vasilhame.tipo) &&
            !isVasilhameLegadoEmbalado(base.tipo || vasilhame.tipo);
        const pesoLiquido = metrics.massa;
        const composicao = isLiquidoGranel && dens > 0 && Array.isArray(base.composicao)
            ? alignComposicaoKgToDensidade(base.composicao, dens, metrics.volume)
            : base.composicao;
        const tara = Number(base.tara ?? vasilhame.tara) || 0;
        return {
            ...base,
            volume: metrics.volume,
            composicao,
            peso_liquido: pesoLiquido,
            peso_bruto: roundMass(tara + pesoLiquido),
            fracionado: resolveFracionadoFromTransbordos(base, transbordos),
        };
    }, [vasilhame, saidas, transbordos]);
    if (!vasilhame || !display)
        return null;
    const status = vasilhame.status || (vasilhame.data_saida ? "Expedido" : "No Pátio");
    const composicaoAtual = display.composicao || vasilhame.composicao || [];
    const loteDominante = loteExibidoDoVasilhame(display) ||
        loteExibidoDoVasilhame(vasilhame) ||
        "—";
    const composicaoAgg = aggregateComposicaoByLote(composicaoAtual).filter((c) => (c.lote || "").trim() !== LOTE_APORTE_ANTERIOR);
    const historico = composicaoAtual.filter((c) => (c.quantidade_l || 0) > 0 &&
        (c.lote || "").trim() !== LOTE_APORTE_ANTERIOR);
    const exitRows = isUnitario ? listTbVasilhameExitHistory(vasilhame, saidas) : [];
    const exitStatusLabel = {
        fiscal: "Fiscal",
        patio: "Pátio",
        pending: "Aguardando",
        cancelled: "Cancelado",
    };
    const exitStatusClass = {
        fiscal: "bg-green-100 text-green-700",
        patio: "bg-blue-100 text-blue-700",
        pending: "bg-amber-100 text-amber-800",
        cancelled: "bg-muted text-muted-foreground",
    };
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && onClose(), children: _jsxs(DialogContent, { className: "max-w-2xl max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: "Detalhe do Vasilhame" }) }), _jsxs("div", { className: "grid grid-cols-3 gap-4 rounded-lg bg-primary/10 p-4", children: [_jsx(InfoItem, { label: "N\u00BA PLACA", value: vasilhame.placa, highlight: "text-foreground text-lg font-bold" }), _jsx(InfoItem, { label: "N\u00BA BARRIL", value: vasilhame.barril, highlight: "text-foreground text-lg font-bold" }), _jsx(InfoItem, { label: "ID REGISTRO", value: vasilhame.codigo, highlight: "text-primary text-lg font-bold" })] }), _jsxs("div", { className: "space-y-6", children: [_jsxs(Section, { title: "DADOS DA OP", children: [_jsx(InfoItem, { label: "N\u00BA OP", value: resolveVasilhameNumeroOp(vasilhame, transbordos) || null }), _jsx(InfoItem, { label: "Lote (maior volume)", value: loteDominante }), _jsx(InfoItem, { label: "Produto", value: vasilhame.produto_nome }), _jsx(InfoItem, { label: "Cliente", value: vasilhame.cliente_nome }), _jsxs("div", { className: "space-y-0.5", children: [_jsx("p", { className: "text-xs text-muted-foreground", children: "Status" }), _jsx("span", { className: `inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${status === "No Pátio" ? "bg-amber-100 text-amber-800" : "bg-green-100 text-green-800"}`, children: status })] }), _jsx(InfoItem, { label: "Data Sa\u00EDda", value: formatDate(vasilhame.data_saida) })] }), _jsxs(Section, { title: "DADOS DA EMBALAGEM", children: [_jsx(InfoItem, { label: "Tipo", value: vasilhame.tipo }), _jsxs("div", { className: "space-y-0.5", children: [_jsx("p", { className: "text-xs text-muted-foreground", children: "Volume (L)" }), _jsxs("p", { className: "text-sm font-medium text-primary font-bold inline-flex items-center gap-2 flex-wrap", children: [_jsx("span", { children: formatVolume(display.volume, { empty: "—" }) }), resolveFracionadoFromTransbordos(display, transbordos) && (_jsx("span", { className: "inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-primary/10 text-blue-800", children: "Fracionado" }))] })] }), _jsx(InfoItem, { label: "Tara (kg)", value: formatMass(vasilhame.tara, { empty: "—" }) }), _jsx(InfoItem, { label: "Peso L\u00EDquido (kg)", value: formatMass(display.peso_liquido, { empty: "—" }), highlight: "text-green-600 font-bold" }), _jsx(InfoItem, { label: "Peso Bruto (kg)", value: formatMass(display.peso_bruto, { empty: "—" }), highlight: "text-foreground font-bold" }), _jsx(InfoItem, { label: "Menor Teste", value: formatDate(vasilhame.menor_teste) })] }), _jsxs(Section, { title: "LOG\u00CDSTICA", children: [_jsx(InfoItem, { label: "Lacres", value: vasilhame.lacres }), _jsx(InfoItem, { label: "Eslinga", value: vasilhame.eslinga }), _jsx(InfoItem, { label: "GPS", value: vasilhame.gps }), _jsx(InfoItem, { label: "Respons\u00E1vel", value: vasilhame.responsavel }), _jsxs("div", { className: "col-span-3 space-y-0.5", children: [_jsx("p", { className: "text-xs text-muted-foreground", children: "Observa\u00E7\u00E3o" }), _jsx("p", { className: "text-sm font-medium text-foreground whitespace-pre-wrap", children: String(vasilhame.observacao || "").trim() || "—" })] })] }), composicaoAgg.length > 0 && (_jsxs("div", { className: "space-y-3", children: [_jsx("h3", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2", children: "COMPOSI\u00C7\u00C3O POR LOTE" }), _jsx("div", { className: "pl-2", children: _jsxs("table", { className: "w-full text-sm border border-border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-muted/40 text-xs text-muted-foreground uppercase", children: [_jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Lote" }), _jsx("th", { className: "px-4 py-2 text-right font-medium", children: "Volume (L)" }), _jsx("th", { className: "px-4 py-2 text-right font-medium", children: "Massa (kg)" }), _jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Data de Envase" })] }) }), _jsxs("tbody", { children: [composicaoAgg.map((c, i) => (_jsxs("tr", { className: "border-t border-border", children: [_jsxs("td", { className: "px-4 py-2 font-medium text-foreground", children: [c.lote || "—", i === 0 && composicaoAgg.length > 1 && (_jsx("span", { className: "ml-2 text-xs text-primary font-medium", children: "(maior volume)" }))] }), _jsx("td", { className: "px-4 py-2 text-right text-foreground/80", children: formatVolume(c.quantidade_l, { empty: "—" }) }), _jsx("td", { className: "px-4 py-2 text-right text-foreground/80", children: formatMass(c.quantidade_kg, { empty: "—" }) }), _jsx("td", { className: "px-4 py-2 text-muted-foreground", children: formatDate(getLoteEnvaseDate(c)) })] }, i))), _jsxs("tr", { className: "border-t-2 border-border bg-muted/40", children: [_jsx("td", { className: "px-4 py-2 font-bold text-foreground", children: "Total" }), _jsx("td", { className: "px-4 py-2 text-right font-bold text-primary", children: formatVolume(composicaoAgg.reduce((s, c) => s + (c.quantidade_l || 0), 0), { empty: "—" }) }), _jsx("td", { className: "px-4 py-2 text-right font-bold text-green-600", children: formatMass(composicaoAgg.reduce((s, c) => s + (c.quantidade_kg || 0), 0), { empty: "—" }) }), _jsx("td", { className: "px-4 py-2" })] })] })] }) })] })), ajustes.length > 0 && (_jsxs("div", { className: "space-y-3", children: [_jsx("h3", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2", children: "AJUSTES MANUAIS" }), _jsx("div", { className: "pl-2", children: _jsxs("table", { className: "w-full text-sm border border-border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-muted/40 text-xs text-muted-foreground uppercase", children: [_jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Data/Hora" }), _jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Tipo" }), _jsx("th", { className: "px-4 py-2 text-right font-medium", children: "Volume (L)" }), _jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Usu\u00E1rio" }), _jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Justificativa" })] }) }), _jsx("tbody", { children: ajustes.map((a) => {
                                                    const isUp = a.tipo_ajuste === "aumentar";
                                                    const vol = Number(a.volume_l);
                                                    const volAbs = Number.isFinite(vol)
                                                        ? Math.abs(vol)
                                                        : Math.abs(Number(a.quantidade_signed) || 0);
                                                    return (_jsxs("tr", { className: "border-t border-border", children: [_jsx("td", { className: "px-4 py-2 text-muted-foreground whitespace-nowrap", children: formatAjusteDateTime(a.created_at) }), _jsx("td", { className: "px-4 py-2", children: _jsx("span", { className: `inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${isUp
                                                                        ? "bg-emerald-50 text-emerald-700"
                                                                        : "bg-red-50 text-red-700"}`, children: isUp ? "Entrada (+)" : "Saída (−)" }) }), _jsx("td", { className: `px-4 py-2 text-right tabular-nums ${isUp ? "text-emerald-700" : "text-red-700"}`, children: `${isUp ? "+" : "−"}${formatVolume(volAbs, {
                                                                    empty: "—",
                                                                })}` }), _jsx("td", { className: "px-4 py-2 text-muted-foreground", children: a.usuario_nome || "—" }), _jsx("td", { className: "px-4 py-2 text-muted-foreground", children: a.justificativa || "—" })] }, a.id));
                                                }) })] }) })] })), historico.length > 1 && (_jsxs("div", { className: "space-y-3", children: [_jsx("h3", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2", children: "HIST\u00D3RICO DE ENVASES / LOTES" }), _jsx("div", { className: "pl-2", children: _jsxs("table", { className: "w-full text-sm border border-border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-muted/40 text-xs text-muted-foreground uppercase", children: [_jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Lote" }), _jsx("th", { className: "px-4 py-2 text-right font-medium", children: "Volume (L)" }), _jsx("th", { className: "px-4 py-2 text-right font-medium", children: "Massa (kg)" }), _jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Transbordo" }), _jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Data" })] }) }), _jsx("tbody", { children: historico.map((c, i) => (_jsxs("tr", { className: "border-t border-border", children: [_jsx("td", { className: "px-4 py-2 font-medium text-foreground", children: c.lote || "—" }), _jsx("td", { className: "px-4 py-2 text-right text-foreground/80", children: formatVolume(c.quantidade_l, { empty: "—" }) }), _jsx("td", { className: "px-4 py-2 text-right text-foreground/80", children: formatMass(c.quantidade_kg, { empty: "—" }) }), _jsx("td", { className: "px-4 py-2 text-muted-foreground", children: c.transbordo_codigo || "—" }), _jsx("td", { className: "px-4 py-2 text-muted-foreground", children: c.data ? formatDate(c.data) : "—" })] }, i))) })] }) })] })), isUnitario && (_jsxs("div", { className: "space-y-3", children: [_jsx("h3", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2", children: "HIST\u00D3RICO DE SA\u00CDDA" }), _jsx("p", { className: "pl-2 text-xs text-muted-foreground", children: "Embalagens (IBC, bombona ou tambor) j\u00E1 expedidas deste lote." }), _jsx("div", { className: "pl-2", children: _jsxs("table", { className: "w-full text-sm border border-border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-muted/40 text-xs text-muted-foreground uppercase", children: [_jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Documento" }), _jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Data" }), _jsx("th", { className: "px-4 py-2 text-right font-medium", children: "Qtd." }), _jsx("th", { className: "px-4 py-2 text-right font-medium", children: "Volume (L)" }), _jsx("th", { className: "px-4 py-2 text-left font-medium", children: "Status" })] }) }), _jsx("tbody", { children: loadingSaidas ? (_jsx("tr", { children: _jsx("td", { colSpan: 5, className: "px-4 py-6 text-center text-muted-foreground text-xs", children: "Carregando..." }) })) : exitRows.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 5, className: "px-4 py-6 text-center text-muted-foreground text-xs", children: "Nenhuma sa\u00EDda registrada para estas embalagens." }) })) : (_jsxs(_Fragment, { children: [exitRows.map((row) => (_jsxs("tr", { className: "border-t border-border", children: [_jsx("td", { className: "px-4 py-2 font-medium text-foreground", children: row.codigo || "Saída de pátio" }), _jsx("td", { className: "px-4 py-2 text-muted-foreground", children: row.date ? formatDate(row.date) : "—" }), _jsx("td", { className: "px-4 py-2 text-right text-foreground", children: row.qty || "—" }), _jsx("td", { className: "px-4 py-2 text-right text-foreground/80", children: formatVolume(row.volume, { empty: "—" }) }), _jsx("td", { className: "px-4 py-2", children: _jsx("span", { className: `inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${exitStatusClass[row.status] || "bg-muted"}`, children: exitStatusLabel[row.status] || row.status }) })] }, row.key))), _jsxs("tr", { className: "border-t-2 border-border bg-muted/40", children: [_jsx("td", { colSpan: 2, className: "px-4 py-2 font-bold text-foreground", children: "Total expedido" }), _jsx("td", { className: "px-4 py-2 text-right font-bold text-primary", children: exitRows.reduce((s, r) => s + (Number(r.qty) || 0), 0) }), _jsx("td", { className: "px-4 py-2 text-right font-bold text-primary", children: formatVolume(exitRows.reduce((s, r) => s + (Number(r.volume) || 0), 0), { empty: "—" }) }), _jsx("td", {})] })] })) })] }) })] }))] }), _jsxs(DialogFooter, { className: "flex-wrap gap-2 sm:justify-between", children: [_jsx("div", { className: "flex flex-wrap gap-2", children: isTipoVasilhame && (_jsxs(Button, { type: "button", variant: filtracaoStatus === "present" ? "outline" : "secondary", disabled: sendingFiltracao ||
                                    filtracaoStatus === "checking" ||
                                    filtracaoStatus === "present" ||
                                    isFracionado, title: isFracionado
                                    ? "Complete o vasilhame antes de enviar para Filtração"
                                    : filtracaoStatus === "present"
                                        ? "Este tanque já está na tela de Filtração"
                                        : "Envia este tanque para a tela de Filtração (mesmo se o produto não estiver marcado como filtrado)", onClick: handleEnviarFiltracao, children: [sendingFiltracao || filtracaoStatus === "checking" ? (_jsx(Loader2, { className: "w-4 h-4 animate-spin" })) : (_jsx(FlaskConical, { className: "w-4 h-4" })), filtracaoStatus === "present"
                                        ? "Já na Filtração"
                                        : isFracionado
                                            ? "Fracionado — não elegível"
                                            : "Enviar para Filtração"] })) }), _jsxs("div", { className: "flex flex-wrap gap-2", children: [_jsxs(Button, { type: "button", variant: "default", onClick: () => runPdf(() => import("@transbordo/lib/pdfBoleta"), (m) => m.generateBoletaPDF(display)), children: [_jsx(FileDown, { className: "w-4 h-4" }), "Gerar Boleta"] }), _jsxs(Button, { type: "button", variant: "outline", onClick: () => runPdf(() => import("@transbordo/lib/pdfFiscal"), (m) => m.generateRelatorioFiscalPDF(display)), children: [_jsx(FileText, { className: "w-4 h-4" }), "Relat\u00F3rio Fiscal"] }), _jsx(Button, { type: "button", variant: "outline", onClick: onClose, children: "Fechar" })] })] })] }) }));
}
