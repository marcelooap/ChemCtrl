import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { Textarea } from '@shared/components/ui/textarea';
import { Loader2 } from 'lucide-react';
import { EQUIPMENT_TYPES } from '@industrializacao/lib/equipmentUtils';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { translateEquipmentType } from '@/i18n/domainMaps';
import UploadField from './UploadField';
const EMPTY = {
    name: '', type: 'Balança', manufacturer: '', model: '', serial_number: '',
    patrimony_number: '', location: '', responsible: '', lab_responsible: '',
    calibration_periodicity_days: 365, calibration_company: '',
    calibration_responsible: '', certificate_number: '', last_calibration_date: '',
    next_calibration_date: '', observations: '', image_url: '', certificate_url: '', manual_url: '',
};
export default function EquipmentFormDialog({ open, onClose, onSave, equipment }) {
    const { t } = useTranslation();
    const { user } = useInternalAuth();
    const [form, setForm] = useState(EMPTY);
    const [saving, setSaving] = useState(false);
    useEffect(() => {
        if (open)
            setForm(equipment ? { ...EMPTY, ...equipment } : EMPTY);
    }, [equipment?.id, open]);
    const set = (k, v) => {
        setForm((p) => {
            const next = { ...p, [k]: v };
            if (k === 'last_calibration_date' || k === 'calibration_periodicity_days') {
                const baseDate = k === 'last_calibration_date' ? v : p.last_calibration_date;
                const days = k === 'calibration_periodicity_days' ? v : p.calibration_periodicity_days;
                if (baseDate && days) {
                    const d = new Date(baseDate + 'T00:00:00');
                    d.setDate(d.getDate() + Number(days));
                    next.next_calibration_date = d.toISOString().split('T')[0];
                }
                else {
                    next.next_calibration_date = '';
                }
            }
            return next;
        });
    };
    const handleSubmit = async () => {
        if (!form.name || !form.type) {
            alert(t('quality.equipment.formDialog.errors.required'));
            return;
        }
        setSaving(true);
        try {
            await onSave({ ...form, responsible: user?.nome || user?.nome_completo || '' });
            onClose();
        }
        catch (err) {
            alert(t('quality.equipment.formDialog.errors.saveFailed', { message: err.message }));
        }
        finally {
            setSaving(false);
        }
    };
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && onClose(), children: _jsxs(DialogContent, { className: "max-w-2xl max-h-[92vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: equipment ? t('quality.equipment.formDialog.editTitle') : t('quality.equipment.formDialog.newTitle') }) }), _jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-3 py-2", children: [_jsxs("div", { className: "sm:col-span-2", children: [_jsxs(Label, { className: "text-xs", children: [t('quality.equipment.formDialog.name'), " *"] }), _jsx(Input, { value: form.name, onChange: (e) => set('name', e.target.value) })] }), _jsxs("div", { children: [_jsxs(Label, { className: "text-xs", children: [t('quality.equipment.formDialog.type'), " *"] }), _jsxs(Select, { value: form.type, onValueChange: (v) => set('type', v), children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, {}) }), _jsx(SelectContent, { children: EQUIPMENT_TYPES.map((et) => _jsx(SelectItem, { value: et, children: translateEquipmentType(et) }, et)) })] })] }), _jsxs("div", { children: [_jsx(Label, { className: "text-xs", children: t('quality.equipment.formDialog.manufacturer') }), _jsx(Input, { value: form.manufacturer, onChange: (e) => set('manufacturer', e.target.value) })] }), _jsxs("div", { children: [_jsx(Label, { className: "text-xs", children: t('quality.equipment.formDialog.model') }), _jsx(Input, { value: form.model, onChange: (e) => set('model', e.target.value) })] }), _jsxs("div", { children: [_jsx(Label, { className: "text-xs", children: t('quality.equipment.formDialog.serialNumber') }), _jsx(Input, { value: form.serial_number, onChange: (e) => set('serial_number', e.target.value) })] }), _jsxs("div", { children: [_jsx(Label, { className: "text-xs", children: t('quality.equipment.formDialog.patrimonyNumber') }), _jsx(Input, { value: form.patrimony_number, onChange: (e) => set('patrimony_number', e.target.value) })] }), _jsxs("div", { children: [_jsx(Label, { className: "text-xs", children: t('quality.equipment.formDialog.location') }), _jsx(Input, { value: form.location, onChange: (e) => set('location', e.target.value) })] }), _jsxs("div", { children: [_jsx(Label, { className: "text-xs", children: t('quality.equipment.formDialog.labResponsible') }), _jsx(Input, { value: form.lab_responsible, onChange: (e) => set('lab_responsible', e.target.value) })] }), _jsxs("div", { children: [_jsx(Label, { className: "text-xs", children: t('quality.equipment.formDialog.periodicityDays') }), _jsx(Input, { type: "number", value: form.calibration_periodicity_days, onChange: (e) => set('calibration_periodicity_days', Number(e.target.value)) })] }), _jsxs("div", { className: "sm:col-span-2", children: [_jsx(Label, { className: "text-xs", children: t('quality.equipment.formDialog.calibrationCompany') }), _jsx(Input, { value: form.calibration_company, onChange: (e) => set('calibration_company', e.target.value) })] }), _jsxs("div", { children: [_jsx(Label, { className: "text-xs", children: t('quality.equipment.formDialog.currentCertificate') }), _jsx(Input, { value: form.certificate_number, onChange: (e) => set('certificate_number', e.target.value) })] }), _jsxs("div", { children: [_jsx(Label, { className: "text-xs", children: t('quality.equipment.formDialog.lastCalibration') }), _jsx(Input, { type: "date", value: form.last_calibration_date || '', onChange: (e) => set('last_calibration_date', e.target.value) })] }), _jsxs("div", { children: [_jsx(Label, { className: "text-xs", children: t('quality.equipment.formDialog.nextCalibrationAuto') }), _jsx(Input, { type: "date", value: form.next_calibration_date || '', disabled: true, className: "bg-muted/50 text-gray-500" })] }), _jsxs("div", { className: "sm:col-span-2", children: [_jsx(Label, { className: "text-xs", children: t('common.observations') }), _jsx(Textarea, { rows: 2, value: form.observations || '', onChange: (e) => set('observations', e.target.value) })] }), _jsx(UploadField, { label: t('quality.equipment.formDialog.equipmentImage'), value: form.image_url, onChange: (v) => set('image_url', v), accept: "image/*" }), _jsx(UploadField, { label: t('quality.equipment.formDialog.currentCertificateFile'), value: form.certificate_url, onChange: (v) => set('certificate_url', v), accept: ".pdf,image/*" }), _jsx("div", { className: "sm:col-span-2", children: _jsx(UploadField, { label: t('quality.equipment.formDialog.manufacturerManual'), value: form.manual_url, onChange: (v) => set('manual_url', v), accept: ".pdf,.doc,.docx" }) })] }), _jsxs(DialogFooter, { children: [_jsx(Button, { variant: "outline", onClick: onClose, children: t('buttons.cancel') }), _jsx(Button, { onClick: handleSubmit, disabled: saving, children: saving ? _jsx(Loader2, { className: "w-4 h-4 animate-spin" }) : t('buttons.save') })] })] }) }));
}
