import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { formatCurrency } from '@transbordo/lib/format';
import { formatTarifaRate } from '@painel/lib/faturamentoTarifas';
import { ORIGEM_ENTRADA, ORIGEM_ESTOQUE, fromCents, } from '@painel/lib/faturamentoEmbalados';
function formatDateBR(iso) {
    const s = String(iso || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s))
        return '—';
    const [y, m, d] = s.split('-');
    return `${d}/${m}/${y}`;
}
function InfoItem({ label, value }) {
    return (_jsxs("div", { className: "space-y-0.5", children: [_jsx("p", { className: "text-[11px] uppercase tracking-wide text-muted-foreground font-medium", children: label }), _jsx("p", { className: "text-sm text-foreground break-words", children: value ?? '—' })] }));
}
function SectionTitle({ children }) {
    return _jsx("p", { className: "text-xs font-semibold text-foreground", children: children });
}
export default function FaturamentoDetalheModal({ row, open, onOpenChange }) {
    const { t } = useTranslation();
    if (!row)
        return null;
    const isEntrada = row.origem === ORIGEM_ENTRADA;
    const isEstoque = row.origem === ORIGEM_ESTOQUE;
    const dash = t('painel.faturamento.table.dash');
    const segments = row.armazenagemSegments || row.detail?.armazenagemSegments || [];
    const detail = row.detail || {};
    const saidas = detail.saidas || [];
    const title = isEstoque
        ? t('painel.faturamento.modal.titleEstoque')
        : isEntrada
            ? t('painel.faturamento.modal.titleEntrada')
            : t('painel.faturamento.modal.titleSaida');
    return (_jsx(Dialog, { open: open, onOpenChange: onOpenChange, children: _jsxs(DialogContent, { className: "max-w-2xl max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: title }) }), _jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-4 py-2", children: [_jsx(InfoItem, { label: t('painel.faturamento.modal.id'), value: row.id }), _jsx(InfoItem, { label: isEstoque || isEntrada
                                ? t('painel.faturamento.modal.dataEntrada')
                                : t('painel.faturamento.modal.dataCarregamento'), value: formatDateBR(row.data) }), _jsx(InfoItem, { label: t('painel.faturamento.modal.cliente'), value: row.cliente }), _jsx(InfoItem, { label: t('painel.faturamento.modal.codigo'), value: row.codigo }), _jsx(InfoItem, { label: t('painel.faturamento.modal.produto'), value: row.produto }), _jsx(InfoItem, { label: t('painel.faturamento.modal.lote'), value: row.lote }), _jsx(InfoItem, { label: t('painel.faturamento.modal.local'), value: row.local || dash }), isEntrada ? (_jsxs(_Fragment, { children: [_jsx(InfoItem, { label: t('painel.faturamento.modal.quantidadeRecebida'), value: row.quantidadeRecebida != null ? String(row.quantidadeRecebida) : dash }), _jsx(InfoItem, { label: t('painel.faturamento.modal.qtdPaletes'), value: row.paletes != null ? String(row.paletes) : dash })] })) : null, !isEntrada && !isEstoque ? (_jsxs(_Fragment, { children: [_jsx(InfoItem, { label: t('painel.faturamento.modal.embalagens'), value: row.embalagens != null ? String(row.embalagens) : dash }), _jsx(InfoItem, { label: t('painel.faturamento.modal.capacidade'), value: row.capacidade != null ? String(row.capacidade) : dash }), _jsx(InfoItem, { label: t('painel.faturamento.modal.paletesCalc'), value: row.paletesMovimentacao != null || row.paletes != null
                                        ? String(row.paletesMovimentacao ?? row.paletes)
                                        : dash })] })) : null, !isEstoque ? (_jsxs(_Fragment, { children: [_jsx(InfoItem, { label: t('painel.faturamento.modal.valorUnitarioMov'), value: row.valorUnitarioMov != null
                                        ? formatTarifaRate(row.valorUnitarioMov)
                                        : dash }), _jsx(InfoItem, { label: t('painel.faturamento.modal.valorTotalMov'), value: row.movimentacao != null ? formatCurrency(row.movimentacao) : dash })] })) : null, _jsx(InfoItem, { label: t('painel.faturamento.modal.diasArmazenagem'), value: row.armazenagemDays != null ? String(row.armazenagemDays) : dash }), _jsx(InfoItem, { label: t('painel.faturamento.modal.valorDiario'), value: row.valorDiario != null ? formatTarifaRate(row.valorDiario) : dash }), _jsx(InfoItem, { label: t('painel.faturamento.modal.valorArmazenagem'), value: row.armazenagem != null ? formatCurrency(row.armazenagem) : dash }), _jsx(InfoItem, { label: t('painel.faturamento.modal.valorTotal'), value: row.total != null ? formatCurrency(row.total) : dash })] }), isEstoque ? (_jsxs("div", { className: "rounded-lg border border-border bg-muted/30 p-3 space-y-3", children: [_jsx(SectionTitle, { children: t('painel.faturamento.modal.composicaoTitle') }), _jsxs("div", { className: "space-y-1.5", children: [_jsx("p", { className: "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground", children: t('painel.faturamento.modal.saldoEntrada') }), _jsx("p", { className: "text-xs text-muted-foreground", children: t('painel.faturamento.modal.saldoEntradaDetail', {
                                        paletes: detail.qtdPaletesEntrada ?? dash,
                                        date: formatDateBR(detail.dataEntrada),
                                    }) })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx("p", { className: "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground", children: t('painel.faturamento.modal.saldoSaida') }), _jsx("p", { className: "text-xs text-muted-foreground", children: t('painel.faturamento.modal.saldoSaidaTotal', {
                                        paletes: detail.paletesSaida ?? 0,
                                    }) }), saidas.length > 0 ? (_jsx("ul", { className: "space-y-1 pl-1", children: saidas.map((s, idx) => (_jsx("li", { className: "text-xs text-muted-foreground", children: t('painel.faturamento.modal.saldoSaidaItem', {
                                            paletes: s.paletes,
                                            date: formatDateBR(s.data),
                                            id: s.saidaId || dash,
                                        }) }, `${s.data}-${s.saidaId || idx}`))) })) : (_jsx("p", { className: "text-xs text-muted-foreground", children: t('painel.faturamento.modal.saldoSaidaEmpty') }))] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx("p", { className: "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground", children: t('painel.faturamento.modal.saldoRemanescente') }), _jsx("p", { className: "text-xs text-foreground font-medium", children: t('painel.faturamento.modal.saldoRemanescenteDetail', {
                                        paletes: detail.paletesRemanescentes ?? row.paletes ?? dash,
                                    }) })] }), _jsxs("div", { className: "space-y-1.5 border-t border-border pt-3", children: [_jsx("p", { className: "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground", children: t('painel.faturamento.modal.memoriaCalculo') }), _jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-2", children: [_jsx(InfoItem, { label: t('painel.faturamento.modal.periodoApuracao'), value: `${formatDateBR(detail.periodFrom)} → ${formatDateBR(detail.periodTo)}` }), _jsx(InfoItem, { label: t('painel.faturamento.modal.local'), value: row.local || dash }), _jsx(InfoItem, { label: t('painel.faturamento.modal.valorDiario'), value: row.valorDiario != null ? formatTarifaRate(row.valorDiario) : dash }), _jsx(InfoItem, { label: t('painel.faturamento.modal.qtdPaletes'), value: detail.paletesRemanescentes != null
                                                ? String(detail.paletesRemanescentes)
                                                : dash }), _jsx(InfoItem, { label: t('painel.faturamento.modal.diasArmazenagem'), value: row.armazenagemDays != null ? String(row.armazenagemDays) : dash }), _jsx(InfoItem, { label: t('painel.faturamento.modal.valorArmazenagem'), value: row.armazenagem != null ? formatCurrency(row.armazenagem) : dash })] }), segments.length > 0 ? (_jsx("ul", { className: "space-y-1 pt-1", children: segments.map((seg, idx) => (_jsxs("li", { className: "text-xs text-muted-foreground", children: [t('painel.faturamento.modal.segment', {
                                                paletes: seg.paletes,
                                                days: seg.days,
                                                rate: formatTarifaRate(seg.dailyRate),
                                                total: formatCurrency(fromCents(seg.cents)),
                                            }), ' ', _jsxs("span", { className: "opacity-70", children: ["(", formatDateBR(seg.from), " \u2192", ' ', formatDateBR(seg.toInclusive || seg.toExclusive), ")"] })] }, `${seg.from}-${idx}`))) })) : null] })] })) : (_jsxs("div", { className: "rounded-lg border border-border bg-muted/30 p-3 space-y-2", children: [_jsx(SectionTitle, { children: t('painel.faturamento.modal.breakdown') }), row.movimentacao != null ? (_jsx("p", { className: "text-xs text-muted-foreground", children: isEntrada
                                ? t('painel.faturamento.modal.formulaMovEntrada', {
                                    paletes: row.paletes ?? '—',
                                    rate: formatTarifaRate(row.valorUnitarioMov),
                                    total: formatCurrency(row.movimentacao),
                                })
                                : t('painel.faturamento.modal.formulaMovSaida', {
                                    embalagens: row.embalagens ?? '—',
                                    capacidade: row.capacidade ?? '—',
                                    paletes: row.paletesMovimentacao ?? row.paletes ?? '—',
                                    rate: formatTarifaRate(row.valorUnitarioMov),
                                    total: formatCurrency(row.movimentacao),
                                }) })) : null, segments.length > 0 ? (_jsx("ul", { className: "space-y-1", children: segments.map((seg, idx) => (_jsxs("li", { className: "text-xs text-muted-foreground", children: [t('painel.faturamento.modal.segment', {
                                        paletes: seg.paletes,
                                        days: seg.days,
                                        rate: formatTarifaRate(seg.dailyRate),
                                        total: formatCurrency(fromCents(seg.cents)),
                                    }), ' ', _jsxs("span", { className: "opacity-70", children: ["(", formatDateBR(seg.from), " \u2192", ' ', formatDateBR(seg.toInclusive || seg.toExclusive), ")"] })] }, `${seg.from}-${idx}`))) })) : row.armazenagem == null ? (_jsx("p", { className: "text-xs text-muted-foreground", children: dash })) : null] })), (row.pendencias || []).length > 0 ? (_jsxs("div", { className: "rounded-lg border border-amber-200 bg-amber-50/60 dark:bg-amber-950/30 dark:border-amber-900 p-3 space-y-1", children: [_jsx("p", { className: "text-xs font-semibold text-amber-800 dark:text-amber-200", children: t('painel.faturamento.modal.pendencias') }), _jsx("ul", { className: "list-disc pl-4 space-y-0.5", children: row.pendencias.map((p) => (_jsx("li", { className: "text-xs text-amber-800 dark:text-amber-200", children: t(`painel.faturamento.modal.pendencia.${p}`, { defaultValue: p }) }, p))) })] })) : null, _jsx(DialogFooter, { children: _jsx(Button, { type: "button", variant: "outline", onClick: () => onOpenChange?.(false), children: t('painel.faturamento.modal.close') }) })] }) }));
}
