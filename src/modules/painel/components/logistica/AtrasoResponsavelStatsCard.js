import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useTranslation } from 'react-i18next';
function responsavelDoGrupo(group) {
    for (const booking of group?.bookings || []) {
        const value = String(booking?.justificativa_atraso_responsavel || '').trim();
        if (value)
            return value;
    }
    return '';
}
/**
 * Contabiliza responsáveis pelos carregamentos fora do horário.
 * O total espelha a quantidade de atrasos do período; Cliente/Intertank
 * usam a justificativa gravada na conclusão.
 * @param {Array<{ pontualidade?: 'dentro'|'fora', bookings?: object[] }>} groups
 * @returns {{ cliente: number, intertank: number, total: number, clientePct: number, intertankPct: number }}
 */
export function computeAtrasoResponsavelStats(groups = []) {
    let cliente = 0;
    let intertank = 0;
    let total = 0;
    for (const group of groups) {
        if (group?.pontualidade !== 'fora')
            continue;
        total += 1;
        const responsavel = responsavelDoGrupo(group);
        if (responsavel === 'cliente')
            cliente += 1;
        else if (responsavel === 'intertank')
            intertank += 1;
    }
    const pct = (n) => (total > 0 ? Math.round((n / total) * 100) : 0);
    return {
        cliente,
        intertank,
        total,
        clientePct: pct(cliente),
        intertankPct: pct(intertank),
    };
}
/**
 * Card com a divisão Cliente × Intertank dos atrasos do período.
 * @param {{ stats: ReturnType<typeof computeAtrasoResponsavelStats>, title: string, className?: string }} props
 */
export default function AtrasoResponsavelStatsCard({ stats, title, className = '', }) {
    const { t } = useTranslation();
    return (_jsxs("div", { className: `rounded-xl border border-border bg-card px-4 py-3 shadow-sm flex flex-col ${className}`, children: [_jsx("div", { className: "flex items-center justify-between gap-4 mb-2 min-h-7", children: _jsx("span", { className: "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground", children: title }) }), _jsxs("div", { className: "flex items-center gap-4 mt-auto", children: [_jsxs("div", { className: "min-w-[104px]", children: [_jsxs("p", { className: "flex items-center gap-1.5 text-[11px] text-muted-foreground", children: [_jsx("span", { className: "h-1.5 w-1.5 rounded-full bg-amber-500", "aria-hidden": true }), t('painel.logistica.carregamentos.stats.atrasoCliente')] }), _jsxs("p", { className: "text-lg font-semibold tabular-nums text-amber-700 leading-tight", children: [stats.cliente, _jsxs("span", { className: "ml-1.5 text-xs font-medium text-muted-foreground", children: [stats.clientePct, "%"] })] })] }), _jsx("div", { className: "h-8 w-px bg-border", "aria-hidden": true }), _jsxs("div", { className: "min-w-[104px]", children: [_jsxs("p", { className: "flex items-center gap-1.5 text-[11px] text-muted-foreground", children: [_jsx("span", { className: "h-1.5 w-1.5 rounded-full bg-sky-500", "aria-hidden": true }), t('painel.logistica.carregamentos.stats.atrasoIntertank')] }), _jsxs("p", { className: "text-lg font-semibold tabular-nums text-sky-700 leading-tight", children: [stats.intertank, _jsxs("span", { className: "ml-1.5 text-xs font-medium text-muted-foreground", children: [stats.intertankPct, "%"] })] })] }), _jsx("div", { className: "h-8 w-px bg-border", "aria-hidden": true }), _jsxs("div", { className: "min-w-[64px]", children: [_jsx("p", { className: "text-[11px] text-muted-foreground", children: t('painel.logistica.carregamentos.stats.atrasoTotal') }), _jsx("p", { className: "text-lg font-semibold tabular-nums text-foreground leading-tight", children: stats.total })] })] })] }));
}
