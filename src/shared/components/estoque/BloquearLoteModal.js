import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { Label } from '@shared/components/ui/label';
import { Textarea } from '@shared/components/ui/textarea';
import { AlertTriangle, Box, Check, Container, Cylinder, Lock } from 'lucide-react';
import NumberInputBr from '@transbordo/components/NumberInputBr';
import { bloquearLote, bloquearSaldoLote } from '@industrializacao/lib/lotBlockRpc';
import { listTankas } from '@transbordo/lib/cadastroTankaCentral';
import { formatQuantidade, formatVolume, roundQuantidade, } from '@transbordo/lib/format';
import { getEstoqueUnidadeEntrada, isUnidadeVolumeEntrada, } from '@transbordo/lib/estoqueSaldo';
import { quantidadeParaLitros, } from '@transbordo/lib/estoqueAjusteManual';
import { TIPO_LOCAL_BLOQUEIO, getResumoBloqueioEstoque, listTanquesParaBloqueio, listTankasParaBloqueio, } from '@shared/lib/bloqueiosSaldo';
function InfoCell({ label, value }) {
    return (_jsxs("div", { className: "space-y-0.5 min-w-0", children: [_jsx("p", { className: "text-[11px] uppercase tracking-wide text-muted-foreground", children: label }), _jsx("p", { className: "text-sm font-medium text-foreground break-words", children: value || '—' })] }));
}
function SelectableCheckRow({ checked, disabled, onToggle, children }) {
    return (_jsxs("button", { type: "button", disabled: disabled, onClick: () => !disabled && onToggle?.(), className: `w-full text-left flex items-start gap-2.5 rounded-lg border px-3 py-2 transition-colors ${disabled
            ? 'border-border/60 bg-muted/40 opacity-65 cursor-not-allowed'
            : checked
                ? 'border-red-400 bg-red-50/60 dark:border-red-800 dark:bg-red-950/30'
                : 'border-border bg-card hover:bg-muted/40'}`, children: [_jsx("span", { className: `mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${disabled
                    ? 'border-muted-foreground/30 bg-muted'
                    : checked
                        ? 'border-red-600 bg-red-600 text-white'
                        : 'border-muted-foreground/40 bg-background'}`, children: checked && _jsx(Check, { className: "w-3 h-3 stroke-[3]" }) }), _jsx("div", { className: "flex-1 min-w-0", children: children })] }));
}
/**
 * Modal de bloqueio de lote (Admin).
 * @param {'industrializacao'|'transbordo'} moduloOrigem
 * @param {object} item — shape unificado: { estoque_produtos_id, produto, lote, quantidade, unidade }
 * @param {object|null} [saldosContext] — opcional (Transbordo): { locaisSaldo, vasilhames, transbordos, ajustes, bloqueiosIndex }
 */
