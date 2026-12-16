import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, BookmarkMinus, BookmarkPlus, Eye, FileText, Loader2 } from 'lucide-react';
import ConfirmDialog from '@shared/components/ConfirmDialog';
import { Button } from '@shared/components/ui/button';
import { Checkbox } from '@shared/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, } from '@shared/components/ui/dialog';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import { RowActionButton } from '@shared/components/ui/RowActionButton';
import { Can } from '@industrializacao/lib/rbac/Can';
import { formatVolume } from '@transbordo/lib/format';
import NumberInputBr from '@transbordo/components/NumberInputBr';
import { useToast } from '@shared/components/ui/use-toast';
import { useSubmitGuard } from '@shared/hooks/useSubmitGuard';
import ReservaViewModal from '@painel/components/comercial/ReservaViewModal';
import { ORIGEM_INDUSTRIALIZACAO, generateVasilhameBoletas, getVasilhameEmbalagensDisponiveis, getVasilhameReservaAtiva, isVasilhameReservaParcialSuportada, liberarVasilhame, resolveVasilhameQuantidadeReservada, reservarVasilhame, } from '@painel/lib/vasilhameReservas';
function formatExitDate(value, language) {
    const raw = String(value ?? '').trim();
    if (!raw)
        return '';
    const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const date = match
        ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
        : new Date(raw);
    if (Number.isNaN(date.getTime()))
        return raw;
    return date.toLocaleDateString(language || 'pt-BR');
}
export default function VasilhamesReservaTable({ rows = [], reservas = [], user, onReload, readOnly = false, showDataSaida = false, showDataEnvase = false, }) {
    const { t, i18n } = useTranslation();
    const { toast } = useToast();
    const boletasGuard = useSubmitGuard();
    const [viewRow, setViewRow] = useState(null);
    const [pendingAction, setPendingAction] = useState(null);
    const [solicitante, setSolicitante] = useState('');
    const [quantidade, setQuantidade] = useState('');
    const [reserveError, setReserveError] = useState('');
    const [reserving, setReserving] = useState(false);
    const [selected, setSelected] = useState(() => new Set());
    const isLiberar = pendingAction?.type === 'liberar';
    const reserveRow = pendingAction?.type === 'reservar' || pendingAction?.type === 'editar'
        ? pendingAction.row
        : null;
    const isEditingReserve = pendingAction?.type === 'editar';
    const reserveSupportsPartial = reserveRow
        ? isVasilhameReservaParcialSuportada(reserveRow)
        : false;
    const reserveMaxEmbalagens = reserveRow
        ? getVasilhameEmbalagensDisponiveis(reserveRow)
        : 1;
    const reserveQtd = Math.round(Number(quantidade) || 0);
    const selectedRows = useMemo(() => rows.filter((row) => selected.has(row.id)), [rows, selected]);
    const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.id));
    const toggleSelect = (id) => {
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id))
                next.delete(id);
            else
                next.add(id);
            return next;
        });
    };
    const toggleSelectAll = () => {
        if (allSelected) {
            setSelected((prev) => {
                const next = new Set(prev);
                rows.forEach((row) => next.delete(row.id));
                return next;
            });
            return;
        }
        setSelected((prev) => {
            const next = new Set(prev);
            rows.forEach((row) => next.add(row.id));
            return next;
        });
    };
    const handleGenerateBoletas = () => boletasGuard.run(async () => {
        try {
            await generateVasilhameBoletas(selectedRows);
            toast({
                title: t('painel.comercial.reservarMaterial.vasilhames.boletasGenerated'),
                description: t('painel.comercial.reservarMaterial.vasilhames.boletasExported', {
                    count: selectedRows.length,
                }),
            });
        }
        catch (err) {
            console.error('[VasilhamesReservaTable] boletas:', err);
            toast({
                variant: 'destructive',
                title: t('painel.comercial.reservarMaterial.vasilhames.boletaError'),
                description: err?.message,
            });
        }
    });
    const openReserve = (row) => {
        const max = getVasilhameEmbalagensDisponiveis(row);
        setSolicitante('');
        setQuantidade(isVasilhameReservaParcialSuportada(row) ? String(max) : '1');
        setReserveError('');
        setPendingAction({ type: 'reservar', row });
    };
    const openEditReserve = (row) => {
        if (!isVasilhameReservaParcialSuportada(row)) {
            setPendingAction({ type: 'liberar', row });
            return;
        }
        const reservaAtiva = getVasilhameReservaAtiva(reservas, row.chave);
        const reservedQty = resolveVasilhameQuantidadeReservada(reservaAtiva, row);
        const max = getVasilhameEmbalagensDisponiveis(row);
        setSolicitante(reservaAtiva?.solicitante || '');
        setQuantidade(String(reservedQty > 0 ? reservedQty : max));
        setReserveError('');
        setPendingAction({ type: 'editar', row });
    };
    const closeReserve = () => {
        if (reserving)
            return;
        setPendingAction(null);
        setSolicitante('');
        setQuantidade('');
        setReserveError('');
    };
    const handleConfirmRelease = async () => {
        const row = pendingAction?.row;
        if (!row)
            return;
        await liberarVasilhame({ row, user });
        toast({
            title: t('painel.comercial.reservarMaterial.vasilhames.releaseSuccess'),
        });
        await onReload?.({ silent: true });
    };
    const handleConfirmReserve = async (event) => {
        event.preventDefault();
        const row = reserveRow;
        if (!row || reserving)
            return;
        const nome = solicitante.replace(/\s+/g, ' ').trim();
        if (!nome) {
            setReserveError(t('painel.comercial.reservarMaterial.errors.requesterRequired'));
            return;
        }
        if (reserveSupportsPartial) {
            if (reserveQtd <= 0) {
                setReserveError(t('painel.comercial.reservarMaterial.errors.qtyRequired'));
                return;
            }
            if (reserveQtd > reserveMaxEmbalagens) {
                setReserveError(t('painel.comercial.reservarMaterial.vasilhames.errors.exceedsPackages', {
                    max: reserveMaxEmbalagens,
                }));
                return;
            }
        }
        setReserving(true);
        setReserveError('');
        try {
            await reservarVasilhame({
                row,
                user,
                solicitante: nome,
                quantidade: reserveSupportsPartial ? reserveQtd : 1,
            });
            toast({
                title: isEditingReserve
                    ? t('painel.comercial.reservarMaterial.vasilhames.updateSuccess')
                    : t('painel.comercial.reservarMaterial.vasilhames.reserveSuccess'),
            });
            setPendingAction(null);
            setSolicitante('');
            setQuantidade('');
            await onReload?.({ silent: true });
        }
        catch (err) {
            setReserveError(err?.message || t('painel.comercial.reservarMaterial.errors.saveFailed'));
        }
        finally {
            setReserving(false);
        }
    };
    return (_jsxs(_Fragment, { children: [_jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm flex flex-col h-full min-h-0 overflow-hidden", children: [_jsxs("div", { className: "shrink-0 px-5 py-3 border-b border-border flex items-center justify-between gap-2", children: [_jsxs("div", { className: "flex items-center gap-3 min-w-0", children: [_jsx("h3", { className: "text-sm font-semibold text-foreground", children: showDataSaida
                                            ? t('painel.comercial.reservarMaterial.vasilhames.tableTitleAll')
                                            : t('painel.comercial.reservarMaterial.vasilhames.tableTitle') }), _jsx("span", { className: "rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold tabular-nums text-foreground/70", children: rows.length }), selectedRows.length > 0 ? (_jsx("span", { className: "inline-flex px-2 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-medium", children: t('painel.comercial.reservarMaterial.vasilhames.selected', {
                                            count: selectedRows.length,
                                        }) })) : null] }), selectedRows.length > 0 ? (_jsx(Button, { type: "button", onClick: handleGenerateBoletas, disabled: boletasGuard.busy, className: "shrink-0 gap-2", children: boletasGuard.busy ? (_jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 animate-spin" }), t('painel.comercial.reservarMaterial.vasilhames.generatingBoletas')] })) : (_jsxs(_Fragment, { children: [_jsx(FileText, { className: "w-4 h-4" }), t('painel.comercial.reservarMaterial.vasilhames.generateBoletas', {
                                            count: selectedRows.length,
                                        })] })) })) : null] }), rows.length === 0 ? (_jsx("div", { className: "flex-1 flex items-center justify-center p-8 text-center text-sm text-muted-foreground", children: showDataSaida
                            ? t('painel.comercial.reservarMaterial.vasilhames.emptyAll')
                            : t('painel.comercial.reservarMaterial.vasilhames.empty') })) : (_jsx("div", { className: "overflow-auto flex-1 min-h-0", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10", children: [_jsx("th", { className: "px-3 py-3 text-center w-10 bg-muted/40", children: _jsx(Checkbox, { checked: allSelected, onCheckedChange: toggleSelectAll, "aria-label": t('painel.comercial.reservarMaterial.vasilhames.selectAll') }) }), _jsx("th", { className: "px-4 py-3 font-medium bg-muted/40", children: t('painel.comercial.reservarMaterial.vasilhames.columns.id') }), showDataEnvase ? (_jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap bg-muted/40", children: t('common.date') })) : null, _jsx("th", { className: "px-4 py-3 font-medium bg-muted/40", children: t('painel.comercial.reservarMaterial.columns.cod') }), _jsx("th", { className: "px-4 py-3 font-medium bg-muted/40", children: t('painel.comercial.reservarMaterial.columns.produto') }), _jsx("th", { className: "px-4 py-3 font-medium bg-muted/40", children: t('painel.comercial.reservarMaterial.columns.cliente') }), _jsx("th", { className: "px-4 py-3 font-medium bg-muted/40", children: t('painel.comercial.reservarMaterial.vasilhames.columns.origem') }), _jsx("th", { className: "px-4 py-3 font-medium bg-muted/40", children: t('painel.comercial.reservarMaterial.vasilhames.columns.placa') }), _jsx("th", { className: "px-4 py-3 font-medium bg-muted/40", children: t('painel.comercial.reservarMaterial.vasilhames.columns.barril') }), _jsx("th", { className: "px-4 py-3 font-medium bg-muted/40", children: t('painel.comercial.reservarMaterial.columns.lote') }), _jsx("th", { className: "px-4 py-3 font-medium text-right bg-muted/40", children: t(`painel.comercial.reservarMaterial.vasilhames.columns.${readOnly ? 'volume' : 'saldoAposSaidas'}`) }), _jsx("th", { className: "px-4 py-3 font-medium bg-muted/40 min-w-[120px]", children: t('painel.comercial.reservarMaterial.vasilhames.columns.observacao') }), _jsx("th", { className: "px-4 py-3 font-medium text-center bg-muted/40", children: t('painel.comercial.reservarMaterial.vasilhames.columns.status') }), showDataSaida ? (_jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap bg-muted/40", children: t('painel.comercial.reservarMaterial.vasilhames.columns.dataSaida') })) : null, _jsx("th", { className: "px-4 py-3 font-medium text-center bg-muted/40", children: t('common.actions') })] }) }), _jsx("tbody", { children: rows.map((row, i) => (_jsxs("tr", { className: `border-b border-border last:border-0 hover:bg-muted/40 transition-colors ${i % 2 === 1 ? 'bg-muted/20' : ''} ${selected.has(row.id) ? 'bg-primary/5' : ''} ${row.emPatio === false ? 'text-muted-foreground' : ''}`, children: [_jsx("td", { className: "px-3 py-3 align-middle text-center", children: _jsx(Checkbox, { checked: selected.has(row.id), onCheckedChange: () => toggleSelect(row.id), "aria-label": t('painel.comercial.reservarMaterial.vasilhames.selectItem', {
                                                        label: row.displayId || row.id,
                                                    }) }) }), _jsx("td", { className: "px-4 py-3 align-middle font-medium text-primary whitespace-nowrap", children: row.displayId }), showDataEnvase ? (_jsx("td", { className: "px-4 py-3 align-middle whitespace-nowrap tabular-nums text-muted-foreground", children: row.dataEnvase
                                                    ? formatExitDate(row.dataEnvase, i18n.language)
                                                    : '—' })) : null, _jsx("td", { className: "px-4 py-3 align-middle text-muted-foreground whitespace-nowrap", children: row.codigo }), _jsx("td", { className: "px-4 py-3 align-middle text-foreground", children: row.produto }), _jsx("td", { className: "px-4 py-3 align-middle text-muted-foreground whitespace-nowrap", children: row.clienteNome }), _jsx("td", { className: "px-4 py-3 align-middle whitespace-nowrap", children: _jsx(OrigemBadge, { origem: row.origem }) }), _jsx("td", { className: "px-4 py-3 align-middle font-medium text-foreground whitespace-nowrap", children: row.placa }), _jsx("td", { className: "px-4 py-3 align-middle text-muted-foreground whitespace-nowrap", children: row.barril }), _jsx("td", { className: "px-4 py-3 align-middle text-muted-foreground whitespace-nowrap", children: _jsxs("span", { className: "inline-flex items-center gap-1.5", children: [_jsx("span", { children: row.lote }), row.lotesExtras > 0 ? (_jsxs("span", { className: "inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border bg-purple-50 text-purple-700 border-purple-200", title: t('painel.comercial.reservarMaterial.vasilhames.multiLotHint'), children: ["+", row.lotesExtras] })) : null] }) }), _jsx("td", { className: "px-4 py-3 align-middle text-right font-medium tabular-nums text-foreground", children: _jsxs("span", { className: "inline-flex items-center justify-end whitespace-nowrap", children: [row.fracionado ? _jsx(FracionadoBadge, {}) : null, formatVolume(readOnly ? row.volume : row.volumeNaoComprometido, { empty: '—' })] }) }), _jsx("td", { className: "px-4 py-3 align-middle text-muted-foreground max-w-[220px] truncate", title: row.observacao !== '—' ? row.observacao : undefined, children: row.observacao }), _jsx("td", { className: "px-4 py-3 align-middle text-center", children: _jsx(StatusBadge, { reservado: row.reservado, reservaParcial: row.reservaParcial, quantidadeReservada: row.quantidadeReservada, quantidadeEmbalagens: row.quantidadeEmbalagens }) }), showDataSaida ? (_jsx("td", { className: "px-4 py-3 align-middle whitespace-nowrap tabular-nums text-muted-foreground", children: row.dataSaida
                                                    ? formatExitDate(row.dataSaida, i18n.language)
                                                    : '—' })) : null, _jsx("td", { className: "px-4 py-3 align-middle", children: _jsxs("div", { className: "flex items-center justify-center gap-1 whitespace-nowrap", children: [_jsx(RowActionButton, { title: t('painel.comercial.reservarMaterial.vasilhames.actions.view'), onClick: () => setViewRow(row), children: _jsx(Eye, {}) }), !readOnly && (row.emPatio !== false || row.reservado) && (_jsx(Can, { anyOf: ['painel_comercial_reserva.edit', 'painel_comercial_reserva.create'], children: row.reservado ? (_jsx(RowActionButton, { title: isVasilhameReservaParcialSuportada(row)
                                                                    ? t('painel.comercial.reservarMaterial.vasilhames.actions.editar')
                                                                    : t('painel.comercial.reservarMaterial.vasilhames.actions.remover'), onClick: () => openEditReserve(row), children: _jsx(BookmarkMinus, {}) })) : (_jsx(RowActionButton, { title: t('painel.comercial.reservarMaterial.vasilhames.actions.reservar'), onClick: () => openReserve(row), children: _jsx(BookmarkPlus, {}) })) }))] }) })] }, row.id))) })] }) }))] }), _jsx(ReservaViewModal, { open: !!viewRow, row: viewRow, reservas: reservas, onClose: () => setViewRow(null) }), !readOnly && (_jsx(ConfirmDialog, { open: isLiberar, onOpenChange: (open) => {
                    if (!open)
                        setPendingAction(null);
                }, title: t('painel.comercial.reservarMaterial.vasilhames.releaseTitle'), message: t('painel.comercial.reservarMaterial.vasilhames.releaseMessage', {
                    id: pendingAction?.row?.displayId || '—',
                    produto: pendingAction?.row?.produto || '—',
                    cliente: pendingAction?.row?.clienteNome || '—',
                }), confirmLabel: t('painel.comercial.reservarMaterial.vasilhames.releaseAction'), onConfirm: handleConfirmRelease })), !readOnly && (_jsx(Dialog, { open: !!reserveRow, onOpenChange: (open) => {
                    if (!open)
                        closeReserve();
                }, children: _jsxs(DialogContent, { className: "max-w-md", onInteractOutside: (event) => reserving && event.preventDefault(), onEscapeKeyDown: (event) => reserving && event.preventDefault(), children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: isEditingReserve
                                    ? t('painel.comercial.reservarMaterial.vasilhames.editTitle')
                                    : t('painel.comercial.reservarMaterial.vasilhames.confirmTitle') }) }), _jsxs("form", { onSubmit: handleConfirmReserve, className: "space-y-4", children: [_jsx("p", { className: "text-sm text-muted-foreground leading-relaxed", children: t(isEditingReserve
                                        ? 'painel.comercial.reservarMaterial.vasilhames.editMessage'
                                        : 'painel.comercial.reservarMaterial.vasilhames.confirmMessage', {
                                        id: reserveRow?.displayId || '—',
                                        produto: reserveRow?.produto || '—',
                                        cliente: reserveRow?.clienteNome || '—',
                                    }) }), reserveSupportsPartial ? (_jsxs("div", { className: "space-y-2", children: [_jsxs(Label, { htmlFor: "vasilhame-reserva-quantidade", children: [t('painel.comercial.reservarMaterial.vasilhames.quantityLabel'), _jsx("span", { className: "text-destructive", children: " *" })] }), _jsx(NumberInputBr, { id: "vasilhame-reserva-quantidade", value: quantidade, onChange: (value) => {
                                                setQuantidade(value);
                                                if (reserveError)
                                                    setReserveError('');
                                            }, decimals: 0, min: 0, max: reserveMaxEmbalagens, disabled: reserving, "aria-label": t('painel.comercial.reservarMaterial.vasilhames.quantityLabel') }), _jsx("p", { className: "text-xs text-muted-foreground", children: t('painel.comercial.reservarMaterial.vasilhames.quantityHint', {
                                                max: reserveMaxEmbalagens,
                                                placa: reserveRow?.placa || '—',
                                            }) })] })) : null, _jsxs("div", { className: "space-y-2", children: [_jsxs(Label, { htmlFor: "vasilhame-reserva-solicitante", children: [t('painel.comercial.reservarMaterial.requester'), _jsx("span", { className: "text-destructive", children: " *" })] }), _jsx(Input, { id: "vasilhame-reserva-solicitante", value: solicitante, onChange: (event) => {
                                                setSolicitante(event.target.value);
                                                if (reserveError)
                                                    setReserveError('');
                                            }, maxLength: 120, autoComplete: "off", autoFocus: !reserveSupportsPartial, disabled: reserving, placeholder: t('painel.comercial.reservarMaterial.requesterPlaceholder'), "aria-required": true, "aria-invalid": reserveError ? true : undefined })] }), reserveError ? (_jsxs("div", { className: "flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive", children: [_jsx(AlertCircle, { className: "w-4 h-4 mt-0.5 shrink-0" }), _jsx("span", { children: reserveError })] })) : null, _jsxs(DialogFooter, { className: "gap-2 sm:gap-2", children: [isEditingReserve ? (_jsx(Button, { type: "button", variant: "outline", className: "text-destructive border-destructive/30 hover:bg-destructive/5", disabled: reserving, onClick: async () => {
                                                if (reserving || !reserveRow)
                                                    return;
                                                setReserving(true);
                                                setReserveError('');
                                                try {
                                                    await liberarVasilhame({ row: reserveRow, user });
                                                    toast({
                                                        title: t('painel.comercial.reservarMaterial.vasilhames.releaseSuccess'),
                                                    });
                                                    setPendingAction(null);
                                                    setSolicitante('');
                                                    setQuantidade('');
                                                    await onReload?.({ silent: true });
                                                }
                                                catch (err) {
                                                    setReserveError(err?.message ||
                                                        t('painel.comercial.reservarMaterial.errors.saveFailed'));
                                                }
                                                finally {
                                                    setReserving(false);
                                                }
                                            }, children: t('painel.comercial.reservarMaterial.vasilhames.releaseAction') })) : null, _jsx(Button, { type: "button", variant: "outline", onClick: closeReserve, disabled: reserving, children: t('buttons.cancel') }), _jsx(Button, { type: "submit", disabled: reserving, children: reserving
                                                ? t('painel.comercial.reservarMaterial.saving')
                                                : isEditingReserve
                                                    ? t('painel.comercial.reservarMaterial.vasilhames.updateAction')
                                                    : t('painel.comercial.reservarMaterial.vasilhames.confirmAction') })] })] })] }) }))] }));
}
function OrigemBadge({ origem }) {
    const { t } = useTranslation();
    const isInd = origem === ORIGEM_INDUSTRIALIZACAO;
    return (_jsx("span", { className: `inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${isInd
            ? 'bg-purple-50 text-purple-700 border-purple-200'
            : 'bg-sky-50 text-sky-700 border-sky-200'}`, children: isInd
            ? t('painel.comercial.reservarMaterial.vasilhames.origem.industrializacao')
            : t('painel.comercial.reservarMaterial.vasilhames.origem.transbordo') }));
}
function StatusBadge({ reservado, reservaParcial = false, quantidadeReservada = 0, quantidadeEmbalagens = 0, }) {
    const { t } = useTranslation();
    const label = !reservado
        ? t('painel.comercial.reservarMaterial.vasilhames.status.livre')
        : reservaParcial
            ? t('painel.comercial.reservarMaterial.vasilhames.status.parcial', {
                reserved: quantidadeReservada,
                total: quantidadeEmbalagens,
            })
            : t('painel.comercial.reservarMaterial.vasilhames.status.reservado');
    return (_jsx("span", { className: `inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${!reservado
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : reservaParcial
                ? 'bg-amber-50 text-amber-700 border-amber-200'
                : 'bg-purple-50 text-purple-700 border-purple-200'}`, children: label }));
}
function FracionadoBadge() {
    const { t } = useTranslation();
    return (_jsx("span", { className: "mr-2 inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border bg-primary/5 text-primary border-primary/20", children: t('painel.comercial.reservarMaterial.vasilhames.fracionado', {
            defaultValue: 'Fracionado',
        }) }));
}
