import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * RealtimeProvider — monitora apenas os canais ativos sob demanda.
 * Não pré-subscreve 18 tabelas na inicialização (cada tela assina apenas
 * as entidades realmente exibidas via useRealtimeEntity).
 */
import { memo, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getActiveRealtimeStatuses } from '@industrializacao/lib/realtime';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { Wifi, WifiOff, Loader2 } from 'lucide-react';
const StableChildren = memo(function StableChildren({ children }) {
    return children;
});
const IS_DEV = import.meta.env.DEV;
const STATUS_POLL_MS = 5000;
/** Evita commit de estado quando nenhum canal mudou de status. */
const sameStatusMap = (a, b) => {
    const keys = Object.keys(b);
    if (Object.keys(a).length !== keys.length)
        return false;
    return keys.every((key) => a[key] === b[key]);
};
export default function RealtimeProvider({ children }) {
    const { t } = useTranslation();
    const { user } = useInternalAuth();
    const [statusMap, setStatusMap] = useState({});
    useEffect(() => {
        if (!user) {
            setStatusMap((prev) => (Object.keys(prev).length === 0 ? prev : {}));
            return undefined;
        }
        const sync = () => {
            if (typeof document !== 'undefined' && document.visibilityState !== 'visible')
                return;
            const map = getActiveRealtimeStatuses();
            setStatusMap((prev) => (sameStatusMap(prev, map) ? prev : map));
        };
        sync();
        const statusTimer = setInterval(sync, STATUS_POLL_MS);
        return () => {
            clearInterval(statusTimer);
            setStatusMap((prev) => (Object.keys(prev).length === 0 ? prev : {}));
        };
    }, [!!user]);
    const statuses = Object.values(statusMap);
    const hasError = statuses.some((s) => s === 'error');
    const allConnected = statuses.length > 0 && statuses.every((s) => s === 'connected');
    // Só mostra badge com usuário autenticado e canais ativos
    const showBadge = Boolean(user) && statuses.length > 0 && (IS_DEV || hasError);
    const badgeTitle = hasError
        ? t('realtime.disconnected')
        : allConnected
            ? t('realtime.connected')
            : t('realtime.connecting');
    const badgeLabel = hasError
        ? t('realtime.disconnected')
        : allConnected
            ? t('realtime.live')
            : t('realtime.connecting');
    return (_jsxs(_Fragment, { children: [_jsx(StableChildren, { children: children }), showBadge && (_jsxs("div", { className: "fixed bottom-3 left-3 z-50 flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium shadow-lg select-none", style: {
                    background: hasError ? '#fef2f2' : allConnected ? '#f0fdf4' : '#fefce8',
                    color: hasError ? '#991b1b' : allConnected ? '#166534' : '#92400e',
                    border: `1px solid ${hasError ? '#fecaca' : allConnected ? '#bbf7d0' : '#fde68a'}`,
                }, title: badgeTitle, children: [hasError ? (_jsx(WifiOff, { className: "w-3 h-3" })) : allConnected ? (_jsx(Wifi, { className: "w-3 h-3" })) : (_jsx(Loader2, { className: "w-3 h-3 animate-spin" })), badgeLabel] }))] }));
}
