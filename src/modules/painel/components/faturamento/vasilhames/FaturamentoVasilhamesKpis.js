import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useTranslation } from 'react-i18next';
import { Warehouse, CircleDollarSign, Container, AlertTriangle } from 'lucide-react';
import { Card, CardHeader, CardDescription } from '@shared/components/ui/card';
import { formatCurrency } from '@transbordo/lib/format';
import { fromCents } from '@painel/lib/faturamentoEmbalados';
export default function FaturamentoVasilhamesKpis({ totals }) {
    const { t } = useTranslation();
    const safe = totals || {
        armazenagemCents: 0,
        totalCents: 0,
        pendencias: 0,
        quantidade: 0,
    };
    const items = [
        {
            key: 'quantidade',
            icon: Container,
            value: String(safe.quantidade || 0),
            badge: 'bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-200',
        },
        {
            key: 'armazenagem',
            icon: Warehouse,
            value: formatCurrency(fromCents(safe.armazenagemCents || 0)),
            badge: 'bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-200',
        },
        {
            key: 'total',
            icon: CircleDollarSign,
            value: formatCurrency(fromCents(safe.totalCents || 0)),
            badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200',
        },
    ];
    return (_jsxs("div", { className: "space-y-1.5", children: [_jsx("div", { className: "grid grid-cols-1 sm:grid-cols-3 gap-2.5", children: items.map(({ key, icon: Icon, value, badge }) => (_jsx(Card, { className: "shadow-sm", children: _jsxs(CardHeader, { className: "py-2.5 px-3.5 space-y-1.5", children: [_jsxs("div", { className: "flex items-center justify-between gap-2", children: [_jsx(CardDescription, { className: "text-[10px] font-semibold uppercase tracking-wider leading-tight", children: t(`painel.faturamentoVasilhames.kpis.${key}`) }), _jsx(Icon, { className: "w-3.5 h-3.5 text-muted-foreground shrink-0" })] }), _jsx("span", { className: `inline-flex w-fit items-center rounded-md px-2 py-0.5 text-sm font-semibold tabular-nums ${badge}`, children: value })] }) }, key))) }), safe.pendencias > 0 ? (_jsxs("p", { className: "text-xs text-amber-700 dark:text-amber-400 inline-flex items-center gap-1.5", children: [_jsx(AlertTriangle, { className: "h-3.5 w-3.5" }), t('painel.faturamentoVasilhames.kpis.pendencias', {
                        count: safe.pendencias,
                    })] })) : null] }));
}
