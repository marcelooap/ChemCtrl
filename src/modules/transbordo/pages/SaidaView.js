import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useState, useEffect, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { entities } from '@transbordo/services/entities';
import { criarMonitorGravacoes } from "@shared/lib/monitorGravacoes";
import { loadTransbordoWorkspaceLists } from "@transbordo/services/transbordoWorkspace";
import { useInternalAuth as useAuth } from '@/lib/InternalAuthContext';
import { AlertTriangle, ArrowLeft, FileDown } from "lucide-react";
import { Button } from "@shared/components/ui/button";
import { Switch } from "@shared/components/ui/switch";
import { Label } from "@shared/components/ui/label";
import { toast } from "@shared/components/ui/use-toast";
import { formatVolume, formatMass, formatNum } from "@transbordo/lib/format";
import { M, CW, BLUE_DARK, MUTED, BORDER, setColor, setDraw, drawMainHeader, addInfoCards, drawSectionTitle, drawSoftTable, paintFooter, ensurePdfSpace, } from "@transbordo/lib/pdfReportLayout";
import { healLinkedLotes } from "@transbordo/lib/cascadeEntradaUpdate";
import { healSaidaVolumesFromVasilhames } from "@transbordo/lib/vasilhameComposicao";
import { loadContainersForSaidas } from "@transbordo/lib/saidaIndContainer";
import { base44 } from "@industrializacao/api/base44Client";
import { applySaidaFiscalToggle, reconcileValidatedSaidaEmbalagens, } from "@transbordo/lib/saidaFiscal";
import { TIPO_EMBALADO, TIPO_CONVENCIONAL, TIPO_IND_VASILHAME, TIPO_IND_RETORNO_MP, tipoItemLabel, isTanqueVazioItem, descricaoCarregamentoGenerico, resolveItemOrigem, origemLabel, isSaidaCancelada, formatSaidaItemLote, } from "@transbordo/lib/saidaOrigem";
import { resolveVasilhameDaSaida } from "@transbordo/lib/vasilhameSaidaLink";
import { applyEstoqueStatusWmsPatch, ESTOQUE_STATUS_WMS_EVENT, formatWmsNokAlertMessage, listSaidaItemWmsNokOrigins, listSaidaWmsNokOrigins, } from "@transbordo/lib/saidaStatusWms";
const EMPTY = "—";
function isUnidadeVolume(unidade) {
    const u = String(unidade || "").toLowerCase().trim();
    return u === "l" || u === "lt" || u === "litro" || u === "litros";
}
function formatQtdComUnidade(n, unidade, opts) {
    const um = unidade || "kg";
    const qtd = isUnidadeVolume(um)
        ? formatVolume(n, opts)
        : formatMass(n, opts);
    return `${qtd} ${um}`;
}
const formatDate = (d) => {
    if (!d)
        return "—";
    const date = new Date(d + "T00:00:00");
    return date.toLocaleDateString("pt-BR");
};
const formatDateTime = (d) => {
    if (!d)
        return "—";
    const date = new Date(d);
    return date.toLocaleString("pt-BR");
};
function gerarSaidaPDF(saida) {
    import("jspdf").then(({ jsPDF }) => {
        const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
        const codigo = saida.codigo || "—";
        let y = drawMainHeader(doc, {
            title: "Solicitação de Saída",
            subtitle: `Nº ${codigo} · Transbordo · Controle Operacional`,
            badge: saida.codigo || "",
            footerCenter: `Gerado em ${new Date().toLocaleString("pt-BR")}`,
        });
        y = addInfoCards(doc, y, [
            ["Cliente", saida.cliente_nome || "—", 2],
            ["Destino", saida.destino || "—", 2],
            ["Pedido Cliente", saida.pedido_cliente || "—", 2],
            ["Data da Solicitação", formatDate(saida.data_solicitacao)],
            ["Data Programada", formatDate(saida.data_programada)],
        ], 2);
        y = drawSectionTitle(doc, y, "Produtos");
        const headers = [
            "Item",
            "Tipo",
            "Produto",
            "Lote",
            "Qtd. (kg)",
            "Peso Líq.",
            "Qtd. Emb.",
            "Tanque",
            "Vol. (L)",
            "Est. Antes",
            "Est. Depois",
        ];
        const rows = (saida.itens || []).map((item, i) => [
            String(i + 1).padStart(2, "0"),
            tipoItemLabel(item),
            isTanqueVazioItem(item)
                ? descricaoCarregamentoGenerico(item) || "Carregamento genérico"
                : item.produto_nome || "—",
            item.lote || "—",
            formatMass(item.quantidade_solicitada, { empty: EMPTY }),
            formatMass(item.tipo === TIPO_EMBALADO ? item.peso_liquido_embalagem : item.peso_liquido, { empty: EMPTY }),
            item.tipo === TIPO_EMBALADO || item.tipo === TIPO_IND_VASILHAME
                ? formatNum(item.quantidade_embalagens, 1, { empty: EMPTY })
                : "—",
            isTanqueVazioItem(item)
                ? "—"
                : item.tipo === TIPO_CONVENCIONAL || item.tipo === TIPO_IND_VASILHAME
                    ? item.vasilhame_placa || "—"
                    : "—",
            isTanqueVazioItem(item)
                ? "—"
                : item.tipo === TIPO_CONVENCIONAL || item.tipo === TIPO_IND_VASILHAME
                    ? formatVolume(item.volume_solicitado, { empty: EMPTY })
                    : "—",
            isTanqueVazioItem(item)
                ? "—"
                : item.tipo === TIPO_EMBALADO || item.tipo === TIPO_IND_RETORNO_MP
                    ? formatMass(item.estoque_atual, { empty: EMPTY })
                    : formatVolume(item.volume_disponivel, { empty: EMPTY }),
            isTanqueVazioItem(item)
                ? "—"
                : item.tipo === TIPO_EMBALADO || item.tipo === TIPO_IND_RETORNO_MP
                    ? formatMass(item.estoque_final, { empty: EMPTY })
                    : formatVolume(item.saldo_final, { empty: EMPTY }),
        ]);
        y = drawSoftTable(doc, y, {
            headers,
            rows,
            widths: [12, 18, 28, 16, 14, 14, 12, 16, 14, 16, 16],
            fontSize: 6.5,
            headerSize: 5.8,
            lineH: 3.1,
        });
        y += 2;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        setColor(doc, BLUE_DARK);
        doc.text(`QUANTIDADE TOTAL: ${formatMass(saida.quantidade_total, { empty: EMPTY })} kg`, M + CW, y, { align: "right" });
        y += 8;
        if (saida.observacoes) {
            y = ensurePdfSpace(doc, y, 18);
            y = addInfoCards(doc, y, [["Observações", saida.observacoes, 2]], 2);
        }
        y = ensurePdfSpace(doc, y + 8, 16);
        const sigW = 70;
        const gap = CW - sigW * 2;
        setDraw(doc, BORDER);
        doc.setLineWidth(0.3);
        doc.line(M, y, M + sigW, y);
        doc.line(M + sigW + gap, y, M + sigW * 2 + gap, y);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        setColor(doc, MUTED);
        doc.text("Solicitante", M + sigW / 2, y + 4, { align: "center" });
        doc.text("Responsável", M + sigW + gap + sigW / 2, y + 4, { align: "center" });
        paintFooter(doc);
        doc.save(`saida-${saida.codigo || saida.id}.pdf`);
    });
}
function InfoItem({ label, value, highlight }) {
    return (_jsxs("div", { className: "space-y-0.5", children: [_jsx("p", { className: "text-xs text-muted-foreground", children: label }), _jsx("p", { className: `text-sm font-medium ${highlight || "text-foreground"}`, children: value || "—" })] }));
}
const DEFAULT_BASE_PATH = "/chemflow/saida";
export default function SaidaView({ basePath = DEFAULT_BASE_PATH } = {}) {
    const { id } = useParams();
    const navigate = useNavigate();
    const { user } = useAuth();
    const [saida, setSaida] = useState(null);
    const [loading, setLoading] = useState(true);
    const [updatingFiscal, setUpdatingFiscal] = useState(false);
    const [entradas, setEntradas] = useState([]);
    const [vasilhames, setVasilhames] = useState([]);
    const [transbordos, setTransbordos] = useState([]);
    useEffect(() => {
        let cancelled = false;
        const load = async () => {
            try {
                const [s, workspace] = await Promise.all([
                    entities.saidas.get(id),
                    loadTransbordoWorkspaceLists({ force: false, includeSaidas: false }),
                ]);
                if (cancelled)
                    return;
                const ents = workspace.estoque || [];
                const vascs = workspace.vasilhames || [];
                const trans = workspace.transbordos || [];
                // Paint imediato; reconciliações leves rodam em segundo plano sem bloquear TTI.
                setSaida(s);
                setEntradas(ents);
                setVasilhames(vascs);
                setTransbordos(trans);
                setLoading(false);
                let saidaRow = s;
                let vasRows = vascs;
                try {
                    const healed = await healLinkedLotes({
                        estoqueRows: ents,
                        transbordos: trans,
                        vasilhames: vascs,
                        saidas: s ? [s] : [],
                        // Só apresentação: abrir a saída não grava nada.
                        entitiesApi: criarMonitorGravacoes(entities, {
                            seed: { saidas: s ? [s] : [], vasilhames: vascs, transbordos: trans, estoque: ents },
                        }).entities,
                    });
                    saidaRow =
                        (healed.saidas || []).find((row) => row.id === s?.id) || s;
                    vasRows = healed.vasilhames || vascs;
                }
                catch (err) {
                    console.error("[Transbordo] Falha ao alinhar lote da saída:", err);
                }
                if (cancelled)
                    return;
                try {
                    const indContainers = await loadContainersForSaidas(saidaRow ? [saidaRow] : [], base44.entities.Container);
                    const volHealed = await healSaidaVolumesFromVasilhames({
                        saidas: saidaRow ? [saidaRow] : [],
                        vasilhames: vasRows,
                        containers: indContainers,
                        transbordos: trans,
                    });
                    saidaRow =
                        (volHealed.saidas || []).find((row) => row.id === s?.id) ||
                            saidaRow;
                }
                catch (err) {
                    console.error("[Transbordo] Falha ao alinhar volume da saída:", err);
                }
                if (cancelled)
                    return;
                setSaida(saidaRow);
                setVasilhames(vasRows);
            }
            catch {
                if (!cancelled) {
                    setSaida(null);
                    setLoading(false);
                }
            }
        };
        load();
        return () => {
            cancelled = true;
        };
    }, [id]);
    useEffect(() => {
        const onEstoqueStatusWms = (event) => {
            const estoqueId = event?.detail?.id;
            if (estoqueId == null)
                return;
            const statusWms = !!event.detail.status_wms;
            setEntradas((prev) => applyEstoqueStatusWmsPatch(prev, estoqueId, statusWms));
        };
        window.addEventListener(ESTOQUE_STATUS_WMS_EVENT, onEstoqueStatusWms);
        return () => window.removeEventListener(ESTOQUE_STATUS_WMS_EVENT, onEstoqueStatusWms);
    }, []);
    const wmsCtx = useMemo(() => ({
        vasilhames,
        transbordos,
        estoque: entradas,
    }), [vasilhames, transbordos, entradas]);
    const wmsNokOrigins = useMemo(() => listSaidaWmsNokOrigins(saida, wmsCtx), [saida, wmsCtx]);
    const hasWmsNok = wmsNokOrigins.length > 0;
    const wmsAlertMessage = formatWmsNokAlertMessage(wmsNokOrigins);
    const handleFiscalToggle = async (checked) => {
        if (!saida?.id)
            return;
        if (isSaidaCancelada(saida))
            return;
        setUpdatingFiscal(true);
        try {
            const updated = await applySaidaFiscalToggle(saida, checked, {
                userNome: user?.nome || "",
                estoque: entradas,
                vasilhames,
                transbordos,
            });
            setSaida(updated);
            try {
                const vascs = await entities.vasilhames.list();
                setVasilhames(vascs || []);
            }
            catch {
                // mantém cache local se a recarga falhar
            }
        }
        catch (err) {
            console.error("[SaidaView] Falha ao alternar validação fiscal:", err);
            toast({
                title: "Validação não concluída",
                description: err?.message || "Atualize a página e tente novamente.",
                variant: "destructive",
            });
        }
        setUpdatingFiscal(false);
    };
    if (loading) {
        return (_jsx("div", { className: "flex items-center justify-center h-64", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-slate-800 rounded-full animate-spin" }) }));
    }
    if (!saida) {
        return (_jsxs("div", { className: "h-full min-h-0 overflow-y-auto space-y-6", children: [_jsx(Button, { variant: "ghost", size: "icon", onClick: () => navigate(basePath), children: _jsx(ArrowLeft, { className: "w-5 h-5" }) }), _jsx("p", { className: "text-center text-muted-foreground py-12", children: "Sa\u00EDda n\u00E3o encontrada." })] }));
    }
    return (_jsxs("div", { className: "h-full min-h-0 overflow-y-auto space-y-6", children: [_jsxs("div", { className: "flex items-center justify-between", children: [_jsxs("div", { className: "flex items-center gap-4", children: [_jsx(Button, { variant: "ghost", size: "icon", onClick: () => navigate(basePath), children: _jsx(ArrowLeft, { className: "w-5 h-5" }) }), _jsxs("div", { children: [_jsxs("h1", { className: "text-2xl font-bold text-foreground", children: ["Sa\u00EDda ", saida.codigo || ""] }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: saida.cliente_nome || "—" })] })] }), _jsxs("div", { className: "flex items-center gap-4", children: [_jsxs(Button, { variant: "outline", onClick: () => gerarSaidaPDF(saida), className: "gap-2", children: [_jsx(FileDown, { className: "w-4 h-4" }), "PDF"] }), _jsxs("div", { className: "flex items-center gap-2 bg-card border border-border rounded-lg px-4 py-2", children: [_jsx(Switch, { checked: saida.enviado_ao_fiscal || false, onCheckedChange: handleFiscalToggle, disabled: updatingFiscal ||
                                            isSaidaCancelada(saida) ||
                                            (!saida.enviado_ao_fiscal && (saida.itens || []).length === 0) }), _jsxs(Label, { className: "text-sm font-medium cursor-pointer", children: ["Valida\u00E7\u00E3o:", " ", _jsx("span", { className: saida.enviado_ao_fiscal ? "text-primary" : "text-muted-foreground", children: saida.enviado_ao_fiscal ? "Validado" : "Pendente" })] })] })] })] }), _jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm p-6", children: [_jsx("h2", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2 mb-4", children: "Dados da Solicita\u00E7\u00E3o" }), _jsxs("div", { className: "grid grid-cols-4 gap-4", children: [_jsx(InfoItem, { label: "C\u00F3digo", value: saida.codigo, highlight: "text-primary text-lg font-bold" }), _jsx(InfoItem, { label: "Cliente", value: saida.cliente_nome, highlight: "text-foreground text-lg font-bold" }), _jsx(InfoItem, { label: "Destino", value: saida.destino }), _jsx(InfoItem, { label: "Pedido Cliente", value: saida.pedido_cliente }), _jsx(InfoItem, { label: "Data da Solicita\u00E7\u00E3o", value: formatDate(saida.data_solicitacao) }), _jsx(InfoItem, { label: "Data Programada", value: formatDate(saida.data_programada) }), _jsx(InfoItem, { label: "Valida\u00E7\u00E3o", value: _jsx("span", { className: `inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${saida.enviado_ao_fiscal || saida.status === "enviado_fiscal"
                                        ? "bg-primary/10 text-primary"
                                        : "bg-amber-100 text-amber-700"}`, children: saida.enviado_ao_fiscal || saida.status === "enviado_fiscal"
                                        ? "Validado"
                                        : "Pendente" }) }), isSaidaCancelada(saida) ? (_jsx(InfoItem, { label: "Carregamento", value: _jsx("span", { className: "inline-flex px-2.5 py-1 rounded-full text-xs font-medium bg-red-50 text-red-700", children: "Cancelado" }) })) : null, _jsx(InfoItem, { label: "Quantidade Total", value: `${formatMass(saida.quantidade_total, { empty: EMPTY })} kg`, highlight: "text-green-600 font-bold" }), _jsx(InfoItem, { label: "Usu\u00E1rio Criador", value: saida.usuario_criador }), _jsx(InfoItem, { label: "Usu\u00E1rio Respons\u00E1vel", value: saida.usuario_responsavel }), saida.enviado_ao_fiscal && (_jsxs(_Fragment, { children: [_jsx(InfoItem, { label: "Valida\u00E7\u00E3o \u2014 Usu\u00E1rio", value: saida.enviado_fiscal_usuario }), _jsx(InfoItem, { label: "Valida\u00E7\u00E3o \u2014 Data", value: formatDateTime(saida.enviado_fiscal_data) })] }))] }), saida.observacoes && (_jsxs("div", { className: "mt-4 pt-4 border-t border-border", children: [_jsx("p", { className: "text-xs text-muted-foreground mb-1", children: "Observa\u00E7\u00F5es" }), _jsx("p", { className: "text-sm text-foreground whitespace-pre-wrap", children: saida.observacoes })] })), isSaidaCancelada(saida) ? (_jsxs("div", { className: "mt-4 pt-4 border-t border-border space-y-3", children: [_jsx("p", { className: "text-xs font-semibold uppercase tracking-wide text-slate-600", children: "Cancelamento do carregamento" }), _jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-4", children: [_jsx(InfoItem, { label: "Cancelado por", value: saida.cancelamento_usuario || EMPTY }), _jsx(InfoItem, { label: "Data e hor\u00E1rio", value: formatDateTime(saida.cancelamento_data) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground mb-1", children: "Justificativa" }), _jsx("p", { className: "text-sm text-foreground whitespace-pre-wrap", children: saida.cancelamento_justificativa || EMPTY })] })] })) : null] }), hasWmsNok ? (_jsxs("div", { className: "rounded-xl border border-amber-200 bg-amber-50/60 dark:bg-amber-950/30 dark:border-amber-900 px-4 py-3 flex items-start gap-2", children: [_jsx(AlertTriangle, { className: "h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5", "aria-hidden": true }), _jsx("p", { className: "text-xs text-amber-800 dark:text-amber-200", children: wmsAlertMessage })] })) : null, _jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm overflow-hidden", children: [_jsx("div", { className: "px-6 py-4 border-b border-border", children: _jsxs("h2", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2", children: ["Produtos da Sa\u00EDda (", (saida.itens || []).length, ")"] }) }), _jsx("div", { className: "overflow-auto", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase", children: [_jsx("th", { className: "px-4 py-3 font-medium", children: "Item" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Tipo" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Produto" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Quantidade" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Peso L\u00EDquido" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Qtd. Embalagens" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Tanque" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Volume (L)" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Peso Bruto" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Lote" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Estoque Antes" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Estoque Depois" })] }) }), _jsx("tbody", { children: (saida.itens || []).length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 12, className: "px-4 py-8 text-center text-muted-foreground", children: "Nenhum produto nesta sa\u00EDda." }) })) : (saida.itens.map((item, i) => {
                                        const wmsNokOriginsItem = listSaidaItemWmsNokOrigins(item, wmsCtx);
                                        const wmsNok = wmsNokOriginsItem.length > 0;
                                        const wmsItemAlert = formatWmsNokAlertMessage(wmsNokOriginsItem);
                                        const vasilhame = resolveVasilhameDaSaida(item, vasilhames);
                                        return (_jsxs("tr", { className: `border-b border-border last:border-0 transition-colors ${wmsNok
                                                ? "bg-amber-50/40 dark:bg-amber-950/20 hover:bg-amber-50/60 dark:hover:bg-amber-950/30"
                                                : `hover:bg-muted/40 ${i % 2 === 1 ? "bg-muted/40/30" : ""}`}`, children: [_jsx("td", { className: "px-4 py-3 font-medium text-primary whitespace-nowrap", children: String(i + 1).padStart(2, "0") }), _jsx("td", { className: "px-4 py-3", children: _jsxs("div", { className: "flex flex-col gap-1", children: [_jsx("span", { className: `inline-flex w-fit px-2.5 py-1 rounded-full text-xs font-medium ${item.tipo === TIPO_EMBALADO
                                                                    ? "bg-orange-100 text-orange-800"
                                                                    : item.tipo === TIPO_IND_VASILHAME
                                                                        ? "bg-violet-100 text-violet-800"
                                                                        : item.tipo === TIPO_IND_RETORNO_MP
                                                                            ? "bg-yellow-100 text-yellow-800"
                                                                            : "bg-primary/10 text-primary"}`, children: tipoItemLabel(item) }), _jsx("span", { className: "text-[11px] text-muted-foreground", children: origemLabel(resolveItemOrigem(item)) })] }) }), _jsx("td", { className: "px-4 py-3 text-foreground", children: _jsxs("span", { className: "inline-flex items-center gap-1.5", children: [_jsx("span", { children: isTanqueVazioItem(item)
                                                                    ? descricaoCarregamentoGenerico(item) ||
                                                                        "Carregamento genérico"
                                                                    : item.produto_nome || "—" }), wmsNok ? (_jsx(AlertTriangle, { className: "h-3.5 w-3.5 text-amber-600 shrink-0", title: wmsItemAlert, "aria-label": wmsItemAlert })) : null] }) }), _jsx("td", { className: "px-4 py-3 font-medium text-foreground", children: isTanqueVazioItem(item)
                                                        ? "—"
                                                        : item.tipo === TIPO_CONVENCIONAL ||
                                                            item.tipo === TIPO_IND_VASILHAME
                                                            ? `${formatVolume(item.volume_solicitado, { empty: EMPTY })} L`
                                                            : formatQtdComUnidade(item.quantidade_solicitada, item.unidade, {
                                                                empty: EMPTY,
                                                            }) }), _jsx("td", { className: "px-4 py-3 text-muted-foreground", children: isTanqueVazioItem(item)
                                                        ? "—"
                                                        : item.tipo === TIPO_EMBALADO
                                                            ? formatMass(item.peso_liquido_embalagem, { empty: EMPTY })
                                                            : formatMass(item.peso_liquido, { empty: EMPTY }) }), _jsx("td", { className: "px-4 py-3 text-muted-foreground", children: item.tipo === TIPO_EMBALADO || item.tipo === TIPO_IND_VASILHAME
                                                        ? formatNum(item.quantidade_embalagens, 1, { empty: EMPTY })
                                                        : "—" }), _jsx("td", { className: "px-4 py-3 text-muted-foreground", children: isTanqueVazioItem(item)
                                                        ? "—"
                                                        : item.tipo === TIPO_CONVENCIONAL ||
                                                            item.tipo === TIPO_IND_VASILHAME
                                                            ? item.vasilhame_placa || "—"
                                                            : "—" }), _jsx("td", { className: "px-4 py-3 text-muted-foreground", children: isTanqueVazioItem(item)
                                                        ? "—"
                                                        : item.tipo === TIPO_CONVENCIONAL ||
                                                            item.tipo === TIPO_IND_VASILHAME
                                                            ? formatVolume(item.volume_solicitado, { empty: EMPTY })
                                                            : "—" }), _jsx("td", { className: "px-4 py-3 text-muted-foreground", children: isTanqueVazioItem(item)
                                                        ? "—"
                                                        : item.tipo === TIPO_CONVENCIONAL ||
                                                            item.tipo === TIPO_IND_VASILHAME
                                                            ? formatMass(item.peso_bruto, { empty: EMPTY })
                                                            : "—" }), _jsx("td", { className: "px-4 py-3 text-muted-foreground", children: formatSaidaItemLote(item, {
                                                        vasilhame,
                                                        preferVasilhame: true,
                                                    }) }), _jsx("td", { className: "px-4 py-3 text-muted-foreground", children: isTanqueVazioItem(item)
                                                        ? "—"
                                                        : item.tipo === TIPO_EMBALADO || item.tipo === TIPO_IND_RETORNO_MP
                                                            ? formatQtdComUnidade(item.estoque_atual, item.unidade, {
                                                                empty: EMPTY,
                                                            })
                                                            : `${formatVolume(item.volume_disponivel, { empty: EMPTY })} L` }), _jsx("td", { className: "px-4 py-3 font-medium text-green-600", children: isTanqueVazioItem(item)
                                                        ? "—"
                                                        : item.tipo === TIPO_EMBALADO || item.tipo === TIPO_IND_RETORNO_MP
                                                            ? formatQtdComUnidade(item.estoque_final, item.unidade, {
                                                                empty: EMPTY,
                                                            })
                                                            : `${formatVolume(item.saldo_final, { empty: EMPTY })} L` })] }, i));
                                    })) })] }) })] })] }));
}
