import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useTranslation } from 'react-i18next';
import { Boxes, CheckCircle2, Clock, AlertTriangle } from 'lucide-react';
import { getEquipmentStatus } from '@industrializacao/lib/equipmentUtils';
export default function KpiCards({ equipments }) {
    const { t } = useTranslation();
    const stats = equipments.reduce((acc, e) => {
        const s = getEquipmentStatus(e.next_calibration_date);
        acc[s.key] = (acc[s.key] || 0) + 1;
        return acc;
    }, {});
    const cards = [
        { label: t('quality.equipment.kpi.total'), value: equipments.length, icon: Boxes, iconClass: 'text-blue-600', bgClass: 'bg-blue-100' },
        { label: t('quality.equipment.kpi.compliant'), value: stats.conforme || 0, icon: CheckCircle2, iconClass: 'text-green-600', bgClass: 'bg-green-100' },
        { label: t('quality.equipment.kpi.dueSoon'), value: stats.vencer || 0, icon: Clock, iconClass: 'text-amber-600', bgClass: 'bg-amber-100' },
        { label: t('quality.equipment.kpi.expired'), value: stats.vencido || 0, icon: AlertTriangle, iconClass: 'text-red-600', bgClass: 'bg-red-100' },
    ];
    return (_jsx("div", { className: "grid grid-cols-2 lg:grid-cols-4 gap-3", children: cards.map((c, i) => (_jsxs("div", { className: "bg-card rounded-xl border border-border p-4 flex items-center gap-3", children: [_jsx("div", { className: `w-11 h-11 rounded-lg flex items-center justify-center shrink-0 ${c.bgClass}`, children: _jsx(c.icon, { className: `w-5 h-5 ${c.iconClass}` }) }), _jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "text-2xl font-bold text-foreground leading-none", children: c.value }), _jsx("p", { className: "text-xs text-muted-foreground mt-1 truncate", children: c.label })] })] }, i))) }));
}
