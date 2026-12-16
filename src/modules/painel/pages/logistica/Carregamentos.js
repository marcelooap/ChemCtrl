import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Eye, Search, Undo2, X } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { RowActionButton } from '@shared/components/ui/RowActionButton';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import DateInputBr from '@shared/components/ui/DateInputBr';
import { useToast } from '@shared/components/ui/use-toast';
import { ServerPaginationBar } from '@shared/components/ServerPaginationBar';
import { DEFAULT_PAGE_SIZE, LIST_PROJECTIONS } from '@shared/lib/pagination';
import { useDebouncedValue } from '@shared/hooks/useDebouncedValue';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { isAdminUser } from '@industrializacao/lib/permissions';
import { entities } from '@transbordo/services/entities';
import { Dialog, DialogContent, DialogHeader, DialogTitle, } from '@shared/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from '@shared/components/ui/alert-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from '@shared/components/ui/select';
import SaidaViewDialog from '@transbordo/components/saida/SaidaViewDialog';
import AgendamentoConcluirCarregamentoModal from '@painel/components/comercial/AgendamentoConcluirCarregamentoModal';
import AgendamentoJustificativaAtrasoModal from '@painel/components/comercial/AgendamentoJustificativaAtrasoModal';
import PontualidadeStatsCard, { computePontualidadeStats, } from '@painel/components/logistica/PontualidadeStatsCard';
import AtrasoResponsavelStatsCard, { computeAtrasoResponsavelStats, } from '@painel/components/logistica/AtrasoResponsavelStatsCard';
import { ENCAIXE_HORARIO, atualizarDadosCarregamento, formatDateBR, getStatusPontualidade, groupCarregamentosConcluidos, listAgendamentosConcluidos, getAgendamentoChecklistRespostas, normalizeBookings, reverterCarregamento, } from '@painel/lib/agendamentosCarregamento';
import { checklistItemsFromBooking } from '@painel/lib/carregamentoChecklistConfig';
import { usePainelRealtimeReload } from '@painel/hooks/usePainelRealtimeReload';
import { PAINEL_RT } from '@painel/lib/realtimeSources';
import { resolveVasilhameDaSaida } from '@transbordo/lib/vasilhameSaidaLink';
/** Destinos distintos das saídas do carregamento. */
function destinosLabelFromSaidas(saidas = []) {
    const names = [
        ...new Set((saidas || [])
            .map((saida) => String(saida?.destino || '').trim())
            .filter(Boolean)),
    ];
    if (names.length === 0)
        return '—';
    return names.join(' · ');
}
/** Tokens de busca do tanque (nº placa / nº barril) a partir dos itens das saídas. */
function tankSearchTokens(saidasResolvidas = [], vasilhames = []) {
    const tokens = [];
    for (const saida of saidasResolvidas || []) {
        for (const item of saida?.itens || []) {
            const vasilhame = resolveVasilhameDaSaida(item, vasilhames, {
                preferPatio: false,
            });
            // Cadastro vivo prevalece — busca encontra o nº corrigido no vasilhame.
            const placa = String(vasilhame?.placa || vasilhame?.container_number || item?.vasilhame_placa || '').trim();
            const barril = String(vasilhame?.barril ?? vasilhame?.barril_number ?? item?.vasilhame_barril ?? '').trim();
            if (placa && placa !== '—' && placa !== '-')
                tokens.push(placa);
            if (barril && barril !== '—' && barril !== '-')
                tokens.push(barril);
        }
    }
    return tokens;
}
/** Mês (YYYY-MM) da data efetiva do carregamento. */
const rowMonthKey = (row) => String(row?.data_carregamento || row?.data || '').slice(0, 7);
const currentMonthKey = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};
/** Janela padrão no servidor (35 dias) quando o usuário não aplica filtro de data. */
function defaultConcluidosRange() {
    const to = new Date();
    const from = new Date();
    from.setDate(from.getDate() - 35);
    const iso = (d) => d.toISOString().slice(0, 10);
    return { from: iso(from), to: iso(to) };
}
export default function LogisticaCarregamentos() {
    const { t, i18n } = useTranslation();
    const { toast } = useToast();
    const { user } = useInternalAuth();
    const [searchParams] = useSearchParams();
    const canEditCarregamento = isAdminUser(user);
    const [loading, setLoading] = useState(true);
    const [rows, setRows] = useState([]);
    const [saidas, setSaidas] = useState([]);
    const [vasilhames, setVasilhames] = useState([]);
    const [entradas, setEntradas] = useState([]);
    const [search, setSearch] = useState(() => {
        const fromQuery = searchParams.get('q') ||
            searchParams.get('saida') ||
            searchParams.get('codigo') ||
            '';
        return String(fromQuery).trim();
    });
    const debouncedSearch = useDebouncedValue(search, 300);
    const [page, setPage] = useState(1);
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [appliedDateFrom, setAppliedDateFrom] = useState('');
    const [appliedDateTo, setAppliedDateTo] = useState('');
    const [viewSaida, setViewSaida] = useState(null);
    const [viewAgendamento, setViewAgendamento] = useState(null);
    const [viewChecklistItems, setViewChecklistItems] = useState([]);
    const [viewPicker, setViewPicker] = useState(null);
    const [revertTarget, setRevertTarget] = useState(null);
    const [reverting, setReverting] = useState(false);
    const [statsMonth, setStatsMonth] = useState(currentMonthKey);
    const [editBookings, setEditBookings] = useState(null);
    const [editJustificativaState, setEditJustificativaState] = useState(null);
    useEffect(() => {
        const fromQuery = searchParams.get('q') ||
            searchParams.get('saida') ||
            searchParams.get('codigo') ||
            '';
        const next = String(fromQuery).trim();
        if (!next)
            return;
        setSearch(next);
    }, [searchParams]);
    const saidasById = useMemo(() => {
        const map = new Map();
        for (const s of saidas || []) {
            if (s?.id)
                map.set(String(s.id), s);
        }
        return map;
    }, [saidas]);
    const loadData = useCallback(async ({ silent = false } = {}) => {
        if (!silent)
            setLoading(true);
        try {
            const range = appliedDateFrom || appliedDateTo
                ? { from: appliedDateFrom || undefined, to: appliedDateTo || undefined }
                : defaultConcluidosRange();
            const concluidos = await listAgendamentosConcluidos({
                ...range,
                select: LIST_PROJECTIONS.t_agendamentos_carregamento,
            });
            const grouped = groupCarregamentosConcluidos(concluidos || []);
            const saidaIds = [
                ...new Set((concluidos || [])
                    .map((a) => a?.saida_id)
                    .filter(Boolean)
                    .map(String)),
            ];
            const saidasList = saidaIds.length > 0
                ? await entities.saidas.getByIds(saidaIds, {
                    select: LIST_PROJECTIONS.t_saidas,
                })
                : [];
            setRows(grouped);
            setSaidas(saidasList || []);
            // Carrega vasilhames em segundo plano para não disputar I/O do banco no carregamento inicial.
            entities.vasilhames
                .list('-created_date')
                .then((vasList) => setVasilhames(vasList || []))
                .catch(() => { });
        }
        catch (err) {
            console.error('[LogisticaCarregamentos] loadData:', err);
            toast({
                title: t('painel.logistica.carregamentos.loadErrorTitle'),
                description: err?.message || t('painel.logistica.carregamentos.loadErrorDescription'),
                variant: 'destructive',
            });
            setRows([]);
        }
        finally {
            if (!silent)
                setLoading(false);
        }
    }, [t, toast, appliedDateFrom, appliedDateTo]);
    useEffect(() => {
        loadData();
    }, [loadData]);
    // Carrega estoque (entradas) sob demanda apenas ao abrir o diálogo de visualização da saída.
    useEffect(() => {
        if (!viewSaida || entradas.length > 0)
            return undefined;
        let cancelled = false;
        entities.estoque
            .list(null, { skipTankHydration: true })
            .then((rowsEst) => {
            if (!cancelled)
                setEntradas(rowsEst || []);
        })
            .catch(() => { });
        return () => {
            cancelled = true;
        };
    }, [viewSaida, entradas.length]);
    // Carrega checklist_respostas sob demanda ao abrir os detalhes de um carregamento.
    useEffect(() => {
        if (!viewAgendamento?.id || !viewSaida?.id)
            return undefined;
        if (viewAgendamento.checklist_respostas != null)
            return undefined;
        let cancelled = false;
        getAgendamentoChecklistRespostas(viewAgendamento.id)
            .then((checklistRespostas) => {
            if (cancelled || checklistRespostas == null)
                return;
            const enriched = { ...viewAgendamento, checklist_respostas: checklistRespostas };
            setViewChecklistItems(checklistItemsFromBooking(enriched, viewSaida.id, { vasilhames }));
        })
            .catch(() => { });
        return () => {
            cancelled = true;
        };
    }, [viewAgendamento, viewSaida, vasilhames]);
    usePainelRealtimeReload({
        tables: PAINEL_RT.carregamentos.tables,
        entities: PAINEL_RT.carregamentos.entities,
        onReload: loadData,
    });
    const displayRows = useMemo(() => {
        return rows.map((row) => {
            const saidasGrupo = normalizeBookings(row.bookings)
                .map((b) => saidasById.get(String(b.saida_id)))
                .filter(Boolean);
            return {
                ...row,
                destinosLabel: destinosLabelFromSaidas(saidasGrupo),
                saidasResolvidas: saidasGrupo,
            };
        });
    }, [rows, saidasById]);
    const filteredRows = useMemo(() => {
        const q = debouncedSearch.trim().toLowerCase();
        const from = String(appliedDateFrom || '').slice(0, 10);
        const to = String(appliedDateTo || '').slice(0, 10);
        return displayRows.filter((row) => {
            const carregamentoDate = String(row.data_carregamento || row.data || '').slice(0, 10);
            if (from && (!carregamentoDate || carregamentoDate < from))
                return false;
            if (to && (!carregamentoDate || carregamentoDate > to))
                return false;
            if (!q)
                return true;
            const hay = [
                row.codesLabel,
                row.clientesLabel,
                row.destinosLabel,
                row.transportadora,
                row.motorista,
                row.placa,
                row.operador_nome,
                row.horario,
                row.hora_carregamento,
                formatDateBR(row.data),
                formatDateBR(row.data_carregamento),
                ...tankSearchTokens(row.saidasResolvidas, vasilhames),
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
            return hay.includes(q);
        });
    }, [displayRows, debouncedSearch, appliedDateFrom, appliedDateTo, vasilhames]);
    useEffect(() => {
        setPage(1);
    }, [debouncedSearch, appliedDateFrom, appliedDateTo]);
    const pagedRows = useMemo(() => {
        const start = (page - 1) * DEFAULT_PAGE_SIZE;
        return filteredRows.slice(start, start + DEFAULT_PAGE_SIZE);
    }, [filteredRows, page]);
    const hasDateDraft = Boolean(dateFrom || dateTo);
    const hasDateFilter = Boolean(appliedDateFrom || appliedDateTo);
    const applyDateFilter = () => {
        setAppliedDateFrom(String(dateFrom || '').slice(0, 10));
        setAppliedDateTo(String(dateTo || '').slice(0, 10));
    };
    const clearDateFilter = () => {
        setDateFrom('');
        setDateTo('');
        setAppliedDateFrom('');
        setAppliedDateTo('');
    };
    // Meses disponíveis para o filtro do contador (sempre inclui o mês atual).
    const statsMonthOptions = useMemo(() => {
        const months = new Set([currentMonthKey()]);
        for (const row of rows) {
            const key = rowMonthKey(row);
            if (/^\d{4}-\d{2}$/.test(key))
                months.add(key);
        }
        return [...months].sort((a, b) => b.localeCompare(a));
    }, [rows]);
    const statsMonthLabel = useCallback((key) => {
        const [y, m] = key.split('-').map(Number);
        if (!y || !m)
            return key;
        const label = new Intl.DateTimeFormat(i18n.language, {
            month: 'long',
            year: 'numeric',
        }).format(new Date(y, m - 1, 1));
        return label.charAt(0).toUpperCase() + label.slice(1);
    }, [i18n.language]);
    // Pontualidade e responsáveis dos atrasos no mês selecionado.
    const monthRows = useMemo(() => rows.filter((row) => rowMonthKey(row) === statsMonth), [rows, statsMonth]);
    const pontualidadeStats = useMemo(() => computePontualidadeStats(monthRows), [monthRows]);
    const atrasoResponsavelStats = useMemo(() => computeAtrasoResponsavelStats(monthRows), [monthRows]);
    const resolveSaida = (booking) => saidasById.get(String(booking?.saida_id));
    const openView = (row) => {
        const list = normalizeBookings(row?.bookings);
        if (list.length === 0)
            return;
        if (list.length === 1) {
            const booking = list[0];
            const saida = resolveSaida(booking);
            if (!saida) {
                toast({
                    title: t('painel.logistica.carregamentos.viewSaidaMissingTitle'),
                    description: t('painel.logistica.carregamentos.viewSaidaMissing'),
                    variant: 'destructive',
                });
                return;
            }
            setViewChecklistItems(checklistItemsFromBooking(booking, saida.id, { vasilhames }));
            setViewAgendamento(booking);
            setViewSaida(saida);
            return;
        }
        setViewPicker(list);
    };
    const resolveEditBookings = useCallback((booking) => {
        if (!booking?.id)
            return normalizeBookings(booking);
        const group = rows.find((row) => normalizeBookings(row.bookings).some((b) => String(b.id) === String(booking.id)));
        return normalizeBookings(group?.bookings || booking);
    }, [rows]);
    const applyEditPatchToState = useCallback((bookings, patch) => {
        const ids = new Set(normalizeBookings(bookings)
            .map((b) => String(b.id))
            .filter(Boolean));
        if (ids.size === 0)
            return;
        setViewAgendamento((prev) => prev && ids.has(String(prev.id)) ? { ...prev, ...patch } : prev);
        setRows((prev) => prev.map((row) => {
            const list = normalizeBookings(row.bookings);
            if (!list.some((b) => ids.has(String(b.id))))
                return row;
            const nextBookings = list.map((b) => ids.has(String(b.id)) ? { ...b, ...patch } : b);
            const first = nextBookings[0] || row;
            const dataCarregamento = (first.data_carregamento && String(first.data_carregamento).slice(0, 10)) ||
                row.data_carregamento;
            return {
                ...row,
                bookings: nextBookings,
                hora_carregamento: first.hora_carregamento,
                data_carregamento: dataCarregamento,
                operador_nome: first.operador_conclusao_nome || first.usuario_nome || row.operador_nome,
                pontualidade: getStatusPontualidade(first.horario || row.horario, first.hora_carregamento, {
                    dataAgendada: String(first.data || row.data || '').slice(0, 10),
                    dataCarregamento,
                }),
            };
        }));
    }, []);
    const handleEditCarregamento = useCallback((booking) => {
        if (!canEditCarregamento)
            return;
        const list = resolveEditBookings(booking);
        if (list.length === 0)
            return;
        setEditJustificativaState(null);
        setEditBookings(list);
    }, [canEditCarregamento, resolveEditBookings]);
    const handleSaveEditCarregamento = async ({ horaCarregamento, dataCarregamento, justificativa, operador, }) => {
        const list = normalizeBookings(editJustificativaState?.bookings || editBookings);
        if (list.length === 0)
            return;
        const patch = await atualizarDadosCarregamento({
            bookings: list,
            horaCarregamento,
            dataCarregamento,
            justificativa,
            operador: operador || editJustificativaState?.operador || null,
            user,
            t,
        });
        applyEditPatchToState(list, patch);
        setEditJustificativaState(null);
        setEditBookings(null);
        toast({ title: t('painel.logistica.carregamentos.editSuccess') });
        await loadData({ silent: true });
    };
    const handleEditNeedsJustificativa = ({ horaCarregamento, dataCarregamento, operador, }) => {
        const list = normalizeBookings(editBookings);
        if (list.length === 0)
            return;
        const first = list[0];
        setEditJustificativaState({
            bookings: list,
            horaCarregamento,
            dataCarregamento,
            operador,
            justificativa: {
                responsavel: first?.justificativa_atraso_responsavel || '',
                motivo: first?.justificativa_atraso_motivo || '',
            },
        });
    };
    const handleRevert = async () => {
        const row = revertTarget;
        if (!row)
            return;
        setReverting(true);
        try {
            await reverterCarregamento({ bookings: row.bookings });
            setRevertTarget(null);
            await loadData({ silent: true });
            toast({ title: t('painel.logistica.carregamentos.revertSuccess') });
        }
        catch (err) {
            console.error('[LogisticaCarregamentos] revert:', err);
            toast({
                title: t('painel.logistica.carregamentos.revertErrorTitle'),
                description: err?.message || t('painel.logistica.carregamentos.revertErrorDescription'),
                variant: 'destructive',
            });
        }
        finally {
            setReverting(false);
        }
    };
    const horarioLabel = (horario) => horario === ENCAIXE_HORARIO
        ? t('painel.comercial.agendamentos.encaixe')
        : horario || '—';
    if (loading) {
        return (_jsx("div", { className: "flex h-full min-h-0 items-center justify-center", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" }) }));
    }
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden gap-4", children: [_jsxs("div", { className: "shrink-0 flex flex-wrap items-start justify-between gap-3", children: [_jsxs("div", { className: "min-w-0", children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: t('painel.logistica.sections.carregamentos.title') }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: t('painel.logistica.sections.carregamentos.subtitle') })] }), _jsxs("div", { className: "flex flex-wrap items-stretch justify-end gap-3", children: [_jsx(PontualidadeStatsCard, { className: "h-full", stats: pontualidadeStats, title: t('painel.logistica.carregamentos.stats.title'), action: _jsxs(Select, { value: statsMonth, onValueChange: setStatsMonth, children: [_jsx(SelectTrigger, { className: "h-7 w-[160px] text-xs", "aria-label": t('painel.logistica.carregamentos.stats.monthFilter'), children: _jsx(SelectValue, {}) }), _jsx(SelectContent, { children: statsMonthOptions.map((key) => (_jsx(SelectItem, { value: key, className: "text-xs", children: statsMonthLabel(key) }, key))) })] }) }), _jsx(AtrasoResponsavelStatsCard, { className: "h-full", stats: atrasoResponsavelStats, title: t('painel.logistica.carregamentos.stats.atrasoTitle') })] })] }), _jsxs("div", { className: "flex-1 min-h-0 bg-card rounded-xl border border-border shadow-sm overflow-hidden flex flex-col", children: [_jsxs("div", { className: "shrink-0 px-5 py-3 border-b border-border flex flex-col items-start gap-2", children: [_jsxs("div", { className: "min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5", children: [_jsx("h2", { className: "text-sm font-semibold text-foreground", children: t('painel.logistica.carregamentos.tableTitle') }), _jsx("span", { className: "text-xs text-muted-foreground", children: t('painel.logistica.carregamentos.tableCount', {
                                            count: filteredRows.length,
                                        }) })] }), _jsxs("div", { className: "flex flex-wrap items-end justify-start gap-2 w-full", children: [_jsxs("div", { className: "relative w-full sm:w-[28rem] min-w-0", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { value: search, onChange: (e) => setSearch(e.target.value), placeholder: t('painel.logistica.carregamentos.searchPlaceholder'), className: "pl-9 h-9", title: t('painel.logistica.carregamentos.searchPlaceholder') })] }), _jsxs("div", { className: "flex flex-wrap items-end gap-2 ml-2", children: [_jsxs("div", { className: "space-y-1", children: [_jsx(Label, { htmlFor: "carreg-date-from", className: "text-[11px] text-muted-foreground", children: t('painel.logistica.carregamentos.dateFrom') }), _jsx(DateInputBr, { value: dateFrom, onChange: setDateFrom, className: "w-[160px]" })] }), _jsxs("div", { className: "space-y-1", children: [_jsx(Label, { htmlFor: "carreg-date-to", className: "text-[11px] text-muted-foreground", children: t('painel.logistica.carregamentos.dateTo') }), _jsx(DateInputBr, { value: dateTo, onChange: setDateTo, className: "w-[160px]" })] }), _jsx(Button, { type: "button", size: "sm", className: "h-9", onClick: applyDateFilter, disabled: !hasDateDraft, children: t('painel.logistica.carregamentos.filterButton') }), hasDateFilter || hasDateDraft ? (_jsx(Button, { type: "button", variant: "ghost", size: "sm", className: "h-9 px-2 text-muted-foreground", onClick: clearDateFilter, title: t('painel.logistica.carregamentos.clearDates'), children: _jsx(X, { className: "h-4 w-4" }) })) : null] })] })] }), _jsx("div", { className: "overflow-auto flex-1 min-h-0", children: _jsxs("table", { className: "w-full text-sm table-auto", children: [_jsx("thead", { children: _jsxs("tr", { className: "border-b border-border bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground sticky top-0 z-10", children: [_jsx("th", { className: "px-2.5 py-2.5 font-semibold whitespace-nowrap", children: t('painel.logistica.carregamentos.columns.saida') }), _jsx("th", { className: "px-2.5 py-2.5 font-semibold whitespace-nowrap", children: t('painel.logistica.carregamentos.columns.cliente') }), _jsx("th", { className: "px-2.5 py-2.5 font-semibold whitespace-nowrap", children: t('painel.logistica.carregamentos.columns.destino') }), _jsx("th", { className: "px-2.5 py-2.5 font-semibold whitespace-nowrap text-center", children: t('painel.logistica.carregamentos.columns.transportadora') }), _jsx("th", { className: "px-2.5 py-2.5 font-semibold whitespace-nowrap text-center", children: t('painel.logistica.carregamentos.columns.motorista') }), _jsx("th", { className: "px-2.5 py-2.5 font-semibold whitespace-nowrap", children: t('painel.logistica.carregamentos.columns.placa') }), _jsx("th", { className: "px-2.5 py-2.5 font-semibold whitespace-nowrap text-center", children: t('painel.logistica.carregamentos.columns.horarioAgendado') }), _jsx("th", { className: "px-2.5 py-2.5 font-semibold whitespace-nowrap text-center", children: t('painel.logistica.carregamentos.columns.horarioCarregamento') }), _jsx("th", { className: "px-2.5 py-2.5 font-semibold whitespace-nowrap text-center", children: t('painel.logistica.carregamentos.columns.status') }), _jsx("th", { className: "px-2.5 py-2.5 font-semibold whitespace-nowrap text-center", children: t('painel.logistica.carregamentos.columns.operador') }), _jsx("th", { className: "px-2.5 py-2.5 font-semibold whitespace-nowrap text-right", children: t('painel.logistica.carregamentos.columns.acoes') })] }) }), _jsx("tbody", { children: pagedRows.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 11, className: "px-2.5 py-12 text-center text-sm text-muted-foreground", children: t('painel.logistica.carregamentos.empty') }) })) : (pagedRows.map((row) => (_jsxs("tr", { className: "border-b border-border last:border-0 hover:bg-muted/30 transition-colors", children: [_jsx("td", { className: "px-2.5 py-2.5 font-medium text-primary whitespace-nowrap", children: row.codesLabel }), _jsx("td", { className: "px-2.5 py-2.5 text-foreground whitespace-nowrap", children: row.clientesLabel }), _jsx("td", { className: "px-2.5 py-2.5 text-muted-foreground whitespace-nowrap", children: row.destinosLabel }), _jsx("td", { className: "px-2.5 py-2.5 text-foreground whitespace-nowrap text-center", children: row.transportadora || '—' }), _jsx("td", { className: "px-2.5 py-2.5 text-foreground whitespace-nowrap text-center", children: row.motorista || '—' }), _jsx("td", { className: "px-2.5 py-2.5 font-mono text-foreground whitespace-nowrap", children: row.placa || '—' }), _jsxs("td", { className: "px-2.5 py-2.5 text-muted-foreground whitespace-nowrap text-center", children: [_jsx("span", { className: "block tabular-nums", children: horarioLabel(row.horario) }), _jsx("span", { className: "block text-[11px]", children: formatDateBR(row.data) })] }), _jsxs("td", { className: "px-2.5 py-2.5 tabular-nums text-foreground whitespace-nowrap text-center", children: [_jsx("span", { className: "block", children: row.hora_carregamento || '—' }), row.data_carregamento ? (_jsx("span", { className: "block text-[11px] text-muted-foreground", children: formatDateBR(row.data_carregamento) })) : null] }), _jsx("td", { className: "px-2.5 py-2.5 whitespace-nowrap text-center", children: _jsx(PontualidadeBadge, { status: row.pontualidade, t: t }) }), _jsx("td", { className: "px-2.5 py-2.5 text-foreground whitespace-nowrap text-center", children: row.operador_nome || '—' }), _jsx("td", { className: "px-2.5 py-2.5 text-right", children: _jsxs("div", { className: "inline-flex items-center justify-end gap-1", children: [_jsx(RowActionButton, { title: t('painel.logistica.carregamentos.view'), onClick: () => openView(row), children: _jsx(Eye, {}) }), _jsx(RowActionButton, { title: t('painel.logistica.carregamentos.revert'), onClick: () => setRevertTarget(row), children: _jsx(Undo2, {}) })] }) })] }, row.id)))) })] }) }), _jsx(ServerPaginationBar, { page: page, pageSize: DEFAULT_PAGE_SIZE, total: filteredRows.length, onPageChange: setPage, disabled: loading, className: "px-2" })] }), _jsx(Dialog, { open: !!viewPicker, onOpenChange: (v) => !v && setViewPicker(null), children: _jsxs(DialogContent, { className: "sm:max-w-md", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: t('painel.logistica.carregamentos.viewSaidaPickTitle') }) }), _jsx("div", { className: "space-y-1", children: normalizeBookings(viewPicker).map((row) => (_jsxs("button", { type: "button", className: "w-full rounded-lg border border-border px-3 py-2 text-left text-sm hover:bg-muted/40", onClick: () => {
                                    const saida = resolveSaida(row);
                                    setViewPicker(null);
                                    if (!saida) {
                                        toast({
                                            title: t('painel.logistica.carregamentos.viewSaidaMissingTitle'),
                                            description: t('painel.logistica.carregamentos.viewSaidaMissing'),
                                            variant: 'destructive',
                                        });
                                        return;
                                    }
                                    setViewChecklistItems(checklistItemsFromBooking(row, saida.id, { vasilhames }));
                                    setViewAgendamento(row);
                                    setViewSaida(saida);
                                }, children: [_jsx("span", { className: "font-medium text-primary", children: row.saida_codigo || '—' }), _jsx("span", { className: "ml-2 text-muted-foreground", children: row.cliente_nome || '—' })] }, row.id))) })] }) }), _jsx(AlertDialog, { open: !!revertTarget, onOpenChange: (open) => {
                    if (!open && !reverting)
                        setRevertTarget(null);
                }, children: _jsxs(AlertDialogContent, { children: [_jsxs(AlertDialogHeader, { children: [_jsx(AlertDialogTitle, { children: t('painel.logistica.carregamentos.revertConfirmTitle') }), _jsx(AlertDialogDescription, { children: t('painel.logistica.carregamentos.revertConfirmDescription', {
                                        saida: revertTarget?.codesLabel || '—',
                                    }) })] }), _jsxs(AlertDialogFooter, { children: [_jsx(AlertDialogCancel, { disabled: reverting, children: t('buttons.cancel') }), _jsx(AlertDialogAction, { disabled: reverting, onClick: (e) => {
                                        e.preventDefault();
                                        handleRevert();
                                    }, children: reverting
                                        ? t('painel.logistica.carregamentos.reverting')
                                        : t('painel.logistica.carregamentos.revertConfirm') })] })] }) }), _jsx(SaidaViewDialog, { open: !!viewSaida, saida: viewSaida, vasilhames: vasilhames, entradas: entradas, variant: "agendamento", checklistItems: viewChecklistItems, showPrintEtiqueta: false, showRelatorioSaida: false, agendamento: viewAgendamento, canEditCarregamento: canEditCarregamento, onEditCarregamento: handleEditCarregamento, onClose: () => {
                    setViewSaida(null);
                    setViewAgendamento(null);
                    setViewChecklistItems([]);
                }, onSaidaChange: (updated) => {
                    if (!updated?.id)
                        return;
                    setViewSaida(updated);
                    setSaidas((prev) => prev.map((row) => row.id === updated.id ? { ...row, ...updated } : row));
                } }), canEditCarregamento ? (_jsxs(_Fragment, { children: [_jsx(AgendamentoConcluirCarregamentoModal, { open: !!editBookings, bookings: editBookings, mode: "edit", onClose: () => setEditBookings(null), onConfirm: handleSaveEditCarregamento, onNeedsJustificativa: handleEditNeedsJustificativa }), _jsx(AgendamentoJustificativaAtrasoModal, { open: !!editJustificativaState, bookings: editJustificativaState?.bookings, pendingPayload: editJustificativaState, mode: "edit", onClose: () => setEditJustificativaState(null), onConfirm: handleSaveEditCarregamento })] })) : null] }));
}
function PontualidadeBadge({ status, t }) {
    const dentro = status === 'dentro';
    return (_jsx("span", { className: `inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${dentro
            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
            : 'border-red-200 bg-red-50 text-red-800'}`, children: dentro
            ? t('painel.logistica.carregamentos.status.dentro')
            : t('painel.logistica.carregamentos.status.fora') }));
}
