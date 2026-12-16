import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@shared/components/ui/use-toast';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { entities } from '@transbordo/services/entities';
import { FATURAMENTO_AGENDAMENTO_SELECT, listAgendamentosConcluidos, } from '@painel/lib/agendamentosCarregamento';
import { apurarFaturamentoEmbalados, accumulateFaturamentoTotals, filterFaturamentoRowsByMovimentacao, REGISTRO_COM_MOVIMENTACAO, } from '@painel/lib/faturamentoEmbalados';
import { canManageFaturamentoTarifaHistory, createFaturamentoTarifa, currentMonthRange, deleteFaturamentoTarifa, getTarifaVigente, listFaturamentoTarifas, } from '@painel/lib/faturamentoTarifas';
import { uniqueClientesByNome } from '@painel/lib/recebimentoCatalog';
import FaturamentoTarifasPanel from '@painel/components/faturamento/FaturamentoTarifasPanel';
import FaturamentoFiltros from '@painel/components/faturamento/FaturamentoFiltros';
import FaturamentoKpis from '@painel/components/faturamento/FaturamentoKpis';
import FaturamentoTabela from '@painel/components/faturamento/FaturamentoTabela';
import FaturamentoDetalheModal from '@painel/components/faturamento/FaturamentoDetalheModal';
import { usePainelRealtimeReload } from '@painel/hooks/usePainelRealtimeReload';
import { useDebouncedValue } from '@shared/hooks/useDebouncedValue';
import { PAINEL_RT } from '@painel/lib/realtimeSources';
/** Saídas com item embalado (necessário para mapear carregamentos da apuração). */
function collectSaidaIdsEmbalados(saidas = []) {
    const ids = [];
    for (const saida of saidas) {
        if (!saida?.id)
            continue;
        const hasEmbalado = (saida.itens || []).some((item) => item && item.tipo === 'embalado' && item.entrada_id);
        if (hasEmbalado)
            ids.push(saida.id);
    }
    return ids;
}
export default function Faturamento() {
    const { t } = useTranslation();
    const { toast } = useToast();
    const { user } = useInternalAuth();
    const month = useMemo(() => currentMonthRange(), []);
    const [loading, setLoading] = useState(true);
    const [savingTarifa, setSavingTarifa] = useState(false);
    const [estoque, setEstoque] = useState([]);
    const [saidas, setSaidas] = useState([]);
    const [agendamentos, setAgendamentos] = useState([]);
    const [produtos, setProdutos] = useState([]);
    const [clientes, setClientes] = useState([]);
    const [tarifas, setTarifas] = useState([]);
    const [clienteId, setClienteId] = useState('');
    const [search, setSearch] = useState('');
    const debouncedSearch = useDebouncedValue(search, 250);
    const [dateFrom, setDateFrom] = useState(month.from);
    const [dateTo, setDateTo] = useState(month.to);
    const [registroMode, setRegistroMode] = useState(REGISTRO_COM_MOVIMENTACAO);
    const [viewRow, setViewRow] = useState(null);
    const loadData = useCallback(async ({ silent = false } = {}) => {
        if (!silent)
            setLoading(true);
        try {
            // 1) Dispara agendamentos assim que `saidasList` resolver (sem esperar todas as outras tabelas).
            const saidasPromise = entities.saidas.list('-created_date');
            const agendamentosPromise = saidasPromise.then((saidasList) => {
                const saidaIds = collectSaidaIdsEmbalados(saidasList || []);
                return listAgendamentosConcluidos({
                    saidaIds,
                    select: FATURAMENTO_AGENDAMENTO_SELECT,
                });
            });
            const [estoqueList, saidasList, produtosList, clientesList, tarifasList, agendamentosList,] = await Promise.all([
                entities.estoque.list('-created_date', { skipTankHydration: true }),
                saidasPromise,
                entities.produtos.list('produto', {
                    select: 'id, produto, codigo, cliente_nome, origem, tipo_recebimento, capacidade_embalagem',
                }),
                entities.clientes.list('nome', { select: 'id, nome' }),
                listFaturamentoTarifas().catch(() => []),
                agendamentosPromise,
            ]);
            setEstoque(estoqueList || []);
            setSaidas(saidasList || []);
            setProdutos(produtosList || []);
            setClientes(uniqueClientesByNome(clientesList || []));
            setTarifas(tarifasList || []);
            setAgendamentos(agendamentosList || []);
        }
        catch (err) {
            console.error('[Faturamento] loadData:', err);
            toast({
                title: t('painel.faturamento.loadErrorTitle'),
                description: err?.message || t('painel.faturamento.loadErrorDescription'),
                variant: 'destructive',
            });
        }
        finally {
            if (!silent)
                setLoading(false);
        }
    }, [t, toast]);
    useEffect(() => {
        loadData();
    }, [loadData]);
    usePainelRealtimeReload({
        tables: PAINEL_RT.faturamentoEmbalados.tables,
        entities: PAINEL_RT.faturamentoEmbalados.entities,
        onReload: loadData,
    });
    const clienteNomeSelecionado = useMemo(() => {
        if (!clienteId)
            return '';
        const found = clientes.find((c) => String(c.id) === String(clienteId));
        return found?.nome || found?.cliente_nome || '';
    }, [clienteId, clientes]);
    const apuracao = useMemo(() => apurarFaturamentoEmbalados({
        estoqueItems: estoque,
        saidas,
        agendamentosConcluidos: agendamentos,
        produtos,
        tarifas,
        periodFrom: dateFrom,
        periodTo: dateTo,
        clienteId,
        clienteNome: clienteNomeSelecionado,
        search: debouncedSearch,
    }), [
        estoque,
        saidas,
        agendamentos,
        produtos,
        tarifas,
        dateFrom,
        dateTo,
        clienteId,
        clienteNomeSelecionado,
        debouncedSearch,
    ]);
    const registrosVisiveis = useMemo(() => {
        const rows = filterFaturamentoRowsByMovimentacao(apuracao.rows, registroMode);
        return {
            rows,
            totals: accumulateFaturamentoTotals(rows),
        };
    }, [apuracao.rows, registroMode]);
    const vigente = useMemo(() => getTarifaVigente(tarifas), [tarifas]);
    const canManageHistory = useMemo(() => canManageFaturamentoTarifaHistory(user), [user]);
    const handleSaveTarifa = async (payload) => {
        setSavingTarifa(true);
        try {
            await createFaturamentoTarifa({
                ...payload,
                created_by: user?.nome || user?.full_name || user?.email || user?.id || null,
            });
            const next = await listFaturamentoTarifas();
            setTarifas(next || []);
            toast({ title: t('painel.faturamento.tarifas.saved') });
            return true;
        }
        catch (err) {
            console.error('[Faturamento] saveTarifa:', err);
            toast({
                title: t('painel.faturamento.tarifas.saveError'),
                description: err?.message,
                variant: 'destructive',
            });
            return false;
        }
        finally {
            setSavingTarifa(false);
        }
    };
    const handleDeleteTarifa = async (row) => {
        if (!canManageHistory || !row?.id)
            return false;
        setSavingTarifa(true);
        try {
            await deleteFaturamentoTarifa(row.id);
            const next = await listFaturamentoTarifas();
            setTarifas(next || []);
            toast({ title: t('painel.faturamento.tarifas.deleted') });
            return true;
        }
        catch (err) {
            console.error('[Faturamento] deleteTarifa:', err);
            toast({
                title: t('painel.faturamento.tarifas.deleteError'),
                description: err?.message,
                variant: 'destructive',
            });
            return false;
        }
        finally {
            setSavingTarifa(false);
        }
    };
    if (loading) {
        return (_jsx("div", { className: "flex h-full min-h-0 items-center justify-center", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" }) }));
    }
    return (_jsxs("div", { className: "h-full min-h-0 overflow-y-auto", children: [_jsxs("div", { className: "space-y-3 pb-4", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: t('painel.faturamento.title') }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: t('painel.faturamento.subtitle') })] }), _jsx(FaturamentoTarifasPanel, { tarifas: tarifas, clientes: clientes, vigente: vigente, saving: savingTarifa, canManageHistory: canManageHistory, onSave: handleSaveTarifa, onDelete: handleDeleteTarifa }), _jsx(FaturamentoKpis, { totals: apuracao.totals }), _jsx("div", { className: "sticky top-0 z-20 -mx-1 px-1 py-2 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85 border-b border-border/50", children: _jsx(FaturamentoFiltros, { clientes: clientes, clienteId: clienteId, search: search, dateFrom: dateFrom, dateTo: dateTo, onClienteChange: setClienteId, onSearchChange: setSearch, onDateFromChange: setDateFrom, onDateToChange: setDateTo }) }), _jsx(FaturamentoTabela, { rows: registrosVisiveis.rows, totals: registrosVisiveis.totals, exportRows: apuracao.rows, exportTotals: apuracao.totals, tarifa: vigente, clienteNome: clienteNomeSelecionado, dateFrom: dateFrom, dateTo: dateTo, registroMode: registroMode, onRegistroModeChange: setRegistroMode, onView: setViewRow })] }), _jsx(FaturamentoDetalheModal, { row: viewRow, open: Boolean(viewRow), onOpenChange: (open) => {
                    if (!open)
                        setViewRow(null);
                } })] }));
}
