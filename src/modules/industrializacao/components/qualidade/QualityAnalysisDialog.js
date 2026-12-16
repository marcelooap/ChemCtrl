import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { useInternalAuth } from '@/lib/InternalAuthContext';
// eslint-disable-next-line
import { uploadFileToSupabase } from '@industrializacao/api/storage';
import { useToast } from '@shared/components/ui/use-toast';
import { CheckCircle, XCircle, Camera, Trash2, Loader2 } from 'lucide-react';
import { Input } from '@shared/components/ui/input';
import { Button } from '@shared/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import SignedImage from '@industrializacao/components/SignedImage';
import { fmtDate, fmtNumber, fmtVolume } from '@/i18n/formatters';
import { syncOrderFromProductions } from '@industrializacao/lib/orderProductionStatus';
import { isResultadoSalvarRpcMissing, salvarResultado } from '@industrializacao/lib/qualityResultComposition';
const parseArr = (val) => {
    if (!val)
        return [];
    if (Array.isArray(val))
        return val;
    try {
        const parsed = typeof val === 'string' ? JSON.parse(val) : val;
        return Array.isArray(parsed) ? parsed : [];
    }
    catch {
        return [];
    }
};
const isTextAnalysis = (name) => {
    const n = (name || '').toUpperCase().trim();
    return n === 'COR' || n === 'ASPECTO';
};
const RESULT_STATUS_KEYS = {
    Aprovado: 'quality.fields.approved',
    Reprovado: 'quality.fields.rejected',
    'Com Restrição': 'quality.resultStatus.withRestriction',
};
function buildFormFromSources(production, qualityTest, existingResult) {
    const analyses = parseArr(qualityTest?.analyses);
    const savedResults = parseArr(existingResult?.results);
    if (analyses.length > 0) {
        const items = analyses.map((a) => {
            const saved = savedResults.find((r) => r.analysis_name === a.analysis_name);
            return {
                analysis_name: a.analysis_name,
                methodology: a.methodology,
                unit: a.unit,
                min_limit: a.min_limit,
                max_limit: a.max_limit,
                specification: a.specification,
                result: saved?.result ?? '',
                status: saved?.status ?? '—',
            };
        });
        return {
            analyst: existingResult?.analyst || '',
            observations: existingResult?.observations || '',
            results: items,
            sample_photo_url: existingResult?.sample_photo_url || '',
        };
    }
    // Fallback: use saved results as-is when no QualityTest analyses are found
    const items = savedResults.map((r) => ({
        analysis_name: r.analysis_name,
        methodology: r.methodology,
        unit: r.unit,
        min_limit: r.min_limit,
        max_limit: r.max_limit,
        specification: r.specification,
        result: r.result ?? '',
        status: r.status ?? '—',
    }));
    return {
        analyst: existingResult?.analyst || '',
        observations: existingResult?.observations || '',
        results: items,
        sample_photo_url: existingResult?.sample_photo_url || '',
    };
}
/**
 * Modal de análise de qualidade (mesmo usado em Produções CQ e edição de COA).
 * Calcula Aprovado/Reprovado por ensaio e oferece Liberar / Bloquear / Liberar com Pendência.
 */
