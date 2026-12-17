import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Calendar, FileDown, History, Lock, Package, Scale, } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { brasiliaDateTime } from '@industrializacao/lib/brasilTime';
import { fmtDate } from '@/i18n/formatters';
import { formatMass, formatVolume } from '@transbordo/lib/format';
import { formatQty, listReservasForChave, } from '@painel/lib/materialReservas';
import { ORIGEM_INDUSTRIALIZACAO, generateVasilhameBoleta, isVasilhameReservaChave, } from '@painel/lib/vasilhameReservas';
import { useSubmitGuard } from '@shared/hooks/useSubmitGuard';
import { useToast } from '@shared/components/ui/use-toast';
const thClass = 'px-2 py-1.5 text-center text-[11px] font-medium text-muted-foreground uppercase bg-muted/40';
const tdClass = 'px-2 py-1.5 text-center align-middle text-sm border-t border-border whitespace-nowrap';
function SectionCard({ icon: Icon, title, children, action = null }) {
    return (_jsxs("section", { className: "rounded-xl border border-border/80 bg-card shadow-sm overflow-hidden", children: [_jsxs("div", { className: "flex items-center justify-between gap-3 border-b border-border/60 bg-muted/40 px-4 py-2.5", children: [_jsxs("div", { className: "flex items-center gap-2 min-w-0", children: [Icon ? (_jsx("span", { className: "inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary shrink-0", children: _jsx(Icon, { className: "h-3.5 w-3.5" }) })) : null, _jsx("h3", { className: "text-sm font-semibold text-foreground truncate", children: title })] }), action ? (_jsx("div", { className: "flex items-center gap-1.5 shrink-0", children: action })) : null] }), _jsx("div", { className: "p-4", children: children })] }));
}
function InfoField({ label, value, mono = false }) {
    const display = value === null || value === undefined || value === '' ? '—' : value;
    return (_jsxs("div", { className: "space-y-1", children: [_jsx("div", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground", children: label }), _jsx("div", { className: `text-sm text-foreground break-words ${mono ? 'font-semibold tabular-nums' : 'font-medium'}`, children: display })] }));
}
function StatusBadge({ active, activeLabel, removedLabel }) {
    return (_jsx("span", { className: `inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${active
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : 'bg-red-50 text-red-700 border-red-200'}`, children: active ? activeLabel : removedLabel }));
}
export default function ReservaViewModal({ open, onClose, row, reservas = [] }) {
    const { t, i18n } = useTranslation();
    const { toast } = useToast();
    const boletaGuard = useSubmitGuard();
    const handleGenerateBoleta = () => boletaGuard.run(async () => {
        try {
            await generateVasilhameBoleta(row);
        }
        catch (err) {
            console.error('[ReservaViewModal] boleta:', err);
            toast({
                variant: 'destructive',
                title: t('painel.comercial.reservarMaterial.vasilhames.boletaError'),
            });
        }
    });
    const historico = useMemo(() => {
        if (!row?.chave)
            return [];
        return listReservasForChave(reservas, row.chave, {
            clienteId: row.clienteId,
            clienteNome: row.clienteNome,
            produtoId: row.produtoId,
            produtoCodigo: row.codigo,
            produtoNome: row.produto,
            lote: row.lote,
            unidade: row.unidade,
        });
    }, [row, reservas]);
    if (!row)
        return null;
    const isVasilhame = isVasilhameReservaChave(row.chave);
    const produto = row.produto || '—';
    const cliente = row.clienteNome || '—';
    const subtitle = [produto, cliente].filter((v) => v && v !== '—').join(' · ') || '—';
    const headerBadge = isVasilhame
        ? row.displayId || null
        : row.lote && row.lote !== '—'
            ? row.lote
            : null;
    const saldoBloqueado = Math.round(Number(row.saldoBloqueadoLote) || 0);
    const bloqueioMotivos = Array.isArray(row.bloqueioMotivos)
        ? row.bloqueioMotivos.filter(Boolean)
        : [];
    const statusReservado = Boolean(row.reservado || row.saldoReservado > 0);
    const statusLabel = isVasilhame
        ? !statusReservado
            ? t('painel.comercial.reservarMaterial.vasilhames.status.livre')
            : row.reservaParcial
                ? t('painel.comercial.reservarMaterial.vasilhames.status.parcial', {
                    reserved: row.quantidadeReservada,
                    total: row.quantidadeEmbalagens,
                })
                : t('painel.comercial.reservarMaterial.vasilhames.status.reservado')
        : statusReservado
            ? t('painel.comercial.reservarMaterial.statusFilter.reservado')
            : t('painel.comercial.reservarMaterial.statusFilter.livre');
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && onClose(), children: _jsxs(DialogContent, { className: "w-[min(96vw,64rem)] max-w-[min(96vw,64rem)] max-h-[92vh] overflow-hidden flex flex-col gap-0 p-0", children: [_jsxs(DialogHeader, { className: "shrink-0 border-b border-border px-5 py-4 text-left space-y-1", children: [_jsxs(DialogTitle, { className: "flex items-center gap-3 flex-wrap text-base", children: [_jsx("span", { children: t('painel.comercial.reservarMaterial.viewTitle') }), headerBadge ? (_jsx("span", { className: "inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-slate-50 text-slate-700 border-slate-200", children: headerBadge })) : null, _jsx("span", { className: `inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${statusReservado
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : 'bg-slate-50 text-slate-600 border-slate-200'}`, children: statusLabel })] }), _jsx("p", { className: "text-sm text-muted-foreground", children: subtitle })] }), _jsxs("div", { className: "min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4", children: [_jsx(SectionCard, { icon: isVasilhame ? Scale : Package, title: t('painel.comercial.reservarMaterial.productSummary'), children: isVasilhame ? (_jsxs("div", { className: "space-y-4", children: [_jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3", children: [_jsx(InfoField, { label: t('painel.comercial.reservarMaterial.vasilhames.columns.id'), value: row.displayId, mono: true }), _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.vasilhames.columns.origem'), value: row.origem === ORIGEM_INDUSTRIALIZACAO
                                                    ? t('painel.comercial.reservarMaterial.vasilhames.origem.industrializacao')
                                                    : t('painel.comercial.reservarMaterial.vasilhames.origem.transbordo') }), _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.vasilhames.columns.placa'), value: row.placa, mono: true }), _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.vasilhames.columns.barril'), value: row.barril, mono: true }), _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.vasilhames.columns.status'), value: statusLabel })] }), _jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4", children: [_jsx(InfoField, { label: t('painel.comercial.reservarMaterial.columns.produto'), value: produto }), _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.columns.cliente'), value: cliente }), _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.vasilhames.columns.volume'), value: `${formatVolume(row.volume, { empty: '—' })} L`, mono: true }), _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.vasilhames.columns.massa'), value: `${formatMass(row.massa, { empty: '—' })} kg`, mono: true }), _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.vasilhames.columns.tara'), value: `${formatMass(row.tara, { empty: '—' })} kg`, mono: true }), _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.columns.fabricacao'), value: fmtDate(row.dataFabricacao, undefined, i18n.language) }), _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.columns.validade'), value: fmtDate(row.dataValidade, undefined, i18n.language) }), _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.columns.lote'), value: row.lote, mono: true }), row.lacres ? (_jsx("div", { className: "col-span-2 sm:col-span-3 lg:col-span-4", children: _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.columns.lacres'), value: row.lacres, mono: true }) })) : null] })] })) : (_jsxs("div", { className: "space-y-4", children: [_jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4", children: [_jsx(InfoField, { label: t('painel.comercial.reservarMaterial.columns.produto'), value: produto }), _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.columns.cliente'), value: cliente }), _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.columns.lote'), value: row.lote, mono: true }), _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.columns.unidade'), value: row.unidade }), _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.columns.saldoAtual'), value: `${formatQty(row.saldoAtual, row.unidade)} ${row.unidade}`, mono: true }), _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.columns.saldoReservado'), value: `${formatQty(row.saldoReservado, row.unidade)} ${row.unidade}`, mono: true }), saldoBloqueado > 0 ? (_jsx(InfoField, { label: t('painel.comercial.reservarMaterial.blockedBalance'), value: `${formatQty(saldoBloqueado, row.unidade)} ${row.unidade}`, mono: true })) : null, _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.columns.fabricacao'), value: fmtDate(row.dataFabricacao, undefined, i18n.language) }), _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.columns.validade'), value: fmtDate(row.dataValidade, undefined, i18n.language) }), row.lacres ? (_jsx("div", { className: "col-span-2 sm:col-span-3 lg:col-span-4", children: _jsx(InfoField, { label: t('painel.comercial.reservarMaterial.columns.lacres'), value: row.lacres, mono: true }) })) : null] }), _jsxs("div", { className: "rounded-lg border border-border bg-muted/30 px-4 py-3 flex flex-wrap justify-between gap-3 text-sm", children: [_jsxs("div", { className: "space-y-0.5", children: [_jsx("div", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground", children: t('painel.comercial.reservarMaterial.columns.saldoAtual') }), _jsxs("div", { className: "font-bold tabular-nums text-foreground", children: [formatQty(row.saldoAtual, row.unidade), " ", row.unidade] })] }), _jsxs("div", { className: "space-y-0.5", children: [_jsx("div", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground", children: t('painel.comercial.reservarMaterial.columns.reservado') }), _jsxs("div", { className: "font-bold tabular-nums text-primary", children: [formatQty(row.saldoReservado, row.unidade), " ", row.unidade] })] }), saldoBloqueado > 0 ? (_jsxs("div", { className: "space-y-0.5", children: [_jsx("div", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground", children: t('painel.comercial.reservarMaterial.blockedBalance') }), _jsxs("div", { className: "font-bold tabular-nums text-amber-700 dark:text-amber-400", children: [formatQty(saldoBloqueado, row.unidade), " ", row.unidade] })] })) : null, _jsxs("div", { className: "space-y-0.5 text-right", children: [_jsx("div", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground", children: t('painel.comercial.reservarMaterial.columns.saldoFinal') }), _jsxs("div", { className: "font-bold tabular-nums text-foreground", children: [formatQty(row.saldoFinal, row.unidade), " ", row.unidade] })] })] }), saldoBloqueado > 0 ? (_jsxs("div", { role: "status", className: "flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-100", children: [_jsx(Lock, { className: "mt-0.5 h-4 w-4 shrink-0" }), _jsxs("div", { className: "space-y-0.5", children: [_jsx("p", { className: "font-medium", children: t('painel.comercial.reservarMaterial.blockedBalanceNotice', { qty: `${formatQty(saldoBloqueado, row.unidade)} ${row.unidade}` }) }), bloqueioMotivos.length > 0 ? (_jsx("p", { className: "text-xs text-amber-800 dark:text-amber-200", children: t('painel.comercial.reservarMaterial.blockedBalanceReason', { reason: bloqueioMotivos.join(' · ') }) })) : null] })] })) : null] })) }), _jsx(SectionCard, { icon: History, title: t('painel.comercial.reservarMaterial.reservationsList'), action: historico.length > 0 ? (_jsx("span", { className: "rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold tabular-nums text-foreground/70", children: historico.length })) : null, children: historico.length === 0 ? (_jsx("div", { className: "rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground", children: t('painel.comercial.reservarMaterial.noReservations') })) : (_jsx("div", { className: "overflow-x-auto -mx-1", children: _jsxs("table", { className: "w-full border border-border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: thClass, children: t('painel.comercial.reservarMaterial.history.date') }), _jsx("th", { className: thClass, children: t('painel.comercial.reservarMaterial.history.requester') }), _jsx("th", { className: thClass, children: t('painel.comercial.reservarMaterial.history.user') }), _jsx("th", { className: thClass, children: t('painel.comercial.reservarMaterial.history.qty') }), _jsx("th", { className: thClass, children: t('painel.comercial.reservarMaterial.history.status') }), _jsx("th", { className: thClass, children: t('painel.comercial.reservarMaterial.history.removedBy') }), _jsx("th", { className: thClass, children: t('painel.comercial.reservarMaterial.history.notes') })] }) }), _jsx("tbody", { children: historico.map((r) => {
                                                const removed = r.status === 'removida';
                                                const unidade = r.unidade_medida || row.unidade;
                                                return (_jsxs("tr", { className: "hover:bg-muted/20", children: [_jsx("td", { className: `${tdClass} text-muted-foreground whitespace-nowrap`, children: _jsxs("span", { className: "inline-flex items-center justify-center gap-1", children: [_jsx(Calendar, { className: "h-3 w-3 opacity-60" }), brasiliaDateTime(r.created_at)] }) }), _jsx("td", { className: `${tdClass} font-medium text-foreground`, children: r.solicitante || '—' }), _jsx("td", { className: `${tdClass} text-foreground`, children: r.usuario_nome || '—' }), _jsx("td", { className: `${tdClass} font-semibold tabular-nums text-foreground`, children: String(unidade || '').toLowerCase() === 'emb'
                                                                ? `${Math.round(Number(r.quantidade) || 0)} emb.`
                                                                : `${formatQty(r.quantidade, unidade)} ${unidade || ''}`.trim() }), _jsx("td", { className: tdClass, children: _jsx(StatusBadge, { active: !removed, activeLabel: t('painel.comercial.reservarMaterial.status.active'), removedLabel: t('painel.comercial.reservarMaterial.status.removed') }) }), _jsx("td", { className: `${tdClass} text-muted-foreground whitespace-normal`, children: removed ? (_jsxs("div", { className: "space-y-0.5", children: [_jsx("div", { children: r.removido_por_nome || '—' }), _jsx("div", { className: "text-[11px]", children: brasiliaDateTime(r.removido_em) })] })) : ('—') }), _jsx("td", { className: `${tdClass} text-muted-foreground max-w-[220px] whitespace-normal`, children: _jsx("span", { className: "line-clamp-2 text-left inline-block w-full", children: removed
                                                                    ? r.motivo_remocao || r.observacao || '—'
                                                                    : r.observacao || '—' }) })] }, r.id));
                                            }) })] }) })) })] }), _jsxs("div", { className: "shrink-0 flex justify-end gap-2 border-t border-border px-5 py-3 bg-muted/20", children: [isVasilhame ? (_jsxs(Button, { type: "button", className: "gap-2", onClick: handleGenerateBoleta, disabled: boletaGuard.busy, children: [_jsx(FileDown, { className: "h-4 w-4" }), t('painel.comercial.reservarMaterial.vasilhames.actions.generateBoleta')] })) : null, _jsx(Button, { type: "button", variant: "outline", onClick: onClose, children: t('buttons.close') })] })] }) }));
}
