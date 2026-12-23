import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { AlertCircle, CheckCircle, FileText, History, Lock, Package, Scale, Truck, Warehouse, } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { formatMass, formatVolume, formatCurrency, formatDensidade, formatQuantidade, } from "@transbordo/lib/format";
import { toast } from "@shared/components/ui/use-toast";
import { listSaidasHistoricoForEstoque, listHistoricoTransbordosEncadeados, listDestinosFifoForEstoque, quantidadesDestinoParaExibicao, getEstoqueQuantidade, valorNaUnidadeEntrada, getEstoqueNotaFiscal, getEstoqueNotaFiscalTroca, computeEstoqueSaldo, createEstoqueSaldoContext, } from "@transbordo/lib/estoqueSaldo";
import { resolveTipoRecebimentoEstoque, getTipoRecebimentoLabel, getTipoRecebimentoBadgeClass, } from "@transbordo/lib/tipoRecebimento";
import { formatEstoqueCodigo } from "@transbordo/lib/estoqueCodigo";
import LotBlockedIndicator from "@shared/components/estoque/LotBlockedIndicator";
import LotBlockHistorySection from "@shared/components/estoque/LotBlockHistorySection";
const formatDate = (d) => {
    if (!d)
        return "—";
    const raw = String(d);
    const date = raw.includes("T")
        ? new Date(raw)
        : new Date(`${raw.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(date.getTime()))
        return raw;
    return date.toLocaleDateString("pt-BR");
};
function SectionCard({ icon: Icon, title, children, action = null, description = null }) {
    return (_jsxs("section", { className: "rounded-xl border border-border/80 bg-card shadow-sm overflow-hidden", children: [_jsxs("div", { className: "flex items-center justify-between gap-3 border-b border-border/60 bg-muted/40 px-4 py-2.5", children: [_jsxs("div", { className: "flex items-center gap-2 min-w-0", children: [Icon ? (_jsx("span", { className: "inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary shrink-0", children: _jsx(Icon, { className: "h-3.5 w-3.5" }) })) : null, _jsxs("div", { className: "min-w-0", children: [_jsx("h3", { className: "text-sm font-semibold text-foreground truncate", children: title }), description ? (_jsx("p", { className: "text-xs text-muted-foreground mt-0.5 leading-snug", children: description })) : null] })] }), action ? (_jsx("div", { className: "flex items-center gap-1.5 shrink-0", children: action })) : null] }), _jsx("div", { className: "p-4", children: children })] }));
}
function InfoField({ label, value, mono = false, highlight = null }) {
    const display = value === null || value === undefined || value === "" ? "—" : value;
    return (_jsxs("div", { className: "space-y-1", children: [_jsx("div", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground", children: label }), _jsx("div", { className: `text-sm break-words ${highlight ||
                    (mono
                        ? "font-semibold tabular-nums text-foreground"
                        : "font-medium text-foreground")}`, children: display })] }));
}
function EmptyRow({ colSpan, message }) {
    return (_jsx("tr", { children: _jsx("td", { colSpan: colSpan, className: "px-3 py-3 text-center text-sm text-muted-foreground", children: message }) }));
}
const thClass = "px-2.5 py-1.5 text-left text-[11px] font-medium text-muted-foreground uppercase bg-muted/40";
const thRightClass = `${thClass} text-right`;
const tdClass = "px-2.5 py-1.5 text-sm text-foreground/80 border-t border-border";
const tdRightClass = `${tdClass} text-right tabular-nums`;
const placaBarrilKey = (placa, barril) => `${String(placa || "").trim().toUpperCase()}||${String(barril || "")
    .trim()
    .toUpperCase()}`;
function isDestinoTanka(row) {
    const tipo = String(row?.tipo || row?.rawDestino?.tipo_embalagem || "")
        .trim()
        .toLowerCase();
    if (tipo === "tanka" || tipo === "tankagem")
        return true;
    const d = row?.rawDestino;
    if (d?.tanka_codigo && !d?.placa && !d?.barril)
        return true;
    return false;
}
function formatSaidaLabel(saida) {
    if (!saida?.codigo)
        return "—";
    const data = formatDate(saida.data);
    return data && data !== "—" ? `${saida.codigo} - ${data}` : saida.codigo;
}
/**
 * Vincula a saída do vasilhame/embalado ao destino do OP.
 * Destinos em tanka não possuem saída fiscal nesta visão.
 */
function resolveSaidaParaDestino(row, saidasHistorico = []) {
    if (!row || isDestinoTanka(row)) {
        return { saida: null, label: "—", quantidade: null, unidade: "" };
    }
    const dest = row.rawDestino || {};
    const destKey = placaBarrilKey(dest.placa || dest.tanka_codigo, dest.barril);
    const tipo = String(row.tipo || "").trim().toLowerCase();
    if (destKey !== "||") {
        const byPlaca = saidasHistorico.find((s) => s.tipo === "convencional" &&
            placaBarrilKey(s.placa, s.barril) === destKey);
        if (byPlaca) {
            return {
                saida: byPlaca,
                label: formatSaidaLabel(byPlaca),
                quantidade: byPlaca.quantidade,
                unidade: byPlaca.unidade || "",
            };
        }
    }
    if (dest.vasilhame_existente_id) {
        const byId = saidasHistorico.find((s) => s.tipo === "convencional" &&
            s.vasilhame_id &&
            String(s.vasilhame_id) === String(dest.vasilhame_existente_id));
        if (byId) {
            return {
                saida: byId,
                label: formatSaidaLabel(byId),
                quantidade: byId.quantidade,
                unidade: byId.unidade || "",
            };
        }
    }
    // Embalados / tipos de embalagem (não vasilhame/tanka)
    if (tipo !== "vasilhame" && tipo !== "tanka" && tipo !== "tankagem") {
        const embalado = saidasHistorico.find((s) => s.tipo === "embalado");
        if (embalado) {
            return {
                saida: embalado,
                label: formatSaidaLabel(embalado),
                quantidade: embalado.quantidade,
                unidade: embalado.unidade || "",
            };
        }
    }
    return { saida: null, label: "—", quantidade: null, unidade: "" };
}
function enrichComSaida(rows, saidasHistorico) {
    return (rows || []).map((row) => {
        const info = resolveSaidaParaDestino(row, saidasHistorico);
        return {
            ...row,
            saidaLabel: info.label,
            saidaQuantidade: info.quantidade,
            saidaUnidade: info.unidade,
        };
    });
}
function StatusPill({ status }) {
    if (!status)
        return _jsx("span", { className: "text-muted-foreground", children: "\u2014" });
    const expedido = status === "Expedido";
    return (_jsx("span", { className: `inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${expedido
            ? "bg-red-50 text-red-700 border-red-200"
            : "bg-emerald-50 text-emerald-700 border-emerald-200"}`, children: status }));
}
function MargemBadge({ margem }) {
    if (!margem || (margem !== "dentro" && margem !== "fora")) {
        return _jsx("span", { className: "text-sm text-muted-foreground", children: "\u2014" });
    }
    const dentro = margem === "dentro";
    return (_jsxs("span", { className: `inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${dentro
            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
            : "bg-red-50 text-red-700 border-red-200"}`, children: [dentro ? (_jsx(CheckCircle, { className: "w-3 h-3" })) : (_jsx(AlertCircle, { className: "w-3 h-3" })), dentro ? "Dentro da margem" : "Fora da margem"] }));
}
export default function EstoqueViewDialog({ open, onClose, item, displayId, estoqueCodigo, transbordos = [], saidas = [], vasilhames = [], 
/** Lista completa da grade — necessária p/ FIFO entre irmãs do mesmo lote. */
estoques = [], ajustes = [], isAdmin = false, }) {
    if (!item)
        return null;
    const ajustesDoItem = isAdmin
        ? (ajustes || []).filter((a) => String(a.estoque_id || "") === String(item.id || ""))
        : [];
    const unidade = item.unidade_medida || "kg";
    const idEstoque = estoqueCodigo || formatEstoqueCodigo(item.codigo_estoque);
    const tipoRecebimento = resolveTipoRecebimentoEstoque(item);
    const notaTroca = getEstoqueNotaFiscalTroca(item);
    const origemLabel = item.origem === "industrializacao" || item.origem === "MATERIA_PRIMA"
        ? "Matéria-prima"
        : "Armazenagem";
    const resolveVasilhameStatus = (destino, transbordoCodigo) => {
        const key = placaBarrilKey(destino.placa || destino.tanka_codigo, destino.barril);
        if (key === "||")
            return null;
        const matches = (vasilhames || []).filter((v) => {
            const vKey = placaBarrilKey(v.placa, v.barril);
            if (vKey !== key)
                return false;
            if (transbordoCodigo && (v.numero_op || v.codigo)) {
                return true;
            }
            return true;
        });
        if (matches.length === 0)
            return null;
        const byOp = matches.find((v) => transbordoCodigo &&
            (v.numero_op === transbordoCodigo ||
                v.codigo === transbordoCodigo ||
                (v.composicao || []).some((c) => c.transbordo_codigo === transbordoCodigo)));
        const chosen = byOp || matches[0];
        return chosen.status || "No Pátio";
    };
    const apresentarDestino = (row) => {
        const ex = quantidadesDestinoParaExibicao(item, row);
        return {
            ...row,
            volume: ex.volumeL > 0 ? ex.volumeL : null,
            pesoLiq: ex.pesoKg,
        };
    };
    const estoqueInicial = valorNaUnidadeEntrada(item, getEstoqueQuantidade(item));
    // Contexto completo (todas as entradas): FIFO tanka entre irmãs do mesmo
    // lote (METANOL E707/E718) — sem isso o histórico soma o envase inteiro.
    const estoquesCtx = Array.isArray(estoques) && estoques.length > 0
        ? estoques
        : item
            ? [item]
            : [];
    const saldoCtx = createEstoqueSaldoContext(transbordos, saidas, vasilhames, ajustes, estoquesCtx);
    const saidasHistorico = listSaidasHistoricoForEstoque(item, saidas, vasilhames, transbordos);
    const destinosList = enrichComSaida(listDestinosFifoForEstoque(item, transbordos, saldoCtx).map((row) => ({
        ...apresentarDestino(row),
        status: resolveVasilhameStatus(row.rawDestino, row.codigo),
    })), saidasHistorico);
    const historicoTransbordos = enrichComSaida(listHistoricoTransbordosEncadeados(item, transbordos, vasilhames, saldoCtx).map((row) => ({
        ...apresentarDestino(row),
        status: resolveVasilhameStatus(row.rawDestino, row.codigo),
    })), saidasHistorico);
    const totalVolumeDestinos = destinosList.reduce((sum, d) => sum + (Number(d.volume) || 0), 0);
    const totalMassaDestinos = destinosList.reduce((sum, d) => sum + (Number(d.pesoLiq) || 0), 0);
    const totalVolumeHistorico = historicoTransbordos.reduce((sum, d) => sum + (Number(d.volume) || 0), 0);
    const totalMassaHistorico = historicoTransbordos.reduce((sum, d) => sum + (Number(d.pesoLiq) || 0), 0);
    const saldoCalculado = valorNaUnidadeEntrada(item, computeEstoqueSaldo(item, transbordos, saidas, vasilhames, saldoCtx));
    const custoTotal = (Number(saldoCalculado) || 0) * (Number(item.preco_unitario) || 0);
    const isEmbalado = tipoRecebimento === "embalado";
    const hasTransbordoMovimento = destinosList.length > 0 || historicoTransbordos.length > 0;
    /** Embalado sem OP: mostra saídas diretas em vez de destinos/histórico de transbordo. */
    const showSaidasEmbalado = isEmbalado && !hasTransbordoMovimento;
    const saidasEmbaladoList = showSaidasEmbalado
        ? saidasHistorico.filter((s) => String(s.tipo || "").toLowerCase() === "embalado")
        : [];
    const totalQtdSaidasEmbalado = saidasEmbaladoList.reduce((sum, s) => sum + (Number(s.quantidade) || 0), 0);
    const DESTINOS_COLS = 9;
    const HISTORICO_COLS = 10;
    const SAIDAS_COLS = 7;
    const handleRelatorio = async () => {
        try {
            const { generateRelatorioEstoquePDF } = await import("@transbordo/lib/pdfEstoque");
            generateRelatorioEstoquePDF({
                item,
                displayId,
                estoqueCodigo: idEstoque,
                destinosList,
                historicoTransbordos,
            });
        }
        catch (err) {
            toast({
                title: "Erro ao gerar relatório",
                description: err?.message || "Tente novamente.",
                variant: "destructive",
            });
        }
    };
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && onClose(), children: _jsxs(DialogContent, { className: "max-w-5xl max-h-[92vh] overflow-hidden flex flex-col gap-0 p-0", children: [_jsxs(DialogHeader, { className: "shrink-0 border-b border-border px-5 py-4 text-left space-y-1", children: [_jsxs(DialogTitle, { className: "flex items-center gap-3 flex-wrap text-base", children: [_jsx("span", { children: "Detalhe do Estoque" }), _jsx("span", { className: `inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getTipoRecebimentoBadgeClass(tipoRecebimento)}`, children: getTipoRecebimentoLabel(tipoRecebimento) }), _jsx("span", { className: "inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-slate-50 text-slate-700 border-slate-200", children: origemLabel })] }), _jsxs("p", { className: "text-sm text-muted-foreground", children: [[item.produto_codigo, item.produto_nome].filter(Boolean).join(" — ") ||
                                    "—", item.cliente_nome ? ` · ${item.cliente_nome}` : ""] })] }), _jsxs("div", { className: "min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4", children: [_jsx(SectionCard, { icon: Package, title: "Identifica\u00E7\u00E3o", children: _jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-4 gap-4", children: [_jsx(InfoField, { label: "ID", value: idEstoque, mono: true, highlight: "text-primary text-base font-bold tabular-nums" }), _jsx(InfoField, { label: "Entrada", value: displayId || item.entrada_codigo || "—", mono: true }), _jsx(InfoField, { label: "C\u00F3digo", value: item.produto_codigo, mono: true }), _jsx(InfoField, { label: "Lote", value: _jsxs("span", { className: "inline-flex items-center gap-1.5 font-mono", children: [item.lote || "—", item.bloqueado ? _jsx(LotBlockedIndicator, {}) : null] }) })] }) }), _jsx(SectionCard, { icon: Package, title: "Dados do produto", children: _jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4", children: [_jsx(InfoField, { label: "Produto", value: item.produto_nome }), _jsx(InfoField, { label: "Cliente", value: item.cliente_nome }), _jsxs("div", { className: "space-y-1", children: [_jsx("div", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground", children: "Tipo" }), _jsx("span", { className: `inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getTipoRecebimentoBadgeClass(tipoRecebimento)}`, children: getTipoRecebimentoLabel(tipoRecebimento) })] }), _jsx(InfoField, { label: "Origem", value: origemLabel }), _jsx(InfoField, { label: "Recebimento", value: formatDate(item.created_at || item.created_date) })] }) }), _jsx(SectionCard, { icon: FileText, title: "Recebimento / Fiscal", children: _jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4", children: [_jsx(InfoField, { label: "Nota Fiscal", value: getEstoqueNotaFiscal(item) || "—" }), _jsx(InfoField, { label: "Troca Fiscal", value: notaTroca || "—", highlight: notaTroca
                                            ? "text-sm font-semibold text-amber-700"
                                            : undefined }), _jsx(InfoField, { label: "Densidade", value: formatDensidade(item.densidade), mono: true }), _jsx(InfoField, { label: "Fabrica\u00E7\u00E3o", value: formatDate(item.data_fabricacao) }), _jsx(InfoField, { label: "Validade", value: item.validade_indeterminada
                                            ? "Indeterminado"
                                            : formatDate(item.data_validade) })] }) }), _jsx(SectionCard, { icon: Warehouse, title: "Estoque", children: _jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4", children: [_jsx(InfoField, { label: `Quantidade (${unidade})`, value: formatQuantidade(estoqueInicial, { empty: "—" }), mono: true }), _jsx(InfoField, { label: `Saldo atual (${unidade})`, value: formatQuantidade(saldoCalculado, { empty: "—" }), highlight: "text-sm font-bold tabular-nums text-primary" }), _jsx(InfoField, { label: "Unidade", value: unidade }), _jsx(InfoField, { label: "Pre\u00E7o unit\u00E1rio", value: formatCurrency(item.preco_unitario), mono: true }), _jsx(InfoField, { label: "Custo total", value: formatCurrency(custoTotal), highlight: "text-sm font-bold tabular-nums text-emerald-600" }), item.embalado ? (_jsxs(_Fragment, { children: [_jsx(InfoField, { label: "Peso l\u00EDquido", value: formatMass(item.peso_liquido, { empty: "—" }), mono: true }), _jsx(InfoField, { label: "Qtd. embalagens", value: item.quantidade_embalagens != null
                                                    ? String(item.quantidade_embalagens)
                                                    : "—", mono: true }), _jsx(InfoField, { label: "Local armazenagem", value: item.local_armazenagem || "—" }), _jsx(InfoField, { label: "Qtd. paletes", value: item.qtd_paletes != null && item.qtd_paletes !== ""
                                                    ? String(item.qtd_paletes)
                                                    : "—", mono: true })] })) : null] }) }), item.granel_pesagem ? (_jsx(SectionCard, { icon: Scale, title: "Pesagem granel", children: _jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4", children: [_jsx(InfoField, { label: "Ticket", value: item.granel_ticket }), _jsx(InfoField, { label: "Peso bruto (kg)", value: formatMass(item.granel_peso_bruto, { empty: "—" }), mono: true }), _jsx(InfoField, { label: "Peso l\u00EDquido (kg)", value: formatMass(item.granel_peso_liquido, { empty: "—" }), mono: true }), _jsxs("div", { className: "space-y-1", children: [_jsx("div", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground", children: "Margem" }), _jsx(MargemBadge, { margem: item.granel_margem })] })] }) })) : null, showSaidasEmbalado ? (_jsx(SectionCard, { icon: Truck, title: "Dados de sa\u00EDda", description: "Sa\u00EDdas deste lote embalado (sem movimento de transbordo).", action: saidasEmbaladoList.length > 0 ? (_jsx("span", { className: "rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold tabular-nums text-foreground/70", children: saidasEmbaladoList.length })) : null, children: _jsx("div", { className: "overflow-x-auto -mx-1", children: _jsxs("table", { className: "w-full text-sm border border-border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: thClass, children: "Sa\u00EDda" }), _jsx("th", { className: thClass, children: "Data" }), _jsx("th", { className: thClass, children: "Lote" }), _jsx("th", { className: thClass, children: "Tipo" }), _jsx("th", { className: thRightClass, children: "Quantidade" }), _jsx("th", { className: thClass, children: "Status" }), _jsx("th", { className: thClass, children: "Respons\u00E1vel" })] }) }), _jsx("tbody", { children: saidasEmbaladoList.length === 0 ? (_jsx(EmptyRow, { colSpan: SAIDAS_COLS, message: "Nenhuma sa\u00EDda registrada para este item embalado." })) : (_jsxs(_Fragment, { children: [saidasEmbaladoList.map((s) => (_jsxs("tr", { children: [_jsx("td", { className: `${tdClass} font-medium text-foreground`, children: s.codigo }), _jsx("td", { className: `${tdClass} text-muted-foreground whitespace-nowrap`, children: formatDate(s.data) }), _jsx("td", { className: `${tdClass} text-foreground/80`, children: s.lote || "—" }), _jsx("td", { className: tdClass, children: _jsx("span", { className: "inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-orange-200 text-orange-800 border-orange-300/60", children: "Embalado" }) }), _jsx("td", { className: `${tdRightClass} font-medium text-foreground`, children: `${formatQuantidade(s.quantidade, {
                                                                    empty: "—",
                                                                })} ${s.unidade || ""}`.trim() }), _jsx("td", { className: tdClass, children: _jsx("span", { className: `inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${s.status === "Validado"
                                                                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                                        : "bg-amber-50 text-amber-800 border-amber-200"}`, children: s.status }) }), _jsx("td", { className: `${tdClass} text-muted-foreground`, children: s.responsavel || "—" })] }, s.key))), _jsxs("tr", { className: "border-t-2 border-border bg-muted/40", children: [_jsx("td", { colSpan: 4, className: "px-2.5 py-1.5 font-bold text-foreground", children: "Total" }), _jsx("td", { className: "px-2.5 py-1.5 text-right font-bold text-primary tabular-nums", children: `${formatQuantidade(totalQtdSaidasEmbalado, {
                                                                    empty: "—",
                                                                })} ${unidade}`.trim() }), _jsx("td", { colSpan: 2, className: "px-2.5 py-1.5" })] })] })) })] }) }) })) : (_jsxs(_Fragment, { children: [_jsx(SectionCard, { icon: Warehouse, title: "Destinos (transbordo)", description: "Embalagens que receberam este lote pela aloca\u00E7\u00E3o FIFO do OP (volume da fra\u00E7\u00E3o deste estoque).", action: destinosList.length > 0 ? (_jsx("span", { className: "rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold tabular-nums text-foreground/70", children: destinosList.length })) : null, children: _jsx("div", { className: "overflow-x-auto -mx-1", children: _jsxs("table", { className: "w-full text-sm border border-border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: thClass, children: "Transbordo" }), _jsx("th", { className: thClass, children: "Data" }), _jsx("th", { className: thClass, children: "Destino" }), _jsx("th", { className: thClass, children: "Tipo" }), _jsx("th", { className: thClass, children: "Status" }), _jsx("th", { className: thClass, children: "Sa\u00EDda" }), _jsx("th", { className: thRightClass, children: "Volume (L)" }), _jsx("th", { className: thRightClass, children: "Qtd. Sa\u00EDda" }), _jsx("th", { className: thRightClass, children: "Peso L\u00EDq." })] }) }), _jsx("tbody", { children: destinosList.length === 0 ? (_jsx(EmptyRow, { colSpan: DESTINOS_COLS, message: "Nenhum transbordo registrado para este item." })) : (_jsxs(_Fragment, { children: [destinosList.map((d) => (_jsxs("tr", { children: [_jsx("td", { className: `${tdClass} font-medium text-foreground`, children: d.codigo }), _jsx("td", { className: `${tdClass} text-muted-foreground whitespace-nowrap`, children: formatDate(d.data) }), _jsx("td", { className: tdClass, children: d.destino }), _jsx("td", { className: `${tdClass} text-muted-foreground`, children: d.tipo }), _jsx("td", { className: tdClass, children: _jsx(StatusPill, { status: d.status }) }), _jsx("td", { className: `${tdClass} whitespace-nowrap`, children: d.saidaLabel }), _jsx("td", { className: tdRightClass, children: formatVolume(d.volume, { empty: "—" }) }), _jsx("td", { className: `${tdRightClass} whitespace-nowrap`, children: d.saidaQuantidade != null &&
                                                                            Number(d.saidaQuantidade) > 0
                                                                            ? `${formatQuantidade(d.saidaQuantidade, {
                                                                                empty: "—",
                                                                            })} ${d.saidaUnidade || ""}`.trim()
                                                                            : "—" }), _jsx("td", { className: tdRightClass, children: formatMass(d.pesoLiq, { empty: "—" }) })] }, d.key))), _jsxs("tr", { className: "border-t-2 border-border bg-muted/40", children: [_jsx("td", { colSpan: 6, className: "px-2.5 py-1.5 font-bold text-foreground", children: "Total" }), _jsx("td", { className: "px-2.5 py-1.5 text-right font-bold text-primary tabular-nums", children: formatVolume(totalVolumeDestinos, { empty: "—" }) }), _jsx("td", { className: "px-2.5 py-1.5" }), _jsx("td", { className: "px-2.5 py-1.5 text-right font-bold text-emerald-600 tabular-nums", children: formatMass(totalMassaDestinos, { empty: "—" }) })] })] })) })] }) }) }), _jsx(SectionCard, { icon: History, title: "Hist\u00F3rico de embalagens", description: "Transbordos posteriores \u2014 todas as embalagens pelas quais o produto passou ap\u00F3s o destino inicial.", action: historicoTransbordos.length > 0 ? (_jsx("span", { className: "rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold tabular-nums text-foreground/70", children: historicoTransbordos.length })) : null, children: _jsx("div", { className: "overflow-x-auto -mx-1", children: _jsxs("table", { className: "w-full text-sm border border-border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: thClass, children: "Transbordo" }), _jsx("th", { className: thClass, children: "Data" }), _jsx("th", { className: thClass, children: "Origem" }), _jsx("th", { className: thClass, children: "Destino" }), _jsx("th", { className: thClass, children: "Tipo" }), _jsx("th", { className: thClass, children: "Status" }), _jsx("th", { className: thClass, children: "Sa\u00EDda" }), _jsx("th", { className: thRightClass, children: "Volume (L)" }), _jsx("th", { className: thRightClass, children: "Qtd. Sa\u00EDda" }), _jsx("th", { className: thRightClass, children: "Peso L\u00EDq." })] }) }), _jsx("tbody", { children: historicoTransbordos.length === 0 ? (_jsx(EmptyRow, { colSpan: HISTORICO_COLS, message: "Nenhum re-transbordo registrado ap\u00F3s o destino inicial." })) : (_jsxs(_Fragment, { children: [historicoTransbordos.map((d) => (_jsxs("tr", { children: [_jsx("td", { className: `${tdClass} font-medium text-foreground`, children: d.codigo }), _jsx("td", { className: `${tdClass} text-muted-foreground whitespace-nowrap`, children: formatDate(d.data) }), _jsx("td", { className: `${tdClass} text-muted-foreground`, children: d.origem }), _jsx("td", { className: tdClass, children: d.destino }), _jsx("td", { className: `${tdClass} text-muted-foreground`, children: d.tipo }), _jsx("td", { className: tdClass, children: _jsx(StatusPill, { status: d.status }) }), _jsx("td", { className: `${tdClass} whitespace-nowrap`, children: d.saidaLabel }), _jsx("td", { className: tdRightClass, children: formatVolume(d.volume, { empty: "—" }) }), _jsx("td", { className: `${tdRightClass} whitespace-nowrap`, children: d.saidaQuantidade != null &&
                                                                            Number(d.saidaQuantidade) > 0
                                                                            ? `${formatQuantidade(d.saidaQuantidade, {
                                                                                empty: "—",
                                                                            })} ${d.saidaUnidade || ""}`.trim()
                                                                            : "—" }), _jsx("td", { className: tdRightClass, children: formatMass(d.pesoLiq, { empty: "—" }) })] }, d.key))), _jsxs("tr", { className: "border-t-2 border-border bg-muted/40", children: [_jsx("td", { colSpan: 7, className: "px-2.5 py-1.5 font-bold text-foreground", children: "Total" }), _jsx("td", { className: "px-2.5 py-1.5 text-right font-bold text-primary tabular-nums", children: formatVolume(totalVolumeHistorico, {
                                                                            empty: "—",
                                                                        }) }), _jsx("td", { className: "px-2.5 py-1.5" }), _jsx("td", { className: "px-2.5 py-1.5 text-right font-bold text-emerald-600 tabular-nums", children: formatMass(totalMassaHistorico, { empty: "—" }) })] })] })) })] }) }) })] })), isAdmin ? (_jsx(SectionCard, { icon: History, title: "Ajustes manuais", description: "Movimenta\u00E7\u00F5es de ajuste de saldo (Administrador).", action: ajustesDoItem.length > 0 ? (_jsx("span", { className: "rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold tabular-nums text-foreground/70", children: ajustesDoItem.length })) : null, children: _jsx("div", { className: "overflow-x-auto -mx-1", children: _jsxs("table", { className: "w-full text-sm border border-border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: thClass, children: "Data/Hora" }), _jsx("th", { className: thClass, children: "Local" }), _jsx("th", { className: thClass, children: "Tipo" }), _jsx("th", { className: thRightClass, children: "Quantidade" }), _jsx("th", { className: thRightClass, children: "Anterior" }), _jsx("th", { className: thRightClass, children: "Posterior" }), _jsx("th", { className: thClass, children: "Usu\u00E1rio" }), _jsx("th", { className: thClass, children: "Justificativa" })] }) }), _jsx("tbody", { children: ajustesDoItem.length === 0 ? (_jsx(EmptyRow, { colSpan: 8, message: "Nenhum ajuste manual registrado para este item." })) : (ajustesDoItem.map((a) => {
                                                const isUp = a.tipo_ajuste === "aumentar";
                                                const localLabel = a.tipo_local === "embalado"
                                                    ? "Embalado"
                                                    : a.tipo_local === "tanque"
                                                        ? "Tanque"
                                                        : a.tipo_local === "tanka"
                                                            ? "Tanka"
                                                            : a.tipo_local || "—";
                                                return (_jsxs("tr", { children: [_jsx("td", { className: `${tdClass} whitespace-nowrap text-muted-foreground`, children: a.created_at
                                                                ? new Date(a.created_at).toLocaleString("pt-BR")
                                                                : "—" }), _jsxs("td", { className: tdClass, children: [localLabel, a.vasilhame_placa
                                                                    ? ` · ${a.vasilhame_placa}`
                                                                    : a.tanka_codigo
                                                                        ? ` · ${a.tanka_codigo}`
                                                                        : ""] }), _jsx("td", { className: tdClass, children: _jsx("span", { className: `inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${isUp
                                                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                                    : "bg-red-50 text-red-700 border-red-200"}`, children: isUp ? "Entrada (+)" : "Saída (−)" }) }), _jsx("td", { className: `${tdRightClass} font-medium`, children: `${isUp ? "+" : "−"}${formatQuantidade(a.quantidade, {
                                                                empty: "—",
                                                            })} ${a.unidade_medida || unidade}`.trim() }), _jsx("td", { className: tdRightClass, children: formatQuantidade(a.saldo_anterior, { empty: "—" }) }), _jsx("td", { className: tdRightClass, children: formatQuantidade(a.saldo_posterior, { empty: "—" }) }), _jsx("td", { className: `${tdClass} text-muted-foreground`, children: a.usuario_nome || "—" }), _jsx("td", { className: `${tdClass} text-muted-foreground max-w-[14rem]`, children: a.justificativa || "—" })] }, a.id));
                                            })) })] }) }) })) : null, _jsx(SectionCard, { icon: Lock, title: "Hist\u00F3rico de bloqueios e desbloqueios", description: "Ocorr\u00EAncias permanentes de bloqueio e libera\u00E7\u00E3o deste lote.", action: _jsx("span", { className: `inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${item.bloqueado
                                    ? "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800"
                                    : "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"}`, children: item.bloqueado ? "BLOQUEADO" : "DISPONÍVEL" }), children: _jsx(LotBlockHistorySection, { estoqueProdutosId: item.estoque_produtos_id, bloqueado: !!item.bloqueado, open: open, compact: true, hideHeader: true }) })] }), _jsxs("div", { className: "shrink-0 flex justify-end gap-2 border-t border-border px-5 py-3 bg-muted/20", children: [_jsxs(Button, { type: "button", variant: "default", className: "gap-2", onClick: handleRelatorio, children: [_jsx(FileText, { className: "w-4 h-4" }), "Relat\u00F3rio"] }), _jsx(Button, { type: "button", variant: "outline", onClick: onClose, children: "Fechar" })] })] }) }));
}
