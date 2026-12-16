import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import TankSilo from '@transbordo/components/tankagem/TankSilo';
import { formatVolume } from '@transbordo/lib/format';
import { getBloqueioTanka } from '@shared/lib/bloqueiosSaldo';
/**
 * Distribuição visual de tankas por cliente (mesmo padrão da Tankagem do Transbordo).
 */
export default function OperacionalTankagemBoard({ groupedByClient, productColorMap, bloqueiosIndex = null, onView, }) {
    const { t } = useTranslation();
    const groups = Object.entries(groupedByClient || {});
    if (groups.length === 0) {
        return (_jsx("div", { className: "h-full flex items-center justify-center p-8 text-center text-sm text-muted-foreground", children: t('painel.operacional.estoque.tankas.empty') }));
    }
    return (_jsx("div", { className: "h-full min-h-0 overflow-y-auto space-y-6 pr-0.5", children: groups.map(([cliente, tanks]) => {
            const totalVolume = tanks.reduce((sum, tank) => sum + (Number(tank.volumeAtual) || 0), 0);
            return (_jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm p-6", children: [_jsxs("div", { className: "flex items-center gap-3 mb-6 pb-4 border-b border-border flex-wrap", children: [_jsx("span", { className: "w-3 h-3 rounded-full bg-primary flex-shrink-0" }), _jsx("h2", { className: "text-lg font-bold text-foreground", children: cliente }), _jsx("span", { className: "text-sm text-muted-foreground", children: t('painel.operacional.estoque.tankas.tankaCount', { count: tanks.length }) }), _jsxs("span", { className: "text-sm font-medium text-foreground/80 ml-auto", children: [formatVolume(totalVolume), " L"] })] }), _jsx("div", { className: "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-6", children: tanks.map((tank) => {
                            const bloqTanka = getBloqueioTanka(bloqueiosIndex, {
                                tankaId: tank.id || tank.isotanque?.id || null,
                                tankaCodigo: tank.tanka || tank.tankaCodigo || tank.isotanque?.nome || '',
                                codigoItku: tank.codigo_itku || tank.isotanque?.codigo_itku || '',
                            });
                            return (_jsx(TankSilo, { tanka: tank.tanka || tank.tankaCodigo || tank.codigo_itku, capacidade: tank.capacidade || 0, volume: tank.volumeAtual, produto: tank.produto, fillColor: tank.produto ? productColorMap[tank.produto] : null, bloqueadoVolume: bloqTanka.totalVolumeL, bloqueioMotivo: bloqTanka.motivoTexto, onView: () => onView?.(tank) }, tank.id));
                        }) })] }, cliente));
        }) }));
}
