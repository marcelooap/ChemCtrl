import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { Label } from '@shared/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from '@shared/components/ui/select';
import { formatCurrency } from '@transbordo/lib/format';
import { formatTarifaRate } from '@painel/lib/faturamentoTarifas';
import { CAPACIDADE_ORIGEM, STATUS_NO_PATIO, } from '@painel/lib/faturamentoVasilhames';
import { CAPACIDADES_NOMINAIS_PADRAO } from '@painel/lib/vasilhamesCapacidadeNominal';
import { Can } from '@industrializacao/lib/rbac/Can';
function formatDateBR(iso) {
    const s = String(iso || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s))
        return '—';
    const [y, m, d] = s.split('-');
    return `${d}/${m}/${y}`;
}
function formatVolume(value) {
    const n = Number(value);
    if (!Number.isFinite(n))
        return '—';
    return `${n.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} L`;
}
function InfoItem({ label, value }) {
    return (_jsxs("div", { className: "space-y-0.5", children: [_jsx("p", { className: "text-[11px] uppercase tracking-wide text-muted-foreground font-medium", children: label }), _jsx("p", { className: "text-sm text-foreground break-words", children: value ?? '—' })] }));
}
function SectionTitle({ children }) {
    return _jsx("p", { className: "text-xs font-semibold text-foreground", children: children });
}
function origemCapacidadeLabel(t, origem) {
    if (origem === CAPACIDADE_ORIGEM.CADASTRADA) {
        return t('painel.faturamentoVasilhames.modal.origemCadastrada');
    }
    if (origem === CAPACIDADE_ORIGEM.HISTORICO) {
        return t('painel.faturamentoVasilhames.modal.origemHistorico');
    }
    if (origem === CAPACIDADE_ORIGEM.MANUAL) {
        return t('painel.faturamentoVasilhames.modal.origemManual');
    }
    return t('painel.faturamentoVasilhames.modal.origemNaoIdentificada');
}
export default function FaturamentoVasilhamesDetalheModal({ row, open, onOpenChange, savingCapacidade = false, onSaveCapacidade, }) {
    const { t } = useTranslation();
    const [capacidadeManual, setCapacidadeManual] = useState('');
    useEffect(() => {
        if (!row) {
            setCapacidadeManual('');
            return;
        }
        setCapacidadeManual(row.capacidadeNominal != null ? String(row.capacidadeNominal) : '');
    }, [row]);
    if (!row)
        return null;
    const dash = t('painel.faturamentoVasilhames.table.dash');
    const segments = row.armazenagemSegments || [];
    const needsCapacidade = row.capacidadeOrigem === CAPACIDADE_ORIGEM.NAO_IDENTIFICADA ||
        row.capacidadeNominal == null;
    const noPatio = row.status === STATUS_NO_PATIO;
    const handleSave = async () => {
        if (!capacidadeManual)
            return;
        await onSaveCapacidade?.(row, Number(capacidadeManual));
    };
    return (_jsx(Dialog, { open: open, onOpenChange: onOpenChange, children: _jsxs(DialogContent, { className: "max-w-2xl max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: t('painel.faturamentoVasilhames.modal.title') }) }), _jsxs("div", { className: "space-y-5 py-2", children: [_jsxs("div", { children: [_jsx(SectionTitle, { children: t('painel.faturamentoVasilhames.modal.sectionGeral') }), _jsxs("div", { className: "mt-3 grid grid-cols-1 sm:grid-cols-2 gap-4", children: [_jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.id'), value: row.id }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.placa'), value: row.placa || dash }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.barril'), value: row.barril || dash }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.codigo'), value: row.codigo || dash }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.produto'), value: row.produto || dash }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.cliente'), value: row.cliente || dash }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.volumeAtual'), value: formatVolume(row.volumeAtual) }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.origem'), value: row.origemRegistro || dash }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.dataEnvase'), value: formatDateBR(row.dataEnvase) }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.dataSaida'), value: formatDateBR(row.dataSaida) }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.status'), value: noPatio
                                                ? t('painel.faturamentoVasilhames.table.noPatio')
                                                : t('painel.faturamentoVasilhames.table.expedido') }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.qtdArmazenada'), value: formatVolume(row.volumeAtual) })] })] }), _jsxs("div", { className: "rounded-lg border border-border p-4 space-y-3", children: [_jsx(SectionTitle, { children: t('painel.faturamentoVasilhames.modal.sectionCapacidade') }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.capacidadeAtual'), value: row.capacidadeNominal != null
                                        ? formatVolume(row.capacidadeNominal)
                                        : t('painel.faturamentoVasilhames.modal.origemNaoIdentificada') }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.origemCapacidade'), value: origemCapacidadeLabel(t, row.capacidadeOrigem) }), needsCapacidade ? (_jsx(Can, { permission: "painel_faturamento.edit", children: _jsxs("div", { className: "space-y-2 pt-1", children: [_jsx(Label, { className: "text-[11px] text-muted-foreground", children: t('painel.faturamentoVasilhames.modal.definirCapacidade') }), _jsxs("div", { className: "flex flex-wrap items-end gap-2", children: [_jsxs(Select, { value: capacidadeManual || undefined, onValueChange: setCapacidadeManual, children: [_jsx(SelectTrigger, { className: "w-[180px]", children: _jsx(SelectValue, { placeholder: t('painel.faturamentoVasilhames.modal.selecioneCapacidade') }) }), _jsx(SelectContent, { children: CAPACIDADES_NOMINAIS_PADRAO.map((cap) => (_jsx(SelectItem, { value: String(cap), children: formatVolume(cap) }, cap))) })] }), _jsx(Button, { type: "button", onClick: handleSave, disabled: !capacidadeManual || savingCapacidade, children: savingCapacidade
                                                            ? t('painel.faturamentoVasilhames.modal.savingCapacidade')
                                                            : t('painel.faturamentoVasilhames.modal.saveCapacidade') })] }), _jsx("p", { className: "text-[11px] text-muted-foreground", children: t('painel.faturamentoVasilhames.modal.capacidadeHint') })] }) })) : null] }), _jsxs("div", { className: "rounded-lg border border-border p-4 space-y-3", children: [_jsx(SectionTitle, { children: t('painel.faturamentoVasilhames.modal.memoriaTitulo') }), needsCapacidade ? (_jsx("p", { className: "text-sm text-amber-700 dark:text-amber-400", children: t('painel.faturamentoVasilhames.modal.memoriaSemCapacidade') })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-4", children: [_jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.capacidadeNominal'), value: formatVolume(row.capacidadeNominal) }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.volumeAtual'), value: formatVolume(row.volumeAtual) }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.dataInicial'), value: formatDateBR(segments[0]?.from || row.detail?.periodFrom || row.dataEnvase) }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.dataFinal'), value: formatDateBR(segments[segments.length - 1]?.toInclusive ||
                                                        row.detail?.periodTo ||
                                                        row.dataSaida) }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.diasFaturados'), value: String(row.diasPatio ?? 0) }), _jsx(InfoItem, { label: t('painel.faturamentoVasilhames.modal.valorTotal'), value: formatCurrency(row.total) })] }), segments.length > 0 ? (_jsx("div", { className: "overflow-x-auto rounded-lg border border-border", children: _jsxs("table", { className: "w-full text-xs", children: [_jsx("thead", { className: "bg-muted/50 text-muted-foreground", children: _jsxs("tr", { children: [_jsx("th", { className: "px-3 py-2 text-left font-medium", children: t('painel.faturamentoVasilhames.modal.periodo') }), _jsx("th", { className: "px-3 py-2 text-right font-medium", children: t('painel.faturamentoVasilhames.modal.dias') }), _jsx("th", { className: "px-3 py-2 text-right font-medium", children: t('painel.faturamentoVasilhames.modal.tarifaDiaria') }), _jsx("th", { className: "px-3 py-2 text-left font-medium", children: t('painel.faturamentoVasilhames.modal.vigencia') }), _jsx("th", { className: "px-3 py-2 text-right font-medium", children: t('painel.faturamentoVasilhames.modal.subtotal') })] }) }), _jsxs("tbody", { children: [segments.map((seg) => (_jsxs("tr", { className: "border-t border-border", children: [_jsxs("td", { className: "px-3 py-2", children: [formatDateBR(seg.from), " a ", formatDateBR(seg.toInclusive)] }), _jsx("td", { className: "px-3 py-2 text-right tabular-nums", children: seg.days }), _jsx("td", { className: "px-3 py-2 text-right tabular-nums", children: formatTarifaRate(seg.dailyRate) }), _jsxs("td", { className: "px-3 py-2", children: [formatDateBR(seg.vigencia_inicio), seg.vigencia_fim
                                                                                ? ` – ${formatDateBR(seg.vigencia_fim)}`
                                                                                : ''] }), _jsx("td", { className: "px-3 py-2 text-right tabular-nums", children: formatCurrency((seg.cents || 0) / 100) })] }, `${seg.from}-${seg.toExclusive}`))), _jsxs("tr", { className: "border-t border-border bg-muted/30 font-semibold", children: [_jsx("td", { className: "px-3 py-2", children: t('painel.faturamentoVasilhames.modal.total') }), _jsx("td", { className: "px-3 py-2 text-right tabular-nums", children: row.diasPatio }), _jsx("td", { className: "px-3 py-2" }), _jsx("td", { className: "px-3 py-2" }), _jsx("td", { className: "px-3 py-2 text-right tabular-nums", children: formatCurrency(row.total) })] })] })] }) })) : null, segments.length === 1 ? (_jsx("p", { className: "text-xs text-muted-foreground", children: t('painel.faturamentoVasilhames.modal.formula', {
                                                days: segments[0].days,
                                                rate: formatTarifaRate(segments[0].dailyRate),
                                                total: formatCurrency(row.total),
                                            }) })) : null] }))] })] }), _jsx(DialogFooter, { children: _jsx(Button, { type: "button", variant: "outline", onClick: () => onOpenChange?.(false), children: t('painel.faturamentoVasilhames.modal.close') }) })] }) }));
}
