import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { Label } from '@shared/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, } from '@shared/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from '@shared/components/ui/select';
import { listMisturadoresAtivos } from '@painel/lib/misturadoresCadastro';
export default function MisturadorSelectModal({ open, onOpenChange, production, onConfirm, }) {
    const { t } = useTranslation();
    const [misturadores, setMisturadores] = useState([]);
    const [loadingList, setLoadingList] = useState(false);
    const [selected, setSelected] = useState('');
    const [saving, setSaving] = useState(false);
    useEffect(() => {
        if (!open)
            return;
        let cancelled = false;
        setSelected('');
        setLoadingList(true);
        listMisturadoresAtivos(production?.client)
            .then((list) => {
            if (!cancelled)
                setMisturadores(list);
        })
            .catch(() => {
            if (!cancelled)
                setMisturadores([]);
        })
            .finally(() => {
            if (!cancelled)
                setLoadingList(false);
        });
        return () => {
            cancelled = true;
        };
    }, [open, production?.client]);
    const handleSubmit = async (e) => {
        e?.preventDefault?.();
        if (!selected || saving)
            return;
        setSaving(true);
        try {
            await onConfirm?.(selected);
            onOpenChange?.(false);
        }
        finally {
            setSaving(false);
        }
    };
    return (_jsx(Dialog, { open: open, onOpenChange: (next) => { if (!saving)
            onOpenChange?.(next); }, children: _jsxs(DialogContent, { className: "sm:max-w-md", children: [_jsxs(DialogHeader, { children: [_jsx(DialogTitle, { children: t('production.mixerModal.title', { defaultValue: 'Selecionar Misturador' }) }), production && (_jsx(DialogDescription, { children: t('production.mixerModal.description', {
                                defaultValue: 'Informe o misturador que será usado na OP {{op}} ({{product}}).',
                                op: production.op_number,
                                product: production.product,
                            }) }))] }), _jsxs("form", { onSubmit: handleSubmit, className: "space-y-4", children: [_jsxs("div", { className: "space-y-2", children: [_jsx(Label, { htmlFor: "misturador-select", children: t('production.mixerModal.fieldLabel', { defaultValue: 'Misturador' }) }), _jsxs(Select, { value: selected, onValueChange: setSelected, disabled: loadingList || saving, children: [_jsx(SelectTrigger, { id: "misturador-select", className: "w-full", children: _jsx(SelectValue, { placeholder: loadingList
                                                    ? t('common.loading', { defaultValue: 'Carregando...' })
                                                    : t('production.mixerModal.placeholder', {
                                                        defaultValue: 'Selecione o misturador...',
                                                    }) }) }), _jsx(SelectContent, { children: misturadores.map((nome) => (_jsx(SelectItem, { value: nome, children: nome }, nome))) })] })] }), _jsxs(DialogFooter, { className: "gap-2 sm:gap-0", children: [_jsx(Button, { type: "button", variant: "outline", onClick: () => onOpenChange?.(false), disabled: saving, children: t('buttons.cancel', { defaultValue: 'Cancelar' }) }), _jsx(Button, { type: "submit", disabled: !selected || saving || loadingList, className: "text-white", style: { background: '#1e40af' }, children: saving ? (_jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 mr-2 animate-spin" }), t('common.saving', { defaultValue: 'Salvando...' })] })) : (t('buttons.save', { defaultValue: 'Salvar' })) })] })] })] }) }));
}
