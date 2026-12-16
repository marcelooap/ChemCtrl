import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { Lock } from "lucide-react";
import { formatVolume, formatMass, formatDensidade } from "@transbordo/lib/format";
const formatDateTime = (d) => {
    if (!d)
        return "—";
    try {
        const dt = new Date(d);
        if (Number.isNaN(dt.getTime()))
            return String(d);
        return dt.toLocaleString("pt-BR");
    }
    catch {
        return String(d);
    }
};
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
function InfoItem({ label, value, highlight, nowrap = false }) {
    return (_jsxs("div", { className: "space-y-0.5 min-w-0", children: [_jsx("p", { className: "text-xs text-muted-foreground", children: label }), _jsx("p", { className: `text-sm font-medium ${highlight || "text-foreground"} ${nowrap ? "whitespace-nowrap" : ""}`, title: value ? String(value) : undefined, children: value || "—" })] }));
}
function Section({ title, cols = 3, children }) {
    return (_jsxs("div", { className: "space-y-3", children: [_jsx("h3", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2", children: title }), _jsx("div", { className: `grid gap-4 pl-2 ${cols === 5 ? "grid-cols-5" : "grid-cols-3"}`, children: children })] }));
}
export default function TankagemViewDialog({ open, onClose, detalhe, bloqueios = [] }) {
    if (!detalhe)
        return null;
    const bloqueiosLista = Array.isArray(bloqueios) && bloqueios.length > 0
        ? bloqueios
        : Array.isArray(detalhe.bloqueios)
            ? detalhe.bloqueios
            : [];
    const blockedLotesSet = new Set(bloqueiosLista
        .map((b) => String(b.lote || "").trim().toUpperCase())
        .filter(Boolean));
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && onClose(), children: _jsxs(DialogContent, { className: "max-w-5xl max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsxs(DialogTitle, { children: ["Detalhe da Tanka \u2014 ", detalhe.tanka || "—"] }) }), _jsxs("div", { className: "grid grid-cols-[auto_1fr_auto] gap-6 rounded-lg bg-primary/10 p-4", children: [_jsx(InfoItem, { label: "TANKA", value: detalhe.tanka, highlight: "text-foreground text-lg font-bold", nowrap: true }), _jsx(InfoItem, { label: "PRODUTO", value: detalhe.produto_nome, highlight: "text-foreground text-lg font-bold", nowrap: true }), _jsx(InfoItem, { label: "VOLUME ATUAL", value: `${formatVolume(detalhe.volume_atual, { empty: "—" })} L`, highlight: "text-primary text-lg font-bold", nowrap: true })] }), _jsxs("div", { className: "space-y-6 mt-2", children: [_jsxs(Section, { title: "DADOS GERAIS", cols: 5, children: [_jsx(InfoItem, { label: "Cliente", value: detalhe.cliente_nome, nowrap: true }), _jsx(InfoItem, { label: "Produto", value: detalhe.produto_nome, nowrap: true }), _jsx(InfoItem, { label: "C\u00F3digo", value: detalhe.produto_codigo, nowrap: true }), _jsx(InfoItem, { label: "Densidade", value: formatDensidade(detalhe.densidade), nowrap: true }), _jsx(InfoItem, { label: "Capacidade", value: `${formatVolume(detalhe.capacidade, { empty: "—" })} L`, nowrap: true }), detalhe.origem_volume ? (_jsx(InfoItem, { label: "Origem do volume", value: detalhe.origem_volume, nowrap: true })) : null] }), _jsxs("div", { className: "space-y-3", children: [_jsx("h3", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2", children: "COMPOSI\u00C7\u00C3O DO TANKA" }), _jsx("div", { className: "pl-2 overflow-x-auto rounded-lg border border-border", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-muted/40 text-xs text-muted-foreground uppercase", children: [_jsx("th", { className: "px-3 py-2 text-left font-medium", children: "Lote" }), _jsx("th", { className: "px-3 py-2 text-right font-medium", children: "Volume (L)" }), _jsx("th", { className: "px-3 py-2 text-right font-medium", children: "Massa (kg)" }), _jsx("th", { className: "px-3 py-2 text-left font-medium", children: "Data de Envase" }), _jsx("th", { className: "px-3 py-2 text-left font-medium", children: "ID" }), _jsx("th", { className: "px-3 py-2 text-left font-medium", children: "Operador" })] }) }), _jsx("tbody", { children: (detalhe.lotes || []).length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 6, className: "px-3 py-6 text-center text-muted-foreground", children: "Tanka vazia \u2014 nenhum lote dispon\u00EDvel." }) })) : (detalhe.lotes.map((l, i) => {
                                                    const loteBloqueado = blockedLotesSet.has(String(l.lote || "").trim().toUpperCase());
                                                    return (_jsxs("tr", { className: "border-t border-border", children: [_jsx("td", { className: "px-3 py-2 font-medium text-foreground", children: _jsxs("span", { className: "inline-flex items-center gap-1.5 flex-wrap", children: [_jsx("span", { children: l.lote || "—" }), loteBloqueado && (_jsxs("span", { className: "inline-flex items-center gap-1 rounded-full bg-red-100 dark:bg-red-950/60 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:text-red-300", children: [_jsx(Lock, { className: "w-3 h-3" }), "Bloqueado"] })), i === 0 && detalhe.lotes.length > 1 && (_jsx("span", { className: "text-xs text-primary font-medium", children: "(maior volume)" }))] }) }), _jsx("td", { className: "px-3 py-2 text-right text-foreground/80", children: formatVolume(l.volume, { empty: "—" }) }), _jsx("td", { className: "px-3 py-2 text-right text-foreground/80", children: formatMass(l.massa, { empty: "—" }) }), _jsx("td", { className: "px-3 py-2 text-muted-foreground", children: formatDate(l.data_envase) }), _jsx("td", { className: "px-3 py-2 font-medium text-primary whitespace-nowrap", children: l.transbordo_codigo || "—" }), _jsx("td", { className: "px-3 py-2 text-muted-foreground", children: (l.operadores || []).join(", ") || "—" })] }, `${l.lote}-${i}`));
                                                })) })] }) })] }), bloqueiosLista.length > 0 && (_jsxs("div", { className: "space-y-3", children: [_jsxs("h3", { className: "text-sm font-semibold text-red-600 dark:text-red-400 border-l-2 border-red-600 pl-2 flex items-center gap-1.5", children: [_jsx(Lock, { className: "w-3.5 h-3.5" }), "SALDOS BLOQUEADOS (", bloqueiosLista.length, ")"] }), _jsx("div", { className: "pl-2 space-y-2", children: bloqueiosLista.map((b, idx) => (_jsxs("div", { className: "rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-3 space-y-2", children: [_jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-4 gap-3", children: [_jsx(InfoItem, { label: "Lote", value: b.lote || "—", highlight: "text-red-700 dark:text-red-300 font-semibold" }), _jsx(InfoItem, { label: "Volume bloqueado", value: `${formatVolume(b.volume_l ?? b.quantidade, { empty: "—" })} L`, highlight: "text-red-700 dark:text-red-300 font-semibold" }), _jsx(InfoItem, { label: "Respons\u00E1vel", value: b.bloqueado_por_nome || "—" }), _jsx(InfoItem, { label: "Data / Hor\u00E1rio", value: formatDateTime(b.bloqueado_em) })] }), _jsxs("div", { className: "pt-1 border-t border-red-200/70 dark:border-red-900/50", children: [_jsx("p", { className: "text-xs text-muted-foreground", children: "Motivo / Justificativa do bloqueio" }), _jsx("p", { className: "text-sm text-foreground whitespace-pre-wrap break-words mt-0.5", children: b.motivo || "—" })] })] }, b.id || idx))) })] })), _jsxs("div", { className: "space-y-3", children: [_jsx("h3", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2", children: "HIST\u00D3RICO DE REENVASE" }), _jsx("div", { className: "pl-2 overflow-x-auto rounded-lg border border-border", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-muted/40 text-xs text-muted-foreground uppercase", children: [_jsx("th", { className: "px-3 py-2 text-left font-medium", children: "OP" }), _jsx("th", { className: "px-3 py-2 text-left font-medium", children: "Data" }), _jsx("th", { className: "px-3 py-2 text-left font-medium", children: "Lotes" }), _jsx("th", { className: "px-3 py-2 text-left font-medium", children: "Destinos" }), _jsx("th", { className: "px-3 py-2 text-right font-medium", children: "Volume (L)" }), _jsx("th", { className: "px-3 py-2 text-right font-medium", children: "Massa (kg)" }), _jsx("th", { className: "px-3 py-2 text-left font-medium", children: "Operadores" })] }) }), _jsx("tbody", { children: (detalhe.historico_envase_destinos || []).length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 7, className: "px-3 py-6 text-center text-muted-foreground", children: "Nenhum envase para outros destinos registrado para os lotes em saldo." }) })) : (detalhe.historico_envase_destinos.map((h, i) => (_jsxs("tr", { className: "border-t border-border", children: [_jsx("td", { className: "px-3 py-2 font-medium text-primary whitespace-nowrap", children: h.codigo || "—" }), _jsx("td", { className: "px-3 py-2 text-muted-foreground whitespace-nowrap", children: formatDate(h.data) }), _jsx("td", { className: "px-3 py-2 text-foreground font-medium", children: h.lotes || "—" }), _jsx("td", { className: "px-3 py-2 text-muted-foreground", children: h.destinos || "—" }), _jsx("td", { className: "px-3 py-2 text-right tabular-nums text-foreground/80", children: formatVolume(h.volume, { empty: "—" }) }), _jsx("td", { className: "px-3 py-2 text-right tabular-nums text-foreground/80", children: formatMass(h.massa, { empty: "—" }) }), _jsx("td", { className: "px-3 py-2 text-muted-foreground", children: (h.operadores || []).join(", ") || "—" })] }, `${h.codigo}-${i}`)))) })] }) })] })] }), _jsx(DialogFooter, { className: "pt-2", children: _jsx(Button, { variant: "ghost", onClick: onClose, children: "Fechar" }) })] }) }));
}
