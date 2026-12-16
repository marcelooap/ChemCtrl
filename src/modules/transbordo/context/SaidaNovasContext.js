import { jsx as _jsx } from "react/jsx-runtime";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, } from 'react';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { isSaidaModuloPainel, ORIGEM_INDUSTRIALIZACAO, ORIGEM_TRANSBORDO } from '@transbordo/lib/saidaOrigem';
import { isSaidaNovaCandidata, loadUnreadSaidaIds, markSaidaLida, normalizeSaidaModulo, subscribeChemflowTable, getChemflowChannelStatus, POLL_INTERVAL_MS, } from '@transbordo/lib/saidaNovas';
const EMPTY_SET = new Set();
const SaidaNovasBadgeContext = createContext({
    unreadIds: EMPTY_SET,
    count: 0,
    isNew: () => false,
    markAsRead: async () => { },
});
const SaidaNovasContext = createContext({
    unreadIds: EMPTY_SET,
    count: 0,
    isNew: () => false,
    markAsRead: async () => { },
    saidasRevision: 0,
    /** Último evento Realtime de t_saidas (para patch seletivo nas listas). */
    lastSaidaChange: null,
});
export function SaidaNovasProvider({ children, onlyIndustrializacao = false, 
/** Override do sufixo de canal Realtime (ex.: hub Painel). */
channelKey: channelKeyProp, } = {}) {
    const { user } = useInternalAuth();
    const usuarioId = user?.id ? String(user.id) : '';
    const [unreadIds, setUnreadIds] = useState(EMPTY_SET);
    const [saidasRevision, setSaidasRevision] = useState(0);
    const [lastSaidaChange, setLastSaidaChange] = useState(null);
    const usuarioIdRef = useRef(usuarioId);
    usuarioIdRef.current = usuarioId;
    const unreadIdsRef = useRef(unreadIds);
    unreadIdsRef.current = unreadIds;
    const refreshTimerRef = useRef(null);
    const refreshInFlightRef = useRef(null);
    const channelKey = channelKeyProp || (onlyIndustrializacao ? 'ind' : 'tb');
    const modulo = onlyIndustrializacao ? ORIGEM_INDUSTRIALIZACAO : ORIGEM_TRANSBORDO;
    const bumpSaidasRevision = useCallback((payload) => {
        if (payload) {
            setLastSaidaChange({
                eventType: payload.eventType,
                new: payload.new || null,
                old: payload.old || null,
                at: Date.now(),
            });
        }
        setSaidasRevision((n) => n + 1);
    }, []);
    const refreshUnread = useCallback(async () => {
        const id = usuarioIdRef.current;
        if (!id) {
            setUnreadIds(EMPTY_SET);
            return;
        }
        if (refreshInFlightRef.current)
            return refreshInFlightRef.current;
        const req = loadUnreadSaidaIds(id, { modulo })
            .then((ids) => {
            setUnreadIds(ids.length ? new Set(ids) : EMPTY_SET);
        })
            .catch(() => {
            // Tabela ainda não migrada ou falha de rede: não quebra o módulo.
        })
            .finally(() => {
            refreshInFlightRef.current = null;
        });
        refreshInFlightRef.current = req;
        return req;
    }, [modulo]);
    const scheduleRefreshUnread = useCallback(() => {
        if (refreshTimerRef.current)
            clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = setTimeout(() => {
            refreshTimerRef.current = null;
            void refreshUnread();
        }, 1000);
    }, [refreshUnread]);
    useEffect(() => {
        if (!usuarioId) {
            setUnreadIds(EMPTY_SET);
            return undefined;
        }
        refreshUnread();
        const unsubSaidas = subscribeChemflowTable('t_saidas', (payload) => {
            const eventType = payload?.eventType;
            bumpSaidasRevision(payload);
            if (eventType === 'DELETE') {
                const deletedId = payload?.old?.id;
                if (!deletedId)
                    return;
                setUnreadIds((prev) => {
                    if (!prev.has(deletedId))
                        return prev;
                    const next = new Set(prev);
                    next.delete(deletedId);
                    return next.size ? next : EMPTY_SET;
                });
                return;
            }
            const row = payload?.new;
            if (!row?.id) {
                scheduleRefreshUnread();
                return;
            }
            if (eventType === 'INSERT') {
                // Payload realtime pode omitir JSONB `itens` — recalcula no servidor (com debounce).
                if (!Array.isArray(row.itens)) {
                    scheduleRefreshUnread();
                    return;
                }
                if (isSaidaNovaCandidata(row, { modulo })) {
                    setUnreadIds((prev) => {
                        if (prev.has(row.id))
                            return prev;
                        const next = new Set(prev);
                        next.add(row.id);
                        return next;
                    });
                }
                return;
            }
            if (eventType === 'UPDATE') {
                if (!isSaidaModuloPainel(row)) {
                    setUnreadIds((prev) => {
                        if (!prev.has(row.id))
                            return prev;
                        const next = new Set(prev);
                        next.delete(row.id);
                        return next.size ? next : EMPTY_SET;
                    });
                    return;
                }
                if (!Array.isArray(row.itens)) {
                    scheduleRefreshUnread();
                    return;
                }
                if (!isSaidaNovaCandidata(row, { modulo })) {
                    setUnreadIds((prev) => {
                        if (!prev.has(row.id))
                            return prev;
                        const next = new Set(prev);
                        next.delete(row.id);
                        return next.size ? next : EMPTY_SET;
                    });
                    return;
                }
                // Se já está marcada como não lida, evita bater no banco à toa para todos os usuários.
                if (unreadIdsRef.current.has(row.id)) {
                    return;
                }
                // Ainda candidata e não estava no set local: agenda refresh com debounce.
                scheduleRefreshUnread();
            }
        }, { channelKey });
        const unsubLeituras = subscribeChemflowTable('t_saida_leituras', (payload) => {
            const row = payload?.new || payload?.old;
            if (!row || String(row.usuario_id || '') !== usuarioIdRef.current)
                return;
            if (normalizeSaidaModulo(row.modulo) !== modulo)
                return;
            const saidaId = row.saida_id;
            if (!saidaId) {
                scheduleRefreshUnread();
                return;
            }
            if (payload?.eventType === 'DELETE') {
                scheduleRefreshUnread();
                return;
            }
            setUnreadIds((prev) => {
                if (!prev.has(saidaId))
                    return prev;
                const next = new Set(prev);
                next.delete(saidaId);
                return next.size ? next : EMPTY_SET;
            });
        }, { channelKey });
        const poll = setInterval(() => {
            if (typeof document !== 'undefined' && document.visibilityState !== 'visible')
                return;
            const s1 = getChemflowChannelStatus('t_saidas');
            const s2 = getChemflowChannelStatus('t_saida_leituras');
            // Só polla se algum canal não estiver saudável
            if (s1 === 'connected' && s2 === 'connected')
                return;
            if (s1 === 'connecting' || s2 === 'connecting')
                return;
            refreshUnread();
        }, POLL_INTERVAL_MS);
        return () => {
            unsubSaidas();
            unsubLeituras();
            clearInterval(poll);
            if (refreshTimerRef.current) {
                clearTimeout(refreshTimerRef.current);
                refreshTimerRef.current = null;
            }
        };
    }, [usuarioId, refreshUnread, scheduleRefreshUnread, bumpSaidasRevision, modulo, channelKey]);
    const markAsRead = useCallback(async (saidaId) => {
        if (!saidaId || !usuarioId)
            return;
        setUnreadIds((prev) => {
            if (!prev.has(saidaId))
                return prev;
            const next = new Set(prev);
            next.delete(saidaId);
            return next.size ? next : EMPTY_SET;
        });
        try {
            await markSaidaLida(saidaId, usuarioId, modulo);
        }
        catch {
            refreshUnread();
        }
    }, [usuarioId, refreshUnread, modulo]);
    const isNew = useCallback((saidaId) => Boolean(saidaId && unreadIds.has(saidaId)), [unreadIds]);
    const badgeValue = useMemo(() => ({
        unreadIds,
        count: unreadIds.size,
        isNew,
        markAsRead,
    }), [unreadIds, isNew, markAsRead]);
    const value = useMemo(() => ({
        ...badgeValue,
        saidasRevision,
        lastSaidaChange,
    }), [badgeValue, saidasRevision, lastSaidaChange]);
    return (_jsx(SaidaNovasBadgeContext.Provider, { value: badgeValue, children: _jsx(SaidaNovasContext.Provider, { value: value, children: children }) }));
}
export function useSaidaNovas() {
    return useContext(SaidaNovasContext);
}
/**
 * Consumidores de badge/contagem (ex.: Sidebars) usam este hook para NÃO
 * re-renderizar a cada UPDATE de t_saidas quando o número de não-lidas não mudou.
 */
export function useSaidaNovasCount() {
    return useContext(SaidaNovasBadgeContext);
}
