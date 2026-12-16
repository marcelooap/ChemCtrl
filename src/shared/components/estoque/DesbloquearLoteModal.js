import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { Label } from '@shared/components/ui/label';
import { Textarea } from '@shared/components/ui/textarea';
import { AlertTriangle, Check, Unlock } from 'lucide-react';
import { desbloquearLote, desbloquearSaldoLote } from '@industrializacao/lib/lotBlockRpc';
import { formatQuantidade, formatVolume } from '@transbordo/lib/format';
function InfoCell({ label, value }) {
    return (_jsxs("div", { className: "space-y-0.5 min-w-0", children: [_jsx("p", { className: "text-[11px] uppercase tracking-wide text-muted-foreground", children: label }), _jsx("p", { className: "text-sm font-medium text-foreground break-words", children: value || '—' })] }));
}
function formatDateTime(value) {
    if (!value)
        return '—';
    try {
        return new Date(value).toLocaleString('pt-BR');
    }
    catch {
        return String(value);
    }
}
function formatBloqueioLabel(b) {
    const un = b.unidade || 'L';
    const isL = String(un).toLowerCase() === 'l';
    const qtdFmt = isL
        ? `${formatVolume(Number(b.quantidade) || 0)} ${un}`
        : `${formatQuantidade(Number(b.quantidade) || 0)} ${un}`;
    if (b.tipo_local === 'embalado')
        return `Embalado · ${qtdFmt}`;
    if (b.tipo_local === 'tanque') {
        const vol = b.volume_l != null ? ` (${formatVolume(Number(b.volume_l))} L)` : '';
        return `Tanque · ${b.vasilhame_placa || 'Vasilhame'}${vol}`;
    }
    if (b.tipo_local === 'tanka') {
        const vol = b.volume_l != null ? ` (${formatVolume(Number(b.volume_l))} L)` : ` (${qtdFmt})`;
        return `Tanka · ${b.tanka_codigo || 'Tanka'}${vol}`;
    }
    return `Lote completo · ${qtdFmt}`;
}
/**
 * Modal de desbloqueio de lote (Admin).
 * Suporta desbloqueio total (Industrialização / legado) e desbloqueio granular por item bloqueado.
 */
