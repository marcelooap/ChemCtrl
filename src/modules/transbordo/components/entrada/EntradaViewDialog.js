import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { Package, FileText, CheckCircle, AlertCircle } from "lucide-react";
import { formatMass, formatVolume, formatDensidade, formatQuantidade } from "@transbordo/lib/format";
import { drawMainHeader, addInfoCards, drawSectionTitle, drawSoftTable, paintFooter, } from "@transbordo/lib/pdfReportLayout";
import { origemPertenceAEntrada } from "@transbordo/lib/entradaCodigo";
import { getQuantidadeNotaFiscal } from "@transbordo/lib/conversao";
export default function EntradaViewDialog({ open, onClose, entrada, entradaId, transbordos = [], estoque = [] }) {
    if (!entrada)
        return null;
    const formatDate = (dateStr) => {
        if (!dateStr)
            return "-";
        const raw = String(dateStr);
        const d = raw.includes("T")
            ? new Date(raw)
            : new Date(`${raw.slice(0, 10)}T00:00:00`);
        if (isNaN(d))
            return dateStr;
        return d.toLocaleDateString("pt-BR");
    };
    const lotes = (entrada.lotes && entrada.lotes.length > 0)
        ? entrada.lotes
        : [{
                produto_nome: entrada.produto_nome,
                produto_codigo: entrada.produto_codigo,
                lote: entrada.lote,
                quantidade: entrada.quantidade,
                quantidade_declarada: entrada.quantidade_declarada,
                unidade_medida: entrada.unidade_medida,
                data_fabricacao: entrada.data_fabricacao,
                data_validade: entrada.data_validade,
                validade_indeterminada: !!entrada.validade_indeterminada,
                densidade: entrada.densidade,
            }];
    const lotesCount = lotes.length;
    const foraMargem = entrada.granel_margem === "fora";
    const origemIds = new Set([entrada.id]);
    (estoque || []).forEach((row) => {
        if (String(row.grupo_entrada || "").startsWith("TB"))
            return;
        if (row.entrada_id === entrada.id)
            origemIds.add(row.id);
    });
    const transbordosUsados = transbordos.filter((t) => (t.origens || []).some((o) => origemPertenceAEntrada(o, origemIds, entradaId)));
    const destinosList = transbordosUsados.flatMap((t) => (t.destinos || []).map((d) => ({
        codigo: t.codigo_transbordo || "—",
        vasilhame: [d.placa, d.barril].filter(Boolean).join(" / ") || d.tanka_codigo || "-",
        volume: d.volume_total || d.volume || 0,
        pesoLiq: d.peso_liquido || 0,
        lacres: d.lacres || "-",
    })));
    const hasPesagem = entrada.granel_pesagem;
    const thClass = "px-3 py-1.5 text-left text-xs font-medium text-muted-foreground uppercase border-b border-border bg-muted/40";
    const tdClass = "px-3 py-1.5 text-xs text-foreground/80 border-b border-border";
    const handleGerarPDF = async () => {
        const { jsPDF } = await import("jspdf");
        const doc = new jsPDF({ format: "a4", orientation: "portrait", unit: "mm" });
        const entradaRef = entradaId || entrada.id || "-";
        let y = drawMainHeader(doc, {
            title: `Entrada ${entradaRef}`,
            subtitle: entrada.cliente_nome || "-",
            badge: entradaRef !== "-" ? String(entradaRef) : "",
        });
        y = addInfoCards(doc, y, [
            ["Cliente", entrada.cliente_nome || "-"],
            ["Data", formatDate(entrada.data || entrada.created_date || entrada.created_at)],
            ["Nota Fiscal", entrada.nota_fiscal || "-"],
        ], 3);
        y = drawSectionTitle(doc, y, "Produtos");
        drawSoftTable(doc, y, {
            headers: ["Produto", "Quantidade", "Lote"],
            widths: [92, 46, 44],
            aligns: ["left", "center", "center"],
            rows: lotes.map((l) => {
                const qtd = formatQuantidade(getQuantidadeNotaFiscal(l, entrada, { lotesCount }), {
                    empty: "-",
                });
                const unidade = l.unidade_medida || "";
                return [l.produto_nome || "-", unidade ? `${qtd} ${unidade}` : qtd, l.lote || "-"];
            }),
        });
        paintFooter(doc);
        doc.save(`entrada-${entradaRef}.pdf`);
    };
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && onClose(), children: _jsxs(DialogContent, { className: "max-w-5xl max-h-[88vh] overflow-hidden flex flex-col gap-0 p-0", children: [_jsx(DialogHeader, { className: "px-5 pt-4 pb-2 flex-shrink-0", children: _jsxs(DialogTitle, { className: "flex items-center gap-2 text-base", children: [_jsx(Package, { className: "w-4 h-4 text-muted-foreground" }), _jsx("span", { className: "text-primary", children: entrada.produto_codigo || "-" }), _jsxs("span", { className: "text-foreground/80", children: ["\u2022 ", entrada.produto_nome || "-"] })] }) }), _jsxs("div", { className: "flex-shrink-0 grid grid-cols-4 gap-3 px-5 py-2 bg-muted/40 border-y border-border", children: [_jsxs("div", { children: [_jsx("p", { className: "text-[10px] text-muted-foreground uppercase", children: "ID" }), _jsx("p", { className: "text-xs font-semibold text-foreground", children: entradaId || "-" })] }), _jsxs("div", { children: [_jsx("p", { className: "text-[10px] text-muted-foreground uppercase", children: "Data" }), _jsx("p", { className: "text-xs font-semibold text-foreground", children: formatDate(entrada.data || entrada.created_date || entrada.created_at) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-[10px] text-muted-foreground uppercase", children: "Cliente" }), _jsx("p", { className: "text-xs font-semibold text-foreground", children: entrada.cliente_nome || "-" })] }), _jsxs("div", { children: [_jsx("p", { className: "text-[10px] text-muted-foreground uppercase", children: "Nota Fiscal" }), _jsx("p", { className: "text-xs font-semibold text-foreground", children: entrada.nota_fiscal || "-" })] }), entrada.nota_fiscal_troca && (_jsxs("div", { children: [_jsx("p", { className: "text-[10px] text-muted-foreground uppercase", children: "Troca Fiscal" }), _jsx("p", { className: "text-xs font-semibold text-foreground", children: entrada.nota_fiscal_troca })] }))] }), _jsxs("div", { className: "flex-1 px-5 py-2 space-y-2 overflow-y-auto min-h-0", children: [_jsxs("div", { children: [_jsx("h3", { className: "text-[10px] font-semibold text-muted-foreground uppercase mb-1", children: "Produtos" }), _jsxs("table", { className: "w-full border border-border rounded overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: thClass, children: "Produto" }), _jsx("th", { className: thClass, children: "Qtde Nota" }), _jsx("th", { className: thClass, children: "Unidade" }), _jsx("th", { className: thClass, children: "Lote" })] }) }), _jsx("tbody", { children: lotes.map((l, i) => (_jsxs("tr", { children: [_jsx("td", { className: tdClass, children: l.produto_nome || "-" }), _jsx("td", { className: tdClass, children: formatQuantidade(getQuantidadeNotaFiscal(l, entrada, { lotesCount }), { empty: "-" }) }), _jsx("td", { className: tdClass, children: l.unidade_medida || "-" }), _jsx("td", { className: tdClass, children: l.lote || "-" })] }, i))) })] })] }), _jsxs("div", { children: [_jsx("h3", { className: "text-[10px] font-semibold text-muted-foreground uppercase mb-1", children: "Qualidade" }), _jsxs("table", { className: "w-full border border-border rounded overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: thClass, children: "Lote" }), _jsx("th", { className: thClass, children: "Fabrica\u00E7\u00E3o" }), _jsx("th", { className: thClass, children: "Validade" }), _jsx("th", { className: thClass, children: "Densidade" })] }) }), _jsx("tbody", { children: lotes.map((l, i) => (_jsxs("tr", { children: [_jsx("td", { className: tdClass, children: l.lote || "-" }), _jsx("td", { className: tdClass, children: formatDate(l.data_fabricacao) }), _jsx("td", { className: tdClass, children: l.validade_indeterminada
                                                            ? "Indeterminado"
                                                            : formatDate(l.data_validade) }), _jsx("td", { className: tdClass, children: formatDensidade(l.densidade) })] }, i))) })] })] }), hasPesagem && (_jsxs("div", { children: [_jsx("h3", { className: "text-[10px] font-semibold text-muted-foreground uppercase mb-1", children: "Pesagem" }), _jsxs("table", { className: "w-full border border-border rounded overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: thClass, children: "Peso Bruto (kg)" }), _jsx("th", { className: thClass, children: "Peso L\u00EDquido (kg)" }), _jsx("th", { className: thClass, children: "Margem" })] }) }), _jsx("tbody", { children: _jsxs("tr", { children: [_jsx("td", { className: tdClass, children: formatMass(entrada.granel_peso_bruto, { empty: "-" }) }), _jsx("td", { className: `${tdClass} ${foraMargem ? "font-bold text-red-800 bg-red-50" : ""}`, children: formatMass(entrada.granel_peso_liquido, { empty: "-" }) }), _jsx("td", { className: tdClass, children: _jsxs("span", { className: `inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium ${entrada.granel_margem === "dentro" ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`, children: [entrada.granel_margem === "dentro" ? _jsx(CheckCircle, { className: "w-3 h-3" }) : _jsx(AlertCircle, { className: "w-3 h-3" }), entrada.granel_margem === "dentro" ? "Dentro" : "Fora"] }) })] }) })] })] })), _jsxs("div", { children: [_jsx("h3", { className: "text-[10px] font-semibold text-muted-foreground uppercase mb-1", children: "Destinos" }), _jsxs("table", { className: "w-full border border-border rounded overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: thClass, children: "OP" }), _jsx("th", { className: thClass, children: "Vasilhame" }), _jsx("th", { className: thClass, children: "Volume (L)" }), _jsx("th", { className: thClass, children: "Peso L\u00EDquido (kg)" }), _jsx("th", { className: thClass, children: "Lacres" })] }) }), _jsx("tbody", { children: destinosList.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 5, className: `${tdClass} text-center text-muted-foreground`, children: "Nenhum destino registrado." }) })) : (destinosList.map((d, i) => (_jsxs("tr", { children: [_jsx("td", { className: tdClass, children: d.codigo }), _jsx("td", { className: tdClass, children: d.vasilhame }), _jsx("td", { className: tdClass, children: formatVolume(d.volume, { empty: "-" }) }), _jsx("td", { className: tdClass, children: formatMass(d.pesoLiq, { empty: "-" }) }), _jsx("td", { className: tdClass, children: d.lacres })] }, i)))) })] })] })] }), _jsxs(DialogFooter, { className: "flex-shrink-0 px-5 py-2 border-t border-border", children: [_jsxs(Button, { type: "button", variant: "outline", size: "sm", onClick: handleGerarPDF, className: "gap-2", children: [_jsx(FileText, { className: "w-3.5 h-3.5" }), "PDF"] }), _jsx(Button, { type: "button", variant: "ghost", size: "sm", onClick: onClose, children: "Fechar" })] })] }) }));
}
