import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useToast } from '@shared/components/ui/use-toast';
export default function ConfirmDialog({ open, onOpenChange, title, message, onConfirm, confirmLabel, cancelLabel, confirmColor = '#2575D1', }) {
    const { t } = useTranslation();
    const { toast } = useToast();
    const [loading, setLoading] = useState(false);
    // Só fecha o diálogo em caso de sucesso — em falha, mantém aberto e avisa o
    // usuário, em vez de fechar silenciosamente como se a ação tivesse funcionado.
    const handleConfirm = async () => {
        setLoading(true);
        try {
            await onConfirm();
            onOpenChange(false);
        }
        catch (err) {
            toast({
                title: t('common.confirmDialog.actionError'),
                description: err?.message,
                variant: 'destructive',
            });
        }
        finally {
            setLoading(false);
        }
    };
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => { if (!loading)
            onOpenChange(v); }, children: _jsxs(DialogContent, { className: "max-w-md", onInteractOutside: (e) => loading && e.preventDefault(), children: [_jsxs("div", { className: "flex items-start gap-3", children: [_jsx("div", { className: "w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 bg-amber-100", children: _jsx(AlertCircle, { className: "w-5 h-5 text-amber-500" }) }), _jsxs("div", { className: "flex-1", children: [_jsx("h3", { className: "text-sm font-bold", children: title || t('common.confirmDialog.title') }), _jsx("p", { className: "text-xs text-muted-foreground mt-1 leading-relaxed whitespace-pre-line", children: message || t('common.confirmDialog.message') })] })] }), _jsxs("div", { className: "flex justify-end gap-2 mt-4", children: [_jsx(Button, { variant: "outline", onClick: () => onOpenChange(false), disabled: loading, children: cancelLabel || t('buttons.cancel') }), _jsx(Button, { onClick: handleConfirm, disabled: loading, className: "text-white", style: { background: confirmColor }, children: loading ? _jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 mr-2 animate-spin" }), " ", t('common.confirmDialog.processing')] }) : (confirmLabel || t('buttons.confirm')) })] })] }) }));
}
