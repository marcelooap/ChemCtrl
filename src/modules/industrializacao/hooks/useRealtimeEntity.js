/**
 * useRealtimeEntity — hook centralizado de dados em tempo real
 *
 * - Fetch inicial ao montar (com AbortController + guarda de montagem).
 * - Subscreve Supabase Realtime (WebSocket) via subscribeToTable.
 * - Subscreve event bus local (entityEvents) para updates imediatos do próprio dispositivo.
 * - Aplica INSERTs/UPDATEs/DELETEs diretamente no estado local (sem refetch completo).
 * - Em caso de REFRESH (payload incompleto ou reconexão), faz refetch pontual.
 * - Polling leve (30s) como failsafe final, somente quando realtime está com erro/desconectado.
 * - Re-dispara fetch quando deps mudam.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { subscribeToTable, getRealtimeStatus } from '@industrializacao/lib/realtime';
import { onEntityChange } from '@industrializacao/lib/entityEvents';
import { invalidate } from '@industrializacao/lib/queryCache';

const POLL_INTERVAL_MS = 30000;
const HEALTHY_STATUS = 'connected';
/** Janela em que REFRESH da 1ª assinatura (SUBSCRIBED) é ignorado — o mount já fez o fetch. */
const SKIP_SUBSCRIBED_MS = 2500;

export function useRealtimeEntity(
  entityName,
  fetchFn,
  deps = [],
  transform = (x) => x,
  options = {}
) {
  const enabled = options?.enabled !== false;
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState(null);

  const fetchFnRef = useRef(fetchFn);
  fetchFnRef.current = fetchFn;
  const transformRef = useRef(transform);
  transformRef.current = transform;
  const inFlightRef = useRef(null);
  const mountedRef = useRef(true);
  const abortRef = useRef(null);
  const mountedAtRef = useRef(0);
  const refreshSeqRef = useRef(0);

  const reload = useCallback(() => {
    if (!enabled) return Promise.resolve();
    if (abortRef.current) {
      try { abortRef.current.abort(); } catch { /* ignore */ }
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    abortRef.current = controller;

    if (mountedRef.current) setLoading(true);
    return fetchFnRef.current({ signal: controller?.signal })
      .then((result) => {
        if (!mountedRef.current || controller?.signal?.aborted) return;
        setData((result || []).map(transformRef.current));
        setError(null);
      })
      .catch((err) => {
        if (!mountedRef.current || err?.name === 'AbortError' || controller?.signal?.aborted) return;
        setError(err);
      })
      .finally(() => {
        if (mountedRef.current) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ...deps]);

  const silentReload = useCallback(() => {
    if (inFlightRef.current) return inFlightRef.current;
    invalidate(entityName);
    const request = fetchFnRef.current()
      .then((result) => {
        if (!mountedRef.current) return;
        setData((result || []).map(transformRef.current));
        setError(null);
      })
      .catch((err) => {
        if (!mountedRef.current || err?.name === 'AbortError') return;
        setError(err);
      })
      .finally(() => { inFlightRef.current = null; });
    inFlightRef.current = request;
    return request;
  }, [entityName]);

  /**
   * Refetch fresco SEM ligar `loading` (a tabela continua visível enquanto atualiza) —
   * indicado para depois de mutações. Ao contrário de `silentReload`, nunca reaproveita
   * uma requisição já em voo (que poderia ter lido dados anteriores à mutação) e descarta
   * respostas obsoletas de refreshes anteriores.
   */
  const refresh = useCallback(() => {
    if (!enabled) return Promise.resolve();
    invalidate(entityName);
    const seq = ++refreshSeqRef.current;
    return fetchFnRef.current()
      .then((result) => {
        if (!mountedRef.current || seq !== refreshSeqRef.current) return;
        setData((result || []).map(transformRef.current));
        setError(null);
      })
      .catch((err) => {
        if (!mountedRef.current || err?.name === 'AbortError' || seq !== refreshSeqRef.current) return;
        setError(err);
      });
  }, [enabled, entityName]);

  const handleChange = useCallback((payload) => {
    if (!mountedRef.current) return;
    const { eventType, new: newRecord, old: oldRecord } = payload;

    if (eventType === 'REFRESH') {
      // SUBSCRIBED dispara REFRESH em cada canal; ignorar na janela do mount
      // evita dobrar o fan-out logo após o fetch inicial (igual Painel).
      const mountedAt = mountedAtRef.current;
      if (
        mountedAt &&
        Date.now() - mountedAt < SKIP_SUBSCRIBED_MS &&
        (payload?.reason === 'subscribed' || payload?.reason == null)
      ) {
        return;
      }
      silentReload();
      return;
    }

    setData((prev) => {
      switch (eventType) {
        case 'INSERT': {
          if (!newRecord?.id) return prev;
          const record = transformRef.current(newRecord);
          // Após transform: ignora payload inválido (ex.: espelho sem id lógico de MP).
          if (!record?.id) return prev;
          if (prev.some((item) => item.id === record.id)) {
            return prev.map((item) => (item.id === record.id ? { ...item, ...record } : item));
          }
          return [record, ...prev];
        }
        case 'UPDATE': {
          if (!newRecord?.id) return prev;
          const record = transformRef.current(newRecord);
          if (!record?.id) return prev;
          const idx = prev.findIndex((item) => item.id === record.id);
          // Não inventa linha a partir de UPDATE desconhecido — evita fantasmas na tabela.
          if (idx === -1) return prev;
          const updated = [...prev];
          updated[idx] = { ...updated[idx], ...record };
          return updated;
        }
        case 'DELETE': {
          const id = oldRecord?.id;
          if (!id) return prev;
          return prev.filter((item) => item.id !== id);
        }
        default:
          return prev;
      }
    });
  }, [silentReload]);

  useEffect(() => {
    mountedRef.current = true;
    if (!enabled) {
      setLoading(false);
      return () => {
        mountedRef.current = false;
      };
    }
    mountedAtRef.current = Date.now();
    reload();

    const unsubWS = subscribeToTable(entityName, handleChange);
    const unsubLocal = onEntityChange(entityName, handleChange);

    const pollTimer = setInterval(() => {
      if (!mountedRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const status = getRealtimeStatus(entityName);
      if (status === HEALTHY_STATUS || status === 'connecting') return;
      silentReload();
    }, POLL_INTERVAL_MS);

    return () => {
      mountedRef.current = false;
      unsubWS();
      unsubLocal();
      clearInterval(pollTimer);
      if (abortRef.current) {
        try { abortRef.current.abort(); } catch { /* ignore */ }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityName, enabled, reload]);

  return { data, loading, error, reload, refresh, setData };
}
