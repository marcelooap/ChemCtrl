import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Clock, Eye } from 'lucide-react';
import { fmtVolume } from '@/i18n/formatters';
import { PARTICULA_TAMANHOS, formatParticulaCount, } from '@transbordo/lib/filtracao';
import { getDominantLote, LOTE_APORTE_ANTERIOR } from '@transbordo/lib/vasilhameComposicao';
function formatOperacaoData(value) {
    if (value == null || value === '')
        return null;
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toLocaleDateString('pt-BR');
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString('pt-BR');
    }
    const raw = String(value).trim();
    if (!raw)
        return null;
    const date = raw.includes('T') || raw.includes(' ')
        ? new Date(raw)
        : /^\d{4}-\d{2}-\d{2}/.test(raw)
            ? new Date(`${raw.slice(0, 10)}T00:00:00`)
            : new Date(raw);
    if (Number.isNaN(date.getTime()))
        return null;
    return date.toLocaleDateString('pt-BR');
}
function placaLabel(row) {
    if (!row?.placa && !row?.barril)
        return '—';
    if (row.placa && row.barril)
        return `${row.placa} / ${row.barril}`;
    return row.placa || row.barril || '—';
}
export default function WeekOperationsCard({ title, subtitle, operations = [], }) {
    const navigate = useNavigate();
    return (_jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm", children: [_jsx("div", { className: "px-5 py-4 border-b border-border flex items-start justify-between gap-4 flex-wrap", children: _jsxs("div", { className: "min-w-0", children: [_jsxs("div", { className: "flex items-baseline gap-2 flex-wrap", children: [_jsx("h3", { className: "text-sm font-semibold text-foreground", children: title }), _jsxs("span", { className: "text-xs font-medium text-muted-foreground", children: ["(", operations.length, " ", operations.length === 1 ? 'operação' : 'operações', ")"] })] }), subtitle && (_jsx("p", { className: "text-xs text-muted-foreground mt-1", children: subtitle }))] }) }), !operations.length ? (_jsx("div", { className: "px-5 py-8 text-center text-sm text-muted-foreground", children: "Nenhuma an\u00E1lise de filtra\u00E7\u00E3o realizada nesta semana." })) : (_jsx("div", { className: "p-4 space-y-3", children: operations.map((row) => {
                    const dominant = getDominantLote(row.composicao) || row.lote || '—';
                    const uniqueLotes = new Set((row.composicao || [])
                        .map((c) => (c.lote || '').trim())
                        .filter((l) => l && l !== LOTE_APORTE_ANTERIOR)).size;
                    const dataLabel = formatOperacaoData(row.data_exibicao || row.data_operacao || row.resultado_lancado_em);
                    const produto = row.produto_nome || row.produto_codigo || '—';
                    const cliente = row.cliente_nome || '—';
                    const placa = placaLabel(row);
                    const analyzed = Boolean(row.hasResultado);
                    return (_jsx("div", { className: "rounded-xl border border-border bg-muted/25 dark:bg-slate-900/50 hover:bg-muted/45 dark:hover:bg-slate-800/60 transition-colors px-4 py-3.5", children: _jsxs("div", { className: "flex flex-col xl:flex-row xl:items-center gap-3 xl:gap-4", children: [_jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 flex-1 min-w-0 items-center", children: [_jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "text-[11px] text-muted-foreground mb-1", children: "ID" }), _jsx("span", { className: "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold bg-orange-500/15 text-orange-700 dark:text-orange-400 border border-orange-500/25", children: row.codigo || '—' })] }), _jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "text-[11px] text-muted-foreground mb-1", children: "Produto" }), _jsx("p", { className: "text-sm font-medium text-foreground truncate", title: produto, children: produto })] }), _jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "text-[11px] text-muted-foreground mb-1", children: "Cliente" }), _jsx("p", { className: "text-sm text-foreground/90 truncate", title: cliente, children: cliente })] }), _jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "text-[11px] text-muted-foreground mb-1", children: "Volume (L)" }), _jsx("p", { className: "text-sm font-bold tabular-nums text-orange-600 dark:text-orange-400", children: fmtVolume(Math.round(row.volume || 0)) })] }), _jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "text-[11px] text-muted-foreground mb-1", children: "Placa" }), _jsx("p", { className: "text-sm text-foreground/90 truncate", title: placa, children: placa }), _jsxs("p", { className: "text-[11px] text-muted-foreground mt-0.5 truncate", title: dominant, children: ["Lote: ", dominant, uniqueLotes > 1 ? (_jsxs("span", { className: "ml-1 inline-flex px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300", children: ["+", uniqueLotes - 1] })) : null] })] }), _jsxs("div", { className: "min-w-0", children: [_jsx("span", { className: `inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-md text-[11px] font-medium border ${analyzed
                                                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'}`, children: analyzed ? 'Analisado' : 'Pendente' }), _jsxs("div", { className: "mt-1.5 flex items-center gap-1.5 flex-wrap", children: [_jsx("span", { className: "text-[11px] text-muted-foreground", children: "SAE" }), analyzed && row.sae != null ? (_jsx("span", { className: "inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300", children: formatParticulaCount(row.sae) })) : (_jsx("span", { className: "text-[11px] text-muted-foreground", children: "\u2014" }))] })] })] }), _jsxs("div", { className: "xl:w-72 shrink-0 space-y-1.5", children: [_jsxs("div", { className: "flex items-center gap-1.5 text-xs text-muted-foreground", children: [_jsx(Clock, { className: "w-3.5 h-3.5 shrink-0" }), _jsx("span", { className: "truncate", children: dataLabel ? `Operação em ${dataLabel}` : 'Data não informada' })] }), _jsx("div", { className: "flex flex-wrap gap-1", children: PARTICULA_TAMANHOS.map(({ key, short }) => (_jsxs("span", { className: "inline-flex items-center gap-1 rounded-md border border-border/70 bg-background/60 px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground", title: `${short} μm`, children: [_jsx("span", { className: "font-semibold text-foreground/80", children: short }), analyzed ? formatParticulaCount(row[key]) : '—'] }, key))) })] }), _jsx("div", { className: "flex items-center gap-2 shrink-0 justify-end", children: _jsxs("button", { type: "button", onClick: () => navigate('/filtracao/operacoes'), className: "inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-border bg-background/60 dark:bg-slate-800/70 text-foreground/85 hover:bg-accent hover:text-foreground transition-colors cursor-pointer", children: [_jsx(Eye, { className: "w-3.5 h-3.5" }), "Ver filtra\u00E7\u00E3o"] }) })] }) }, row.id));
                }) })), _jsx("div", { className: "px-5 py-3 border-t border-border flex items-center justify-between gap-3 flex-wrap", children: _jsxs(Link, { to: "/filtracao/operacoes", className: "text-xs font-medium inline-flex items-center gap-1.5 text-orange-600 dark:text-orange-400 hover:underline", children: ["Ver todas", _jsx(ArrowRight, { className: "w-3.5 h-3.5" })] }) })] }));
}
