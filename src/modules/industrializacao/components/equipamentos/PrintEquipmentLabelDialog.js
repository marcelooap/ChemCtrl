import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QRCodeSVG } from 'qrcode.react';
import { Loader2, Printer } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, } from '@shared/components/ui/dialog';
import { useToast } from '@shared/components/ui/use-toast';
import NumberInputBr from '@transbordo/components/NumberInputBr';
import { buildEquipmentLabelData, printEquipmentLabel } from '@industrializacao/lib/labelprint';
import { ensureEquipmentPublicToken } from '@industrializacao/lib/ensurePublicToken';
function PreviewRow({ label, value, stacked = false }) {
    if (stacked) {
        return (_jsxs("div", { className: "min-w-0", children: [_jsx("div", { className: "text-[8px] font-extrabold uppercase leading-none tracking-wide", children: label }), _jsx("div", { className: "mt-px truncate text-[11px] font-bold leading-tight", children: value })] }));
    }
    return (_jsxs("div", { className: "flex min-w-0 items-baseline gap-1 text-[11px] leading-tight", children: [_jsx("span", { className: "shrink-0 font-extrabold uppercase", children: label }), _jsx("span", { className: "shrink-0 font-bold text-black/80", children: "\u2022" }), _jsx("span", { className: "min-w-0 flex-1 truncate font-bold", children: value })] }));
}
function EquipmentLabelPreview({ equipment, publicToken }) {
    const { t, i18n } = useTranslation();
    if (!equipment)
        return null;
    const data = buildEquipmentLabelData(equipment, { lang: i18n.language, t, publicToken });
    const left = [
        ['type', data.type],
        ['manufacturer', data.manufacturer],
        ['model', data.model],
        ['serial', data.serial],
        ['certificate', data.certificate],
    ];
    const right = [
        ['lastCalibration', data.lastCalibration],
        ['nextCalibration', data.nextCalibration],
        ['status', data.status],
    ];
    return (_jsx("div", { className: "flex justify-center", children: _jsxs("div", { className: "flex flex-col overflow-hidden border border-black bg-white text-black shadow-lg", style: { width: 420, height: 200, padding: '5px 12px' }, children: [_jsx("div", { className: "shrink-0 whitespace-nowrap text-[17px] font-extrabold leading-none", children: data.name }), _jsxs("div", { className: "flex min-h-0 flex-1 overflow-hidden pt-1", children: [_jsxs("div", { className: "flex min-w-0 flex-1 flex-col pr-2", children: [_jsxs("div", { className: "flex min-h-0 flex-1 gap-2", children: [_jsx("div", { className: "flex min-w-0 flex-1 flex-col justify-between pb-0.5", children: left.map(([key, value]) => (_jsx(PreviewRow, { label: data.labels[key], value: value }, key))) }), _jsx("div", { className: "flex w-[34%] shrink-0 flex-col justify-start gap-1.5", children: right.map(([key, value]) => (_jsx(PreviewRow, { stacked: true, label: data.labels[key], value: value }, key))) })] }), _jsxs("div", { className: "flex min-w-0 items-baseline gap-1 text-[11px] leading-tight", children: [_jsx("span", { className: "shrink-0 font-extrabold uppercase", children: data.labels.responsible }), _jsx("span", { className: "shrink-0 font-bold text-black/80", children: "\u2022" }), _jsx("span", { className: "min-w-0 font-bold", children: data.responsible })] })] }), _jsxs("div", { className: "flex w-[88px] shrink-0 flex-col items-center border-l border-black pl-2", children: [_jsx("div", { className: "flex flex-1 items-center justify-center py-0.5", children: data.qrText ? (_jsx(QRCodeSVG, { value: data.qrText, size: 64, level: "M", bgColor: "#ffffff", fgColor: "#000000" })) : (_jsx(Loader2, { className: "h-5 w-5 animate-spin text-neutral-400" })) }), _jsx("div", { className: "text-center text-[6px] font-bold uppercase leading-tight", children: data.labels.qrHint })] })] }), _jsxs("div", { className: "mt-0.5 flex min-w-0 shrink-0 items-baseline gap-1 text-[11px] font-extrabold uppercase", children: [_jsx("span", { className: "shrink-0", children: data.labels.location }), _jsx("span", { className: "shrink-0 font-bold text-black/80", children: "\u2022" }), _jsx("span", { className: "min-w-0 flex-1 truncate text-[12px]", children: data.location })] })] }) }));
}
export default function PrintEquipmentLabelDialog({ open, onOpenChange, equipment }) {
    const { t, i18n } = useTranslation();
    const { toast } = useToast();
    const sessionKey = open && equipment ? String(equipment.id || equipment.name || '') : '';
    const [formSession, setFormSession] = useState('');
    const [qty, setQty] = useState(1);
    const [printing, setPrinting] = useState(false);
    const [publicToken, setPublicToken] = useState('');
    const [preparing, setPreparing] = useState(false);
    if (sessionKey !== formSession) {
        setFormSession(sessionKey);
        setQty(1);
        setPublicToken(equipment?.public_token || '');
    }
    useEffect(() => {
        if (!open || !equipment?.id)
            return undefined;
        let cancelled = false;
        (async () => {
            setPreparing(true);
            try {
                const token = await ensureEquipmentPublicToken(equipment);
                if (!cancelled)
                    setPublicToken(token || '');
            }
            catch (err) {
                if (!cancelled) {
                    setPublicToken('');
                    toast({
                        title: t('quality.equipment.card.printLabel'),
                        description: err?.message || t('quality.equipment.label.printFailed', { message: '' }),
                        variant: 'destructive',
                    });
                }
            }
            finally {
                if (!cancelled)
                    setPreparing(false);
            }
        })();
        return () => { cancelled = true; };
    }, [open, equipment?.id]); // eslint-disable-line react-hooks/exhaustive-deps
    const qtyOk = Number.isFinite(Number(qty)) && Number(qty) >= 1;
    const handlePrint = async () => {
        if (!equipment || !qtyOk) {
            toast({
                title: t('quality.equipment.card.printLabel'),
                description: t('quality.equipment.label.qtyRequired'),
                variant: 'destructive',
            });
            return;
        }
        setPrinting(true);
        try {
            await printEquipmentLabel(equipment, {
                copies: Math.round(Number(qty)),
                locale: i18n.language,
                publicToken,
            });
            onOpenChange?.(false);
        }
        catch (err) {
            toast({
                title: t('quality.equipment.card.printLabel'),
                description: err?.message || t('quality.equipment.label.printFailed', { message: '' }),
                variant: 'destructive',
            });
        }
        finally {
            setPrinting(false);
        }
    };
    return (_jsx(Dialog, { open: open, onOpenChange: onOpenChange, children: _jsxs(DialogContent, { className: "flex max-h-[92vh] max-w-[760px] flex-col overflow-hidden", children: [_jsx(DialogHeader, { className: "shrink-0", children: _jsx(DialogTitle, { children: t('quality.equipment.card.printLabel') }) }), equipment && (_jsxs("div", { className: "min-h-0 flex-1 space-y-5 overflow-y-auto pr-1", children: [_jsx("div", { className: "overflow-x-auto rounded-lg bg-muted/40 px-3 py-4", children: _jsx(EquipmentLabelPreview, { equipment: equipment, publicToken: publicToken }) }), _jsxs("div", { className: "max-w-xs", children: [_jsxs("label", { className: "mb-1 block text-xs font-medium text-muted-foreground", children: [t('quality.equipment.label.qty'), " *"] }), _jsx(NumberInputBr, { value: qty, onChange: (v) => setQty(v === '' ? '' : Math.max(1, Math.round(Number(v) || 1))), decimals: 0, min: 1, placeholder: "1", "aria-label": t('quality.equipment.label.qty') }, `qty-${sessionKey}`)] })] })), _jsxs(DialogFooter, { className: "mt-2 shrink-0", children: [_jsx(Button, { variant: "outline", onClick: () => onOpenChange?.(false), disabled: printing, children: t('buttons.cancel') }), _jsx(Button, { onClick: handlePrint, disabled: printing || preparing || !qtyOk || !publicToken, className: "text-white", style: { background: '#2575D1' }, children: printing
                                ? _jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 mr-2 animate-spin" }), " ", t('quality.equipment.label.printing')] })
                                : _jsxs(_Fragment, { children: [_jsx(Printer, { className: "w-4 h-4 mr-2" }), " ", t('quality.equipment.label.confirm')] }) })] })] }) }));
}
