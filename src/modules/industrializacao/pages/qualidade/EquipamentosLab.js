import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState, useMemo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { FlaskConical, Plus, Search } from 'lucide-react';
import { base44 } from '@industrializacao/api/base44Client';
import { useRealtimeEntity } from '@industrializacao/hooks/useRealtimeEntity';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { EQUIPMENT_TYPES, getEquipmentStatus } from '@industrializacao/lib/equipmentUtils';
import KpiCards from '@industrializacao/components/equipamentos/KpiCards';
import EquipmentTable from '@industrializacao/components/equipamentos/EquipmentTable';
import EquipmentFormDialog from '@industrializacao/components/equipamentos/EquipmentFormDialog';
import CalibrationDialog from '@industrializacao/components/equipamentos/CalibrationDialog';
import EquipmentViewDialog from '@industrializacao/components/equipamentos/EquipmentViewDialog';
import EquipmentFilePreview, { useEquipmentFile } from '@industrializacao/components/equipamentos/EquipmentFilePreview';
import PrintEquipmentLabelDialog from '@industrializacao/components/equipamentos/PrintEquipmentLabelDialog';
import { parseJsonArray } from '@industrializacao/lib/equipmentFiles';
import { useDebouncedValue } from '@shared/hooks/useDebouncedValue';
export default function EquipamentosLab() {
    const { t } = useTranslation();
    const { data: rawEquipments, loading } = useRealtimeEntity('LabEquipment', () => base44.entities.LabEquipment.list('-created_date'));
    const [search, setSearch] = useState('');
    const debouncedSearch = useDebouncedValue(search, 250);
    const [statusFilter, setStatusFilter] = useState('all');
    const [typeFilter, setTypeFilter] = useState('all');
    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState(null);
    const [viewing, setViewing] = useState(null);
    const [calibrating, setCalibrating] = useState(null);
    const [labelTarget, setLabelTarget] = useState(null);
    const equipmentFile = useEquipmentFile();
    // Agrupa múltiplas linhas de calibração pelo id do equipamento (01_cadastro_equipamentoslab)
    const equipments = useMemo(() => {
        const rows = rawEquipments || [];
        const byId = new Map();
        for (const row of rows) {
            const key = row.id;
            if (!byId.has(key))
                byId.set(key, []);
            byId.get(key).push(row);
        }
        const grouped = [];
        for (const [, list] of byId) {
            const sorted = [...list].sort((a, b) => {
                const da = a.last_calibration_date ? new Date(a.last_calibration_date).getTime() : 0;
                const db = b.last_calibration_date ? new Date(b.last_calibration_date).getTime() : 0;
                if (db !== da)
                    return db - da;
                return new Date(b.created_date || 0).getTime() - new Date(a.created_date || 0).getTime();
            });
            const current = sorted[0];
            const rowHistory = sorted.slice(1).map((r) => ({
                registro_id: r.registro_id,
                date: r.last_calibration_date,
                next_calibration_date: r.next_calibration_date,
                certificate_number: r.certificate_number,
                company: r.calibration_company,
                responsible: r.calibration_responsible,
                certificate_url: r.certificate_url,
                observations: r.observations,
            }));
            const legacyHistory = parseJsonArray(current.calibration_history);
            grouped.push({
                ...current,
                calibration_history: rowHistory.length ? rowHistory : legacyHistory,
                _all_rows: sorted,
            });
        }
        return grouped;
    }, [rawEquipments]);
    const filtered = useMemo(() => {
        const q = debouncedSearch.toLowerCase().trim();
        return (equipments || []).filter((e) => {
            const matchSearch = !q || [e.name, e.patrimony_number, e.manufacturer, e.model].some((v) => (v || '').toLowerCase().includes(q));
            const matchType = typeFilter === 'all' || e.type === typeFilter;
            const matchStatus = statusFilter === 'all' || getEquipmentStatus(e.next_calibration_date).key === statusFilter;
            return matchSearch && matchType && matchStatus;
        });
    }, [equipments, debouncedSearch, statusFilter, typeFilter]);
    const openNew = useCallback(() => {
        setEditing(null);
        setFormOpen(true);
    }, []);
    const sanitizePayload = (data) => {
        const next = { ...data };
        delete next.acquisition_date;
        delete next.attachments;
        delete next.calibration_history;
        delete next._all_rows;
        delete next.registro_id;
        return next;
    };
    const handleSave = async (formData) => {
        const payload = sanitizePayload(formData);
        if (editing) {
            await base44.entities.LabEquipment.update(editing.id, payload);
        }
        else {
            await base44.entities.LabEquipment.create(payload);
        }
    };
    const handleDelete = async (eq) => {
        if (!confirm(t('quality.equipmentLab.deleteConfirm', { name: eq.name })))
            return;
        await base44.entities.LabEquipment.delete(eq.id);
    };
    const handleCalibration = async (cal) => {
        const eq = calibrating;
        // Registra a nova calibração como uma nova linha vinculada ao mesmo id do equipamento
        await base44.entities.LabEquipment.create({
            id: eq.id,
            name: eq.name,
            type: eq.type || null,
            manufacturer: eq.manufacturer || null,
            model: eq.model || null,
            serial_number: eq.serial_number || null,
            patrimony_number: eq.patrimony_number || null,
            location: eq.location || null,
            responsible: eq.responsible || null,
            lab_responsible: eq.lab_responsible || null,
            calibration_periodicity_days: eq.calibration_periodicity_days ?? 365,
            calibration_company: cal.company || eq.calibration_company || null,
            calibration_responsible: cal.responsible || eq.calibration_responsible || null,
            certificate_number: cal.certificate_number || eq.certificate_number || null,
            last_calibration_date: cal.date || null,
            next_calibration_date: cal.next_calibration_date || null,
            observations: cal.observations || eq.observations || null,
            image_url: eq.image_url || null,
            certificate_url: cal.certificate_url || eq.certificate_url || null,
            manual_url: eq.manual_url || null,
            public_token: eq.public_token || null,
        });
    };
    return (_jsxs("div", { className: "flex flex-col", style: { height: 'calc(100vh - 48px)' }, children: [_jsxs("div", { className: "shrink-0", children: [_jsxs("div", { className: "flex items-start justify-between mb-6 gap-4", children: [_jsxs("div", { className: "flex items-center gap-3", children: [_jsx("div", { className: "w-10 h-10 rounded-lg flex items-center justify-center shrink-0 bg-blue-100", children: _jsx(FlaskConical, { className: "w-5 h-5 text-blue-600" }) }), _jsxs("div", { children: [_jsx("h1", { className: "text-xl font-bold text-foreground", children: t('quality.equipmentLab.title') }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('quality.equipmentLab.subtitle') })] })] }), _jsxs(Button, { onClick: openNew, className: "shrink-0 text-white", style: { background: '#2563EB' }, children: [_jsx(Plus, { className: "w-4 h-4" }), " ", t('quality.equipmentLab.newEquipment')] })] }), _jsx("div", { className: "mb-4", children: _jsx(KpiCards, { equipments: equipments || [] }) }), _jsxs("div", { className: "flex flex-wrap gap-3 mb-4", children: [_jsxs("div", { className: "flex-1 min-w-48 relative", children: [_jsx(Search, { className: "absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" }), _jsx(Input, { placeholder: t('quality.equipmentLab.searchPlaceholder'), value: search, onChange: (e) => setSearch(e.target.value), className: "pl-9 bg-card" })] }), _jsxs(Select, { value: statusFilter, onValueChange: setStatusFilter, children: [_jsx(SelectTrigger, { className: "w-36 bg-card", children: _jsx(SelectValue, {}) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "all", children: t('quality.equipmentLab.statusAll') }), _jsx(SelectItem, { value: "conforme", children: t('quality.equipmentLab.statusConforme') }), _jsx(SelectItem, { value: "vencer", children: t('quality.equipmentLab.statusExpiring') }), _jsx(SelectItem, { value: "vencido", children: t('quality.equipmentLab.statusExpired') })] })] }), _jsxs(Select, { value: typeFilter, onValueChange: setTypeFilter, children: [_jsx(SelectTrigger, { className: "w-36 bg-card", children: _jsx(SelectValue, {}) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "all", children: t('quality.equipmentLab.typeAll') }), EQUIPMENT_TYPES.map((type) => _jsx(SelectItem, { value: type, children: type }, type))] })] })] })] }), _jsx("div", { className: "flex-1 overflow-auto", children: loading ? (_jsx("p", { className: "text-center text-gray-400 py-12", children: t('quality.equipmentLab.loading') })) : filtered.length === 0 ? (_jsxs("div", { className: "text-center py-12", children: [_jsx("p", { className: "text-gray-400 mb-2", children: t('quality.equipmentLab.empty') }), _jsxs(Button, { variant: "outline", onClick: () => { setEditing(null); setFormOpen(true); }, children: [_jsx(Plus, { className: "w-4 h-4" }), " ", t('quality.equipmentLab.registerFirst')] })] })) : (_jsx(EquipmentTable, { equipments: filtered, onView: (e) => setViewing(e), onEdit: (e) => { setEditing(e); setFormOpen(true); }, onCalibrate: (e) => setCalibrating(e), onDelete: handleDelete, onOpenCertificate: (equipment, path) => {
                        const label = equipment.certificate_number
                            ? `${t('quality.equipment.viewDialog.certificateLabel')} ${equipment.certificate_number}`
                            : equipment.name;
                        equipmentFile.viewFile(path, label);
                    }, onPrintLabel: setLabelTarget })) }), formOpen && (_jsx(EquipmentFormDialog, { open: formOpen, onClose: () => setFormOpen(false), onSave: handleSave, equipment: editing })), calibrating && (_jsx(CalibrationDialog, { open: true, onClose: () => setCalibrating(null), onSave: handleCalibration, equipment: calibrating })), viewing && (_jsx(EquipmentViewDialog, { open: true, onClose: () => setViewing(null), equipment: viewing, onViewFile: equipmentFile.viewFile, onDownloadFile: equipmentFile.downloadFile, fileLoadingKey: equipmentFile.loadingKey })), labelTarget && (_jsx(PrintEquipmentLabelDialog, { open: true, onOpenChange: (open) => { if (!open)
                    setLabelTarget(null); }, equipment: labelTarget })), _jsx(EquipmentFilePreview, { preview: equipmentFile.preview, onClose: equipmentFile.closePreview, onDownload: equipmentFile.downloadFile, loadingKey: equipmentFile.loadingKey })] }));
}
