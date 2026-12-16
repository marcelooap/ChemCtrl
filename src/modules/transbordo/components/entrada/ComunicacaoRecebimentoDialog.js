import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { Package, CheckCircle, AlertCircle, AlertTriangle, FileText, Loader2, } from "lucide-react";
import { formatNum } from "@transbordo/lib/format";
import { buildEntradaRecebimentoViewModel } from "@transbordo/lib/entradaRecebimentoViewData";
import OrgaoRegulamentadorBadge, { OrgaoControladoBanner, } from "@transbordo/components/cadastro/OrgaoRegulamentadorBadge";
export default function ComunicacaoRecebimentoDialog({ open, onClose, entrada, entradaId, produtos = [], transbordos = [], estoque = [], vasilhames = [], destinosInformados = [], controleLotes = [], }) {
    const [generatingPdf, setGeneratingPdf] = useState(false);
    const view = useMemo(() => entrada
        ? buildEntradaRecebimentoViewModel({
            entrada,
            entradaId,
            produtos,
            transbordos,
            estoque,
            vasilhames,
            destinosInformados,
            controleLotes,
        })
        : null, [
        entrada,
        entradaId,
        produtos,
        transbordos,
        estoque,
        vasilhames,
        destinosInformados,
        controleLotes,
    ]);
    const thClass = "px-2.5 py-1 text-left text-[10px] font-semibold text-muted-foreground uppercase tracking-wide border-b border-border bg-muted/50 whitespace-nowrap";
    const tdClass = "px-2.5 py-1 text-xs text-foreground/90 border-b border-border whitespace-nowrap";
    const handleOpenChange = (v) => {
        if (!v) {
            onClose();
        }
    };
    const handlePdf = async () => {
        setGeneratingPdf(true);
        try {
            const { downloadEntradaRecebimentoPdf } = await import("@transbordo/lib/pdfEntradaRecebimento");
            await downloadEntradaRecebimentoPdf({
                entrada,
                entradaId,
                produtos,
                transbordos,
                estoque,
                vasilhames,
                destinosInformados,
                controleLotes,
            });
        }
        catch (err) {
            window.alert(err?.message || "Não foi possível gerar o PDF.");
        }
        finally {
            setGeneratingPdf(false);
        }
    };
    if (!open || !entrada || !view)
        return null;
    const pesagem = view.pesagem;
    const dadosDiferencaPesagem = pesagem?.dadosDiferencaPesagem;
    return (_jsx(Dialog, { open: open, onOpenChange: handleOpenChange, children: _jsxs(DialogContent, { className: "max-w-5xl w-[95vw] max-h-[95vh] overflow-hidden flex flex-col gap-0 p-0", children: [_jsx(DialogHeader, { className: "px-5 pt-4 pb-2 flex-shrink-0", children: _jsxs(DialogTitle, { className: "flex items-center gap-2 text-base", children: [_jsx(Package, { className: "w-4 h-4 text-muted-foreground" }), _jsxs("span", { className: "text-primary", children: ["Recebimento ", view.entradaId] })] }) }), _jsxs("div", { className: "flex-1 min-h-0 px-5 pb-3 space-y-2.5 bg-card overflow-y-auto", children: [_jsxs("div", { className: "grid grid-cols-2 gap-4 rounded-md border border-border bg-muted/30 px-3 py-2", children: [_jsxs("div", { children: [_jsx("p", { className: "text-[10px] text-muted-foreground uppercase tracking-wide", children: "ID de Entrada" }), _jsx("p", { className: "text-sm font-semibold text-foreground", children: view.entradaId })] }), _jsxs("div", { children: [_jsx("p", { className: "text-[10px] text-muted-foreground uppercase tracking-wide", children: "Data de Entrada" }), _jsx("p", { className: "text-sm font-semibold text-foreground", children: view.dataEntrada })] })] }), view.controle.banner ? (_jsx(OrgaoControladoBanner, { orgao: view.controle.banner.orgao, label: view.controle.banner.label })) : null, _jsx(CompactSection, { title: "Produtos Recebidos", children: _jsxs("table", { className: "w-full border border-border rounded overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: thClass, children: "C\u00F3d" }), _jsx("th", { className: thClass, children: "Produto" }), _jsx("th", { className: thClass, children: "Nota Fiscal" }), _jsx("th", { className: `${thClass} text-right`, children: "Qtde Nota" }), _jsx("th", { className: thClass, children: "Unidade" }), _jsx("th", { className: thClass, children: "Lote" }), view.controle.mostrarPorProduto ? (_jsx("th", { className: thClass, children: "\u00D3rg\u00E3o" })) : null] }) }), _jsx("tbody", { children: view.produtosRows.map((r, i) => (_jsxs("tr", { className: r.controle.controlado && view.controle.mostrarPorProduto
                                                ? "bg-amber-50/60"
                                                : undefined, children: [_jsx("td", { className: tdClass, children: r.codigo }), _jsx("td", { className: `${tdClass} max-w-[220px] truncate`, title: r.produto, children: r.produto }), _jsx("td", { className: tdClass, children: r.notaFiscal }), _jsx("td", { className: `${tdClass} text-right tabular-nums`, children: r.quantidade }), _jsx("td", { className: tdClass, children: r.unidade }), _jsx("td", { className: tdClass, children: r.lote }), view.controle.mostrarPorProduto ? (_jsx("td", { className: tdClass, children: _jsx(OrgaoRegulamentadorBadge, { controlado: r.controle.controlado, orgao: r.controle.orgao, compact: true }) })) : null] }, i))) })] }) }), _jsx(CompactSection, { title: "Controle de Qualidade", children: _jsxs("table", { className: "w-full border border-border rounded overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: thClass, children: "Lote" }), _jsx("th", { className: thClass, children: "Fabrica\u00E7\u00E3o" }), _jsx("th", { className: thClass, children: "Validade" }), _jsx("th", { className: thClass, children: "Dias p/ Vencer" }), _jsx("th", { className: thClass, children: "Densidade" })] }) }), _jsx("tbody", { children: view.qualidadeRows.map((r, i) => (_jsxs("tr", { children: [_jsx("td", { className: tdClass, children: r.lote }), _jsx("td", { className: tdClass, children: r.fabricacao }), _jsx("td", { className: tdClass, children: r.validade }), _jsx("td", { className: `${tdClass} tabular-nums`, children: r.diasParaVencer }), _jsx("td", { className: `${tdClass} tabular-nums`, children: r.densidade })] }, i))) })] }) }), view.embalados && (_jsx(CompactSection, { title: "Embalagens Recebidas", children: _jsxs("table", { className: "w-full border border-border rounded overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: thClass, children: "Lote" }), _jsx("th", { className: thClass, children: "Tipo de Embalagem" }), _jsx("th", { className: `${thClass} text-right`, children: "Qtd. Embalagens" }), _jsx("th", { className: `${thClass} text-right`, children: "Peso L\u00EDq. / Emb." }), _jsx("th", { className: thClass, children: "Local Armazenagem" }), _jsx("th", { className: `${thClass} text-right`, children: "Qtd. Paletes" })] }) }), _jsxs("tbody", { children: [view.embalados.rows.map((r, i) => (_jsxs("tr", { children: [_jsx("td", { className: tdClass, children: r.lote }), _jsx("td", { className: tdClass, children: r.tipoEmbalagem }), _jsx("td", { className: `${tdClass} text-right tabular-nums`, children: r.quantidadeEmbalagens }), _jsx("td", { className: `${tdClass} text-right tabular-nums`, children: r.pesoLiquido }), _jsx("td", { className: tdClass, children: r.localArmazenagem }), _jsx("td", { className: `${tdClass} text-right tabular-nums`, children: r.qtdPaletes })] }, i))), view.embalados.rows.length > 1 ? (_jsxs("tr", { className: "bg-muted/40", children: [_jsx("td", { colSpan: 2, className: `${tdClass} font-semibold border-b-0`, children: "Total" }), _jsx("td", { className: `${tdClass} text-right tabular-nums font-semibold border-b-0`, children: view.embalados.totalEmbalagens }), _jsx("td", { className: `${tdClass} border-b-0` }), _jsx("td", { className: `${tdClass} border-b-0` }), _jsx("td", { className: `${tdClass} text-right tabular-nums font-semibold border-b-0`, children: view.embalados.totalPaletes })] })) : null] })] }) })), view.tanques && (_jsx(CompactSection, { title: "Tanques Recebidos", children: _jsxs("table", { className: "w-full border border-border rounded overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: thClass, children: "N\u00BA do Tanque" }), _jsx("th", { className: `${thClass} text-right`, children: "Volume (L)" }), _jsx("th", { className: `${thClass} text-right`, children: "Peso L\u00EDq. (kg)" }), _jsx("th", { className: `${thClass} text-right`, children: "Peso Bruto (kg)" }), _jsx("th", { className: thClass, children: "Lacres" })] }) }), _jsxs("tbody", { children: [view.tanques.rows.map((r, i) => (_jsxs("tr", { children: [_jsx("td", { className: tdClass, children: r.tanque }), _jsx("td", { className: `${tdClass} text-right tabular-nums`, children: r.volume }), _jsx("td", { className: `${tdClass} text-right tabular-nums`, children: r.pesoLiquido }), _jsx("td", { className: `${tdClass} text-right tabular-nums`, children: r.pesoBruto }), _jsx("td", { className: `${tdClass} whitespace-normal break-words max-w-[220px]`, title: r.lacres !== "-" ? r.lacres : undefined, children: r.lacres })] }, i))), view.tanques.rows.length > 1 ? (_jsxs("tr", { className: "bg-muted/40", children: [_jsx("td", { className: `${tdClass} font-semibold border-b-0`, children: "Total" }), _jsx("td", { className: `${tdClass} text-right tabular-nums font-semibold border-b-0`, children: view.tanques.totalVolume }), _jsx("td", { className: `${tdClass} text-right tabular-nums font-semibold border-b-0`, children: view.tanques.totalPesoLiquido }), _jsx("td", { className: `${tdClass} text-right tabular-nums font-semibold border-b-0`, children: view.tanques.totalPesoBruto }), _jsx("td", { className: `${tdClass} border-b-0` })] })) : null] })] }) })), pesagem && (_jsxs(CompactSection, { title: "Pesagem", children: [_jsxs("table", { className: "w-full border border-border rounded overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: thClass, children: "Ticket" }), _jsx("th", { className: thClass, children: "Peso Bruto (kg)" }), _jsx("th", { className: thClass, children: "Peso L\u00EDquido (kg)" }), _jsx("th", { className: thClass, children: "Tara (kg)" }), pesagem.showDiferencaCol && (_jsx("th", { className: `${thClass} text-right`, children: "Diferen\u00E7a" })), _jsx("th", { className: thClass, children: "Margem" })] }) }), _jsx("tbody", { children: _jsxs("tr", { children: [_jsx("td", { className: tdClass, children: pesagem.ticket }), _jsx("td", { className: `${tdClass} tabular-nums`, children: pesagem.pesoBruto }), _jsx("td", { className: `${tdClass} tabular-nums ${pesagem.foraMargem
                                                            ? "font-bold text-red-800 bg-red-50"
                                                            : ""}`, children: pesagem.pesoLiquido }), _jsx("td", { className: `${tdClass} tabular-nums`, children: pesagem.tara }), pesagem.showDiferencaCol && dadosDiferencaPesagem && (_jsx("td", { className: `${tdClass} text-right tabular-nums font-semibold ${dadosDiferencaPesagem.difKg < 0
                                                            ? "text-red-700"
                                                            : "text-blue-700"}`, children: pesagem.diferenca })), _jsx("td", { className: tdClass, children: entrada.granel_margem ? (_jsxs("span", { className: `inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium ${pesagem.dentroMargem
                                                                ? "bg-green-100 text-green-700"
                                                                : "bg-red-100 text-red-700"}`, children: [pesagem.dentroMargem ? (_jsx(CheckCircle, { className: "w-3 h-3" })) : (_jsx(AlertCircle, { className: "w-3 h-3" })), pesagem.margem] })) : ("—") })] }) })] }), pesagem.alertaNotaFiscal && dadosDiferencaPesagem && (_jsxs("div", { className: "mt-2 p-2.5 rounded-md border border-amber-300 bg-amber-50/80 text-amber-900 flex items-center gap-2 text-xs", children: [_jsx(AlertTriangle, { className: "w-4 h-4 text-amber-600 shrink-0" }), _jsxs("p", { className: "font-semibold text-amber-950", children: ["Quantidade a ser considerada na Nota Fiscal:", " ", _jsxs("span", { className: "font-bold text-amber-950 underline decoration-amber-500 underline-offset-2", children: [formatNum(dadosDiferencaPesagem.qtdRealUnidade, 0), " ", dadosDiferencaPesagem.unidadeMedida] })] })] }))] })), view.transbordo && (_jsx(CompactSection, { title: "Transbordo", children: _jsxs("table", { className: "w-full border border-border rounded overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: thClass, children: "OP" }), _jsx("th", { className: thClass, children: "Destino" }), _jsx("th", { className: `${thClass} text-right`, children: "Volume (L)" }), _jsx("th", { className: `${thClass} text-right`, children: "Massa (kg)" })] }) }), _jsxs("tbody", { children: [view.transbordo.rows.map((d, i) => (_jsxs("tr", { children: [_jsx("td", { className: tdClass, children: d.op }), _jsx("td", { className: tdClass, children: d.destino }), _jsx("td", { className: `${tdClass} text-right tabular-nums`, children: d.volume }), _jsx("td", { className: `${tdClass} text-right tabular-nums`, children: d.massa })] }, i))), _jsxs("tr", { className: "bg-muted/40", children: [_jsx("td", { colSpan: 2, className: `${tdClass} font-semibold border-b-0`, children: "Total" }), _jsx("td", { className: `${tdClass} text-right tabular-nums font-semibold border-b-0`, children: view.transbordo.totalVolume }), _jsx("td", { className: `${tdClass} text-right tabular-nums font-semibold border-b-0`, children: view.transbordo.totalMassa })] })] })] }) }))] }), _jsxs(DialogFooter, { className: "flex-shrink-0 px-5 py-3 border-t border-border justify-end gap-2", children: [_jsxs(Button, { type: "button", size: "sm", className: "gap-2", onClick: handlePdf, disabled: generatingPdf, children: [generatingPdf ? (_jsx(Loader2, { className: "h-4 w-4 animate-spin" })) : (_jsx(FileText, { className: "h-4 w-4" })), "Gerar PDF"] }), _jsx(Button, { type: "button", variant: "outline", size: "sm", onClick: onClose, children: "Fechar" })] })] }) }));
}
function CompactSection({ title, children }) {
    return (_jsxs("div", { children: [_jsx("h3", { className: "text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-1", children: title }), children] }));
}
