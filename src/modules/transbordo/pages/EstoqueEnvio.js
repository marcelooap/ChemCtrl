import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useState, useEffect, useMemo, useRef } from "react";
import { Package, Box as BoxIcon, Cylinder, Search, FileText } from "lucide-react";
import { entities } from "@transbordo/services/entities";
import { loadTransbordoWorkspaceLists } from "@transbordo/services/transbordoWorkspace";
import { base44 } from "@industrializacao/api/base44Client";
import { Input } from "@shared/components/ui/input";
import { Button } from "@shared/components/ui/button";
import { useToast } from "@shared/components/ui/use-toast";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import TankSilo from "@transbordo/components/tankagem/TankSilo";
import TankagemViewDialog from "@transbordo/components/tankagem/TankagemViewDialog";
import { listBloqueiosAtivos, peekBloqueiosAtivos, indexBloqueiosAtivos, getBloqueioTanka, BLOQUEIOS_CHANGED_EVENT, } from "@shared/lib/bloqueiosSaldo";
import { computeEstoqueQuantidadesPorLocal, computeEstoqueSaldo, createEstoqueSaldoContext, getEstoqueQuantidade, getEstoqueUnidade, hydrateEstoqueFiscal, isUnidadeVolumeEntrada, normalizeUnidadeEntrada, } from "@transbordo/lib/estoqueSaldo";
import { applyDeclaredVolumeDecimals } from "@transbordo/lib/declaredVolume";
import { isEstoqueEmbalagemUnitaria } from "@transbordo/lib/transbordoEmbalado";
import { computeTankaLotesDisponiveis, buildTankaDetalhe, } from "@transbordo/lib/tankaVolume";
import { mergeTankasUnificadas, buildIndTankaDetalhe, } from "@transbordo/lib/tankaUnificada";
import { sumReservadoForProdutoCliente, } from "@painel/lib/materialReservas";
import { ORIGEM_INDUSTRIALIZACAO, ORIGEM_TRANSBORDO, buildVasilhameReservaChave, getVasilhameEmbalagensDisponiveis, getVasilhameReservaAtiva, isVasilhameReservado, resolveVasilhameQuantidadeReservada, sumReservadoVasilhamesConteudo, } from "@painel/lib/vasilhameReservas";
import { containerClientMatches } from "@transbordo/lib/saidaOrigem";
import { getDominantLote, repairVasilhameComposicao, unifyDuplicateVasilhames, normalizeVasilhameLote } from "@transbordo/lib/vasilhameComposicao";
import { relinkSaidasVasilhameIds } from "@transbordo/lib/vasilhameSaidaLink";
import { formatQuantidade, formatVolume, roundVolume, parseDensidade, } from "@transbordo/lib/format";
import { agregadoCoversPhysicalSlot, applyAce75EstoqueEnvioAjuste, applyPhasetreat19472EstoqueEnvioAjuste, collectControleQualidadeLotes, aggregateEstoqueEnvioProdutos, collectEstoqueEnvioFontes, estoqueEnvioGrupoKey, resolveSaldoTankaEstoqueEnvio, } from "@transbordo/lib/estoqueEnvioProdutos";
import { getLatestRecipeForProduct, normalizeProductMatchKey, } from "@industrializacao/lib/recipeRevisions";
import { listTankas } from "@transbordo/lib/cadastroTankaCentral";
import { buildMateriaPrimaIndex, buildPlacaCapacidadeStats, collectTankIdentityNames, isEstoqueEnvioEmbaladoUnitario, isMateriaPrimaProduto, mapIndContainersForEstoqueEnvio, matchesCapacidadePadrao, resolveQuantidadeFisicaVasilhame, resolveVasilhameCapacidade, } from "@transbordo/lib/estoqueEnvioVasilhames";
import { listAllAjustesManuais } from "@transbordo/lib/estoqueAjusteManual";
const PRODUCT_COLORS = [
    "#90EE90", "#87CEEB", "#DDA0DD", "#F0E68C", "#FFB6C1",
    "#E6E6FA", "#98FB98", "#FABD74", "#B0E0E6", "#DEB887",
    "#BC8F8F", "#AED581", "#4FC3F7", "#FFD54F", "#FF8A65",
    "#BA68C8", "#7986CB", "#4DB6AC", "#F06292", "#81C784",
];
function matchesCliente(item, clienteFilter, clientes = []) {
    if (!clienteFilter || clienteFilter === "Todos os clientes")
        return true;
    const itemNome = String(item?.cliente_nome || item?.client || "").trim();
    if (itemNome && containerClientMatches(itemNome, clienteFilter))
        return true;
    const itemId = item?.cliente_id != null ? String(item.cliente_id) : "";
    if (!itemId)
        return false;
    return (clientes || []).some((cliente) => {
        if (cliente?.id == null || String(cliente.id) !== itemId)
            return false;
        return containerClientMatches(cliente?.nome, clienteFilter);
    });
}
function normProdutoKey(value) {
    return String(value ?? "")
        .trim()
        .toUpperCase();
}
function formatSaldo(value, unidade) {
    const u = String(unidade || "kg").toLowerCase();
    if (u === "l" ||
        u === "lt" ||
        u === "litro" ||
        u === "litros" ||
        u === "gal") {
        return formatVolume(value, { empty: "-" });
    }
    // Mesma formatação da tela de Estoque: preserva a fração (não arredonda kg).
    return formatQuantidade(value, { empty: "-" });
}
function SaldoBadge({ children, tone = "green" }) {
    const tones = {
        blue: "bg-sky-100 text-sky-700",
        green: "bg-green-100 text-green-700",
        amber: "bg-amber-100 text-amber-800",
        muted: "bg-muted text-muted-foreground",
        emerald: "bg-emerald-100 text-emerald-700",
    };
    return (_jsx("span", { className: `inline-flex px-2.5 py-1 rounded-full text-xs font-semibold ${tones[tone] || tones.green}`, children: children }));
}
/** Total no pátio + quantidade reservada (quando > 0). */
function CapacidadeCount({ total = 0, reservado = 0 }) {
    return (_jsxs("div", { className: "leading-tight", children: [_jsx("div", { className: "tabular-nums", children: total }), reservado > 0 ? (_jsxs("div", { className: "text-[10px] font-semibold text-amber-700 tabular-nums", children: [reservado, " res."] })) : null] }));
}
function StatusReservaBadge({ reservado, reservaParcial = false, quantidadeReservada = 0, quantidadeEmbalagens = 0, }) {
    const label = !reservado
        ? "Livre"
        : reservaParcial
            ? `Parcial (${quantidadeReservada}/${quantidadeEmbalagens})`
            : "Reservado";
    return (_jsx("span", { className: `inline-flex px-2.5 py-1 rounded-full text-xs font-semibold ${!reservado
            ? "bg-green-100 text-green-800"
            : reservaParcial
                ? "bg-amber-100 text-amber-800"
                : "bg-purple-100 text-purple-800"}`, children: label }));
}
export default function EstoqueEnvio() {
    const { toast } = useToast();
    const [estoque, setEstoque] = useState([]);
    const [vasilhames, setVasilhames] = useState([]);
    const [isotanques, setIsotanques] = useState([]);
    const [transbordos, setTransbordos] = useState([]);
    const [saidas, setSaidas] = useState([]);
    const [clientes, setClientes] = useState([]);
    const [reservas, setReservas] = useState([]);
    const [entradas, setEntradas] = useState([]);
    const [indTanks, setIndTanks] = useState([]);
    const [indContainers, setIndContainers] = useState([]);
    const [indProductions, setIndProductions] = useState([]);
    const [indRecipes, setIndRecipes] = useState([]);
    const [indTransfers, setIndTransfers] = useState([]);
    const [indStock, setIndStock] = useState([]);
    const [indStockReady, setIndStockReady] = useState(false);
    const [clienteFilter, setClienteFilter] = useState("");
    const [search, setSearch] = useState("");
    const [loading, setLoading] = useState(false);
    const [hasLoadedStock, setHasLoadedStock] = useState(false);
    const stockLoadStartedRef = useRef(false);
    const [generating, setGenerating] = useState(false);
    const [viewDetalhe, setViewDetalhe] = useState(null);
    const [viewOpen, setViewOpen] = useState(false);
    const [ajustesManuais, setAjustesManuais] = useState([]);
    const [bloqueiosAtivos, setBloqueiosAtivos] = useState(() => peekBloqueiosAtivos() || []);
    const bloqueiosIndex = useMemo(() => indexBloqueiosAtivos(bloqueiosAtivos), [bloqueiosAtivos]);
    const hasQueryFilter = Boolean(clienteFilter && clienteFilter.trim() !== "") ||
        Boolean(String(search || "").trim() !== "");
    // Ao abrir a tela, carrega apenas a lista de clientes (leve e instantâneo).
    useEffect(() => {
        let active = true;
        entities.clientes
            .list("nome", { select: "id,nome" })
            .then((cliens) => {
            if (active && Array.isArray(cliens))
                setClientes(cliens);
        })
            .catch(() => { });
        return () => {
            active = false;
        };
    }, []);
    // Carrega bloqueios ativos apenas quando o usuário iniciar uma consulta.
    useEffect(() => {
        if (!hasQueryFilter && !hasLoadedStock)
            return;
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
    }, [hasQueryFilter, hasLoadedStock]);
    // Busca o estoque completo somente quando o usuário selecionar um cliente ou digitar na busca.
    useEffect(() => {
        if (!hasQueryFilter || stockLoadStartedRef.current)
            return;
        stockLoadStartedRef.current = true;
        let cancelled = false;
        const loadData = async () => {
            setLoading(true);
            try {
                // `entradas.list` primeiro: o estoque do workspace reaproveita a mesma ida ao banco.
                const [ents, workspace, isot, cliens, reservasList, ajustes] = await Promise.all([
                    entities.entradas.list(undefined, { skipTankHydration: true }),
                    loadTransbordoWorkspaceLists({ force: false }),
                    listTankas(),
                    entities.clientes.list("nome", { select: "id,nome" }),
                    entities.materialReservas.filter({ status: "ativa" }).catch(() => []),
                    listAllAjustesManuais().catch(() => []),
                ]);
                if (cancelled)
                    return;
                const ests = workspace.estoque || [];
                const vascs = workspace.vasilhames || [];
                const trans = workspace.transbordos || [];
                const saics = workspace.saidas || [];
                const vasilhamesInitial = Array.isArray(vascs)
                    ? vascs.map((v) => normalizeVasilhameLote(v))
                    : [];
                setAjustesManuais(ajustes || []);
                const computeEstoqueRows = (vasList) => {
                    const saldoCtxLoad = createEstoqueSaldoContext(trans, saics, vasList, ajustes || [], ests);
                    return ests
                        .filter((e) => !isEstoqueEmbalagemUnitaria(e))
                        .map((e) => {
                        const hydrated = hydrateEstoqueFiscal(e);
                        const quantidade = getEstoqueQuantidade(hydrated);
                        const unidade_medida = getEstoqueUnidade(hydrated);
                        return {
                            ...hydrated,
                            quantidade,
                            unidade_medida,
                            saldo_atual: computeEstoqueSaldo({ ...hydrated, quantidade }, trans, saics, vasList, saldoCtxLoad),
                        };
                    });
                };
                // Paint imediato da visão Transbordo sem bloquear em heals/Industrialização.
                setEstoque(computeEstoqueRows(vasilhamesInitial));
                setVasilhames(vasilhamesInitial);
                setIsotanques(isot);
                setTransbordos(trans);
                setSaidas(Array.isArray(saics) ? saics : []);
                setClientes(cliens);
                setReservas(reservasList || []);
                setEntradas(Array.isArray(ents) ? ents : []);
                setHasLoadedStock(true);
                setLoading(false);
                // Industrialização em paralelo em segundo plano (sem waterfall sequencial).
                const loadIndList = async (fn) => {
                    try {
                        const rows = await fn();
                        return Array.isArray(rows) ? rows : [];
                    }
                    catch {
                        return [];
                    }
                };
                void (async () => {
                    try {
                        const [containersInd, productionsInd, recipesInd, transfersInd, stockInd] = await Promise.all([
                            loadIndList(() => base44.entities.Container.list("-created_date", 2000)),
                            loadIndList(() => base44.entities.Production.list("-created_date", 2000)),
                            loadIndList(() => base44.entities.Recipe.list("-updated_date", 2000)),
                            loadIndList(() => base44.entities.Transfer.list("-created_date", 2000)),
                            loadIndList(() => base44.entities.RawMaterialStock.list("-created_date", 5000)),
                        ]);
                        if (cancelled)
                            return;
                        setIndTanks([]);
                        setIndContainers(containersInd);
                        setIndProductions(productionsInd);
                        setIndRecipes(recipesInd);
                        setIndTransfers(transfersInd);
                        setIndStock(stockInd);
                        setIndStockReady(true);
                    }
                    catch (indErr) {
                        console.warn("[EstoqueEnvio] Industrialização:", indErr);
                        if (cancelled)
                            return;
                        setIndTanks([]);
                        setIndContainers([]);
                        setIndProductions([]);
                        setIndRecipes([]);
                        setIndTransfers([]);
                        setIndStock([]);
                        setIndStockReady(false);
                    }
                })();
                // Reparo legado de vasilhames roda em segundo plano no máximo 1x por sessão.
                if (!EstoqueEnvio._vasilhameRepairRan) {
                    EstoqueEnvio._vasilhameRepairRan = true;
                    void (async () => {
                        try {
                            const { kept, deletedIds } = await unifyDuplicateVasilhames(vasilhamesInitial, entities, { beforeDelete: relinkSaidasVasilhameIds });
                            let vasilhamesOk = deletedIds.length > 0 ? kept : vasilhamesInitial;
                            let changed = deletedIds.length > 0;
                            const repaired = [...vasilhamesOk];
                            const targets = [];
                            repaired.forEach((v, idx) => {
                                if ((v.status || "No Pátio") === "No Pátio" &&
                                    v.placa &&
                                    (v.tipo || "") !== "Tankagem" &&
                                    (v.origem === "transbordo" || v.origem === "manual" || v.fracionado)) {
                                    targets.push({ idx, v });
                                }
                            });
                            for (let i = 0; i < targets.length; i += 8) {
                                const slice = targets.slice(i, i + 8);
                                const results = await Promise.all(slice.map(async ({ idx, v }) => ({
                                    idx,
                                    v,
                                    next: await repairVasilhameComposicao(v, trans, entities),
                                })));
                                for (const r of results) {
                                    if (r.next !== r.v)
                                        changed = true;
                                    repaired[r.idx] = r.next;
                                }
                            }
                            if (changed && !cancelled) {
                                setVasilhames(repaired);
                                setEstoque(computeEstoqueRows(repaired));
                            }
                        }
                        catch (vasErr) {
                            console.warn("[EstoqueEnvio] reparo vasilhames:", vasErr);
                        }
                    })();
                }
            }
            catch {
                if (cancelled)
                    return;
                setEstoque([]);
                setVasilhames([]);
                setIsotanques([]);
                setTransbordos([]);
                setSaidas([]);
                setClientes([]);
                setReservas([]);
                setEntradas([]);
                setIndTanks([]);
                setIndContainers([]);
                setIndProductions([]);
                setIndRecipes([]);
                setIndTransfers([]);
                setIndStock([]);
                setIndStockReady(false);
                stockLoadStartedRef.current = false;
                setLoading(false);
            }
        };
        loadData();
        return () => {
            cancelled = true;
        };
    }, [hasQueryFilter]);
    const q = search.toLowerCase().trim();
    const hasClientFilter = Boolean(clienteFilter) && clienteFilter !== "Todos os clientes";
    /**
     * Mesmo recorte da tela de Estoque: reaplica a fração declarada na entrada
     * e reparte o saldo em embalado / tanque / tanka com a mesma função.
     */
    const estoqueComLocais = useMemo(() => {
        const volumes = applyDeclaredVolumeDecimals({
            estoque,
            entradas,
            transbordos,
            vasilhames,
        });
        const saldoCtx = createEstoqueSaldoContext(volumes.transbordos, saidas, volumes.vasilhames, ajustesManuais, volumes.estoque);
        // Cada recalculo começa sem reivindicações (ctx pode ser reusado em hot path).
        saldoCtx.claimedLitersByVasilhameId.clear();
        saldoCtx.claimedLitersByVasilhameLote?.clear();
        const corrigidoPorId = new Map((volumes.estoque || []).map((row) => [String(row.id), row]));
        // Entradas mais antigas (menor codigo_estoque) reivindicam o tanque primeiro,
        // para o mapa claimedLiters não favorecer linhas soltas sem composição.
        const ordered = [...(estoque || [])].sort((a, b) => {
            const ca = Number(a?.codigo_estoque) || 0;
            const cb = Number(b?.codigo_estoque) || 0;
            if (ca !== cb)
                return ca - cb;
            return String(a?.id || "").localeCompare(String(b?.id || ""));
        });
        return ordered.map((item) => {
            const base = corrigidoPorId.get(String(item?.id)) || item;
            const merged = {
                ...item,
                ...base,
                quantidade: getEstoqueQuantidade(base),
                unidade_medida: getEstoqueUnidade(base),
            };
            const saldo = computeEstoqueSaldo(merged, volumes.transbordos, saidas, volumes.vasilhames, saldoCtx);
            const locais = computeEstoqueQuantidadesPorLocal({ ...merged, saldo_atual: saldo, saldo_final: saldo }, {
                transbordos: volumes.transbordos,
                vasilhames: volumes.vasilhames,
                saidas,
                saldo,
                saldoCtx,
            });
            return {
                ...merged,
                saldo_atual: saldo,
                saldo_final: saldo,
                locais,
            };
        });
    }, [estoque, entradas, transbordos, vasilhames, saidas, ajustesManuais]);
    const produtosAgregados = useMemo(() => {
        const fontes = collectEstoqueEnvioFontes({
            estoque: estoqueComLocais,
            entradas,
            indStock,
            clientes,
            indStockReady,
        }).filter((e) => {
            if (!matchesCliente(e, clienteFilter, clientes))
                return false;
            if (!q)
                return true;
            const hay = `${e.codigo || ""} ${e.produto || ""} ${e.cliente_nome || ""}`.toLowerCase();
            return hay.includes(q);
        });
        // Agregação única (UOM canônica + conversão) — vale para qualquer produto.
        return aggregateEstoqueEnvioProdutos(fontes)
            .map((row) => {
            const reservadoEmbalado = sumReservadoForProdutoCliente(reservas, {
                clienteId: row.clienteId,
                clienteNome: row.cliente_nome,
                produtoCodigo: row.codigo,
                produtoNome: row.produto,
                unidade: row.unidade,
            });
            const reservadoVasilhame = sumReservadoVasilhamesConteudo(vasilhames, reservas, {
                clienteId: row.clienteId,
                clienteNome: row.cliente_nome,
                produtoCodigo: row.codigo,
                produtoNome: row.produto,
                unidade: row.unidade,
            });
            const saldoReservado = Math.round(reservadoEmbalado + reservadoVasilhame);
            // Saldos preservam até 3 casas (ex.: BACTIREP 50 QT com saldo fracionado).
            const saldoAtual = roundVolume(row.saldo || 0);
            const saldoFinal = Math.max(0, roundVolume(saldoAtual - saldoReservado));
            return {
                ...row,
                saldo: saldoAtual,
                saldoReservado,
                saldoFinal,
                saldoEmbalado: roundVolume(row.saldoEmbalado || 0),
                saldoTanque: roundVolume(row.saldoTanque || 0),
                saldoTanka: roundVolume(row.saldoTanka || 0),
                colunasLivro: Boolean(row.colunasLivro),
            };
        })
            .sort((a, b) => {
            // Agrupa visualmente pelo código; dentro do mesmo código, ordena pelo nome
            const byCod = a.codigo.localeCompare(b.codigo, "pt-BR", {
                numeric: true,
            });
            if (byCod !== 0)
                return byCod;
            const byNome = a.produto.localeCompare(b.produto, "pt-BR", {
                sensitivity: "base",
            });
            if (byNome !== 0)
                return byNome;
            return String(a.unidade).localeCompare(String(b.unidade), "pt-BR");
        });
    }, [
        estoqueComLocais,
        entradas,
        indStock,
        indStockReady,
        clienteFilter,
        clientes,
        q,
        reservas,
        vasilhames,
    ]);
    const indVasilhames = useMemo(() => mapIndContainersForEstoqueEnvio({
        containers: indContainers,
        productions: indProductions,
        recipes: indRecipes,
        transfers: indTransfers,
        tankNames: collectTankIdentityNames({ tankas: isotanques }),
    }), [indContainers, indProductions, indRecipes, indTransfers, isotanques]);
    const vasilhamesConsolidados = useMemo(() => [...(vasilhames || []), ...indVasilhames], [vasilhames, indVasilhames]);
    /** MP conhecidas: tanques delas não entram no card nem na coluna Tanque. */
    const materiaPrimaIndex = useMemo(() => buildMateriaPrimaIndex({
        indStock,
        indRecipes,
    }), [indStock, indRecipes]);
    const filteredVasilhames = useMemo(() => {
        return vasilhamesConsolidados
            .filter((v) => {
            const fromInd = v.origem === ORIGEM_INDUSTRIALIZACAO;
            // Tankagem do Transbordo fica no silo. A da Industrialização só entra
            // aqui quando não é o enchimento de uma tanka já cadastrada.
            if (!fromInd && (v.tipo || "") === "Tankagem")
                return false;
            if ((v.status || "No Pátio") !== "No Pátio")
                return false;
            if (!matchesCliente(v, clienteFilter, clientes))
                return false;
            // Matéria-prima (ex.: DOWSIL 9902) não aparece em Vasilhames —
            // os tanques do pátio são do PA (RO SC F656 / F611).
            if (isMateriaPrimaProduto(v.produto_codigo, v.produto_nome, materiaPrimaIndex)) {
                return false;
            }
            if (!q)
                return true;
            const hay = [
                v.codigo,
                v.placa,
                v.barril,
                v.produto_codigo,
                v.produto_nome,
                v.cliente_nome,
                v.lote,
                v.tipo,
            ]
                .join(" ")
                .toLowerCase();
            return hay.includes(q);
        })
            .map((v) => {
            const origem = v.origem === ORIGEM_INDUSTRIALIZACAO
                ? ORIGEM_INDUSTRIALIZACAO
                : ORIGEM_TRANSBORDO;
            const chave = buildVasilhameReservaChave(origem, v.id);
            const reservaAtiva = getVasilhameReservaAtiva(reservas, chave);
            const reservado = Boolean(reservaAtiva) || isVasilhameReservado(reservas, chave);
            const quantidadeEmbalagens = getVasilhameEmbalagensDisponiveis(v);
            const quantidadeReservada = resolveVasilhameQuantidadeReservada(reservaAtiva, v);
            const reservaParcial = reservado &&
                quantidadeEmbalagens > 1 &&
                quantidadeReservada > 0 &&
                quantidadeReservada < quantidadeEmbalagens;
            return {
                ...v,
                origem,
                reservaChave: chave,
                reservado,
                quantidadeEmbalagens,
                quantidadeReservada,
                reservaParcial,
                statusReserva: !reservado
                    ? "Livre"
                    : reservaParcial
                        ? `Parcial (${quantidadeReservada}/${quantidadeEmbalagens})`
                        : "Reservado",
            };
        });
    }, [
        vasilhamesConsolidados,
        clienteFilter,
        clientes,
        q,
        reservas,
        materiaPrimaIndex,
    ]);
    /** Resumo por produto × capacidade (e fracionados) sobre o conjunto filtrado. */
    const vasilhamesResumoPorProduto = useMemo(() => {
        const placaStats = buildPlacaCapacidadeStats(vasilhamesConsolidados);
        const map = new Map();
        for (const v of filteredVasilhames) {
            const codigo = String(v.produto_codigo || "").trim() || "—";
            const produto = String(v.produto_nome || "").trim() || "—";
            const cliente = String(v.cliente_nome || "").trim();
            const key = `${codigo}||${produto.toUpperCase()}||${cliente.toUpperCase()}`;
            const isReservado = v.reservado === true;
            let row = map.get(key);
            if (!row) {
                row = {
                    id: key,
                    codigo,
                    produto,
                    cliente_nome: cliente,
                    cap5000: 0,
                    cap1500: 0,
                    outros: 0,
                    fracionados: 0,
                    total: 0,
                    cap5000Reservado: 0,
                    cap1500Reservado: 0,
                    outrosReservado: 0,
                    fracionadosReservado: 0,
                    totalReservado: 0,
                };
                map.set(key, row);
            }
            row.total += 1;
            if (isReservado)
                row.totalReservado += 1;
            if (v.fracionado === true) {
                row.fracionados += 1;
                if (isReservado)
                    row.fracionadosReservado += 1;
                continue;
            }
            const cap = resolveVasilhameCapacidade(v, placaStats);
            if (matchesCapacidadePadrao(cap, 5000)) {
                row.cap5000 += 1;
                if (isReservado)
                    row.cap5000Reservado += 1;
            }
            else if (matchesCapacidadePadrao(cap, 1500)) {
                row.cap1500 += 1;
                if (isReservado)
                    row.cap1500Reservado += 1;
            }
            else {
                row.outros += 1;
                if (isReservado)
                    row.outrosReservado += 1;
            }
        }
        return [...map.values()].sort((a, b) => {
            const byCod = a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true });
            if (byCod !== 0)
                return byCod;
            const byNome = a.produto.localeCompare(b.produto, "pt-BR", {
                sensitivity: "base",
            });
            if (byNome !== 0)
                return byNome;
            return a.cliente_nome.localeCompare(b.cliente_nome, "pt-BR", {
                sensitivity: "base",
            });
        });
    }, [filteredVasilhames, vasilhamesConsolidados]);
    const unifiedTankas = useMemo(() => mergeTankasUnificadas({
        tankas: isotanques,
        transbordos,
        indContainers,
        indStock,
    }), [isotanques, transbordos, indContainers, indStock]);
    const filteredTankas = useMemo(() => {
        return unifiedTankas
            .filter((t) => {
            if (!matchesCliente(t, clienteFilter, clientes))
                return false;
            if (!q)
                return true;
            const hay = [t.tankaCodigo, t.produto, t.cliente_nome]
                .join(" ")
                .toLowerCase();
            return hay.includes(q);
        })
            .sort((a, b) => String(a.tankaCodigo).localeCompare(String(b.tankaCodigo), undefined, {
            numeric: true,
        }));
    }, [unifiedTankas, clienteFilter, clientes, q]);
    /**
     * Enriquece produtosAgregados com o saldo em vasilhames (Tanque) e tankas (TANKA).
     *
     * Estoque de produtos usa conteúdo real (volume/composição × densidade),
     * nunca a capacidade nominal do tanque.
     * Capacidade (5.000 L / 1.500 L) fica só no resumo de vasilhames.
     * Com colunasLivro, Embalado segue o livro. Tanque e Tanka seguem o
     * conteúdo físico (pátio / silos) quando a visão física está pronta —
     * o livro pode cobrir só o lote de entrada e deixar de fora tankas
     * do mesmo produto (ex.: SISBRAX ACE 75).
     */
    const produtosComBreakdown = useMemo(() => {
        const densidadeByCode = new Map();
        const densidadeByNome = new Map();
        const rememberDens = (cod, nome, raw) => {
            const den = parseDensidade(raw);
            if (!(Number.isFinite(den) && den > 0))
                return;
            if (cod && !densidadeByCode.has(cod))
                densidadeByCode.set(cod, den);
            if (nome && !densidadeByNome.has(nome))
                densidadeByNome.set(nome, den);
        };
        for (const e of estoque) {
            rememberDens(normProdutoKey(e.produto_codigo || ""), normProdutoKey(e.produto_nome || ""), e.densidade);
        }
        for (const mp of indStock || []) {
            rememberDens(normProdutoKey(mp.mp_code || ""), normProdutoKey(mp.mp_name || ""), mp.density);
        }
        for (const recipe of indRecipes || []) {
            rememberDens(normProdutoKey(recipe.code || ""), normProdutoKey(recipe.product_name || ""), recipe.density);
        }
        /** Densidade do produto (kg/L). 0 = desconhecida (não inventar 1,0). */
        function getDensidade(codigoKey, nomeKey) {
            if (codigoKey) {
                const d = densidadeByCode.get(codigoKey);
                if (d > 0)
                    return d;
            }
            if (nomeKey) {
                const d = densidadeByNome.get(nomeKey);
                if (d > 0)
                    return d;
            }
            const matchKey = normalizeProductMatchKey(nomeKey);
            if (matchKey) {
                for (const [nome, dens] of densidadeByNome) {
                    if (normalizeProductMatchKey(nome) === matchKey && dens > 0) {
                        return dens;
                    }
                }
            }
            return 0;
        }
        const physicalUnidadeByKey = new Map();
        const rememberPhysicalUnidade = (prodKey, clienteKey, unidade) => {
            if (!prodKey || !clienteKey || !unidade)
                return;
            const k = `${prodKey}||${clienteKey}`;
            const prev = physicalUnidadeByKey.get(k);
            if (!prev) {
                physicalUnidadeByKey.set(k, unidade);
                return;
            }
            if (prev !== "L")
                return;
            if (unidade !== "L")
                physicalUnidadeByKey.set(k, unidade);
        };
        const lookupPhysicalMap = (map, codigoKey, produtoNome, clienteKey) => {
            const prodKey = normalizeProductMatchKey(produtoNome || "");
            if (codigoKey) {
                const byCode = map.get(`${codigoKey}||${clienteKey}`);
                if (byCode > 0)
                    return byCode;
            }
            if (prodKey) {
                const direct = map.get(`${prodKey}||${clienteKey}`);
                if (direct > 0)
                    return direct;
                for (const [k, val] of map) {
                    if (!k.endsWith(`||${clienteKey}`) || !(val > 0))
                        continue;
                    const pk = k.slice(0, -(`||${clienteKey}`).length);
                    if (pk === prodKey || pk === codigoKey)
                        return val;
                }
            }
            return 0;
        };
        /**
         * Converte litros para a UOM de entrada.
         * Massa sem densidade → 0 (não tratar L como kg).
         */
        function litrosParaUnidadeEntrada(litros, unidade, densKgPorL) {
            if (!(litros > 0))
                return 0;
            if (isUnidadeVolumeEntrada(unidade))
                return litros;
            if (!(densKgPorL > 0))
                return 0;
            return litros * densKgPorL;
        }
        const resolveUnidadeProduto = (codigoKeyV, nomeKeyV, clienteKeyV, baseRows) => {
            const hit = (baseRows || produtosAgregados).find((p) => {
                if (normProdutoKey(p.cliente_nome || "") !== clienteKeyV)
                    return false;
                if (codigoKeyV &&
                    normProdutoKey(p.codigo === "—" ? "" : p.codigo) === codigoKeyV) {
                    return true;
                }
                return nomeKeyV && normProdutoKey(p.produto) === nomeKeyV;
            });
            return hit?.unidade || "kg";
        };
        const rememberOrphanSlot = (slot, orphanByKey) => {
            if (agregadoCoversPhysicalSlot(produtosAgregados, slot))
                return;
            const codigo = String(slot.codigo || "").trim();
            const produto = String(slot.produto || "").trim();
            const clienteNome = String(slot.cliente_nome || "").trim();
            if (!produto || !clienteNome)
                return;
            const cliente = (clientes || []).find((c) => String(c?.nome || "")
                .trim()
                .toLowerCase() === clienteNome.toLowerCase()) || null;
            const key = estoqueEnvioGrupoKey({
                codigo: codigo || "—",
                produto,
                cliente_id: cliente?.id || null,
                cliente_nome: clienteNome,
            });
            const prev = orphanByKey.get(key);
            if (!prev || (!prev.codigo && codigo)) {
                orphanByKey.set(key, {
                    codigo,
                    produto,
                    cliente_nome: clienteNome,
                    cliente_id: cliente?.id || null,
                });
            }
        };
        // ── Acumuladores já na UOM de entrada por produto+cliente ──────────────
        // Tanque e embalado unitário: quantidade física atual (nunca capacidade nominal).
        const orphanByKey = new Map();
        const vasilhameByCode = new Map();
        const vasilhameByNome = new Map();
        const embaladoByCode = new Map();
        const embaladoByNome = new Map();
        for (const v of filteredVasilhames) {
            const codigoKey = normProdutoKey(v.produto_codigo || "");
            const prodKey = normalizeProductMatchKey(v.produto_nome || "");
            const clienteKey = normProdutoKey(v.cliente_nome || "");
            const unidadeV = resolveUnidadeProduto(codigoKey, normProdutoKey(v.produto_nome || ""), clienteKey);
            const dens = getDensidade(codigoKey, normProdutoKey(v.produto_nome || "")) || parseDensidade(v.densidade);
            const isUnitario = isEstoqueEnvioEmbaladoUnitario(v);
            const resolved = resolveQuantidadeFisicaVasilhame(v, unidadeV, dens);
            const vol = resolved.quantidade;
            const unidadeFisica = resolved.unidade;
            if (vol <= 0)
                continue;
            rememberOrphanSlot({
                codigo: v.produto_codigo,
                produto: v.produto_nome,
                cliente_nome: v.cliente_nome,
            }, orphanByKey);
            rememberPhysicalUnidade(prodKey, clienteKey, unidadeFisica);
            const targetByCode = isUnitario ? embaladoByCode : vasilhameByCode;
            const targetByNome = isUnitario ? embaladoByNome : vasilhameByNome;
            if (codigoKey) {
                const k = `${codigoKey}||${clienteKey}`;
                targetByCode.set(k, (targetByCode.get(k) || 0) + vol);
            }
            if (prodKey) {
                const k = `${prodKey}||${clienteKey}`;
                targetByNome.set(k, (targetByNome.get(k) || 0) + vol);
            }
        }
        // Converte cada tanka (L → UOM) com a densidade da própria tanka quando houver.
        const tankaByNome = new Map();
        for (const t of filteredTankas) {
            const volL = Number(t.volumeAtual) || 0;
            if (volL <= 0)
                continue;
            const nomeKey = normProdutoKey(t.produto || "");
            const clienteKey = normProdutoKey(t.cliente_nome || "");
            if (!nomeKey)
                continue;
            const recipe = getLatestRecipeForProduct(indRecipes, t.produto);
            rememberOrphanSlot({
                codigo: recipe?.code || "",
                produto: t.produto,
                cliente_nome: t.cliente_nome,
            }, orphanByKey);
            const unidadeT = resolveUnidadeProduto("", nomeKey, clienteKey);
            const densTanka = parseDensidade(t.densidade);
            const dens = densTanka > 0 ? densTanka : getDensidade("", nomeKey);
            let qtd = litrosParaUnidadeEntrada(volL, unidadeT, dens);
            let unidadeFisica = unidadeT;
            if (qtd <= 0 && volL > 0) {
                if (isUnidadeVolumeEntrada(unidadeT)) {
                    qtd = volL;
                }
                else if (dens > 0) {
                    qtd = volL * dens;
                }
                else {
                    qtd = volL;
                    unidadeFisica = "L";
                }
            }
            if (qtd <= 0)
                continue;
            // Massa em kg fecha sem casas decimais (L × densidade).
            if (!isUnidadeVolumeEntrada(unidadeFisica)) {
                qtd = Math.round(qtd);
            }
            if (qtd <= 0)
                continue;
            const prodKey = normalizeProductMatchKey(t.produto || "");
            rememberPhysicalUnidade(prodKey, clienteKey, unidadeFisica);
            const k = `${prodKey || nomeKey}||${clienteKey}`;
            tankaByNome.set(k, (tankaByNome.get(k) || 0) + qtd);
        }
        const orphanAgregados = [...orphanByKey.values()]
            .map((slot) => {
            const codigo = String(slot.codigo || "").trim() || "—";
            const produto = String(slot.produto || "").trim() || "—";
            const clienteNome = slot.cliente_nome || "";
            const clienteId = slot.cliente_id || null;
            const key = estoqueEnvioGrupoKey({
                codigo,
                produto,
                cliente_id: clienteId,
                cliente_nome: clienteNome,
            });
            const codigoKey = normProdutoKey(codigo === "—" ? "" : codigo);
            const nomeKey = normProdutoKey(produto);
            const prodKey = normalizeProductMatchKey(produto);
            const clienteKey = normProdutoKey(clienteNome);
            const unidadeFisica = physicalUnidadeByKey.get(`${prodKey}||${clienteKey}`);
            const unidade = unidadeFisica ||
                resolveUnidadeProduto(codigoKey, nomeKey, clienteKey);
            const reservadoEmbalado = sumReservadoForProdutoCliente(reservas, {
                clienteId,
                clienteNome,
                produtoCodigo: codigo,
                produtoNome: produto,
                unidade,
            });
            const reservadoVasilhame = sumReservadoVasilhamesConteudo(vasilhames, reservas, {
                clienteId,
                clienteNome,
                produtoCodigo: codigo,
                produtoNome: produto,
                unidade,
            });
            const saldoReservado = Math.round(reservadoEmbalado + reservadoVasilhame);
            return {
                id: key,
                codigo,
                produto,
                unidade,
                saldo: 0,
                saldoEmbalado: 0,
                cliente_nome: clienteNome,
                clienteId,
                saldoReservado,
                saldoFinal: 0,
                orphanPhysical: true,
            };
        })
            .filter((row) => {
            if (q) {
                const hay = `${row.codigo} ${row.produto} ${row.cliente_nome || ""}`.toLowerCase();
                if (!hay.includes(q))
                    return false;
            }
            return true;
        });
        const allAgregados = [...produtosAgregados, ...orphanAgregados];
        const rows = allAgregados.map((p) => {
            const isOrphan = p.orphanPhysical === true;
            const isMateriaPrima = p.tipo_recebimento === "materia_prima" ||
                isMateriaPrimaProduto(p.codigo, p.produto, materiaPrimaIndex);
            const clienteKey = normProdutoKey(p.cliente_nome || "");
            const codigoKey = normProdutoKey(p.codigo === "—" ? "" : p.codigo);
            const prodKey = normalizeProductMatchKey(p.produto || "");
            // MP não herda vasilhames/tanques do pátio (conteúdo é do PA envasado).
            // Tanka (silo) pode conter MP legítima — não zerar.
            const vasilhameQtd = isMateriaPrima
                ? 0
                : lookupPhysicalMap(vasilhameByCode, codigoKey, p.produto, clienteKey) ||
                    lookupPhysicalMap(vasilhameByNome, "", p.produto, clienteKey);
            const embaladoQtd = lookupPhysicalMap(embaladoByCode, codigoKey, p.produto, clienteKey) ||
                lookupPhysicalMap(embaladoByNome, "", p.produto, clienteKey);
            const tankaQtd = lookupPhysicalMap(tankaByNome, "", p.produto, clienteKey);
            const unidadeFisica = physicalUnidadeByKey.get(`${prodKey}||${clienteKey}`);
            const unidadeRow = unidadeFisica || p.unidade;
            const hasTanqueFisico = vasilhameQtd > 0;
            // Livro do Transbordo: Embalado/Tanka partem do livro.
            // Tanque: se há tanque clássico no pátio na mesma UOM, o físico manda —
            // o livro agregado pode reivindicar a mesma placa em várias entradas
            // (REPCLEAN 21×5.000 → 105.000 no pátio vs 113.746 fantasma no livro).
            // Nunca usar capacidade nominal (quebra tanque parcial / fracionado).
            if (p.colunasLivro && !isOrphan) {
                let saldoEmbalado = roundVolume(p.saldoEmbalado || 0);
                let saldoTanka = roundVolume(p.saldoTanka || 0);
                let saldoTanque = isMateriaPrima ? 0 : roundVolume(p.saldoTanque || 0);
                const saldoReservado = p.saldoReservado || 0;
                const bookSaldo = roundVolume(p.saldo || 0);
                const unidadeLivro = p.unidade || unidadeRow;
                const unitsCompatible = !unidadeFisica ||
                    normalizeUnidadeEntrada(unidadeFisica) ===
                        normalizeUnidadeEntrada(unidadeLivro) ||
                    (isUnidadeVolumeEntrada(unidadeFisica) &&
                        isUnidadeVolumeEntrada(unidadeLivro));
                if (!isMateriaPrima && hasTanqueFisico && unitsCompatible) {
                    // Conteúdo real do pátio manda na coluna Tanque (teto e piso).
                    // Livro inflado (REPCLEAN) era tetado; livro zerado com tanques
                    // No Pátio (METANOL Vibra) passa a refletir o físico.
                    saldoTanque = roundVolume(vasilhameQtd);
                }
                const tankaResolvida = resolveSaldoTankaEstoqueEnvio({
                    saldoTankaLivro: saldoTanka,
                    tankaFisica: tankaQtd,
                    unitsCompatible,
                    fisicoPronto: indStockReady,
                });
                saldoTanka = tankaResolvida.saldoTanka;
                const hasTankaFisica = tankaResolvida.fisicoManda;
                if (hasTankaFisica && !isUnidadeVolumeEntrada(unidadeLivro)) {
                    saldoTanka = Math.round(saldoTanka);
                }
                let saldoAtual = roundVolume(saldoEmbalado + saldoTanque + saldoTanka);
                // Sem tanque/tanka físico comparável: mantém o Saldo Atual do livro.
                // Com pátio ou silo: Saldo Atual = soma das colunas (não o livro cru).
                const fisicoMandaSaldo = unitsCompatible && (hasTanqueFisico || hasTankaFisica);
                if (!fisicoMandaSaldo) {
                    saldoAtual = bookSaldo;
                }
                else if (!hasTankaFisica &&
                    bookSaldo > 0 &&
                    saldoAtual > bookSaldo + 0.001) {
                    // Tanque físico acima do livro: não inventar saldo contábil.
                    // Com tanka física, o silo manda — o livro pode estar incompleto.
                    const scale = bookSaldo / saldoAtual;
                    saldoEmbalado = roundVolume(saldoEmbalado * scale);
                    saldoTanque = roundVolume(saldoTanque * scale);
                    saldoTanka = roundVolume(saldoTanka * scale);
                    saldoAtual = roundVolume(saldoEmbalado + saldoTanque + saldoTanka);
                }
                if (hasTankaFisica && !isUnidadeVolumeEntrada(unidadeLivro)) {
                    saldoAtual = Math.round(saldoAtual);
                }
                const saldoFinal = Math.max(0, hasTankaFisica && !isUnidadeVolumeEntrada(unidadeLivro)
                    ? Math.round(saldoAtual - saldoReservado)
                    : roundVolume(saldoAtual - saldoReservado));
                return {
                    ...p,
                    unidade: unidadeLivro,
                    saldo: saldoAtual,
                    saldoTanque,
                    saldoTanka,
                    saldoEmbalado,
                    saldoFinal,
                    saldoReservado,
                };
            }
            let saldoTanque = roundVolume(vasilhameQtd);
            let saldoTanka = roundVolume(tankaQtd);
            let saldoEmbaladoFisico = roundVolume(embaladoQtd);
            let saldoAtual = isOrphan
                ? roundVolume(saldoTanque + saldoTanka + saldoEmbaladoFisico)
                : p.saldo;
            // Físico (tanque + tanka + unitário) não pode exceder o saldo de livro.
            const totalFisico = saldoTanque + saldoTanka + saldoEmbaladoFisico;
            if (!isOrphan &&
                totalFisico > saldoAtual + 0.001 &&
                totalFisico > 0) {
                const scale = saldoAtual / totalFisico;
                saldoTanque = roundVolume(saldoTanque * scale);
                saldoTanka = roundVolume(saldoTanka * scale);
                saldoEmbaladoFisico = roundVolume(saldoEmbaladoFisico * scale);
            }
            // MP sem coluna de livro: residual do livro + unitários físicos (bombona/tambor/IBC).
            const saldoEmbaladoBruto = roundVolume(p.saldoEmbalado || 0);
            const saldoEmbaladoResidual = roundVolume(Math.max(0, saldoEmbaladoBruto - saldoTanque - saldoTanka));
            const saldoEmbalado = isOrphan
                ? saldoEmbaladoFisico
                : roundVolume(saldoEmbaladoResidual + saldoEmbaladoFisico);
            const saldoReservado = p.saldoReservado || 0;
            if (!isOrphan && hasTanqueFisico) {
                saldoAtual = roundVolume(saldoEmbalado + saldoTanque + saldoTanka);
            }
            const saldoFinal = isOrphan || hasTanqueFisico
                ? Math.max(0, roundVolume(saldoAtual - saldoReservado))
                : p.saldoFinal;
            return {
                ...p,
                unidade: unidadeRow,
                saldo: saldoAtual,
                saldoTanque,
                saldoTanka,
                saldoEmbalado,
                saldoFinal,
            };
        });
        const normKey = (v) => String(v || "")
            .trim()
            .replace(/\s+/g, " ")
            .toLowerCase();
        const estoqueById = new Map();
        for (const e of estoque || []) {
            if (e?.id != null)
                estoqueById.set(String(e.id), e);
        }
        const bloqByProdutoKey = new Map();
        for (const b of bloqueiosAtivos || []) {
            const estRef = (b?.legacy_estoque_id != null
                ? estoqueById.get(String(b.legacy_estoque_id))
                : null) ||
                (b?.estoque_produtos_id != null
                    ? estoqueById.get(String(b.estoque_produtos_id))
                    : null);
            const prodNome = String(b?.produto_nome || b?.produto || estRef?.produto || "").trim();
            if (!prodNome)
                continue;
            const cliNome = String(b?.cliente_nome || estRef?.cliente_nome || "").trim();
            const key = `${normKey(prodNome)}|${normKey(cliNome)}`;
            const fallbackKey = `${normKey(prodNome)}|`;
            const tipo = String(b?.tipo_local || "total").toLowerCase();
            const qtd = Number(b?.quantidade ?? b?.quantidade_bloqueada ?? b?.volume_l) || 0;
            if (qtd <= 0)
                continue;
            const addTo = (k) => {
                if (!bloqByProdutoKey.has(k)) {
                    bloqByProdutoKey.set(k, { embalado: 0, tanque: 0, tanka: 0 });
                }
                const entry = bloqByProdutoKey.get(k);
                if (tipo === "embalado")
                    entry.embalado = roundVolume(entry.embalado + qtd);
                else if (tipo === "tanque")
                    entry.tanque = roundVolume(entry.tanque + qtd);
                else if (tipo === "tanka")
                    entry.tanka = roundVolume(entry.tanka + qtd);
            };
            addTo(key);
            if (!cliNome)
                addTo(fallbackKey);
        }
        const withBloqueios = (row) => {
            const k = `${normKey(row.produto)}|${normKey(row.cliente_nome || "")}`;
            const hit = bloqByProdutoKey.get(k) ||
                bloqByProdutoKey.get(`${normKey(row.produto)}|`) ||
                { embalado: 0, tanque: 0, tanka: 0 };
            const bloqEmbalado = roundVolume(hit.embalado || 0);
            const bloqTanque = roundVolume(hit.tanque || 0);
            const bloqTanka = roundVolume(hit.tanka || 0);
            const bloqTotal = roundVolume(bloqEmbalado + bloqTanque + bloqTanka);
            return {
                ...row,
                bloqEmbalado,
                bloqTanque,
                bloqTanka,
                bloqTotal,
            };
        };
        return rows
            .filter((p) => (Number(p.saldo) || 0) > 0)
            .map(applyAce75EstoqueEnvioAjuste)
            .map(applyPhasetreat19472EstoqueEnvioAjuste)
            .map(withBloqueios)
            .sort((a, b) => {
            const byCod = a.codigo.localeCompare(b.codigo, "pt-BR", {
                numeric: true,
            });
            if (byCod !== 0)
                return byCod;
            const byNome = a.produto.localeCompare(b.produto, "pt-BR", {
                sensitivity: "base",
            });
            if (byNome !== 0)
                return byNome;
            return String(a.unidade).localeCompare(String(b.unidade), "pt-BR");
        });
    }, [
        produtosAgregados,
        bloqueiosAtivos,
        estoque,
        filteredVasilhames,
        filteredTankas,
        estoque,
        indStock,
        indRecipes,
        materiaPrimaIndex,
        clientes,
        reservas,
        vasilhames,
        q,
        indStockReady,
    ]);
    const productColorMap = useMemo(() => {
        const map = {};
        let colorIndex = 0;
        filteredTankas.forEach((tank) => {
            const prod = tank.produto || "";
            if (prod && !(prod in map)) {
                map[prod] = PRODUCT_COLORS[colorIndex % PRODUCT_COLORS.length];
                colorIndex++;
            }
        });
        return map;
    }, [filteredTankas]);
    const handleViewTanka = (tank) => {
        // Detalhe alinhado à fonte do volume exibido (evita divergência visual)
        if (tank.volumeSource === "ind_container" ||
            tank.volumeSource === "ind_stock" ||
            tank.volumeSource === "ind_cadastro" ||
            !tank.hasTransbordo) {
            setViewDetalhe(buildIndTankaDetalhe(tank));
        }
        else if (tank.hasTransbordo && tank.isotanque) {
            setViewDetalhe(buildTankaDetalhe({
                isotanque: {
                    ...tank.isotanque,
                    produto_nome: tank.produto || tank.isotanque.produto_nome,
                    cliente_nome: tank.cliente_nome || tank.isotanque.cliente_nome,
                    capacidade: tank.capacidade || tank.isotanque.capacidade,
                },
                transbordos,
                ajustes: ajustesManuais,
            }));
        }
        else {
            setViewDetalhe(buildIndTankaDetalhe(tank));
        }
        setViewOpen(true);
    };
    const handlePDF = async () => {
        const hasData = produtosComBreakdown.length > 0 ||
            filteredVasilhames.length > 0 ||
            filteredTankas.length > 0;
        if (!hasData) {
            toast({
                title: "Nenhum dado para exportar",
                description: "Ajuste o filtro de cliente ou a busca.",
                variant: "destructive",
            });
            return;
        }
        setGenerating(true);
        try {
            const containers = filteredVasilhames.map((v) => ({
                ...v,
                lote: getDominantLote(v.composicao) || v.lote || "",
            }));
            const tanks = filteredTankas.map((tank) => {
                const fillColor = tank.produto ? productColorMap[tank.produto] || null : null;
                const bloqTanka = getBloqueioTanka(bloqueiosIndex, {
                    tankaId: tank.id || tank.isotanque?.id || null,
                    tankaCodigo: tank.tanka || tank.tankaCodigo || tank.isotanque?.nome || "",
                    codigoItku: tank.codigo_itku || tank.isotanque?.codigo_itku || "",
                });
                const bloqProps = {
                    bloqueadoVolume: bloqTanka.totalVolumeL,
                    bloqueioMotivo: bloqTanka.motivoTexto,
                };
                if (tank.hasTransbordo && tank.isotanque && tank.volumeSource === "transbordo") {
                    const lotes = computeTankaLotesDisponiveis({
                        isotanqueId: tank.isotanque.id,
                        tankaCodigo: tank.tankaCodigo,
                        transbordos,
                        ajustes: ajustesManuais,
                        reconcileToVolume: tank.volumeAtual,
                    });
                    return { ...tank, ...bloqProps, lotes, fillColor };
                }
                return {
                    ...tank,
                    ...bloqProps,
                    fillColor,
                    lotes: (Number(tank.volumeAtual) || 0) > 0
                        ? [
                            {
                                lote: tank.lote || "",
                                quantidade_l: roundVolume(tank.volumeAtual || 0),
                            },
                        ]
                        : [],
                };
            });
            const qualityLots = collectControleQualidadeLotes({
                estoque: estoqueComLocais,
                entradas,
                indStock,
                clientes,
                indStockReady,
            }).filter((row) => {
                if (!matchesCliente(row, clienteFilter, clientes))
                    return false;
                if (!q)
                    return true;
                const hay = `${row.codigo} ${row.produto} ${row.lote} ${row.cliente_nome || ""}`.toLowerCase();
                return hay.includes(q);
            });
            const { generateEstoqueEnvioPDF } = await import("@transbordo/lib/pdfEstoque");
            generateEstoqueEnvioPDF({
                client: hasClientFilter ? clienteFilter : "Todos os clientes",
                products: produtosComBreakdown,
                containers,
                containersSummary: vasilhamesResumoPorProduto,
                tanks,
                qualityLots,
            });
            toast({ title: "PDF gerado com sucesso" });
        }
        catch {
            toast({
                title: "Erro ao gerar PDF",
                description: "Tente novamente.",
                variant: "destructive",
            });
        }
        finally {
            setGenerating(false);
        }
    };
    const clienteFilterOptions = useMemo(() => {
        const map = new Map();
        for (const c of clientes || []) {
            const nome = String(c?.nome || "").trim();
            if (!nome)
                continue;
            map.set(nome.toLowerCase(), { id: c.id, nome });
        }
        for (const t of isotanques || []) {
            const nome = String(t?.cliente_nome || t?.client || "").trim();
            if (!nome)
                continue;
            const key = nome.toLowerCase();
            if (!map.has(key))
                map.set(key, { id: `tank-client:${key}`, nome });
        }
        for (const source of [...(indContainers || []), ...(indStock || [])]) {
            const nome = String(source?.client || "").trim();
            if (!nome)
                continue;
            const key = nome.toLowerCase();
            if (!map.has(key))
                map.set(key, { id: `ind-client:${key}`, nome });
        }
        for (const t of unifiedTankas || []) {
            const nome = String(t?.cliente_nome || "").trim();
            if (!nome)
                continue;
            const key = nome.toLowerCase();
            if (!map.has(key))
                map.set(key, { id: `tank-client:${key}`, nome });
        }
        return [
            { id: "all", nome: "Todos os clientes" },
            ...[...map.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" })),
        ];
    }, [clientes, isotanques, indContainers, indStock, unifiedTankas]);
    const canExportPdf = hasQueryFilter &&
        !loading &&
        (produtosComBreakdown.length > 0 ||
            filteredVasilhames.length > 0 ||
            filteredTankas.length > 0);
    return (_jsxs("div", { className: "h-full min-h-0 overflow-y-auto space-y-6", children: [_jsxs("div", { className: "flex flex-col sm:flex-row sm:items-center justify-between gap-4", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: "Estoque Envio" }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: hasClientFilter
                                    ? `Estoque consolidado de ${clienteFilter}`
                                    : "Visão consolidada do estoque por cliente (produtos, vasilhames e tankas)" })] }), _jsxs(Button, { onClick: handlePDF, disabled: generating || !canExportPdf, className: "flex items-center gap-2 whitespace-nowrap bg-primary hover:bg-primary/90", children: [_jsx(FileText, { className: "w-4 h-4" }), generating ? "Gerando..." : "Gerar PDF"] })] }), _jsxs("div", { className: "flex items-center gap-4 flex-wrap", children: [_jsxs("div", { className: "relative flex-1 min-w-[260px] max-w-md", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { value: search, onChange: (e) => setSearch(e.target.value), placeholder: "Buscar produto, c\u00F3digo, placa, tanka...", className: "pl-10 bg-card" })] }), _jsx("div", { className: "w-56", children: _jsx(SearchableSelect, { value: clienteFilter, onChange: (label) => setClienteFilter(label), options: clienteFilterOptions, getOptionLabel: (c) => c.nome, getOptionValue: (c) => c.id, placeholder: "Selecione um cliente..." }) })] }), !hasQueryFilter ? (_jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm p-12 text-center space-y-2", children: [_jsx(Search, { className: "w-8 h-8 text-muted-foreground/50 mx-auto" }), _jsx("p", { className: "text-sm font-medium text-foreground", children: "Selecione um cliente ou fa\u00E7a uma busca para consultar o estoque" }), _jsx("p", { className: "text-xs text-muted-foreground", children: "Os saldos de produtos, vasilhames e tankas s\u00E3o carregados sob demanda para manter a tela r\u00E1pida." })] })) : loading ? (_jsxs("div", { className: "flex flex-col items-center justify-center h-64 gap-3", children: [_jsx("div", { className: "w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" }), _jsx("p", { className: "text-xs text-muted-foreground", children: "Carregando estoque..." })] })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm", children: [_jsxs("div", { className: "px-5 py-4 border-b border-border flex items-center gap-2", children: [_jsx(Package, { className: "w-4 h-4 text-primary" }), _jsx("h3", { className: "text-sm font-semibold text-foreground", children: "Estoque de produtos" }), _jsx("span", { className: "text-xs font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground", children: produtosComBreakdown.length })] }), produtosComBreakdown.length === 0 ? (_jsx("div", { className: "p-8 text-center text-sm text-muted-foreground", children: "Nenhum produto com saldo para o filtro selecionado." })) : (_jsx("div", { className: "overflow-x-auto max-h-96 overflow-y-auto", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10", children: [_jsx("th", { className: "px-4 py-3 font-medium", children: "C\u00F3digo" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Produto" }), !hasClientFilter && (_jsx("th", { className: "px-4 py-3 font-medium", children: "Cliente" })), _jsx("th", { className: "px-4 py-3 font-medium text-right whitespace-nowrap", children: "Embalado" }), _jsx("th", { className: "px-4 py-3 font-medium text-right whitespace-nowrap", children: "Tanque" }), _jsx("th", { className: "px-4 py-3 font-medium text-right whitespace-nowrap", children: "TANKA" }), _jsx("th", { className: "px-4 py-3 font-medium text-right", children: "Saldo Atual" }), _jsx("th", { className: "px-4 py-3 font-medium text-right", children: "Reservado" }), _jsx("th", { className: "px-4 py-3 font-medium text-right", children: "Saldo Final" }), _jsx("th", { className: "px-4 py-3 font-medium text-center", children: "Unidade" })] }) }), _jsx("tbody", { children: (() => {
                                                let groupIndex = 0;
                                                return produtosComBreakdown.map((p, i) => {
                                                    const prevCodigo = i > 0 ? produtosComBreakdown[i - 1].codigo : null;
                                                    const isNewCodigoGroup = p.codigo !== prevCodigo;
                                                    if (isNewCodigoGroup && i > 0)
                                                        groupIndex += 1;
                                                    return (_jsxs("tr", { className: `border-b border-border last:border-0 hover:bg-muted/40 transition-colors ${groupIndex % 2 === 1 ? "bg-muted/20" : ""} ${isNewCodigoGroup && i > 0
                                                            ? "border-t-2 border-t-border"
                                                            : ""}`, children: [_jsx("td", { className: "px-4 py-3 font-mono text-muted-foreground", children: isNewCodigoGroup ? (p.codigo) : (_jsx("span", { className: "text-muted-foreground/40", title: p.codigo, children: "\u21B3" })) }), _jsx("td", { className: "px-4 py-3 font-medium text-foreground", children: p.produto }), !hasClientFilter && (_jsx("td", { className: "px-4 py-3 text-muted-foreground", children: p.cliente_nome || "—" })), _jsxs("td", { className: "px-4 py-3 text-right", children: [_jsx(SaldoBadge, { tone: p.saldoEmbalado > 0 ? "blue" : "muted", children: p.saldoEmbalado > 0
                                                                            ? formatSaldo(p.saldoEmbalado, p.unidade)
                                                                            : "—" }), p.bloqEmbalado > 0 && (_jsxs("p", { className: "text-[10px] font-semibold text-red-600 dark:text-red-400 mt-0.5 leading-tight whitespace-nowrap", children: ["Bloq: ", formatSaldo(p.bloqEmbalado, p.unidade)] }))] }), _jsxs("td", { className: "px-4 py-3 text-right", children: [_jsx(SaldoBadge, { tone: p.saldoTanque > 0 ? "blue" : "muted", children: p.saldoTanque > 0
                                                                            ? formatSaldo(p.saldoTanque, p.unidade)
                                                                            : "—" }), p.bloqTanque > 0 && (_jsxs("p", { className: "text-[10px] font-semibold text-red-600 dark:text-red-400 mt-0.5 leading-tight whitespace-nowrap", children: ["Bloq: ", formatSaldo(p.bloqTanque, p.unidade)] }))] }), _jsxs("td", { className: "px-4 py-3 text-right", children: [_jsx(SaldoBadge, { tone: p.saldoTanka > 0 ? "blue" : "muted", children: p.saldoTanka > 0
                                                                            ? formatSaldo(p.saldoTanka, p.unidade)
                                                                            : "—" }), p.bloqTanka > 0 && (_jsxs("p", { className: "text-[10px] font-semibold text-red-600 dark:text-red-400 mt-0.5 leading-tight whitespace-nowrap", children: ["Bloq: ", formatSaldo(p.bloqTanka, p.unidade)] }))] }), _jsx("td", { className: "px-4 py-3 text-right", children: _jsx(SaldoBadge, { tone: "blue", children: formatQuantidade(p.saldo, { empty: "-" }) }) }), _jsx("td", { className: "px-4 py-3 text-right", children: _jsx(SaldoBadge, { tone: p.saldoReservado > 0 ? "amber" : "muted", children: formatSaldo(p.saldoReservado, p.unidade) }) }), _jsxs("td", { className: "px-4 py-3 text-right", children: [_jsx(SaldoBadge, { tone: "emerald", children: formatQuantidade(p.saldoFinal, { empty: "-" }) }), p.bloqTotal > 0 && (_jsxs("p", { className: "text-[10px] font-semibold text-red-600 dark:text-red-400 mt-0.5 leading-tight whitespace-nowrap", children: ["Bloq: ", formatQuantidade(p.bloqTotal, { empty: "-" })] }))] }), _jsx("td", { className: "px-4 py-3 text-center font-semibold text-primary", children: p.unidade })] }, p.id));
                                                });
                                            })() })] }) }))] }), _jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm", children: [_jsxs("div", { className: "px-5 py-4 border-b border-border flex items-center gap-2", children: [_jsx(BoxIcon, { className: "w-4 h-4 text-primary" }), _jsx("h3", { className: "text-sm font-semibold text-foreground", children: "Vasilhames" }), _jsx("span", { className: "text-xs font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground", children: filteredVasilhames.length })] }), _jsxs("div", { className: "px-5 py-3 border-b border-border bg-muted/20", children: [_jsx("p", { className: "text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1", children: "Resumo por produto / capacidade" }), _jsx("p", { className: "text-[11px] text-muted-foreground mb-2", children: "Em cada capacidade: total no p\u00E1tio e, quando houver, quantidade reservada." }), vasilhamesResumoPorProduto.length === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground py-1", children: "Nenhum vasilhame para resumir no filtro atual." })) : (_jsx("div", { className: "overflow-x-auto rounded-lg border border-border bg-card", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-left text-[11px] text-muted-foreground border-b border-border bg-muted/40 uppercase", children: [_jsx("th", { className: "px-3 py-2 font-medium", children: "C\u00F3digo" }), _jsx("th", { className: "px-3 py-2 font-medium", children: "Produto" }), !hasClientFilter && (_jsx("th", { className: "px-3 py-2 font-medium", children: "Cliente" })), _jsx("th", { className: "px-3 py-2 font-medium text-right", children: "5.000 L" }), _jsx("th", { className: "px-3 py-2 font-medium text-right", children: "1.500 L" }), _jsx("th", { className: "px-3 py-2 font-medium text-right", title: "Capacidades diferentes de 5.000 L e 1.500 L", children: "Outros" }), _jsx("th", { className: "px-3 py-2 font-medium text-right", children: "Fracionados" }), _jsx("th", { className: "px-3 py-2 font-medium text-right", children: "Total" })] }) }), _jsx("tbody", { children: vasilhamesResumoPorProduto.map((row, i) => (_jsxs("tr", { className: `border-b border-border last:border-0 ${i % 2 === 1 ? "bg-muted/20" : ""}`, children: [_jsx("td", { className: "px-3 py-2 font-mono text-muted-foreground", children: row.codigo }), _jsx("td", { className: "px-3 py-2 font-medium text-foreground", children: row.produto }), !hasClientFilter && (_jsx("td", { className: "px-3 py-2 text-muted-foreground", children: row.cliente_nome || "—" })), _jsx("td", { className: "px-3 py-2 text-right", children: _jsx(CapacidadeCount, { total: row.cap5000, reservado: row.cap5000Reservado }) }), _jsx("td", { className: "px-3 py-2 text-right", children: _jsx(CapacidadeCount, { total: row.cap1500, reservado: row.cap1500Reservado }) }), _jsx("td", { className: "px-3 py-2 text-right", children: _jsx(CapacidadeCount, { total: row.outros, reservado: row.outrosReservado }) }), _jsx("td", { className: "px-3 py-2 text-right", children: _jsx(CapacidadeCount, { total: row.fracionados, reservado: row.fracionadosReservado }) }), _jsx("td", { className: "px-3 py-2 text-right font-semibold text-foreground", children: _jsx(CapacidadeCount, { total: row.total, reservado: row.totalReservado }) })] }, row.id))) })] }) }))] }), filteredVasilhames.length === 0 ? (_jsx("div", { className: "p-8 text-center text-sm text-muted-foreground", children: "Nenhum vasilhame no p\u00E1tio para o filtro selecionado." })) : (_jsx("div", { className: "overflow-x-auto max-h-96 overflow-y-auto", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10", children: [_jsx("th", { className: "px-4 py-3 font-medium", children: "N\u00BA Placa" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "N\u00BA Barril" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Tipo" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Produto" }), !hasClientFilter && (_jsx("th", { className: "px-4 py-3 font-medium", children: "Cliente" })), _jsx("th", { className: "px-4 py-3 font-medium", children: "Lote" }), _jsx("th", { className: "px-4 py-3 font-medium text-right", children: "Volume (L)" }), _jsx("th", { className: "px-4 py-3 font-medium text-center", children: "Status" })] }) }), _jsx("tbody", { children: filteredVasilhames.map((v, i) => {
                                                const dominant = getDominantLote(v.composicao) || v.lote || "—";
                                                return (_jsxs("tr", { className: `border-b border-border last:border-0 hover:bg-muted/40 transition-colors ${i % 2 === 1 ? "bg-muted/20" : ""}`, children: [_jsx("td", { className: "px-4 py-3 font-medium text-foreground", children: v.placa || "—" }), _jsx("td", { className: "px-4 py-3 text-muted-foreground", children: v.barril || "—" }), _jsxs("td", { className: "px-4 py-3 text-muted-foreground", children: [v.tipo || "—", v.fracionado ? (_jsx("span", { className: "ml-1.5 inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-800", children: "Frac." })) : null] }), _jsx("td", { className: "px-4 py-3 font-medium text-foreground", children: v.produto_nome || "—" }), !hasClientFilter && (_jsx("td", { className: "px-4 py-3 text-muted-foreground", children: v.cliente_nome || "—" })), _jsx("td", { className: "px-4 py-3 text-muted-foreground", children: dominant }), _jsx("td", { className: "px-4 py-3 text-right", children: _jsx("span", { className: "inline-flex px-2.5 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-700", children: formatVolume(v.volume, { empty: "—" }) }) }), _jsx("td", { className: "px-4 py-3 text-center", children: _jsx(StatusReservaBadge, { reservado: v.reservado, reservaParcial: v.reservaParcial, quantidadeReservada: v.quantidadeReservada, quantidadeEmbalagens: v.quantidadeEmbalagens }) })] }, v.reservaChave || v.id));
                                            }) })] }) }))] }), _jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm p-6", children: [_jsxs("div", { className: "flex items-center gap-3 mb-6 pb-4 border-b border-border flex-wrap", children: [_jsx(Cylinder, { className: "w-4 h-4 text-primary" }), _jsx("h3", { className: "text-sm font-semibold text-foreground", children: "Tankas" }), _jsxs("span", { className: "text-sm text-muted-foreground", children: [filteredTankas.length, " tanka(s)"] }), _jsxs("span", { className: "text-sm font-medium text-foreground/80 ml-auto", children: [formatVolume(filteredTankas.reduce((sum, t) => sum + t.volumeAtual, 0)), " ", "L"] })] }), filteredTankas.length === 0 ? (_jsx("div", { className: "py-12 text-center text-sm text-muted-foreground", children: "Nenhuma tanka para o filtro selecionado." })) : (_jsx("div", { className: "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-6", children: filteredTankas.map((tank) => {
                                    const bloqTanka = getBloqueioTanka(bloqueiosIndex, {
                                        tankaId: tank.id || tank.isotanque?.id || null,
                                        tankaCodigo: tank.tanka || tank.tankaCodigo || tank.isotanque?.nome || "",
                                        codigoItku: tank.codigo_itku || tank.isotanque?.codigo_itku || "",
                                    });
                                    return (_jsx(TankSilo, { tanka: tank.tanka || tank.tankaCodigo, capacidade: tank.capacidade || 0, volume: tank.volumeAtual, produto: tank.produto, fillColor: tank.produto ? productColorMap[tank.produto] : null, observacao: tank.observacao, bloqueadoVolume: bloqTanka.totalVolumeL, bloqueioMotivo: bloqTanka.motivoTexto, onView: () => handleViewTanka(tank) }, tank.id));
                                }) }))] })] })), _jsx(TankagemViewDialog, { open: viewOpen, onClose: () => {
                    setViewOpen(false);
                    setViewDetalhe(null);
                }, detalhe: viewDetalhe, bloqueios: viewDetalhe
                    ? getBloqueioTanka(bloqueiosIndex, {
                        tankaId: viewDetalhe.id || viewDetalhe.isotanque_id || null,
                        tankaCodigo: viewDetalhe.tanka || "",
                        codigoItku: viewDetalhe.codigo_itku || "",
                    }).items
                    : [] })] }));
}
