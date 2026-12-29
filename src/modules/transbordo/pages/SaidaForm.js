import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { entities } from "@transbordo/services/entities";
import { base44 } from "@industrializacao/api/base44Client";
import { useInternalAuth as useAuth } from "@/lib/InternalAuthContext";
import { ArrowLeft, Calendar, Plus, Save } from "lucide-react";
import { Button } from "@shared/components/ui/button";
import { Input } from "@shared/components/ui/input";
import { Label } from "@shared/components/ui/label";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import DateInputBr from "@transbordo/components/cadastro/DateInputBr";
import SaidaItemRow from "@transbordo/components/saida/SaidaItemRow";
import { listBloqueiosAtivos, peekBloqueiosAtivos, indexBloqueiosAtivos, getBloqueioVasilhame, saldoLivreAposBloqueioEmbalado, BLOQUEIOS_CHANGED_EVENT, } from "@shared/lib/bloqueiosSaldo";
import SaidaDestinoSelect from "@transbordo/components/saida/SaidaDestinoSelect";
import { normalizeDestino } from "@transbordo/lib/saidaDestinos";
import { formatMass, formatVolume, parseDensidade, roundMass, } from "@transbordo/lib/format";
import { todayDateInputValue } from "@/i18n/formatters";
import { resyncIndustrializacaoAfterSaidaEdit, resyncTransbordoStockAfterSaidaEdit, } from "@transbordo/lib/saidaFiscal";
import { comCompensacao } from "@shared/lib/compensacao";
import { clearSaidaLeituras } from "@transbordo/lib/saidaNovas";
import { allocateSaidaCodigo } from "@transbordo/lib/allocateBusinessCodes";
import { buildReservaChave } from "@painel/lib/materialReservas";
import { allocateFifoEstoqueLote, chaveFromEntradaEmbalado, getAvailableSaldoLote as calcAvailableSaldoLote, quantidadeItemParaEstoque, } from "@painel/lib/saidaEmbaladoLotes";
import { rpcSalvarSaidaComReserva, validarItensEmbalado, } from "@painel/lib/saidaReservas";
import { loadTransbordoWorkspaceLists, patchTransbordoWorkspaceSaida, peekTransbordoWorkspaceLists, } from "@transbordo/services/transbordoWorkspace";
import { emitSaidaChanged } from "@transbordo/lib/saidaSync";
import { listAllAjustesManuaisComAviso } from "@transbordo/lib/estoqueAjusteManual";
import { promoverProdutosPorIds } from "@transbordo/lib/cadastroProdutosCentral";
import { listTankas } from "@transbordo/lib/cadastroTankaCentral";
import { ENCAIXE_HORARIO, cancelSaidaAgendamento, } from "@painel/lib/agendamentosCarregamento";
import AgendamentoPosSaidaModal from "@painel/components/comercial/AgendamentoPosSaidaModal";
import { ORIGEM_TRANSBORDO, ORIGEM_INDUSTRIALIZACAO, MODULO_SAIDA_CHEMFLOW, TIPO_EMBALADO, TIPO_CONVENCIONAL, TIPO_IND_VASILHAME, TIPO_IND_RETORNO_MP, emptySaidaItem, isItemSaidaVazio, isTanqueVazioItem, descricaoCarregamentoGenerico, tanqueVazioTemIdentificacao, newSaidaItemUid, resolveItemOrigem, itemFoiBaixado, saidaItemChave, isSaidaValidadaNoModulo, isSaidaModuloPainel, calcSaidaQuantidadeTotal, } from "@transbordo/lib/saidaOrigem";
import { aplicarHistoricoHerdado, buildHistoricoTanqueKeySet, consumirHistoricoTanquesHerdados, itemTemHistoricoHerdavel, listHistoricoTanquePendentes, publicarHistoricoTanquesRemovidos, } from "@transbordo/lib/saidaValidacaoHistoricoTanque";
import { isDestinoEmbalagemUnitaria } from "@transbordo/lib/tiposEmbalagem";
import { isUnitPackagingType } from "@industrializacao/lib/packagingTypes";
import { healSaidaVolumesFromVasilhames } from "@transbordo/lib/vasilhameComposicao";
import { useSubmitGuard } from "@/shared/hooks/useSubmitGuard";
import { buildSaidaClienteOptions, uniqueClientesByNome, } from "@painel/lib/recebimentoCatalog";
import { listNomesClientesIndustrializacao, persistClienteSelecionado, } from "@painel/lib/saidaClientes";
import { sumPendenteVasilhameSaida, sumPendenteContainerSaida, } from "@painel/lib/saidaReservas";
import { computeEstoqueSaldo, createEstoqueSaldoContext, hydrateEstoqueFiscal, } from "@transbordo/lib/estoqueSaldo";
import { resolveTipoRecebimentoEstoque } from "@transbordo/lib/tipoRecebimento";
/** Data local de hoje em yyyy-mm-dd (evita deslocamento UTC). */
const todayStr = () => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
};
const DEFAULT_BASE_PATH = "/chemflow/saida";
/**
 * Formulário de criação/edição de saída.
 * `basePath` permite reutilizar a mesma UI no Painel / Industrialização.
 * `enableMultiOrigem` habilita seleção Industrialização + Transbordo por item.
 * `lockedOrigem` força um módulo (esconde seletor) e carrega as fontes correspondentes.
 * `moduloOrigem` grava em `t_saidas.modulo_origem` (chemflow | painel | industrializacao).
 * `onCreateSuccess` (opcional) é chamado após criar uma nova saída, em vez de navegar.
 * `enableAgendamentoEdit` mostra o botão Agendamento na edição (Painel Comercial).
 */
