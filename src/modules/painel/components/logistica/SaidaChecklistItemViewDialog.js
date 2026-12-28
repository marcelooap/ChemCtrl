import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, CheckCircle2, ClipboardList, Loader2, MinusCircle, XCircle } from 'lucide-react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { cn } from '@shared/lib/utils';
import SignedImage from '@industrializacao/components/SignedImage';
import { getSignedFileUrl } from '@industrializacao/api/storage';
import ChecklistPhotoPreview from '@painel/components/comercial/ChecklistPhotoPreview';
import { CHECK_ANSWER, CHECKLIST_KIND, CHECKLIST_STATUS, ESLINGA_COLOR_SECTION, VALIDADE_TESTES_SECTION, checkDefLabel, checkDefsForItem, itemHasNoConfiguredChecklist, normalizeCheckValue, } from '@painel/lib/carregamentoChecklistConfig';
import { COLOR_COD_TEXT_CLASS, formatDataLimiteTestes, } from '@painel/lib/validadeTestesTanque';
const STATUS_STYLE = {
    [CHECKLIST_STATUS.PENDENTE]: 'bg-muted text-muted-foreground',
    [CHECKLIST_STATUS.EM_CONFERENCIA]: 'bg-amber-100 text-amber-800',
    [CHECKLIST_STATUS.APROVADO]: 'bg-emerald-100 text-emerald-800',
    [CHECKLIST_STATUS.REPROVADO]: 'bg-red-100 text-red-800',
};
const ANSWER_META = {
    [CHECK_ANSWER.APROVADO]: {
        icon: CheckCircle2,
        className: 'text-emerald-700',
        labelKey: 'painel.comercial.agendamentos.checklist.answers.aprovado',
    },
    [CHECK_ANSWER.REPROVADO]: {
        icon: XCircle,
        className: 'text-red-700',
        labelKey: 'painel.comercial.agendamentos.checklist.answers.reprovado',
    },
    [CHECK_ANSWER.NAO_SE_APLICA]: {
        icon: MinusCircle,
        className: 'text-slate-600',
        labelKey: 'painel.comercial.agendamentos.checklist.answers.naoSeAplica',
    },
};
function InfoChip({ label, value }) {
    return (_jsxs("div", { className: "rounded-md border border-border bg-muted/40 px-2.5 py-1.5", children: [_jsx("p", { className: "text-[10px] uppercase tracking-wide text-muted-foreground", children: label }), _jsx("p", { className: "text-sm font-medium text-foreground break-words", children: value || '—' })] }));
}
/** Destino e, no formato antigo, o prazo único. Cada teste novo detalha a própria data na linha. */
function ValidadeTestesResumo({ validade, t, language }) {
    const prefix = 'painel.comercial.agendamentos.checklist.validadeTestes';
    const testes = Array.isArray(validade?.testes) ? validade.testes : [];
    const legado = testes.length === 0 && validade?.dias != null && validade?.configurado !== false;
    return (_jsxs("div", { className: "space-y-0.5 text-xs text-muted-foreground", children: [validade?.destino ? (_jsxs("p", { children: [t(`${prefix}.destino`), ":", ' ', _jsx("span", { className: "font-medium text-foreground", children: validade.destino })] })) : null, testes.length > 0 ? null : legado ? (_jsxs(_Fragment, { children: [_jsxs("p", { children: [t(`${prefix}.prazo`), ":", ' ', _jsx("span", { className: "font-medium text-foreground", children: t(`${prefix}.prazoDias`, { dias: validade.dias }) })] }), _jsxs("p", { children: [t(`${prefix}.dataLimite`), ":", ' ', _jsx("span", { className: "font-medium text-foreground", children: formatDataLimiteTestes(validade.data_limite, language) })] })] })) : null] }));
}
export default function SaidaChecklistItemViewDialog({ open, onClose, item, saida, }) {
    const { t, i18n } = useTranslation();
    const [printing, setPrinting] = useState(false);
    const [previewPhotoIndex, setPreviewPhotoIndex] = useState(null);
    useEffect(() => {
        if (!open) {
            setPrinting(false);
            setPreviewPhotoIndex(null);
        }
    }, [open]);
    const checkDefs = useMemo(() => (item ? checkDefsForItem(item) : []), [item]);
    if (!item)
        return null;
    const statusLabel = (status) => t(`painel.comercial.agendamentos.checklist.status.${{
        [CHECKLIST_STATUS.PENDENTE]: 'pendente',
        [CHECKLIST_STATUS.EM_CONFERENCIA]: 'emConferencia',
        [CHECKLIST_STATUS.APROVADO]: 'aprovado',
        [CHECKLIST_STATUS.REPROVADO]: 'reprovado',
    }[status] || 'pendente'}`);
    const sectionTitle = (section) => t(`painel.comercial.agendamentos.checklist.sections.${section}`, {
        defaultValue: section,
    });
    const sections = [...new Set(checkDefs.map((c) => c.section))];
    const handlePrint = async () => {
        setPrinting(true);
        try {
            const fotoUrls = [];
            for (const path of item.fotos || []) {
                try {
                    const signed = await getSignedFileUrl(path);
                    fotoUrls.push(signed || path);
                }
                catch {
                    fotoUrls.push(path);
                }
            }
            const { generateChecklistItemPDF } = await import('@painel/lib/pdfChecklistItem');
            await generateChecklistItemPDF({
                item,
                saida,
                fotoUrls,
                t,
                language: i18n.language,
            });
        }
        catch (err) {
            window.alert(err?.message || t('painel.logistica.carregamentos.checklistPrintError'));
        }
        finally {
            setPrinting(false);
        }
    };
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => { if (v) return; if (previewPhotoIndex != null) { setPreviewPhotoIndex(null); return; } onClose(); }, children: _jsxs(DialogContent, { className: "flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl", children: [_jsxs(DialogHeader, { className: "space-y-2 border-b border-border px-6 py-4", children: [_jsxs(DialogTitle, { className: "flex items-center gap-2", children: [_jsx(ClipboardList, { className: "h-5 w-5 text-[#2575D1]" }), t('painel.logistica.carregamentos.checklistItemTitle')] }), _jsxs("div", { className: "flex flex-wrap items-center gap-2", children: [_jsxs("p", { className: "text-sm text-muted-foreground", children: [saida?.codigo || item.saida_codigo, " \u00B7 ", item.label] }), itemHasNoConfiguredChecklist(item) ? null : (_jsx("span", { className: cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', STATUS_STYLE[item.status] || STATUS_STYLE.pendente), children: statusLabel(item.status) }))] })] }), _jsxs("div", { className: "min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4", children: [_jsx("div", { className: "grid grid-cols-2 gap-2 sm:grid-cols-3", children: item.kind === CHECKLIST_KIND.TANQUE_VAZIO || item.tanque_vazio ? (_jsxs(_Fragment, { children: [_jsx(InfoChip, { label: t('painel.comercial.agendamentos.checklist.fields.tipo'), value: item.tipo_label || 'Genérico' }), _jsx(InfoChip, { label: "Carregamento", value: item.produto || item.label || '—' })] })) : (_jsxs(_Fragment, { children: [_jsx(InfoChip, { label: t('painel.comercial.agendamentos.checklist.fields.produto'), value: item.produto }), _jsx(InfoChip, { label: t('painel.comercial.agendamentos.checklist.fields.tipo'), value: item.tipo_label }), _jsx(InfoChip, { label: t('painel.comercial.agendamentos.checklist.fields.quantidade'), value: item.quantidade }), _jsx(InfoChip, { label: t('painel.comercial.agendamentos.checklist.fields.lote'), value: item.lote }), item.kind === CHECKLIST_KIND.CONVENCIONAL ? (_jsx(InfoChip, { label: t('painel.comercial.agendamentos.checklist.fields.tanque'), value: [item.vasilhame_placa, item.vasilhame_barril]
                                            .filter(Boolean)
                                            .join(' / ') || '—' })) : null, _jsx(InfoChip, { label: t('painel.comercial.agendamentos.checklist.fields.fabricacao'), value: formatDateSafe(item.data_fabricacao, i18n.language) }), _jsx(InfoChip, { label: t('painel.comercial.agendamentos.checklist.fields.validade'), value: formatDateSafe(item.data_validade, i18n.language) })] })) }), item.kind === CHECKLIST_KIND.CONVENCIONAL && item.lacres?.length > 0 ? (_jsxs("div", { className: "space-y-2 rounded-lg border border-border p-3", children: [_jsx("p", { className: "text-xs font-semibold uppercase tracking-wide text-muted-foreground", children: t('painel.comercial.agendamentos.checklist.sections.lacres') }), _jsx("div", { className: "flex flex-wrap gap-2", children: item.lacres.map((l, i) => (_jsx("span", { className: "inline-flex rounded-md border border-border bg-muted/40 px-2.5 py-1 font-mono text-sm font-medium", children: l.numero }, `${l.numero}-${i}`))) })] })) : null, sections.map((section) => (_jsxs("div", { className: "space-y-1.5", children: [_jsx("p", { className: "text-xs font-semibold uppercase tracking-wide text-muted-foreground", children: sectionTitle(section) }), section === VALIDADE_TESTES_SECTION && item.validade_testes ? (_jsx(ValidadeTestesResumo, { validade: item.validade_testes, t: t, language: i18n.language })) : null, section === ESLINGA_COLOR_SECTION && item.validade_testes?.color_cod ? (_jsxs("div", { className: "rounded-lg border border-border bg-muted/30 px-3 py-2", children: [_jsx("p", { className: "text-[10px] uppercase tracking-wide text-muted-foreground", children: t('painel.comercial.agendamentos.checklist.eslingaColor.colorLabel') }), _jsx("p", { className: cn('mt-0.5 text-sm font-bold', COLOR_COD_TEXT_CLASS[item.validade_testes.color_cod] || 'text-foreground'), children: t(`painel.configuracao.checklistExpedicao.validadeTestes.destinos.colorOptions.${item.validade_testes.color_cod}`, { defaultValue: item.validade_testes.color_cod }) })] })) : null, checkDefs
                                    .filter((c) => c.section === section)
                                    .map((c) => {
                                    const answer = normalizeCheckValue(item.checks?.[c.key]);
                                    const meta = ANSWER_META[answer];
                                    const Icon = meta?.icon;
                                    const teste = section === VALIDADE_TESTES_SECTION
                                        ? (item.validade_testes?.testes || []).find((row) => row.key === c.key)
                                        : null;
                                    return (_jsxs("div", { className: "flex flex-col gap-1 rounded-lg border border-border px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between", children: [_jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "text-sm leading-snug", children: teste?.nome || checkDefLabel(c, t) }), teste ? (_jsxs("p", { className: "mt-0.5 text-xs text-muted-foreground", children: [teste.validade != null ? (_jsxs(_Fragment, { children: [t('painel.comercial.agendamentos.checklist.validadeTestes.validade'), ":", ' ', t('painel.comercial.agendamentos.checklist.validadeTestes.prazoDias', { dias: teste.validade }), ' · '] })) : null, t('painel.comercial.agendamentos.checklist.validadeTestes.prazo'), ":", ' ', t('painel.comercial.agendamentos.checklist.validadeTestes.prazoDias', {
                                                                dias: teste.dias,
                                                            }), ' · ', t(teste.validade != null
                                                                ? 'painel.comercial.agendamentos.checklist.validadeTestes.prazoMinimo'
                                                                : 'painel.comercial.agendamentos.checklist.validadeTestes.dataLimiteExecucao'), ": ", formatDataLimiteTestes(teste.data_limite, i18n.language)] })) : null] }), meta ? (_jsxs("span", { className: cn('inline-flex items-center gap-1 text-xs font-semibold', meta.className), children: [Icon ? _jsx(Icon, { className: "h-3.5 w-3.5" }) : null, t(meta.labelKey)] })) : (_jsx("span", { className: "text-xs text-muted-foreground", children: "\u2014" }))] }, c.key));
                                })] }, section))), _jsxs("div", { className: "space-y-2", children: [_jsx("p", { className: "text-xs font-semibold uppercase tracking-wide text-muted-foreground", children: t('painel.comercial.agendamentos.checklist.sections.fotos') }), (item.fotos || []).length > 0 ? (_jsx("div", { className: "flex flex-wrap gap-2", children: item.fotos.map((url, photoIndex) => (_jsx("button", { type: "button", onClick: () => setPreviewPhotoIndex(photoIndex), className: "rounded-lg hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2575D1]", "aria-label": `${t('painel.comercial.agendamentos.checklist.photoPreviewTitle')}: ${t('painel.comercial.agendamentos.checklist.photoAlt')} (${photoIndex + 1})`, children: _jsx(SignedImage, { url: url, alt: t('painel.comercial.agendamentos.checklist.photoAlt'), className: "h-20 w-20 rounded-lg border object-cover" }) }, url))) })) : (_jsx("p", { className: "text-sm text-muted-foreground", children: t('painel.logistica.carregamentos.checklistNoPhotos') }))] }), item.conferido_em ? (_jsx("p", { className: "text-xs text-muted-foreground", children: t('painel.comercial.agendamentos.checklist.itemValidatedAt', {
                                date: new Date(item.conferido_em).toLocaleString(i18n.language || 'pt-BR', {
                                    day: '2-digit',
                                    month: '2-digit',
                                    year: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                }),
                                operador: item.conferido_por_nome || '—',
                            }) })) : null] }), previewPhotoIndex != null ? (_jsx(ChecklistPhotoPreview, { urls: item.fotos || [], models: item.foto_modelos, index: previewPhotoIndex, onClose: () => setPreviewPhotoIndex(null), onChangeIndex: setPreviewPhotoIndex })) : null, _jsxs(DialogFooter, { className: "border-t border-border bg-muted/30 px-6 py-3 gap-2", children: [_jsx(Button, { type: "button", variant: "outline", onClick: onClose, children: t('buttons.close') }), _jsxs(Button, { type: "button", onClick: handlePrint, disabled: printing, className: "gap-2", children: [printing ? (_jsx(Loader2, { className: "h-4 w-4 animate-spin" })) : (_jsx(FileText, { className: "h-4 w-4" })), t('painel.logistica.carregamentos.checklistPrint')] })] })] }) }));
}
function formatDateSafe(value, language = 'pt-BR') {
    if (!value)
        return '—';
    const raw = String(value);
    const date = raw.includes('T') ? new Date(raw) : new Date(`${raw.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(date.getTime()))
        return '—';
    return date.toLocaleDateString(language || 'pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    });
}