export default function QualityAnalysisDialog({ open, onOpenChange, production, qualityTest, existingResult, onSaved, }) {
    const { t, i18n } = useTranslation();
    const { user: internalUser } = useInternalAuth();
    const { toast } = useToast();
    const photoInputRef = useRef(null);
    const [analysisForm, setAnalysisForm] = useState({
        analyst: '',
        observations: '',
        results: [],
        sample_photo_url: '',
    });
    const [saving, setSaving] = useState(false);
    const na = t('common.notAvailable');
    const translateResultStatus = useCallback((status) => {
        if (!status || status === '—')
            return na;
        const key = RESULT_STATUS_KEYS[status];
        return key ? t(key) : status;
    }, [t, na]);
    const fmtNum = useCallback((n) => {
        if (n === null || n === undefined || n === '')
            return '';
        const num = typeof n === 'number' ? n : parseFloat(String(n).replace(/\./g, '').replace(',', '.'));
        if (isNaN(num))
            return n;
        return fmtNumber(num, { minimumFractionDigits: 2, maximumFractionDigits: 2 }, i18n.language);
    }, [i18n.language]);
    useEffect(() => {
        if (!open || !production)
            return;
        setAnalysisForm(buildFormFromSources(production, qualityTest, existingResult));
    }, [open, production, qualityTest, existingResult]);
    const handleCapturePhoto = async (e) => {
        const file = e.target.files?.[0];
        if (!file)
            return;
        try {
            const url = await uploadFileToSupabase(file);
            setAnalysisForm((prev) => ({ ...prev, sample_photo_url: url }));
        }
        catch {
            /* silent — same as ProducoesCQ */
        }
    };
    const updateResult = (idx, val) => {
        setAnalysisForm((prev) => {
            const r = [...prev.results];
            r[idx] = { ...r[idx], result: val };
            const item = r[idx];
            if (isTextAnalysis(item.analysis_name)) {
                const spec = (item.specification || '').trim();
                const valUpper = (val || '').trim();
                r[idx].status = valUpper === 'Conforme' || (spec && valUpper === spec) ? 'Aprovado' : 'Reprovado';
            }
            else {
                const num = parseFloat(String(val).replace(/\./g, '').replace(',', '.'));
                if (!isNaN(num)) {
                    if ((item.min_limit != null && num < item.min_limit) || (item.max_limit != null && num > item.max_limit)) {
                        r[idx].status = 'Reprovado';
                    }
                    else {
                        r[idx].status = 'Aprovado';
                    }
                }
                else {
                    r[idx].status = '—';
                }
            }
            return { ...prev, results: r };
        });
    };
    const overallStatus = useMemo(() => {
        const statuses = analysisForm.results.map((r) => r.status);
        if (statuses.length === 0 || statuses.some((s) => s === '—'))
            return null;
        if (statuses.every((s) => s === 'Aprovado'))
            return 'Aprovado';
        if (statuses.some((s) => s === 'Reprovado'))
            return 'Reprovado';
        return 'Aprovado';
    }, [analysisForm.results]);
    const saveAndApprove = async (status) => {
        if (!production)
            return;
        const analystName = internalUser?.nome_completo || internalUser?.nome || '';
        const header = {
            production_id: production.id,
            op_number: production.op_number,
            product: production.product,
            client: production.client,
            lot: production.lot,
            date: new Date().toISOString(),
            analyst: analystName,
            status,
            observations: analysisForm.observations,
            sample_photo_url: analysisForm.sample_photo_url || '',
            created_by_id: existingResult?.created_by_id || internalUser?.id || null,
        };
        const legacy = { ...header, results: analysisForm.results };
        const resultadoId = existingResult
            ? (existingResult.resultado_id || (!existingResult._is_grouped ? existingResult.id : null))
            : null;
        setSaving(true);
        try {
            try {
                await salvarResultado({
                    resultadoId,
                    header,
                    results: analysisForm.results,
                    mode: resultadoId ? 'replace' : 'create',
                });
            }
            catch (err) {
                if (!isResultadoSalvarRpcMissing(err) || existingResult?._is_grouped)
                    throw err;
                if (existingResult?.id)
                    await base44.entities.QualityResult.update(existingResult.id, legacy);
                else
                    await base44.entities.QualityResult.create(legacy);
            }
            const currentStatus = production.status;
            const alreadyFinished = currentStatus === 'Finalizado';
            const alreadyInEnvase = currentStatus === 'Envase';
            const prodUpdates = {
                qc_status: status,
                qc_analyst: analystName,
                qc_observations: analysisForm.observations,
            };
            if (status === 'Reprovado') {
                // CQ reprovado não altera o fluxo da OP — só registra o resultado.
                // Corrige legado: OPs que foram canceladas só por CQ voltam a Finalizado.
                if (currentStatus === 'Cancelado') {
                    prodUpdates.status = 'Finalizado';
                }
            }
            else if (alreadyFinished) {
                prodUpdates.status = 'Finalizado';
            }
            else if (alreadyInEnvase) {
                // Re-edição a partir da COA: não reinicia o envase
                prodUpdates.status = 'Envase';
            }
            else {
                prodUpdates.status = 'Envase';
                if (currentStatus !== 'Envase') {
                    prodUpdates.envase_start_time = new Date().toISOString();
                }
            }
            await base44.entities.Production.update(production.id, prodUpdates);
            if (production.order_id) {
                try {
                    await syncOrderFromProductions(production.order_id, base44.entities);
                }
                catch {
                    toast({
                        title: t('quality.producoesCq.orderSyncWarning', {
                            defaultValue: 'Análise salva, mas o status do pedido pode precisar de atualização. Abra Pedidos para recalcular.',
                        }),
                        variant: 'destructive',
                    });
                }
            }
            onOpenChange(false);
            onSaved?.();
        }
        catch (err) {
            toast({ title: t('quality.producoesCq.saveError'), description: err.message, variant: 'destructive' });
        }
        finally {
            setSaving(false);
        }
    };
    return (_jsx(Dialog, { open: open, onOpenChange: onOpenChange, children: _jsxs(DialogContent, { className: "max-w-4xl max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: t('quality.producoesCq.dialogTitle', { product: production?.product, lot: production?.lot }) }) }), open && production && (_jsxs("div", { children: [_jsxs("div", { className: "grid grid-cols-3 gap-3 text-sm mb-4 bg-muted/50 rounded-lg p-3", children: [_jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.opNumber') }), _jsx("p", { className: "font-bold", children: production.op_number })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.volume') }), _jsx("p", { className: "font-medium", children: fmtVolume(production.volume || 0, 'L', i18n.language) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('common.date') }), _jsx("p", { className: "font-medium", children: fmtDate(production.date, undefined, i18n.language) })] })] }), _jsxs("div", { className: "mb-4 flex items-start justify-between gap-4", children: [_jsxs("div", { children: [_jsx("p", { className: "text-xs font-medium text-muted-foreground", children: t('quality.producoesCq.analystAuto') }), _jsx("p", { className: "text-sm font-semibold text-foreground mt-1", children: t('quality.producoesCq.analystAutoHint') })] }), _jsxs("div", { className: "flex flex-col items-end gap-2", children: [_jsx("input", { ref: photoInputRef, type: "file", accept: "image/*", className: "hidden", onChange: handleCapturePhoto }), analysisForm.sample_photo_url ? (_jsxs("div", { className: "flex items-center gap-2", children: [_jsx(SignedImage, { url: analysisForm.sample_photo_url, alt: t('quality.producoesCq.sampleAlt'), className: "w-16 h-16 object-cover rounded-lg border" }), _jsx("button", { type: "button", onClick: () => setAnalysisForm((prev) => ({ ...prev, sample_photo_url: '' })), className: "p-1 rounded hover:bg-red-50 text-red-500", children: _jsx(Trash2, { className: "w-4 h-4" }) })] })) : (_jsxs("button", { type: "button", onClick: () => photoInputRef.current?.click(), className: "flex items-center gap-2 text-xs font-medium px-3 py-2 rounded-lg border border-dashed border-gray-300 hover:border-[#2575D1] hover:text-[#2575D1] text-gray-500 transition-colors", children: [_jsx(Camera, { className: "w-4 h-4" }), " ", t('quality.producoesCq.samplePhoto')] }))] })] }), _jsx("h4", { className: "text-sm font-semibold mb-2", children: t('quality.producoesCq.resultsTitle', { revision: production.recipe_revision || 'Rev.01' }) }), _jsxs("table", { className: "w-full text-sm border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-xs font-semibold text-muted-foreground", children: [_jsx("th", { className: "px-3 py-2 text-left", children: t('quality.ensaios.table.analysis').toUpperCase() }), _jsx("th", { className: "px-3 py-2 text-left", children: t('quality.producoesCq.table.method') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('quality.producoesCq.table.unitShort') }), _jsx("th", { className: "px-3 py-2 text-right", children: t('quality.fields.min').toUpperCase() }), _jsx("th", { className: "px-3 py-2 text-right", children: t('quality.fields.max').toUpperCase() }), _jsx("th", { className: "px-3 py-2 text-left", children: t('quality.producoesCq.table.specification') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('quality.producoesCq.table.result') }), _jsx("th", { className: "px-3 py-2 text-left", children: t('common.status').toUpperCase() })] }) }), _jsx("tbody", { children: analysisForm.results.map((r, idx) => {
                                        const isText = isTextAnalysis(r.analysis_name);
                                        const statusColor = r.status === 'Aprovado'
                                            ? 'text-green-600 font-semibold'
                                            : r.status === 'Reprovado'
                                                ? 'text-red-600 font-semibold'
                                                : 'text-muted-foreground';
                                        return (_jsxs("tr", { className: "border-t", children: [_jsx("td", { className: "px-3 py-2 font-medium", children: r.analysis_name }), _jsx("td", { className: "px-3 py-2", children: r.methodology }), _jsx("td", { className: "px-3 py-2", children: r.unit || na }), _jsx("td", { className: "px-3 py-2 text-right", children: isText ? na : r.min_limit != null ? fmtNum(r.min_limit) : na }), _jsx("td", { className: "px-3 py-2 text-right", children: isText ? na : r.max_limit != null ? fmtNum(r.max_limit) : na }), _jsx("td", { className: "px-3 py-2 text-xs", children: isText ? r.specification || na : na }), _jsx("td", { className: "px-2 py-1", children: isText ? (_jsxs(Select, { value: r.result, onValueChange: (v) => updateResult(idx, v), children: [_jsx(SelectTrigger, { className: "h-8 text-xs", children: _jsx(SelectValue, { placeholder: t('quality.producoesCq.conformPlaceholder') }) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "Conforme", children: t('quality.resultStatus.conforming') }), r.specification && r.specification !== 'Conforme' && (_jsx(SelectItem, { value: r.specification, children: r.specification })), _jsx(SelectItem, { value: "N\u00E3o Conforme", children: t('quality.resultStatus.nonConforming') })] })] })) : (_jsx(Input, { value: r.result, onChange: (e) => updateResult(idx, e.target.value), className: "h-8 text-xs", placeholder: t('quality.producoesCq.resultPlaceholder') })) }), _jsx("td", { className: `px-3 py-2 text-xs ${statusColor}`, children: translateResultStatus(r.status) })] }, idx));
                                    }) })] }), _jsxs("div", { className: "mt-4", children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('common.observations') }), _jsx("textarea", { className: "w-full border rounded-md px-3 py-2 text-sm", rows: 2, value: analysisForm.observations, onChange: (e) => setAnalysisForm((prev) => ({ ...prev, observations: e.target.value })) })] }), _jsx("div", { className: "mt-4 pt-4 border-t", children: _jsxs("div", { className: "flex items-center justify-between", children: [_jsx("span", { className: "text-sm font-semibold text-foreground", children: t('quality.fields.finalStatus') }), overallStatus ? (_jsxs("span", { className: `inline-flex items-center gap-1.5 text-sm font-bold px-4 py-2 rounded-lg ${overallStatus === 'Aprovado' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`, children: [overallStatus === 'Aprovado' ? _jsx(CheckCircle, { className: "w-4 h-4" }) : _jsx(XCircle, { className: "w-4 h-4" }), translateResultStatus(overallStatus)] })) : (_jsx("span", { className: "text-sm text-muted-foreground", children: t('quality.producoesCq.fillAllResults') }))] }) }), _jsxs("div", { className: "flex justify-end gap-2 mt-4", children: [_jsx(Button, { variant: "outline", onClick: () => onOpenChange(false), disabled: saving, children: t('buttons.cancel') }), _jsx(Button, { variant: "outline", className: "text-amber-600 border-amber-300", disabled: saving, onClick: () => saveAndApprove('Com Restrição'), children: saving ? (_jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 mr-2 animate-spin" }), "..."] })) : (t('quality.producoesCq.releaseWithPending')) }), _jsx(Button, { variant: "destructive", disabled: saving, onClick: () => saveAndApprove('Reprovado'), children: saving ? (_jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 mr-2 animate-spin" }), "..."] })) : (t('quality.producoesCq.block')) }), _jsx(Button, { onClick: () => saveAndApprove('Aprovado'), disabled: overallStatus !== 'Aprovado' || saving, className: "text-white", style: { background: overallStatus === 'Aprovado' ? '#2575D1' : '#94a3b8' }, title: overallStatus !== 'Aprovado' ? t('quality.producoesCq.allMustApprove') : '', children: saving ? (_jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 mr-2 animate-spin" }), " ", t('common.saving')] })) : (t('quality.producoesCq.saveAndRelease')) })] })] }))] }) }));
}
