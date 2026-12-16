import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, AlertTriangle, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { RowActionButton } from '@shared/components/ui/RowActionButton';
import { formatCurrency } from '@transbordo/lib/format';
import { STATUS_NO_PATIO } from '@painel/lib/faturamentoVasilhames';
const PAGE_SIZE = 25;
function formatDateBR(iso) {
    const s = String(iso || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s))
        return null;
    const [y, m, d] = s.split('-');
    return `${d}/${m}/${y}`;
}
function formatVolume(value) {
    const n = Number(value);
    if (!Number.isFinite(n))
        return null;
    return `${n.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} L`;
}
export default function FaturamentoVasilhamesTabela({ rows = [], onView }) {
    const { t } = useTranslation();
    const [page, setPage] = useState(1);
    const [sortKey, setSortKey] = useState('data');
    const [sortDir, setSortDir] = useState('desc');
    const sorted = useMemo(() => {
        const list = [...rows];
        list.sort((a, b) => {
            let av;
            let bv;
            if (sortKey === 'total') {
                av = a.totalCents || 0;
                bv = b.totalCents || 0;
            }
            else if (sortKey === 'cliente') {
                av = String(a.cliente || '').toLowerCase();
                bv = String(b.cliente || '').toLowerCase();
            }
            else if (sortKey === 'produto') {
                av = String(a.produto || '').toLowerCase();
                bv = String(b.produto || '').toLowerCase();
            }
            else if (sortKey === 'dias') {
                av = a.diasPatio || 0;
                bv = b.diasPatio || 0;
            }
            else {
                av = String(a.dataEnvase || a.data || '');
                bv = String(b.dataEnvase || b.data || '');
            }
            if (av < bv)
                return sortDir === 'asc' ? -1 : 1;
            if (av > bv)
                return sortDir === 'asc' ? 1 : -1;
            return 0;
        });
        return list;
    }, [rows, sortKey, sortDir]);
    const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    const pageRows = sorted.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
    const dash = t('painel.faturamentoVasilhames.table.dash');
    const toggleSort = (key) => {
        if (sortKey === key) {
            setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
        }
        else {
            setSortKey(key);
            setSortDir(key === 'data' || key === 'total' || key === 'dias' ? 'desc' : 'asc');
        }
        setPage(1);
    };
    const SortHeader = ({ id, label }) => (_jsxs("button", { type: "button", onClick: () => toggleSort(id), className: "inline-flex items-center gap-1 hover:text-foreground", children: [label, sortKey === id ? (_jsx("span", { className: "text-[10px]", children: sortDir === 'asc' ? '↑' : '↓' })) : null] }));
    return (_jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm overflow-hidden flex flex-col", children: [_jsxs("div", { className: "shrink-0 px-5 py-3 border-b border-border", children: [_jsx("h2", { className: "text-sm font-semibold text-foreground", children: t('painel.faturamentoVasilhames.table.title') }), _jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: t('painel.faturamentoVasilhames.table.count', { count: rows.length }) })] }), _jsx("div", { className: "overflow-x-auto", children: rows.length === 0 ? (_jsx("div", { className: "flex items-center justify-center p-8", children: _jsx("p", { className: "text-sm text-muted-foreground", children: t('painel.faturamentoVasilhames.table.empty') }) })) : (_jsxs("table", { className: "w-max min-w-full text-sm", children: [_jsx("thead", { className: "bg-muted/80 text-xs text-muted-foreground", children: _jsxs("tr", { children: [_jsx("th", { className: "px-3 py-2.5 text-left font-medium whitespace-nowrap", children: t('painel.faturamentoVasilhames.table.id') }), _jsx("th", { className: "px-3 py-2.5 text-left font-medium whitespace-nowrap", children: _jsx(SortHeader, { id: "data", label: t('painel.faturamentoVasilhames.table.dataEnvase') }) }), _jsx("th", { className: "px-3 py-2.5 text-left font-medium whitespace-nowrap", children: t('painel.faturamentoVasilhames.table.placa') }), _jsx("th", { className: "px-3 py-2.5 text-left font-medium whitespace-nowrap", children: t('painel.faturamentoVasilhames.table.barril') }), _jsx("th", { className: "px-3 py-2.5 text-left font-medium whitespace-nowrap", children: t('painel.faturamentoVasilhames.table.cod') }), _jsx("th", { className: "px-3 py-2.5 text-left font-medium whitespace-nowrap", children: _jsx(SortHeader, { id: "produto", label: t('painel.faturamentoVasilhames.table.produto') }) }), _jsx("th", { className: "px-3 py-2.5 text-left font-medium whitespace-nowrap", children: _jsx(SortHeader, { id: "cliente", label: t('painel.faturamentoVasilhames.table.cliente') }) }), _jsx("th", { className: "px-3 py-2.5 text-right font-medium whitespace-nowrap", children: t('painel.faturamentoVasilhames.table.loteVolume') }), _jsx("th", { className: "px-3 py-2.5 text-left font-medium whitespace-nowrap", children: t('painel.faturamentoVasilhames.table.status') }), _jsx("th", { className: "px-3 py-2.5 text-left font-medium whitespace-nowrap", children: t('painel.faturamentoVasilhames.table.dataSaida') }), _jsx("th", { className: "px-3 py-2.5 text-right font-medium whitespace-nowrap", children: _jsx(SortHeader, { id: "dias", label: t('painel.faturamentoVasilhames.table.diasPatio') }) }), _jsx("th", { className: "px-3 py-2.5 text-right font-medium whitespace-nowrap", children: _jsx(SortHeader, { id: "total", label: t('painel.faturamentoVasilhames.table.total') }) }), _jsx("th", { className: "px-3 py-2.5 text-center font-medium whitespace-nowrap", children: t('painel.faturamentoVasilhames.table.acoes') })] }) }), _jsx("tbody", { children: pageRows.map((row) => {
                                const pending = (row.pendencias || []).length > 0;
                                const pendingTitle = pending
                                    ? t('painel.faturamentoVasilhames.table.capacidadeNaoIdentificada')
                                    : '';
                                const noPatio = row.status === STATUS_NO_PATIO;
                                return (_jsxs("tr", { className: `border-t border-border hover:bg-muted/30 ${pending ? 'bg-amber-50/40 dark:bg-amber-950/20' : ''}`, children: [_jsx("td", { className: "px-3 py-2.5 whitespace-nowrap", children: _jsxs("span", { className: "inline-flex items-center gap-1.5", children: [_jsx("span", { className: "font-semibold text-primary", title: row.registroId || row.id, children: row.id || dash }), pending ? (_jsx(AlertTriangle, { className: "h-3.5 w-3.5 text-amber-600 shrink-0", title: pendingTitle, "aria-label": pendingTitle })) : null] }) }), _jsx("td", { className: "px-3 py-2.5 whitespace-nowrap tabular-nums", children: formatDateBR(row.dataEnvase) || dash }), _jsx("td", { className: "px-3 py-2.5 whitespace-nowrap", children: row.placa || dash }), _jsx("td", { className: "px-3 py-2.5 whitespace-nowrap", children: row.barril || dash }), _jsx("td", { className: "px-3 py-2.5 whitespace-nowrap", children: row.codigo || dash }), _jsx("td", { className: "px-3 py-2.5 whitespace-nowrap", children: row.produto || dash }), _jsx("td", { className: "px-3 py-2.5 whitespace-nowrap", children: row.cliente || dash }), _jsx("td", { className: "px-3 py-2.5 text-right whitespace-nowrap tabular-nums", children: formatVolume(row.loteVolume) || dash }), _jsx("td", { className: "px-3 py-2.5 whitespace-nowrap", children: _jsx("span", { className: `inline-flex px-2 py-0.5 rounded-md text-[11px] font-medium ${noPatio
                                                    ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200'
                                                    : 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200'}`, children: noPatio
                                                    ? t('painel.faturamentoVasilhames.table.noPatio')
                                                    : t('painel.faturamentoVasilhames.table.expedido') }) }), _jsx("td", { className: "px-3 py-2.5 whitespace-nowrap tabular-nums", children: formatDateBR(row.dataSaida) || dash }), _jsx("td", { className: "px-3 py-2.5 text-right whitespace-nowrap tabular-nums", children: row.diasPatio ?? dash }), _jsx("td", { className: "px-3 py-2.5 text-right whitespace-nowrap", children: pending ? (_jsx("span", { className: "text-muted-foreground", children: dash })) : (_jsx("span", { className: "inline-flex items-center rounded-md bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200", children: formatCurrency(row.total) })) }), _jsx("td", { className: "px-3 py-2.5 text-center", children: _jsx(RowActionButton, { title: t('painel.faturamentoVasilhames.table.view'), onClick: () => onView?.(row), children: _jsx(Eye, {}) }) })] }, row.key));
                            }) })] })) }), sorted.length > PAGE_SIZE ? (_jsxs("div", { className: "shrink-0 border-t border-border px-4 py-2.5 flex items-center justify-between gap-3", children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('painel.faturamentoVasilhames.pagination.page', {
                            page: safePage,
                            total: totalPages,
                        }) }), _jsxs("div", { className: "flex items-center gap-2", children: [_jsxs(Button, { type: "button", variant: "outline", size: "sm", disabled: safePage <= 1, onClick: () => setPage((p) => Math.max(1, p - 1)), className: "gap-1", children: [_jsx(ChevronLeft, { className: "h-3.5 w-3.5" }), t('painel.faturamentoVasilhames.pagination.prev')] }), _jsxs(Button, { type: "button", variant: "outline", size: "sm", disabled: safePage >= totalPages, onClick: () => setPage((p) => Math.min(totalPages, p + 1)), className: "gap-1", children: [t('painel.faturamentoVasilhames.pagination.next'), _jsx(ChevronRight, { className: "h-3.5 w-3.5" })] })] })] })) : null] }));
}
