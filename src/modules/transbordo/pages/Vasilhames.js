import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useState, useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { entities } from '@transbordo/services/entities';
import { criarMonitorGravacoes } from "@shared/lib/monitorGravacoes";
import CorrecoesPendentes from "@shared/components/CorrecoesPendentes";
import { loadTransbordoWorkspaceLists, invalidateTransbordoWorkspaceCache, patchTransbordoWorkspaceVasilhame, } from '@transbordo/services/transbordoWorkspace';
import { withScreenLoadPerf } from '@shared/lib/perfMarks';
import { useDebouncedValue } from '@shared/hooks/useDebouncedValue';
import { ServerPaginationBar } from '@shared/components/ServerPaginationBar';
import { DEFAULT_PAGE_SIZE } from '@shared/lib/pagination';
import { listProdutos } from '@transbordo/lib/cadastroProdutosCentral';
import { Search, Eye, Pencil, Truck, X, Printer, FileText, Lock } from "lucide-react";
import LotBlockedIndicator from "@shared/components/estoque/LotBlockedIndicator";
import { listBloqueiosAtivos, peekBloqueiosAtivos, indexBloqueiosAtivos, getBloqueioVasilhame, BLOQUEIOS_CHANGED_EVENT, } from "@shared/lib/bloqueiosSaldo";
import { Button } from "@shared/components/ui/button";
import { SelectDot } from "@shared/components/ui/SelectDot";
import { useInternalAuth as useAuth } from "@/lib/InternalAuthContext";
import { useToast } from "@shared/components/ui/use-toast";
import { RowActionButton } from "@shared/components/ui/RowActionButton";
import { Input } from "@shared/components/ui/input";
import { Label } from "@shared/components/ui/label";
import { matchesSearchText, normalizeSearchKey } from "@shared/lib/utils";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, } from "@shared/components/ui/dialog";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import VasilhameModal from "@transbordo/components/vasilhame/VasilhameModal";
import VasilhameViewDialog from "@transbordo/components/vasilhame/VasilhameViewDialog";
import { formatVolume, formatMass, parseDensidade, roundVolume, roundMass, resolveVolumeMassaOperacional, massaKgFromLitrosOperacionais, } from "@transbordo/lib/format";
import { applyDeclaredVolumeDecimals, persistDeclaredVolumeDecimals, } from "@transbordo/lib/declaredVolume";
import { normalizeVasilhameLote, getDominantLote, loteExibidoDoVasilhame, LOTE_APORTE_ANTERIOR, collapsedPlacaHealPatch, repairEmbaladoKgStoredAsLitersPatch, repairVolumeFromDestinosPatch, repairComposicaoKgFromDensidadePatch, healSaidaVolumesFromVasilhames, resolveVasilhameOperacionalPar, resolveVasilhameDisplayMetrics, resolveFracionadoFromTransbordos, resolveVasilhameLoteDatas, applyLoteDatasToComposicao, rescaleComposicaoToVolume, applyEditedLotesToComposicao, resolveVasilhameNumeroOp, healMissingNumeroOpPatch, unifyDuplicateVasilhames, previewUnifiedVasilhames, } from "@transbordo/lib/vasilhameComposicao";
import { upsertFiltracaoForVasilhame, syncFiltracaoFromVasilhame, } from "@transbordo/lib/filtracao";
import { pickChangedVasilhameFields, resolveVasilhameData, } from "@transbordo/lib/vasilhameData";
import { calcInclusiveCalendarDays } from "@/i18n/formatters";
import { syncEstoqueSaldos, resolveEstoqueIdsFromVasilhame, isVasilhameExpedido, isVasilhameLinkedToEstoque, findTransbordosForVasilhame, isEstoqueEmbalado, getEstoqueUnidadeEntrada, isUnidadeVolumeEntrada, normalizeUnidadeEntrada, resolveVolumeVasilhameParaBaixa, } from "@transbordo/lib/estoqueSaldo";
import { litrosToGal } from "@transbordo/lib/conversao";
import { healLinkedLotes, syncSaidaLoteDoVasilhame, syncSaidaPlacaDoVasilhame, syncSaidaVolumeDoVasilhame, } from "@transbordo/lib/cascadeEntradaUpdate";
import { healTransbordoDensidadeMassaPatch, healVasilhameDensidadeMassaPatch, resolveDensidadeVasilhame, } from "@transbordo/lib/densidadeOperacional";
import { isDestinoEmbalagemUnitaria, isVasilhameLegadoEmbalado, getQuantidadeEmbalagensFromVasilhame, getVolumePorEmbalagemFromVasilhame, buildPlacaEmbalagens, } from "@transbordo/lib/tiposEmbalagem";
import { consolidateUnitarioVasilhamesDuplicados, splitConsolidatedUnitarioVasilhames, } from "@transbordo/lib/transbordoEmbalado";
import NumberInputBr from "@transbordo/components/NumberInputBr";
import PrintContainerLabelDialog from "@industrializacao/components/vasilhames/PrintContainerLabelDialog";
import { labelRequiresManualVolume, stripAggregatedQtyPrefix, suggestLabelVolumePlaceholder, } from "@industrializacao/lib/packagingTypes";
import { resolveProdutoPublicToken } from "@transbordo/lib/ensureProdutoPublicToken";
import { collectConvencionalItemsForVasilhame, buildVasilhameYardRestorePatch, resolveVasilhameExpedidoDisplay, } from "@transbordo/lib/vasilhamePatio";
import { reconcileVasilhamesFromEntradas } from "@transbordo/lib/syncVasilhamesFromEntrada";
import { reconcileEntradasComVasilhames, reconcileOrigemVasilhameTransbordo, } from "@transbordo/lib/vasilhameOrigemTransbordo";
import { relinkSaidasVasilhameIds } from "@transbordo/lib/vasilhameSaidaLink";
import { relinkReservasVasilhamesTransbordo } from "@painel/lib/vasilhameReservas";
import { healNomesProdutoVasilhameTransbordo, resolveNomeProdutoVasilhame, vasilhameVeioDeTransbordoConvencional, withNomeProdutoVasilhame, } from "@transbordo/lib/produtoNomeVasilhame";
/** Nome comercial da tela: tanque de transbordo deste produto usa 18112. */
function presentVasilhameTela(row) {
    return withNomeProdutoVasilhame(normalizeVasilhameLote(row));
}
function presentVasilhamesTela(rows) {
    return (rows || []).map(presentVasilhameTela);
}
/** Ao salvar, mantém o nome comercial do tanque de transbordo deste produto. */
function nomeProdutoAoSalvarVasilhame(vasilhame, payload) {
    const nomeAtual = String(payload?.produto_nome ?? vasilhame?.produto_nome ?? "").trim();
    if (!vasilhameVeioDeTransbordoConvencional(vasilhame))
        return nomeAtual;
    return (resolveNomeProdutoVasilhame({
        produto_codigo: payload?.produto_codigo ?? vasilhame?.produto_codigo,
        produto_nome: nomeAtual,
    }) || nomeAtual);
}
/** Aponta saídas e reservas para o vasilhame que permanece após unificar. */
async function relinkVasilhameRefs(replacements, db) {
    await relinkSaidasVasilhameIds(replacements, db);
    await relinkReservasVasilhamesTransbordo(replacements, db);
}
/**
 * Gravações simultâneas nos heals. Acima disso o Postgres estoura
 * statement_timeout no UPDATE do formulário (a mesma tabela fica saturada).
 */
