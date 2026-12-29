import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { Fragment, useState, useEffect, useMemo, useRef, useCallback, startTransition, memo, } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { entities } from '@transbordo/services/entities';
import { criarMonitorGravacoes, juntarPendentes } from "@shared/lib/monitorGravacoes";
import CorrecoesPendentes from "@shared/components/CorrecoesPendentes";
import { useInternalAuth as useAuth } from '@/lib/InternalAuthContext';
import { Plus, Search, Eye, Pencil, Trash2, RefreshCw, Truck, AlertTriangle } from "lucide-react";
import { Button } from "@shared/components/ui/button";
import { RowActionButton } from "@shared/components/ui/RowActionButton";
import { Checkbox } from "@shared/components/ui/checkbox";
import { Input } from "@shared/components/ui/input";
import { ServerPaginationBar } from "@shared/components/ServerPaginationBar";
import { DEFAULT_PAGE_SIZE } from "@shared/lib/pagination";
import { useDebouncedValue } from "@shared/hooks/useDebouncedValue";
import { withScreenLoadPerf } from "@shared/lib/perfMarks";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from "@shared/components/ui/alert-dialog";
import { useToast } from "@shared/components/ui/use-toast";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import SaidaViewDialog from "@transbordo/components/saida/SaidaViewDialog";
import SaidaRemoverModal from "@transbordo/components/saida/SaidaRemoverModal";
import AgendamentoTransporteModal from "@painel/components/comercial/AgendamentoTransporteModal";
import { assertPodeCancelarCarregamentoSaida, assertPodeExcluirSaidaDefinitivamente, cancelarCarregamentoSaida, } from "@transbordo/lib/saidaCancelamento";
import { formatMass } from "@transbordo/lib/format";
import { applyDeclaredVolumeDecimals, persistDeclaredVolumeDecimals, } from "@transbordo/lib/declaredVolume";
import { applySaidaFiscalToggle, reconcileValidatedSaidaEmbalagens, } from "@transbordo/lib/saidaFiscal";
import { applyEstoqueStatusWmsPatch, buildSaidaWmsNokMetaById, ESTOQUE_STATUS_WMS_EVENT, } from "@transbordo/lib/saidaStatusWms";
import { saidaHasIndustrializacaoItems, saidaVisivelNoTransbordo, isSaidaModuloChemflow, isSaidaModuloPainel, canExcluirSaidaNoModuloOperacional, isSaidaValidadaNoModulo, isSaidaCancelada, saidaTemItemPendenteNoModulo, calcSaidaQuantidadeTotal, isSaidaCargaVazia, isItemSaidaVazio, isTanqueVazioItem, descricaoCarregamentoGenerico, resolveItemOrigem, resolveSaidaItemLote, ORIGEM_INDUSTRIALIZACAO, ORIGEM_TRANSBORDO, } from "@transbordo/lib/saidaOrigem";
import { isSaidaExpedida, listSaidaIdsExpedidas, } from "@transbordo/lib/saidaExpedicao";
import { formatSlotRef, getAgendamentoDisplayFromIndex, hasTransporte, indexAgendamentosDisplayBySaidaId, saidaTemProdutoInformado, updateTransporte, } from "@painel/lib/agendamentosCarregamento";
import { checklistItemsFromBooking } from "@painel/lib/carregamentoChecklistConfig";
import { uniqueClientesByNome } from "@painel/lib/recebimentoCatalog";
import { useSaidaNovas } from "@transbordo/context/SaidaNovasContext";
import { useSubmitGuard } from "@/shared/hooks/useSubmitGuard";
import { healLinkedLotes } from "@transbordo/lib/cascadeEntradaUpdate";
import { healSaidaVolumesFromVasilhames, repairVolumeFromDestinosPatch, } from "@transbordo/lib/vasilhameComposicao";
import { loadContainersForSaidas } from "@transbordo/lib/saidaIndContainer";
import { healTransbordoDensidadeMassaPatch } from "@transbordo/lib/densidadeOperacional";
import { loadTransbordoWorkspaceLists, peekTransbordoWorkspaceLists, } from "@transbordo/services/transbordoWorkspace";
import { base44 } from "@industrializacao/api/base44Client";
const STATUS_OPTIONS_VALIDACAO = [
    { value: "all", label: "Todos" },
    { value: "aguardando", label: "Pendente" },
    { value: "enviado_fiscal", label: "Validado" },
    { value: "cancelado", label: "Cancelado" },
];
const STATUS_OPTIONS_EXPEDICAO = [
    { value: "all", label: "Todos" },
    { value: "aguardando", label: "Aguardando" },
    { value: "expedido", label: "Expedido" },
    { value: "cancelado", label: "Cancelado" },
];
const STATUS_OPTIONS_AGENDAMENTO = [
    { value: "all", label: "Todos" },
    { value: "pendente", label: "Pendente" },
    { value: "agendado", label: "Agendado" },
];
const STATUS_OPTIONS_TRANSPORTE = [
    { value: "all", label: "Todos" },
    { value: "pendente", label: "Pendente" },
    { value: "registrado", label: "Registrado" },
];
const DEFAULT_BASE_PATH = "/chemflow/saida";
/** Busca local: evita re-render da tabela a cada tecla. */
const SaidaSearchInput = memo(function SaidaSearchInput({ onDebouncedChange, placeholder, }) {
    const [value, setValue] = useState("");
    const debounced = useDebouncedValue(value, 300);
    useEffect(() => {
        onDebouncedChange(debounced);
    }, [debounced, onDebouncedChange]);
    return (_jsxs("div", { className: "relative flex-1 min-w-[220px] max-w-md", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { value: value, onChange: (e) => setValue(e.target.value), placeholder: placeholder, className: "pl-10 bg-card" })] }));
});
/** Diferença em dias entre a data programada (YYYY-MM-DD) e hoje. */
function calcDias(dataProgramada) {
    if (!dataProgramada)
        return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const programada = new Date(dataProgramada + "T00:00:00");
    return Math.ceil((programada - today) / (1000 * 60 * 60 * 24));
}
/** Ordena pelo código da saída (S001, S012…) — maior ID primeiro. */
function compareSaidaCodigoDesc(a, b) {
    const parse = (value) => {
        const text = String(value || "").trim();
        const digits = text.replace(/\D+/g, "");
        if (digits)
            return Number(digits);
        return Number.NEGATIVE_INFINITY;
    };
    const diff = parse(b?.codigo) - parse(a?.codigo);
    if (diff !== 0)
        return diff;
    return String(b?.codigo || "").localeCompare(String(a?.codigo || ""), "pt-BR");
}
/** Busca textual: código, cliente, lote ou tanque (placa / barril) nos itens. */
function saidaMatchesSearch(saida, query, vasilhamesById) {
    const q = String(query || "").trim().toLowerCase();
    if (!q)
        return true;
    if (String(saida?.codigo || "").toLowerCase().includes(q))
        return true;
    if (String(saida?.cliente_nome || "").toLowerCase().includes(q))
        return true;
    if (String(saida?.pedido_cliente || "").toLowerCase().includes(q))
        return true;
    for (const item of saida?.itens || []) {
        const placaItem = String(item?.vasilhame_placa || "").toLowerCase();
        const barrilItem = String(item?.vasilhame_barril || "").toLowerCase();
        if (placaItem.includes(q) || barrilItem.includes(q))
            return true;
        if (String(item?.descricao_carregamento || "").toLowerCase().includes(q)) {
            return true;
        }
        if (String(item?.produto_nome || "").toLowerCase().includes(q))
            return true;
        const vasilhameId = String(item?.vasilhame_id || "").trim();
        const vasilhame = vasilhameId && vasilhamesById
            ? vasilhamesById.get(vasilhameId)
            : null;
        const lote = String(resolveSaidaItemLote(item, { vasilhame }) || item?.lote || "").toLowerCase();
        if (lote.includes(q))
            return true;
        if (!vasilhame)
            continue;
        const placaCadastro = String(vasilhame.placa || vasilhame.container_number || "").toLowerCase();
        const barrilCadastro = String(vasilhame.barril || vasilhame.barril_number || "").toLowerCase();
        if (placaCadastro.includes(q) || barrilCadastro.includes(q))
            return true;
    }
    return false;
}
/**
 * Tela de listagem de saídas.
 * `basePath` / `title` permitem reutilizar a mesma UI no Painel / Industrialização.
 * `onlyIndustrializacao` limita à saídas com itens do módulo Industrialização.
 * No Transbordo operacional, saídas só da Industrialização ficam de fora.
 * `excludeChemflow` oculta saídas criadas no ChemFlow (transbordo).
 * `statusMode`: "validacao" (ChemFlow) | "expedicao" (Painel Comercial — Expedido/Aguardando).
 */