export default function BloquearLoteModal({ open, onClose, onSuccess, item, moduloOrigem = 'industrializacao', saldosContext = null, }) {
    const [motivo, setMotivo] = useState('');
    const [embaladoQtd, setEmbaladoQtd] = useState('');
    const [selectedTanqueIds, setSelectedTanqueIds] = useState(() => new Set());
    const [selectedTankaKeys, setSelectedTankaKeys] = useState(() => new Set());
    const [tankasMaster, setTankasMaster] = useState([]);
    const [error, setError] = useState('');
    const [confirming, setConfirming] = useState(false);
    const [saving, setSaving] = useState(false);
    const savingRef = useRef(false);
    const tankasLoadedRef = useRef(false);
    const itemKey = item?.estoque_produtos_id ?? item?.id;
    const isGranularContext = Boolean(saldosContext && moduloOrigem === 'transbordo');
    useEffect(() => {
        if (!open || !isGranularContext || tankasLoadedRef.current)
            return;
        tankasLoadedRef.current = true;
        listTankas()
            .then((rows) => {
            setTankasMaster(Array.isArray(rows) ? rows : []);
        })
            .catch(() => {
            tankasLoadedRef.current = false;
        });
    }, [open, isGranularContext]);
    useEffect(() => {
        if (!open)
            return;
        setMotivo('');
        setEmbaladoQtd('');
        setSelectedTanqueIds(new Set());
        setSelectedTankaKeys(new Set());
        setError('');
        setConfirming(false);
        savingRef.current = false;
        setSaving(false);
    }, [open, itemKey]);
    const unidade = useMemo(() => {
        if (!item)
            return 'L';
        if (isGranularContext)
            return getEstoqueUnidadeEntrada(item);
        return item.unidade || 'L';
    }, [item, isGranularContext]);
    const isVolUnidade = isUnidadeVolumeEntrada(unidade);
    const formatVal = (v) => isVolUnidade
        ? `${formatVolume(Number(v) || 0)} ${unidade}`
        : `${formatQuantidade(Number(v) || 0)} ${unidade}`;
    const resumoBloq = useMemo(() => {
        if (!isGranularContext || !item)
            return null;
        return getResumoBloqueioEstoque(saldosContext?.bloqueiosIndex, item);
    }, [isGranularContext, saldosContext?.bloqueiosIndex, item]);
    const saldoEmbalado = isGranularContext
        ? roundQuantidade(Number(saldosContext?.locaisSaldo?.patio) || 0)
        : 0;
    const embaladoJaBloqueado = resumoBloq?.embalado || 0;
    const embaladoDisponivel = roundQuantidade(Math.max(0, saldoEmbalado - embaladoJaBloqueado));
    const tanques = useMemo(() => {
        if (!isGranularContext || !item)
            return [];
        return listTanquesParaBloqueio(item, {
            vasilhames: saldosContext?.vasilhames || [],
            transbordos: saldosContext?.transbordos || [],
            bloqueiosIndex: saldosContext?.bloqueiosIndex || null,
        });
    }, [
        isGranularContext,
        item,
        saldosContext?.vasilhames,
        saldosContext?.transbordos,
        saldosContext?.bloqueiosIndex,
    ]);
    const tankas = useMemo(() => {
        if (!isGranularContext || !item)
            return [];
        return listTankasParaBloqueio(item, {
            vasilhames: saldosContext?.vasilhames || [],
            transbordos: saldosContext?.transbordos || [],
            ajustes: saldosContext?.ajustes || [],
            tankasMaster,
            bloqueiosIndex: saldosContext?.bloqueiosIndex || null,
        });
    }, [
        isGranularContext,
        item,
        saldosContext?.vasilhames,
        saldosContext?.transbordos,
        saldosContext?.ajustes,
        tankasMaster,
        saldosContext?.bloqueiosIndex,
    ]);
    const hasGranularOptions = isGranularContext &&
        (saldoEmbalado > 0.0005 || tanques.length > 0 || tankas.length > 0);
    // Pré-seleciona automaticamente se houver apenas 1 tanka disponível e nenhum outro local.
    useEffect(() => {
        if (!open || !hasGranularOptions)
            return;
        if (saldoEmbalado <= 0.0005 && tanques.length === 0 && tankas.length === 1 && !tankas[0].ja_bloqueado) {
            setSelectedTankaKeys(new Set([String(tankas[0].id)]));
        }
    }, [open, hasGranularOptions, saldoEmbalado, tanques.length, tankas]);
    if (!item)
        return null;
    const produto = item.produto || item.mp_name || item.produto_nome || '—';
    const lote = item.lote || item.lot || '—';
    const quantidade = item.quantidadeLabel
        || (item.quantidade != null
            ? `${item.quantidade}${item.unidade ? ` ${item.unidade}` : ''}`
            : '—');
    const dataHoje = new Date().toLocaleDateString('pt-BR');
    const toggleTanque = (id) => {
        setSelectedTanqueIds((prev) => {
            const next = new Set(prev);
            const key = String(id);
            if (next.has(key))
                next.delete(key);
            else
                next.add(key);
            return next;
        });
        setError('');
    };
    const toggleTanka = (key) => {
        setSelectedTankaKeys((prev) => {
            const next = new Set(prev);
            const k = String(key);
            if (next.has(k))
                next.delete(k);
            else
                next.add(k);
            return next;
        });
        setError('');
    };
    const buildSelectedItens = () => {
        const itens = [];
        const embNum = roundQuantidade(Number(embaladoQtd) || 0);
        if (embNum > 0) {
            itens.push({
                tipo_local: TIPO_LOCAL_BLOQUEIO.EMBALADO,
                quantidade: embNum,
                volume_l: quantidadeParaLitros(embNum, item),
                unidade,
                summary: `Embalado: ${formatVal(embNum)}`,
            });
        }
        for (const t of tanques) {
            if (t.ja_bloqueado || !selectedTanqueIds.has(String(t.id)))
                continue;
            const ident = [t.placa, t.barril].filter(Boolean).join(' · ') || t.codigo || 'Tanque';
            itens.push({
                tipo_local: TIPO_LOCAL_BLOQUEIO.TANQUE,
                vasilhame_id: t.id,
                vasilhame_placa: ident,
                quantidade: t.quantidade_lote > 0 ? t.quantidade_lote : t.quantidade_total,
                volume_l: t.volume_total,
                unidade,
                summary: `Tanque ${ident} (${formatVolume(t.volume_total)} L${t.tem_mistura ? ` · ${formatVolume(t.volume_lote)} L deste lote` : ''})`,
            });
        }
        for (const tk of tankas) {
            if (tk.ja_bloqueado || !selectedTankaKeys.has(String(tk.id)))
                continue;
            const ident = tk.tanka_codigo || tk.placa || 'Tanka';
            itens.push({
                tipo_local: TIPO_LOCAL_BLOQUEIO.TANKA,
                tanka_id: tk.tanka_id || null,
                tanka_codigo: ident,
                vasilhame_id: tk.vasilhame_id || null,
                quantidade: tk.quantidade_lote,
                volume_l: tk.volume_lote,
                unidade,
                summary: `Tanka ${ident} (${formatVolume(tk.volume_lote)} L)`,
            });
        }
        return itens;
    };
    const validateBeforeConfirm = () => {
        const trimmed = motivo.trim();
        if (!trimmed) {
            return 'Informe o motivo do bloqueio.';
        }
        if (hasGranularOptions) {
            const embNum = roundQuantidade(Number(embaladoQtd) || 0);
            if (embNum < 0) {
                return 'A quantidade em embalado deve ser maior que zero.';
            }
            if (embNum > embaladoDisponivel + 0.0005) {
                return `A quantidade em embalado (${formatVal(embNum)}) excede o saldo disponível para bloqueio (${formatVal(embaladoDisponivel)}).`;
            }
            const itens = buildSelectedItens();
            if (itens.length === 0) {
                return 'Informe a quantidade em embalado ou selecione ao menos um tanque ou tanka para bloquear.';
            }
        }
        return '';
    };
    const handleConfirmClick = () => {
        const msg = validateBeforeConfirm();
        if (msg) {
            setError(msg);
            return;
        }
        setError('');
        setConfirming(true);
    };
    const handleSubmit = async () => {
        if (savingRef.current)
            return;
        const msg = validateBeforeConfirm();
        if (msg) {
            setError(msg);
            setConfirming(false);
            return;
        }
        if (!item.estoque_produtos_id) {
            setError('Identificação do estoque inválida.');
            setConfirming(false);
            return;
        }
        const trimmed = motivo.trim();
        savingRef.current = true;
        setSaving(true);
        setError('');
        try {
            let result;
            if (hasGranularOptions) {
                const itens = buildSelectedItens().map(({ summary: _s, ...payload }) => payload);
                result = await bloquearSaldoLote({
                    estoqueProdutosId: item.estoque_produtos_id,
                    itens,
                    motivo: trimmed,
                    moduloOrigem,
                });
            }
            else {
                result = await bloquearLote({
                    estoqueProdutosId: item.estoque_produtos_id,
                    motivo: trimmed,
                    moduloOrigem,
                });
            }
            onSuccess?.(result, item);
            onClose?.();
        }
        catch (err) {
            setError(err?.message || 'Falha ao bloquear o lote.');
            setConfirming(false);
        }
        finally {
            savingRef.current = false;
            setSaving(false);
        }
    };
    const selectedSummary = hasGranularOptions ? buildSelectedItens() : [];
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => { if (!v && !saving)
            onClose?.(); }, children: _jsxs(DialogContent, { className: "max-w-xl max-h-[90vh] flex flex-col", children: [_jsx(DialogHeader, { children: _jsxs(DialogTitle, { className: "flex items-center gap-2 text-base", children: [_jsx(Lock, { className: "w-4 h-4 text-red-600" }), "Bloquear lote"] }) }), _jsxs("div", { className: "space-y-4 overflow-y-auto pr-1", children: [_jsxs("div", { className: "grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted/30 p-3", children: [_jsx(InfoCell, { label: "Produto", value: produto }), _jsx(InfoCell, { label: "Lote", value: lote }), _jsx(InfoCell, { label: "Quantidade", value: quantidade }), _jsx(InfoCell, { label: "Data do bloqueio", value: dataHoje })] }), !confirming ? (_jsxs(_Fragment, { children: [hasGranularOptions && (_jsxs("div", { className: "space-y-3", children: [saldoEmbalado > 0.0005 && (_jsxs("div", { className: "rounded-lg border border-border p-3 space-y-2.5", children: [_jsxs("div", { className: "flex items-center justify-between gap-2 flex-wrap", children: [_jsxs("div", { className: "flex items-center gap-2", children: [_jsx(Box, { className: "w-4 h-4 text-sky-600" }), _jsx("span", { className: "text-sm font-semibold text-foreground", children: "Embalado" })] }), _jsxs("div", { className: "text-xs text-muted-foreground tabular-nums", children: ["Saldo: ", _jsx("span", { className: "font-medium text-foreground", children: formatVal(saldoEmbalado) }), embaladoJaBloqueado > 0 && (_jsxs("span", { className: "text-red-600 ml-2", children: ["(J\u00E1 bloq.: ", formatVal(embaladoJaBloqueado), ")"] }))] })] }), embaladoDisponivel > 0.0005 ? (_jsxs("div", { className: "flex items-end gap-2", children: [_jsxs("div", { className: "flex-1 space-y-1", children: [_jsxs(Label, { htmlFor: "bloqueio-qtd-embalado", className: "text-xs", children: ["Quantidade a bloquear (", unidade, ") \u2014 disp.: ", formatVal(embaladoDisponivel)] }), _jsx(NumberInputBr, { id: "bloqueio-qtd-embalado", value: embaladoQtd, onChange: (v) => {
                                                                        setEmbaladoQtd(v);
                                                                        setError('');
                                                                    }, placeholder: `0,00 ${unidade}`, disabled: saving })] }), _jsx(Button, { type: "button", variant: "outline", size: "sm", disabled: saving, onClick: () => {
                                                                setEmbaladoQtd(String(embaladoDisponivel));
                                                                setError('');
                                                            }, children: "Todo saldo" })] })) : (_jsx("p", { className: "text-xs text-red-600", children: "Todo o saldo em embalado j\u00E1 est\u00E1 bloqueado." }))] })), tanques.length > 0 && (_jsxs("div", { className: "rounded-lg border border-border p-3 space-y-2", children: [_jsxs("div", { className: "flex items-center justify-between gap-2", children: [_jsxs("div", { className: "flex items-center gap-2", children: [_jsx(Container, { className: "w-4 h-4 text-sky-600" }), _jsxs("span", { className: "text-sm font-semibold text-foreground", children: ["Tanques (", tanques.length, ")"] })] }), _jsx("span", { className: "text-[11px] text-muted-foreground", children: "Selecione o(s) tanque(s) que deseja bloquear" })] }), _jsx("div", { className: "space-y-1.5 max-h-48 overflow-y-auto pr-0.5", children: tanques.map((t) => {
                                                        const ident = [t.placa, t.barril].filter(Boolean).join(' · ') || t.codigo || 'Tanque';
                                                        const checked = selectedTanqueIds.has(String(t.id));
                                                        return (_jsxs(SelectableCheckRow, { checked: checked, disabled: t.ja_bloqueado || saving, onToggle: () => toggleTanque(t.id), children: [_jsxs("div", { className: "flex items-center justify-between gap-2 flex-wrap", children: [_jsxs("span", { className: "text-sm font-medium text-foreground", children: [ident, t.codigo && t.placa ? (_jsxs("span", { className: "text-xs text-muted-foreground ml-1.5", children: ["(", t.codigo, ")"] })) : null] }), _jsxs("span", { className: "text-xs font-semibold tabular-nums text-foreground", children: [formatVolume(t.volume_total), " L"] })] }), _jsxs("div", { className: "flex items-center gap-1.5 flex-wrap mt-1", children: [t.tem_mistura && (_jsxs("span", { className: "inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 px-2 py-0.5 text-[11px] font-medium", children: ["Mistura de lotes \u00B7 ", formatVolume(t.volume_lote), " L deste lote / ", formatVolume(t.volume_total), " L total"] })), t.ja_bloqueado && (_jsx("span", { className: "inline-flex items-center gap-1 rounded-full bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300 px-2 py-0.5 text-[11px] font-semibold", children: "J\u00E1 bloqueado" }))] })] }, t.id));
                                                    }) })] })), tankas.length > 0 && (_jsxs("div", { className: "rounded-lg border border-border p-3 space-y-2", children: [_jsxs("div", { className: "flex items-center justify-between gap-2", children: [_jsxs("div", { className: "flex items-center gap-2", children: [_jsx(Cylinder, { className: "w-4 h-4 text-sky-600" }), _jsxs("span", { className: "text-sm font-semibold text-foreground", children: ["Tankas (", tankas.length, ")"] })] }), _jsx("span", { className: "text-[11px] text-muted-foreground", children: "Selecione a(s) tanka(s) com saldo deste lote" })] }), _jsx("div", { className: "space-y-1.5 max-h-44 overflow-y-auto pr-0.5", children: tankas.map((tk) => {
                                                        const ident = tk.tanka_codigo || tk.placa || 'Tanka';
                                                        const checked = selectedTankaKeys.has(String(tk.id));
                                                        return (_jsxs(SelectableCheckRow, { checked: checked, disabled: tk.ja_bloqueado || saving, onToggle: () => toggleTanka(tk.id), children: [_jsxs("div", { className: "flex items-center justify-between gap-2 flex-wrap", children: [_jsx("span", { className: "text-sm font-medium text-foreground", children: ident }), _jsxs("span", { className: "text-xs font-semibold tabular-nums text-foreground", children: [formatVolume(tk.volume_lote), " L deste lote"] })] }), _jsxs("div", { className: "flex items-center gap-1.5 flex-wrap mt-1", children: [tk.tem_mistura && (_jsxs("span", { className: "inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 px-2 py-0.5 text-[11px] font-medium", children: ["Mistura na tanka \u00B7 ", formatVolume(tk.volume_total), " L total"] })), tk.ja_bloqueado && (_jsx("span", { className: "inline-flex items-center gap-1 rounded-full bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300 px-2 py-0.5 text-[11px] font-semibold", children: "J\u00E1 bloqueado" }))] })] }, tk.id));
                                                    }) })] }))] })), _jsxs("div", { className: "space-y-2", children: [_jsxs(Label, { htmlFor: "bloqueio-motivo", children: ["Motivo do bloqueio ", _jsx("span", { className: "text-red-500", children: "*" })] }), _jsx(Textarea, { id: "bloqueio-motivo", value: motivo, onChange: (e) => {
                                                setMotivo(e.target.value);
                                                setError('');
                                            }, placeholder: "Descreva detalhadamente o motivo do bloqueio (qualidade, n\u00E3o conformidade, contamina\u00E7\u00E3o, identifica\u00E7\u00E3o, an\u00E1lise pendente\u2026)", rows: 3, className: "resize-none", disabled: saving })] })] })) : (_jsxs("div", { className: "flex gap-3 rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30 p-3", children: [_jsx(AlertTriangle, { className: "w-5 h-5 text-amber-600 shrink-0 mt-0.5" }), _jsxs("div", { className: "text-sm text-foreground space-y-1.5", children: [_jsx("p", { className: "font-semibold", children: "Confirmar bloqueio?" }), hasGranularOptions && selectedSummary.length > 0 ? (_jsx("ul", { className: "list-disc pl-4 text-xs text-muted-foreground space-y-0.5", children: selectedSummary.map((s, idx) => (_jsx("li", { className: "text-foreground font-medium", children: s.summary }, idx))) })) : null, _jsx("p", { className: "text-muted-foreground", children: "O saldo bloqueado ficar\u00E1 indispon\u00EDvel para utiliza\u00E7\u00E3o nas opera\u00E7\u00F5es do sistema (carregamento, nova ordem de transbordo e transbordo). O saldo do estoque n\u00E3o ser\u00E1 alterado." })] })] })), error && (_jsx("p", { className: "text-sm text-red-600 dark:text-red-400", children: error }))] }), _jsx(DialogFooter, { className: "gap-2 sm:gap-0", children: confirming ? (_jsxs(_Fragment, { children: [_jsx(Button, { variant: "outline", onClick: () => setConfirming(false), disabled: saving, children: "Voltar" }), _jsx(Button, { onClick: handleSubmit, disabled: saving, className: "bg-red-600 hover:bg-red-700 text-white", children: saving ? 'Bloqueando…' : 'Confirmar bloqueio' })] })) : (_jsxs(_Fragment, { children: [_jsx(Button, { variant: "outline", onClick: onClose, disabled: saving, children: "Cancelar" }), _jsx(Button, { onClick: handleConfirmClick, disabled: saving, className: "bg-red-600 hover:bg-red-700 text-white", children: "Confirmar bloqueio" })] })) })] }) }));
}