export default function DesbloquearLoteModal({ open, onClose, onSuccess, item, moduloOrigem = 'industrializacao', bloqueiosAtivos = [], }) {
    const [justificativa, setJustificativa] = useState('');
    const [selectedIds, setSelectedIds] = useState(() => new Set());
    const [error, setError] = useState('');
    const [confirming, setConfirming] = useState(false);
    const [saving, setSaving] = useState(false);
    const savingRef = useRef(false);
    const itemKey = item?.estoque_produtos_id ?? item?.id;
    const hasGranular = Array.isArray(bloqueiosAtivos) && bloqueiosAtivos.length > 0;
    useEffect(() => {
        if (!open)
            return;
        setJustificativa('');
        setSelectedIds(new Set((bloqueiosAtivos || []).map((b) => String(b.id))));
        setError('');
        setConfirming(false);
        savingRef.current = false;
        setSaving(false);
    }, [open, itemKey, bloqueiosAtivos]);
    if (!item)
        return null;
    const produto = item.produto || item.mp_name || item.produto_nome || '—';
    const lote = item.lote || item.lot || '—';
    const motivoOriginal = item.bloqueio_motivo || bloqueiosAtivos?.[0]?.motivo || '—';
    const responsavel = item.bloqueado_por_nome || bloqueiosAtivos?.[0]?.bloqueado_por_nome || '—';
    const dataHora = formatDateTime(item.bloqueado_em || bloqueiosAtivos?.[0]?.bloqueado_em);
    const toggleId = (id) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            const k = String(id);
            if (next.has(k))
                next.delete(k);
            else
                next.add(k);
            return next;
        });
        setError('');
    };
    const handleConfirmClick = () => {
        const trimmed = justificativa.trim();
        if (!trimmed) {
            setError('Informe a justificativa do desbloqueio.');
            return;
        }
        if (hasGranular && selectedIds.size === 0) {
            setError('Selecione ao menos um bloqueio para liberar.');
            return;
        }
        setError('');
        setConfirming(true);
    };
    const handleSubmit = async () => {
        if (savingRef.current)
            return;
        const trimmed = justificativa.trim();
        if (!trimmed) {
            setError('Informe a justificativa do desbloqueio.');
            setConfirming(false);
            return;
        }
        if (!item.estoque_produtos_id) {
            setError('Identificação do estoque inválida.');
            setConfirming(false);
            return;
        }
        if (hasGranular && selectedIds.size === 0) {
            setError('Selecione ao menos um bloqueio para liberar.');
            setConfirming(false);
            return;
        }
        savingRef.current = true;
        setSaving(true);
        setError('');
        try {
            const result = hasGranular
                ? await desbloquearSaldoLote({
                    estoqueProdutosId: item.estoque_produtos_id,
                    bloqueioIds: [...selectedIds],
                    justificativa: trimmed,
                    moduloOrigem,
                })
                : await desbloquearLote({
                    estoqueProdutosId: item.estoque_produtos_id,
                    justificativa: trimmed,
                    moduloOrigem,
                });
            onSuccess?.(result, item);
            onClose?.();
        }
        catch (err) {
            setError(err?.message || 'Falha ao desbloquear o lote.');
            setConfirming(false);
        }
        finally {
            savingRef.current = false;
            setSaving(false);
        }
    };
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => { if (!v && !saving)
            onClose?.(); }, children: _jsxs(DialogContent, { className: "max-w-lg max-h-[90vh] flex flex-col", children: [_jsx(DialogHeader, { children: _jsxs(DialogTitle, { className: "flex items-center gap-2 text-base", children: [_jsx(Unlock, { className: "w-4 h-4 text-emerald-600" }), "Desbloquear lote"] }) }), _jsxs("div", { className: "space-y-4 overflow-y-auto pr-1", children: [_jsxs("div", { className: "grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted/30 p-3", children: [_jsx(InfoCell, { label: "Produto", value: produto }), _jsx(InfoCell, { label: "Lote", value: lote }), _jsx(InfoCell, { label: "Status atual", value: _jsx("span", { className: "inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800", children: "BLOQUEADO" }) }), _jsx(InfoCell, { label: "Respons\u00E1vel pelo bloqueio", value: responsavel }), _jsx("div", { className: "col-span-2", children: _jsx(InfoCell, { label: "Motivo do bloqueio original", value: motivoOriginal }) }), _jsx(InfoCell, { label: "Data e hor\u00E1rio do bloqueio", value: dataHora })] }), !confirming ? (_jsxs(_Fragment, { children: [hasGranular && (_jsxs("div", { className: "space-y-2", children: [_jsxs(Label, { className: "text-xs uppercase tracking-wide text-muted-foreground", children: ["Bloqueios ativos (", bloqueiosAtivos.length, ")"] }), _jsx("div", { className: "space-y-1.5 max-h-44 overflow-y-auto pr-0.5", children: bloqueiosAtivos.map((b) => {
                                                const checked = selectedIds.has(String(b.id));
                                                return (_jsxs("button", { type: "button", disabled: saving, onClick: () => toggleId(b.id), className: `w-full text-left flex items-start gap-2.5 rounded-lg border px-3 py-2 transition-colors ${checked
                                                        ? 'border-emerald-400 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/30'
                                                        : 'border-border bg-card hover:bg-muted/40'}`, children: [_jsx("span", { className: `mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${checked
                                                                ? 'border-emerald-600 bg-emerald-600 text-white'
                                                                : 'border-muted-foreground/40 bg-background'}`, children: checked && _jsx(Check, { className: "w-3 h-3 stroke-[3]" }) }), _jsxs("div", { className: "flex-1 min-w-0", children: [_jsx("p", { className: "text-sm font-medium text-foreground", children: formatBloqueioLabel(b) }), b.motivo && (_jsxs("p", { className: "text-xs text-muted-foreground truncate", children: ["Motivo: ", b.motivo] }))] })] }, b.id));
                                            }) })] })), _jsxs("div", { className: "space-y-2", children: [_jsxs(Label, { htmlFor: "desbloqueio-justificativa", children: ["Justificativa do desbloqueio ", _jsx("span", { className: "text-red-500", children: "*" })] }), _jsx(Textarea, { id: "desbloqueio-justificativa", value: justificativa, onChange: (e) => setJustificativa(e.target.value), placeholder: "Explique por que o lote est\u00E1 sendo liberado novamente (an\u00E1lise do CQ conclu\u00EDda, diverg\u00EAncia corrigida, libera\u00E7\u00E3o autorizada\u2026)", rows: 3, className: "resize-none", disabled: saving })] })] })) : (_jsxs("div", { className: "flex gap-3 rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/30 p-3", children: [_jsx(AlertTriangle, { className: "w-5 h-5 text-emerald-600 shrink-0 mt-0.5" }), _jsxs("div", { className: "text-sm text-foreground space-y-1", children: [_jsx("p", { className: "font-semibold", children: "Confirmar desbloqueio?" }), _jsxs("p", { className: "text-muted-foreground", children: [hasGranular
                                                    ? `${selectedIds.size} bloqueio(s) selecionado(s) voltarão a ficar disponíveis para utilização nas operações do sistema.`
                                                    : 'O lote voltará a ficar disponível para utilização nas operações do sistema.', ' ', "O saldo e o hist\u00F3rico de estoque n\u00E3o ser\u00E3o alterados."] })] })] })), error && (_jsx("p", { className: "text-sm text-red-600 dark:text-red-400", children: error }))] }), _jsx(DialogFooter, { className: "gap-2 sm:gap-0", children: confirming ? (_jsxs(_Fragment, { children: [_jsx(Button, { variant: "outline", onClick: () => setConfirming(false), disabled: saving, children: "Voltar" }), _jsx(Button, { onClick: handleSubmit, disabled: saving, className: "bg-emerald-600 hover:bg-emerald-700 text-white", children: saving ? 'Desbloqueando…' : 'Confirmar desbloqueio' })] })) : (_jsxs(_Fragment, { children: [_jsx(Button, { variant: "outline", onClick: onClose, disabled: saving, children: "Cancelar" }), _jsx(Button, { onClick: handleConfirmClick, disabled: saving, className: "bg-emerald-600 hover:bg-emerald-700 text-white", children: "Confirmar desbloqueio" })] })) })] }) }));
}
