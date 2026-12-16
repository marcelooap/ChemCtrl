import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Box, Flame, Link2, Loader2, Lock, Scale, Shield, Sparkles, Tag, Zap, } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { Checkbox } from '@shared/components/ui/checkbox';
import { Label } from '@shared/components/ui/label';
import { Textarea } from '@shared/components/ui/textarea';
import { RadioGroup, RadioGroupItem } from '@shared/components/ui/radio-group';
import { useToast } from '@shared/components/ui/use-toast';
import { ANSWER, buildAnswersPayload, getEtapaCancelLabelKey, getEtapaConfirmLabelKey, getEtapaTitleKey, getQuestionsForEtapa, validateAnswers, } from '@industrializacao/lib/checklists/operationalChecklistConfig';
import { getChecklistErrorMessage, submitOperationalChecklist, } from '@industrializacao/lib/checklists/submitOperationalChecklist';
import { cn } from '@shared/lib/utils';
const ICON_MAP = {
    zap: Zap,
    flame: Flame,
    scale: Scale,
    box: Box,
    link: Link2,
    shield: Shield,
    lock: Lock,
    sparkles: Sparkles,
    alert: AlertTriangle,
    seal: Lock,
    tag: Tag,
};
/**
 * Modal genérico de checklist operacional.
 * @param {{
 *   open: boolean,
 *   onOpenChange: (open: boolean) => void,
 *   etapa: string,
 *   production: object|null,
 *   recipe?: object|null,
 *   onCompleted: () => void | Promise<void>,
 * }} props
 */
