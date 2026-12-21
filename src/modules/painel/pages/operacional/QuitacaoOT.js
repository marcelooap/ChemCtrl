import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Eye, Printer, Search, X } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { RowActionButton } from '@shared/components/ui/RowActionButton';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import DateInputBr from '@shared/components/ui/DateInputBr';
import { useToast } from '@shared/components/ui/use-toast';
import { ServerPaginationBar } from '@shared/components/ServerPaginationBar';
import { DEFAULT_PAGE_SIZE } from '@shared/lib/pagination';
import { useDebouncedValue } from '@shared/hooks/useDebouncedValue';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from '@shared/components/ui/select';
import TransbordoViewDialog from '@transbordo/components/transbordo/TransbordoViewDialog';
import ProductionViewDialog from '@industrializacao/components/production/ProductionViewDialog';
import TransferViewDialog from '@industrializacao/components/transbordo/TransferViewDialog';
import { listProdutos } from '@transbordo/lib/cadastroProdutosCentral';
import { listTankas } from '@transbordo/lib/cadastroTankaCentral';
import { entities } from '@transbordo/services/entities';
import { base44 } from '@industrializacao/api/base44Client';
import { getLatestRecipeForProduct } from '@industrializacao/lib/recipeRevisions';
import { fmtDate, fmtDateTime } from '@/i18n/formatters';
import { formatDurationMinutes } from '@shared/lib/operationHours';
import { usePainelRealtimeReload } from '@painel/hooks/usePainelRealtimeReload';
import { PAINEL_RT } from '@painel/lib/realtimeSources';
import { OPERACAO, OPERACAO_BADGE_CLASS, OPERACAO_LABEL_KEY, ORIGEM_FLUXO, emptyQuitacaoOtTotals, formatVolumeQuitacao, getQuitacaoOtDetail, listQuitacaoOt, listQuitacaoOtClientes, loadQuitacaoOtResumo, } from '@painel/lib/quitacaoOt';
import { buildRelatorioUrl, RELATORIO_FROM, } from '@painel/lib/ordemTransbordoRelatorioNav';
import { quitacaoRelatorioDestinoFromFluxo } from '@painel/lib/ordemTransbordoRelatorioFromQuitacao';
const CLIENT_ALL = 'todos';
const OPERACAO_ALL = 'todos';
function parseOperacaoParam(value) {
    const v = String(value || '').trim().toLowerCase();
    if (v === OPERACAO.INDUSTRIALIZACAO ||
        v === OPERACAO.FILTRACAO ||
        v === OPERACAO.CONVENCIONAL) {
        return v;
    }
    return OPERACAO_ALL;
}
function readFiltersFromSearchParams(searchParams) {
    return {
        search: searchParams.get('q') || '',
        cliente: searchParams.get('cliente') || CLIENT_ALL,
        dateFrom: searchParams.get('dateFrom') || '',
        dateTo: searchParams.get('dateTo') || '',
        operacao: parseOperacaoParam(searchParams.get('operacao')),
        page: Math.max(1, Number(searchParams.get('page')) || 1),
    };
}
function buildQuitacaoSearchParams({ search, cliente, dateFrom, dateTo, operacao, page, }) {
    const next = new URLSearchParams();
    const q = String(search || '').trim();
    if (q)
        next.set('q', q);
    if (cliente && cliente !== CLIENT_ALL)
        next.set('cliente', cliente);
    if (dateFrom)
        next.set('dateFrom', dateFrom);
    if (dateTo)
        next.set('dateTo', dateTo);
    if (operacao && operacao !== OPERACAO_ALL)
        next.set('operacao', operacao);
    if (page > 1)
        next.set('page', String(page));
    return next;
}
function QuitacaoOtTotalsCards({ totals }) {
    const { t } = useTranslation();
    const items = [
        {
            key: OPERACAO.INDUSTRIALIZACAO,
            value: totals?.[OPERACAO.INDUSTRIALIZACAO] || 0,
            valueClass: 'text-sky-700',
            cardClass: OPERACAO_BADGE_CLASS[OPERACAO.INDUSTRIALIZACAO],
            dotClass: 'bg-sky-500',
        },
        {
            key: OPERACAO.FILTRACAO,
            value: totals?.[OPERACAO.FILTRACAO] || 0,
            valueClass: 'text-violet-700',
            cardClass: OPERACAO_BADGE_CLASS[OPERACAO.FILTRACAO],
            dotClass: 'bg-violet-500',
        },
        {
            key: OPERACAO.CONVENCIONAL,
            value: totals?.[OPERACAO.CONVENCIONAL] || 0,
            valueClass: 'text-orange-700',
            cardClass: OPERACAO_BADGE_CLASS[OPERACAO.CONVENCIONAL],
            dotClass: 'bg-orange-500',
        },
    ];
    return (_jsx("div", { className: "flex flex-wrap items-stretch justify-end gap-2.5", children: items.map((item) => (_jsxs("div", { className: `rounded-xl border px-4 py-2.5 shadow-sm min-w-[148px] ${item.cardClass}`, children: [_jsxs("p", { className: "flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide opacity-80 mb-0.5", children: [_jsx("span", { className: `h-1.5 w-1.5 shrink-0 rounded-full ${item.dotClass}`, "aria-hidden": true }), t(OPERACAO_LABEL_KEY[item.key])] }), _jsx("p", { className: `text-lg font-semibold tabular-nums leading-tight ${item.valueClass}`, children: formatVolumeQuitacao(item.value) })] }, item.key))) }));
}
export default function QuitacaoOT() {
    const { t, i18n } = useTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const [searchParams, setSearchParams] = useSearchParams();
    const { toast } = useToast();
    const initialFilters = useMemo(() => readFiltersFromSearchParams(searchParams), 
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só hidrata na montagem
    []);
    const [loading, setLoading] = useState(true);
    const [rows, setRows] = useState([]);
    const [total, setTotal] = useState(0);
    const [totals, setTotals] = useState(() => emptyQuitacaoOtTotals());
    const [resumo, setResumo] = useState(null);
    const [resumoNonce, setResumoNonce] = useState(0);
    const [page, setPage] = useState(initialFilters.page);
    const loadSeqRef = useRef(0);
    const [search, setSearch] = useState(initialFilters.search);
    const debouncedSearch = useDebouncedValue(search, 300);
    const [cliente, setCliente] = useState(initialFilters.cliente);
    const [clientOptions, setClientOptions] = useState([]);
    const [dateFrom, setDateFrom] = useState(initialFilters.dateFrom);
    const [dateTo, setDateTo] = useState(initialFilters.dateTo);
    const [operacao, setOperacao] = useState(initialFilters.operacao);
    const [viewLoading, setViewLoading] = useState(false);
    const [viewTransbordo, setViewTransbordo] = useState(null);
    const [viewTransbordoCtx, setViewTransbordoCtx] = useState({
        produtos: [],
        entradas: [],
        isotanques: [],
        vasilhames: [],
    });
    const [viewProduction, setViewProduction] = useState(null);
    const [viewProductionContainers, setViewProductionContainers] = useState([]);
    const [viewTransfer, setViewTransfer] = useState(null);
    const [viewTransferCtx, setViewTransferCtx] = useState({
        density: 0,
        recipeCode: '',
        containers: [],
    });
    useEffect(() => {
        let cancelled = false;
        listQuitacaoOtClientes()
            .then((names) => {
            if (!cancelled)
                setClientOptions(names || []);
        })
            .catch(() => {
            if (!cancelled)
                setClientOptions([]);
        });
        return () => {
            cancelled = true;
        };
    }, []);
    const loadRows = useCallback(async ({ silent = false } = {}) => {
        const seq = ++loadSeqRef.current;
        if (!silent)
            setLoading(true);
        try {
            const result = await listQuitacaoOt({
                search: debouncedSearch,
                cliente: cliente === CLIENT_ALL ? '' : cliente,
                dateFrom,
                dateTo,
                operacao: operacao === OPERACAO_ALL ? '' : operacao,
                page,
                pageSize: DEFAULT_PAGE_SIZE,
                sortDir: 'desc',
            });
            if (seq !== loadSeqRef.current)
                return;
            setRows(result.rows || []);
            setTotal(result.total || 0);
            setTotals(result.totals || emptyQuitacaoOtTotals());
        }
        catch (err) {
            if (seq !== loadSeqRef.current)
                return;
            console.error('[QuitacaoOT] loadRows:', err);
            toast({
                title: t('painel.operacional.quitacaoOt.loadErrorTitle'),
                description: err?.message || t('painel.operacional.quitacaoOt.loadErrorDescription'),
                variant: 'destructive',
            });
            setRows([]);
            setTotal(0);
            setTotals(emptyQuitacaoOtTotals());
            setResumo({ volume: 0, tempoMinutos: 0 });
        }
        finally {
            if (!silent && seq === loadSeqRef.current)
                setLoading(false);
        }
    }, [debouncedSearch, cliente, dateFrom, dateTo, operacao, page, t, toast]);
    useEffect(() => {
        loadRows();
    }, [loadRows]);
    useEffect(() => {
        let cancelled = false;
        setResumo(null);
        loadQuitacaoOtResumo({
            search: debouncedSearch,
            cliente: cliente === CLIENT_ALL ? '' : cliente,
            dateFrom,
            dateTo,
            operacao: operacao === OPERACAO_ALL ? '' : operacao,
            sortDir: 'desc',
        })
            .then((next) => {
            if (!cancelled)
                setResumo(next || { volume: 0, tempoMinutos: 0 });
        })
            .catch(() => {
            if (!cancelled)
                setResumo({ volume: 0, tempoMinutos: 0 });
        });
        return () => {
            cancelled = true;
        };
    }, [debouncedSearch, cliente, dateFrom, dateTo, operacao, resumoNonce]);
    usePainelRealtimeReload({
        tables: PAINEL_RT.quitacaoOt.tables,
        entities: PAINEL_RT.quitacaoOt.entities,
        onReload: (opts) => {
            loadRows(opts);
            setResumoNonce((n) => n + 1);
        },
    });
    const skipPageResetRef = useRef(true);
    useEffect(() => {
        // Não zera a página na hidratação inicial a partir da URL.
        if (skipPageResetRef.current) {
            skipPageResetRef.current = false;
            return;
        }
        setPage(1);
    }, [debouncedSearch, cliente, dateFrom, dateTo, operacao]);
    // Mantém filtros na URL para sobreviver ao round-trip do relatório.
    useEffect(() => {
        const next = buildQuitacaoSearchParams({
            search: debouncedSearch,
            cliente,
            dateFrom,
            dateTo,
            operacao,
            page,
        });
        const current = searchParams.toString();
        const upcoming = next.toString();
        if (current !== upcoming) {
            setSearchParams(next, { replace: true });
        }
    }, [
        debouncedSearch,
        cliente,
        dateFrom,
        dateTo,
        operacao,
        page,
        searchParams,
        setSearchParams,
    ]);
    const clearFilters = () => {
        setSearch('');
        setCliente(CLIENT_ALL);
        setDateFrom('');
        setDateTo('');
        setOperacao(OPERACAO_ALL);
        setPage(1);
    };
    const hasFilters = Boolean(search.trim()) ||
        cliente !== CLIENT_ALL ||
        Boolean(dateFrom) ||
        Boolean(dateTo) ||
        operacao !== OPERACAO_ALL;
    const closeAllViews = () => {
        setViewTransbordo(null);
        setViewProduction(null);
        setViewTransfer(null);
    };
    const handleView = async (row) => {
        if (!row?.record_id || viewLoading)
            return;
        setViewLoading(true);
        closeAllViews();
        try {
            const detail = await getQuitacaoOtDetail(row.origem_fluxo, row.record_id);
            if (!detail) {
                toast({
                    title: t('painel.operacional.quitacaoOt.detailNotFound'),
                    variant: 'destructive',
                });
                return;
            }
            if (row.origem_fluxo === ORIGEM_FLUXO.TRANSBORDO) {
                const [produtos, entradas, isotanques, vasilhames] = await Promise.all([
                    listProdutos().catch(() => []),
                    entities.estoque.list().catch(() => []),
                    listTankas().catch(() => []),
                    entities.vasilhames.list().catch(() => []),
                ]);
                setViewTransbordoCtx({
                    produtos: produtos || [],
                    entradas: entradas || [],
                    isotanques: isotanques || [],
                    vasilhames: vasilhames || [],
                });
                setViewTransbordo(detail);
                return;
            }
            if (row.origem_fluxo === ORIGEM_FLUXO.PRODUCAO) {
                let containers = [];
                try {
                    if (detail.op_number) {
                        containers = await base44.entities.Container.filter({
                            op_number: detail.op_number,
                        });
                    }
                }
                catch {
                    containers = [];
                }
                setViewProductionContainers(Array.isArray(containers) ? containers : []);
                setViewProduction(detail);
                return;
            }
            if (row.origem_fluxo === ORIGEM_FLUXO.TRANSBORDO_IND ||
                row.origem_fluxo === ORIGEM_FLUXO.EXPEDICAO) {
                const [recipes, containers] = await Promise.all([
                    base44.entities.Recipe.list('-created_date', 500).catch(() => []),
                    base44.entities.Container.list('-created_date', 500).catch(() => []),
                ]);
                const recipe = getLatestRecipeForProduct(recipes || [], detail.product);
                setViewTransferCtx({
                    density: Number(recipe?.density) || 0,
                    recipeCode: String(recipe?.code || '').trim(),
                    containers: Array.isArray(containers) ? containers : [],
                });
                setViewTransfer(detail);
            }
        }
        catch (err) {
            console.error('[QuitacaoOT] handleView:', err);
            toast({
                title: t('painel.operacional.quitacaoOt.detailErrorTitle'),
                description: err?.message || t('painel.operacional.quitacaoOt.detailErrorDescription'),
                variant: 'destructive',
            });
        }
        finally {
            setViewLoading(false);
        }
    };
    const handlePrintRelatorio = useCallback((row) => {
        if (!row?.record_id || !row?.origem_fluxo)
            return;
        const destino = quitacaoRelatorioDestinoFromFluxo(row.origem_fluxo);
        const from = RELATORIO_FROM.QUITACAO_OT;
        const returnTo = `${location.pathname}${location.search || ''}`;
        navigate(buildRelatorioUrl(destino, row.record_id, from, returnTo), {
            state: { from, returnTo },
        });
    }, [location.pathname, location.search, navigate]);
    const formatRowDate = (value) => {
        if (!value)
            return '—';
        try {
            return fmtDate(value, undefined, i18n.language) || '—';
        }
        catch {
            return String(value).slice(0, 10);
        }
    };
    const formatTempoHint = (row) => {
        if (!row?.tempo_inicio || !row?.tempo_fim)
            return undefined;
        if (row.tempo_kind === 'datetime') {
            const inicio = fmtDateTime(row.tempo_inicio, undefined, i18n.language);
            const fim = fmtDateTime(row.tempo_fim, undefined, i18n.language);
            if (!inicio || !fim || inicio === '—' || fim === '—')
                return undefined;
            return `${inicio} → ${fim}`;
        }
        return `${row.tempo_inicio} → ${row.tempo_fim}`;
    };
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden gap-4", children: [_jsxs("div", { className: "shrink-0 flex flex-wrap items-start justify-between gap-3", children: [_jsxs("div", { className: "min-w-0", children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: t('painel.operacional.sections.quitacaoOt.title') }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: t('painel.operacional.sections.quitacaoOt.subtitle') })] }), _jsx(QuitacaoOtTotalsCards, { totals: totals })] }), _jsxs("div", { className: "flex-1 min-h-0 bg-card rounded-xl border border-border shadow-sm overflow-hidden flex flex-col", children: [_jsxs("div", { className: "shrink-0 px-5 py-3 border-b border-border flex flex-col gap-3", children: [_jsxs("div", { className: "min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5", children: [_jsx("h2", { className: "text-sm font-semibold text-foreground", children: t('painel.operacional.quitacaoOt.tableTitle') }), _jsx("span", { className: "text-xs text-muted-foreground", children: t('painel.operacional.quitacaoOt.tableCount', { count: total }) })] }), _jsxs("div", { className: "flex flex-wrap items-end gap-2 w-full", children: [_jsxs("div", { className: "relative w-full sm:w-[22rem] min-w-0", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { value: search, onChange: (e) => setSearch(e.target.value), placeholder: t('painel.operacional.quitacaoOt.filters.searchPlaceholder'), className: "pl-9 h-9" })] }), _jsxs("div", { className: "space-y-1 min-w-[14rem]", children: [_jsx(Label, { className: "text-[11px] text-muted-foreground", children: t('painel.operacional.quitacaoOt.filters.client') }), _jsxs(Select, { value: cliente, onValueChange: setCliente, children: [_jsx(SelectTrigger, { className: "h-9 w-full min-w-[14rem]", children: _jsx(SelectValue, { placeholder: t('painel.operacional.quitacaoOt.filters.clientPlaceholder') }) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: CLIENT_ALL, children: t('painel.operacional.quitacaoOt.filters.allClients') }), clientOptions.map((nome) => (_jsx(SelectItem, { value: nome, children: nome }, nome)))] })] })] }), _jsxs("div", { className: "space-y-1 min-w-[12rem]", children: [_jsx(Label, { className: "text-[11px] text-muted-foreground", children: t('painel.operacional.quitacaoOt.filters.operacao') }), _jsxs(Select, { value: operacao, onValueChange: setOperacao, children: [_jsx(SelectTrigger, { className: "h-9 w-full min-w-[12rem]", children: _jsx(SelectValue, { placeholder: t('painel.operacional.quitacaoOt.filters.operacaoPlaceholder') }) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: OPERACAO_ALL, children: t('painel.operacional.quitacaoOt.filters.allOperacoes') }), _jsx(SelectItem, { value: OPERACAO.INDUSTRIALIZACAO, children: t(OPERACAO_LABEL_KEY[OPERACAO.INDUSTRIALIZACAO]) }), _jsx(SelectItem, { value: OPERACAO.FILTRACAO, children: t(OPERACAO_LABEL_KEY[OPERACAO.FILTRACAO]) }), _jsx(SelectItem, { value: OPERACAO.CONVENCIONAL, children: t(OPERACAO_LABEL_KEY[OPERACAO.CONVENCIONAL]) })] })] })] }), _jsxs("div", { className: "space-y-1", children: [_jsx(Label, { className: "text-[11px] text-muted-foreground", children: t('painel.operacional.quitacaoOt.filters.dateFrom') }), _jsx(DateInputBr, { value: dateFrom, onChange: setDateFrom, className: "w-[160px]" })] }), _jsxs("div", { className: "space-y-1", children: [_jsx(Label, { className: "text-[11px] text-muted-foreground", children: t('painel.operacional.quitacaoOt.filters.dateTo') }), _jsx(DateInputBr, { value: dateTo, onChange: setDateTo, className: "w-[160px]" })] }), hasFilters ? (_jsx(Button, { type: "button", variant: "ghost", size: "sm", className: "h-9 px-2 text-muted-foreground", onClick: clearFilters, title: t('painel.operacional.quitacaoOt.filters.clear'), children: _jsx(X, { className: "h-4 w-4" }) })) : null] })] }), _jsx("div", { className: "overflow-auto flex-1 min-h-0", children: loading ? (_jsx("div", { className: "flex h-32 items-center justify-center", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" }) })) : (_jsxs("table", { className: "w-full text-sm table-auto", children: [_jsx("thead", { children: _jsxs("tr", { className: "border-b border-border bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground sticky top-0 z-10", children: [_jsx("th", { className: "px-3 py-2.5 font-semibold whitespace-nowrap", children: t('painel.operacional.quitacaoOt.columns.id') }), _jsx("th", { className: "px-3 py-2.5 font-semibold whitespace-nowrap", children: t('painel.operacional.quitacaoOt.columns.operacao') }), _jsx("th", { className: "px-3 py-2.5 font-semibold whitespace-nowrap", children: t('painel.operacional.quitacaoOt.columns.date') }), _jsx("th", { className: "px-3 py-2.5 font-semibold", children: t('painel.operacional.quitacaoOt.columns.product') }), _jsx("th", { className: "px-3 py-2.5 font-semibold whitespace-nowrap", children: t('painel.operacional.quitacaoOt.columns.client') }), _jsx("th", { className: "px-3 py-2.5 font-semibold whitespace-nowrap text-right", children: t('painel.operacional.quitacaoOt.columns.volume') }), _jsx("th", { className: "px-3 py-2.5 font-semibold", children: t('painel.operacional.quitacaoOt.columns.operators') }), _jsx("th", { className: "px-3 py-2.5 font-semibold whitespace-nowrap", children: t('painel.operacional.quitacaoOt.columns.dePara') }), _jsx("th", { className: "px-3 py-2.5 font-semibold whitespace-nowrap", children: t('painel.operacional.quitacaoOt.columns.time') }), _jsx("th", { className: "px-3 py-2.5 font-semibold text-center whitespace-nowrap", children: t('painel.operacional.quitacaoOt.columns.actions') })] }) }), _jsx("tbody", { children: rows.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 10, className: "px-5 py-10 text-center text-muted-foreground", children: t('painel.operacional.quitacaoOt.empty') }) })) : (rows.map((row) => {
                                        return (_jsxs("tr", { className: "border-b border-border last:border-0 hover:bg-muted/40 transition-colors", children: [_jsx("td", { className: "px-3 py-2.5 align-middle whitespace-nowrap", children: _jsx("span", { className: "font-semibold text-primary text-sm", children: row.id_exibido }) }), _jsx("td", { className: "px-3 py-2.5 align-middle whitespace-nowrap", children: _jsx("span", { className: `inline-flex items-center px-2 py-0.5 rounded-full border text-xs font-medium ${row.operacao_badge_class}`, children: t(row.operacao_label_key) }) }), _jsx("td", { className: "px-3 py-2.5 align-middle text-muted-foreground whitespace-nowrap", children: formatRowDate(row.operation_at) }), _jsx("td", { className: "px-3 py-2.5 align-middle", children: _jsx("span", { className: "block truncate max-w-[18rem]", title: row.produto_label, children: row.produto_label }) }), _jsx("td", { className: "px-3 py-2.5 align-middle text-muted-foreground whitespace-nowrap", children: row.cliente }), _jsx("td", { className: "px-3 py-2.5 align-middle text-right font-medium whitespace-nowrap", children: row.volume_label }), _jsx("td", { className: "px-3 py-2.5 align-middle", children: Array.isArray(row.operadores) && row.operadores.length > 0 ? (_jsxs("div", { className: "flex flex-nowrap items-center gap-1 overflow-hidden max-w-[14rem]", title: row.operadores_label, children: [row.operadores.slice(0, 2).map((op) => {
                                                                const full = typeof op === 'string' ? op : op?.nome || op?.name || '';
                                                                const first = String(full).trim().split(/\s+/)[0] || full;
                                                                return (_jsx("span", { className: "inline-flex shrink-0 px-2 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-medium whitespace-nowrap", children: first }, `${row.row_key}-${full}`));
                                                            }), row.operadores.length > 2 ? (_jsxs("span", { className: "text-xs text-muted-foreground shrink-0 whitespace-nowrap", children: ["+", row.operadores.length - 2] })) : null] })) : (_jsx("span", { className: "text-muted-foreground", children: "\u2014" })) }), _jsx("td", { className: "px-3 py-2.5 align-middle whitespace-nowrap", children: row.de_para?.label === '—' ? (_jsx("span", { className: "text-muted-foreground", children: "\u2014" })) : (_jsxs("span", { className: "inline-flex items-center gap-1.5 text-sm", children: [_jsx("span", { children: row.de_para?.de }), _jsx(ArrowRight, { className: "w-3.5 h-3.5 text-muted-foreground shrink-0" }), _jsx("span", { children: row.de_para?.para })] })) }), _jsx("td", { className: "px-3 py-2.5 align-middle whitespace-nowrap tabular-nums", title: formatTempoHint(row), children: row.tempo_label && row.tempo_label !== '—' ? _jsx("span", { className: "inline-flex items-center rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-xs font-medium text-orange-700", children: row.tempo_label }) : _jsx("span", { className: "text-muted-foreground", children: "\u2014" }) }), _jsx("td", { className: "px-3 py-2.5 align-middle text-center", children: _jsxs("div", { className: "inline-flex items-center justify-center gap-1 whitespace-nowrap", children: [_jsx(RowActionButton, { onClick: () => handleView(row), title: t('painel.operacional.quitacaoOt.view'), disabled: viewLoading, children: _jsx(Eye, {}) }), _jsx(RowActionButton, { onClick: () => handlePrintRelatorio(row), title: t('painel.operacional.quitacaoOt.print'), "aria-label": t('painel.operacional.quitacaoOt.print'), children: _jsx(Printer, {}) })] }) })] }, row.row_key));
                                    })) })] })) }), _jsx(ServerPaginationBar, { page: page, pageSize: DEFAULT_PAGE_SIZE, total: total, onPageChange: setPage, className: "px-5", meta: _jsxs("div", { className: "flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm", children: [_jsxs("span", { className: "whitespace-nowrap", children: [t('painel.operacional.quitacaoOt.footer.volumeTotal'), ": ", _jsx("span", { className: "font-semibold tabular-nums text-foreground", children: resumo ? formatVolumeQuitacao(resumo.volume, i18n.language) : "\u2014" })] }), _jsxs("span", { className: "whitespace-nowrap inline-flex items-center gap-1.5", children: [t('painel.operacional.quitacaoOt.footer.timeTotal'), ": ", resumo ? _jsx("span", { className: "inline-flex items-center rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-xs font-medium text-orange-700 tabular-nums", children: formatDurationMinutes(resumo.tempoMinutos) || '0min' }) : _jsx("span", { className: "font-semibold text-foreground", children: "\u2014" })] })] }) })] }), _jsx(TransbordoViewDialog, { open: Boolean(viewTransbordo), onClose: () => setViewTransbordo(null), transbordo: viewTransbordo, produtos: viewTransbordoCtx.produtos, entradas: viewTransbordoCtx.entradas, isotanques: viewTransbordoCtx.isotanques, vasilhames: viewTransbordoCtx.vasilhames }), _jsx(ProductionViewDialog, { production: viewProduction, containers: viewProductionContainers, open: Boolean(viewProduction), onOpenChange: (open) => {
                    if (!open)
                        setViewProduction(null);
                }, simplified: true }), viewTransfer ? (_jsx(TransferViewDialog, { transfer: viewTransfer, density: viewTransferCtx.density, recipeCode: viewTransferCtx.recipeCode, containers: viewTransferCtx.containers, onClose: () => setViewTransfer(null) })) : null] }));
}
