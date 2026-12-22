import { jsx, jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { Check, CheckCircle2, ChevronLeft, ChevronRight, ClipboardList, Clock, Eye, Search, Truck, UtensilsCrossed, X } from "lucide-react";
import { Button } from "@shared/components/ui/button";
import { Input } from "@shared/components/ui/input";
import { useToast } from "@shared/components/ui/use-toast";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import { uniqueClientesByNome } from "@painel/lib/recebimentoCatalog";
import { useDebouncedValue } from "@shared/hooks/useDebouncedValue";
import { bookingMatchesGradeFilter } from "@painel/lib/agendamentosGradeFilter";
import { entities } from "@transbordo/services/entities";
import {
  isSaidaAgendamentoPendente,
  isSaidaExpedida,
  listSaidaStatusAgendamento
} from "@transbordo/lib/saidaExpedicao";
import { useInternalAuth } from "@/lib/InternalAuthContext";
import AgendamentoSlotModal from "@painel/components/comercial/AgendamentoSlotModal";
import AgendamentoTransporteModal from "@painel/components/comercial/AgendamentoTransporteModal";
import AgendamentoConcluirCarregamentoModal from "@painel/components/comercial/AgendamentoConcluirCarregamentoModal";
import AgendamentoCarregamentoChecklistModal from "@painel/components/comercial/AgendamentoCarregamentoChecklistModal";
import AgendamentoJustificativaAtrasoModal from "@painel/components/comercial/AgendamentoJustificativaAtrasoModal";
import SaidaViewDialog from "@transbordo/components/saida/SaidaViewDialog";
import { isSaidaCancelada } from "@transbordo/lib/saidaOrigem";
import PontualidadeStatsCard, {
  computePontualidadeStats
} from "@painel/components/logistica/PontualidadeStatsCard";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle
} from "@shared/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from "@shared/components/ui/alert-dialog";
import {
  ENCAIXE_HORARIO,
  addDays,
  bookSlotSaidas,
  concluirCarregamento,
  getDefaultSelectedDate,
  getSlotsForDate,
  HORARIO_1630,
  getWeekDays,
  resolveScheduleDateFromSaida,
  rescheduleSaidaAgendamento,
  WEEKDAY_COUNT,
  groupCarregamentosConcluidos,
  groupSlotCarregamentos,
  hasTransporte,
  indexAgendamentosBySlot,
  isCarregado,
  isChecklistValidado,
  isSameISODate,
  hydrateChecklistBookings,
  listAgendamentosByRange,
  normalizeBookings,
  slotStatusInformacoes,
  startOfWeekMonday,
  saveCarregamentoChecklistProgress,
  summarizeSlotBookings,
  todayISO,
  toISODate,
  parseISODate,
  updateTransporte,
  formatDateBR,
  findAgendamentoDisplayBySaida
} from "@painel/lib/agendamentosCarregamento";
import { usePainelRealtimeReload } from "@painel/hooks/usePainelRealtimeReload";
import { PAINEL_RT } from "@painel/lib/realtimeSources";
import {
  getRecentSaidaPatches,
  loadTransbordoWorkspaceLists,
  peekTransbordoWorkspaceLists
} from "@transbordo/services/transbordoWorkspace";
import { useSaidaNovas } from "@transbordo/context/SaidaNovasContext";
import {
  SAIDA_CHANGED_EVENT,
  applySaidaChangeToList
} from "@transbordo/lib/saidaSync";
const WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat"];
function AgendamentosGrade({
  title,
  subtitle,
  permissionPrefix = "painel_comercial_agendamentos",
  allowBooking = true,
  showViewSaida = false,
  showTransporte = false,
  showConcluirCarregamento = false,
  compact = false,
  hideHeader = false,
  lockedSaida = null,
  onBooked,
  deferBooking = false
}) {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const { user } = useInternalAuth();
  const { saidasRevision, lastSaidaChange } = useSaidaNovas();
  const [weekStart, setWeekStart] = useState(() => {
    const fromSaida = resolveScheduleDateFromSaida(lockedSaida);
    return fromSaida?.weekStart || startOfWeekMonday();
  });
  const [selectedIso, setSelectedIso] = useState(() => {
    const fromSaida = resolveScheduleDateFromSaida(lockedSaida);
    return fromSaida?.iso || getDefaultSelectedDate();
  });
  const [loading, setLoading] = useState(true);
  const didLoadOnceRef = useRef(false);
  const loadSeqRef = useRef(0);
  const [agendamentos, setAgendamentos] = useState([]);
  const [saidas, setSaidas] = useState(
    () => peekTransbordoWorkspaceLists()?.saidas || []
  );
  const [expedidasIds, setExpedidasIds] = useState(() => /* @__PURE__ */ new Set());
  const [agendadasIds, setAgendadasIds] = useState(() => /* @__PURE__ */ new Set());
  const [vasilhames, setVasilhames] = useState([]);
  const [entradas, setEntradas] = useState([]);
  const [activeSlot, setActiveSlot] = useState(null);
  const [viewSaida, setViewSaida] = useState(null);
  const [viewPicker, setViewPicker] = useState(null);
  const [transporteBookings, setTransporteBookings] = useState(null);
  const [checklistBookings, setChecklistBookings] = useState(null);
  const [checklistOpening, setChecklistOpening] = useState(false);
  const [concluirBookings, setConcluirBookings] = useState(null);
  const [justificativaState, setJustificativaState] = useState(null);
  const [bookingLocked, setBookingLocked] = useState(false);
  const [pendingMove, setPendingMove] = useState(null);
  const pendingMoveRef = useRef(null);
  const queuePendingMove = (move) => {
    pendingMoveRef.current = move;
    setPendingMove(move);
  };
  const [weekDir, setWeekDir] = useState(0);
  const reduceMotion = useReducedMotion();
  const canBook = Boolean(allowBooking || lockedSaida);
  const canViewSaida = showViewSaida && !lockedSaida;
  const canTransporte = showTransporte && !lockedSaida;
  const canConcluir = showConcluirCarregamento && !lockedSaida;
  const canChecklist = canConcluir;
  const showGradeFilters = !compact && !hideHeader && !lockedSaida;
  const needVasilhames = canViewSaida || canChecklist || showGradeFilters;
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 200);
  const [clienteFilterId, setClienteFilterId] = useState("all");
  const [clientes, setClientes] = useState([]);
  const weekDays = useMemo(() => getWeekDays(weekStart), [weekStart]);
  const today = todayISO();
  const bookingMap = useMemo(() => indexAgendamentosBySlot(agendamentos), [agendamentos]);
  const slots = useMemo(() => {
    const base = getSlotsForDate(selectedIso);
    const legacyBookings = bookingMap.get(`${selectedIso}|${HORARIO_1630}`);
    if (legacyBookings?.length && !base.afternoon.includes(HORARIO_1630)) {
      return { ...base, afternoon: [...base.afternoon, HORARIO_1630] };
    }
    return base;
  }, [selectedIso, bookingMap]);
  const saidasById = useMemo(() => {
    const map = /* @__PURE__ */ new Map();
    for (const saida of saidas || []) {
      if (saida?.id != null) map.set(String(saida.id), saida);
    }
    return map;
  }, [saidas]);
  const allClientsLabel = t("painel.comercial.agendamentos.allClients");
  const clienteOptions = useMemo(() => {
    const registered = uniqueClientesByNome(clientes);
    const fallback = registered.length > 0 ? registered : uniqueClientesByNome(
      (saidas || []).map((saida) => ({
        id: saida?.cliente_id || saida?.cliente_nome,
        nome: saida?.cliente_nome
      }))
    );
    return [{ id: "all", nome: allClientsLabel }, ...fallback];
  }, [clientes, saidas, allClientsLabel]);
  const selectedCliente = useMemo(
    () => clienteOptions.find((cliente) => String(cliente.id) === String(clienteFilterId)) || clienteOptions[0],
    [clienteOptions, clienteFilterId]
  );
  const filtersActive = showGradeFilters && (Boolean(debouncedSearch.trim()) || String(clienteFilterId) !== "all");
  const displayBookingMap = useMemo(() => {
    if (!filtersActive) return bookingMap;
    const map = /* @__PURE__ */ new Map();
    for (const [key, bookings] of bookingMap.entries()) {
      const matched = normalizeBookings(bookings).filter(
        (booking) => bookingMatchesGradeFilter(booking, {
          query: debouncedSearch,
          cliente: selectedCliente,
          saidasById,
          vasilhames
        })
      );
      if (matched.length > 0) map.set(key, matched);
    }
    return map;
  }, [
    filtersActive,
    bookingMap,
    debouncedSearch,
    selectedCliente,
    saidasById,
    vasilhames
  ]);
  const saidasAguardando = useMemo(
    () => (saidas || []).filter((s) => {
      if (!s?.id || isSaidaCancelada(s)) return false;
      if (isSaidaExpedida(s.id, expedidasIds)) return false;
      if (agendadasIds.has(String(s.id))) return false;
      if (!isSaidaAgendamentoPendente(s)) return false;
      return true;
    }),
    [saidas, expedidasIds, agendadasIds]
  );
  const applySaidaChange = useCallback((change) => {
    if (!change) return;
    let needsFetchId = null;
    setSaidas((prev) => {
      const result = applySaidaChangeToList(prev, change);
      needsFetchId = result.needsFetchId;
      return result.changed ? result.next : prev;
    });
    setViewSaida((prev) => {
      if (!prev?.id) return prev;
      if (change.eventType === "DELETE") {
        const deletedId = change.old?.id ?? change.saida?.id;
        if (deletedId != null && String(prev.id) === String(deletedId)) return null;
        return prev;
      }
      const row = change.saida || change.new;
      if (!row?.id || String(row.id) !== String(prev.id)) return prev;
      if (!Array.isArray(row.itens)) {
        const { itens: _ignored, ...rest } = row;
        return { ...prev, ...rest };
      }
      return { ...prev, ...row };
    });
    if (!needsFetchId) return;
    entities.saidas.get(needsFetchId).then((fresh) => {
      if (!fresh?.id) return;
      setSaidas((prev) => {
        const idx = prev.findIndex((s) => String(s?.id) === String(fresh.id));
        if (idx === -1) return [...prev, fresh];
        const next = [...prev];
        next[idx] = { ...next[idx], ...fresh };
        return next;
      });
      setViewSaida(
        (prev) => prev && String(prev.id) === String(fresh.id) ? { ...prev, ...fresh } : prev
      );
    }).catch(() => {
    });
  }, []);
  const loadData = useCallback(
    async ({ silent } = {}) => {
      const seq = ++loadSeqRef.current;
      const isSilent = silent ?? didLoadOnceRef.current;
      if (!isSilent) setLoading(true);
      const fromIso = toISODate(weekStart);
      const toIso = toISODate(addDays(weekStart, WEEKDAY_COUNT - 1));
      try {
        const [bookings, saidasList, statusAgendamento, clientesList] = await Promise.all([
          listAgendamentosByRange(fromIso, toIso),
          entities.saidas.list("-created_date"),
          listSaidaStatusAgendamento(),
          showGradeFilters ? entities.clientes.list("nome", { select: "id,nome" }).catch(() => []) : Promise.resolve([])
        ]);
        if (seq !== loadSeqRef.current) return;
        const recentPatches = getRecentSaidaPatches();
        const mergedSaidas = (saidasList || []).map((row) => {
          if (!row?.id) return row;
          const patch = recentPatches.get(String(row.id));
          if (!patch || !Array.isArray(patch.itens)) return row;
          return {
            ...row,
            ...patch,
            itens: patch.itens,
            quantidade_total: patch.quantidade_total ?? row.quantidade_total
          };
        });
        setAgendamentos(bookings || []);
        setSaidas(mergedSaidas);
        if (showGradeFilters) setClientes(clientesList || []);
        setExpedidasIds(
          statusAgendamento?.expedidasIds instanceof Set ? statusAgendamento.expedidasIds : /* @__PURE__ */ new Set()
        );
        setAgendadasIds(
          statusAgendamento?.agendadasIds instanceof Set ? statusAgendamento.agendadasIds : /* @__PURE__ */ new Set()
        );
        setViewSaida((prev) => {
          if (!prev?.id) return prev;
          const fresh = mergedSaidas.find(
            (s) => String(s?.id) === String(prev.id)
          );
          return fresh || prev;
        });
        didLoadOnceRef.current = true;
        if (!isSilent) setLoading(false);
        if (needVasilhames) {
          const cachedWs = peekTransbordoWorkspaceLists();
          if (cachedWs) {
            setVasilhames(cachedWs.vasilhames || []);
            setEntradas(cachedWs.estoque || []);
          } else {
            void loadTransbordoWorkspaceLists().then((ws) => {
              if (seq !== loadSeqRef.current || !ws) return;
              setVasilhames(ws.vasilhames || []);
              setEntradas(ws.estoque || []);
            }).catch(() => {
            });
          }
        }
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        console.error("[AgendamentosGrade] loadData:", err);
        toast({
          title: t("painel.comercial.agendamentos.loadErrorTitle"),
          description: err?.message || t("painel.comercial.agendamentos.loadErrorDescription"),
          variant: "destructive"
        });
        setAgendamentos([]);
        setSaidas([]);
        setClientes([]);
        setExpedidasIds(/* @__PURE__ */ new Set());
        setAgendadasIds(/* @__PURE__ */ new Set());
      } finally {
        if (seq === loadSeqRef.current && !isSilent) setLoading(false);
      }
    },
    [weekStart, t, toast, needVasilhames, showGradeFilters]
  );
  useEffect(() => {
    loadData();
  }, [loadData]);
  usePainelRealtimeReload({
    tables: PAINEL_RT.agendamentos.tables,
    entities: PAINEL_RT.agendamentos.entities,
    onReload: loadData
  });
  useEffect(() => {
    const onSaidaChanged = (event) => {
      const detail = event?.detail;
      if (!detail) return;
      applySaidaChange({
        eventType: detail.eventType || "UPDATE",
        saida: detail.saida || null,
        old: detail.old || null,
        new: detail.saida || null
      });
    };
    window.addEventListener(SAIDA_CHANGED_EVENT, onSaidaChanged);
    return () => window.removeEventListener(SAIDA_CHANGED_EVENT, onSaidaChanged);
  }, [applySaidaChange]);
  const saidasRevisionSeen = useRef(saidasRevision);
  useEffect(() => {
    if (saidasRevision === saidasRevisionSeen.current) return;
    saidasRevisionSeen.current = saidasRevision;
    const change = lastSaidaChange;
    if (!change?.eventType) {
      loadData({ silent: true });
      return;
    }
    applySaidaChange({
      eventType: change.eventType,
      saida: change.new || null,
      new: change.new || null,
      old: change.old || null
    });
  }, [saidasRevision, lastSaidaChange, applySaidaChange, loadData]);
  const lockedSaidaId = lockedSaida?.id;
  const lockedSaidaProgramada = lockedSaida?.data_programada;
  useEffect(() => {
    if (!lockedSaidaId) return;
    const fromSaida = resolveScheduleDateFromSaida(lockedSaida);
    if (!fromSaida) return;
    setWeekStart(
      (prev) => toISODate(prev) === toISODate(fromSaida.weekStart) ? prev : fromSaida.weekStart
    );
    setSelectedIso((prev) => prev === fromSaida.iso ? prev : fromSaida.iso);
  }, [lockedSaidaId, lockedSaidaProgramada, lockedSaida?.data_solicitacao, lockedSaida]);
  const goWeek = (delta) => {
    setWeekDir(delta);
    const nextStart = addDays(weekStart, delta * 7);
    setWeekStart(nextStart);
    const days = getWeekDays(nextStart);
    const stillInWeek = days.some((d) => d.iso === selectedIso);
    if (!stillInWeek) {
      const todayInWeek = days.find((d) => d.iso === today);
      setSelectedIso(todayInWeek?.iso || days[0].iso);
    }
  };
  const weekKey = toISODate(weekStart);
  useEffect(() => {
    if (!filtersActive) return;
    const dayHasVisibleBookings = (iso) => {
      for (const key of displayBookingMap.keys()) {
        if (key.startsWith(`${iso}|`)) return true;
      }
      return false;
    };
    if (dayHasVisibleBookings(selectedIso)) return;
    const matchDay = weekDays.find((day) => dayHasVisibleBookings(day.iso));
    if (matchDay) setSelectedIso(matchDay.iso);
  }, [filtersActive, debouncedSearch, clienteFilterId, weekKey, displayBookingMap]);
  const weekMotion = {
    initial: reduceMotion || weekDir === 0 ? false : { opacity: 0.4, x: weekDir * 56 },
    animate: { opacity: 1, x: 0 },
    transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] }
  };
  const scheduledSaidaIds = agendadasIds;
  const occupiedSlotCountByDay = useMemo(() => {
    const map = /* @__PURE__ */ new Map();
    for (const [key, bookings] of displayBookingMap.entries()) {
      const [day, horario] = key.split("|");
      if (horario === ENCAIXE_HORARIO) {
        const groups = groupSlotCarregamentos(bookings, { splitBySaida: true });
        const count = filtersActive ? groups.length : groups.filter((g) => !isCarregado(g.bookings)).length;
        if (count > 0) map.set(day, (map.get(day) || 0) + count);
        continue;
      }
      if (!filtersActive && isCarregado(bookings)) continue;
      map.set(day, (map.get(day) || 0) + 1);
    }
    return map;
  }, [displayBookingMap, filtersActive]);
  const stats = useMemo(() => {
    const allHorarios = [...slots.morning, ...slots.afternoon, ENCAIXE_HORARIO];
    let occupied = 0;
    for (const hora of allHorarios) {
      const list = displayBookingMap.get(`${selectedIso}|${hora}`);
      if (list?.length) occupied += 1;
    }
    if (filtersActive) {
      const encaixeMatched = groupSlotCarregamentos(
        displayBookingMap.get(`${selectedIso}|${ENCAIXE_HORARIO}`),
        { splitBySaida: true }
      ).length;
      const regularOccupied = [...slots.morning, ...slots.afternoon].filter(
        (hora) => displayBookingMap.get(`${selectedIso}|${hora}`)?.length
      ).length;
      return {
        total: regularOccupied + encaixeMatched,
        occupied: regularOccupied + encaixeMatched,
        free: 0
      };
    }
    return { total: allHorarios.length, occupied, free: allHorarios.length - occupied };
  }, [slots, displayBookingMap, selectedIso, filtersActive]);
  const showPontualidade = canConcluir && !compact && !hideHeader;
  const dayPontualidadeStats = useMemo(() => {
    if (!showPontualidade) return null;
    const groups = groupCarregamentosConcluidos(agendamentos).filter(
      (group) => String(group.data || "").slice(0, 10) === selectedIso
    );
    return computePontualidadeStats(groups);
  }, [showPontualidade, agendamentos, selectedIso]);
  const bookLockedSaida = async (horario, tipo = "regular") => {
    if (!lockedSaida?.id || bookingLocked) return;
    setBookingLocked(true);
    try {
      const isEncaixe = tipo === "encaixe" || horario === ENCAIXE_HORARIO;
      const key = `${selectedIso}|${horario}`;
      const existing = normalizeBookings(bookingMap.get(key));
      if (!isEncaixe) {
        const occupiedByOther = existing.find(
          (row) => String(row.saida_id) !== String(lockedSaida.id)
        );
        if (occupiedByOther) {
          throw new Error(
            t("painel.comercial.agendamentos.errors.slotOccupied", {
              codigo: occupiedByOther.saida_codigo || ""
            })
          );
        }
      }
      await bookSlotSaidas({
        dateIso: selectedIso,
        horario,
        tipo: isEncaixe ? "encaixe" : "regular",
        saidas: [lockedSaida],
        user,
        t,
        // Encaixe: sempre um card novo com uma saída, sem alterar os demais.
        scopeSaidaIds: isEncaixe ? /* @__PURE__ */ new Set() : null
      });
      toast({ title: t("painel.comercial.agendamentos.saveSuccess") });
      if (typeof onBooked === "function") {
        await onBooked({
          dateIso: selectedIso,
          horario,
          tipo: isEncaixe ? "encaixe" : "regular",
          saida: lockedSaida
        });
        return;
      }
      await loadData({ silent: true });
    } catch (err) {
      toast({
        title: t("painel.comercial.agendamentos.errors.saveFailed"),
        description: err?.message,
        variant: "destructive"
      });
    } finally {
      setBookingLocked(false);
    }
  };
  const encaixeGroups = useMemo(
    () => groupSlotCarregamentos(displayBookingMap.get(`${selectedIso}|${ENCAIXE_HORARIO}`), {
      splitBySaida: true
    }),
    [displayBookingMap, selectedIso]
  );
  const openSlot = (horario, tipo = "regular", groupBookings = null) => {
    if (!canBook) return;
    if (lockedSaida) {
      const isEncaixeLocked = tipo === "encaixe" || horario === ENCAIXE_HORARIO;
      const existing2 = normalizeBookings(
        bookingMap.get(`${selectedIso}|${horario}`)
      );
      if (isCarregado(existing2) && !isEncaixeLocked) return;
      if (!isEncaixeLocked && existing2.some((row) => String(row.saida_id) !== String(lockedSaida.id))) {
        const other = existing2.find(
          (row) => String(row.saida_id) !== String(lockedSaida.id)
        );
        toast({
          title: t("painel.comercial.agendamentos.errors.saveFailed"),
          description: t("painel.comercial.agendamentos.errors.slotOccupied", {
            codigo: other?.saida_codigo || ""
          }),
          variant: "destructive"
        });
        return;
      }
      if (deferBooking) {
        queuePendingMove({
          dateIso: selectedIso,
          horario,
          tipo: isEncaixeLocked ? "encaixe" : tipo
        });
        return;
      }
      bookLockedSaida(horario, isEncaixeLocked ? "encaixe" : tipo);
      return;
    }
    const isEncaixe = tipo === "encaixe" || horario === ENCAIXE_HORARIO;
    const scoped = normalizeBookings(groupBookings);
    const existing = scoped.length > 0 ? scoped : normalizeBookings(bookingMap.get(`${selectedIso}|${horario}`));
    if (existing.length > 0) return;
    setActiveSlot({
      key: `${selectedIso}|${horario}`,
      dateIso: selectedIso,
      horario,
      tipo: isEncaixe ? "encaixe" : tipo,
      // Encaixe livre: array vazio = novo carregamento.
      groupBookings: isEncaixe ? scoped : void 0,
      scopeSaidaIds: isEncaixe ? new Set(scoped.map((b) => String(b.saida_id)).filter(Boolean)) : null
    });
  };
  const resolveSaida = (booking) => (saidas || []).find((s) => String(s.id) === String(booking?.saida_id));
  const openSaidaView = (bookings) => {
    const list = normalizeBookings(bookings);
    if (list.length === 0) return;
    if (list.length === 1) {
      const saida = resolveSaida(list[0]);
      if (!saida) {
        toast({
          title: t("painel.comercial.agendamentos.viewSaidaMissingTitle"),
          description: t("painel.comercial.agendamentos.viewSaidaMissing"),
          variant: "destructive"
        });
        return;
      }
      setViewSaida(saida);
      return;
    }
    setViewPicker(list);
  };
  const activeBookings = activeSlot?.groupBookings !== void 0 ? normalizeBookings(activeSlot.groupBookings) : activeSlot ? bookingMap.get(activeSlot.key) || [] : [];
  const handleBook = async (selectedSaidas) => {
    if (!activeSlot) return;
    await bookSlotSaidas({
      dateIso: activeSlot.dateIso,
      horario: activeSlot.horario,
      tipo: activeSlot.tipo,
      saidas: selectedSaidas,
      user,
      t,
      scopeSaidaIds: activeSlot.scopeSaidaIds
    });
    toast({ title: t("painel.comercial.agendamentos.saveSuccess") });
    await loadData({ silent: true });
  };
  const handleSaveTransporte = async ({ transportadora, motorista, placa }) => {
    const list = normalizeBookings(transporteBookings);
    if (list.length === 0) return;
    await updateTransporte({
      bookings: list,
      transportadora,
      motorista,
      placa,
      t
    });
    toast({ title: t("painel.comercial.agendamentos.transporte.saveSuccess") });
    await loadData({ silent: true });
  };
  const handleConcluirCarregamento = async ({
    horaCarregamento,
    dataCarregamento,
    justificativa,
    quantidadesCarregadas,
    operador
  }) => {
    const list = normalizeBookings(
      justificativaState?.bookings || concluirBookings
    );
    if (list.length === 0) return;
    await concluirCarregamento({
      bookings: list,
      horaCarregamento,
      dataCarregamento,
      justificativa,
      quantidadesCarregadas,
      operador: operador || justificativaState?.operador || null,
      user,
      t
    });
    setJustificativaState(null);
    toast({ title: t("painel.comercial.agendamentos.concluir.saveSuccess") });
    await loadData({ silent: true });
  };
  const handleNeedsJustificativa = ({
    horaCarregamento,
    dataCarregamento,
    quantidadesCarregadas,
    operador
  }) => {
    const list = normalizeBookings(concluirBookings);
    if (list.length === 0) return;
    setJustificativaState({
      bookings: list,
      horaCarregamento,
      dataCarregamento,
      quantidadesCarregadas,
      operador
    });
  };
  const handleSaveChecklistProgress = async ({ payload, markValidated }) => {
    const list = normalizeBookings(checklistBookings);
    if (list.length === 0) return;
    const { patch } = await saveCarregamentoChecklistProgress({
      bookings: list,
      payload,
      user,
      t,
      markValidated
    });
    const savedIds = new Set(list.map((row) => row.id));
    setAgendamentos(
      (prev) => prev.map((row) => savedIds.has(row.id) ? { ...row, ...patch } : row)
    );
    setChecklistBookings((prev) => {
      if (!prev) return prev;
      return normalizeBookings(prev).map(
        (row) => savedIds.has(row.id) ? { ...row, ...patch } : row
      );
    });
  };
  const openChecklist = async (bookings) => {
    const list = normalizeBookings(bookings);
    if (list.length === 0 || checklistOpening) return;
    setChecklistOpening(true);
    try {
      const hydrated = await hydrateChecklistBookings(list);
      setChecklistBookings(hydrated);
    } catch (err) {
      toast({
        title: t("painel.comercial.agendamentos.checklist.submitError"),
        description: err?.message || t("painel.comercial.agendamentos.checklist.submitError"),
        variant: "destructive"
      });
    } finally {
      setChecklistOpening(false);
    }
  };
  const handleLiberarFromChecklist = (bookingsOverride) => {
    const list = normalizeBookings(bookingsOverride || checklistBookings);
    if (list.length === 0) return;
    setChecklistBookings(null);
    setConcluirBookings(list);
  };
  const locale = i18n.language || "pt-BR";
  const selectedDateLabel = parseISODate(selectedIso).toLocaleDateString(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  });
  const weekLabel = t("painel.comercial.agendamentos.weekRange", {
    start: weekDays[0].date.toLocaleDateString(locale, { day: "2-digit", month: "short" }),
    end: weekDays[WEEKDAY_COUNT - 1].date.toLocaleDateString(locale, {
      day: "2-digit",
      month: "short",
      year: "numeric"
    })
  });
  if (loading) {
    return /* @__PURE__ */ jsx("div", { className: `flex items-center justify-center ${compact ? "h-40" : "h-64"}`, children: /* @__PURE__ */ jsx("div", { className: "w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" }) });
  }
  return /* @__PURE__ */ jsxs(
    "div",
    {
      className: `h-full min-h-0 overflow-y-auto w-full relative ${compact ? "space-y-3" : "space-y-5"}`,
      children: [
        bookingLocked || checklistOpening ? /* @__PURE__ */ jsx("div", { className: "absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-background/70", children: /* @__PURE__ */ jsx("div", { className: "w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" }) }) : null,
        hideHeader ? null : /* @__PURE__ */ jsxs("div", { className: "flex flex-wrap items-start justify-between gap-3", children: [
          /* @__PURE__ */ jsxs("div", { className: "flex-1 min-w-[240px]", children: [
            /* @__PURE__ */ jsx("h1", { className: "text-2xl font-bold text-foreground", children: title }),
            /* @__PURE__ */ jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: subtitle })
          ] }),
          showPontualidade && dayPontualidadeStats ? /* @__PURE__ */ jsx(
            PontualidadeStatsCard,
            {
              stats: dayPontualidadeStats,
              title: t("painel.logistica.carregamentos.stats.dayTitle"),
              className: "shrink-0 ml-auto"
            }
          ) : null
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-2", children: [
          /* @__PURE__ */ jsx(
            Button,
            {
              type: "button",
              variant: "outline",
              size: "icon",
              className: "h-9 w-9 shrink-0",
              onClick: () => goWeek(-1),
              "aria-label": t("painel.comercial.agendamentos.prevWeek"),
              children: /* @__PURE__ */ jsx(ChevronLeft, { className: "w-4 h-4" })
            }
          ),
          showGradeFilters ? /* @__PURE__ */ jsxs("div", { className: "flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center", children: [
            /* @__PURE__ */ jsx("span", { className: "sr-only", children: weekLabel }),
            /* @__PURE__ */ jsxs("div", { className: "relative min-w-0 flex-1", children: [
              /* @__PURE__ */ jsx(Search, { className: "pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" }),
              /* @__PURE__ */ jsx(
                Input,
                {
                  value: search,
                  onChange: (e) => setSearch(e.target.value),
                  placeholder: t("painel.comercial.agendamentos.searchPlaceholder"),
                  "aria-label": t("painel.comercial.agendamentos.searchAria"),
                  className: "h-9 bg-card pl-10 pr-9"
                }
              ),
              search ? /* @__PURE__ */ jsx(
                "button",
                {
                  type: "button",
                  onClick: () => setSearch(""),
                  className: "absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground",
                  "aria-label": t("painel.comercial.agendamentos.clearSearch"),
                  children: /* @__PURE__ */ jsx(X, { className: "h-3.5 w-3.5" })
                }
              ) : null
            ] }),
            /* @__PURE__ */ jsx("div", { className: "w-full shrink-0 sm:w-56", children: /* @__PURE__ */ jsx(
              SearchableSelect,
              {
                value: selectedCliente?.nome || allClientsLabel,
                onChange: (_label, option) => {
                  if (!option?.id) return;
                  setClienteFilterId(String(option.id));
                },
                options: clienteOptions,
                getOptionLabel: (cliente) => cliente.nome,
                getOptionValue: (cliente) => cliente.id,
                placeholder: t("painel.comercial.agendamentos.clientPlaceholder"),
                ariaLabel: t("painel.comercial.agendamentos.clientPlaceholder"),
                selectOnly: true,
                inputClassName: "h-9"
              }
            ) })
          ] }) : /* @__PURE__ */ jsx("div", { className: "flex-1 overflow-hidden", children: /* @__PURE__ */ jsx(
            motion.p,
            {
              ...weekMotion,
              className: "text-center text-sm font-medium text-foreground capitalize",
              children: weekLabel
            },
            weekKey
          ) }),
          /* @__PURE__ */ jsx(
            Button,
            {
              type: "button",
              variant: "outline",
              size: "icon",
              className: "h-9 w-9 shrink-0",
              onClick: () => goWeek(1),
              "aria-label": t("painel.comercial.agendamentos.nextWeek"),
              children: /* @__PURE__ */ jsx(ChevronRight, { className: "w-4 h-4" })
            }
          )
        ] }),
        /* @__PURE__ */ jsx("div", { className: "overflow-hidden", children: /* @__PURE__ */ jsxs(motion.div, { ...weekMotion, className: compact ? "space-y-3" : "space-y-5", children: [
          /* @__PURE__ */ jsx("div", { className: "grid grid-cols-3 sm:grid-cols-6 gap-2", children: weekDays.map((day, index) => {
            const selected = isSameISODate(day.iso, selectedIso);
            const isToday = isSameISODate(day.iso, today);
            const dayBookings = occupiedSlotCountByDay.get(day.iso) || 0;
            return /* @__PURE__ */ jsxs(
              "button",
              {
                type: "button",
                "aria-pressed": selected,
                "aria-label": `${t(`painel.comercial.agendamentos.weekdays.${WEEKDAY_KEYS[index]}`)} ${day.date.getDate()}, ${dayBookings > 0 ? t(
                  filtersActive ? "painel.comercial.agendamentos.dayMatches" : "painel.comercial.agendamentos.dayBooked",
                  { count: dayBookings }
                ) : t("painel.comercial.agendamentos.dayFree")}`,
                onClick: () => setSelectedIso(day.iso),
                className: `relative flex flex-col items-center rounded-xl border px-2 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${compact ? "py-2 pb-7" : "py-3 pb-8"} ${selected ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-card hover:border-primary/40 hover:bg-muted/40"}`,
                children: [
                  /* @__PURE__ */ jsx("span", { className: "block text-[11px] font-semibold uppercase tracking-wide opacity-80", children: t(`painel.comercial.agendamentos.weekdays.${WEEKDAY_KEYS[index]}`) }),
                  /* @__PURE__ */ jsx("span", { className: `mt-0.5 block font-semibold tabular-nums leading-none ${compact ? "text-base" : "text-lg"}`, children: day.date.getDate() }),
                  dayBookings > 0 ? /* @__PURE__ */ jsxs(
                    "span",
                    {
                      className: "absolute bottom-1.5 right-1.5 inline-flex items-center justify-center gap-0.5 min-w-[1.5rem] rounded-full bg-orange-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums leading-none text-orange-700",
                      title: t("painel.comercial.agendamentos.dayBooked", { count: dayBookings }),
                      children: [
                        /* @__PURE__ */ jsx(Clock, { className: "h-2.5 w-2.5 shrink-0", "aria-hidden": true }),
                        dayBookings
                      ]
                    }
                  ) : null,
                  isToday ? /* @__PURE__ */ jsx(
                    "span",
                    {
                      className: `absolute top-2 right-2 h-1.5 w-1.5 rounded-full ${selected ? "bg-primary-foreground" : "bg-primary"}`,
                      title: t("common.today")
                    }
                  ) : null
                ]
              },
              day.iso
            );
          }) }),
          /* @__PURE__ */ jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm", children: [
            /* @__PURE__ */ jsxs("div", { className: `border-b border-border flex flex-wrap items-center justify-between gap-3 ${compact ? "px-3 py-3" : "px-5 py-4"}`, children: [
              /* @__PURE__ */ jsxs("div", { children: [
                /* @__PURE__ */ jsx("h2", { className: "text-sm font-semibold text-foreground capitalize", children: selectedDateLabel }),
                /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: filtersActive ? t("painel.comercial.agendamentos.filterSummary", {
                  count: stats.occupied
                }) : t("painel.comercial.agendamentos.slotSummary", {
                  free: stats.free,
                  occupied: stats.occupied,
                  total: stats.total
                }) })
              ] }),
              /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-3 text-xs", children: [
                /* @__PURE__ */ jsx(LegendDot, { className: "bg-emerald-500", label: t("painel.comercial.agendamentos.available") }),
                /* @__PURE__ */ jsx(LegendDot, { className: "bg-red-500", label: t("painel.comercial.agendamentos.occupied") }),
                /* @__PURE__ */ jsx(LegendDot, { className: "bg-sky-500", label: t("painel.comercial.agendamentos.carregado") }),
                /* @__PURE__ */ jsx(LegendDot, { className: "bg-amber-400", label: t("painel.comercial.agendamentos.lunch") })
              ] })
            ] }),
            /* @__PURE__ */ jsxs("div", { className: `${compact ? "p-3 space-y-3" : "p-5 space-y-5"}`, children: [
              filtersActive && stats.occupied === 0 ? /* @__PURE__ */ jsx("p", { className: "py-8 text-center text-sm text-muted-foreground", children: t("painel.comercial.agendamentos.filterEmpty") }) : null,
              !filtersActive || slots.morning.some(
                (hora) => displayBookingMap.get(`${selectedIso}|${hora}`)?.length
              ) ? /* @__PURE__ */ jsx(SlotSection, { compact, title: t("painel.comercial.agendamentos.morning"), children: slots.morning.map((hora) => {
                const bookings = displayBookingMap.get(`${selectedIso}|${hora}`);
                if (filtersActive && !bookings?.length) return null;
                return /* @__PURE__ */ jsx(
                  TimeSlotButton,
                  {
                    hora,
                    bookings,
                    onClick: canBook ? () => openSlot(hora, "regular") : void 0,
                    availableLabel: t("painel.comercial.agendamentos.available"),
                    carregadoLabel: t("painel.comercial.agendamentos.carregado"),
                    showViewSaida: canViewSaida,
                    onView: openSaidaView,
                    viewLabel: t("painel.comercial.agendamentos.viewSaida"),
                    onEditTransporte: canTransporte ? setTransporteBookings : void 0,
                    transporteLabel: t("painel.comercial.agendamentos.transporte.button"),
                    onConcluir: canConcluir ? setConcluirBookings : void 0,
                    concluirLabel: t("painel.comercial.agendamentos.checklist.liberarExpedicao"),
                    onChecklist: canChecklist ? openChecklist : void 0,
                    checklistLabel: t("painel.comercial.agendamentos.checklist.button"),
                    saidasCountLabel: (count) => t("painel.comercial.agendamentos.saidasCount", { count }),
                    saidasById,
                    awaitingInfoLabel: t("painel.comercial.agendamentos.awaitingInfo"),
                    partialInfoLabel: t("painel.comercial.agendamentos.partialInfo"),
                    compact
                  },
                  hora
                );
              }) }) : null,
              filtersActive && stats.occupied === 0 ? null : /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-amber-800", children: [
                /* @__PURE__ */ jsx(UtensilsCrossed, { className: "w-4 h-4 shrink-0" }),
                /* @__PURE__ */ jsxs("div", { className: "min-w-0", children: [
                  /* @__PURE__ */ jsx("p", { className: "text-sm font-semibold leading-none", children: t("painel.comercial.agendamentos.lunch") }),
                  /* @__PURE__ */ jsx("p", { className: "text-xs mt-1 opacity-80", children: t("painel.comercial.agendamentos.lunchRange") })
                ] })
              ] }),
              !filtersActive || slots.afternoon.some(
                (hora) => displayBookingMap.get(`${selectedIso}|${hora}`)?.length
              ) ? /* @__PURE__ */ jsx(SlotSection, { compact, title: t("painel.comercial.agendamentos.afternoon"), children: slots.afternoon.map((hora) => {
                const bookings = displayBookingMap.get(`${selectedIso}|${hora}`);
                if (filtersActive && !bookings?.length) return null;
                return /* @__PURE__ */ jsx(
                  TimeSlotButton,
                  {
                    hora,
                    bookings,
                    onClick: canBook ? () => openSlot(hora, "regular") : void 0,
                    availableLabel: t("painel.comercial.agendamentos.available"),
                    carregadoLabel: t("painel.comercial.agendamentos.carregado"),
                    showViewSaida: canViewSaida,
                    onView: openSaidaView,
                    viewLabel: t("painel.comercial.agendamentos.viewSaida"),
                    onEditTransporte: canTransporte ? setTransporteBookings : void 0,
                    transporteLabel: t("painel.comercial.agendamentos.transporte.button"),
                    onConcluir: canConcluir ? setConcluirBookings : void 0,
                    concluirLabel: t("painel.comercial.agendamentos.checklist.liberarExpedicao"),
                    onChecklist: canChecklist ? openChecklist : void 0,
                    checklistLabel: t("painel.comercial.agendamentos.checklist.button"),
                    saidasCountLabel: (count) => t("painel.comercial.agendamentos.saidasCount", { count }),
                    saidasById,
                    awaitingInfoLabel: t("painel.comercial.agendamentos.awaitingInfo"),
                    partialInfoLabel: t("painel.comercial.agendamentos.partialInfo"),
                    compact
                  },
                  hora
                );
              }) }) : null,
              !filtersActive || encaixeGroups.length > 0 ? /* @__PURE__ */ jsxs("div", { className: "pt-1", children: [
                /* @__PURE__ */ jsx("p", { className: "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-2", children: t("painel.comercial.agendamentos.encaixe") }),
                /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground mb-2", children: t("painel.comercial.agendamentos.encaixeHint") }),
                /* @__PURE__ */ jsxs(
                  "div",
                  {
                    className: compact ? "grid grid-cols-3 sm:grid-cols-4 gap-1.5" : "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2",
                    children: [
                      encaixeGroups.map((group) => /* @__PURE__ */ jsx(
                        TimeSlotButton,
                        {
                          hora: t("painel.comercial.agendamentos.encaixe"),
                          bookings: group.bookings,
                          availableLabel: t("painel.comercial.agendamentos.available"),
                          carregadoLabel: t("painel.comercial.agendamentos.carregado"),
                          showViewSaida: canViewSaida,
                          onView: openSaidaView,
                          viewLabel: t("painel.comercial.agendamentos.viewSaida"),
                          onEditTransporte: canTransporte ? setTransporteBookings : void 0,
                          transporteLabel: t("painel.comercial.agendamentos.transporte.button"),
                          onConcluir: canConcluir ? setConcluirBookings : void 0,
                          concluirLabel: t("painel.comercial.agendamentos.checklist.liberarExpedicao"),
                          onChecklist: canChecklist ? openChecklist : void 0,
                          checklistLabel: t("painel.comercial.agendamentos.checklist.button"),
                          saidasCountLabel: (count) => t("painel.comercial.agendamentos.saidasCount", { count }),
                          saidasById,
                          awaitingInfoLabel: t("painel.comercial.agendamentos.awaitingInfo"),
                          partialInfoLabel: t("painel.comercial.agendamentos.partialInfo"),
                          compact,
                          encaixe: true
                        },
                        group.key
                      )),
                      canBook && !filtersActive ? /* @__PURE__ */ jsx(
                        TimeSlotButton,
                        {
                          hora: t("painel.comercial.agendamentos.encaixe"),
                          bookings: [],
                          onClick: () => openSlot(ENCAIXE_HORARIO, "encaixe", []),
                          availableLabel: t("painel.comercial.agendamentos.encaixeNew"),
                          carregadoLabel: t("painel.comercial.agendamentos.carregado"),
                          compact,
                          encaixe: true
                        }
                      ) : null
                    ]
                  }
                )
              ] }) : null
            ] })
          ] })
        ] }, weekKey) }),
        canBook && !lockedSaida ? /* @__PURE__ */ jsx(
          AgendamentoSlotModal,
          {
            open: !!activeSlot,
            slot: activeSlot,
            bookings: activeBookings,
            saidas: saidasAguardando,
            scheduledSaidaIds,
            permissionPrefix,
            onClose: () => setActiveSlot(null),
            onBook: handleBook
          }
        ) : null,
        canTransporte ? /* @__PURE__ */ jsx(
          AgendamentoTransporteModal,
          {
            open: !!transporteBookings,
            booking: normalizeBookings(transporteBookings)[0] || null,
            permissionPrefix,
            onClose: () => setTransporteBookings(null),
            onSave: handleSaveTransporte
          }
        ) : null,
        canConcluir ? /* @__PURE__ */ jsx(
          AgendamentoConcluirCarregamentoModal,
          {
            open: !!concluirBookings,
            bookings: concluirBookings,
            saidas,
            permissionPrefix,
            onClose: () => setConcluirBookings(null),
            onConfirm: handleConcluirCarregamento,
            onNeedsJustificativa: handleNeedsJustificativa
          }
        ) : null,
        canConcluir ? /* @__PURE__ */ jsx(
          AgendamentoJustificativaAtrasoModal,
          {
            open: !!justificativaState,
            bookings: justificativaState?.bookings,
            pendingPayload: justificativaState,
            permissionPrefix,
            onClose: () => setJustificativaState(null),
            onConfirm: handleConcluirCarregamento
          }
        ) : null,
        canChecklist ? /* @__PURE__ */ jsx(
          AgendamentoCarregamentoChecklistModal,
          {
            open: !!checklistBookings,
            bookings: checklistBookings,
            saidas,
            vasilhames,
            entradas,
            permissionPrefix,
            onClose: () => setChecklistBookings(null),
            onSaveProgress: handleSaveChecklistProgress,
            onLiberar: handleLiberarFromChecklist
          }
        ) : null,
        /* @__PURE__ */ jsx(Dialog, { open: !!viewPicker, onOpenChange: (v) => !v && setViewPicker(null), children: /* @__PURE__ */ jsxs(DialogContent, { className: "sm:max-w-md", children: [
          /* @__PURE__ */ jsx(DialogHeader, { children: /* @__PURE__ */ jsx(DialogTitle, { children: t("painel.comercial.agendamentos.viewSaidaPickTitle") }) }),
          /* @__PURE__ */ jsx("div", { className: "space-y-1", children: normalizeBookings(viewPicker).map((row) => /* @__PURE__ */ jsxs(
            "button",
            {
              type: "button",
              className: "w-full rounded-lg border border-border px-3 py-2 text-left text-sm hover:bg-muted/40",
              onClick: () => {
                const saida = resolveSaida(row);
                setViewPicker(null);
                if (!saida) {
                  toast({
                    title: t("painel.comercial.agendamentos.viewSaidaMissingTitle"),
                    description: t("painel.comercial.agendamentos.viewSaidaMissing"),
                    variant: "destructive"
                  });
                  return;
                }
                setViewSaida(saida);
              },
              children: [
                /* @__PURE__ */ jsx("span", { className: "font-medium text-primary", children: row.saida_codigo || "\u2014" }),
                /* @__PURE__ */ jsx("span", { className: "ml-2 text-muted-foreground", children: row.cliente_nome || "\u2014" })
              ]
            },
            row.id
          )) })
        ] }) }),
        /* @__PURE__ */ jsx(
          AlertDialog,
          {
            open: !!pendingMove,
            onOpenChange: (open) => {
              if (!open) queuePendingMove(null);
            },
            children: /* @__PURE__ */ jsxs(AlertDialogContent, { children: [
              /* @__PURE__ */ jsxs(AlertDialogHeader, { children: [
                /* @__PURE__ */ jsx(AlertDialogTitle, { children: t("painel.comercial.agendamentos.reschedule.confirmTitle") }),
                /* @__PURE__ */ jsx(AlertDialogDescription, { children: t("painel.comercial.agendamentos.reschedule.confirmDescription", {
                  date: formatDateBR(pendingMove?.dateIso),
                  time: pendingMove?.horario === ENCAIXE_HORARIO ? t("painel.comercial.agendamentos.encaixe") : pendingMove?.horario
                }) })
              ] }),
              /* @__PURE__ */ jsxs(AlertDialogFooter, { children: [
                /* @__PURE__ */ jsx(AlertDialogCancel, { children: t("painel.comercial.agendamentos.reschedule.back") }),
                /* @__PURE__ */ jsx(
                  AlertDialogAction,
                  {
                    disabled: bookingLocked,
                    onClick: async (e) => {
                      e.preventDefault();
                      const move = pendingMoveRef.current || pendingMove;
                      if (!move || !lockedSaida?.id || bookingLocked) return;
                      setBookingLocked(true);
                      try {
                        await rescheduleSaidaAgendamento({
                          saida: lockedSaida,
                          dateIso: move.dateIso,
                          horario: move.horario,
                          tipo: move.tipo,
                          user,
                          t
                        });
                        toast({ title: t("painel.comercial.agendamentos.saveSuccess") });
                        queuePendingMove(null);
                        if (typeof onBooked === "function") {
                          await onBooked({ ...move, saida: lockedSaida });
                        }
                      } catch (err) {
                        toast({
                          title: t("painel.comercial.agendamentos.errors.saveFailed"),
                          description: err?.message,
                          variant: "destructive"
                        });
                      } finally {
                        setBookingLocked(false);
                      }
                    },
                    children: t("painel.comercial.agendamentos.reschedule.confirm")
                  }
                )
              ] })
            ] })
          }
        ),
        canViewSaida ? /* @__PURE__ */ jsx(
          SaidaViewDialog,
          {
            open: !!viewSaida,
            saida: viewSaida,
            vasilhames,
            entradas,
            variant: "agendamento",
            agendamento: viewSaida ? findAgendamentoDisplayBySaida(agendamentos, viewSaida.id) : null,
            onClose: () => setViewSaida(null),
            onSaidaChange: (updated) => {
              if (!updated?.id) return;
              setViewSaida(updated);
              setSaidas(
                (prev) => prev.map(
                  (row) => row.id === updated.id ? { ...row, ...updated } : row
                )
              );
            }
          }
        ) : null
      ]
    }
  );
}
function SlotSection({ title, children, compact = false }) {
  return /* @__PURE__ */ jsxs("section", { children: [
    /* @__PURE__ */ jsx("p", { className: "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-2", children: title }),
    /* @__PURE__ */ jsx(
      "div",
      {
        className: compact ? "grid grid-cols-3 sm:grid-cols-4 gap-1.5" : "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2",
        children
      }
    )
  ] });
}
function TimeSlotButton({
  hora,
  bookings,
  onClick,
  availableLabel,
  carregadoLabel,
  encaixe = false,
  showViewSaida = false,
  onView,
  viewLabel,
  onEditTransporte,
  transporteLabel,
  onChecklist,
  checklistLabel,
  onConcluir,
  concluirLabel,
  saidasCountLabel,
  saidasById,
  awaitingInfoLabel,
  partialInfoLabel,
  compact = false
}) {
  const list = normalizeBookings(bookings);
  const summary = summarizeSlotBookings(list);
  const occupied = list.length > 0;
  const infoStatus = occupied ? slotStatusInformacoes(list, saidasById) : "none";
  const hasPendingInfo = infoStatus !== "none";
  const infoLabel = infoStatus === "parciais" ? partialInfoLabel || awaitingInfoLabel : infoStatus === "aguardando" ? awaitingInfoLabel : "";
  const carregado = isCarregado(list);
  const checklistValidado = isChecklistValidado(list);
  const interactive = typeof onClick === "function" && !occupied;
  const showEye = occupied && showViewSaida;
  const showTruck = occupied && Boolean(onEditTransporte);
  const showChecklistBtn = occupied && !carregado && Boolean(onChecklist);
  const showCheck = occupied && !carregado && checklistValidado && Boolean(onConcluir);
  const filled = hasTransporte(summary.first);
  const transportadora = String(summary.transportadora || "").trim();
  const motorista = String(summary.motorista || "").trim();
  const placa = String(summary.placa || "").trim();
  const cliente = summary.clientesLabel && summary.clientesLabel !== "\u2014" ? summary.clientesLabel : "";
  const destinos = [
    ...new Set(
      list.map((b) => {
        const saida = saidasById?.get?.(String(b?.saida_id));
        return String(saida?.destino || "").trim();
      }).filter(Boolean)
    )
  ];
  const destino = destinos.join(", ");
  const besideId = filled ? transportadora : "";
  const hasSideActions = showTruck || showEye || showCheck || showChecklistBtn;
  const minH = compact ? "min-h-[56px]" : "min-h-[72px]";
  const tone = carregado ? {
    shell: "border-sky-200 bg-sky-50",
    hover: interactive ? "hover:bg-sky-100/80" : "",
    icon: "text-sky-600",
    title: "text-sky-900",
    meta: "text-sky-800",
    metaMuted: "text-sky-700/80",
    badge: "text-sky-700",
    eye: "text-sky-700 hover:text-sky-900 hover:bg-sky-200/70"
  } : occupied && hasPendingInfo ? {
    shell: "border-amber-300 bg-amber-50",
    hover: interactive ? "hover:bg-amber-100/80" : "",
    icon: "text-amber-600",
    title: "text-amber-900",
    meta: "text-amber-900",
    metaMuted: "text-amber-800/80",
    badge: "text-amber-800",
    eye: "text-amber-700 hover:text-amber-900 hover:bg-amber-200/70"
  } : occupied ? {
    shell: "border-red-200 bg-red-50",
    hover: interactive ? "hover:bg-red-100/80" : "",
    icon: "text-red-600",
    title: "text-red-800",
    meta: "text-red-800",
    metaMuted: "text-red-700/80",
    badge: "text-red-700/80",
    eye: "text-red-700 hover:text-red-900 hover:bg-red-200/70"
  } : {
    shell: encaixe ? "border-dashed border-emerald-300 bg-emerald-50/70" : "border-emerald-200 bg-emerald-50",
    hover: interactive ? "hover:bg-emerald-100/80" : "",
    icon: "text-emerald-700",
    title: "text-emerald-900",
    meta: "text-emerald-700",
    metaMuted: "text-emerald-700",
    badge: "text-emerald-700",
    eye: ""
  };
  return /* @__PURE__ */ jsxs(
    "div",
    {
      className: `flex ${minH} rounded-xl border transition-all ${tone.shell} ${tone.hover}`,
      children: [
        /* @__PURE__ */ jsxs(
          "button",
          {
            type: "button",
            onClick: interactive ? onClick : void 0,
            disabled: !interactive,
            className: `min-w-0 flex-1 self-stretch text-left px-3 ${compact ? "py-2" : "py-2.5"} rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${interactive ? "" : "cursor-default"}`,
            children: [
              /* @__PURE__ */ jsxs("span", { className: "flex items-start gap-1.5", children: [
                carregado ? /* @__PURE__ */ jsx(CheckCircle2, { className: `mt-0.5 w-3.5 h-3.5 shrink-0 ${tone.icon}` }) : /* @__PURE__ */ jsx(Clock, { className: `mt-0.5 w-3.5 h-3.5 shrink-0 ${tone.icon}` }),
                /* @__PURE__ */ jsx("span", { className: `shrink-0 text-sm font-semibold tabular-nums ${tone.title}`, children: hora }),
                occupied && (cliente || destino) ? /* @__PURE__ */ jsxs("span", { className: "ml-auto min-w-0 text-right", children: [
                  cliente ? /* @__PURE__ */ jsx(
                    "span",
                    {
                      className: `block truncate text-xs font-semibold ${tone.meta}`,
                      title: cliente,
                      children: cliente
                    }
                  ) : null,
                  destino ? /* @__PURE__ */ jsx(
                    "span",
                    {
                      className: `mt-0.5 block truncate text-[11px] font-medium leading-snug ${tone.metaMuted}`,
                      title: destino,
                      children: destino
                    }
                  ) : null
                ] }) : null
              ] }),
              occupied ? /* @__PURE__ */ jsxs("span", { className: "mt-1.5 block space-y-0.5", children: [
                infoLabel ? /* @__PURE__ */ jsx(
                  "span",
                  {
                    className: "block break-words text-[11px] font-semibold leading-snug text-amber-800 not-italic",
                    title: infoLabel,
                    children: infoLabel
                  }
                ) : null,
                carregado ? /* @__PURE__ */ jsxs(
                  "span",
                  {
                    className: `inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide ${tone.badge}`,
                    children: [
                      /* @__PURE__ */ jsx(CheckCircle2, { className: "w-3 h-3" }),
                      carregadoLabel || "Carregado"
                    ]
                  }
                ) : null,
                summary.count > 1 ? /* @__PURE__ */ jsx(
                  "span",
                  {
                    className: `block text-[10px] font-semibold uppercase tracking-wide ${tone.badge}`,
                    children: saidasCountLabel?.(summary.count) || `${summary.count} sa\xEDdas`
                  }
                ) : null,
                /* @__PURE__ */ jsxs("span", { className: "flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5", children: [
                  /* @__PURE__ */ jsx("span", { className: `shrink-0 text-xs font-semibold ${tone.meta}`, children: summary.codesLabel }),
                  besideId ? /* @__PURE__ */ jsx("span", { className: `min-w-0 max-w-full break-words text-[13px] font-medium ${tone.metaMuted}`, children: besideId }) : null
                ] }),
                filled && (motorista || placa) ? /* @__PURE__ */ jsxs("span", { className: `flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[13px] font-medium ${tone.meta}`, children: [
                  motorista ? /* @__PURE__ */ jsx("span", { className: "max-w-full shrink-0 break-words", children: motorista }) : null,
                  placa ? /* @__PURE__ */ jsx("span", { className: "shrink-0 whitespace-nowrap", children: placa }) : null
                ] }) : null
              ] }) : /* @__PURE__ */ jsx("span", { className: `mt-1.5 block text-xs font-medium ${tone.meta}`, children: availableLabel })
            ]
          }
        ),
        hasSideActions ? /* @__PURE__ */ jsxs("div", { className: "flex shrink-0 flex-col items-end gap-0.5 self-start py-1.5 pr-1.5", children: [
          showTruck ? /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-0.5", children: [
            filled ? /* @__PURE__ */ jsx(
              "span",
              {
                className: "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-600",
                title: "Transportadora informada",
                "aria-label": "Transportadora informada",
                children: /* @__PURE__ */ jsx(Check, { className: "h-2.5 w-2.5", strokeWidth: 3 })
              }
            ) : null,
            /* @__PURE__ */ jsx(
              Button,
              {
                type: "button",
                variant: "ghost",
                size: "icon",
                className: `h-7 w-7 ${carregado ? tone.eye : hasPendingInfo ? filled ? "text-amber-800 hover:text-amber-950 hover:bg-amber-200/70" : "text-amber-600 hover:text-amber-800 hover:bg-amber-200/70" : filled ? "text-red-800 hover:text-red-950 hover:bg-red-200/70" : "text-red-600 hover:text-red-800 hover:bg-red-200/70"}`,
                title: transporteLabel,
                "aria-label": transporteLabel,
                onClick: (e) => {
                  e.stopPropagation();
                  onEditTransporte?.(list);
                },
                children: /* @__PURE__ */ jsx(Truck, { className: "w-4 h-4" })
              }
            )
          ] }) : null,
          showChecklistBtn ? /* @__PURE__ */ jsx(
            Button,
            {
              type: "button",
              variant: "ghost",
              size: "icon",
              className: `h-7 w-7 ${checklistValidado ? "text-emerald-700 hover:text-emerald-900 hover:bg-emerald-200/70" : "text-amber-700 hover:text-amber-900 hover:bg-amber-200/70"}`,
              title: checklistLabel,
              "aria-label": checklistLabel,
              onClick: (e) => {
                e.stopPropagation();
                onChecklist?.(list);
              },
              children: /* @__PURE__ */ jsx(ClipboardList, { className: "w-4 h-4" })
            }
          ) : null,
          showCheck ? /* @__PURE__ */ jsx(
            Button,
            {
              type: "button",
              variant: "ghost",
              size: "icon",
              className: "h-7 w-7 text-emerald-700 hover:text-emerald-900 hover:bg-emerald-200/70",
              title: concluirLabel,
              "aria-label": concluirLabel,
              onClick: (e) => {
                e.stopPropagation();
                onConcluir?.(list);
              },
              children: /* @__PURE__ */ jsx(CheckCircle2, { className: "w-4 h-4" })
            }
          ) : null,
          showEye ? /* @__PURE__ */ jsx(
            Button,
            {
              type: "button",
              variant: "ghost",
              size: "icon",
              className: `h-7 w-7 ${tone.eye}`,
              title: viewLabel,
              "aria-label": viewLabel,
              onClick: (e) => {
                e.stopPropagation();
                onView?.(list);
              },
              children: /* @__PURE__ */ jsx(Eye, { className: "w-4 h-4" })
            }
          ) : null
        ] }) : null
      ]
    }
  );
}
function LegendDot({ className, label }) {
  return /* @__PURE__ */ jsxs("span", { className: "inline-flex items-center gap-1.5 text-muted-foreground", children: [
    /* @__PURE__ */ jsx("span", { className: `h-2 w-2 rounded-full ${className}` }),
    label
  ] });
}
export {
  AgendamentosGrade as default
};
