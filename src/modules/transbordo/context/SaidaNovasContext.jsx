import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { isSaidaModuloPainel, ORIGEM_INDUSTRIALIZACAO, ORIGEM_TRANSBORDO } from '@transbordo/lib/saidaOrigem';
import {
  isSaidaNovaCandidata,
  loadUnreadSaidaIds,
  markSaidaLida,
  normalizeSaidaModulo,
  subscribeChemflowTable,
  getChemflowChannelStatus,
  POLL_INTERVAL_MS,
} from '@transbordo/lib/saidaNovas';

const EMPTY_SET = new Set();

const SaidaNovasContext = createContext({
  unreadIds: EMPTY_SET,
  count: 0,
  isNew: () => false,
  markAsRead: async () => {},
  saidasRevision: 0,
  /** Último evento Realtime de t_saidas (para patch seletivo nas listas). */
  lastSaidaChange: null,
});

export function SaidaNovasProvider({
  children,
  onlyIndustrializacao = false,
  /** Override do sufixo de canal Realtime (ex.: hub Painel). */
  channelKey: channelKeyProp,
} = {}) {
  const { user } = useInternalAuth();
  const usuarioId = user?.id ? String(user.id) : '';
  const [unreadIds, setUnreadIds] = useState(EMPTY_SET);
  const [saidasRevision, setSaidasRevision] = useState(0);
  const [lastSaidaChange, setLastSaidaChange] = useState(null);
  const usuarioIdRef = useRef(usuarioId);
  usuarioIdRef.current = usuarioId;
  const channelKey =
    channelKeyProp || (onlyIndustrializacao ? 'ind' : 'tb');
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
    try {
      const ids = await loadUnreadSaidaIds(id, { modulo });
      setUnreadIds(ids.length ? new Set(ids) : EMPTY_SET);
    } catch {
      // Tabela ainda não migrada ou falha de rede: não quebra o módulo.
    }
  }, [modulo]);

  useEffect(() => {
    if (!usuarioId) {
      setUnreadIds(EMPTY_SET);
      return undefined;
    }

    refreshUnread();

    const unsubSaidas = subscribeChemflowTable(
      't_saidas',
      (payload) => {
        const eventType = payload?.eventType;
        bumpSaidasRevision(payload);

        if (eventType === 'DELETE') {
          const deletedId = payload?.old?.id;
          if (!deletedId) return;
          setUnreadIds((prev) => {
            if (!prev.has(deletedId)) return prev;
            const next = new Set(prev);
            next.delete(deletedId);
            return next.size ? next : EMPTY_SET;
          });
          return;
        }

        const row = payload?.new;
        if (!row?.id) {
          refreshUnread();
          return;
        }

        if (eventType === 'INSERT') {
          // Payload realtime pode omitir JSONB `itens` — recalcula no servidor.
          if (!Array.isArray(row.itens)) {
            refreshUnread();
            return;
          }
          if (isSaidaNovaCandidata(row, { modulo })) {
            setUnreadIds((prev) => {
              if (prev.has(row.id)) return prev;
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
              if (!prev.has(row.id)) return prev;
              const next = new Set(prev);
              next.delete(row.id);
              return next.size ? next : EMPTY_SET;
            });
            return;
          }
          if (!Array.isArray(row.itens)) {
            refreshUnread();
            return;
          }
          if (!isSaidaNovaCandidata(row, { modulo })) {
            setUnreadIds((prev) => {
              if (!prev.has(row.id)) return prev;
              const next = new Set(prev);
              next.delete(row.id);
              return next.size ? next : EMPTY_SET;
            });
            return;
          }
          // Ainda candidata: não reabre badge às cegas (ignoraria "já lida").
          // Item novo após clearSaidaLeituras → refresh consulta leituras.
          refreshUnread();
        }
      },
      { channelKey }
    );

    const unsubLeituras = subscribeChemflowTable(
      't_saida_leituras',
      (payload) => {
        const row = payload?.new || payload?.old;
        if (!row || String(row.usuario_id || '') !== usuarioIdRef.current) return;
        if (normalizeSaidaModulo(row.modulo) !== modulo) return;
        const saidaId = row.saida_id;
        if (!saidaId) {
          refreshUnread();
          return;
        }
        if (payload?.eventType === 'DELETE') {
          refreshUnread();
          return;
        }
        setUnreadIds((prev) => {
          if (!prev.has(saidaId)) return prev;
          const next = new Set(prev);
          next.delete(saidaId);
          return next.size ? next : EMPTY_SET;
        });
      },
      { channelKey }
    );

    const poll = setInterval(() => {
      const saidasCh = `chemflow-saida-novas-${channelKey}-t_saidas`;
      const leiturasCh = `chemflow-saida-novas-${channelKey}-t_saida_leituras`;
      const s1 = getChemflowChannelStatus(saidasCh);
      const s2 = getChemflowChannelStatus(leiturasCh);
      // Só polla se algum canal não estiver saudável (igual useRealtimeEntity)
      if (s1 === 'connected' && s2 === 'connected') return;
      refreshUnread();
    }, POLL_INTERVAL_MS);

    return () => {
      unsubSaidas();
      unsubLeituras();
      clearInterval(poll);
    };
  }, [usuarioId, refreshUnread, bumpSaidasRevision, modulo, channelKey]);

  const markAsRead = useCallback(
    async (saidaId) => {
      if (!saidaId || !usuarioId) return;
      setUnreadIds((prev) => {
        if (!prev.has(saidaId)) return prev;
        const next = new Set(prev);
        next.delete(saidaId);
        return next.size ? next : EMPTY_SET;
      });
      try {
        await markSaidaLida(saidaId, usuarioId, modulo);
      } catch {
        refreshUnread();
      }
    },
    [usuarioId, refreshUnread, modulo]
  );

  const isNew = useCallback(
    (saidaId) => Boolean(saidaId && unreadIds.has(saidaId)),
    [unreadIds]
  );

  const value = useMemo(
    () => ({
      unreadIds,
      count: unreadIds.size,
      isNew,
      markAsRead,
      saidasRevision,
      lastSaidaChange,
    }),
    [unreadIds, isNew, markAsRead, saidasRevision, lastSaidaChange]
  );

  return (
    <SaidaNovasContext.Provider value={value}>{children}</SaidaNovasContext.Provider>
  );
}

export function useSaidaNovas() {
  return useContext(SaidaNovasContext);
}