export default function Saida({ basePath = DEFAULT_BASE_PATH, title = "Saídas", onlyIndustrializacao = false, excludeChemflow = false, statusMode = "validacao", } = {}) {
    const navigate = useNavigate();
    const { t } = useTranslation();
    const { toast } = useToast();
    const { user } = useAuth();
    const { isNew, markAsRead, saidasRevision, lastSaidaChange } = useSaidaNovas();
    const isExpedicao = statusMode === "expedicao";
    const trackNewFromPainel = !isExpedicao && (!excludeChemflow || onlyIndustrializacao);
    const isModuloOperacional = !isExpedicao;
    const operationalModule = onlyIndustrializacao
        ? ORIGEM_INDUSTRIALIZACAO
        : ORIGEM_TRANSBORDO;
    const statusOptions = isExpedicao
        ? STATUS_OPTIONS_EXPEDICAO
        : STATUS_OPTIONS_VALIDACAO;
    const [saidas, setSaidas] = useState([]);
    const [clientes, setClientes] = useState([]);
    const [entradas, setEntradas] = useState([]);
    const [vasilhames, setVasilhames] = useState([]);
    const [transbordos, setTransbordos] = useState([]);
    const [expedidasIds, setExpedidasIds] = useState(() => new Set());
    const [agendamentos, setAgendamentos] = useState([]);
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const handleDebouncedSearch = useCallback((value) => {
        setDebouncedSearch(value);
    }, []);
    const [page, setPage] = useState(1);
    const [statusFilter, setStatusFilter] = useState("");
    const [clienteFilter, setClienteFilter] = useState("");
    const [agendamentoFilter, setAgendamentoFilter] = useState("");
    const [transporteFilter, setTransporteFilter] = useState("");
    /** Comercial: filtro opcional; inicia desmarcado ao abrir a tela. */
    const [carregamentosHoje, setCarregamentosHoje] = useState(false);
    const [deleteId, setDeleteId] = useState(null);
    const [removingId, setRemovingId] = useState(null);
    const listScrollRef = useRef(null);
    const [viewSaida, setViewSaida] = useState(null);
    const [transporteBooking, setTransporteBooking] = useState(null);
    const [fiscalConfirm, setFiscalConfirm] = useState(null); // { saida, enviar: boolean }
    const [fiscalBusyId, setFiscalBusyId] = useState(null);
    const [fiscalError, setFiscalError] = useState("");
    const [loading, setLoading] = useState(true);
    const [syncing, setSyncing] = useState(false);
    const [pendentes, setPendentes] = useState([]);
    const { busy: submitBusy, run: runSubmit } = useSubmitGuard();
    // Expedição: remove Data Solicitação (-1) e adiciona Transporte (+1) → mantém 11.
    const tableColSpan = isExpedicao ? 12 : 11;
    const applySaidaVisibility = useCallback((list) => {
        let next = list || [];
        if (onlyIndustrializacao) {
            next = next.filter(saidaHasIndustrializacaoItems);
        }
        else if (!isExpedicao) {
            next = next.filter(saidaVisivelNoTransbordo);
        }
        if (excludeChemflow) {
            next = next.filter((s) => !isSaidaModuloChemflow(s));
        }
        return next;
    }, [onlyIndustrializacao, isExpedicao, excludeChemflow]);
    const runHealsInBackground = useCallback(async ({ list, volumes, entradasDoc, workspace, correcao = null }) => {
        setSyncing(true);
        // Sem `correcao` nada é gravado: vira a lista de "Correções pendentes".
        const monitor = correcao?.transbordo ||
            criarMonitorGravacoes(entities, {
                seed: {
                    saidas: list || [],
                    vasilhames: workspace.vasilhames || [],
                    transbordos: workspace.transbordos || [],
                    estoque: workspace.estoque || [],
                },
            });
        const db = monitor.entities;
        let monitorInd = correcao?.industrializacao || null;
        try {
            try {
                await persistDeclaredVolumeDecimals(volumes, db);
            }
            catch (err) {
                console.error("[Saida] Falha ao gravar as casas decimais do volume:", err);
            }
            let transbordosAlinhados = volumes.transbordos || [];
            try {
                const densCtx = {
                    entradas: [...(volumes.estoque || []), ...(entradasDoc || [])],
                };
                const densUpdates = [];
                const nextTrans = [];
                for (const t of transbordosAlinhados) {
                    const patch = healTransbordoDensidadeMassaPatch(t, densCtx);
                    if (!patch) {
                        nextTrans.push(t);
                        continue;
                    }
                    densUpdates.push({ id: t.id, ...patch });
                    nextTrans.push({ ...t, ...patch });
                }
                if (densUpdates.length > 0) {
                    await db.transbordos.bulkUpdate(densUpdates);
                }
                transbordosAlinhados = nextTrans;
            }
            catch (densErr) {
                console.error("[Transbordo] Falha ao alinhar densidade/massa dos OPs:", densErr);
            }
            let nextList = list || [];
            let vasilhamesAlinhados = volumes.vasilhames;
            try {
                const healed = await healLinkedLotes({
                    estoqueRows: volumes.estoque,
                    transbordos: transbordosAlinhados,
                    vasilhames: volumes.vasilhames,
                    saidas: nextList,
                    entitiesApi: db,
                });
                nextList = healed.saidas || nextList;
                vasilhamesAlinhados = healed.vasilhames || volumes.vasilhames;
                transbordosAlinhados = healed.transbordos || transbordosAlinhados;
            }
            catch (err) {
                console.error("[Transbordo] Falha ao alinhar lote das saídas:", err);
            }
            try {
                const rowsToRepair = [];
                const repaired = [...(vasilhamesAlinhados || [])];
                repaired.forEach((row, idx) => {
                    const patch = repairVolumeFromDestinosPatch(row, transbordosAlinhados);
                    if (patch)
                        rowsToRepair.push({ idx, row, patch });
                });
                // Concorrência limitada em lotes de 8 — cria promessas apenas por lote.
                for (let i = 0; i < rowsToRepair.length; i += 8) {
                    const slice = rowsToRepair.slice(i, i + 8);
                    const updatedSlice = await Promise.all(slice.map(async ({ idx, row, patch }) => {
                        try {
                            const updated = await db.vasilhames.update(row.id, patch);
                            return { idx, next: { ...row, ...(updated || {}), ...patch } };
                        }
                        catch (err) {
                            console.error("[Transbordo] Falha ao restaurar volume do vasilhame:", err);
                            return { idx, next: row };
                        }
                    }));
                    for (const item of updatedSlice) {
                        repaired[item.idx] = item.next;
                    }
                }
                vasilhamesAlinhados = repaired;
            }
            catch (err) {
                console.error("[Transbordo] Falha ao alinhar volume dos vasilhames:", err);
            }
            let indContainers = [];
            try {
                indContainers = await loadContainersForSaidas(nextList, base44.entities.Container);
                const volHealed = await healSaidaVolumesFromVasilhames({
                    saidas: nextList,
                    vasilhames: vasilhamesAlinhados,
                    containers: indContainers,
                    transbordos: transbordosAlinhados,
                    entitiesApi: db,
                });
                nextList = volHealed.saidas || nextList;
            }
            catch (err) {
                console.error("[Transbordo] Falha ao alinhar volume das saídas:", err);
            }
            try {
                monitorInd =
                    monitorInd ||
                        criarMonitorGravacoes(base44.entities, {
                            seed: { Container: indContainers },
                        });
                await reconcileValidatedSaidaEmbalagens(nextList, {
                    vasilhames: vasilhamesAlinhados,
                    containers: indContainers,
                    entitiesApi: db,
                    indEntities: monitorInd.entities,
                });
            }
            catch (err) {
                console.error("[Transbordo] Falha ao reconciliar expedição das saídas validadas:", err);
            }
            if (!correcao)
                setPendentes(juntarPendentes(monitor, monitorInd));
            // Heals não devem competir com scroll/interação — defer para transição.
            startTransition(() => {
                setSaidas(applySaidaVisibility(nextList));
                setVasilhames(vasilhamesAlinhados);
                setTransbordos(transbordosAlinhados);
            });
        }
        finally {
            setSyncing(false);
        }
    }, [applySaidaVisibility]);
    const loadSeqRef = useRef(0);
    const aplicarCorrecoes = async () => {
        const transbordo = criarMonitorGravacoes(entities, { simular: false });
        const industrializacao = criarMonitorGravacoes(base44.entities, { simular: false });
        const [entradasDoc, workspace] = await Promise.all([
            entities.entradas.list(undefined, { skipTankHydration: true }),
            loadTransbordoWorkspaceLists({ force: true }),
        ]);
        const volumes = applyDeclaredVolumeDecimals({
            estoque: workspace.estoque || [],
            entradas: entradasDoc,
            transbordos: workspace.transbordos || [],
            vasilhames: workspace.vasilhames || [],
        });
        await runHealsInBackground({
            list: workspace.saidas || [],
            volumes,
            entradasDoc,
            workspace,
            correcao: { transbordo, industrializacao },
        });
        void loadData({ silent: true });
        return {
            feitas: transbordo.resultado.feitas + industrializacao.resultado.feitas,
            falhas: [...transbordo.resultado.falhas, ...industrializacao.resultado.falhas],
        };
    };
    const loadData = async ({ silent = false } = {}) => {
        const seq = ++loadSeqRef.current;
        const isCurrent = () => seq === loadSeqRef.current;
        if (!silent)
            setLoading(true);
        await withScreenLoadPerf("saida", async () => {
            try {
                const cachedWs = silent ? null : peekTransbordoWorkspaceLists();
                // Fase 1 (crítica): carrega apenas o necessário para renderizar a listagem
                // sem bloquear a abertura esperando t_vasilhames, t_transbordos, t_estoque e t_entradas.
                const [saidasList, cliens, agends] = await Promise.all([
                    cachedWs?.saidas
                        ? Promise.resolve(cachedWs.saidas)
                        : entities.saidas.list(),
                    entities.clientes
                        .list("nome", { select: "id,nome,created_at" })
                        .catch((err) => {
                        console.error("[Saida] Falha ao carregar clientes:", err);
                        return [];
                    }),
                    isExpedicao
                        ? entities.agendamentosCarregamento
                            .list("-created_at")
                            .catch(() => [])
                        : Promise.resolve([]),
                ]);
                if (!isCurrent())
                    return;
                const expedidas = isExpedicao
                    ? new Set((agends || [])
                        .filter((a) => a?.status === "concluido" && a?.saida_id)
                        .map((a) => String(a.saida_id)))
                    : new Set();
                setSaidas(applySaidaVisibility(saidasList || []));
                setClientes(cliens || []);
                setExpedidasIds(expedidas instanceof Set ? expedidas : new Set());
                setAgendamentos(Array.isArray(agends) ? agends : []);
                if (cachedWs) {
                    setEntradas(cachedWs.estoque || []);
                    setVasilhames(cachedWs.vasilhames || []);
                    setTransbordos(cachedWs.transbordos || []);
                }
                if (!silent)
                    setLoading(false);
                // Fase 2 (background): hidrata estoque/vasilhames/transbordos/entradas
                // para alertas WMS, busca por placa/barril, modal de visualização e heals.
                // `entradas.list` primeiro: o estoque do workspace reaproveita a mesma ida ao banco.
                void Promise.all([
                    entities.entradas
                        .list(undefined, { skipTankHydration: true })
                        .catch((err) => {
                        console.error("[Saida] Falha ao carregar entradas:", err);
                        return [];
                    }),
                    loadTransbordoWorkspaceLists({ force: silent }),
                ])
                    .then(([entradasDoc, workspace]) => {
                    if (!isCurrent() || !workspace)
                        return;
                    const ents = workspace.estoque || [];
                    const vascs = workspace.vasilhames || [];
                    const trans = workspace.transbordos || [];
                    const saics = workspace.saidas || saidasList || [];
                    const volumes = applyDeclaredVolumeDecimals({
                        estoque: ents,
                        entradas: entradasDoc,
                        transbordos: trans,
                        vasilhames: vascs,
                    });
                    startTransition(() => {
                        setSaidas(applySaidaVisibility(saics));
                        setEntradas(volumes.estoque);
                        setVasilhames(volumes.vasilhames);
                        setTransbordos(volumes.transbordos);
                    });
                    void runHealsInBackground({
                        list: saics,
                        volumes,
                        entradasDoc,
                        workspace,
                    });
                })
                    .catch((err) => {
                    console.warn("[Saida] Falha ao hidratar contexto auxiliar:", err);
                });
            }
            catch (err) {
                if (!isCurrent())
                    return;
                console.error("[Saida] Falha ao carregar listagem:", err);
                if (!silent) {
                    setSaidas([]);
                    setExpedidasIds(new Set());
                    setAgendamentos([]);
                }
                if (!silent)
                    setLoading(false);
            }
        });
    };
    useEffect(() => {
        loadData();
    }, [onlyIndustrializacao, excludeChemflow, isExpedicao]);
    // Quando o Status WMS muda no Estoque, remove/exibe o alerta NOK na lista
    // sem esperar um reload completo (mesmo item vinculado).
    useEffect(() => {
        const onEstoqueStatusWms = (event) => {
            const id = event?.detail?.id;
            if (id == null)
                return;
            const statusWms = !!event.detail.status_wms;
            setEntradas((prev) => applyEstoqueStatusWmsPatch(prev, id, statusWms));
        };
        window.addEventListener(ESTOQUE_STATUS_WMS_EVENT, onEstoqueStatusWms);
        return () => window.removeEventListener(ESTOQUE_STATUS_WMS_EVENT, onEstoqueStatusWms);
    }, []);
    const saidasRevisionSeen = useRef(saidasRevision);
    // Patch seletivo da lista em qualquer modo (inclui Solicitações/expedição).
    // Antes só rodava com trackNewFromPainel — Pedido Cliente demorava a refletir.
    useEffect(() => {
        if (saidasRevision === saidasRevisionSeen.current)
            return;
        saidasRevisionSeen.current = saidasRevision;
        const change = lastSaidaChange;
        if (!change?.eventType) {
            loadData({ silent: true });
            return;
        }
        if (change.eventType === "DELETE") {
            const deletedId = change.old?.id;
            if (!deletedId)
                return;
            setSaidas((prev) => prev.filter((s) => s.id !== deletedId));
            return;
        }
        const row = change.new;
        if (!row?.id) {
            loadData({ silent: true });
            return;
        }
        // Realtime às vezes omite JSONB `itens` — refetch evita manter placeholder stale.
        if (!Array.isArray(row.itens)) {
            entities.saidas
                .get(row.id)
                .then((fresh) => {
                if (!fresh?.id) {
                    loadData({ silent: true });
                    return;
                }
                const [visible] = applySaidaVisibility([fresh]);
                if (!visible) {
                    setSaidas((prev) => prev.filter((s) => s.id !== fresh.id));
                    return;
                }
                setSaidas((prev) => {
                    const idx = prev.findIndex((s) => s.id === fresh.id);
                    if (idx === -1) {
                        return change.eventType === "INSERT" ? [visible, ...prev] : prev;
                    }
                    const next = [...prev];
                    next[idx] = { ...next[idx], ...visible };
                    return next;
                });
            })
                .catch(() => loadData({ silent: true }));
            return;
        }
        const [visible] = applySaidaVisibility([row]);
        if (!visible) {
            setSaidas((prev) => prev.filter((s) => s.id !== row.id));
            return;
        }
        setSaidas((prev) => {
            const idx = prev.findIndex((s) => s.id === row.id);
            if (idx === -1) {
                return change.eventType === "INSERT" ? [visible, ...prev] : prev;
            }
            const next = [...prev];
            next[idx] = { ...next[idx], ...visible };
            return next;
        });
    }, [saidasRevision, lastSaidaChange, applySaidaVisibility]);
    const getExpedicaoStatus = (saida) => {
        if (isSaidaCancelada(saida))
            return "cancelado";
        return isSaidaExpedida(saida?.id, expedidasIds) ? "expedido" : "aguardando";
    };
    /** Mesma regra da coluna Validação — não usar só `saida.status`. */
    const isSaidaValidadaNaLista = (saida) => !isSaidaCancelada(saida) &&
        isSaidaValidadaNoModulo(saida, operationalModule) &&
        !saidaTemItemPendenteNoModulo(saida, operationalModule);
    const deleteTarget = deleteId
        ? saidas.find((s) => s.id === deleteId) || null
        : null;
    const vasilhamesById = useMemo(() => {
        const map = new Map();
        for (const row of vasilhames || []) {
            const id = String(row?.id || "").trim();
            if (id)
                map.set(id, row);
        }
        return map;
    }, [vasilhames]);
    const wmsCtx = useMemo(() => ({
        vasilhames,
        transbordos,
        estoque: entradas,
    }), [vasilhames, transbordos, entradas]);
    const agendamentoBySaidaId = useMemo(() => isExpedicao
        ? indexAgendamentosDisplayBySaidaId(agendamentos)
        : null, [isExpedicao, agendamentos]);
    const filtered = useMemo(() => {
        const rows = saidas.filter((s) => {
            const matchSearch = saidaMatchesSearch(s, debouncedSearch, vasilhamesById);
            let matchStatus = true;
            if (statusFilter &&
                statusFilter !== "Todos" &&
                statusFilter !== "all") {
                if (isExpedicao) {
                    const status = getExpedicaoStatus(s);
                    const wantAguardando = statusFilter === "Aguardando" || statusFilter === "aguardando";
                    const wantExpedido = statusFilter === "Expedido" || statusFilter === "expedido";
                    const wantCancelado = statusFilter === "Cancelado" || statusFilter === "cancelado";
                    matchStatus =
                        (wantAguardando && status === "aguardando") ||
                            (wantExpedido && status === "expedido") ||
                            (wantCancelado && status === "cancelado");
                }
                else {
                    const cancelada = isSaidaCancelada(s);
                    const isValidated = isSaidaValidadaNaLista(s);
                    const wantPendente = statusFilter === "Pendente" ||
                        statusFilter === "Aguardando" ||
                        statusFilter === "aguardando";
                    const wantValidado = statusFilter === "Validado" ||
                        statusFilter === "Enviado" ||
                        statusFilter === "Enviado ao Fiscal" ||
                        statusFilter === "enviado_fiscal";
                    const wantCancelado = statusFilter === "Cancelado" || statusFilter === "cancelado";
                    matchStatus =
                        (wantPendente && !cancelada && !isValidated) ||
                            (wantValidado && isValidated) ||
                            (wantCancelado && cancelada);
                }
            }
            const matchCliente = !clienteFilter ||
                clienteFilter === "Todos os clientes" ||
                clienteFilter === "all" ||
                s.cliente_nome === clienteFilter;
            let matchAgendamento = true;
            let matchTransporte = true;
            let matchCarregamentosHoje = true;
            if (isExpedicao) {
                const cancelada = isSaidaCancelada(s);
                const agendamento = cancelada
                    ? null
                    : getAgendamentoDisplayFromIndex(agendamentoBySaidaId, s.id);
                if (agendamentoFilter &&
                    agendamentoFilter !== "Todos" &&
                    agendamentoFilter !== "all") {
                    const wantPendente = agendamentoFilter === "Pendente" ||
                        agendamentoFilter === "pendente";
                    const wantAgendado = agendamentoFilter === "Agendado" ||
                        agendamentoFilter === "agendado";
                    // Canceladas não entram em Pendente/Agendado — o status visual é Cancelado.
                    matchAgendamento =
                        !cancelada &&
                            ((wantPendente && !agendamento) ||
                                (wantAgendado && Boolean(agendamento)));
                }
                if (transporteFilter &&
                    transporteFilter !== "Todos" &&
                    transporteFilter !== "all") {
                    const registrado = hasTransporte(agendamento);
                    const wantPendente = transporteFilter === "Pendente" ||
                        transporteFilter === "pendente";
                    const wantRegistrado = transporteFilter === "Registrado" ||
                        transporteFilter === "registrado";
                    matchTransporte =
                        !cancelada &&
                            ((wantPendente && !registrado) ||
                                (wantRegistrado && registrado));
                }
                // Data programada = hoje (calcDias === 0), independente de já ter sido carregada.
                if (carregamentosHoje) {
                    matchCarregamentosHoje = calcDias(s.data_programada) === 0;
                }
            }
            return (matchSearch &&
                matchStatus &&
                matchCliente &&
                matchAgendamento &&
                matchTransporte &&
                matchCarregamentosHoje);
        });
        // Ordenação por status de validação: Pendente → Validado → Cancelado,
        // mantendo desempate por código (ID) decrescente.
        const getValidacaoSortRank = (s) => {
            if (isSaidaCancelada(s))
                return 2;
            return isSaidaValidadaNaLista(s) ? 1 : 0;
        };
        const compareSaidaPorValidacao = (a, b) => {
            const rankDiff = getValidacaoSortRank(a) - getValidacaoSortRank(b);
            if (rankDiff !== 0)
                return rankDiff;
            return compareSaidaCodigoDesc(a, b);
        };
        // Operacional: saídas com tag "Novo" ficam no topo, separadas do restante.
        // Depois de visualizar/validar, voltam à ordem por status (Pendente → Validado) e código (ID).
        if (!trackNewFromPainel) {
            return [...rows].sort(compareSaidaPorValidacao);
        }
        const novas = [];
        const demais = [];
        for (const s of rows) {
            if (isNew(s.id))
                novas.push(s);
            else
                demais.push(s);
        }
        novas.sort(compareSaidaCodigoDesc);
        demais.sort(compareSaidaPorValidacao);
        return [...novas, ...demais];
    }, [
        saidas,
        debouncedSearch,
        statusFilter,
        clienteFilter,
        agendamentoFilter,
        transporteFilter,
        carregamentosHoje,
        agendamentoBySaidaId,
        isExpedicao,
        trackNewFromPainel,
        isNew,
        expedidasIds,
        operationalModule,
        vasilhamesById,
    ]);
    const validacaoGroupCounts = useMemo(() => {
        const counts = { pendente: 0, validado: 0, cancelado: 0 };
        if (isExpedicao)
            return counts;
        for (const s of filtered) {
            if (isSaidaCancelada(s))
                counts.cancelado += 1;
            else if (isSaidaValidadaNaLista(s))
                counts.validado += 1;
            else
                counts.pendente += 1;
        }
        return counts;
    }, [filtered, isExpedicao, operationalModule]);
    useEffect(() => {
        setPage(1);
    }, [
        debouncedSearch,
        statusFilter,
        clienteFilter,
        agendamentoFilter,
        transporteFilter,
        carregamentosHoje,
    ]);
    const pagedFiltered = useMemo(() => {
        const start = (page - 1) * DEFAULT_PAGE_SIZE;
        return filtered.slice(start, start + DEFAULT_PAGE_SIZE);
    }, [filtered, page]);
    /** WMS NOK pré-calculado só para a página visível (índices compartilhados). */
    const wmsMetaBySaidaId = useMemo(() => buildSaidaWmsNokMetaById(pagedFiltered, wmsCtx), [pagedFiltered, wmsCtx]);
    /** Metadados da página visível (qtd, produto, expedição) — 1 passada. */
    const pageRowMetaBySaidaId = useMemo(() => {
        const map = new Map();
        const qtyCtx = { vasilhames, transbordos };
        for (const s of pagedFiltered) {
            const id = String(s?.id || "");
            if (!id)
                continue;
            const cancelada = isSaidaCancelada(s);
            const expedicaoStatus = isExpedicao ? getExpedicaoStatus(s) : null;
            const agendamento = isExpedicao && !cancelada
                ? getAgendamentoDisplayFromIndex(agendamentoBySaidaId, s.id)
                : null;
            const transporteRegistrado = Boolean(isExpedicao && hasTransporte(agendamento));
            const isValidated = isExpedicao
                ? false
                : !cancelada &&
                    isSaidaValidadaNoModulo(s, operationalModule) &&
                    !saidaTemItemPendenteNoModulo(s, operationalModule);
            const hideDias = cancelada ||
                (isExpedicao ? expedicaoStatus === "expedido" : isValidated);
            let quantidadeLabel = "-";
            if (!isSaidaCargaVazia(s) && !(isExpedicao && !saidaTemProdutoInformado(s))) {
                quantidadeLabel = formatMass(calcSaidaQuantidadeTotal(s?.itens, qtyCtx), { empty: "-" });
            }
            let produtosLabel = "—";
            if (isSaidaCargaVazia(s)) {
                const descricoes = (s.itens || [])
                    .map((item) => descricaoCarregamentoGenerico(item))
                    .filter(Boolean);
                if (descricoes.length === 1)
                    produtosLabel = descricoes[0];
                else if (descricoes.length > 1) {
                    produtosLabel = `${String(descricoes.length).padStart(2, "0")} itens genéricos`;
                }
                else {
                    produtosLabel = "Carregamento genérico";
                }
            }
            else if (isExpedicao && !saidaTemProdutoInformado(s)) {
                produtosLabel = "Aguardando informações";
            }
            else {
                const distinct = new Map();
                for (const item of s.itens || []) {
                    if (isItemSaidaVazio(item))
                        continue;
                    if (isTanqueVazioItem(item)) {
                        const key = `gen:${item.item_uid || descricaoCarregamentoGenerico(item)}`;
                        if (!distinct.has(key)) {
                            distinct.set(key, descricaoCarregamentoGenerico(item) || "Carregamento genérico");
                        }
                        continue;
                    }
                    const key = item.produto_id || item.produto_nome;
                    if (!key)
                        continue;
                    if (!distinct.has(key)) {
                        distinct.set(key, item.produto_nome || "—");
                    }
                }
                const count = distinct.size;
                if (count === 1)
                    produtosLabel = [...distinct.values()][0];
                else if (count > 1) {
                    produtosLabel = `${String(count).padStart(2, "0")} Produtos`;
                }
            }
            map.set(id, {
                cancelada,
                expedicaoStatus,
                agendamento,
                transporteRegistrado,
                isValidated,
                hideDias,
                quantidadeLabel,
                produtosLabel,
                slotRef: agendamento ? formatSlotRef(agendamento) : "",
            });
        }
        return map;
    }, [
        pagedFiltered,
        vasilhames,
        transbordos,
        isExpedicao,
        agendamentoBySaidaId,
        expedidasIds,
        operationalModule,
    ]);
    const DIAS_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
    const formatDate = (d) => {
        if (!d)
            return "-";
        const date = new Date(d + "T00:00:00");
        return date.toLocaleDateString("pt-BR");
    };
    const formatDateWithWeekday = (d) => {
        if (!d)
            return "-";
        const date = new Date(d + "T00:00:00");
        const dateStr = date.toLocaleDateString("pt-BR");
        const weekday = DIAS_SEMANA[date.getDay()];
        return (_jsxs("span", { className: "flex flex-col gap-0.5 leading-tight", children: [_jsx("span", { children: dateStr }), _jsx("span", { className: "text-xs font-medium text-primary", children: weekday })] }));
    };
    const renderDias = (dataProgramada) => {
        const dias = calcDias(dataProgramada);
        if (dias === null)
            return "-";
        if (dias < 0)
            return _jsx("span", { className: "text-red-600 font-medium", children: "Atrasado" });
        if (dias === 0)
            return _jsx("span", { className: "text-amber-600 font-medium", children: "Hoje" });
        return _jsxs("span", { className: "text-green-600 font-medium", children: [dias, " dia(s)"] });
    };
    const handleSaveTransporte = async ({ transportadora, motorista, placa }) => {
        if (!transporteBooking?.id)
            return;
        await updateTransporte({
            bookings: [transporteBooking],
            transportadora,
            motorista,
            placa,
            t,
        });
        toast({
            title: t("painel.comercial.agendamentos.transporte.saveSuccess"),
        });
        await loadData({ silent: true });
    };
    const rememberScroll = () => {
        const list = listScrollRef.current;
        const page = list?.closest(".overflow-y-auto") ?? null;
        return {
            list,
            listTop: list?.scrollTop ?? 0,
            page: page && page !== list ? page : null,
            pageTop: page && page !== list ? page.scrollTop : 0,
        };
    };
    const restoreScroll = (snap) => {
        if (!snap)
            return;
        const apply = () => {
            if (snap.list)
                snap.list.scrollTop = snap.listTop;
            if (snap.page)
                snap.page.scrollTop = snap.pageTop;
        };
        apply();
        requestAnimationFrame(apply);
    };
    const handleCancelarCarregamento = (justificativa) => runSubmit(async () => {
        const id = deleteId;
        const saida = saidas.find((s) => s.id === id);
        if (!saida) {
            setDeleteId(null);
            return;
        }
        if (isModuloOperacional && !canExcluirSaidaNoModuloOperacional(saida)) {
            setDeleteId(null);
            return;
        }
        if (isExpedicao && isSaidaExpedida(id, expedidasIds)) {
            toast({
                title: "Não é possível cancelar",
                description: "Esta saída já foi expedida.",
                variant: "destructive",
            });
            setDeleteId(null);
            return;
        }
        try {
            assertPodeCancelarCarregamentoSaida(saida);
        }
        catch (err) {
            toast({
                title: "Cancelamento bloqueado",
                description: err?.message || "Valide a carga antes de cancelar.",
                variant: "destructive",
            });
            return;
        }
        try {
            const updated = await cancelarCarregamentoSaida({
                saida,
                justificativa,
                userNome: user?.nome || user?.full_name || "",
            });
            setSaidas((prev) => prev.map((row) => row.id === id ? { ...row, ...updated } : row));
            if (viewSaida?.id === id) {
                setViewSaida((prev) => (prev ? { ...prev, ...updated } : prev));
            }
            setDeleteId(null);
            toast({
                title: "Carregamento cancelado",
                description: "A saída permanece no histórico. Validação, data de saída e baixa de saldo foram mantidas.",
            });
            await loadData({ silent: true });
        }
        catch (err) {
            toast({
                title: "Não foi possível cancelar",
                description: err?.message || "Tente novamente.",
                variant: "destructive",
            });
        }
    });
    const handleDelete = () => runSubmit(async () => {
        const id = deleteId;
        const saida = saidas.find((s) => s.id === id);
        if (isModuloOperacional && !canExcluirSaidaNoModuloOperacional(saida)) {
            setDeleteId(null);
            return;
        }
        if (isExpedicao && isSaidaExpedida(id, expedidasIds)) {
            setDeleteId(null);
            return;
        }
        try {
            assertPodeExcluirSaidaDefinitivamente(saida);
        }
        catch (err) {
            toast({
                title: "Exclusão bloqueada",
                description: err?.message || "Desvalide a saída antes de excluir.",
                variant: "destructive",
            });
            return;
        }
        try {
            await entities.saidas.delete(id);
            const snap = rememberScroll();
            setRemovingId(id);
            setDeleteId(null);
            restoreScroll(snap);
            await new Promise((resolve) => setTimeout(resolve, 160));
            setSaidas((prev) => prev.filter((s) => s.id !== id));
            setRemovingId(null);
            restoreScroll(snap);
            toast({
                title: "Saída excluída",
                description: "A solicitação foi removida definitivamente.",
            });
            await loadData({ silent: true });
            restoreScroll(snap);
        }
        catch {
            setRemovingId(null);
            toast({
                title: "Não foi possível excluir",
                description: "Tente novamente.",
                variant: "destructive",
            });
        }
        setDeleteId(null);
    });
    const requestFiscalToggle = (saida) => {
        if (fiscalBusyId)
            return;
        if (isSaidaCancelada(saida)) {
            toast({
                title: "Validação bloqueada",
                description: "Carregamento cancelado: a validação e a baixa de saldo permanecem registradas.",
                variant: "destructive",
            });
            return;
        }
        const temPendente = saidaTemItemPendenteNoModulo(saida, operationalModule);
        const enviar = temPendente || !isSaidaValidadaNoModulo(saida, operationalModule);
        const painel = isSaidaModuloPainel(saida);
        const itensEscopo = (saida?.itens || []).filter((item) => {
            if (!item || isItemSaidaVazio(item))
                return false;
            if (!painel)
                return true;
            return resolveItemOrigem(item) === operationalModule;
        });
        const somenteGenerico = itensEscopo.length > 0 && itensEscopo.every(isTanqueVazioItem);
        setFiscalConfirm({
            saida,
            enviar,
            somentePendentes: temPendente,
            somenteGenerico,
        });
    };
    const confirmFiscalToggle = async () => {
        if (!fiscalConfirm?.saida)
            return;
        const { saida, enviar } = fiscalConfirm;
        setFiscalConfirm(null);
        setFiscalError("");
        setFiscalBusyId(saida.id);
        try {
            const updated = await applySaidaFiscalToggle(saida, enviar, {
                userNome: user?.nome || "",
                estoque: entradas,
                vasilhames,
                transbordos,
                moduleScope: isSaidaModuloPainel(saida) ? operationalModule : "all",
            });
            setSaidas((prev) => prev.map((s) => (s.id === updated.id ? { ...s, ...updated } : s)));
            if (enviar && trackNewFromPainel) {
                markAsRead(saida.id);
            }
            // Atualiza caches locais de estoque/vasilhames em background (sem piscar a tela)
            await loadData({ silent: true });
        }
        catch (err) {
            setFiscalError(err?.message ||
                "Não foi possível atualizar a validação. Tente novamente.");
        }
        setFiscalBusyId(null);
    };
    const clienteFilterOptions = useMemo(() => [
        { id: "all", nome: "Todos os clientes" },
        ...uniqueClientesByNome(clientes),
    ], [clientes]);
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden gap-4", children: [_jsxs("div", { className: "shrink-0 space-y-4", children: [_jsxs("div", { className: "flex items-center justify-between gap-3 flex-wrap", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: title }), _jsxs("p", { className: "text-sm text-muted-foreground mt-0.5", children: [saidas.length, " registro(s) cadastrado(s)", syncing ? " · sincronizando…" : ""] })] }), _jsxs("div", { className: "flex items-center gap-2", children: [_jsx(CorrecoesPendentes, { pendentes: pendentes, onAplicar: aplicarCorrecoes, disabled: syncing }), _jsxs(Button, { onClick: () => navigate(`${basePath}/novo`), className: "bg-primary hover:bg-primary/90 gap-2", children: [_jsx(Plus, { className: "w-4 h-4" }), "Nova Sa\u00EDda"] })] })] }), _jsxs("div", { className: "flex items-center gap-3 flex-wrap", children: [_jsx(SaidaSearchInput, { onDebouncedChange: handleDebouncedSearch, placeholder: "Buscar por c\u00F3digo, cliente, pedido, lote ou tanque..." }), _jsx("div", { className: "w-56", children: _jsx(SearchableSelect, { value: clienteFilter, onChange: (label) => setClienteFilter(label), options: clienteFilterOptions, getOptionLabel: (c) => c.nome, getOptionValue: (c) => c.id, placeholder: "Cliente", selectOnly: true }) }), isExpedicao && (_jsxs(_Fragment, { children: [_jsx("div", { className: "w-44", children: _jsx(SearchableSelect, { value: transporteFilter, onChange: (label) => setTransporteFilter(label), options: STATUS_OPTIONS_TRANSPORTE, getOptionLabel: (o) => o.label, getOptionValue: (o) => o.value, placeholder: "Transporte", selectOnly: true }) }), _jsx("div", { className: "w-44", children: _jsx(SearchableSelect, { value: agendamentoFilter, onChange: (label) => setAgendamentoFilter(label), options: STATUS_OPTIONS_AGENDAMENTO, getOptionLabel: (o) => o.label, getOptionValue: (o) => o.value, placeholder: "Agendamento", selectOnly: true }) })] })), _jsx("div", { className: "w-44", children: _jsx(SearchableSelect, { value: statusFilter, onChange: (label) => setStatusFilter(label), options: statusOptions, getOptionLabel: (o) => o.label, getOptionValue: (o) => o.value, placeholder: isExpedicao ? "Carregamento" : "Status", selectOnly: true }) }), isExpedicao && (_jsxs("label", { htmlFor: "filtro-carregamentos-hoje", className: "inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border border-input bg-card px-3 text-sm text-foreground shadow-sm transition-colors hover:bg-muted/50", children: [_jsx(Checkbox, { id: "filtro-carregamentos-hoje", checked: carregamentosHoje, onCheckedChange: (checked) => setCarregamentosHoje(checked === true), "aria-label": "Carregamentos Hoje" }), _jsx("span", { className: "whitespace-nowrap font-medium", children: "Carregamentos Hoje" })] }))] }), !isExpedicao && fiscalError && (_jsx("div", { className: "bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm", children: fiscalError }))] }), _jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm flex flex-col flex-1 min-h-0 overflow-hidden", children: [_jsx("div", { ref: listScrollRef, className: "overflow-auto flex-1 min-h-0", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10", children: [_jsx("th", { className: "px-5 py-3 font-medium", children: "ID" }), _jsx("th", { className: "px-5 py-3 font-medium", children: "Solicitante" }), !isExpedicao && (_jsx("th", { className: "px-5 py-3 font-medium", children: "Data Solicita\u00E7\u00E3o" })), _jsx("th", { className: "px-5 py-3 font-medium", children: "Data Programada" }), _jsx("th", { className: "px-5 py-3 font-medium", children: "Dias" }), _jsx("th", { className: "px-5 py-3 font-medium text-center", children: "Pedido Cliente" }), _jsx("th", { className: "px-5 py-3 font-medium", children: "Cliente" }), _jsx("th", { className: "px-5 py-3 font-medium", children: "Produtos" }), _jsx("th", { className: "px-5 py-3 font-medium", children: "Qtd. Total (kg)" }), isExpedicao && (_jsxs(_Fragment, { children: [_jsx("th", { className: "px-5 py-3 font-medium", children: "Agendamento" }), _jsx("th", { className: "px-5 py-3 font-medium", children: "Transporte" })] })), _jsx("th", { className: "px-5 py-3 font-medium", children: isExpedicao ? "Carregamento" : "Validação" }), _jsx("th", { className: "px-5 py-3 font-medium", children: "A\u00E7\u00F5es" })] }) }), _jsx("tbody", { children: loading ? (_jsx("tr", { children: _jsx("td", { colSpan: tableColSpan, className: "px-5 py-8 text-center text-muted-foreground", children: "Carregando sa\u00EDdas..." }) })) : filtered.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: tableColSpan, className: "px-5 py-8 text-center text-muted-foreground", children: "Nenhuma sa\u00EDda encontrada." }) })) : (pagedFiltered.map((s, i) => {
                                        const rowMeta = pageRowMetaBySaidaId.get(String(s.id)) || {};
                                        const { cancelada = false, expedicaoStatus = null, agendamento = null, transporteRegistrado = false, isValidated = false, hideDias = false, quantidadeLabel = "-", produtosLabel = "—", slotRef = "", } = rowMeta;
                                        const isNova = trackNewFromPainel && isNew(s.id);
                                        const wmsMeta = wmsMetaBySaidaId.get(String(s.id));
                                        const wmsNok = Boolean(wmsMeta?.nok);
                                        const wmsAlert = wmsMeta?.alert || "";
                                        const getGroupKey = (row) => {
                                            if (isSaidaCancelada(row))
                                                return "cancelado";
                                            return isSaidaValidadaNaLista(row) ? "validado" : "pendente";
                                        };
                                        const groupKey = !isExpedicao ? getGroupKey(s) : null;
                                        const prevGroupKey = !isExpedicao && i > 0 ? getGroupKey(pagedFiltered[i - 1]) : null;
                                        const showGroupHeader = !isExpedicao && (i === 0 || prevGroupKey !== groupKey);
                                        const groupMeta = groupKey === "pendente"
                                            ? { label: "Pendente", dot: "bg-amber-500" }
                                            : groupKey === "validado"
                                                ? { label: "Validado", dot: "bg-emerald-500" }
                                                : { label: "Cancelado", dot: "bg-red-500" };
                                        return (_jsxs(Fragment, { children: [showGroupHeader && (_jsx("tr", { className: "border-b border-border bg-muted/50", children: _jsx("td", { colSpan: tableColSpan, className: "px-5 py-2", children: _jsxs("div", { className: "flex items-center gap-2", children: [_jsx("span", { className: `w-2 h-2 rounded-full shrink-0 ${groupMeta.dot}`, "aria-hidden": "true" }), _jsx("span", { className: "text-xs font-semibold uppercase tracking-wide text-muted-foreground", children: groupMeta.label }), _jsxs("span", { className: "text-xs text-muted-foreground/70", children: ["(", validacaoGroupCounts[groupKey] || 0, ")"] })] }) }) })), _jsxs("tr", { className: `${removingId === s.id ? "opacity-0" : ""} ${isNova
                                                        ? "bg-primary/[0.06] hover:bg-primary/[0.1] border-b border-border"
                                                        : `border-b border-border last:border-0 hover:bg-muted/40 ${i % 2 === 1 ? "bg-muted/40/30" : ""}`}`, children: [_jsx("td", { className: "px-5 py-3 font-medium text-primary", children: _jsxs("span", { className: "inline-flex items-center gap-1.5", children: [s.codigo || "-", wmsNok ? (_jsx(AlertTriangle, { className: "h-3.5 w-3.5 text-amber-600 shrink-0", title: wmsAlert, "aria-label": wmsAlert })) : null, isNova ? (_jsx("span", { className: "inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold leading-none bg-primary/10 text-primary", children: "Novo" })) : null] }) }), _jsx("td", { className: "px-5 py-3 text-foreground", children: s.usuario_criador || "-" }), !isExpedicao && (_jsx("td", { className: "px-5 py-3 text-muted-foreground", children: formatDateWithWeekday(s.data_solicitacao) })), _jsx("td", { className: "px-5 py-3 text-muted-foreground", children: s.data_programada
                                                                ? formatDateWithWeekday(s.data_programada)
                                                                : "Aguardando" }), _jsx("td", { className: "px-5 py-3", children: hideDias || !s.data_programada
                                                                ? "-"
                                                                : renderDias(s.data_programada) }), _jsx("td", { className: "px-5 py-3 text-foreground text-center", children: s.pedido_cliente || "-" }), _jsx("td", { className: "px-5 py-3 text-foreground", children: s.cliente_nome || "-" }), _jsx("td", { className: "px-5 py-3 text-muted-foreground", children: produtosLabel }), _jsx("td", { className: "px-5 py-3 font-medium text-foreground", children: quantidadeLabel }), isExpedicao && (_jsxs(_Fragment, { children: [_jsx("td", { className: "px-5 py-3", children: cancelada ? (_jsx("span", { className: "inline-flex items-center px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap bg-red-50 text-red-700 border-red-300", children: "Cancelado" })) : agendamento ? (_jsx("span", { className: `inline-flex items-center px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap ${agendamento.tipo === 'encaixe' || agendamento.horario === 'encaixe'
                                                                            ? 'bg-gray-100 text-gray-500 border-gray-300'
                                                                            : 'bg-green-50 text-green-700 border-green-300'}`, children: slotRef })) : (_jsx("span", { className: "inline-flex items-center px-3 py-1.5 rounded-full text-xs font-semibold border bg-amber-50 text-amber-700 border-amber-300", children: "Pendente" })) }), _jsx("td", { className: "px-5 py-3", children: _jsxs("span", { className: "inline-flex items-center gap-1.5", children: [cancelada ? (_jsx("span", { className: "inline-flex items-center px-3 py-1.5 rounded-full text-xs font-semibold border bg-red-50 text-red-700 border-red-300", children: "Cancelado" })) : transporteRegistrado ? (_jsx("button", { type: "button", onClick: () => setTransporteBooking(agendamento), className: "inline-flex items-center px-3 py-1.5 rounded-full text-xs font-semibold border bg-green-50 text-green-700 border-green-300 hover:bg-green-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-400", title: t("painel.comercial.agendamentos.transporte.button"), children: "Registrado" })) : (_jsx("span", { className: "inline-flex items-center px-3 py-1.5 rounded-full text-xs font-semibold border bg-amber-50 text-amber-700 border-amber-300", children: "Pendente" })), !cancelada && agendamento && !transporteRegistrado ? (_jsx("button", { type: "button", onClick: () => setTransporteBooking(agendamento), className: "inline-flex h-7 w-7 items-center justify-center rounded-md text-amber-700 hover:bg-amber-100 hover:text-amber-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400", title: t("painel.comercial.agendamentos.transporte.button"), "aria-label": t("painel.comercial.agendamentos.transporte.button"), children: _jsx(Truck, { className: "w-3.5 h-3.5" }) })) : null] }) })] })), _jsx("td", { className: "px-5 py-3", children: cancelada ? (_jsx("span", { className: "inline-flex items-center px-3 py-1.5 rounded-full text-xs font-semibold border bg-red-50 text-red-700 border-red-300", children: "Cancelado" })) : isExpedicao ? (_jsx("span", { className: `inline-flex items-center px-3 py-1.5 rounded-full text-xs font-semibold border ${expedicaoStatus === "expedido"
                                                                    ? "bg-green-50 text-green-700 border-green-300"
                                                                    : "bg-amber-50 text-amber-700 border-amber-300"}`, children: expedicaoStatus === "expedido"
                                                                    ? "Expedido"
                                                                    : "Aguardando" })) : (_jsxs("button", { type: "button", disabled: fiscalBusyId === s.id, onClick: () => requestFiscalToggle(s), className: `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer shadow-sm transition-all disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 active:scale-[0.97] ${isValidated
                                                                    ? "bg-green-50 text-green-700 border-green-300 hover:bg-green-100 hover:border-green-400 hover:shadow-md focus-visible:ring-green-400"
                                                                    : "bg-amber-50 text-amber-700 border-amber-300 hover:bg-amber-100 hover:border-amber-400 hover:shadow-md focus-visible:ring-amber-400"}`, title: isValidated
                                                                    ? "Clique para retornar a Pendente"
                                                                    : "Clique para marcar como Validado", children: [fiscalBusyId === s.id ? (_jsx(RefreshCw, { className: "w-3 h-3 animate-spin" })) : (_jsx(RefreshCw, { className: "w-3 h-3 opacity-70" })), fiscalBusyId === s.id
                                                                        ? "..."
                                                                        : isValidated
                                                                            ? "Validado"
                                                                            : "Pendente"] })) }), _jsx("td", { className: "px-5 py-3", children: _jsxs("div", { className: "flex items-center gap-1", children: [_jsx(RowActionButton, { onClick: () => {
                                                                            setViewSaida(s);
                                                                            if (trackNewFromPainel && isNew(s.id)) {
                                                                                markAsRead(s.id);
                                                                            }
                                                                        }, title: "Visualizar", children: _jsx(Eye, {}) }), !cancelada &&
                                                                        !(isExpedicao && expedicaoStatus === "expedido") ? (_jsx(RowActionButton, { onClick: () => navigate(`${basePath}/editar/${s.id}`), title: "Editar", children: _jsx(Pencil, {}) })) : null, !cancelada &&
                                                                        (!isModuloOperacional ||
                                                                            canExcluirSaidaNoModuloOperacional(s)) &&
                                                                        !(isExpedicao && expedicaoStatus === "expedido") ? (_jsx(RowActionButton, { tone: "danger", onClick: () => setDeleteId(s.id), title: "Cancelar ou excluir", children: _jsx(Trash2, {}) })) : null] }) })] })] }, s.id));
                                    })) })] }) }), _jsx(ServerPaginationBar, { page: page, pageSize: DEFAULT_PAGE_SIZE, total: filtered.length, onPageChange: setPage, disabled: loading, className: "px-5 border-t border-border shrink-0 bg-card", meta: _jsx(_Fragment, { children: _jsxs("span", { children: ["Itens filtrados:", " ", _jsx("span", { className: "font-medium text-foreground", children: filtered.length })] }) }) })] }), _jsx(SaidaViewDialog, { open: !!viewSaida, onClose: () => setViewSaida(null), saida: viewSaida, vasilhames: vasilhames, transbordos: transbordos, entradas: entradas, showRelatorioFiscal: !isExpedicao, showChecklistColumn: isExpedicao, showValidadeLacreColumns: isExpedicao, showWmsNokHighlight: !isExpedicao, checklistItems: isExpedicao
                    ? checklistItemsFromBooking(getAgendamentoDisplayFromIndex(agendamentoBySaidaId, viewSaida?.id), viewSaida?.id)
                    : null, agendamento: isExpedicao
                    ? getAgendamentoDisplayFromIndex(agendamentoBySaidaId, viewSaida?.id)
                    : null, highlightModule: isModuloOperacional ? operationalModule : null, onSaidaChange: (updated) => {
                    if (!updated?.id)
                        return;
                    setViewSaida(updated);
                    setSaidas((prev) => prev.map((row) => row.id === updated.id ? { ...row, ...updated } : row));
                    // Atualiza estoque/vasilhames após desvalidação individual.
                    loadData({ silent: true });
                } }), isExpedicao ? (_jsx(AgendamentoTransporteModal, { open: !!transporteBooking, onClose: () => setTransporteBooking(null), booking: transporteBooking, permissionPrefix: "painel_comercial_saida", onSave: handleSaveTransporte })) : null, !isExpedicao && (_jsx(AlertDialog, { open: !!fiscalConfirm, onOpenChange: (v) => !v && setFiscalConfirm(null), children: _jsxs(AlertDialogContent, { children: [_jsxs(AlertDialogHeader, { children: [_jsx(AlertDialogTitle, { children: fiscalConfirm?.enviar
                                        ? "Confirmar validação"
                                        : "Reverter validação" }), _jsx(AlertDialogDescription, { children: fiscalConfirm?.somenteGenerico
                                        ? fiscalConfirm?.enviar
                                            ? "Confirma a validação deste carregamento genérico? Nenhum saldo será baixado e nenhum item será registrado como saída."
                                            : "A validação será removida. Nenhum saldo é alterado, porque este carregamento não está cadastrado no sistema."
                                        : fiscalConfirm?.enviar
                                            ? fiscalConfirm?.somentePendentes
                                                ? "Há itens novos nesta saída. A baixa de estoque será feita só nos itens cadastrados. Carregamento genérico é validado sem baixa nem registro de saída. Os itens que já foram validados permanecem com o check de histórico."
                                                : "Confirma a validação desta saída? Itens cadastrados seguem a baixa atual. Carregamento genérico é validado sem baixa nem registro de saída."
                                            : isSaidaModuloPainel(fiscalConfirm?.saida)
                                                ? "Os saldos dos produtos deste módulo retornarão para o estoque. Carregamento genérico não altera saldo. O histórico de validação é preservado. Itens de outros módulos não são alterados."
                                                : "Tem certeza que deseja mudar o status dessa saída para Pendente? Os saldos dos produtos cadastrados retornarão ao estoque. Carregamento genérico não altera saldo. O histórico de validação é preservado." })] }), _jsxs(AlertDialogFooter, { children: [_jsx(AlertDialogCancel, { children: "Cancelar" }), _jsx(AlertDialogAction, { onClick: (e) => {
                                        e.preventDefault();
                                        confirmFiscalToggle();
                                    }, className: fiscalConfirm?.enviar
                                        ? "bg-green-600 hover:bg-green-700"
                                        : "bg-amber-600 hover:bg-amber-700", children: "Confirmar" })] })] }) })), _jsx(SaidaRemoverModal, { open: !!deleteId, saida: deleteTarget, busy: submitBusy, onClose: () => setDeleteId(null), onCancelarCarregamento: handleCancelarCarregamento, onExcluirDefinitivamente: handleDelete })] }));
}
