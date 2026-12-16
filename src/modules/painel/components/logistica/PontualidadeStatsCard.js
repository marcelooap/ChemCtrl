import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useTranslation } from 'react-i18next';
/**
 * Calcula pontualidade (dentro/fora do horário) de carregamentos concluídos.
 * @param {Array<{ pontualidade?: 'dentro'|'fora' }>} groups grupos já filtrados pelo período desejado
 * @returns {{ dentro: number, fora: number, total: number, dentroPct: number, foraPct: number }}
 */
export function computePontualidadeStats(groups = []) {
    let dentro = 0;
    let fora = 0;
    for (const group of groups) {
        if (group?.pontualidade === 'dentro')
            dentro += 1;
        else
            fora += 1;
    }
    const total = dentro + fora;
    const pct = (n) => (total > 0 ? Math.round((n / total) * 100) : 0);
    return { dentro, fora, total, dentroPct: pct(dentro), foraPct: pct(fora) };
}
/**
 * Card compacto de pontualidade dos carregamentos: dentro/fora do horário
 * com quantidade, percentual e total do período.
 * @param {{ stats: ReturnType<typeof computePontualidadeStats>, title: string, action?: import('react').ReactNode, className?: string }} props
 */
export default function PontualidadeStatsCard({ stats, title, action = null, className = '' }) {
    const { t } = useTranslation();
    return (_jsxs("div", { className: `rounded-xl border border-border bg-card px-4 py-3 shadow-sm flex flex-col ${className}`, children: [_jsxs("div", { className: "flex items-center justify-between gap-4 mb-2 min-h-7", children: [_jsx("span", { className: "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground", children: title }), action] }), _jsxs("div", { className: "flex items-center gap-4 mt-auto", children: [_jsxs("div", { className: "min-w-[104px]", children: [_jsxs("p", { className: "flex items-center gap-1.5 text-[11px] text-muted-foreground", children: [_jsx("span", { className: "h-1.5 w-1.5 rounded-full bg-emerald-500", "aria-hidden": true }), t('painel.logistica.carregamentos.status.dentro')] }), _jsxs("p", { className: "text-lg font-semibold tabular-nums text-emerald-700 leading-tight", children: [stats.dentro, _jsxs("span", { className: "ml-1.5 text-xs font-medium text-muted-foreground", children: [stats.dentroPct, "%"] })] })] }), _jsx("div", { className: "h-8 w-px bg-border", "aria-hidden": true }), _jsxs("div", { className: "min-w-[104px]", children: [_jsxs("p", { className: "flex items-center gap-1.5 text-[11px] text-muted-foreground", children: [_jsx("span", { className: "h-1.5 w-1.5 rounded-full bg-red-500", "aria-hidden": true }), t('painel.logistica.carregamentos.status.fora')] }), _jsxs("p", { className: "text-lg font-semibold tabular-nums text-red-700 leading-tight", children: [stats.fora, _jsxs("span", { className: "ml-1.5 text-xs font-medium text-muted-foreground", children: [stats.foraPct, "%"] })] })] }), _jsx("div", { className: "h-8 w-px bg-border", "aria-hidden": true }), _jsxs("div", { className: "min-w-[64px]", children: [_jsx("p", { className: "text-[11px] text-muted-foreground", children: t('painel.logistica.carregamentos.stats.total') }), _jsx("p", { className: "text-lg font-semibold tabular-nums text-foreground leading-tight", children: stats.total })] })] })] }));
}
