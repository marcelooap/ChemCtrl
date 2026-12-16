import { jsx as _jsx } from "react/jsx-runtime";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, } from "react";
import { useInternalAuth } from "@/lib/InternalAuthContext";
import { isValidacaoNovaCandidata, loadUnreadValidacaoIds, markValidacaoLida, normalizeValidacaoModulo, sourceTablesForModulo, subscribeChemflowTable, POLL_INTERVAL_MS, MODULO_INDUSTRIALIZACAO, MODULO_TRANSBORDO, } from "@transbordo/lib/validacaoNovas";
import { getChemflowChannelStatus } from "@transbordo/lib/saidaNovas";
const EMPTY_SET = new Set();
/** Contexto enxuto (sem revisão/último evento) para badges: não re-renderiza a cada UPDATE. */
const ValidacaoNovasBadgeContext = createContext({
    unreadIds: EMPTY_SET,
    count: 0,
    isNew: () => false,
    markAsRead: async () => { },
});
const ValidacaoNovasContext = createContext({
    unreadIds: EMPTY_SET,
    count: 0,
    isNew: () => false,
    markAsRead: async () => { },
    validacoesRevision: 0,
    lastValidacaoChange: null,
});
function rowMatchesModulo(table, row, isInd) {
    if (!row)
        return true;
    if (table === "01_estoque_produtos") {
        const origem = String(row.origem || "").toUpperCase();
        return isInd ? origem === "MATERIA_PRIMA" : origem === "ARMAZENAGEM";
    }
    if (table === "01_vasilhames") {
        const origem = String(row.origem || "").toUpperCase();
        return isInd ? origem === "INDUSTRIALIZACAO" : origem === "TRANSBORDO";
    }
    if (table === "01_expedicao") {
        return isInd;
    }
    return true;
}
export function ValidacaoNovasProvider({ children, onlyIndustrializacao = false }) {
    const { user } = useInternalAuth();
    const usuarioId = user?.id ? String(user.id) : "";
    const [unreadIds, setUnreadIds] = useState(EMPTY_SET);
    const [validacoesRevision, setValidacoesRevision] = useState(0);
    const [lastValidacaoChange, setLastValidacaoChange] = useState(null);
    const usuarioIdRef = useRef(usuarioId);
    usuarioIdRef.current = usuarioId;
    const channelKey = onlyIndustrializacao ? "ind-val" : "tb-val";
    const modulo = onlyIndustrializacao ? MODULO_INDUSTRIALIZACAO : MODULO_TRANSBORDO;
    const sourceTables = useMemo(() => sourceTablesForModulo(modulo), [modulo]);
    const bumpRevision = useCallback((payload) => {
        if (payload) {
            setLastValidacaoChange({
                eventType: payload.eventType,
                new: payload.new || null,
                old: payload.old || null,
                at: Date.now(),
            });
        }
        setValidacoesRevision((n) => n + 1);
    }, []);
    const refreshUnread = useCallback(async () => {
        const id = usuarioIdRef.current;
        if (!id) {
            setUnreadIds(EMPTY_SET);
            return;
        }
        try {
            const ids = await loadUnreadValidacaoIds(id, modulo);
            setUnreadIds(ids.length ? new Set(ids.map(String)) : EMPTY_SET);
        }
        catch {
            // Migration 085 ainda não aplicada no banco: não quebra o módulo.
        }
    }, [modulo]);
    useEffect(() => {
        if (!usuarioId) {
            setUnreadIds(EMPTY_SET);
            return undefined;
        }
        refreshUnread();
        const unsubs = sourceTables.map((table) => subscribeChemflowTable(table, (payload) => {
            const eventType = payload?.eventType;
            const row = payload?.new || payload?.old;
            if (!rowMatchesModulo(table, row, onlyIndustrializacao))
                return;
            const relevant = eventType === "DELETE" ||
                isValidacaoNovaCandidata(payload?.new) ||
                isValidacaoNovaCandidata(payload?.old);
            if (!relevant)
                return;
            bumpRevision(payload);
            if (eventType === "DELETE") {
                const deletedId = payload?.old?.id;
                if (!deletedId)
                    return;
                const key = String(deletedId);
                setUnreadIds((prev) => {
                    if (!prev.has(key))
                        return prev;
                    const next = new Set(prev);
                    next.delete(key);
                    return next.size ? next : EMPTY_SET;
                });
                return;
            }
            const newRow = payload?.new;
            if (!newRow?.id) {
                refreshUnread();
                return;
            }
            const key = String(newRow.id);
            if (eventType === "INSERT") {
                if (isValidacaoNovaCandidata(newRow)) {
                    setUnreadIds((prev) => {
                        if (prev.has(key))
                            return prev;
                        const next = new Set(prev);
                        next.add(key);
                        return next;
                    });
                }
                return;
            }
            if (eventType === "UPDATE") {
                if (!isValidacaoNovaCandidata(newRow)) {
                    setUnreadIds((prev) => {
                        if (!prev.has(key))
                            return prev;
                        const next = new Set(prev);
                        next.delete(key);
                        return next.size ? next : EMPTY_SET;
                    });
                }
            }
        }, { channelKey }));
        const unsubLeituras = subscribeChemflowTable("t_validacao_leituras", (payload) => {
            const row = payload?.new || payload?.old;
            if (!row || String(row.usuario_id || "") !== usuarioIdRef.current)
                return;
            if (normalizeValidacaoModulo(row.modulo) !== modulo)
                return;
            const validacaoId = row.validacao_id ? String(row.validacao_id) : "";
            if (!validacaoId) {
                refreshUnread();
                return;
            }
            if (payload?.eventType === "DELETE") {
                refreshUnread();
                return;
            }
            setUnreadIds((prev) => {
                if (!prev.has(validacaoId))
                    return prev;
                const next = new Set(prev);
                next.delete(validacaoId);
                return next.size ? next : EMPTY_SET;
            });
        }, { channelKey });
        const poll = setInterval(() => {
            if (typeof document !== "undefined" && document.visibilityState !== "visible")
                return;
            const statuses = [
                ...sourceTables.map((t) => getChemflowChannelStatus(t)),
                getChemflowChannelStatus("t_validacao_leituras"),
            ];
            if (statuses.every((s) => s === "connected"))
                return;
            if (statuses.some((s) => s === "connecting"))
                return;
            refreshUnread();
        }, POLL_INTERVAL_MS);
        return () => {
            unsubs.forEach((fn) => fn());
            unsubLeituras();
            clearInterval(poll);
        };
    }, [usuarioId, refreshUnread, bumpRevision, modulo, channelKey, sourceTables, onlyIndustrializacao]);
    const markAsRead = useCallback(async (validacaoId) => {
        if (!validacaoId || !usuarioId)
            return;
        const key = String(validacaoId);
        setUnreadIds((prev) => {
            if (!prev.has(key))
                return prev;
            const next = new Set(prev);
            next.delete(key);
            return next.size ? next : EMPTY_SET;
        });
        try {
            await markValidacaoLida(key, usuarioId, modulo);
        }
        catch {
            refreshUnread();
        }
    }, [usuarioId, refreshUnread, modulo]);
    const isNew = useCallback((validacaoId) => Boolean(validacaoId && unreadIds.has(String(validacaoId))), [unreadIds]);
    const badgeValue = useMemo(() => ({
        unreadIds,
        count: unreadIds.size,
        isNew,
        markAsRead,
    }), [unreadIds, isNew, markAsRead]);
    const value = useMemo(() => ({
        ...badgeValue,
        validacoesRevision,
        lastValidacaoChange,
    }), [badgeValue, validacoesRevision, lastValidacaoChange]);
    return (_jsx(ValidacaoNovasBadgeContext.Provider, { value: badgeValue, children: _jsx(ValidacaoNovasContext.Provider, { value: value, children: children }) }));
}
export function useValidacaoNovas() {
    return useContext(ValidacaoNovasContext);
}
/**
 * Badges/contagem (Sidebars): só re-renderiza quando as não-lidas mudam, e não a cada
 * evento Realtime de validação (revisão / último evento).
 */
export function useValidacaoNovasCount() {
    return useContext(ValidacaoNovasBadgeContext);
}
