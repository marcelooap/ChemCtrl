import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import { Textarea } from '@shared/components/ui/textarea';
import { Loader2 } from 'lucide-react';
import UploadField from './UploadField';
const EMPTY = { date: '', certificate_number: '', company: '', responsible: '', next_calibration_date: '', certificate_url: '', observations: '' };
export default function CalibrationDialog({ open, onClose, onSave, equipment }) {
    const { t } = useTranslation();
    const [form, setForm] = useState(EMPTY);
    const [saving, setSaving] = useState(false);
    const set = (k, v) => {
        setForm((p) => {
            const next = { ...p, [k]: v };
            if (k === 'date' && equipment?.calibration_periodicity_days) {
                const d = new Date(v + 'T00:00:00');
                d.setDate(d.getDate() + Number(equipment.calibration_periodicity_days));
                next.next_calibration_date = d.toISOString().split('T')[0];
            }
            return next;
        });
    };
    const handleSubmit = async () => {
        if (!form.date) {
            alert(t('quality.equipment.calibrationDialog.errors.dateRequired'));
            return;
        }
        setSaving(true);
        try {
            await onSave({
                ...form,
                company: form.company || equipment?.calibration_company || '',
                responsible: form.responsible || equipment?.calibration_responsible || '',
            });
            setForm(EMPTY);
            onClose();
        }
        catch (err) {
            alert(t('quality.equipment.calibrationDialog.errors.generic', { message: err.message }));
        }
        finally {
            setSaving(false);
        }
    };
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && onClose(), children: _jsxs(DialogContent, { className: "max-w-lg", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: t('quality.equipment.calibrationDialog.title', { name: equipment?.name }) }) }), _jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-3 py-2", children: [_jsxs("div", { children: [_jsxs(Label, { className: "text-xs", children: [t('quality.equipment.calibrationDialog.date'), " *"] }), _jsx(Input, { type: "date", value: form.date, onChange: (e) => set('date', e.target.value) })] }), _jsxs("div", { children: [_jsx(Label, { className: "text-xs", children: t('quality.equipment.calibrationDialog.certificateNumber') }), _jsx(Input, { value: form.certificate_number, onChange: (e) => set('certificate_number', e.target.value) })] }), _jsxs("div", { children: [_jsx(Label, { className: "text-xs", children: t('quality.equipment.calibrationDialog.company') }), _jsx(Input, { value: form.company, onChange: (e) => set('company', e.target.value) })] }), _jsxs("div", { children: [_jsx(Label, { className: "text-xs", children: t('quality.equipment.calibrationDialog.responsible') }), _jsx(Input, { value: form.responsible, onChange: (e) => set('responsible', e.target.value) })] }), _jsxs("div", { className: "sm:col-span-2", children: [_jsx(Label, { className: "text-xs", children: t('quality.equipment.calibrationDialog.nextCalibration') }), _jsx(Input, { type: "date", value: form.next_calibration_date, onChange: (e) => set('next_calibration_date', e.target.value) })] }), _jsxs("div", { className: "sm:col-span-2", children: [_jsx(Label, { className: "text-xs", children: t('common.observations') }), _jsx(Textarea, { rows: 2, value: form.observations, onChange: (e) => set('observations', e.target.value) })] }), _jsx("div", { className: "sm:col-span-2", children: _jsx(UploadField, { label: t('quality.equipment.calibrationDialog.certificatePdf'), value: form.certificate_url, onChange: (v) => set('certificate_url', v), accept: ".pdf,image/*" }) })] }), _jsxs(DialogFooter, { children: [_jsx(Button, { variant: "outline", onClick: onClose, children: t('buttons.cancel') }), _jsx(Button, { onClick: handleSubmit, disabled: saving, children: saving ? _jsx(Loader2, { className: "w-4 h-4 animate-spin" }) : t('quality.equipment.calibrationDialog.register') })] })] }) }));
}
