import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Cylinder, Eye, Package, Pencil, Search } from 'lucide-react';
import { RowActionButton } from '@shared/components/ui/RowActionButton';
import { Input } from '@shared/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@shared/components/ui/tabs';
import { useToast } from '@shared/components/ui/use-toast';
import SearchableSelect from '@transbordo/components/cadastro/SearchableSelect';
import { entities } from '@transbordo/services/entities';
import { computeEstoqueSaldo, createEstoqueSaldoContext, getEstoqueQuantidade, getEstoqueUnidade, hydrateEstoqueFiscal, } from '@transbordo/lib/estoqueSaldo';
import { listAllAjustesManuaisComAviso } from '@transbordo/lib/estoqueAjusteManual';
import { isEstoqueEmbalagemUnitaria } from '@transbordo/lib/transbordoEmbalado';
import { resolveTipoRecebimentoEstoque } from '@transbordo/lib/tipoRecebimento';
import { invalidateTransbordoWorkspaceCache, loadTransbordoWorkspaceLists, peekTransbordoWorkspaceLists, } from '@transbordo/services/transbordoWorkspace';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { Can } from '@industrializacao/lib/rbac/Can';
import ReservaEditModal from '@painel/components/comercial/ReservaEditModal';
import ReservaViewModal from '@painel/components/comercial/ReservaViewModal';
import VasilhamesReservaTable from '@painel/components/comercial/VasilhamesReservaTable';
import { aggregateEstoqueByLote, createMaterialReserva, formatQty, updateMaterialReservaQuantidade, } from '@painel/lib/materialReservas';
import { buildVasilhameReservaRows, loadIndustrializacaoVasilhames, } from '@painel/lib/vasilhameReservas';
import { usePainelRealtimeReload } from '@painel/hooks/usePainelRealtimeReload';
import { PAINEL_RT } from '@painel/lib/realtimeSources';
import { BLOQUEIOS_CHANGED_EVENT, indexBloqueiosAtivos, listBloqueiosAtivos, peekBloqueiosAtivos, } from '@shared/lib/bloqueiosSaldo';
const TAB_TRIGGER_CLASS = 'gap-2 px-5 py-2.5 text-sm font-semibold data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-md';
const EMPTY_IND_PACK = {
    containers: [],
    recipes: [],
    productions: [],
    transfers: [],
};
/** Cede o frame para a transição de rota pintar antes do cálculo pesado. */
function yieldToPaint() {
    return new Promise((resolve) => {
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => setTimeout(resolve, 0));
        }
        else {
            setTimeout(resolve, 0);
        }
    });
}
export default function ReservarMaterial() {
    const { t } = useTranslation();
    const { toast } = useToast();
    const { user } = useInternalAuth();
    const [tab, setTab] = useState('embalados');
    const [loading, setLoading] = useState(true);
    const [rows, setRows] = useState([]);
    const [vasilhameRows, setVasilhameRows] = useState([]);
    const [reservas, setReservas] = useState([]);
    const [clientes, setClientes] = useState([]);
    const [search, setSearch] = useState('');
    const [clienteFilter, setClienteFilter] = useState('');
    const [statusFilter, setStatusFilter] = useState('');
    const [editRow, setEditRow] = useState(null);
    const [viewRow, setViewRow] = useState(null);
    const [patioScope, setPatioScope] = useState('patio');
    const snapshotRef = useRef({ rows: [], reservas: [] });
    const loadSeqRef = useRef(0);
    const [bloqueiosAtivos, setBloqueiosAtivos] = useState(() => peekBloqueiosAtivos() || []);
    const bloqueiosIndex = useMemo(() => indexBloqueiosAtivos(bloqueiosAtivos), [bloqueiosAtivos]);
    useEffect(() => {
        let active = true;
        const refresh = (force = false) => {
            listBloqueiosAtivos({ force })
                .then((rows) => {
                if (active)
                    setBloqueiosAtivos(rows || []);
            })
                .catch(() => { });
        };
        refresh(false);
        const onChanged = () => refresh(true);
        window.addEventListener(BLOQUEIOS_CHANGED_EVENT, onChanged);
        return () => {
            active = false;
            window.removeEventListener(BLOQUEIOS_CHANGED_EVENT, onChanged);
        };
    }, []);
    const applyWorkspaceView = useCallback((workspace, cliens, indPack, reservasList, ajustes) => {
        const ests = workspace?.estoque || [];
        const trans = workspace?.transbordos || [];
        const saics = workspace?.saidas || [];
        const vascs = workspace?.vasilhames || [];
        const ind = indPack || EMPTY_IND_PACK;
        // Sem saldoCtx o ajuste manual é ignorado e o saldo volta ao inicial
        // (ex.: item 323 DESCALEX: Estoque 100 kg vs Reserva 500 − 125 = 375).
        const saldoCtx = createEstoqueSaldoContext(trans, saics, vascs, ajustes || [], ests);
        const estoqueWithSaldo = ests
            .filter((e) => !isEstoqueEmbalagemUnitaria(e) &&
            resolveTipoRecebimentoEstoque(e) === 'embalado')
            .map((e) => {
            const hydrated = hydrateEstoqueFiscal(e);
            const quantidade = getEstoqueQuantidade(hydrated);
            const unidade_medida = getEstoqueUnidade(hydrated);
            // getEstoqueSaldoEntrada prioriza saldo_final — precisa espelhar o
            // recalculado (senão a agregação usa o 500 persistido no banco).
            const saldoRecalc = computeEstoqueSaldo({ ...hydrated, quantidade }, trans, saics, vascs, saldoCtx);
            return {
                ...hydrated,
                quantidade,
                unidade_medida,
                saldo_final: saldoRecalc,
                saldo_atual: saldoRecalc,
            };
        });
        const aggregated = aggregateEstoqueByLote(estoqueWithSaldo, reservasList || [], saics, bloqueiosIndex);
        setRows(aggregated);
        if (indPack) {
            setVasilhameRows(buildVasilhameReservaRows({
                vasilhames: vascs,
                containers: ind.containers,
                reservas: reservasList || [],
                recipes: ind.recipes,
                productions: ind.productions,
                transfers: ind.transfers,
                includeSaidos: true,
                saidas: saics,
                transbordos: trans,
                estoque: ests,
            }));
        }
        setReservas(reservasList || []);
        setClientes(cliens || []);
        snapshotRef.current = { rows: aggregated, reservas: reservasList || [] };
        return snapshotRef.current;
    }, [bloqueiosIndex]);
    const loadData = useCallback(async ({ silent = false } = {}) => {
        const seq = ++loadSeqRef.current;
        const isCurrent = () => seq === loadSeqRef.current;
        // Reload silencioso (realtime / pós-save): limpa cache para forçar fresco.
        if (silent)
            invalidateTransbordoWorkspaceCache();
        const cached = silent ? null : peekTransbordoWorkspaceLists();
        // Extras críticos (sem Ind): a Ind é pesada e só afeta a aba Vasilhames.
        const criticalLightPromise = Promise.all([
            entities.clientes.list('nome', { select: 'id,nome' }).catch(() => []),
            // Só reservas ativas — removidas só crescem e não entram no cálculo.
            entities.materialReservas.filter({ status: 'ativa' }).catch(() => []),
            listAllAjustesManuaisComAviso(),
        ]);
        // Reutiliza cache quente do workspace (TTL 25s) ao navegar entre telas do Comercial;
        // só força refetch em reloads silenciosos (realtime / pós-save).
        const workspacePromise = loadTransbordoWorkspaceLists({ force: silent });
        let paintedFromCache = false;
        // Stale-while-revalidate: pinta embalados com o workspace em memória +
        // extras leves, sem esperar o refetch pesado nem a Industrialização.
        if (cached && !silent) {
            try {
                const [cliens, reservasList, ajustes] = await criticalLightPromise;
                if (!isCurrent())
                    return snapshotRef.current;
                await yieldToPaint();
                if (!isCurrent())
                    return snapshotRef.current;
                applyWorkspaceView(cached, cliens, null, reservasList, ajustes);
                setLoading(false);
                paintedFromCache = true;
            }
            catch (err) {
                console.warn('[ReservarMaterial] cache paint failed:', err);
            }
        }
        else if (!silent) {
            setLoading(true);
        }
        try {
            // Workspace + extras críticos primeiro — Ind completa a aba Vasilhames depois,
            // sem competir por banda/conexões com o carregamento inicial de Embalados.
            const [workspace, criticalLight] = await Promise.all([
                workspacePromise,
                criticalLightPromise,
            ]);
            if (!isCurrent())
                return snapshotRef.current;
            const [cliens, reservasList, ajustes] = criticalLight;
            if (!paintedFromCache || workspace !== cached) {
                await yieldToPaint();
                if (!isCurrent())
                    return snapshotRef.current;
                applyWorkspaceView(workspace, cliens, null, reservasList, ajustes);
                setLoading(false);
            }
            const indPack = await loadIndustrializacaoVasilhames();
            if (!isCurrent())
                return snapshotRef.current;
            // Só monta a aba Vasilhames — evita recalcular saldo de embalados.
            const ind = indPack || EMPTY_IND_PACK;
            setVasilhameRows(buildVasilhameReservaRows({
                vasilhames: workspace?.vasilhames || [],
                containers: ind.containers,
                reservas: reservasList || [],
                recipes: ind.recipes,
                productions: ind.productions,
                transfers: ind.transfers,
                includeSaidos: true,
                saidas: workspace?.saidas || [],
                transbordos: workspace?.transbordos || [],
                estoque: workspace?.estoque || [],
            }));
            setLoading(false);
            return snapshotRef.current;
        }
        catch (err) {
            console.error('[ReservarMaterial] loadData:', err);
            if (!silent) {
                toast({
                    title: t('painel.comercial.reservarMaterial.loadErrorTitle'),
                    description: err?.message ||
                        t('painel.comercial.reservarMaterial.loadErrorDescription'),
                    variant: 'destructive',
                });
            }
            // Reload silencioso: preserva snapshot se a rede falhou.
            if (silent || paintedFromCache)
                return snapshotRef.current;
            setRows([]);
            setVasilhameRows([]);
            setReservas([]);
            snapshotRef.current = { rows: [], reservas: [] };
            return snapshotRef.current;
        }
        finally {
            if (!silent && isCurrent())
                setLoading(false);
        }
    }, [applyWorkspaceView, t, toast]);
    useEffect(() => {
        loadData();
    }, [loadData]);
    usePainelRealtimeReload({
        tables: PAINEL_RT.reservarMaterial.tables,
        entities: PAINEL_RT.reservarMaterial.entities,
        onReload: loadData,
    });
    const allClientsLabel = t('painel.comercial.reservarMaterial.allClients');
    const allStatusLabel = t('painel.comercial.reservarMaterial.statusFilter.all');
    const reservadoLabel = t('painel.comercial.reservarMaterial.statusFilter.reservado');
    const livreLabel = t('painel.comercial.reservarMaterial.statusFilter.livre');
    const matchesCliente = useCallback((clienteNome) => !clienteFilter ||
        clienteFilter === allClientsLabel ||
        clienteNome === clienteFilter, [clienteFilter, allClientsLabel]);
    const matchesStatus = useCallback((isReserved) => !statusFilter ||
        statusFilter === allStatusLabel ||
        (statusFilter === reservadoLabel && isReserved) ||
        (statusFilter === livreLabel && !isReserved), [statusFilter, allStatusLabel, reservadoLabel, livreLabel]);
    const filteredRows = useMemo(() => {
        const q = search.trim().toLowerCase();
        return rows.filter((row) => {
            if (!matchesCliente(row.clienteNome))
                return false;
            if (!matchesStatus((Number(row.saldoReservado) || 0) > 0))
                return false;
            if (!q)
                return true;
            const hay = `${row.estoqueDisplay || ''} ${row.entradaDisplay || ''} ${row.clienteNome} ${row.codigo} ${row.produto} ${row.lote} ${row.unidade}`
                .toLowerCase();
            return hay.includes(q);
        });
    }, [rows, search, matchesCliente, matchesStatus]);
    const filteredVasilhames = useMemo(() => {
        const q = search.trim().toLowerCase();
        return vasilhameRows.filter((row) => {
            if (patioScope === 'patio' && row.emPatio === false)
                return false;
            if (!matchesCliente(row.clienteNome))
                return false;
            if (!matchesStatus(Boolean(row.reservado)))
                return false;
            if (!q)
                return true;
            const hay = `${row.displayId} ${row.placa} ${row.barril} ${row.clienteNome} ${row.codigo} ${row.produto} ${row.lote} ${row.observacao || ''}`
                .toLowerCase();
            return hay.includes(q);
        });
    }, [vasilhameRows, search, patioScope, matchesCliente, matchesStatus]);
    const clienteOptions = useMemo(() => {
        const byName = new Map();
        for (const c of clientes || []) {
            if (c?.nome)
                byName.set(c.nome, c);
        }
        for (const row of vasilhameRows) {
            if (row.clienteNome && row.clienteNome !== '—' && !byName.has(row.clienteNome)) {
                byName.set(row.clienteNome, { id: row.clienteNome, nome: row.clienteNome });
            }
        }
        return [
            { id: 'all', nome: allClientsLabel },
            ...[...byName.values()].sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR')),
        ];
    }, [clientes, vasilhameRows, allClientsLabel]);
    const statusOptions = useMemo(() => [
        { id: 'all', nome: t('painel.comercial.reservarMaterial.statusFilter.all') },
        {
            id: 'reservado',
            nome: t('painel.comercial.reservarMaterial.statusFilter.reservado'),
        },
        { id: 'livre', nome: t('painel.comercial.reservarMaterial.statusFilter.livre') },
    ], [t]);
    const patioOptions = useMemo(() => [
        {
            id: 'patio',
            nome: t('painel.comercial.reservarMaterial.vasilhames.filterPatio.noPatio'),
        },
        {
            id: 'todos',
            nome: t('painel.comercial.reservarMaterial.vasilhames.filterPatio.all'),
        },
    ], [t]);
    const patioFilterLabel = patioOptions.find((o) => o.id === patioScope)?.nome ?? patioOptions[0]?.nome ?? '';
    const syncEditRow = (data, chave) => {
        if (!chave)
            return;
        const next = (data?.rows || []).find((item) => item.chave === chave);
        if (next)
            setEditRow(next);
        else if ((data?.rows || []).length > 0)
            setEditRow(null);
    };
    const handleCreateReserva = async ({ quantidade, solicitante }) => {
        if (!editRow)
            return;
        const chave = editRow.chave;
        await createMaterialReserva({
            row: editRow,
            quantidade,
            solicitante,
            user,
        });
        toast({ title: t('painel.comercial.reservarMaterial.createSuccess') });
        const data = await loadData({ silent: true });
        syncEditRow(data, chave);
    };
    const handleUpdateReserva = async ({ reservaId, quantidade, solicitante }) => {
        if (!editRow)
            return;
        const chave = editRow.chave;
        const result = await updateMaterialReservaQuantidade({
            row: editRow,
            reservaId,
            novaQuantidade: quantidade,
            solicitante,
            user,
        });
        toast({
            title: result?.removed
                ? t('painel.comercial.reservarMaterial.removeSuccess')
                : t('painel.comercial.reservarMaterial.updateSuccess'),
        });
        const data = await loadData({ silent: true });
        syncEditRow(data, chave);
    };
    if (loading) {
        return (_jsx("div", { className: "flex h-full min-h-0 items-center justify-center", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" }) }));
    }
    const registroCount = tab === 'vasilhames' ? filteredVasilhames.length : filteredRows.length;
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden gap-4", children: [_jsxs("div", { className: "shrink-0", children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: t('painel.comercial.sections.reservarMaterial.title') }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: t('painel.comercial.reservarMaterial.recordsCount', {
                            count: registroCount,
                        }) })] }), _jsxs(Tabs, { value: tab, onValueChange: setTab, className: "flex flex-1 min-h-0 flex-col", children: [_jsxs("div", { className: "shrink-0 space-y-4", children: [_jsxs(TabsList, { className: "h-auto p-1.5 gap-1 bg-muted/80 border border-border shadow-sm", children: [_jsxs(TabsTrigger, { value: "embalados", className: TAB_TRIGGER_CLASS, children: [_jsx(Package, { className: "w-4 h-4" }), t('painel.comercial.reservarMaterial.tabs.embalados')] }), _jsxs(TabsTrigger, { value: "vasilhames", className: TAB_TRIGGER_CLASS, children: [_jsx(Cylinder, { className: "w-4 h-4" }), t('painel.comercial.reservarMaterial.tabs.vasilhames')] })] }), _jsxs("div", { className: "flex items-center gap-4 flex-wrap", children: [_jsxs("div", { className: "relative flex-1 min-w-[260px] max-w-md", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" }), _jsx(Input, { value: search, onChange: (e) => setSearch(e.target.value), placeholder: tab === 'vasilhames'
                                                    ? t('painel.comercial.reservarMaterial.vasilhames.searchPlaceholder')
                                                    : t('painel.comercial.reservarMaterial.searchPlaceholder'), className: "pl-10 bg-card" })] }), _jsx("div", { className: "w-56", children: _jsx(SearchableSelect, { value: clienteFilter, onChange: (label) => setClienteFilter(label), options: clienteOptions, getOptionLabel: (c) => c.nome, getOptionValue: (c) => c.id, placeholder: t('painel.comercial.reservarMaterial.filterClient') }) }), _jsx("div", { className: "w-48", children: _jsx(SearchableSelect, { value: statusFilter, onChange: (label) => setStatusFilter(label), options: statusOptions, getOptionLabel: (o) => o.nome, getOptionValue: (o) => o.id, placeholder: t('painel.comercial.reservarMaterial.filterStatus') }) }), tab === 'vasilhames' ? (_jsx("div", { className: "w-48", children: _jsx(SearchableSelect, { value: patioFilterLabel, onChange: (label) => {
                                                const opt = patioOptions.find((o) => o.nome === label);
                                                if (opt)
                                                    setPatioScope(opt.id);
                                            }, options: patioOptions, getOptionLabel: (o) => o.nome, getOptionValue: (o) => o.id, placeholder: t('painel.comercial.reservarMaterial.vasilhames.filterPatio.placeholder') }) })) : null] })] }), _jsx(TabsContent, { value: "embalados", className: "flex-1 min-h-0 mt-4 overflow-hidden data-[state=inactive]:hidden", children: _jsx("div", { className: "bg-card rounded-xl border border-border shadow-sm flex flex-col h-full min-h-0 overflow-hidden", children: filteredRows.length === 0 ? (_jsx("div", { className: "flex-1 flex items-center justify-center p-8 text-center text-sm text-muted-foreground", children: t('painel.comercial.reservarMaterial.empty') })) : (_jsx("div", { className: "overflow-auto flex-1 min-h-0", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10", children: [_jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap", children: t('painel.comercial.reservarMaterial.columns.entradaId') }), _jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap", children: t('painel.comercial.reservarMaterial.columns.cod') }), _jsx("th", { className: "px-4 py-3 font-medium", children: t('painel.comercial.reservarMaterial.columns.produto') }), _jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap", children: t('painel.comercial.reservarMaterial.columns.cliente') }), _jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap", children: t('painel.comercial.reservarMaterial.columns.lote') }), _jsx("th", { className: "px-4 py-3 font-medium text-right whitespace-nowrap", children: t('painel.comercial.reservarMaterial.columns.saldoAtual') }), _jsx("th", { className: "px-4 py-3 font-medium text-right whitespace-nowrap", children: t('painel.comercial.reservarMaterial.columns.reservado') }), _jsx("th", { className: "px-4 py-3 font-medium text-right whitespace-nowrap", children: t('painel.comercial.reservarMaterial.columns.saldoFinal') }), _jsx("th", { className: "px-4 py-3 font-medium text-center whitespace-nowrap", children: t('painel.comercial.reservarMaterial.columns.unidade') }), _jsx("th", { className: "px-4 py-3 font-medium text-center whitespace-nowrap", children: t('common.actions') })] }) }), _jsx("tbody", { children: filteredRows.map((row, i) => (_jsxs("tr", { className: `border-b border-border last:border-0 hover:bg-muted/40 transition-colors ${i % 2 === 1 ? 'bg-muted/20' : ''}`, children: [_jsx("td", { className: "px-4 py-3 align-middle font-medium text-primary whitespace-nowrap", children: row.estoqueDisplay }), _jsx("td", { className: "px-4 py-3 align-middle text-muted-foreground whitespace-nowrap", children: row.codigo }), _jsx("td", { className: "px-4 py-3 align-middle text-foreground", children: row.produto }), _jsx("td", { className: "px-4 py-3 align-middle text-muted-foreground whitespace-nowrap", children: row.clienteNome }), _jsx("td", { className: "px-4 py-3 align-middle text-muted-foreground whitespace-nowrap", children: row.lote }), _jsx("td", { className: "px-4 py-3 align-middle text-right", children: _jsx(SaldoBadge, { tone: "blue", children: formatQty(row.saldoAtual, row.unidade) }) }), _jsx("td", { className: "px-4 py-3 align-middle text-right", children: _jsx(SaldoBadge, { tone: row.saldoReservado > 0 ? 'amber' : 'muted', children: formatQty(row.saldoReservado, row.unidade) }) }), _jsx("td", { className: "px-4 py-3 align-middle text-right", children: _jsx(SaldoBadge, { tone: "green", children: formatQty(row.saldoFinal, row.unidade) }) }), _jsx("td", { className: "px-4 py-3 align-middle text-center text-muted-foreground whitespace-nowrap", children: row.unidade }), _jsx("td", { className: "px-4 py-3 align-middle", children: _jsxs("div", { className: "flex items-center justify-center gap-1 whitespace-nowrap", children: [_jsx(Can, { anyOf: ['painel_comercial_reserva.edit', 'painel_comercial_reserva.create'], children: _jsx(RowActionButton, { title: t('buttons.edit'), onClick: () => setEditRow(row), children: _jsx(Pencil, {}) }) }), _jsx(RowActionButton, { title: t('common.view'), onClick: () => setViewRow(row), children: _jsx(Eye, {}) })] }) })] }, row.id))) })] }) })) }) }), _jsx(TabsContent, { value: "vasilhames", className: "flex-1 min-h-0 mt-4 overflow-hidden data-[state=inactive]:hidden", children: _jsx(VasilhamesReservaTable, { rows: filteredVasilhames, reservas: reservas, user: user, onReload: loadData, showDataSaida: patioScope === 'todos' }) })] }), _jsx(ReservaEditModal, { open: !!editRow, row: editRow, reservas: reservas, onClose: () => setEditRow(null), onCreate: handleCreateReserva, onUpdate: handleUpdateReserva }), _jsx(ReservaViewModal, { open: !!viewRow, row: viewRow, reservas: reservas, onClose: () => setViewRow(null) })] }));
}
function SaldoBadge({ children, tone }) {
    const tones = {
        blue: 'bg-sky-50 text-sky-700 border-sky-200',
        amber: 'bg-amber-50 text-amber-700 border-amber-200',
        green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        muted: 'bg-slate-50 text-slate-600 border-slate-200',
    };
    return (_jsx("span", { className: `inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border tabular-nums ${tones[tone] || tones.blue}`, children: children }));
}