const HEAL_CONCURRENCY = 3;
function isStatementTimeout(err) {
    return /statement timeout/i.test(String(err?.message || ""));
}
/** Uma nova tentativa depois que os heals em voo soltam o lock da linha. */
async function updateVasilhameRow(id, patch) {
    try {
        return await entities.vasilhames.update(id, patch);
    }
    catch (err) {
        if (!isStatementTimeout(err))
            throw err;
        await new Promise((resolve) => setTimeout(resolve, 700));
        return await entities.vasilhames.update(id, patch);
    }
}
/** Executa `fn` sobre `items` em lotes concorrentes, preservando a ordem. */
async function mapInChunks(items, size, fn) {
    const results = [];
    for (let i = 0; i < items.length; i += size) {
        const chunk = items.slice(i, i + size);
        results.push(...(await Promise.all(chunk.map(fn))));
    }
    return results;
}
/** Chave de agrupamento por cliente (id, com fallback para o nome). */
function clienteKeyOf(vasilhame) {
    return String(vasilhame?.cliente_id || (vasilhame?.cliente_nome || "").trim().toLowerCase() || "");
}
function labelUnidadeEntrada(unidade) {
    const u = normalizeUnidadeEntrada(unidade);
    if (u === "l")
        return "L";
    if (u === "gal")
        return "gal";
    if (u === "kg")
        return "kg";
    if (u === "lb")
        return "lb";
    return String(unidade || "").trim() || "";
}
/** Resolve se o vasilhame veio de estoque embalado e a UOM da entrada. */
function resolveVasilhameMedida(vasilhame, transbordos = [], estoqueById = null) {
    const composicao = Array.isArray(vasilhame?.composicao)
        ? vasilhame.composicao
        : [];
    if (estoqueById) {
        for (const c of composicao) {
            const est = estoqueById.get(c.estoque_id) || estoqueById.get(c.entrada_id);
            if (!est)
                continue;
            return {
                embalado: isEstoqueEmbalado(est),
                unidade: getEstoqueUnidadeEntrada(est),
            };
        }
    }
    const related = findTransbordosForVasilhame(vasilhame, transbordos);
    for (const t of related) {
        for (const o of t.origens || []) {
            if (o.tipo_origem === "embalado" || o.embalado) {
                const est = estoqueById?.get(o.entrada_id);
                const umEstoque = est ? getEstoqueUnidadeEntrada(est) : "";
                return {
                    embalado: true,
                    unidade: normalizeUnidadeEntrada(umEstoque) === "gal"
                        ? umEstoque
                        : o.unidade_medida || "kg",
                };
            }
            if (o.entrada_id &&
                (!o.tipo_origem ||
                    o.tipo_origem === "entrada" ||
                    o.tipo_origem === "estoque")) {
                const est = estoqueById?.get(o.entrada_id);
                if (est) {
                    return {
                        embalado: isEstoqueEmbalado(est),
                        unidade: getEstoqueUnidadeEntrada(est),
                    };
                }
                return {
                    embalado: false,
                    unidade: o.unidade_medida || "L",
                };
            }
        }
    }
    if (isDestinoEmbalagemUnitaria(vasilhame?.tipo) ||
        isVasilhameLegadoEmbalado(vasilhame?.tipo)) {
        return { embalado: true, unidade: "kg" };
    }
    return { embalado: false, unidade: "L" };
}
function renderVolumeQuantidadeCells(vasilhame, medida, transbordos = [], { produtos = [], entradas = [] } = {}) {
    const densOperacional = resolveDensidadeVasilhame({
        vasilhame,
        produtos,
        entradas,
        transbordos,
    });
    const metrics = resolveVasilhameDisplayMetrics(vasilhame, {
        transbordos,
        densidade: densOperacional || vasilhame?.densidade,
    });
    const dens = densOperacional || metrics.densidade || vasilhame?.densidade;
    const vDisplay = {
        ...vasilhame,
        volume: metrics.volume,
        peso_liquido: metrics.massa,
    };
    // Fracionado é o destino parcial do tanque (TB), mesmo com mais de um lote na composição.
    const fracionadoBadge = resolveFracionadoFromTransbordos(vasilhame, transbordos) ? (_jsx("span", { className: "ml-2 inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-primary/10 text-blue-800", children: "Fracionado" })) : null;
    const umLabel = labelUnidadeEntrada(medida.unidade);
    const isEmbalado = Boolean(medida.embalado);
    const umIsVolume = isUnidadeVolumeEntrada(medida.unidade);
    const densidade = dens;
    if (isEmbalado && !umIsVolume) {
        // Envasado em L: litros operacionais do tanque prevalecem sobre massa÷dens
        // (evita 1.665 L quando o heal corrompeu peso com dens×kg).
        const volL = Number(vDisplay.volume) || 0;
        const densN = parseDensidade(densidade);
        const massKg = densN > 0 && volL > 0
            ? massaKgFromLitrosOperacionais(volL, densN, Number(vDisplay.peso_liquido) || 0)
            : Number(vDisplay.peso_liquido) > 0
                ? Number(vDisplay.peso_liquido)
                : 0;
        const volTxt = volL > 0
            ? `${formatVolume(volL, { empty: "-" })} L`
            : (() => {
                const fromMass = resolveVolumeMassaOperacional({
                    massa: massKg,
                    densidade,
                }).volume;
                return fromMass > 0
                    ? `${formatVolume(fromMass, { empty: "-" })} L`
                    : "-";
            })();
        const qtdTxt = massKg > 0
            ? `${formatMass(massKg, { empty: "-" })}${umLabel ? ` ${umLabel}` : ""}`
            : "-";
        return {
            volume: _jsx("span", { className: "whitespace-nowrap", children: volTxt }),
            quantidade: (_jsxs("span", { className: "inline-flex items-center whitespace-nowrap", children: [qtdTxt, fracionadoBadge] })),
        };
    }
    if (isEmbalado && umIsVolume) {
        const qtdVol = Number(vDisplay.volume) || 0;
        const resolved = resolveVolumeMassaOperacional({
            volume: qtdVol,
            densidade,
        });
        const emGal = normalizeUnidadeEntrada(medida.unidade) === "gal";
        const volTxt = qtdVol > 0
            ? `${formatVolume(qtdVol, { empty: "-" })} L`
            : "-";
        const qtdTxt = emGal
            ? qtdVol > 0
                ? `${formatVolume(litrosToGal(qtdVol), { empty: "-" })} gal`
                : "-"
            : parseDensidade(densidade) > 0 && resolved.massa > 0
                ? `${formatMass(resolved.massa, { empty: "-" })} kg`
                : volTxt;
        return {
            volume: (_jsxs("span", { className: "inline-flex items-center whitespace-nowrap", children: [volTxt, fracionadoBadge] })),
            quantidade: _jsx("span", { className: "whitespace-nowrap", children: qtdTxt }),
        };
    }
    // Granel: volume em L + quantidade em kg (L×dens da entrada quando disponível)
    const resolved = resolveVolumeMassaOperacional({
        volume: Number(vDisplay.volume) || 0,
        massa: parseDensidade(densidade) > 0 ? 0 : Number(vDisplay.peso_liquido) || 0,
        densidade,
    });
    return {
        volume: (_jsxs("span", { className: "inline-flex items-center whitespace-nowrap", children: [resolved.volume > 0
                    ? `${formatVolume(resolved.volume, { empty: "-" })} L`
                    : "-", fracionadoBadge] })),
        quantidade: (_jsx("span", { className: "whitespace-nowrap", children: resolved.massa > 0
                ? `${formatMass(resolved.massa, { empty: "-" })} kg`
                : "-" })),
    };
}
export default function Vasilhames() {
    const [vasilhames, setVasilhames] = useState([]);
    const [produtos, setProdutos] = useState([]);
    const [clientes, setClientes] = useState([]);
    const [search, setSearch] = useState("");
    const [clienteFilter, setClienteFilter] = useState("");
    const [statusFilter, setStatusFilter] = useState("");
    const [modalOpen, setModalOpen] = useState(false);
    const [editingVasilhame, setEditingVasilhame] = useState(null);
    const [readOnly, setReadOnly] = useState(false);
    const [viewVasilhame, setViewVasilhame] = useState(null);
    const [viewOpen, setViewOpen] = useState(false);
    const [saidaVasilhame, setSaidaVasilhame] = useState(null);
    const [saidaData, setSaidaData] = useState("");
    const [saidaQtdEmbalagens, setSaidaQtdEmbalagens] = useState("");
    const [saidaError, setSaidaError] = useState("");
    const [loading, setLoading] = useState(true);
    const [syncing, setSyncing] = useState(false);
    const [pendentes, setPendentes] = useState([]);
    const [page, setPage] = useState(1);
    const loadSeqRef = useRef(0);
    const debouncedSearch = useDebouncedValue(search);
    const [labelVasilhame, setLabelVasilhame] = useState(null);
    const [transbordos, setTransbordos] = useState([]);
    const [estoqueById, setEstoqueById] = useState(() => new Map());
    const [saidas, setSaidas] = useState([]);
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
    const { user } = useAuth();
    const { toast } = useToast();
    const [selectedIds, setSelectedIds] = useState(() => new Set());
    // Itens de saída convencional por vasilhame (para exibir volume/qtd de expedidos).
    const saidaItemsByVasilhame = useMemo(() => {
        const map = new Map();
        for (const saida of saidas) {
            for (const item of saida.itens || []) {
                if (item?.tipo !== "convencional" || !item.vasilhame_id)
                    continue;
                const list = map.get(item.vasilhame_id) || [];
                list.push({ saida, item });
                map.set(item.vasilhame_id, list);
            }
        }
        return map;
    }, [saidas]);
    const loteDatasEdicao = useMemo(() => editingVasilhame
        ? resolveVasilhameLoteDatas(editingVasilhame, estoqueById, { transbordos })
        : null, [editingVasilhame, estoqueById, transbordos]);
    const loteDatasEtiqueta = useMemo(() => labelVasilhame
        ? resolveVasilhameLoteDatas(labelVasilhame, estoqueById, { transbordos })
        : null, [labelVasilhame, estoqueById, transbordos]);
    const [estoqueFilterItem, setEstoqueFilterItem] = useState(null);
    const location = useLocation();
    const navigate = useNavigate();
    const estoqueFilterId = location.state?.estoqueId || null;
    const estoqueFilterCodigo = location.state?.estoqueCodigo || null;
    const clearEstoqueFilter = () => {
        setEstoqueFilterItem(null);
        navigate(location.pathname, { replace: true, state: {} });
    };
    useEffect(() => {
        if (!estoqueFilterId) {
            setEstoqueFilterItem(null);
            return;
        }
        setStatusFilter("No Pátio");
        let cancelled = false;
        entities.estoque
            .list()
            .then((list) => {
            if (cancelled)
                return;
            setEstoqueFilterItem((list || []).find((e) => e.id === estoqueFilterId) || {
                id: estoqueFilterId,
            });
        })
            .catch(() => {
            if (!cancelled)
                setEstoqueFilterItem({ id: estoqueFilterId });
        });
        return () => {
            cancelled = true;
        };
    }, [estoqueFilterId]);
    const aplicarCorrecoes = async () => {
        const correcao = criarMonitorGravacoes(entities, { simular: false });
        try {
            await loadData({ silent: true, correcao });
        }
        finally {
            invalidateTransbordoWorkspaceCache();
            void loadData({ silent: true });
        }
        return correcao.resultado;
    };
    const loadData = async ({ silent = false, correcao = null } = {}) => {
        const seq = ++loadSeqRef.current;
        const isStale = () => seq !== loadSeqRef.current;
        await withScreenLoadPerf("vasilhames", async () => {
            if (!silent)
                setLoading(true);
            try {
                // Workspace (vasilhames/transbordos/estoque/saidas) é compartilhado e cacheado;
                // gravações da própria tela (silent) forçam releitura.
                // `entradas.list` dispara antes do workspace para que a leitura de estoque
                // reaproveite a mesma ida a 01_estoque_produtos (ver estoqueProdutos.js).
                const [ents, workspace, prods, cliens] = await Promise.all([
                    entities.entradas.list(undefined, { skipTankHydration: true }).catch((err) => {
                        console.warn("[Transbordo] Falha ao carregar entradas:", err);
                        return [];
                    }),
                    loadTransbordoWorkspaceLists({ force: silent }),
                    listProdutos({ modulo: "ARMAZENAGEM" }).catch((err) => {
                        console.warn("[Transbordo] Falha ao carregar produtos:", err);
                        return [];
                    }),
                    entities.clientes.list().catch((err) => {
                        console.warn("[Transbordo] Falha ao carregar clientes:", err);
                        return [];
                    }),
                ]);
                if (isStale())
                    return;
                // PAINT FIRST: listas cruas na tela; heals/reconcile rodam em segundo plano.
                paintRaw(workspace, prods, cliens);
                if (!silent)
                    setLoading(false);
                const sync = runBackgroundSync({
                    seq, isStale, workspace, prods, cliens, ents, correcao,
                });
                if (correcao)
                    await sync;
            }
            catch (err) {
                if (correcao)
                    throw err;
                console.error("[Transbordo] Falha ao carregar vasilhames:", err);
                if (isStale())
                    return;
                if (!silent)
                    setVasilhames([]);
                if (!silent)
                    setLoading(false);
            }
        });
    };
    const paintRaw = (workspace, prods, cliens) => {
        setSaidas(workspace.saidas || []);
        setTransbordos(workspace.transbordos || []);
        setEstoqueById(new Map((workspace.estoque || []).filter((e) => e?.id).map((e) => [e.id, e])));
        setVasilhames(presentVasilhamesTela(workspace.vasilhames));
        setProdutos(prods);
        setClientes(cliens);
    };
    /**
     * Consolidação + heals/reconcile em segundo plano (mesmas regras de antes),
     * com as gravações concorrentes em lotes de HEAL_CONCURRENCY.
     *
     * Sem `correcao`: nada é gravado e só os ajustes de campo aparecem na tela.
     * Reparos que unem, criam ou excluem linhas ficam de fora, porque a tela não
     * pode mostrar linha que não existe no banco.
     * Com `correcao` (monitor): percorre todos os reparos. Simulado, monta a prévia
     * sem mexer na tela; real, grava. O caminho é o mesmo, então a prévia mostra o
     * resultado final da sequência.
     */
    const runBackgroundSync = async ({ seq, isStale, workspace, prods, cliens, ents, correcao = null, }) => {
        if (isStale())
            return;
        setSyncing(true);
        let wroteSomething = false;
        const seed = {
            vasilhames: workspace.vasilhames || [],
            transbordos: workspace.transbordos || [],
            estoque: workspace.estoque || [],
            saidas: workspace.saidas || [],
        };
        const previa = Boolean(correcao?.simular);
        const db = (correcao || criarMonitorGravacoes(entities, { seed })).entities;
        const relink = (replacements) => relinkVasilhameRefs(replacements, db);
        try {
            let { vasilhames: vas, transbordos: trans, estoque: ests, saidas: saidasList } = workspace;
            // Uma linha por tanque físico no pátio (fracionado + completação = 1 linha).
            // Roda antes dos heals: eles são longos e a execução pode ficar obsoleta.
            if (correcao)
                try {
                    const unified = await unifyDuplicateVasilhames(vas, db, {
                        beforeDelete: relink,
                    });
                    if (unified.failedDeletes?.length && !previa && !isStale()) {
                        const first = unified.failedDeletes[0];
                        toast({
                            title: `Não foi possível unificar o tanque ${first.placa}`,
                            description: first.message.replace(/^\[[^\]]+\]\s*/, ""),
                            variant: "destructive",
                        });
                    }
                    if (unified.deletedIds.length > 0) {
                        wroteSomething = true;
                        if (!previa)
                            invalidateTransbordoWorkspaceCache();
                        vas = unified.kept;
                        if (!previa && !isStale())
                            setVasilhames(presentVasilhamesTela(vas));
                    }
                }
                catch (err) {
                    console.error("[Transbordo] Falha ao unificar tanques duplicados:", err);
                }
            if (isStale())
                return;
            // Consolida bombonas/IBC/tambores No Pátio do mesmo OP em 1 linha
            // e desfaz mesclagem indevida quando os volumes por unidade diferem (ex.: 1.000 L + 411 L).
            if (correcao) {
                try {
                    const splitRes = await splitConsolidatedUnitarioVasilhames(vas, trans, db);
                    const consolidated = await consolidateUnitarioVasilhamesDuplicados(db);
                    if (splitRes?.updated > 0 ||
                        splitRes?.created > 0 ||
                        consolidated?.mergedGroups > 0 ||
                        consolidated?.deleted > 0) {
                        wroteSomething = true;
                        // Lista de base mudou (linhas removidas/fundidas/separadas): relê antes dos heals.
                        const fresh = previa
                            ? {
                                vasilhames: await db.vasilhames.list(),
                                transbordos: await db.transbordos.list(),
                                estoque: await db.estoque.list(),
                                saidas: await db.saidas.list(),
                            }
                            : await loadTransbordoWorkspaceLists({ force: true });
                        vas = fresh.vasilhames;
                        trans = fresh.transbordos;
                        ests = fresh.estoque;
                        saidasList = fresh.saidas;
                        if (!previa && !isStale())
                            paintRaw(fresh, prods, cliens);
                    }
                }
                catch (consErr) {
                    console.warn("[Vasilhames] Consolidação unitária:", consErr);
                }
            }
            if (isStale())
                return;
            let vasilhameRows = vas;
            let estoqueRows = ests;
            if (correcao)
                try {
                    const healed = await reconcileVasilhamesFromEntradas({
                        entradas: ents,
                        estoque: ests,
                        vasilhames: vas,
                        produtos: prods,
                        entitiesApi: db,
                    });
                    if (healed.changed) {
                        wroteSomething = true;
                        vasilhameRows = healed.vasilhames;
                        estoqueRows = healed.estoque;
                    }
                }
                catch (err) {
                    console.error("[Transbordo] Falha ao registrar vasilhames da entrada:", err);
                }
            const volumes = applyDeclaredVolumeDecimals({
                estoque: estoqueRows,
                entradas: ents,
                transbordos: trans,
                vasilhames: vasilhameRows,
            });
            // Sem sobrepor com o heal: os dois escrevem 01_vasilhames ao mesmo tempo
            // e o UPDATE do formulário espera lock até o statement timeout.
            if (!isStale()) {
                await persistDeclaredVolumeDecimals(volumes, db);
            }
            if (isStale())
                return;
            // Repara massa de OPs embalados (evita dens × kg no volume persistido).
            let transbordosAlinhados = volumes.transbordos || [];
            try {
                const densCtxOp = {
                    produtos: prods,
                    entradas: [...(volumes.estoque || []), ...(ents || [])],
                };
                const densUpdates = [];
                const nextTrans = [];
                for (const t of transbordosAlinhados) {
                    const patch = healTransbordoDensidadeMassaPatch(t, densCtxOp);
                    if (!patch) {
                        nextTrans.push(t);
                        continue;
                    }
                    densUpdates.push({ id: t.id, ...patch });
                    nextTrans.push({ ...t, ...patch });
                }
                if (densUpdates.length > 0 && !isStale()) {
                    await db.transbordos.bulkUpdate(densUpdates);
                    wroteSomething = true;
                }
                transbordosAlinhados = nextTrans;
            }
            catch (densErr) {
                console.error("[Transbordo] Falha ao alinhar densidade/massa dos OPs:", densErr);
            }
            const vasById = new Map((volumes.vasilhames || []).filter((v) => v?.id).map((v) => [v.id, v]));
            const produtoFiltrado = new Set((prods || []).filter((p) => p.filtrado).map((p) => p.id));
            const healVasilhame = async (raw) => {
                const source = vasById.get(raw.id) || raw;
                if (isStale())
                    return normalizeVasilhameLote(source);
                const patchDestinos = repairVolumeFromDestinosPatch(source, transbordosAlinhados);
                const patchPlaca = collapsedPlacaHealPatch(source, transbordosAlinhados);
                const patchKgL = repairEmbaladoKgStoredAsLitersPatch(source, transbordosAlinhados);
                const afterStructural = {
                    ...source,
                    ...(patchDestinos || {}),
                    ...(patchPlaca || {}),
                    ...(patchKgL || {}),
                };
                const densCtx = {
                    produtos: prods,
                    entradas: [...(volumes.estoque || []), ...(ents || [])],
                    transbordos: transbordosAlinhados,
                };
                // Densidade da entrada do lote (ex.: 0,7908) prevalece sobre dens do produto no OP.
                const patchEntradaDens = healVasilhameDensidadeMassaPatch(afterStructural, densCtx);
                const afterDens = {
                    ...afterStructural,
                    ...(patchEntradaDens || {}),
                };
                const patchKgDens = repairComposicaoKgFromDensidadePatch(afterDens);
                const patch = patchDestinos ||
                    patchPlaca ||
                    patchKgL ||
                    patchEntradaDens ||
                    patchKgDens
                    ? {
                        ...(patchDestinos || {}),
                        ...(patchPlaca || {}),
                        ...(patchKgL || {}),
                        ...(patchEntradaDens || {}),
                        ...(patchKgDens || {}),
                    }
                    : null;
                if (!patch)
                    return normalizeVasilhameLote(source);
                try {
                    const updated = await db.vasilhames.update(raw.id, patch);
                    wroteSomething = true;
                    const row = normalizeVasilhameLote({
                        ...source,
                        ...(updated || {}),
                        ...patch,
                    });
                    if (produtoFiltrado.has(row.produto_id) && !isStale()) {
                        await upsertFiltracaoForVasilhame(db, row, {
                            codigo: row.codigo,
                            transbordo_id: row.transbordo_id,
                        });
                    }
                    return row;
                }
                catch (err) {
                    console.error("[Transbordo] Falha ao restaurar composição do vasilhame:", err);
                    return normalizeVasilhameLote(source);
                }
            };
            const list = await mapInChunks(vas || [], HEAL_CONCURRENCY, healVasilhame);
            if (isStale())
                return;
            let aligned = list;
            let alignedTransbordos = transbordosAlinhados;
            try {
                const healed = await healLinkedLotes({
                    estoqueRows: volumes.estoque,
                    transbordos: transbordosAlinhados,
                    vasilhames: list,
                    saidas: saidasList,
                    entitiesApi: db,
                });
                aligned = (healed.vasilhames || list).map((row) => normalizeVasilhameLote(row));
                alignedTransbordos = healed.transbordos || transbordosAlinhados;
            }
            catch (err) {
                console.error("[Transbordo] Falha ao alinhar lote dos vasilhames:", err);
            }
            const alignFracionado = async (row) => {
                if (isStale())
                    return row;
                const noPatio = (row.tipo || "Vasilhame") === "Vasilhame" &&
                    (row.status || "No Pátio") === "No Pátio" &&
                    !row.data_saida;
                const fracionado = noPatio
                    ? resolveFracionadoFromTransbordos(row, alignedTransbordos)
                    : !!row.fracionado;
                if (!noPatio || Boolean(row.fracionado) === fracionado)
                    return row;
                const next = { ...row, fracionado };
                try {
                    await db.vasilhames.update(row.id, { fracionado });
                    wroteSomething = true;
                    if (!fracionado && produtoFiltrado.has(next.produto_id)) {
                        await upsertFiltracaoForVasilhame(db, next, {
                            codigo: next.codigo,
                            transbordo_id: next.transbordo_id,
                        });
                    }
                }
                catch (err) {
                    console.error("[Transbordo] Falha ao alinhar fracionado do vasilhame:", err);
                }
                return next;
            };
            const withFracionado = await mapInChunks(aligned, HEAL_CONCURRENCY, alignFracionado);
            // Restaura ID (numero_op) ausente a partir da composição e unifica
            // duplicatas da mesma placa (ex.: 2 lotes no mesmo OP gerando 2 linhas).
            let patioAligned = withFracionado;
            if (!isStale()) {
                try {
                    const healNumeroOp = async (row) => {
                        if (isStale())
                            return row;
                        const patch = healMissingNumeroOpPatch(row, alignedTransbordos);
                        if (!patch)
                            return row;
                        try {
                            const updated = await db.vasilhames.update(row.id, patch);
                            wroteSomething = true;
                            return normalizeVasilhameLote({
                                ...row,
                                ...(updated || {}),
                                ...patch,
                                codigo: patch.numero_op,
                            });
                        }
                        catch (err) {
                            console.error("[Transbordo] Falha ao restaurar ID do vasilhame:", err);
                            return row;
                        }
                    };
                    patioAligned = await mapInChunks(withFracionado, HEAL_CONCURRENCY, healNumeroOp);
                    const unified = correcao
                        ? await unifyDuplicateVasilhames(patioAligned, db, { beforeDelete: relink })
                        : null;
                    if (unified?.deletedIds?.length) {
                        wroteSomething = true;
                        patioAligned = unified.kept || patioAligned;
                    }
                    else if (unified?.kept?.length) {
                        patioAligned = unified.kept;
                    }
                }
                catch (err) {
                    console.error("[Transbordo] Falha ao unificar vasilhames duplicados:", err);
                }
            }
            let saidasAlinhadas = saidasList || [];
            if (!isStale()) {
                try {
                    const volHealed = await healSaidaVolumesFromVasilhames({
                        saidas: saidasAlinhadas,
                        vasilhames: patioAligned,
                        transbordos: alignedTransbordos,
                        entitiesApi: db,
                    });
                    saidasAlinhadas = volHealed.saidas || saidasAlinhadas;
                }
                catch (err) {
                    console.error("[Transbordo] Falha ao alinhar volume das saídas:", err);
                }
            }
            if (!isStale()) {
                try {
                    const recovered = await reconcileEntradasComVasilhames({
                        entradas: ents,
                        vasilhames: patioAligned,
                        entities: db,
                    });
                    const origemHeal = await reconcileOrigemVasilhameTransbordo({
                        vasilhames: patioAligned,
                        transbordos: alignedTransbordos,
                        entradas: recovered.entradas || ents,
                        estoque: volumes.estoque,
                        entities: db,
                    });
                    if (origemHeal.changed) {
                        wroteSomething = true;
                        patioAligned = origemHeal.vasilhames.map((row) => normalizeVasilhameLote(row));
                    }
                }
                catch (err) {
                    console.error("[Transbordo] Falha ao corrigir tanque de origem do transbordo:", err);
                }
            }
            if (!isStale()) {
                try {
                    const nomeHeal = await healNomesProdutoVasilhameTransbordo(patioAligned, db, { concurrency: HEAL_CONCURRENCY });
                    if (nomeHeal.changed)
                        wroteSomething = true;
                    patioAligned = nomeHeal.vasilhames.map((row) => normalizeVasilhameLote(row));
                }
                catch (err) {
                    console.error("[Transbordo] Falha ao gravar o nome comercial dos vasilhames:", err);
                    patioAligned = presentVasilhamesTela(patioAligned);
                }
            }
            if (previa || isStale())
                return;
            // Gravações do heal deixam o snapshot compartilhado desatualizado.
            // Não invalida se o usuário já salvou: o patch do formulário precisa ficar.
            if (correcao && wroteSomething)
                invalidateTransbordoWorkspaceCache();
            setEstoqueById(new Map((volumes.estoque || []).filter((e) => e?.id).map((e) => [e.id, e])));
            setTransbordos(alignedTransbordos);
            setVasilhames(presentVasilhamesTela(patioAligned));
            setSaidas(saidasAlinhadas);
            if (!correcao) {
                const simulacao = criarMonitorGravacoes(entities, { seed: structuredClone(seed) });
                await runBackgroundSync({
                    seq,
                    isStale,
                    prods,
                    cliens,
                    workspace: structuredClone(seed),
                    ents: structuredClone(ents || []),
                    correcao: simulacao,
                });
                if (!isStale())
                    setPendentes(simulacao.pendentes());
            }
        }
        catch (err) {
            if (correcao)
                throw err;
            console.error("[Transbordo] Falha na sincronização de vasilhames:", err);
        }
        finally {
            if (seq === loadSeqRef.current)
                setSyncing(false);
        }
    };
    useEffect(() => {
        loadData();
        return () => {
            // Invalida execuções pendentes (carga/sync) ao desmontar.
            loadSeqRef.current += 1;
        };
    }, []);
    const filtered = useMemo(() => {
        const q = normalizeSearchKey(debouncedSearch);
        return vasilhames.filter((v) => {
            // Tankagem fica só na tela de Tankagem
            if ((v.tipo || "") === "Tankagem")
                return false;
            if (estoqueFilterId) {
                if (!estoqueFilterItem)
                    return false;
                // Saldo no pátio: tanque já expedido não compõe o estoque atual,
                // mesmo que o lote do cadastro tenha sido alterado depois.
                if (isVasilhameExpedido(v))
                    return false;
                if (!isVasilhameLinkedToEstoque(v, estoqueFilterItem, {
                    transbordos,
                    vasilhames,
                })) {
                    return false;
                }
            }
            const matchSearch = !q ||
                matchesSearchText(resolveVasilhameNumeroOp(v, transbordos) || v.codigo, q) ||
                matchesSearchText(v.placa, q) ||
                matchesSearchText(v.barril, q) ||
                matchesSearchText(v.produto_codigo, q) ||
                matchesSearchText(v.produto_nome, q) ||
                matchesSearchText(withNomeProdutoVasilhame(v)?.produto_nome, q) ||
                matchesSearchText(v.cliente_nome, q) ||
                matchesSearchText(v.lote, q);
            const matchCliente = !clienteFilter ||
                clienteFilter === "Todos os clientes" ||
                v.cliente_nome === clienteFilter;
            const matchStatus = !statusFilter ||
                statusFilter === "Todos" ||
                (v.status || "No Pátio") === statusFilter;
            return matchSearch && matchCliente && matchStatus;
        });
    }, [
        vasilhames,
        transbordos,
        debouncedSearch,
        clienteFilter,
        statusFilter,
        estoqueFilterId,
        estoqueFilterItem,
    ]);
    useEffect(() => {
        setPage(1);
    }, [debouncedSearch, clienteFilter, statusFilter, estoqueFilterId]);
    const pagedRows = useMemo(() => {
        const totalPages = Math.max(1, Math.ceil(filtered.length / DEFAULT_PAGE_SIZE));
        const current = Math.min(page, totalPages);
        const start = (current - 1) * DEFAULT_PAGE_SIZE;
        return filtered.slice(start, start + DEFAULT_PAGE_SIZE);
    }, [filtered, page]);
    const formatDate = (d) => {
        if (!d)
            return "-";
        const raw = String(d);
        const date = raw.includes("T")
            ? new Date(raw)
            : new Date(`${raw.slice(0, 10)}T00:00:00`);
        if (Number.isNaN(date.getTime()))
            return "-";
        return date.toLocaleDateString("pt-BR");
    };
    const handleEdit = (v) => {
        setEditingVasilhame(presentVasilhameTela(v));
        setReadOnly(false);
        setModalOpen(true);
    };
    const handleView = (v) => {
        setViewVasilhame(presentVasilhameTela(v));
        setViewOpen(true);
    };
    const handlePrintLabel = (v) => {
        if (!v?.id)
            return;
        setLabelVasilhame(presentVasilhameTela(v));
    };
    // Mesma fonte da grade (destinos/OP/composição). O campo persistido pode
    // estar zerado enquanto o tanque ainda tem conteúdo exibível.
    const labelResolved = useMemo(() => {
        if (!labelVasilhame)
            return null;
        const linkedItems = saidaItemsByVasilhame.get(labelVasilhame.id) || [];
        const base = resolveVasilhameExpedidoDisplay(labelVasilhame, {
            linkedItems,
            transbordos,
        });
        const operacional = resolveVasilhameOperacionalPar(base, {
            transbordos,
            densidade: base?.densidade,
        });
        let volume = roundVolume(operacional.volume || 0);
        let peso = roundMass(operacional.massa || 0);
        if (volume <= 0) {
            volume = roundVolume(resolveVolumeVasilhameParaBaixa(base, transbordos) || 0);
        }
        if (volume <= 0 || peso <= 0) {
            const patch = buildVasilhameYardRestorePatch(base, {
                linkedItems,
                transbordos,
            });
            if (patch) {
                if (volume <= 0 && Number(patch.volume) > 0) {
                    volume = roundVolume(patch.volume);
                }
                if (peso <= 0 && Number(patch.peso_liquido) > 0) {
                    peso = roundMass(patch.peso_liquido);
                }
            }
        }
        if (volume <= 0) {
            const fromComp = (base.composicao || []).reduce((s, c) => s + (Number(c.quantidade_l) || 0), 0);
            if (fromComp > 0)
                volume = roundVolume(fromComp);
        }
        if (peso <= 0 && volume > 0) {
            const dens = parseDensidade(base.densidade) || parseDensidade(operacional.densidade);
            if (dens > 0)
                peso = roundMass(volume * dens);
        }
        const tara = roundMass(base.tara || 0);
        return {
            ...base,
            volume,
            peso_liquido: peso,
            peso_bruto: peso > 0 ? roundMass(tara + peso) : base.peso_bruto,
        };
    }, [labelVasilhame, saidaItemsByVasilhame, transbordos]);
    const labelUnitVolume = useMemo(() => {
        if (!labelResolved)
            return 0;
        const unitContainer = {
            type: labelResolved.tipo,
            tipo: labelResolved.tipo,
            container_number: labelResolved.placa,
            placa: labelResolved.placa,
        };
        if (!labelRequiresManualVolume(unitContainer))
            return 0;
        const fromVasilhame = getVolumePorEmbalagemFromVasilhame(labelResolved);
        if (fromVasilhame > 0)
            return Math.round(fromVasilhame);
        const fromType = suggestLabelVolumePlaceholder(labelResolved.tipo);
        if (fromType > 0)
            return Math.round(fromType);
        const fromPlate = suggestLabelVolumePlaceholder(stripAggregatedQtyPrefix(labelResolved.placa || ""));
        return fromPlate > 0 ? Math.round(fromPlate) : 0;
    }, [labelResolved]);
    const labelInitialVolume = useMemo(() => {
        if (!labelResolved)
            return "";
        if (labelUnitVolume > 0)
            return labelUnitVolume;
        const tankVol = Number(labelResolved.volume) || 0;
        return tankVol > 0 ? Math.round(tankVol) : "";
    }, [labelResolved, labelUnitVolume]);
    const labelContainer = labelResolved
        ? {
            id: labelResolved.id,
            product: labelResolved.produto_nome || "—",
            lot: loteExibidoDoVasilhame(labelResolved) || "—",
            client: labelResolved.cliente_nome,
            op_number: labelResolved.codigo || "—",
            container_number: labelResolved.placa || "",
            barril_number: labelResolved.barril || "",
            type: labelResolved.tipo || "",
            volume: labelResolved.volume,
            volume_por_embalagem: labelUnitVolume || getVolumePorEmbalagemFromVasilhame(labelResolved) || 0,
            tare: labelResolved.tara || 0,
            net_weight: labelResolved.peso_liquido,
            gross_weight: labelResolved.peso_bruto,
            created_date: labelResolved.created_at || labelResolved.created_date,
            composicao: labelResolved.composicao,
        }
        : null;
    const labelDensity = (() => {
        if (!labelResolved)
            return undefined;
        const produto = (produtos || []).find((p) => labelResolved.produto_id &&
            String(p.id) === String(labelResolved.produto_id)) ||
            (produtos || []).find((p) => p.codigo &&
                labelResolved.produto_codigo &&
                String(p.codigo) === String(labelResolved.produto_codigo));
        const densProduto = parseDensidade(produto?.densidade);
        // Produto com densidade tabelada: usa o cadastro (ex.: 1,1 → 200 L = 220 kg).
        if (produto?.densidade_tabelada && densProduto > 0)
            return densProduto;
        const dens = parseDensidade(labelResolved.densidade);
        if (dens > 0)
            return dens;
        // Sem densidade no vasilhame: cai no cadastro do produto antes do
        // fallback peso÷volume (que vira ~1 quando o peso foi gravado em L).
        if (densProduto > 0)
            return densProduto;
        const vol = Number(labelResolved.volume) || 0;
        const net = Number(labelResolved.peso_liquido) || 0;
        if (vol > 0 && net > 0)
            return net / vol;
        return undefined;
    })();
    const syncEstoqueFromVasilhame = async (vasilhame) => {
        if (!vasilhame)
            return;
        try {
            const [transbordos, estoqueList] = await Promise.all([
                entities.transbordos.list(),
                entities.estoque.list(),
            ]);
            const ids = resolveEstoqueIdsFromVasilhame(vasilhame, transbordos, estoqueList);
            if (ids.length > 0) {
                await syncEstoqueSaldos(ids);
            }
        }
        catch (err) {
            console.error("[ChemFlow] Sync saldo após saída de vasilhame:", err);
            toast({
                title: "Vasilhame salvo, mas o saldo do estoque não foi recalculado",
                description: `${err?.message || "Falha na sincronização."} Atualize a página antes de movimentar este lote.`,
                variant: "destructive",
            });
        }
    };
    const handleSave = async (data) => {
        const prevExpedido = editingVasilhame &&
            ((editingVasilhame.status || "") === "Expedido" ||
                (editingVasilhame.data_saida != null &&
                    String(editingVasilhame.data_saida).trim() !== ""));
        const nextExpedido = (data?.status || "") === "Expedido" ||
            (data?.data_saida != null && String(data.data_saida).trim() !== "");
        let saved = editingVasilhame;
        let volumeChanged = false;
        let densChanged = false;
        if (editingVasilhame) {
            // Heals da listagem escrevem na mesma tabela. Sem interromper, o UPDATE
            // do formulário fica na fila e o Postgres cancela por statement timeout.
            loadSeqRef.current += 1;
            setSyncing(false);
            // Fabricação/validade não são colunas do vasilhame: ficam na composição do lote.
            const { data_fabricacao: nextFabricacao, data_validade: nextValidade, lotes: _lotesForm, ...vasilhameData } = data;
            let payload = {
                ...vasilhameData,
                produto_nome: nomeProdutoAoSalvarVasilhame(editingVasilhame, vasilhameData),
            };
            const newLote = String(data?.lote ?? "").trim();
            const oldLote = String(editingVasilhame.lote || "").trim();
            const lotesEditados = Array.isArray(data?.lotes) ? data.lotes : [];
            const multiLote = lotesEditados.length > 1;
            let lotesRenamed = false;
            densChanged =
                Math.abs(parseDensidade(data?.densidade) - parseDensidade(editingVasilhame.densidade)) > 1e-6;
            // Vários lotes: cada linha edita o próprio lote e volume, sem ratear um no outro.
            if (multiLote) {
                const nextComp = applyEditedLotesToComposicao(editingVasilhame.composicao, lotesEditados, data.densidade ?? editingVasilhame.densidade);
                const volumeFinal = roundVolume(nextComp.reduce((s, c) => s + (Number(c.quantidade_l) || 0), 0));
                const dens = parseDensidade(data.densidade ?? editingVasilhame.densidade);
                const pesoLiq = dens > 0
                    ? roundMass(volumeFinal * dens)
                    : roundMass(nextComp.reduce((s, c) => s + (Number(c.quantidade_kg) || 0), 0));
                const taraFinal = roundMass(data.tara ?? editingVasilhame.tara ?? 0);
                lotesRenamed = lotesEditados.some((l) => String(l.lote || "").trim() !== String(l.lote_original || "").trim());
                const prevByLote = new Map();
                for (const c of editingVasilhame.composicao || []) {
                    const key = String(c.lote || "").trim();
                    prevByLote.set(key, (prevByLote.get(key) || 0) + (Number(c.quantidade_l) || 0));
                }
                volumeChanged = lotesEditados.some((l) => roundVolume(l.volume) !==
                    roundVolume(prevByLote.get(String(l.lote_original || "").trim()) || 0));
                payload = {
                    ...payload,
                    composicao: nextComp,
                    lote: getDominantLote(nextComp) || newLote || null,
                    volume: volumeFinal,
                    peso_liquido: pesoLiq,
                    peso_bruto: roundMass(taraFinal + pesoLiq),
                };
            }
            // Lote da tela é o campo editável; a composição precisa acompanhar,
            // senão loadData/normalizeVasilhameLote reverte pelo lote dominante.
            if (!multiLote && newLote !== oldLote) {
                const prevComp = Array.isArray(editingVasilhame.composicao)
                    ? editingVasilhame.composicao
                    : [];
                const uniqueLotes = new Set(prevComp
                    .map((c) => String(c.lote || "").trim())
                    .filter(Boolean));
                const editedAt = new Date().toISOString();
                const stampSingleLoteEdit = (c) => {
                    const prevLote = String(c.lote || oldLote || "").trim() || null;
                    const prevOriginal = String(c.lote_original || prevLote || "").trim() || null;
                    const origEstId = c.origem_estoque_id || c.estoque_id || c.entrada_id || null;
                    const prevHist = Array.isArray(c.lote_historico) ? c.lote_historico : [];
                    return {
                        ...c,
                        lote: newLote,
                        lote_original: prevOriginal,
                        ...(origEstId ? { origem_estoque_id: origEstId } : {}),
                        lote_manual: true,
                        lote_historico: [
                            ...prevHist,
                            { de: prevLote, para: newLote, alterado_em: editedAt },
                        ],
                    };
                };
                let nextComp;
                if (prevComp.length === 0) {
                    const vol = Number(data.volume ?? editingVasilhame.volume) || 0;
                    const origemIds = resolveEstoqueIdsFromVasilhame(editingVasilhame, transbordos, [...estoqueById.values()]);
                    const inferredEstoqueId = origemIds.length === 1 ? origemIds[0] : null;
                    const resolvedEstId = editingVasilhame.composicao?.[0]?.origem_estoque_id ||
                        editingVasilhame.composicao?.[0]?.estoque_id ||
                        inferredEstoqueId;
                    nextComp = newLote
                        ? [
                            {
                                lote: newLote,
                                lote_original: oldLote || newLote || null,
                                lote_manual: true,
                                lote_historico: [
                                    { de: oldLote || null, para: newLote, alterado_em: editedAt },
                                ],
                                quantidade_l: vol,
                                quantidade_kg: Number(data.peso_liquido ?? editingVasilhame.peso_liquido) ||
                                    0,
                                origem_estoque_id: resolvedEstId,
                                estoque_id: resolvedEstId,
                                entrada_id: editingVasilhame.composicao?.[0]?.entrada_id ||
                                    resolvedEstId,
                                transbordo_codigo: editingVasilhame.numero_op ||
                                    editingVasilhame.codigo ||
                                    null,
                            },
                        ]
                        : [];
                }
                else if (uniqueLotes.size <= 1) {
                    nextComp = prevComp.map(stampSingleLoteEdit);
                }
                else {
                    nextComp = prevComp.map((c) => {
                        const cl = String(c.lote || "").trim();
                        if (!oldLote || cl === oldLote) {
                            return stampSingleLoteEdit(c);
                        }
                        return c;
                    });
                }
                payload = { ...payload, lote: newLote || null, composicao: nextComp };
            }
            // Volume editado: a composição por lote acompanha (peso líquido/bruto já vêm
            // recalculados do modal) para o saldo por lote continuar coerente.
            if (!multiLote) {
                volumeChanged =
                    roundVolume(data.volume ?? 0) !== roundVolume(editingVasilhame.volume ?? 0);
            }
            if (!multiLote && volumeChanged) {
                payload = {
                    ...payload,
                    composicao: rescaleComposicaoToVolume(payload.composicao ?? editingVasilhame.composicao, data.volume, data.densidade ?? editingVasilhame.densidade),
                };
            }
            // Fabricação/validade: só grava alteração explícita de data.
            // Se o lote foi renomeado, congela na composição as datas já resolvidas
            // (herdadas da entrada) — senão deixam de aparecer quando o nome do lote
            // deixa de coincidir com o da entrada.
            const datasAtuais = resolveVasilhameLoteDatas(editingVasilhame, estoqueById, {
                transbordos,
            });
            const formFab = String(nextFabricacao || "").trim().slice(0, 10);
            const formVal = String(nextValidade || "").trim().slice(0, 10);
            const loteRenomeado = (!multiLote && newLote !== oldLote) || lotesRenamed;
            const datasPatch = {};
            if (loteRenomeado) {
                const fab = formFab || datasAtuais.data_fabricacao;
                const val = formVal || datasAtuais.data_validade;
                if (fab)
                    datasPatch.data_fabricacao = fab;
                if (val)
                    datasPatch.data_validade = val;
            }
            else {
                if (formFab !== datasAtuais.data_fabricacao) {
                    datasPatch.data_fabricacao = formFab;
                }
                if (formVal !== datasAtuais.data_validade) {
                    datasPatch.data_validade = formVal;
                }
            }
            if (Object.keys(datasPatch).length > 0) {
                const datasFallback = {
                    quantidade_l: Number(data.volume ?? editingVasilhame.volume) || 0,
                    quantidade_kg: Number(data.peso_liquido ?? editingVasilhame.peso_liquido) || 0,
                    transbordo_codigo: editingVasilhame.numero_op || editingVasilhame.codigo || null,
                };
                let nextComposicao = payload.composicao ?? editingVasilhame.composicao;
                const lotesAlvo = new Set();
                if (multiLote) {
                    for (const l of lotesEditados) {
                        const key = String(l.lote || "").trim();
                        if (key)
                            lotesAlvo.add(key);
                    }
                }
                const headerLote = newLote || oldLote;
                if (headerLote)
                    lotesAlvo.add(headerLote);
                if (lotesAlvo.size === 0)
                    lotesAlvo.add(headerLote || "");
                for (const loteKey of lotesAlvo) {
                    nextComposicao = applyLoteDatasToComposicao(nextComposicao, loteKey, datasPatch, datasFallback);
                }
                payload = { ...payload, composicao: nextComposicao };
            }
            if (prevExpedido && !nextExpedido) {
                try {
                    const [saidasList, trans] = await Promise.all([
                        entities.saidas.list("-created_date"),
                        entities.transbordos.list(),
                    ]);
                    const linked = collectConvencionalItemsForVasilhame(saidasList, editingVasilhame.id);
                    const restore = buildVasilhameYardRestorePatch(editingVasilhame, {
                        linkedItems: linked,
                        transbordos: trans,
                    });
                    if (restore) {
                        payload = {
                            ...payload,
                            ...restore,
                            volume: Number(payload.volume) > 0 ? payload.volume : restore.volume,
                            peso_liquido: Number(payload.peso_liquido) > 0
                                ? payload.peso_liquido
                                : restore.peso_liquido,
                            peso_bruto: Number(payload.peso_bruto) > 0
                                ? payload.peso_bruto
                                : restore.peso_bruto,
                            // Não deixa o restore apagar o lote/composição recém-editados
                            lote: payload.lote,
                            ...(payload.composicao ? { composicao: payload.composicao } : {}),
                        };
                    }
                }
                catch (restoreErr) {
                    console.warn("[ChemFlow] Restore pátio (edit):", restoreErr);
                }
            }
            const patch = pickChangedVasilhameFields(editingVasilhame, payload);
            if (Object.keys(patch).length === 0) {
                setModalOpen(false);
                setEditingVasilhame(null);
                return;
            }
            let updatedRow = null;
            try {
                updatedRow = await updateVasilhameRow(editingVasilhame.id, patch);
            }
            catch (err) {
                const msg = String(err?.message || "");
                if (/observacao/i.test(msg) && !isStatementTimeout(err)) {
                    throw new Error("Execute o script 045_t_vasilhames_observacao.sql no SQL Editor do Supabase para gravar a observação.");
                }
                throw err;
            }
            saved = normalizeVasilhameLote({
                ...editingVasilhame,
                ...patch,
                ...(updatedRow || {}),
            });
            setVasilhames((prev) => (prev || []).map((item) => item.id === editingVasilhame.id ? saved : item));
            setViewVasilhame((prev) => prev?.id === editingVasilhame.id ? saved : prev);
            const produtoChanged = String(saved.produto_id || "") !== String(editingVasilhame.produto_id || "") ||
                String(saved.produto_nome || "").trim() !==
                    String(editingVasilhame.produto_nome || "").trim() ||
                String(saved.produto_codigo || "").trim() !==
                    String(editingVasilhame.produto_codigo || "").trim();
            const produtoNovoFiltrado = (produtos || []).some((p) => p.filtrado && String(p.id) === String(saved.produto_id || ""));
            const identificacaoChanged = String(saved.placa || "").trim() !==
                String(editingVasilhame.placa || "").trim() ||
                String(saved.barril || "").trim() !==
                    String(editingVasilhame.barril || "").trim();
            if (multiLote) {
                const renomes = lotesEditados.filter((l) => String(l.lote || "").trim() !== String(l.lote_original || "").trim());
                for (const item of renomes) {
                    try {
                        await syncSaidaLoteDoVasilhame(editingVasilhame.id, String(item.lote_original || "").trim(), String(item.lote || "").trim(), { vasilhame: saved, force: false });
                    }
                    catch (err) {
                        console.error("[Transbordo] Falha ao atualizar lote nas saídas:", err);
                    }
                }
            }
            else if (newLote !== oldLote) {
                try {
                    await syncSaidaLoteDoVasilhame(editingVasilhame.id, oldLote, newLote, {
                        vasilhame: saved,
                        force: true,
                    });
                }
                catch (err) {
                    console.error("[Transbordo] Falha ao atualizar lote nas saídas:", err);
                }
            }
            const pesoChanged = roundMass(saved.peso_liquido ?? 0) !==
                roundMass(editingVasilhame.peso_liquido ?? 0);
            const metricsChanged = volumeChanged || densChanged || pesoChanged;
            if (metricsChanged) {
                try {
                    await syncSaidaVolumeDoVasilhame(editingVasilhame.id, saved, {
                        transbordos,
                        previousVolume: editingVasilhame.volume,
                    });
                }
                catch (err) {
                    console.error("[Transbordo] Falha ao atualizar volume/peso nas saídas e checklist:", err);
                }
            }
            if (identificacaoChanged) {
                try {
                    await syncSaidaPlacaDoVasilhame(editingVasilhame.id, saved);
                }
                catch (err) {
                    console.error("[Transbordo] Falha ao atualizar placa/barril nas saídas e checklist:", err);
                }
            }
            const deixouDeSerFracionado = editingVasilhame.fracionado === true && saved.fracionado !== true;
            const deveCriarFiltracao = produtoNovoFiltrado &&
                (produtoChanged || deixouDeSerFracionado);
            // Lacre, observação e GPS não entram na filtração — não reler a tabela.
            const espelhaFiltracao = produtoChanged ||
                identificacaoChanged ||
                volumeChanged ||
                densChanged ||
                newLote !== oldLote ||
                lotesRenamed;
            // Fracionado fica de fora da filtração. Demais edições (placa, volume, lote…)
            // espelham o tanque sem limpar SAE/partículas — mantém "Analisado".
            if (saved.fracionado !== true && espelhaFiltracao) {
                try {
                    const existentes = await entities.filtracoes.filter({
                        vasilhame_id: editingVasilhame.id,
                    });
                    if (existentes.length > 0) {
                        await entities.filtracoes.update(existentes[0].id, syncFiltracaoFromVasilhame(saved));
                    }
                    else if (deveCriarFiltracao) {
                        await upsertFiltracaoForVasilhame(entities, saved, {
                            codigo: saved.codigo,
                            transbordo_id: saved.transbordo_id,
                        });
                    }
                }
                catch (err) {
                    console.error("[Transbordo] Falha ao atualizar filtração do vasilhame:", err);
                }
            }
            if (multiLote && densChanged)
                volumeChanged = true;
        }
        else {
            return;
        }
        if (volumeChanged || prevExpedido !== nextExpedido || nextExpedido) {
            await syncEstoqueFromVasilhame(saved);
        }
        const structural = volumeChanged ||
            prevExpedido !== nextExpedido ||
            densChanged ||
            String(saved?.lote || "") !== String(editingVasilhame?.lote || "") ||
            String(saved?.placa || "") !== String(editingVasilhame?.placa || "") ||
            String(saved?.produto_id || "") !== String(editingVasilhame?.produto_id || "");
        if (structural) {
            invalidateTransbordoWorkspaceCache();
        }
        else {
            patchTransbordoWorkspaceVasilhame(saved.id, saved);
        }
        setModalOpen(false);
        setEditingVasilhame(null);
    };
    const handleSaida = (v) => {
        setSaidaVasilhame(v);
        setSaidaData(v.data_saida || new Date().toISOString().split("T")[0]);
        const qtd = getQuantidadeEmbalagensFromVasilhame(v);
        setSaidaQtdEmbalagens(qtd > 0 ? String(qtd) : "");
        setSaidaError("");
    };
    const handleSaidaSave = async () => {
        if (!saidaVasilhame)
            return;
        try {
            const reverting = saidaData == null || String(saidaData).trim() === "";
            let updatedVasilhame = { ...saidaVasilhame };
            // Remover data de saída → No Pátio + restaurar volume/peso
            if (reverting) {
                const [saidasList, trans] = await Promise.all([
                    entities.saidas.list("-created_date"),
                    entities.transbordos.list(),
                ]);
                const linked = collectConvencionalItemsForVasilhame(saidasList, saidaVasilhame.id);
                const patch = buildVasilhameYardRestorePatch(saidaVasilhame, {
                    linkedItems: linked,
                    transbordos: trans,
                }) || {
                    status: "No Pátio",
                    data_saida: null,
                };
                await entities.vasilhames.update(saidaVasilhame.id, patch);
                updatedVasilhame = { ...saidaVasilhame, ...patch };
                await syncEstoqueFromVasilhame(updatedVasilhame);
                await loadData({ silent: true });
                setSaidaVasilhame(null);
                setSaidaData("");
                setSaidaQtdEmbalagens("");
                setSaidaError("");
                return;
            }
            const isUnitario = isDestinoEmbalagemUnitaria(saidaVasilhame.tipo);
            const qtdAtual = getQuantidadeEmbalagensFromVasilhame(saidaVasilhame);
            const qtdSaida = Math.round(Number(saidaQtdEmbalagens) || 0);
            if (isUnitario) {
                if (qtdSaida <= 0) {
                    setSaidaError("Informe a quantidade de embalagens da saída.");
                    return;
                }
                if (qtdAtual > 0 && qtdSaida > qtdAtual) {
                    setSaidaError(`Quantidade máxima disponível: ${qtdAtual} embalagem(ns).`);
                    return;
                }
                const volPorEmb = getVolumePorEmbalagemFromVasilhame(saidaVasilhame) ||
                    (qtdAtual > 0
                        ? roundVolume((saidaVasilhame.volume || 0) / qtdAtual)
                        : 0);
                const dens = parseFloat(String(saidaVasilhame.densidade || "0").replace(",", ".")) || 0;
                const restante = Math.max(0, (qtdAtual || qtdSaida) - qtdSaida);
                if (restante <= 0) {
                    // Saída total: mantém volume/peso/placa no cadastro.
                    // Baixa de estoque e exclusão do pátio usam Expedido + data_saida.
                    const patch = {
                        data_saida: saidaData,
                        status: "Expedido",
                    };
                    await entities.vasilhames.update(saidaVasilhame.id, patch);
                    updatedVasilhame = { ...saidaVasilhame, ...patch };
                }
                else {
                    const newVol = roundVolume(restante * volPorEmb);
                    const newPeso = dens > 0
                        ? roundMass(newVol * dens)
                        : roundMass(((saidaVasilhame.peso_liquido || 0) * restante) /
                            (qtdAtual || restante));
                    const tara = roundMass(saidaVasilhame.tara || 0);
                    const patch = {
                        data_saida: null,
                        status: "No Pátio",
                        volume: newVol,
                        peso_liquido: newPeso,
                        peso_bruto: roundMass(tara + newPeso),
                        placa: buildPlacaEmbalagens(restante, saidaVasilhame.tipo),
                        composicao: (saidaVasilhame.composicao || []).map((c, i) => i === 0
                            ? {
                                ...c,
                                quantidade_embalagens: restante,
                                quantidade_l: newVol,
                                quantidade_kg: newPeso,
                                volume_por_embalagem: volPorEmb,
                            }
                            : c),
                    };
                    await entities.vasilhames.update(saidaVasilhame.id, patch);
                    updatedVasilhame = { ...saidaVasilhame, ...patch };
                }
            }
            else {
                const patch = {
                    data_saida: saidaData,
                    status: "Expedido",
                };
                await entities.vasilhames.update(saidaVasilhame.id, patch);
                updatedVasilhame = { ...saidaVasilhame, ...patch };
            }
            // Abate/restaura saldo do estoque de origem (ex.: E012 via OP T008)
            await syncEstoqueFromVasilhame(updatedVasilhame);
            await loadData({ silent: true });
            setSaidaVasilhame(null);
            setSaidaData("");
            setSaidaQtdEmbalagens("");
            setSaidaError("");
        }
        catch {
            setSaidaError("Não foi possível registrar a saída. Tente novamente.");
        }
    };
    const selectedVasilhames = vasilhames.filter((v) => selectedIds.has(v.id));
    const selectedClienteKey = selectedVasilhames.length
        ? clienteKeyOf(selectedVasilhames[0])
        : null;
    const toggleSelected = (v) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(v.id))
                next.delete(v.id);
            else
                next.add(v.id);
            return next;
        });
    };
    const handleRelatorioFiscal = async () => {
        if (selectedVasilhames.length === 0)
            return;
        const resolved = selectedVasilhames.map((v) => resolveVasilhameExpedidoDisplay(v, {
            linkedItems: saidaItemsByVasilhame.get(v.id) || [],
            transbordos,
        }));
        try {
            const { generateRelatorioFiscalVasilhamesPDF } = await import("@transbordo/lib/pdfFiscal");
            generateRelatorioFiscalVasilhamesPDF(resolved, {
                responsavel: user?.nome || user?.full_name || "",
            });
        }
        catch (err) {
            console.error("[Transbordo] Falha ao gerar relatório fiscal:", err);
            toast({
                title: "Erro ao gerar relatório fiscal",
                description: "Tente novamente.",
                variant: "destructive",
            });
        }
    };
    const clienteFilterOptions = [{ id: "all", nome: "Todos os clientes" }, ...clientes];
    const statusFilterOptions = [
        { value: "Todos", label: "Todos" },
        { value: "No Pátio", label: "No Pátio" },
        { value: "Expedido", label: "Expedido" },
    ];
    // Totais do rodapé seguem os filtros da grade (busca, cliente, status, estoque).
    const noPatio = useMemo(() => filtered.filter((v) => (v.status || "No Pátio") === "No Pátio"), [filtered]);
    const volumePatio = useMemo(() => noPatio.reduce((sum, v) => sum + (Number(v.volume) || 0), 0), [noPatio]);
    const estoqueEntradas = useMemo(() => [...estoqueById.values()], [estoqueById]);
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden gap-4", children: [_jsxs("div", { className: "shrink-0 space-y-4", children: [_jsxs("div", { className: "flex items-start justify-between gap-4 flex-wrap", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: "Vasilhames" }), _jsxs("p", { className: "text-sm text-muted-foreground mt-0.5", children: [vasilhames.length, " embalagem(ns)", syncing && (_jsx("span", { className: "ml-2 text-xs italic text-muted-foreground/80", role: "status", "aria-live": "polite", children: "sincronizando\u2026" }))] })] }), _jsx(CorrecoesPendentes, { pendentes: pendentes, onAplicar: aplicarCorrecoes, disabled: syncing }), selectedVasilhames.length > 0 && (_jsxs("div", { className: "flex items-center gap-2", children: [_jsxs("span", { className: "text-xs text-muted-foreground", children: [selectedVasilhames.length, " selecionado(s)"] }), _jsx(Button, { type: "button", variant: "ghost", size: "sm", onClick: () => setSelectedIds(new Set()), children: "Limpar" }), _jsxs(Button, { type: "button", size: "sm", className: "bg-primary hover:bg-primary/90", onClick: handleRelatorioFiscal, children: [_jsx(FileText, { className: "w-4 h-4 mr-1.5" }), "Relat\u00F3rio Fiscal"] })] }))] }), _jsxs("div", { className: "flex items-center gap-4 flex-wrap", children: [_jsxs("div", { className: "relative flex-1 min-w-[260px] max-w-md", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { value: search, onChange: (e) => setSearch(e.target.value), placeholder: "Buscar c\u00F3digo, produto, n\u00BA placa, n\u00BA barril, cliente...", className: "pl-10 bg-card" })] }), estoqueFilterId && (_jsxs("div", { className: "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-primary/10 text-primary text-xs font-medium", children: ["Estoque ", estoqueFilterCodigo || estoqueFilterId, _jsx("button", { type: "button", onClick: clearEstoqueFilter, className: "hover:text-primary/80", title: "Limpar filtro de estoque", "aria-label": "Limpar filtro de estoque", children: _jsx(X, { className: "w-3.5 h-3.5" }) })] })), _jsx("div", { className: "w-48", children: _jsx(SearchableSelect, { value: statusFilter, onChange: (label) => setStatusFilter(label), options: statusFilterOptions, getOptionLabel: (o) => o.label, getOptionValue: (o) => o.value, placeholder: "Todos" }) }), _jsx("div", { className: "w-56", children: _jsx(SearchableSelect, { value: clienteFilter, onChange: (label) => setClienteFilter(label), options: clienteFilterOptions, getOptionLabel: (c) => c.nome, getOptionValue: (c) => c.id, placeholder: "Todos os clientes" }) })] })] }), _jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm flex flex-col flex-1 min-h-0 overflow-hidden", children: [_jsx("div", { className: "overflow-auto flex-1 min-h-0", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10", children: [_jsx("th", { className: "w-10 pl-4 pr-0 py-3 font-medium", children: _jsx("span", { className: "sr-only", children: "Selecionar" }) }), _jsx("th", { className: "px-4 py-3 font-medium", children: "ID" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Data" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "N\u00BA Placa" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "N\u00BA Barril" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "C\u00F3digo" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Produto" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Cliente" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Lote" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Volume" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Quantidade" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Status" }), _jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap", children: "Dias p\u00E1tio" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "Data Sa\u00EDda" }), _jsx("th", { className: "px-4 py-3 font-medium", children: "A\u00E7\u00F5es" })] }) }), _jsx("tbody", { children: loading ? (_jsx("tr", { children: _jsx("td", { colSpan: 15, className: "px-4 py-8 text-center text-muted-foreground", children: "Carregando vasilhames..." }) })) : filtered.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 15, className: "px-4 py-8 text-center text-muted-foreground", children: "Nenhum vasilhame encontrado." }) })) : (pagedRows.map((v, i) => {
                                        const status = v.status || (v.data_saida ? "Expedido" : "No Pátio");
                                        const bloqueioVas = getBloqueioVasilhame(bloqueiosIndex, v);
                                        const medida = resolveVasilhameMedida(v, transbordos, estoqueById);
                                        const diasPatio = calcInclusiveCalendarDays(resolveVasilhameData(v, transbordos), v.data_saida);
                                        const { volume: volumeCell, quantidade: quantidadeCell } = renderVolumeQuantidadeCells(resolveVasilhameExpedidoDisplay(v, {
                                            linkedItems: saidaItemsByVasilhame.get(v.id) || [],
                                            transbordos,
                                        }), medida, transbordos, {
                                            produtos,
                                            entradas: estoqueEntradas,
                                        });
                                        return (_jsxs("tr", { className: `border-b border-border last:border-0 hover:bg-muted/40 transition-colors ${i % 2 === 1 ? "bg-muted/40/30" : ""}`, children: [_jsx("td", { className: "w-10 pl-4 pr-0 py-3", children: _jsx(SelectDot, { checked: selectedIds.has(v.id), disabled: selectedClienteKey != null &&
                                                            !selectedIds.has(v.id) &&
                                                            clienteKeyOf(v) !== selectedClienteKey, onClick: () => toggleSelected(v), label: selectedClienteKey != null &&
                                                            !selectedIds.has(v.id) &&
                                                            clienteKeyOf(v) !== selectedClienteKey
                                                            ? "Só é possível selecionar vasilhames do mesmo cliente"
                                                            : `Selecionar ${v.codigo || "vasilhame"}` }) }), _jsx("td", { className: "px-4 py-3 font-medium text-primary", children: resolveVasilhameNumeroOp(v, transbordos) || "-" }), _jsx("td", { className: "px-4 py-3 whitespace-nowrap text-muted-foreground", children: formatDate(resolveVasilhameData(v, transbordos)) }), _jsx("td", { className: "px-4 py-3 text-foreground", children: _jsxs("span", { className: "inline-flex items-center gap-1.5", children: [_jsx("span", { children: v.placa || "-" }), bloqueioVas ? (_jsx(LotBlockedIndicator, { title: bloqueioVas.motivoTexto
                                                                    ? `Tanque bloqueado: ${bloqueioVas.motivoTexto}`
                                                                    : "Tanque bloqueado – Não disponível para carregamento." })) : null] }) }), _jsx("td", { className: "px-4 py-3 text-muted-foreground", children: v.barril || "—" }), _jsx("td", { className: "px-4 py-3 text-muted-foreground", children: v.produto_codigo || "-" }), _jsx("td", { className: "px-4 py-3 text-foreground", children: v.produto_nome || "-" }), _jsx("td", { className: "px-4 py-3 text-muted-foreground", children: v.cliente_nome || "-" }), _jsx("td", { className: "px-4 py-3 text-muted-foreground", children: (() => {
                                                        const displayLote = loteExibidoDoVasilhame(v) || "-";
                                                        const uniqueLotes = new Set((v.composicao || [])
                                                            .map((c) => (c.lote || "").trim())
                                                            .filter((l) => l && l !== LOTE_APORTE_ANTERIOR)).size;
                                                        return (_jsxs("span", { className: "inline-flex items-center gap-1.5", children: [_jsx("span", { children: displayLote }), uniqueLotes > 1 && (_jsxs("span", { className: "inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-purple-100 text-purple-700", title: "V\u00E1rios lotes \u2014 veja o detalhe", children: ["+", uniqueLotes - 1] }))] }));
                                                    })() }), _jsx("td", { className: "px-4 py-3 text-foreground font-medium whitespace-nowrap", children: volumeCell }), _jsx("td", { className: "px-4 py-3 text-foreground font-medium", children: quantidadeCell }), _jsx("td", { className: "px-4 py-3", children: _jsxs("div", { className: "flex flex-col items-start gap-1", children: [_jsx("span", { className: `inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${status === "No Pátio" ? "bg-amber-100 text-amber-800" : "bg-green-100 text-green-800"}`, children: status }), bloqueioVas ? (_jsxs("span", { className: "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300", title: bloqueioVas.motivoTexto
                                                                    ? `Tanque bloqueado: ${bloqueioVas.motivoTexto}`
                                                                    : "Tanque bloqueado", children: [_jsx(Lock, { className: "w-3 h-3" }), "Bloqueado"] })) : null] }) }), _jsx("td", { className: "px-4 py-3 text-center", children: diasPatio == null ? (_jsx("span", { className: "text-muted-foreground", children: "\u2014" })) : (_jsx("span", { className: "inline-flex px-2 py-0.5 rounded-full text-xs font-semibold bg-sky-100 text-sky-700", children: diasPatio })) }), _jsx("td", { className: "px-4 py-3 text-muted-foreground", children: formatDate(v.data_saida) }), _jsx("td", { className: "px-4 py-3", children: _jsxs("div", { className: "flex items-center gap-1", children: [_jsx(RowActionButton, { onClick: () => handleView(v), title: "Visualizar", children: _jsx(Eye, {}) }), _jsx(RowActionButton, { onClick: () => handlePrintLabel(v), title: "Imprimir etiqueta", children: _jsx(Printer, {}) }), _jsx(RowActionButton, { onClick: () => handleEdit(v), title: "Editar", children: _jsx(Pencil, {}) }), _jsx(RowActionButton, { tone: "success", disabled: Boolean(bloqueioVas), onClick: () => !bloqueioVas && handleSaida(v), title: bloqueioVas
                                                                    ? "Tanque bloqueado — saída não permitida"
                                                                    : "Lançar Saída", children: _jsx(Truck, {}) })] }) })] }, v.id));
                                    })) })] }) }), _jsx(ServerPaginationBar, { page: page, pageSize: DEFAULT_PAGE_SIZE, total: filtered.length, onPageChange: setPage, disabled: loading, className: "px-4 border-t border-border shrink-0 bg-card", meta: _jsxs(_Fragment, { children: [_jsxs("span", { children: ["Vasilhames no p\u00E1tio:", " ", _jsx("span", { className: "font-medium text-foreground", children: noPatio.length })] }), _jsxs("span", { children: ["Volume total no p\u00E1tio:", " ", _jsxs("span", { className: "font-medium text-foreground", children: [formatVolume(volumePatio), " L"] })] }), _jsxs("span", { children: ["Total exibido:", " ", _jsx("span", { className: "font-medium text-foreground", children: filtered.length })] })] }) })] }), _jsx(VasilhameModal, { open: modalOpen, onClose: () => {
                    setModalOpen(false);
                    setEditingVasilhame(null);
                    setReadOnly(false);
                }, onSave: handleSave, editingVasilhame: editingVasilhame, readOnly: readOnly, clientes: clientes, produtos: produtos, loteDatas: loteDatasEdicao, vasilhames: vasilhames }), _jsx(VasilhameViewDialog, { open: viewOpen, onClose: () => {
                    setViewOpen(false);
                    setViewVasilhame(null);
                }, vasilhame: viewVasilhame, saidas: saidas, transbordos: transbordos }), _jsx(Dialog, { open: !!saidaVasilhame, onOpenChange: (v) => {
                    if (!v) {
                        setSaidaVasilhame(null);
                        setSaidaError("");
                        setSaidaQtdEmbalagens("");
                    }
                }, children: _jsxs(DialogContent, { className: "max-w-md", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: "Lan\u00E7ar Sa\u00EDda" }) }), _jsxs("div", { className: "space-y-4", children: [saidaError && (_jsx("p", { className: "text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2", children: saidaError })), saidaVasilhame && isDestinoEmbalagemUnitaria(saidaVasilhame.tipo) && (_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Quantidade de embalagens *" }), _jsx(NumberInputBr, { decimals: 0, min: 1, max: getQuantidadeEmbalagensFromVasilhame(saidaVasilhame) ||
                                                undefined, value: saidaQtdEmbalagens, onChange: (v) => setSaidaQtdEmbalagens(v === "" ? "" : String(v)), placeholder: "0", className: "bg-card" }), _jsxs("p", { className: "text-xs text-muted-foreground", children: ["Dispon\u00EDvel:", " ", getQuantidadeEmbalagensFromVasilhame(saidaVasilhame) || "—", " ", "\u00B7 ", saidaVasilhame.placa || saidaVasilhame.tipo] })] })), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Data de Sa\u00EDda" }), _jsx(Input, { type: "date", value: saidaData, onChange: (e) => setSaidaData(e.target.value) }), _jsx("p", { className: "text-xs text-muted-foreground", children: saidaVasilhame &&
                                                isDestinoEmbalagemUnitaria(saidaVasilhame.tipo)
                                                ? "Informe quantas embalagens sairão. Se for a quantidade total, o status muda para Expedido."
                                                : "Ao definir uma data, o status muda para 'Expedido'. Remova a data para reverter para 'No Pátio'." })] })] }), _jsxs(DialogFooter, { children: [_jsx(Button, { type: "button", variant: "ghost", onClick: () => {
                                        setSaidaVasilhame(null);
                                        setSaidaError("");
                                        setSaidaQtdEmbalagens("");
                                    }, children: "Cancelar" }), _jsx(Button, { type: "button", className: "bg-primary hover:bg-primary/90", onClick: handleSaidaSave, children: "Confirmar" })] })] }) }), _jsx(PrintContainerLabelDialog, { open: Boolean(labelVasilhame && labelContainer), onOpenChange: (nextOpen) => {
                    if (!nextOpen)
                        setLabelVasilhame(null);
                }, container: labelContainer, initialVolume: labelInitialVolume, density: labelDensity, contexto: "convencional", clienteId: labelVasilhame?.cliente_id, clienteNome: labelVasilhame?.cliente_nome, manufactureDate: loteDatasEtiqueta?.data_fabricacao || undefined, expiryDate: loteDatasEtiqueta?.data_validade || undefined, resolvePublicToken: labelVasilhame
                    ? () => resolveProdutoPublicToken({
                        produtoId: labelVasilhame.produto_id,
                        codigo: labelVasilhame.produto_codigo,
                        nome: labelVasilhame.produto_nome,
                    }).catch(() => null)
                    : undefined }, labelVasilhame?.id || "closed")] }));
}
