import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Dialog, DialogContent, DialogHeader, DialogTitle, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { formatVolume } from "@transbordo/lib/format";
export default function IsotanqueViewDialog({ open, onClose, isotanque, allIsotanques, descontaminacoes = [], }) {
    if (!isotanque)
        return null;
    const formatDate = (dateStr) => {
        if (!dateStr)
            return "-";
        const raw = String(dateStr).slice(0, 10);
        const [y, m, d] = raw.split("-");
        if (!y || !m || !d)
            return dateStr;
        return `${d}/${m}/${y}`;
    };
    const parseLocalDate = (dateStr) => {
        if (!dateStr)
            return null;
        const raw = String(dateStr).slice(0, 10);
        const d = new Date(`${raw}T00:00:00`);
        return isNaN(d) ? null : d;
    };
    const calcularDias = (inicio, fim) => {
        if (!inicio)
            return "-";
        const dataIni = parseLocalDate(inicio);
        if (!dataIni)
            return "-";
        const dataFim = fim ? parseLocalDate(fim) : new Date();
        if (!dataFim)
            return "-";
        dataFim.setHours(0, 0, 0, 0);
        return Math.round((dataFim - dataIni) / (1000 * 60 * 60 * 24));
    };
    const formatCapacidade = (cap) => {
        if (cap == null || cap === "")
            return "-";
        return `${formatVolume(cap)} L`;
    };
    const locacoes = (allIsotanques || [])
        .filter((it) => it.tanka && it.tanka === isotanque.tanka)
        .map((it) => ({
        id: it.id,
        tipo: "locacao",
        date: it.inicio_locacao,
        produto_nome: it.produto_nome,
        cliente_nome: it.cliente_nome,
    }));
    const desconts = (descontaminacoes || [])
        .filter((d) => d.tanka && d.tanka === isotanque.tanka)
        .map((d) => ({
        id: d.id,
        tipo: "descontaminacao",
        date: d.data_descontaminacao,
    }));
    const historico = [...locacoes, ...desconts].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
    const historicoComTermino = historico.map((item, idx) => {
        if (item.tipo === "descontaminacao") {
            return {
                ...item,
                termino: item.date,
                terminoLabel: "Concluída",
            };
        }
        if (idx === 0) {
            return { ...item, termino: null, terminoLabel: "Em curso" };
        }
        const termino = historico[idx - 1].date;
        return { ...item, termino, terminoLabel: formatDate(termino) };
    });
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && onClose(), children: _jsxs(DialogContent, { className: "max-w-2xl", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: "Visualizar Isotanque" }) }), _jsxs("div", { className: "space-y-6", children: [_jsxs("div", { children: [_jsx("h3", { className: "text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3", children: "Informa\u00E7\u00F5es do Tanka" }), _jsxs("div", { className: "grid grid-cols-3 gap-4 p-4 bg-muted/40 rounded-lg border border-border", children: [_jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: "C\u00F3digo ITKU" }), _jsx("p", { className: "text-sm font-medium text-foreground", children: isotanque.codigo_itku })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: "Tanka" }), _jsx("p", { className: "text-sm font-medium text-foreground", children: isotanque.tanka || "-" })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: "Capacidade" }), _jsx("p", { className: "text-sm font-medium text-foreground", children: formatCapacidade(isotanque.capacidade) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: "Produto em Uso" }), _jsx("p", { className: "text-sm font-medium text-foreground", children: isotanque.produto_nome || "-" })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: "Cliente" }), _jsx("p", { className: "text-sm font-medium text-foreground", children: isotanque.cliente_nome || "-" })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: "In\u00EDcio da Loca\u00E7\u00E3o" }), _jsx("p", { className: "text-sm font-medium text-foreground", children: formatDate(isotanque.inicio_locacao) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: "Dias Locados (Atual)" }), _jsxs("p", { className: "text-sm font-medium text-primary", children: [calcularDias(isotanque.inicio_locacao), " dias"] })] })] })] }), _jsxs("div", { children: [_jsx("h3", { className: "text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3", children: "Hist\u00F3rico de Loca\u00E7\u00E3o" }), _jsx("div", { className: "border border-border rounded-lg overflow-hidden shadow-sm", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-left text-xs text-foreground/70 border-b-2 border-border bg-muted font-semibold uppercase tracking-wide", children: [_jsx("th", { className: "px-4 py-2.5 font-semibold", children: "Produto" }), _jsx("th", { className: "px-4 py-2.5 font-semibold", children: "Cliente" }), _jsx("th", { className: "px-4 py-2.5 font-semibold", children: "Data Inicial" }), _jsx("th", { className: "px-4 py-2.5 font-semibold", children: "T\u00E9rmino" }), _jsx("th", { className: "px-4 py-2.5 font-semibold", children: "Dias Total" })] }) }), _jsx("tbody", { children: historicoComTermino.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 5, className: "px-4 py-6 text-center text-muted-foreground", children: "Nenhum hist\u00F3rico de loca\u00E7\u00E3o encontrado." }) })) : (historicoComTermino.map((it, i) => {
                                                    const isDescontam = it.tipo === "descontaminacao";
                                                    return (_jsxs("tr", { className: `border-b border-border last:border-0 ${isDescontam
                                                            ? "bg-amber-50/80"
                                                            : i === 0
                                                                ? "bg-primary/5"
                                                                : i % 2 === 1
                                                                    ? "bg-muted/30"
                                                                    : ""}`, children: [_jsx("td", { className: "px-4 py-2.5 text-foreground", children: isDescontam ? (_jsx("span", { className: "inline-flex px-2 py-0.5 rounded text-xs font-semibold bg-amber-100 text-amber-800", children: "Descontamina\u00E7\u00E3o" })) : (it.produto_nome || "-") }), _jsx("td", { className: "px-4 py-2.5 text-muted-foreground", children: isDescontam ? "—" : it.cliente_nome || "-" }), _jsx("td", { className: "px-4 py-2.5 text-muted-foreground", children: formatDate(it.date) }), _jsx("td", { className: "px-4 py-2.5", children: isDescontam ? (_jsx("span", { className: "inline-flex px-2 py-0.5 rounded text-xs font-medium bg-amber-100 text-amber-800", children: "Conclu\u00EDda" })) : i === 0 ? (_jsx("span", { className: "inline-flex px-2 py-0.5 rounded text-xs font-medium bg-green-100 text-green-700", children: "Em curso" })) : (_jsx("span", { className: "text-muted-foreground", children: it.terminoLabel })) }), _jsx("td", { className: "px-4 py-2.5", children: isDescontam ? (_jsx("span", { className: "text-muted-foreground", children: "\u2014" })) : (_jsxs("span", { className: "inline-flex px-2 py-0.5 rounded text-xs font-medium bg-primary/10 text-primary", children: [calcularDias(it.date, it.termino), " dias"] })) })] }, `${it.tipo}-${it.id}`));
                                                })) })] }) })] })] }), _jsx("div", { className: "flex justify-end pt-2", children: _jsx(Button, { variant: "ghost", onClick: onClose, children: "Fechar" }) })] }) }));
}