export default function SaidaForm({ basePath = DEFAULT_BASE_PATH, enableMultiOrigem = false, lockedOrigem = null, moduloOrigem = MODULO_SAIDA_CHEMFLOW, onCreateSuccess = null, enableAgendamentoEdit = false, } = {}) {
    const { id } = useParams();
    const navigate = useNavigate();
    const { user } = useAuth();
    const isEdit = !!id;
    // Comercial (nova): data programada vem do modal de agendamento pós-salvar.
    const scheduleAfterCreate = !isEdit && typeof onCreateSuccess === "function";
    // Comercial: data programada só via modal de agendamento (criar ou editar).
    const usesAgendamentoModal = scheduleAfterCreate || enableAgendamentoEdit;
    const defaultOrigem = lockedOrigem || ORIGEM_TRANSBORDO;
    const loadIndData = enableMultiOrigem || lockedOrigem === ORIGEM_INDUSTRIALIZACAO;
    const showOrigemSelector = enableMultiOrigem && !lockedOrigem;
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const { busy: submitBusy, run: runSubmit } = useSubmitGuard();
    const [entradas, setEntradas] = useState([]);
    const [vasilhames, setVasilhames] = useState([]);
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
    const [containersInd, setContainersInd] = useState([]);
    const [stocksInd, setStocksInd] = useState([]);
    const [movementsInd, setMovementsInd] = useState([]);
    const [clientes, setClientes] = useState([]);
    const [saidas, setSaidas] = useState([]);
    const [reservas, setReservas] = useState([]);
    const [historicoPendentes, setHistoricoPendentes] = useState([]);
    const [editingSaida, setEditingSaida] = useState(null);
    const [agendamentoOpen, setAgendamentoOpen] = useState(false);
    const [agendamentoPendente, setAgendamentoPendente] = useState(null);
    const [agendamentoRemocaoPendente, setAgendamentoRemocaoPendente] = useState(false);
    const [collapsedByIndex, setCollapsedByIndex] = useState({});
    const [formData, setFormData] = useState({
        cliente_id: "",
        cliente_nome: "",
        destino: "",
        data_solicitacao: todayStr(),
        data_programada: "",
        pedido_cliente: "",
        observacoes: "",
        itens: [emptySaidaItem(defaultOrigem)],
    });
    const historicoTanqueKeys = useMemo(() => buildHistoricoTanqueKeySet({ pendentes: historicoPendentes }), [historicoPendentes]);
    // Se a Saída A for salva em outra aba, atualiza órfãos ao focar o formulário (throttled 30s).
    const lastHistoricoFocusRef = useRef(0);
    useEffect(() => {
        const refreshHistorico = () => {
            const now = Date.now();
            if (now - lastHistoricoFocusRef.current < 30_000)
                return;
            lastHistoricoFocusRef.current = now;
            listHistoricoTanquePendentes()
                .then((rows) => setHistoricoPendentes(rows || []))
                .catch(() => { });
        };
        window.addEventListener("focus", refreshHistorico);
        return () => window.removeEventListener("focus", refreshHistorico);
    }, []);
    // Garante reservas do lote selecionado apenas se a carga global ainda não cobriu o lote.
    const fetchedLotesReservasRef = useRef(new Set());
    const globalReservasCompleteRef = useRef(false);
    const lotesEmbaladoKey = useMemo(() => {
        const lotes = (formData.itens || [])
            .filter((i) => i?.tipo === TIPO_EMBALADO && String(i.lote || "").trim())
            .map((i) => String(i.lote).trim());
        return [...new Set(lotes)].sort().join("|");
    }, [formData.itens]);
    useEffect(() => {
        if (!lotesEmbaladoKey || globalReservasCompleteRef.current)
            return undefined;
        const lotes = lotesEmbaladoKey
            .split("|")
            .filter((lote) => lote && !fetchedLotesReservasRef.current.has(lote));
        if (lotes.length === 0)
            return undefined;
        let cancelled = false;
        (async () => {
            try {
                const batches = await Promise.all(lotes.map(async (lote) => {
                    fetchedLotesReservasRef.current.add(lote);
                    const [byLote, byChave] = await Promise.all([
                        entities.materialReservas
                            .filter({ lote, status: "ativa" })
                            .catch(() => []),
                        entities.materialReservas
                            .listPage({
                            filters: { status: "ativa" },
                            ilike: { chave: `||${lote}||` },
                            pageSize: 200,
                            sort: "-created_at",
                        })
                            .then((res) => res?.rows || [])
                            .catch(() => []),
                    ]);
                    return [...(byLote || []), ...(byChave || [])];
                }));
                if (cancelled)
                    return;
                const extra = batches.flat().filter((r) => r?.id);
                if (extra.length === 0)
                    return;
                setReservas((prev) => {
                    const byId = new Map((prev || []).map((r) => [String(r.id), r]));
                    let changed = false;
                    for (const row of extra) {
                        const id = String(row.id);
                        const prevRow = byId.get(id);
                        if (!prevRow) {
                            byId.set(id, row);
                            changed = true;
                        }
                        else {
                            byId.set(id, { ...prevRow, ...row });
                            changed = true;
                        }
                    }
                    return changed ? [...byId.values()] : prev;
                });
            }
            catch (err) {
                console.error("[SaidaForm] Falha ao carregar reservas do lote:", err);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [lotesEmbaladoKey]);
    useEffect(() => {
        if (historicoTanqueKeys.size === 0)
            return;
        setFormData((prev) => {
            let changed = false;
            const itens = prev.itens.map((item) => {
                const next = aplicarHistoricoHerdado(item, historicoTanqueKeys);
                if (next !== item)
                    changed = true;
                return next;
            });
            return changed ? { ...prev, itens } : prev;
        });
    }, [historicoTanqueKeys]);
    useEffect(() => {
        let cancelled = false;
        const mapItensEdicao = (saida) => {
            const raw = saida?.itens || [];
            if (raw.length === 0)
                return [emptySaidaItem(defaultOrigem)];
            return raw.map((it) => {
                const origem = resolveItemOrigem(it);
                const merged = {
                    ...emptySaidaItem(origem),
                    ...it,
                    origem,
                    item_uid: String(it.item_uid || "").trim() || newSaidaItemUid(),
                    tanque_vazio: Boolean(it.tanque_vazio),
                    descricao_carregamento: it.tanque_vazio
                        ? descricaoCarregamentoGenerico(it)
                        : "",
                };
                // Placeholders vazios nunca ficam travados — mesmo se uma validação
                // anterior tiver gravado validado:true por engano (ex.: S346).
                if (isItemSaidaVazio(it)) {
                    merged.validado = false;
                }
                else if (it.validado === true || it.validado === false) {
                    // Trava/exclusão: estado explícito (não herdar false do emptySaidaItem).
                    merged.validado = it.validado;
                }
                else {
                    merged.validado = itemFoiBaixado(it, saida);
                }
                return merged;
            });
        };
        const hydrateEstoqueRows = (ents, transList, saics, vascs, ajustesList = []) => {
            const saldoCtx = createEstoqueSaldoContext(transList || [], saics || [], vascs || [], ajustesList || [], ents || []);
            return (ents || []).map((e) => {
                const hydrated = hydrateEstoqueFiscal(e);
                const isEmbalado = resolveTipoRecebimentoEstoque(hydrated) === "embalado";
                return {
                    ...hydrated,
                    embalado: isEmbalado || Boolean(hydrated.embalado),
                    saldo_atual: computeEstoqueSaldo(hydrated, transList || [], saics || [], vascs || [], saldoCtx),
                };
            });
        };
        const load = async () => {
            try {
                // 1) Dispara saída (se edição) em paralelo com workspace + complementos (sem waterfall).
                let loadedEditingSaida = null;
                const saidaPromise = id
                    ? entities.saidas.get(id).then((saida) => {
                        loadedEditingSaida = saida;
                        if (cancelled || !saida)
                            return saida;
                        setEditingSaida(saida);
                        const itens = mapItensEdicao(saida);
                        setAgendamentoPendente(null);
                        setAgendamentoRemocaoPendente(false);
                        setFormData({
                            cliente_id: saida.cliente_id || "",
                            cliente_nome: saida.cliente_nome || "",
                            destino: normalizeDestino(saida.destino),
                            data_solicitacao: saida.data_solicitacao || todayStr(),
                            data_programada: saida.data_programada || "",
                            pedido_cliente: saida.pedido_cliente || "",
                            observacoes: saida.observacoes || "",
                            itens,
                        });
                        const collapsed = {};
                        itens.forEach((_, i) => {
                            collapsed[i] = true;
                        });
                        setCollapsedByIndex(collapsed);
                        setLoading(false);
                        return saida;
                    })
                    : Promise.resolve(null);
                // 2) Workspace em cache (vindo da listagem) pintado imediatamente enquanto valida em paralelo.
                const cached = peekTransbordoWorkspaceLists();
                if (cached && !cancelled) {
                    setVasilhames(cached.vasilhames || []);
                    setSaidas(cached.saidas || []);
                    setEntradas(hydrateEstoqueRows(cached.estoque, cached.transbordos, cached.saidas, cached.vasilhames));
                }
                const [workspace, cliens, reservasList, historicoList, ajustesList] = await Promise.all([
                    loadTransbordoWorkspaceLists(),
                    entities.clientes.list().catch(() => []),
                    entities.materialReservas
                        .filter({ status: "ativa" })
                        .catch(() => []),
                    listHistoricoTanquePendentes().catch(() => []),
                    listAllAjustesManuaisComAviso(),
                    saidaPromise,
                ]);
                if (cancelled)
                    return;
                const ents = workspace.estoque;
                const vascs = workspace.vasilhames;
                const saics = workspace.saidas || [];
                const transList = workspace.transbordos || [];
                // Reidrata sempre que houver ajustes manuais (cache inicial não os tinha) ou novo snapshot.
                if (!cached || workspace !== cached || (ajustesList && ajustesList.length > 0)) {
                    setEntradas(hydrateEstoqueRows(ents, transList, saics, vascs, ajustesList || []));
                    setVasilhames(vascs);
                    setSaidas(saics);
                }
                if (Array.isArray(reservasList) && reservasList.length < 19500) {
                    globalReservasCompleteRef.current = true;
                }
                setReservas(reservasList || []);
                setHistoricoPendentes(historicoList || []);
                setClientes(uniqueClientesByNome(cliens));
                // Formulário liberado sem esperar Industrialização (containers/stocks).
                if (!cancelled)
                    setLoading(false);
                if (loadIndData) {
                    // Roda carga Ind + união de clientes em paralelo (sem waterfall sequencial)
                    const [indResult, clientExtrasResult] = await Promise.allSettled([
                        Promise.all([
                            base44.entities.Container.list("-created_date", 2000),
                            base44.entities.RawMaterialStock.list("-created_date", 1000),
                            base44.entities.StockMovement.list("-movement_date", 1000),
                        ]),
                        Promise.all([
                            listNomesClientesIndustrializacao(),
                            entities.produtos
                                .list("produto", { select: "cliente_nome" })
                                .catch(() => []),
                            listTankas({ select: "id, cliente_nome" }).catch(() => []),
                        ]),
                    ]);
                    if (cancelled)
                        return;
                    if (indResult.status === "fulfilled") {
                        const [containers, stocks, movements] = indResult.value;
                        setContainersInd(Array.isArray(containers) ? containers : []);
                        setStocksInd(Array.isArray(stocks) ? stocks : []);
                        setMovementsInd(Array.isArray(movements) ? movements : []);
                        // Alinha volume das linhas Ind. ao tanque atual reutilizando a saída já carregada.
                        if (id && loadedEditingSaida && !cancelled) {
                            try {
                                const healed = await healSaidaVolumesFromVasilhames({
                                    saidas: [loadedEditingSaida],
                                    vasilhames: vascs || [],
                                    containers: Array.isArray(containers) ? containers : [],
                                    transbordos: transList || [],
                                });
                                const next = (healed.saidas || [])[0];
                                if (next && (healed.updates || []).length > 0 && !cancelled) {
                                    setEditingSaida(next);
                                    const itensHealed = mapItensEdicao(next);
                                    setFormData((prev) => ({
                                        ...prev,
                                        itens: itensHealed,
                                    }));
                                }
                            }
                            catch (err) {
                                console.error("[SaidaForm] Falha ao alinhar volume dos containers:", err);
                            }
                        }
                    }
                    else if (!cancelled) {
                        setContainersInd([]);
                        setStocksInd([]);
                        setMovementsInd([]);
                        setError("Dados da Industrialização não carregaram. Recarregue a página ou verifique a conexão.");
                    }
                    if (clientExtrasResult.status === "fulfilled") {
                        const [nomesInd, produtos, tankas] = clientExtrasResult.value;
                        setClientes(buildSaidaClienteOptions(cliens, [
                            ...(nomesInd || []),
                            ...(produtos || []).map((p) => p.cliente_nome),
                            ...(tankas || []).map((t) => t.cliente_nome),
                            ...(ents || []).map((e) => e.cliente_nome),
                            ...(vascs || []).map((v) => v.cliente_nome),
                        ]));
                    }
                    else {
                        console.error("[SaidaForm] Falha ao unir clientes:", clientExtrasResult.reason);
                    }
                }
            }
            catch {
                if (!cancelled)
                    setError("Erro ao carregar dados.");
            }
            finally {
                if (!cancelled)
                    setLoading(false);
            }
        };
        load();
        return () => {
            cancelled = true;
        };
    }, [id, loadIndData, defaultOrigem]);
    const sameId = (a, b) => Boolean(a) && Boolean(b) && String(a) === String(b);
    // Volume/saldo já baixado nesta saída volta para a conta, senão o tanque
    // expedido (saldo 0) impede salvar a inclusão de outro item.
    const creditoBaixado = (match, field) => {
        if (!editingSaida)
            return 0;
        let total = 0;
        for (const item of editingSaida.itens || []) {
            if (!match(item) || !itemFoiBaixado(item, editingSaida))
                continue;
            total += Number(item[field]) || 0;
        }
        return total;
    };
    // Sempre devolve o que esta saída já baixou: o formulário reinsere esses
    // itens e precisa enxergar o saldo pré-baixa para incluir novas linhas
    // (ex.: lote com 44 kg restantes + 44 kg já validados na mesma S258).
    const aplicarCredito = (saldo, credito) => credito > 0 ? saldo + credito : saldo;
    const creditoBaixadoEstoque = (entradaId) => {
        if (!editingSaida)
            return 0;
        let total = 0;
        for (const item of editingSaida.itens || []) {
            if (item.tipo !== TIPO_EMBALADO && item.tipo !== "embalado")
                continue;
            if (!itemFoiBaixado(item, editingSaida))
                continue;
            total += quantidadeItemParaEstoque(item, entradaId);
        }
        return total;
    };
    const getEntradaSaldoBruto = (entradaId) => {
        const entrada = entradas.find((e) => sameId(e.id, entradaId));
        let saldo = Number(entrada?.saldo_atual) || 0;
        saldo = aplicarCredito(saldo, creditoBaixadoEstoque(entradaId));
        // Saída embalada só pode usar o saldo livre (físico − bloqueado no pátio).
        return saldoLivreAposBloqueioEmbalado(bloqueiosIndex, entrada, saldo);
    };
    const getAvailableSaldo = (entradaId, currentIndex) => {
        let saldo = getEntradaSaldoBruto(entradaId);
        formData.itens.forEach((item, i) => {
            if (i === currentIndex)
                return;
            if (item.tipo !== TIPO_EMBALADO)
                return;
            const usado = quantidadeItemParaEstoque({
                ...item,
                // Sem alocação persistida ainda: debita a linha inteira no entrada_id.
                estoque_alocacoes: Array.isArray(item.estoque_alocacoes) && item.estoque_alocacoes.length > 0
                    ? item.estoque_alocacoes
                    : null,
            }, entradaId);
            // quantidadeItemParaEstoque com alocacoes=null só conta se entrada_id bate;
            // para itens só com entrada_id, usa quantidade_solicitada.
            if (Array.isArray(item.estoque_alocacoes) && item.estoque_alocacoes.length > 0) {
                saldo -= usado;
            }
            else if (sameId(item.entrada_id, entradaId)) {
                saldo -= Number(item.quantidade_solicitada) || 0;
            }
        });
        return saldo;
    };
    const getAvailableSaldoLote = (chave, currentIndex) => calcAvailableSaldoLote({
        entradas,
        itens: formData.itens,
        currentIndex,
        chave,
        clienteId: formData.cliente_id,
        clienteNome: formData.cliente_nome,
        getEntradaSaldo: getEntradaSaldoBruto,
    });
    const getAvailableVolume = (vasilhameId, currentIndex) => {
        const v = vasilhames.find((x) => sameId(x.id, vasilhameId));
        let vol = Number(v?.volume) || 0;
        vol = aplicarCredito(vol, creditoBaixado((item) => (item.tipo === TIPO_CONVENCIONAL || item.tipo === "convencional") &&
            sameId(item.vasilhame_id, vasilhameId), "volume_solicitado"));
        // Residual de embalagens unitárias: desconta só o volume de outras saídas pendentes.
        const pendente = sumPendenteVasilhameSaida(saidas, vasilhameId, {
            excludeSaidaId: id || editingSaida?.id || null,
        });
        vol -= pendente.volume || 0;
        formData.itens.forEach((item, i) => {
            if (i !== currentIndex &&
                item.tipo === TIPO_CONVENCIONAL &&
                sameId(item.vasilhame_id, vasilhameId)) {
                vol -= item.volume_solicitado || 0;
            }
        });
        return vol;
    };
    const getAvailableContainerVolume = (containerId, currentIndex) => {
        const c = containersInd.find((x) => sameId(x.id, containerId));
        let vol = Number(c?.volume) || 0;
        vol = aplicarCredito(vol, creditoBaixado((item) => item.tipo === TIPO_IND_VASILHAME && sameId(item.container_id, containerId), "volume_solicitado"));
        const pendente = sumPendenteContainerSaida(saidas, containerId, {
            excludeSaidaId: id || editingSaida?.id || null,
        });
        vol -= pendente.volume || 0;
        formData.itens.forEach((item, i) => {
            if (i !== currentIndex &&
                item.tipo === TIPO_IND_VASILHAME &&
                sameId(item.container_id, containerId)) {
                vol -= item.volume_solicitado || 0;
            }
        });
        return vol;
    };
    const getAvailableStockSaldo = (stockId, currentIndex) => {
        const s = stocksInd.find((x) => sameId(x.id, stockId));
        let saldo = Number(s?.current_stock) || 0;
        saldo = aplicarCredito(saldo, creditoBaixado((item) => item.tipo === TIPO_IND_RETORNO_MP &&
            sameId(item.stock_id, stockId) &&
            !item.movement_id, "quantidade_solicitada"));
        formData.itens.forEach((item, i) => {
            if (i !== currentIndex &&
                item.tipo === TIPO_IND_RETORNO_MP &&
                sameId(item.stock_id, stockId) &&
                !item.movement_id) {
                saldo -= item.quantidade_solicitada || 0;
            }
        });
        return saldo;
    };
    const originalPorChave = () => {
        const map = new Map();
        for (const item of editingSaida?.itens || []) {
            const chave = saidaItemChave(item);
            if (chave && !map.has(chave))
                map.set(chave, item);
        }
        return map;
    };
    const findOriginalItemEdicao = (item) => {
        if (!editingSaida || !item)
            return null;
        const uid = String(item.item_uid || "").trim();
        if (uid) {
            const byUid = (editingSaida.itens || []).find((it) => String(it.item_uid || "").trim() === uid);
            if (byUid && !isItemSaidaVazio(byUid))
                return byUid;
        }
        const chave = saidaItemChave(item);
        if (!chave)
            return null;
        return ((editingSaida.itens || []).find((it) => saidaItemChave(it) === chave) ||
            null);
    };
    /**
     * Na edição, o que já estava gravado nesta saída continua salvável mesmo
     * se o saldo atual ficou abaixo do pedido (ex.: tanque ajustado depois).
     * Item novo ou aumento de quantidade ainda precisa caber no disponível.
     */
    const quantidadePreservadaNaEdicao = (item, sameSource, field) => {
        const original = findOriginalItemEdicao(item);
        if (!original || !sameSource(item, original))
            return 0;
        return Number(original[field]) || 0;
    };
    const excedeDisponivelNaEdicao = (solicitado, disponivel, preservado) => {
        const asked = Number(solicitado) || 0;
        const available = Number(disponivel) || 0;
        const kept = Number(preservado) || 0;
        if (asked <= available)
            return false;
        if (kept > 0 && asked <= kept)
            return false;
        const extra = Math.max(0, asked - kept);
        const room = Math.max(0, available - kept);
        return extra > room;
    };
    /**
     * Trava só o item que já foi baixado — não o lote/entrada inteiro.
     * Dois embalados no mesmo lote compartilham `emb:entrada_id`; item novo
     * (uid novo / validado:false) deve permanecer editável e excluível.
     */
    const itemTravado = (item) => {
        if (!editingSaida || !item)
            return false;
        // Linhas "Aguardando Informações" permanecem editáveis mesmo com a
        // saída já validada — o usuário pode completar o produto sem desvalidar.
        if (isItemSaidaVazio(item))
            return false;
        if (item.validado === false)
            return false;
        if (item.validado === true)
            return true;
        const uid = String(item.item_uid || "").trim();
        if (uid) {
            const byUid = (editingSaida.itens || []).find((it) => String(it.item_uid || "").trim() === uid);
            // uid só existe no formulário → item adicionado na edição
            if (!byUid)
                return false;
            return itemFoiBaixado(byUid, editingSaida);
        }
        const chave = saidaItemChave(item);
        if (!chave)
            return false;
        const original = originalPorChave().get(chave);
        return Boolean(original && itemFoiBaixado(original, editingSaida));
    };
    const updateItem = (index, updated) => {
        const withHistorico = aplicarHistoricoHerdado(updated, historicoTanqueKeys);
        setFormData((prev) => {
            const anterior = prev.itens[index];
            // Placeholder que acabou de receber produto: pendente de validação.
            const nextItem = anterior &&
                isItemSaidaVazio(anterior) &&
                !isItemSaidaVazio(withHistorico)
                ? { ...withHistorico, validado: false }
                : withHistorico;
            return {
                ...prev,
                itens: prev.itens.map((it, i) => (i === index ? nextItem : it)),
            };
        });
    };
    const addItem = () => {
        const prevLen = formData.itens.length;
        const map = { 0: false };
        for (let i = 0; i < prevLen; i++)
            map[i + 1] = true;
        setCollapsedByIndex(map);
        const next = emptySaidaItem(defaultOrigem);
        if (!next.item_uid)
            next.item_uid = newSaidaItemUid();
        setFormData((prev) => ({
            ...prev,
            itens: [next, ...prev.itens],
        }));
    };
    const removeItem = (index) => {
        if (itemTravado(formData.itens[index]))
            return;
        setFormData((prev) => ({
            ...prev,
            itens: prev.itens.filter((_, i) => i !== index),
        }));
        setCollapsedByIndex((prev) => {
            const entries = Object.entries(prev)
                .map(([k, v]) => [Number(k), v])
                .filter(([k]) => k !== index)
                .map(([k, v]) => [k > index ? k - 1 : k, v]);
            return Object.fromEntries(entries);
        });
    };
    const generateCodigo = async () => allocateSaidaCodigo(saidas);
    const handleSave = () => runSubmit(async () => {
        setError("");
        if (!formData.cliente_id) {
            setError("Selecione um cliente.");
            return;
        }
        if (!formData.data_solicitacao?.trim()) {
            setError("Informe a data da solicitação.");
            return;
        }
        if (!usesAgendamentoModal && !formData.data_programada?.trim()) {
            setError("Informe a data programada.");
            return;
        }
        // Saída pendente (ainda sem baixa) pode ser salva sem produtos: o horário é
        // reservado agora e os tanques/produtos entram depois, via edição.
        // Saída já validada exige produtos, pois o estoque já foi baixado.
        const itensPreenchidos = formData.itens.filter((it) => !isItemSaidaVazio(it));
        if (editingSaida) {
            const chavesAtuais = new Set(itensPreenchidos.map((item) => saidaItemChave(item)).filter(Boolean));
            const removeuValidado = (editingSaida.itens || []).some((item) => {
                const chave = saidaItemChave(item);
                return chave && itemFoiBaixado(item, editingSaida) && !chavesAtuais.has(chave);
            });
            if (removeuValidado) {
                setError("Não é possível remover um item já validado. Desvalide o item no modal Visualizar da tela de Saída, ou altere a carga para Pendente.");
                return;
            }
        }
        if (editingSaida?.enviado_ao_fiscal && itensPreenchidos.length === 0) {
            setError("Adicione pelo menos um produto.");
            return;
        }
        // Impede carregamento de tanques/vasilhames bloqueados.
        for (const it of itensPreenchidos) {
            if (it.tipo === TIPO_CONVENCIONAL && it.vasilhame_id) {
                const bloq = getBloqueioVasilhame(bloqueiosIndex, it.vasilhame_id);
                if (bloq) {
                    const placaLabel = it.vasilhame_placa || it.vasilhame_id;
                    setError(`O tanque ${placaLabel} está bloqueado e não pode ser selecionado para carregamento.${bloq.motivoTexto ? ` Motivo: ${bloq.motivoTexto}` : ""}`);
                    return;
                }
            }
        }
        // Remoção de agendamento: grava só data_programada + cancela o slot.
        // Não revalida saldo — saída validada já baixou estoque e o saldo físico
        // fica 0, o que bloquearia indevidamente a exclusão do horário.
        if (editingSaida?.id && agendamentoRemocaoPendente) {
            setSaving(true);
            try {
                const clientePersistido = await persistClienteSelecionado(formData.cliente_id, formData.cliente_nome);
                if (!clientePersistido.id) {
                    setError("Selecione um cliente.");
                    setSaving(false);
                    return;
                }
                await cancelSaidaAgendamento({
                    saida: editingSaida,
                    clearDataProgramada: false,
                });
                const data = {
                    cliente_id: clientePersistido.id,
                    cliente_nome: clientePersistido.nome || formData.cliente_nome,
                    destino: normalizeDestino(formData.destino) || null,
                    data_solicitacao: formData.data_solicitacao,
                    data_programada: null,
                    pedido_cliente: String(formData.pedido_cliente || "").trim() || null,
                    observacoes: formData.observacoes,
                    // Mantém os itens já persistidos — sem realocar estoque.
                    itens: editingSaida.itens || itensPreenchidos,
                    quantidade_total: editingSaida.quantidade_total ??
                        calcSaidaQuantidadeTotal(editingSaida.itens || itensPreenchidos),
                    usuario_criador: editingSaida.usuario_criador || user?.nome || "",
                    usuario_responsavel: user?.nome || "",
                    codigo: editingSaida.codigo,
                    modulo_origem: editingSaida.modulo_origem || moduloOrigem || MODULO_SAIDA_CHEMFLOW,
                };
                await entities.saidas.update(editingSaida.id, data);
                const syncedCancel = {
                    ...editingSaida,
                    ...data,
                    id: editingSaida.id,
                };
                patchTransbordoWorkspaceSaida(syncedCancel);
                emitSaidaChanged({ eventType: "UPDATE", saida: syncedCancel });
                navigate(basePath);
            }
            catch (err) {
                setError(err?.message || "Erro ao remover agendamento. Tente novamente.");
            }
            setSaving(false);
            return;
        }
        for (let i = 0; i < formData.itens.length; i++) {
            const item = formData.itens[i];
            if (isItemSaidaVazio(item))
                continue;
            if (isTanqueVazioItem(item)) {
                if (!tanqueVazioTemIdentificacao(item)) {
                    setError(`Item ${i + 1}: informe o que será carregado.`);
                    return;
                }
                continue;
            }
            const origem = resolveItemOrigem(item);
            if (showOrigemSelector && !origem) {
                setError(`Item ${i + 1}: selecione o módulo (Industrialização ou Transbordo).`);
                return;
            }
            if (item.tipo === TIPO_EMBALADO) {
                if (!item.entrada_id) {
                    setError(`Item ${i + 1}: selecione um produto e lote.`);
                    return;
                }
                if (!item.quantidade_solicitada || item.quantidade_solicitada <= 0) {
                    setError(`Item ${i + 1}: informe a quantidade solicitada.`);
                    return;
                }
                const entradaRef = entradas.find((e) => sameId(e.id, item.entrada_id)) || null;
                const um = entradaRef?.unidade_medida || item.unidade || "kg";
                const chave = item.reserva_chave ||
                    chaveFromEntradaEmbalado(entradaRef, {
                        clienteId: formData.cliente_id,
                        clienteNome: formData.cliente_nome,
                        unidadeFallback: um,
                    });
                const available = getAvailableSaldoLote(chave, i);
                const preservado = quantidadePreservadaNaEdicao(item, (atual, original) => {
                    const originalChave = original.reserva_chave ||
                        chaveFromEntradaEmbalado(entradas.find((e) => sameId(e.id, original.entrada_id)) || null, {
                            clienteId: formData.cliente_id,
                            clienteNome: formData.cliente_nome,
                            unidadeFallback: original.unidade || um,
                        });
                    return ((chave && originalChave === chave) ||
                        sameId(original.entrada_id, atual.entrada_id));
                }, "quantidade_solicitada");
                if (excedeDisponivelNaEdicao(item.quantidade_solicitada, available, preservado)) {
                    const fmt = String(um).toLowerCase() === "l" ||
                        String(um).toLowerCase() === "lt" ||
                        String(um).toLowerCase() === "litro" ||
                        String(um).toLowerCase() === "litros"
                        ? formatVolume
                        : formatMass;
                    setError(`Item ${i + 1}: quantidade solicitada maior que o saldo disponível (${fmt(available)} ${um}).`);
                    return;
                }
            }
            else if (item.tipo === TIPO_CONVENCIONAL) {
                if (!item.produto_id && !item.produto_nome) {
                    setError(`Item ${i + 1}: selecione o produto.`);
                    return;
                }
                if (!item.vasilhame_id) {
                    setError(showOrigemSelector
                        ? `Item ${i + 1}: selecione a embalagem.`
                        : `Item ${i + 1}: selecione um vasilhame.`);
                    return;
                }
                if (isDestinoEmbalagemUnitaria(item.tipo_embalagem) &&
                    !(Number(item.quantidade_embalagens) > 0)) {
                    setError(`Item ${i + 1}: informe a quantidade de embalagens.`);
                    return;
                }
                if (!item.volume_solicitado || item.volume_solicitado <= 0) {
                    setError(`Item ${i + 1}: informe o volume solicitado.`);
                    return;
                }
                const available = getAvailableVolume(item.vasilhame_id, i);
                const preservado = quantidadePreservadaNaEdicao(item, (atual, original) => (original.tipo === TIPO_CONVENCIONAL ||
                    original.tipo === "convencional") &&
                    sameId(original.vasilhame_id, atual.vasilhame_id), "volume_solicitado");
                if (excedeDisponivelNaEdicao(item.volume_solicitado, available, preservado)) {
                    setError(`Item ${i + 1}: volume solicitado maior que o disponível (${formatVolume(available)} L).`);
                    return;
                }
            }
            else if (item.tipo === TIPO_IND_VASILHAME) {
                if (!item.container_id) {
                    setError(showOrigemSelector
                        ? `Item ${i + 1}: selecione a embalagem.`
                        : `Item ${i + 1}: selecione um vasilhame da Industrialização.`);
                    return;
                }
                if (isUnitPackagingType(item.container_type) &&
                    !(Number(item.quantidade_embalagens) > 0)) {
                    setError(`Item ${i + 1}: informe a quantidade de embalagens.`);
                    return;
                }
                if (!item.volume_solicitado || item.volume_solicitado <= 0) {
                    setError(`Item ${i + 1}: informe o volume solicitado.`);
                    return;
                }
                const available = getAvailableContainerVolume(item.container_id, i);
                const preservado = quantidadePreservadaNaEdicao(item, (atual, original) => original.tipo === TIPO_IND_VASILHAME &&
                    sameId(original.container_id, atual.container_id), "volume_solicitado");
                if (excedeDisponivelNaEdicao(item.volume_solicitado, available, preservado)) {
                    setError(`Item ${i + 1}: volume solicitado maior que o disponível (${formatVolume(available)} L).`);
                    return;
                }
            }
            else if (item.tipo === TIPO_IND_RETORNO_MP) {
                if (!item.stock_id && !item.movement_id) {
                    setError(`Item ${i + 1}: selecione um retorno de MP não aplicada.`);
                    return;
                }
                if (!item.quantidade_solicitada || item.quantidade_solicitada <= 0) {
                    setError(`Item ${i + 1}: informe a quantidade solicitada.`);
                    return;
                }
                if (item.stock_id && !item.movement_id) {
                    const available = getAvailableStockSaldo(item.stock_id, i);
                    const preservado = quantidadePreservadaNaEdicao(item, (atual, original) => original.tipo === TIPO_IND_RETORNO_MP &&
                        sameId(original.stock_id, atual.stock_id) &&
                        !original.movement_id, "quantidade_solicitada");
                    if (excedeDisponivelNaEdicao(item.quantidade_solicitada, available, preservado)) {
                        setError(`Item ${i + 1}: quantidade maior que o saldo disponível (${formatMass(available)} ${item.unidade || "kg"}).`);
                        return;
                    }
                }
            }
            else {
                setError(`Item ${i + 1}: tipo inválido.`);
                return;
            }
        }
        setSaving(true);
        try {
            // Recarrega órfãos no save (formulário pode ter aberto antes da remoção na outra saída).
            const historicoPendentesFresh = await listHistoricoTanquePendentes().catch(() => historicoPendentes);
            const historicoKeysFresh = buildHistoricoTanqueKeySet({
                pendentes: historicoPendentesFresh,
            });
            setHistoricoPendentes(historicoPendentesFresh);
            const clientePersistido = await persistClienteSelecionado(formData.cliente_id, formData.cliente_nome);
            if (!clientePersistido.id) {
                setError("Selecione um cliente.");
                setSaving(false);
                return;
            }
            const clienteIdSalvo = clientePersistido.id;
            const clienteNomeSalvo = clientePersistido.nome || formData.cliente_nome;
            const entradaSaldos = {};
            entradas.forEach((e) => {
                entradaSaldos[e.id] = e.saldo_atual || 0;
            });
            const vasilhameVolumes = {};
            const vasilhameOriginal = {};
            vasilhames.forEach((v) => {
                vasilhameVolumes[v.id] = v.volume || 0;
                vasilhameOriginal[v.id] = v;
            });
            const containerVolumes = {};
            const containerOriginal = {};
            containersInd.forEach((c) => {
                containerVolumes[c.id] = c.volume || 0;
                containerOriginal[c.id] = c;
            });
            const stockSaldos = {};
            stocksInd.forEach((s) => {
                stockSaldos[s.id] = s.current_stock || 0;
            });
            const isFiscal = editingSaida?.enviado_ao_fiscal;
            const origemPorChave = originalPorChave();
            const jaBaixadoOriginal = (item) => {
                if (!item || !editingSaida)
                    return false;
                // Mesma regra do itemTravado: não confundir item novo com outro
                // embalado já baixado no mesmo lote/entrada.
                if (isItemSaidaVazio(item))
                    return false;
                if (item.validado === false)
                    return false;
                const uid = String(item.item_uid || "").trim();
                if (uid) {
                    const byUid = (editingSaida.itens || []).find((it) => String(it.item_uid || "").trim() === uid);
                    if (!byUid)
                        return false;
                    // Placeholder original preenchido agora → ainda não baixado.
                    if (isItemSaidaVazio(byUid))
                        return false;
                    return itemFoiBaixado(byUid, editingSaida);
                }
                if (item.validado === true)
                    return true;
                const original = origemPorChave.get(saidaItemChave(item));
                return Boolean(original && itemFoiBaixado(original, editingSaida));
            };
            // Devolve ao saldo de trabalho o que esta saída já consumiu, para
            // realocar os mesmos itens sem exigir estoque “extra”. Cobre saída
            // validada e item ainda baixado após desvalidação parcial.
            (editingSaida?.itens || []).forEach((item) => {
                if (!itemFoiBaixado(item, editingSaida))
                    return;
                if (item.tipo === TIPO_EMBALADO && item.entrada_id) {
                    if (Array.isArray(item.estoque_alocacoes) &&
                        item.estoque_alocacoes.length > 0) {
                        item.estoque_alocacoes.forEach((aloc) => {
                            if (!aloc?.entrada_id)
                                return;
                            entradaSaldos[aloc.entrada_id] =
                                (entradaSaldos[aloc.entrada_id] || 0) +
                                    (Number(aloc.quantidade) || 0);
                        });
                    }
                    else {
                        entradaSaldos[item.entrada_id] =
                            (entradaSaldos[item.entrada_id] || 0) +
                                (item.quantidade_solicitada || 0);
                    }
                }
                else if (item.tipo === TIPO_CONVENCIONAL && item.vasilhame_id) {
                    const vasRef = vasilhames.find((v) => sameId(v.id, item.vasilhame_id));
                    const jaExpedidoComVolume = vasRef &&
                        (String(vasRef.status || "") === "Expedido" ||
                            (vasRef.data_saida != null && String(vasRef.data_saida).trim() !== "")) &&
                        Number(vasRef.volume) > 0;
                    if (!jaExpedidoComVolume) {
                        vasilhameVolumes[item.vasilhame_id] =
                            (vasilhameVolumes[item.vasilhame_id] || 0) +
                                (item.volume_solicitado || 0);
                    }
                }
                else if (item.tipo === TIPO_IND_VASILHAME && item.container_id) {
                    containerVolumes[item.container_id] =
                        (containerVolumes[item.container_id] || 0) +
                            (item.volume_solicitado || 0);
                }
                else if (item.tipo === TIPO_IND_RETORNO_MP &&
                    item.stock_id &&
                    !item.movement_id) {
                    stockSaldos[item.stock_id] =
                        (stockSaldos[item.stock_id] || 0) +
                            (item.quantidade_solicitada || 0);
                }
            });
            // FIFO de embalado opera só no saldo livre. Em edição, preserva a
            // quantidade já gravada nesta saída mesmo se o bloqueio veio depois.
            entradas.forEach((e) => {
                const fisico = Number(entradaSaldos[e.id]) || 0;
                let livre = saldoLivreAposBloqueioEmbalado(bloqueiosIndex, e, fisico);
                if (editingSaida) {
                    let usadoNestaSaida = 0;
                    for (const item of editingSaida.itens || []) {
                        if (item.tipo !== TIPO_EMBALADO && item.tipo !== "embalado")
                            continue;
                        usadoNestaSaida += quantidadeItemParaEstoque(item, e.id);
                    }
                    if (usadoNestaSaida > livre)
                        livre = usadoNestaSaida;
                }
                entradaSaldos[e.id] = livre;
            });
            // Mantém linhas em branco adicionadas no formulário (placeholders
            // "Aguardando Informações") na mesma ordem — só aloca estoque nas preenchidas.
            const itensWithStock = formData.itens.map((item) => {
                if (isItemSaidaVazio(item)) {
                    const origem = resolveItemOrigem(item) || defaultOrigem || ORIGEM_TRANSBORDO;
                    const base = emptySaidaItem(origem);
                    return {
                        ...base,
                        item_uid: String(item.item_uid || "").trim() || newSaidaItemUid(),
                        origem,
                        tipo: item.tipo || base.tipo,
                        validado: false,
                    };
                }
                if (isTanqueVazioItem(item)) {
                    const descricao = descricaoCarregamentoGenerico(item);
                    return {
                        ...emptySaidaItem(ORIGEM_TRANSBORDO),
                        item_uid: String(item.item_uid || "").trim() || newSaidaItemUid(),
                        tanque_vazio: true,
                        descricao_carregamento: descricao,
                        origem: ORIGEM_TRANSBORDO,
                        tipo: TIPO_CONVENCIONAL,
                        vasilhame_placa: "",
                        vasilhame_barril: "",
                        produto_id: "",
                        produto_nome: "",
                        produto_codigo: "",
                        quantidade_solicitada: 0,
                        volume_solicitado: 0,
                        peso_liquido: 0,
                        peso_bruto: 0,
                        vasilhame_id: "",
                        container_id: "",
                        entrada_id: "",
                        stock_id: "",
                        movement_id: "",
                        reserva_id: null,
                        sem_reserva: true,
                        reserva_solicitante: null,
                        reserva_chave: null,
                        validado: item.validado,
                    };
                }
                if (item.tipo === TIPO_EMBALADO) {
                    const qtd = item.quantidade_solicitada || 0;
                    const entradaRef = entradas.find((e) => sameId(e.id, item.entrada_id)) || null;
                    const unidade = entradaRef?.unidade_medida || item.unidade || "kg";
                    // Manter a chave do lote selecionado (cliente do estoque). Recalcular
                    // com o cliente persistido do formulário zera o saldo quando há ids
                    // duplicados do mesmo nome.
                    const reservaChave = item.reserva_chave ||
                        chaveFromEntradaEmbalado(entradaRef, {
                            clienteId: clienteIdSalvo,
                            clienteNome: clienteNomeSalvo,
                            unidadeFallback: unidade,
                        });
                    // Saldo agregado do lote ANTES desta linha (para snapshot comercial).
                    const saldoLoteAntes = entradas.reduce((sum, e) => {
                        if (chaveFromEntradaEmbalado(e, {
                            clienteId: clienteIdSalvo,
                            clienteNome: clienteNomeSalvo,
                            unidadeFallback: unidade,
                        }) !== reservaChave) {
                            return sum;
                        }
                        return sum + (Number(entradaSaldos[e.id]) || 0);
                    }, 0);
                    const { alocacoes, restante } = allocateFifoEstoqueLote({
                        entradas,
                        quantidade: qtd,
                        chave: reservaChave,
                        clienteId: clienteIdSalvo,
                        clienteNome: clienteNomeSalvo,
                        getEntradaSaldo: (entradaId) => Number(entradaSaldos[entradaId]) || 0,
                    });
                    if (restante > 0 || alocacoes.length === 0) {
                        throw new Error(`Produto: saldo insuficiente no lote ${item.lote || "—"} (${qtd} ${unidade}).`);
                    }
                    for (const aloc of alocacoes) {
                        entradaSaldos[aloc.entrada_id] =
                            (Number(entradaSaldos[aloc.entrada_id]) || 0) - (aloc.quantidade || 0);
                    }
                    return {
                        ...item,
                        origem: ORIGEM_TRANSBORDO,
                        unidade,
                        entrada_id: alocacoes[0]?.entrada_id || item.entrada_id,
                        estoque_alocacoes: alocacoes,
                        sem_reserva: !item.reserva_id,
                        reserva_id: item.reserva_id || null,
                        reserva_solicitante: item.reserva_id ? item.reserva_solicitante || null : null,
                        reserva_chave: reservaChave,
                        estoque_atual: saldoLoteAntes,
                        estoque_final: saldoLoteAntes - qtd,
                    };
                }
                if (item.tipo === TIPO_CONVENCIONAL) {
                    const volAntes = vasilhameVolumes[item.vasilhame_id] || 0;
                    const vol = item.volume_solicitado || 0;
                    if (isFiscal && jaBaixadoOriginal(item)) {
                        vasilhameVolumes[item.vasilhame_id] = volAntes - vol;
                    }
                    const v = vasilhameOriginal[item.vasilhame_id];
                    const originalVol = v?.volume || 0;
                    const originalPesoLiq = v?.peso_liquido || 0;
                    // Densidade declarada do tanque (não peso÷volume: isso propaga o +1 kg
                    // de arredondamento por lote misturado para a quantidade solicitada).
                    const densDeclarada = parseDensidade(v?.densidade);
                    const densEfetiva = originalVol > 0 ? originalPesoLiq / originalVol : 0;
                    const densidade = densDeclarada > 0 ? densDeclarada : densEfetiva;
                    const pesoCalc = densDeclarada > 0
                        ? roundMass(vol * densDeclarada)
                        : densidade > 0
                            ? roundMass(vol * densidade)
                            : 0;
                    // Fallback: massa já capturada na seleção do tanque (sem densidade no cadastro).
                    const pesoSolicitado = pesoCalc ||
                        Number(item.peso_liquido) ||
                        Number(item.quantidade_solicitada) ||
                        0;
                    return {
                        ...item,
                        origem: ORIGEM_TRANSBORDO,
                        volume_disponivel: volAntes,
                        saldo_final: volAntes - vol,
                        quantidade_solicitada: pesoSolicitado,
                        peso_liquido: pesoSolicitado,
                    };
                }
                if (item.tipo === TIPO_IND_VASILHAME) {
                    const volAntes = containerVolumes[item.container_id] || 0;
                    const vol = item.volume_solicitado || 0;
                    if (isFiscal && jaBaixadoOriginal(item)) {
                        containerVolumes[item.container_id] = volAntes - vol;
                    }
                    const c = containerOriginal[item.container_id];
                    const dens = parseFloat(String(c?.density || "0").replace(",", ".")) || 0;
                    const pesoSolicitado = item.peso_liquido ||
                        (dens > 0 ? vol * dens : item.quantidade_solicitada || 0);
                    return {
                        ...item,
                        origem: ORIGEM_INDUSTRIALIZACAO,
                        volume_disponivel: volAntes,
                        saldo_final: volAntes - vol,
                        quantidade_solicitada: pesoSolicitado,
                        peso_liquido: pesoSolicitado,
                    };
                }
                // ind_retorno_mp
                if (item.movement_id) {
                    return {
                        ...item,
                        origem: ORIGEM_INDUSTRIALIZACAO,
                        estoque_atual: item.quantidade_solicitada || 0,
                        estoque_final: 0,
                    };
                }
                const estoqueAntes = stockSaldos[item.stock_id] || 0;
                const qtd = item.quantidade_solicitada || 0;
                if (isFiscal && jaBaixadoOriginal(item)) {
                    stockSaldos[item.stock_id] = estoqueAntes - qtd;
                }
                return {
                    ...item,
                    origem: ORIGEM_INDUSTRIALIZACAO,
                    estoque_atual: estoqueAntes,
                    estoque_final: estoqueAntes - qtd,
                };
            });
            const itensPersistidos = itensWithStock.map((item) => {
                const original = origemPorChave.get(saidaItemChave(item));
                const historicoLocal = original?.validado_historico === true ||
                    original?.validado === true ||
                    item?.validado_historico === true;
                const historicoHerdado = itemTemHistoricoHerdavel(item, historicoKeysFresh);
                const historico = historicoLocal || historicoHerdado;
                if (jaBaixadoOriginal(item)) {
                    return {
                        ...item,
                        validado: true,
                        validado_historico: true,
                    };
                }
                if (original?.validado === false) {
                    return {
                        ...item,
                        validado: false,
                        ...(historico ? { validado_historico: true } : {}),
                    };
                }
                if (!original && editingSaida) {
                    const modulo = resolveItemOrigem(item);
                    if (isSaidaValidadaNoModulo(editingSaida, modulo) ||
                        editingSaida.enviado_ao_fiscal) {
                        // Novo item em saída já validada: pendente.
                        // Mantém check apenas se o tanque já tinha histórico em outra saída.
                        return {
                            ...item,
                            validado: false,
                            ...(historicoHerdado ? { validado_historico: true } : {}),
                        };
                    }
                }
                return historico ? { ...item, validado_historico: true } : item;
            });
            const quantidadeTotal = calcSaidaQuantidadeTotal(itensPersistidos);
            const codigo = editingSaida?.codigo || (await generateCodigo());
            const dataProgramadaSalva = agendamentoRemocaoPendente
                ? null
                : agendamentoPendente?.dateIso || formData.data_programada || null;
            const data = {
                cliente_id: clienteIdSalvo,
                cliente_nome: clienteNomeSalvo,
                destino: normalizeDestino(formData.destino) || null,
                data_solicitacao: formData.data_solicitacao,
                data_programada: dataProgramadaSalva,
                pedido_cliente: String(formData.pedido_cliente || "").trim() || null,
                observacoes: formData.observacoes,
                itens: itensPersistidos,
                quantidade_total: quantidadeTotal,
                usuario_criador: editingSaida?.usuario_criador || user?.nome || "",
                usuario_responsavel: user?.nome || "",
                codigo,
                modulo_origem: editingSaida?.modulo_origem || moduloOrigem || MODULO_SAIDA_CHEMFLOW,
            };
            validarItensEmbalado({
                itens: itensPersistidos,
                reservas,
                saidas,
                entradas,
                clienteId: clienteIdSalvo,
                clienteNome: clienteNomeSalvo,
                excludeSaidaId: editingSaida?.id || null,
                saidaAnterior: editingSaida || null,
                itensAnteriores: editingSaida?.itens || null,
                buildChave: buildReservaChave,
                bloqueiosIndex,
            });
            let createdSaida = null;
            const salvo = await rpcSalvarSaidaComReserva({
                p_id: editingSaida?.id || null,
                p_data: data,
            });
            if (!salvo.missing && salvo.data) {
                createdSaida = salvo.data;
            }
            else if (itensPersistidos.some((item) => item.tipo === TIPO_EMBALADO)) {
                throw new Error("Execute o script 071_t_assert_saida_reservas_delta_edicao.sql no SQL Editor do ChemFlow para gravar a saída com controle de reserva.");
            }
            else if (editingSaida) {
                await entities.saidas.update(editingSaida.id, data);
            }
            else {
                createdSaida = await entities.saidas.create({
                    ...data,
                    status: "aguardando",
                    enviado_ao_fiscal: false,
                });
            }
            // Itens JSON não têm trigger de produto_id — promove origem se necessário.
            await promoverProdutosPorIds(itensPersistidos.map((item) => item.produto_id).filter(Boolean)).catch(() => 0);
            // Histórico de validação por tanque: publica órfãos removidos e consome os herdados.
            if (editingSaida?.id) {
                await publicarHistoricoTanquesRemovidos({
                    oldItens: editingSaida.itens || [],
                    newItens: itensPersistidos,
                    saida: editingSaida,
                }).catch((err) => {
                    console.error("[SaidaForm] Falha ao publicar histórico de tanque:", err);
                });
            }
            await consumirHistoricoTanquesHerdados(itensPersistidos).catch((err) => {
                console.error("[SaidaForm] Falha ao consumir histórico de tanque:", err);
            });
            if (isFiscal) {
                // Transbordo: devolve/reaplica saldo de itens removidos/alterados e recalcula estoque.
                // Se o ajuste falhar no meio, tudo volta ao estado anterior — inclusive
                // a saída —, para que salvar de novo parta de uma base conhecida.
                const itensBaixados = itensPersistidos.filter((item) => item.validado !== false);
                const dataSaidaAjuste = editingSaida?.data_programada || todayDateInputValue() || null;
                await comCompensacao(async (compensacao) => {
                    compensacao.registrar("dados da saída", async () => {
                        const dadosAnteriores = Object.fromEntries(Object.keys(data).map((key) => [key, editingSaida[key] ?? null]));
                        const desfeito = await rpcSalvarSaidaComReserva({
                            p_id: editingSaida.id,
                            p_data: dadosAnteriores,
                        });
                        if (desfeito.missing) {
                            await entities.saidas.update(editingSaida.id, dadosAnteriores);
                        }
                    });
                    await resyncIndustrializacaoAfterSaidaEdit(editingSaida, itensBaixados, {
                        dataSaida: dataSaidaAjuste,
                        compensacao,
                    });
                    await resyncTransbordoStockAfterSaidaEdit(editingSaida, itensBaixados, {
                        estoque: entradas,
                        vasilhames,
                        dataSaida: dataSaidaAjuste,
                        compensacao,
                    });
                });
            }
            if (editingSaida?.id && isSaidaModuloPainel(editingSaida)) {
                const modulosNovos = new Set();
                for (const item of itensPersistidos) {
                    const chave = saidaItemChave(item);
                    if (!chave || origemPorChave.has(chave))
                        continue;
                    modulosNovos.add(resolveItemOrigem(item));
                }
                for (const modulo of modulosNovos) {
                    try {
                        await clearSaidaLeituras(editingSaida.id, modulo);
                    }
                    catch (err) {
                        console.error("[SaidaForm] Falha ao reabrir notificação da saída:", err);
                    }
                }
            }
            // Mantém a listagem de solicitações alinhada (Pedido Cliente etc.)
            // sem esperar TTL/realtime — crítico no Painel (modo expedição).
            // Prefere `data.itens` do form: o RPC pode devolver a linha sem JSONB.
            const savedRow = createdSaida ||
                (editingSaida?.id ? { ...editingSaida, ...data, id: editingSaida.id } : null);
            if (savedRow?.id) {
                const synced = Array.isArray(data?.itens)
                    ? { ...savedRow, itens: data.itens, quantidade_total: data.quantidade_total }
                    : savedRow;
                patchTransbordoWorkspaceSaida(synced);
                emitSaidaChanged({
                    eventType: editingSaida?.id ? "UPDATE" : "INSERT",
                    saida: synced,
                });
            }
            if (!editingSaida && typeof onCreateSuccess === "function" && createdSaida?.id) {
                onCreateSuccess(createdSaida);
                setSaving(false);
                return;
            }
            // Agendamento na edição já é persistido ao confirmar no modal.
            navigate(basePath);
        }
        catch (err) {
            setError(err?.message || "Erro ao salvar saída. Tente novamente.");
        }
        setSaving(false);
    });
    if (loading) {
        return (_jsx("div", { className: "flex items-center justify-center h-64", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-slate-800 rounded-full animate-spin" }) }));
    }
    return (_jsxs("div", { className: "h-full min-h-0 overflow-y-auto space-y-6", children: [_jsxs("div", { className: "flex items-center justify-between", children: [_jsxs("div", { className: "flex items-center gap-4", children: [_jsx(Button, { variant: "ghost", size: "icon", onClick: () => navigate(basePath), children: _jsx(ArrowLeft, { className: "w-5 h-5" }) }), _jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: isEdit ? "Editar Saída" : "Nova Saída" }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: isEdit
                                            ? `Editando ${editingSaida?.codigo || ""}`
                                            : showOrigemSelector
                                                ? "Selecione Industrialização e/ou Transbordo por produto"
                                                : lockedOrigem === ORIGEM_INDUSTRIALIZACAO
                                                    ? "Cadastre uma saída com vasilhames ou retorno de MP"
                                                    : "Cadastre uma nova solicitação de saída" })] })] }), _jsxs("div", { className: "flex items-center gap-2 flex-wrap justify-end", children: [_jsx(Button, { variant: "outline", onClick: () => navigate(basePath), children: "Cancelar" }), isEdit && enableAgendamentoEdit ? (_jsxs("div", { className: "flex flex-col items-end gap-1", children: [_jsxs(Button, { type: "button", variant: "outline", className: "gap-2", onClick: () => setAgendamentoOpen(true), children: [_jsx(Calendar, { className: "w-4 h-4" }), "Agendamento"] }), agendamentoRemocaoPendente ? (_jsx("p", { className: "text-xs text-amber-700", children: "Agendamento ser\u00E1 removido ao salvar" })) : agendamentoPendente ? (_jsxs("p", { className: "text-xs text-emerald-700", children: ["Agendado:", " ", new Date(`${agendamentoPendente.dateIso}T00:00:00`).toLocaleDateString("pt-BR"), " · ", agendamentoPendente.horario === ENCAIXE_HORARIO
                                                ? "Encaixe"
                                                : agendamentoPendente.horario] })) : null] })) : null, _jsxs(Button, { onClick: handleSave, disabled: saving ||
                                    submitBusy ||
                                    (!usesAgendamentoModal && !formData.data_programada), className: "bg-primary hover:bg-primary/90 gap-2", title: !usesAgendamentoModal && !formData.data_programada
                                    ? "Preencha a data programada para salvar"
                                    : undefined, children: [_jsx(Save, { className: "w-4 h-4" }), saving || submitBusy ? "Salvando..." : "Salvar"] })] })] }), error && (_jsx("div", { className: "bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm", children: error })), _jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm p-6", children: [_jsx("h2", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2 mb-4", children: "Dados da Solicita\u00E7\u00E3o" }), _jsxs("div", { className: `grid grid-cols-1 gap-4 sm:grid-cols-2 ${usesAgendamentoModal ? "xl:grid-cols-4" : "xl:grid-cols-5"}`, children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Cliente *" }), _jsx(SearchableSelect, { value: formData.cliente_nome, onChange: (_label, option) => {
                                            if (!option)
                                                return;
                                            setFormData((prev) => {
                                                const clienteChanged = prev.cliente_id !== option.id;
                                                return {
                                                    ...prev,
                                                    cliente_id: option.id,
                                                    cliente_nome: option.nome,
                                                    itens: clienteChanged
                                                        ? prev.itens.map(() => emptySaidaItem(defaultOrigem))
                                                        : prev.itens,
                                                };
                                            });
                                            setCollapsedByIndex((prevMap) => {
                                                if (formData.cliente_id !== option.id)
                                                    return {};
                                                return prevMap;
                                            });
                                        }, options: clientes, getOptionLabel: (c) => c.nome, getOptionValue: (c) => c.id, placeholder: "Selecione um cliente..." })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Destino" }), _jsx(SaidaDestinoSelect, { value: formData.destino, onChange: (destino) => setFormData((prev) => ({ ...prev, destino })) })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Data da Solicita\u00E7\u00E3o *" }), _jsx(DateInputBr, { value: formData.data_solicitacao, disabled: true, onChange: (iso) => setFormData((prev) => ({
                                            ...prev,
                                            data_solicitacao: iso,
                                        })) })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Pedido Cliente" }), _jsx(Input, { value: formData.pedido_cliente, onChange: (e) => setFormData((prev) => ({
                                            ...prev,
                                            pedido_cliente: e.target.value,
                                        })), placeholder: "N\u00FAmero do pedido (opcional)" })] }), !usesAgendamentoModal ? (_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Data Programada *" }), _jsx(DateInputBr, { value: formData.data_programada, onChange: (iso) => {
                                            setFormData((prev) => ({
                                                ...prev,
                                                data_programada: iso,
                                            }));
                                            setAgendamentoPendente((prev) => prev && prev.dateIso === iso ? prev : null);
                                        } }), agendamentoPendente ? (_jsxs("p", { className: "text-xs text-emerald-700", children: ["Hor\u00E1rio:", " ", agendamentoPendente.horario === ENCAIXE_HORARIO
                                                ? "Encaixe"
                                                : agendamentoPendente.horario] })) : null] })) : null] })] }), _jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm p-6", children: [_jsxs("div", { className: "flex items-center justify-between mb-4", children: [_jsx("h2", { className: "text-sm font-semibold text-primary border-l-2 border-primary pl-2", children: "Produtos da Sa\u00EDda" }), _jsxs(Button, { onClick: addItem, variant: "outline", size: "sm", className: "gap-2", children: [_jsx(Plus, { className: "w-4 h-4" }), "Adicionar Produto"] })] }), !editingSaida?.enviado_ao_fiscal &&
                        formData.itens.every(isItemSaidaVazio) ? (_jsx("p", { role: "note", className: "mb-4 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground", children: "Produtos s\u00E3o opcionais por enquanto: voc\u00EA pode salvar e reservar o hor\u00E1rio agora e, quando o cliente informar os tanques, editar esta sa\u00EDda para adicion\u00E1-los." })) : null, _jsx("div", { className: "space-y-4", children: formData.itens.map((item, index) => (_jsx(SaidaItemRow, { index: index, item: item, itens: formData.itens, entradas: entradas, vasilhames: vasilhames, bloqueiosIndex: bloqueiosIndex, reservas: reservas, saidas: saidas, saidaId: id || null, containersInd: containersInd, stocksInd: stocksInd, movementsInd: movementsInd, clienteId: formData.cliente_id, clienteNome: formData.cliente_nome, enableMultiOrigem: showOrigemSelector, lockedOrigem: lockedOrigem, onChange: (updated) => updateItem(index, updated), onRemove: () => removeItem(index), locked: itemTravado(item), getAvailableSaldo: getAvailableSaldo, getAvailableSaldoLote: getAvailableSaldoLote, getEntradaSaldo: getEntradaSaldoBruto, getAvailableVolume: getAvailableVolume, getAvailableContainerVolume: getAvailableContainerVolume, getAvailableStockSaldo: getAvailableStockSaldo, collapsed: !!collapsedByIndex[index], onToggleCollapse: () => setCollapsedByIndex((prev) => ({
                                ...prev,
                                [index]: !prev[index],
                            })) }, item.item_uid || index))) }), formData.itens.length === 0 && (_jsx("p", { className: "text-center text-muted-foreground py-8", children: "Nenhum produto adicionado. Clique em \"Adicionar Produto\"." }))] }), isEdit && enableAgendamentoEdit ? (_jsx(AgendamentoPosSaidaModal, { open: agendamentoOpen, deferBooking: true, saida: {
                    id: editingSaida?.id,
                    codigo: editingSaida?.codigo,
                    cliente_id: formData.cliente_id,
                    cliente_nome: formData.cliente_nome,
                    data_programada: formData.data_programada || editingSaida?.data_programada || "",
                }, allowRemoveSchedule: !agendamentoRemocaoPendente &&
                    Boolean(formData.data_programada ||
                        agendamentoPendente ||
                        editingSaida?.data_programada), onClose: () => setAgendamentoOpen(false), onRemoveSchedule: () => {
                    setAgendamentoRemocaoPendente(true);
                    setAgendamentoPendente(null);
                    setFormData((prev) => ({
                        ...prev,
                        data_programada: "",
                    }));
                    setAgendamentoOpen(false);
                }, onScheduled: (payload) => {
                    if (!payload?.dateIso)
                        return;
                    setAgendamentoRemocaoPendente(false);
                    setFormData((prev) => ({
                        ...prev,
                        data_programada: payload.dateIso,
                    }));
                    setAgendamentoPendente({
                        dateIso: payload.dateIso,
                        horario: payload.horario,
                        tipo: payload.tipo,
                    });
                    setAgendamentoOpen(false);
                } })) : null] }));
}