export default function OperationalChecklistModal({ open, onOpenChange, etapa, production, recipe = null, onCompleted, }) {
    const { t } = useTranslation();
    const { toast } = useToast();
    const questions = useMemo(() => getQuestionsForEtapa(etapa, recipe), [etapa, recipe]);
    const [answers, setAnswers] = useState({});
    const [errors, setErrors] = useState({});
    const [submitting, setSubmitting] = useState(false);
    const [attempted, setAttempted] = useState(false);
    useEffect(() => {
        if (!open)
            return;
        setAnswers({});
        setErrors({});
        setSubmitting(false);
        setAttempted(false);
    }, [open, etapa, production?.id]);
    const validation = useMemo(() => validateAnswers(questions, answers), [questions, answers]);
    const canSubmit = validation.ok && !submitting;
    const setAnswer = (key, value) => {
        setAnswers((prev) => ({
            ...prev,
            [key]: { ...prev[key], answer: value },
        }));
        setErrors((prev) => {
            if (!prev[key])
                return prev;
            const next = { ...prev };
            delete next[key];
            return next;
        });
    };
    const setObservation = (key, value) => {
        setAnswers((prev) => ({
            ...prev,
            [key]: { ...prev[key], observacao: value },
        }));
        setErrors((prev) => {
            if (!prev[key])
                return prev;
            const next = { ...prev };
            delete next[key];
            return next;
        });
    };
    const handleConfirm = async () => {
        setAttempted(true);
        const result = validateAnswers(questions, answers);
        if (!result.ok) {
            setErrors(result.errors);
            return;
        }
        if (!production?.id)
            return;
        setSubmitting(true);
        try {
            const payload = buildAnswersPayload(questions, answers, t);
            await submitOperationalChecklist({
                productionId: production.id,
                etapa,
                answers: payload,
            });
            await onCompleted?.();
            onOpenChange(false);
            toast({ title: t('production.operationalChecklist.submitSuccess') });
        }
        catch (err) {
            toast({
                title: t('production.operationalChecklist.submitError'),
                description: getChecklistErrorMessage(err) || String(err),
                variant: 'destructive',
            });
        }
        finally {
            setSubmitting(false);
        }
    };
    const handleCancel = () => {
        if (submitting)
            return;
        onOpenChange(false);
    };
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => {
            if (submitting)
                return;
            onOpenChange(v);
        }, children: _jsxs(DialogContent, { className: "flex max-h-[85vh] w-[min(70vw,48rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0", onInteractOutside: (e) => submitting && e.preventDefault(), onEscapeKeyDown: (e) => submitting && e.preventDefault(), children: [_jsxs(DialogHeader, { className: "flex-shrink-0 border-b border-border px-6 py-4", children: [_jsx(DialogTitle, { className: "text-base font-bold", children: t(getEtapaTitleKey(etapa)) }), production && (_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.operationalChecklist.subtitle', {
                                op: production.op_number || '—',
                                product: production.product || '—',
                            }) }))] }), _jsx("div", { className: "min-h-0 flex-1 space-y-3 overflow-y-auto px-6 py-4", children: questions.map((q) => {
                        const Icon = ICON_MAP[q.icon] || AlertTriangle;
                        const state = answers[q.key] || {};
                        const errorKey = errors[q.key] || (attempted ? validation.errors[q.key] : null);
                        const showError = Boolean(errorKey);
                        const showObs = q.observationWhen != null && state.answer === q.observationWhen;
                        const answerBlocks = state.answer &&
                            ((q.requiredAnswer && state.answer !== q.requiredAnswer) ||
                                (q.allowedAnswers && !q.allowedAnswers.includes(state.answer)));
                        return (_jsx("div", { className: cn('rounded-xl border bg-card p-4 shadow-sm transition-colors', showError || answerBlocks
                                ? 'border-red-400 bg-red-50/60'
                                : 'border-border'), children: _jsxs("div", { className: "flex items-start gap-3", children: [_jsx("div", { className: cn('flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg', showError || answerBlocks ? 'bg-red-100' : 'bg-muted'), children: _jsx(Icon, { className: cn('h-4 w-4', showError || answerBlocks ? 'text-red-600' : 'text-muted-foreground'), "aria-hidden": true }) }), _jsxs("div", { className: "min-w-0 flex-1", children: [q.type === 'checkbox' ? (_jsxs("div", { className: "space-y-2", children: [_jsxs("label", { className: "flex cursor-pointer items-start gap-3", children: [_jsx(Checkbox, { checked: state.answer === ANSWER.CONFIRMADO, onCheckedChange: (checked) => setAnswer(q.key, checked ? ANSWER.CONFIRMADO : ''), disabled: submitting, className: "mt-0.5" }), _jsx("span", { className: "text-sm font-medium leading-snug", children: t(q.labelKey) })] }), q.helperKey && (_jsx("p", { className: "pl-7 text-xs text-muted-foreground", children: t(q.helperKey) }))] })) : (_jsxs(_Fragment, { children: [_jsx("p", { className: "mb-3 text-sm font-medium leading-snug", children: t(q.labelKey) }), _jsx(RadioGroup, { value: state.answer || '', onValueChange: (v) => setAnswer(q.key, v), disabled: submitting, className: "flex flex-wrap gap-3", children: (q.options || []).map((opt) => {
                                                            const id = `${q.key}-${opt.value}`;
                                                            const isBlockedOption = q.allowedAnswers &&
                                                                state.answer === opt.value &&
                                                                !q.allowedAnswers.includes(opt.value);
                                                            return (_jsxs("div", { className: "flex items-center gap-2", children: [_jsx(RadioGroupItem, { value: opt.value, id: id }), _jsx(Label, { htmlFor: id, className: cn('cursor-pointer text-sm font-normal', isBlockedOption && 'font-semibold text-red-700'), children: t(opt.labelKey) })] }, opt.value));
                                                        }) })] })), (showError || answerBlocks) && (_jsx("p", { className: "mt-2 text-xs font-medium text-red-600", children: t(errorKey ||
                                                    q.blockMessageKey ||
                                                    'production.operationalChecklist.errors.invalidAnswer') })), showObs && (_jsxs("div", { className: "mt-3 space-y-1.5", children: [_jsxs(Label, { className: "text-xs font-medium", children: [t('production.operationalChecklist.observation'), q.observationRequiredWhen === state.answer && (_jsx("span", { className: "ml-1 text-red-600", children: "*" }))] }), _jsx(Textarea, { value: state.observacao || '', onChange: (e) => setObservation(q.key, e.target.value), placeholder: t('production.operationalChecklist.observationPlaceholder'), disabled: submitting, className: "min-h-[72px] resize-y" })] }))] })] }) }, q.key));
                    }) }), _jsxs("div", { className: "flex flex-shrink-0 justify-end gap-2 border-t border-border bg-muted/30 px-6 py-3", children: [_jsx(Button, { variant: "outline", onClick: handleCancel, disabled: submitting, children: t(getEtapaCancelLabelKey(etapa)) }), _jsx(Button, { onClick: handleConfirm, disabled: !canSubmit, className: "text-white", style: { background: canSubmit ? '#1e40af' : '#94a3b8' }, children: submitting ? (_jsxs(_Fragment, { children: [_jsx(Loader2, { className: "mr-2 h-4 w-4 animate-spin" }), t('common.saving')] })) : (t(getEtapaConfirmLabelKey(etapa))) })] })] }) }));
}
