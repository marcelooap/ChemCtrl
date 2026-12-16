import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { listarBloqueiosLote } from '@industrializacao/lib/lotBlockRpc';
function formatDate(value) {
    if (!value)
        return '—';
    try {
        return new Date(value).toLocaleDateString('pt-BR');
    }
    catch {
        return '—';
    }
}
function formatTime(value) {
    if (!value)
        return '—';
    try {
        return new Date(value).toLocaleTimeString('pt-BR', {
            hour: '2-digit',
            minute: '2-digit',
        });
    }
    catch {
        return '—';
    }
}
/**
 * Seção de histórico de bloqueios/desbloqueios + status atual.
 * Usada nos diálogos de visualização de estoque (MP e Transbordo).
 */
export default function LotBlockHistorySection({ estoqueProdutosId, bloqueado = false, open = true, compact = false, hideHeader = false, }) {
    const [events, setEvents] = useState([]);
    const [loading, setLoading] = useState(false);
    useEffect(() => {
        if (!open || !estoqueProdutosId) {
            setEvents([]);
            return;
        }
        let cancelled = false;
        setLoading(true);
        listarBloqueiosLote(estoqueProdutosId)
            .then((data) => {
            if (!cancelled)
                setEvents(Array.isArray(data) ? data : []);
        })
            .catch(() => {
            if (!cancelled)
                setEvents([]);
        })
            .finally(() => {
            if (!cancelled)
                setLoading(false);
        });
        return () => { cancelled = true; };
    }, [estoqueProdutosId, open]);
    return (_jsxs("div", { className: compact ? 'space-y-3' : 'mb-5 space-y-3', children: [!hideHeader ? (_jsxs("div", { className: "flex items-center justify-between gap-3 flex-wrap", children: [_jsx("h4", { className: "text-sm font-bold text-foreground", children: "HIST\u00D3RICO DE BLOQUEIOS E DESBLOQUEIOS" }), _jsxs("div", { className: "flex items-center gap-2 text-xs", children: [_jsx("span", { className: "text-muted-foreground font-medium", children: "STATUS:" }), _jsx("span", { className: `inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${bloqueado
                                    ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'}`, children: bloqueado ? 'BLOQUEADO' : 'DISPONÍVEL' })] })] })) : null, loading ? (_jsx("div", { className: "flex items-center justify-center h-12", children: _jsx("div", { className: "w-5 h-5 border-2 border-border border-t-[#2575D1] rounded-full animate-spin" }) })) : events.length === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-3 border rounded-lg", children: "Nenhuma ocorr\u00EAncia de bloqueio registrada." })) : (_jsx("ol", { className: "space-y-3", children: events.map((ev, idx) => {
                    const isBlock = String(ev.tipo_evento || '').toUpperCase() === 'BLOQUEIO';
                    const badgeClass = isBlock
                        ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
                    return (_jsxs("li", { className: "rounded-lg border border-border bg-muted/20 p-3 text-sm", children: [_jsxs("div", { className: "flex items-center gap-2 mb-2", children: [_jsxs("span", { className: "text-xs font-bold text-muted-foreground tabular-nums", children: [idx + 1, "."] }), _jsx("span", { className: `inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${badgeClass}`, children: isBlock ? 'BLOQUEIO' : 'DESBLOQUEIO' })] }), _jsxs("ul", { className: "space-y-1 text-sm text-foreground pl-1", children: [_jsxs("li", { children: [_jsx("span", { className: "text-muted-foreground", children: isBlock ? 'Motivo:' : 'Justificativa:' }), ' ', ev.motivo || '—'] }), _jsxs("li", { children: [_jsx("span", { className: "text-muted-foreground", children: "Respons\u00E1vel:" }), ' ', ev.usuario_nome || '—'] }), _jsxs("li", { children: [_jsx("span", { className: "text-muted-foreground", children: "Data:" }), ' ', formatDate(ev.created_at)] }), _jsxs("li", { children: [_jsx("span", { className: "text-muted-foreground", children: "Hor\u00E1rio:" }), ' ', formatTime(ev.created_at)] })] })] }, ev.id || idx));
                }) }))] }));
}
