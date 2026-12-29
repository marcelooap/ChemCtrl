import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useState, useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { VALIDACAO_MODULO, listValidacoesUnificadas, } from '@shared/services/validacaoUnificada';
import { entities } from '@transbordo/services/entities';
import { useToast } from "@shared/components/ui/use-toast";
import { criarMonitorGravacoes } from "@shared/lib/monitorGravacoes";
import CorrecoesPendentes from "@shared/components/CorrecoesPendentes";
import { listProdutos } from '@transbordo/lib/cadastroProdutosCentral';
import { listTankas } from '@transbordo/lib/cadastroTankaCentral';
import { getEstoqueUnidadeEntrada, isUnidadeMassaEntrada, isUnidadeVolumeEntrada, normalizeUnidadeEntrada } from "@transbordo/lib/estoqueSaldo";
import { litrosToGal } from "@transbordo/lib/conversao";
import { findLinkedTransbordo, findAllLinkedTransbordos } from "@transbordo/lib/findLinkedTransbordo";
import { Plus, Search, Eye, Pencil, Trash2 } from "lucide-react";
import { Button } from "@shared/components/ui/button";
import { RowActionButton } from "@shared/components/ui/RowActionButton";
import { Input } from "@shared/components/ui/input";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from "@shared/components/ui/alert-dialog";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import TransbordoModal from "@transbordo/components/transbordo/TransbordoModal";
import TransbordoViewDialog from "@transbordo/components/transbordo/TransbordoViewDialog";
import { formatVolume, formatMass, parseDensidade, roundMass, resolveMassaOperacionalKg, resolvePesoLiquidoForaMargemDasOrigens, resolveVolumeMassaOperacional, } from "@transbordo/lib/format";
import { healTransbordoDensidadeMassaPatch, resolveDensidadeOperacional, } from "@transbordo/lib/densidadeOperacional";
import { healLinkedLotes } from "@transbordo/lib/cascadeEntradaUpdate";
import { migrateEstoqueEmbaladoParaVasilhames, normalizeBarrilEmbalagensUnitarias, consolidateUnitarioVasilhamesDuplicados, } from "@transbordo/lib/transbordoEmbalado";
import { persistTransbordo } from "@transbordo/lib/persistTransbordo";
import { excluirTransbordo } from "@transbordo/lib/excluirTransbordo";
import { applyDeclaredVolumeDecimals, persistDeclaredVolumeDecimals, } from "@transbordo/lib/declaredVolume";
import { loadTransbordoWorkspaceLists } from "@transbordo/services/transbordoWorkspace";
import { withScreenLoadPerf } from "@shared/lib/perfMarks";
import { useDebouncedValue } from "@shared/hooks/useDebouncedValue";
import { ServerPaginationBar } from "@shared/components/ServerPaginationBar";
import { DEFAULT_PAGE_SIZE } from "@shared/lib/pagination";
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
function resolveOrigemBadge(transbordo) {
    const parseOrigemItem = (raw) => {
        const key = String(raw || "").trim().toLowerCase();
        if (!key)
            return null;
        if (key === "granel" || key === "entrada") {
            return {
                key: "granel",
                label: "GRANEL",
                badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
            };
        }
        if (key === "tanka") {
            return {
                key: "tanka",
                label: "TANKA",
                badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
            };
        }
        if (key === "vasilhame") {
            return {
                key: "vasilhame",
                label: "VASILHAME",
                badgeClass: "bg-orange-50 text-orange-700 border-orange-200",
            };
        }
        if (key === "embalado" ||
            key === "ibc" ||
            key === "bombona" ||
            key === "tambor") {
            return {
                key: "embalado",
                label: "IBC / BOMBONA / TAMBOR",
                badgeClass: "bg-purple-50 text-purple-700 border-purple-200",
            };
        }
        return {
            key,
            label: String(raw).toUpperCase(),
            badgeClass: "bg-slate-50 text-slate-700 border-slate-200",
        };
    };
    if (transbordo?.origem_tipo) {
        const item = parseOrigemItem(transbordo.origem_tipo);
        if (item)
            return [item];
    }
    const origens = Array.isArray(transbordo?.origens) ? transbordo.origens : [];
    if (origens.length > 0) {
        const uniqueMap = new Map();
        origens.forEach((o) => {
            const raw = o?.tipo_origem || (o?.embalado ? "embalado" : "");
            const item = parseOrigemItem(raw);
            if (item && !uniqueMap.has(item.key)) {
                uniqueMap.set(item.key, item);
            }
        });
        if (uniqueMap.size > 0)
            return Array.from(uniqueMap.values());
    }
    if (String(transbordo?.origem_modulo || "").toUpperCase() === "INDUSTRIALIZACAO") {
        return [
            {
                key: "industrializacao",
                label: "INDUSTRIALIZAÇÃO",
                badgeClass: "bg-violet-50 text-violet-700 border-violet-200",
            },
        ];
    }
    return [];
}
/** Embalado vs granel a partir das origens do OP. */
function resolveTransbordoMedida(transbordo, entradas = []) {
    const origens = Array.isArray(transbordo?.origens) ? transbordo.origens : [];
    for (const o of origens) {
        if (o?.tipo_origem === "embalado" || o?.embalado) {
            const unidade = o.unidade_medida || "kg";
            // OPs antigos do módulo Transbordo gravavam origem em gal como L.
            if (normalizeUnidadeEntrada(unidade) === "l" && o.entrada_id) {
                const est = (entradas || []).find((e) => String(e?.id) === String(o.entrada_id));
                const umEstoque = est ? getEstoqueUnidadeEntrada(est) : "";
                if (normalizeUnidadeEntrada(umEstoque) === "gal") {
                    return { embalado: true, unidade: umEstoque };
                }
            }
            return { embalado: true, unidade };
        }
    }
    const first = origens[0];
    if (first?.unidade_medida &&
        isUnidadeMassaEntrada(first.unidade_medida) &&
        (first.embalado || first.tipo_origem === "embalado")) {
        return { embalado: true, unidade: first.unidade_medida };
    }
    return { embalado: false, unidade: first?.unidade_medida || "L" };
}
/** Volume (L) e massa (kg) canônicos do OP para listagem/totais. */
function resolveTransbordoVolumeMassaNumeros(transbordo, { produtos = [], entradas = [] } = {}) {
    const medida = resolveTransbordoMedida(transbordo);
    const isEmbalado = Boolean(medida.embalado);
    const umIsVolume = isUnidadeVolumeEntrada(medida.unidade);
    const vol = Number(transbordo?.volume_total) || 0;
    const mass = Number(transbordo?.massa_total) || 0;
    const densidade = resolveDensidadeOperacional({
        densidade: transbordo?.densidade,
        produtos,
        produto: (produtos || []).find((p) => String(p.id) === String(transbordo?.produto_id)),
        entradas,
        origens: transbordo?.origens,
    });
    if (isEmbalado && !umIsVolume) {
        // volume_total persistido em kg/lb. Se massa_total foi corrompida
        // (kg × dens), usa o volume como massa canônica.
        const densN = parseDensidade(densidade);
        let massKg = mass > 0 ? mass : vol;
        if (vol > 0 &&
            mass > 0 &&
            densN > 0 &&
            Math.abs(densN - 1) > 1e-6 &&
            Math.abs(mass - roundMass(vol * densN)) <= Math.max(1, Math.abs(vol) * 0.02) &&
            Math.abs(mass - vol) > Math.max(1, Math.abs(vol) * 0.02)) {
            massKg = vol;
        }
        const { volume: volL } = resolveVolumeMassaOperacional({
            massa: massKg,
            densidade,
        });
        return { volumeL: volL, massaKg: massKg };
    }
    if (isEmbalado && umIsVolume) {
        const qtdVol = vol > 0 ? vol : mass;
        const resolved = resolveVolumeMassaOperacional({
            volume: qtdVol,
            densidade,
        });
        return {
            volumeL: qtdVol,
            massaKg: parseDensidade(densidade) > 0 ? resolved.massa : 0,
        };
    }
    const densOk = parseDensidade(densidade) > 0;
    const massaFromEntrada = resolvePesoLiquidoForaMargemDasOrigens(transbordo?.origens, entradas);
    // Preserva massa operacional (peso líquido fora da margem / residual L×dens).
    // Só força L×dens quando não há massa informada coerente.
    const massaOperacional = resolveMassaOperacionalKg({
        volumeL: vol,
        densidade,
        massaInformada: massaFromEntrada > 0 ? massaFromEntrada : mass,
    });
    const resolved = resolveVolumeMassaOperacional({
        volume: vol,
        massa: massaOperacional > 0
            ? massaOperacional
            : densOk
                ? 0
                : mass,
        densidade,
    });
    return { volumeL: resolved.volume, massaKg: resolved.massa };
}
function renderTransbordoVolumeQuantidade(transbordo, { produtos = [], entradas = [] } = {}) {
    const medida = resolveTransbordoMedida(transbordo, entradas);
    const umLabel = labelUnidadeEntrada(medida.unidade);
    const isEmbalado = Boolean(medida.embalado);
    const umIsVolume = isUnidadeVolumeEntrada(medida.unidade);
    const { volumeL, massaKg } = resolveTransbordoVolumeMassaNumeros(transbordo, {
        produtos,
        entradas,
    });
    if (isEmbalado && !umIsVolume) {
        return {
            volume: volumeL > 0 ? `${formatVolume(volumeL, { empty: "-" })} L` : "-",
            quantidade: massaKg > 0
                ? `${formatMass(massaKg, { empty: "-" })}${umLabel ? ` ${umLabel}` : ""}`
                : "-",
        };
    }
    if (isEmbalado && umIsVolume) {
        const emGal = normalizeUnidadeEntrada(medida.unidade) === "gal";
        const volTxt = volumeL > 0
            ? `${formatVolume(volumeL, { empty: "-" })} L`
            : "-";
        const qtdTxt = emGal
            ? volumeL > 0
                ? `${formatVolume(litrosToGal(volumeL), { empty: "-" })} gal`
                : "-"
            : massaKg > 0
                ? `${formatMass(massaKg, { empty: "-" })} kg`
                : volTxt;
        return { volume: volTxt, quantidade: qtdTxt };
    }
    return {
        volume: volumeL > 0
            ? `${formatVolume(volumeL, { empty: "-" })} L`
            : "-",
        quantidade: massaKg > 0
            ? `${formatMass(massaKg, { empty: "-" })} kg`
            : "-",
    };
}
/**
 * Listas base da tela. Transbordos/estoque/vasilhames vêm do workspace
 * compartilhado (cache curto, vasilhames reaproveitados na hidratação do
 * estoque); o restante é buscado em paralelo.
 */
async function fetchTransbordoLists({ force = false } = {}) {
    // `entradas.list` dispara antes do workspace: quando ambos vão ao banco, a leitura
    // de `estoque` reaproveita a mesma ida a 01_estoque_produtos (ver estoqueProdutos.js).
    const [entradasDoc, workspace, prods, cliens, isos, validacoes] = await Promise.all([
        entities.entradas.list(undefined, { skipTankHydration: true }),
        loadTransbordoWorkspaceLists({ force }),
        listProdutos({ modulo: "ARMAZENAGEM" }),
        entities.clientes.list(),
        listTankas(),
        listValidacoesUnificadas({
            modulo: VALIDACAO_MODULO.TRANSBORDO,
            onlyPending: true,
        }).catch(() => []),
    ]);
    return {
        trans: workspace.transbordos,
        ents: workspace.estoque,
        vascs: workspace.vasilhames,
        saics: workspace.saidas || [],
        prods,
        cliens,
        isos,
        entradasDoc,
        validacoesPendentes: (validacoes || []).filter((v) => v?.status === "pendente"),
    };
}
export default function Transbordo() {
    const [transbordos, setTransbordos] = useState([]);
    const [produtos, setProdutos] = useState([]);
    const [clientes, setClientes] = useState([]);
    const [entradas, setEntradas] = useState([]);
    const [isotanques, setIsotanques] = useState([]);
    const [vasilhames, setVasilhames] = useState([]);
    const [validacoesPendentes, setValidacoesPendentes] = useState([]);
    const [search, setSearch] = useState("");
    const [clienteFilter, setClienteFilter] = useState("");
    const [modalOpen, setModalOpen] = useState(false);
    const [editingTransbordo, setEditingTransbordo] = useState(null);
    const [readOnly, setReadOnly] = useState(false);
    const [viewTransbordo, setViewTransbordo] = useState(null);
    const [viewOpen, setViewOpen] = useState(false);
    const [deleteId, setDeleteId] = useState(null);
    const [loading, setLoading] = useState(true);
    const [syncing, setSyncing] = useState(false);
    const [pendentes, setPendentes] = useState([]);
    const { toast } = useToast();
    const avisar = (avisos) => {
        if (!avisos?.length)
            return;
        toast({
            title: "Transbordo gravado com aviso",
            description: avisos.join(" "),
            variant: "destructive",
        });
    };
    const [page, setPage] = useState(1);
    const loadSeqRef = useRef(0);
    const debouncedSearch = useDebouncedValue(search);
    const [saveError, setSaveError] = useState("");
    const [prefillConsumed, setPrefillConsumed] = useState(false);
    const [activePrefill, setActivePrefill] = useState(null);
    const location = useLocation();
    const navigate = useNavigate();
    const prefillEntrada = location.state?.prefillEntrada;
    const linkedTransbordoFromNav = location.state?.linkedTransbordo;
    const linkedTransbordoIdFromNav = location.state?.linkedTransbordoId;
    const clearPrefillNavigation = () => {
        if (location.state?.prefillEntrada || location.state?.linkedTransbordo) {
            navigate(location.pathname, { replace: true, state: {} });
        }
    };
    /**
     * Migrações + heals fora do caminho crítico: rodam depois do primeiro paint
     * e atualizam o estado ao terminar. Resultados de rodadas obsoletas
     * (nova carga ou unmount) são descartados.
     */
    const runBackgroundMaintenance = async (seq, snapshot, correcao = null) => {
        setSyncing(true);
        // Sem `correcao` nada é gravado e as migrações, que criam e excluem linhas,
        // ficam de fora da tela. Com `correcao` (monitor) percorre tudo: simulado, monta
        // a prévia sem mexer na tela; real, grava pelo mesmo caminho.
        const previa = Boolean(correcao?.simular);
        const seed = {
            vasilhames: snapshot.brutos.vascs || [],
            transbordos: snapshot.brutos.trans || [],
            estoque: snapshot.brutos.ents || [],
            saidas: snapshot.saics || [],
        };
        const db = (correcao || criarMonitorGravacoes(entities, { seed })).entities;
        try {
            let { volumes, prods, entradasDoc } = snapshot;
            let cliens = snapshot.cliens;
            let isos = snapshot.isos;
            let migrationChanged = false;
            // Migrações legadas de embalado.
            if (correcao) {
                try {
                    const mig = await migrateEstoqueEmbaladoParaVasilhames(db);
                    if (!previa && mig.deletedEstoque > 0) {
                        console.info(`[ChemFlow] Migrados ${mig.migrated} embalagem(ns) do Estoque → Vasilhames; removidos ${mig.deletedEstoque} do estoque.`);
                    }
                    const norm = await normalizeBarrilEmbalagensUnitarias(db);
                    const cons = await consolidateUnitarioVasilhamesDuplicados(db);
                    if (!previa && cons.deleted > 0) {
                        console.info(`[ChemFlow] Consolidadas ${cons.mergedGroups} embalagem(ns) unitária(s); removidas ${cons.deleted} linha(s) duplicada(s).`);
                    }
                    migrationChanged =
                        mig.migrated > 0 ||
                            mig.deletedEstoque > 0 ||
                            norm?.updated > 0 ||
                            cons.deleted > 0;
                }
                catch (migErr) {
                    console.warn("[ChemFlow] Migração embalado (estoque→vasilhame):", migErr);
                }
            }
            if (seq !== loadSeqRef.current)
                return;
            let saics = snapshot.saics;
            // Só refaz a busca se a migração realmente alterou dados.
            if (migrationChanged) {
                const fresh = previa
                    ? {
                        ...snapshot,
                        ents: await db.estoque.list(),
                        trans: await db.transbordos.list(),
                        vascs: await db.vasilhames.list(),
                        saics: await db.saidas.list(),
                    }
                    : await fetchTransbordoLists({ force: true });
                if (seq !== loadSeqRef.current)
                    return;
                volumes = applyDeclaredVolumeDecimals({
                    estoque: fresh.ents,
                    entradas: fresh.entradasDoc,
                    transbordos: fresh.trans,
                    vasilhames: fresh.vascs,
                });
                prods = fresh.prods;
                cliens = fresh.cliens;
                isos = fresh.isos;
                entradasDoc = fresh.entradasDoc;
                saics = fresh.saics;
            }
            await persistDeclaredVolumeDecimals(volumes, db);
            let transbordosAlinhados = volumes.transbordos;
            let vasilhamesAlinhados = volumes.vasilhames;
            try {
                // Lote da entrada é a fonte: realinha cópias antigas (ex.: "Não informado").
                const healed = await healLinkedLotes({
                    estoqueRows: volumes.estoque,
                    transbordos: volumes.transbordos,
                    vasilhames: volumes.vasilhames,
                    saidas: saics,
                    entitiesApi: db,
                });
                transbordosAlinhados = healed.transbordos || transbordosAlinhados;
                vasilhamesAlinhados = healed.vasilhames || vasilhamesAlinhados;
            }
            catch (healErr) {
                console.error("[Transbordo] Falha ao alinhar lotes:", healErr);
            }
            // Densidade/massa: entrada do lote prevalece (Tanka sem dens / dens do produto).
            try {
                const densCtx = {
                    produtos: prods,
                    entradas: [...(volumes.estoque || []), ...(entradasDoc || [])],
                };
                const densUpdates = [];
                const nextTrans = [];
                for (const t of transbordosAlinhados || []) {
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
            if (seq !== loadSeqRef.current)
                return;
            if (previa)
                return;
            setTransbordos(transbordosAlinhados);
            setProdutos(prods);
            setClientes(cliens);
            setEntradas(volumes.estoque);
            setIsotanques(isos);
            setVasilhames(vasilhamesAlinhados);
            if (!correcao) {
                const simulacao = criarMonitorGravacoes(entities, { seed: structuredClone(seed) });
                await runBackgroundMaintenance(seq, structuredClone(snapshot), simulacao);
                if (seq === loadSeqRef.current)
                    setPendentes(simulacao.pendentes());
            }
        }
        catch (maintErr) {
            if (correcao)
                throw maintErr;
            console.warn("[Transbordo] Manutenção em segundo plano falhou:", maintErr);
        }
        finally {
            if (seq === loadSeqRef.current)
                setSyncing(false);
        }
    };
    const aplicarCorrecoes = async () => {
        const correcao = criarMonitorGravacoes(entities, { simular: false });
        await loadData({ silent: true, correcao });
        void loadData({ silent: true });
        return correcao.resultado;
    };
    const loadData = async ({ silent = false, correcao = null } = {}) => {
        const seq = ++loadSeqRef.current;
        if (!silent)
            setLoading(true);
        let snapshot = null;
        try {
            snapshot = await withScreenLoadPerf("transbordo", async () => {
                // Recargas silenciosas (pós-save/delete) ignoram o cache do workspace.
                const lists = await fetchTransbordoLists({ force: silent });
                const volumes = applyDeclaredVolumeDecimals({
                    estoque: lists.ents,
                    entradas: lists.entradasDoc,
                    transbordos: lists.trans,
                    vasilhames: lists.vascs,
                });
                if (seq !== loadSeqRef.current)
                    return null;
                // Primeiro paint com as listas cruas; heals chegam em segundo plano.
                setTransbordos(volumes.transbordos);
                setProdutos(lists.prods);
                setClientes(lists.cliens);
                setEntradas(volumes.estoque);
                setIsotanques(lists.isos);
                setVasilhames(volumes.vasilhames);
                setValidacoesPendentes(lists.validacoesPendentes || []);
                return {
                    volumes,
                    brutos: lists,
                    prods: lists.prods,
                    cliens: lists.cliens,
                    isos: lists.isos,
                    saics: lists.saics,
                    entradasDoc: lists.entradasDoc,
                    validacoesPendentes: lists.validacoesPendentes || [],
                };
            });
        }
        catch (err) {
            if (correcao)
                throw err;
            if (!silent)
                setTransbordos([]);
        }
        if (!silent)
            setLoading(false);
        if (!snapshot)
            return;
        const manutencao = runBackgroundMaintenance(seq, snapshot, correcao);
        if (correcao)
            await manutencao;
    };
    useEffect(() => {
        loadData();
        // Invalida rodadas em andamento ao desmontar (evita setState após unmount).
        return () => {
            loadSeqRef.current += 1;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    useEffect(() => {
        if (prefillEntrada && !loading && !prefillConsumed) {
            const allLinked = findAllLinkedTransbordos(transbordos, prefillEntrada, entradas, vasilhames);
            // Preferência: OP da navegação; senão OP único; senão o mais antigo da cadeia.
            let linked = (linkedTransbordoIdFromNav &&
                transbordos.find((t) => t.id === linkedTransbordoIdFromNav)) ||
                linkedTransbordoFromNav ||
                findLinkedTransbordo(transbordos, prefillEntrada, entradas, vasilhames) ||
                allLinked[0] ||
                null;
            // Garante versão fresca da lista carregada (com destinos completos)
            if (linked?.id) {
                linked = transbordos.find((t) => t.id === linked.id) || linked;
            }
            setEditingTransbordo(linked || null);
            setActivePrefill(prefillEntrada);
            setReadOnly(false);
            setSaveError("");
            setModalOpen(true);
            setPrefillConsumed(true);
        }
    }, [
        prefillEntrada,
        loading,
        prefillConsumed,
        transbordos,
        entradas,
        vasilhames,
        linkedTransbordoFromNav,
        linkedTransbordoIdFromNav,
    ]);
    const filtered = useMemo(() => transbordos.filter((t) => {
        if (String(t?.origem_modulo || "TRANSBORDO").toUpperCase() !== "TRANSBORDO") {
            return false;
        }
        const q = debouncedSearch.toLowerCase().trim();
        const matchSearch = !q ||
            t.codigo_transbordo?.toLowerCase().includes(q) ||
            t.produto_nome?.toLowerCase().includes(q) ||
            t.produto_codigo?.toLowerCase().includes(q) ||
            t.cliente_nome?.toLowerCase().includes(q) ||
            t.lote?.toLowerCase().includes(q) ||
            (t.operadores || []).some((op) => op.toLowerCase().includes(q)) ||
            (t.destinos || []).some((d) => d.tanka_codigo?.toLowerCase().includes(q) ||
                d.placa?.toLowerCase().includes(q) ||
                d.lote?.toLowerCase().includes(q) ||
                d.batch?.toLowerCase().includes(q) ||
                d.barril?.toLowerCase().includes(q) ||
                d.container_code?.toLowerCase().includes(q)) ||
            (t.origens || []).some((o) => (o.tipo_origem === "tanka" &&
                o.entrada_codigo?.toLowerCase().includes(q)) ||
                o.lote?.toLowerCase().includes(q) ||
                o.batch?.toLowerCase().includes(q) ||
                o.container_code?.toLowerCase().includes(q) ||
                o.barril?.toLowerCase().includes(q) ||
                (o.lotes_retirados || []).some((l) => l.lote?.toLowerCase().includes(q)));
        const matchCliente = !clienteFilter ||
            clienteFilter === "Todos os clientes" ||
            t.cliente_nome === clienteFilter;
        return matchSearch && matchCliente;
    }), [transbordos, debouncedSearch, clienteFilter]);
    // Volta à primeira página quando o filtro muda.
    useEffect(() => {
        setPage(1);
    }, [debouncedSearch, clienteFilter]);
    const pageRows = useMemo(() => {
        const maxPage = Math.max(1, Math.ceil(filtered.length / DEFAULT_PAGE_SIZE));
        const current = Math.min(page, maxPage);
        const start = (current - 1) * DEFAULT_PAGE_SIZE;
        return filtered.slice(start, start + DEFAULT_PAGE_SIZE);
    }, [filtered, page]);
    /** Largura da coluna Produto limitada (não estica com nomes longos). */
    const produtoColCh = useMemo(() => {
        let maxLen = "Produto".length;
        for (const p of produtos) {
            const label = `${p.codigo ? `${p.codigo} - ` : ""}${p.produto || p.nome || ""}`;
            if (label.length > maxLen)
                maxLen = label.length;
        }
        for (const t of transbordos) {
            const label = `${t.produto_codigo ? `${t.produto_codigo} - ` : ""}${t.produto_nome || ""}`;
            if (label.length > maxLen)
                maxLen = label.length;
        }
        // Cabe o conteúdo, mas limita nomes muito longos
        return Math.min(Math.max(maxLen, 10), 36);
    }, [produtos, transbordos]);
    const formatDate = (d) => {
        if (!d)
            return "-";
        const date = new Date(d + "T00:00:00");
        return date.toLocaleDateString("pt-BR");
    };
    const handleNew = () => {
        setEditingTransbordo(null);
        setActivePrefill(null);
        clearPrefillNavigation();
        setReadOnly(false);
        setSaveError("");
        setModalOpen(true);
    };
    const handleEdit = (t) => {
        setEditingTransbordo(t);
        setActivePrefill(null);
        clearPrefillNavigation();
        setReadOnly(false);
        setSaveError("");
        setModalOpen(true);
    };
    const handleView = (t) => {
        setViewTransbordo(t);
        setViewOpen(true);
    };
    const handleSave = async (data) => {
        setSaveError("");
        try {
            const { avisos } = await persistTransbordo({
                data,
                editingTransbordo,
                transbordos,
                produtos,
                isotanques,
                vasilhames,
                validacoesPendentes,
            });
            avisar(avisos);
            await loadData({ silent: true });
            setModalOpen(false);
            setEditingTransbordo(null);
            setActivePrefill(null);
            clearPrefillNavigation();
        }
        catch (err) {
            console.error("[ChemFlow] Erro ao registrar transbordo:", err);
            setSaveError(err?.message ||
                "Não foi possível registrar o transbordo. Verifique os dados e tente novamente.");
        }
    };
    const handleDelete = async () => {
        const id = deleteId;
        const toDelete = transbordos.find((t) => t.id === id);
        if (!toDelete) {
            setDeleteId(null);
            return;
        }
        setDeleteId(null);
        setTransbordos((prev) => prev.filter((t) => t.id !== id));
        try {
            const produtoFiltrado = !!produtos.find((p) => p.id === toDelete.produto_id)?.filtrado;
            const { avisos } = await excluirTransbordo({
                transbordo: toDelete,
                transbordos,
                isotanques,
                vasilhames,
                produtoFiltrado,
            });
            avisar(avisos);
            await loadData({ silent: true });
        }
        catch (err) {
            console.error("[ChemFlow] Erro ao excluir transbordo:", err);
            toast({
                title: "Exclusão não concluída",
                description: err?.message || "Falha ao excluir o transbordo.",
                variant: "destructive",
            });
            await loadData({ silent: true });
        }
    };
    const clienteFilterOptions = [
        { id: "all", nome: "Todos os clientes" },
        ...clientes,
    ];
    // Totais sobre todo o conjunto filtrado (não só a página), numa única passada.
    const { totalVolume, totalMassa } = useMemo(() => {
        const densCtx = { produtos, entradas };
        let vol = 0;
        let massa = 0;
        for (const t of filtered) {
            const { volumeL, massaKg } = resolveTransbordoVolumeMassaNumeros(t, densCtx);
            vol += volumeL || 0;
            massa += massaKg || 0;
        }
        return { totalVolume: vol, totalMassa: massa };
    }, [filtered, produtos, entradas]);
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden gap-4", children: [_jsxs("div", { className: "shrink-0 space-y-4", children: [_jsxs("div", { className: "flex items-center justify-between", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: "Transbordos" }), _jsxs("p", { className: "text-sm text-muted-foreground mt-0.5", children: [transbordos.length, " registro(s) cadastrado(s)", syncing && (_jsx("span", { className: "ml-2 text-xs", role: "status", "aria-live": "polite", children: "\u00B7 Sincronizando\u2026" }))] })] }), _jsxs("div", { className: "flex items-center gap-2", children: [_jsx(CorrecoesPendentes, { pendentes: pendentes, onAplicar: aplicarCorrecoes, disabled: syncing }), _jsxs(Button, { onClick: handleNew, className: "bg-primary hover:bg-primary/90 gap-2", children: [_jsx(Plus, { className: "w-4 h-4" }), "Novo Transbordo"] })] })] }), _jsxs("div", { className: "flex items-center gap-4 flex-wrap", children: [_jsxs("div", { className: "relative flex-1 min-w-[260px] max-w-md", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { value: search, onChange: (e) => setSearch(e.target.value), placeholder: "Buscar por lote, tanka, produto ou cliente...", className: "pl-10 bg-card" })] }), _jsx("div", { className: "w-56", children: _jsx(SearchableSelect, { value: clienteFilter, onChange: (label) => setClienteFilter(label), options: clienteFilterOptions, getOptionLabel: (c) => c.nome, getOptionValue: (c) => c.id, placeholder: "Todos os clientes" }) })] })] }), _jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm flex flex-col flex-1 min-h-0 overflow-hidden", children: [_jsx("div", { className: "overflow-auto flex-1 min-h-0", children: _jsxs("table", { className: "w-full text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10", children: [_jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap w-0", children: "ID" }), _jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap w-0", children: "Data" }), _jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap w-0", children: "Origem" }), _jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap", style: { width: `${produtoColCh}ch`, maxWidth: `${produtoColCh}ch` }, children: "Produto" }), _jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap w-0", children: "Cliente" }), _jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap w-0", children: "Volume" }), _jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap w-0", children: "Quantidade" }), _jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap w-0", children: "Operadores" }), _jsx("th", { className: "px-4 py-3 font-medium whitespace-nowrap w-0", children: "A\u00E7\u00F5es" })] }) }), _jsx("tbody", { children: loading ? (_jsx("tr", { children: _jsx("td", { colSpan: 9, className: "px-5 py-8 text-center text-muted-foreground", children: "Carregando transbordos..." }) })) : filtered.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 9, className: "px-5 py-8 text-center text-muted-foreground", children: "Nenhum transbordo encontrado." }) })) : (pageRows.map((t, i) => {
                                        const produtoLabel = `${t.produto_codigo ? `${t.produto_codigo} - ` : ""}${t.produto_nome || "-"}`;
                                        const { volume: volumeCell, quantidade: quantidadeCell } = renderTransbordoVolumeQuantidade(t, {
                                            produtos,
                                            entradas,
                                        });
                                        const origemBadges = resolveOrigemBadge(t);
                                        return (_jsxs("tr", { className: `border-b border-border last:border-0 hover:bg-muted/40 transition-colors ${i % 2 === 1 ? "bg-muted/40/30" : ""}`, children: [_jsx("td", { className: "px-4 py-3 align-middle font-medium text-primary whitespace-nowrap", children: t.codigo_transbordo || "-" }), _jsx("td", { className: "px-4 py-3 align-middle text-muted-foreground whitespace-nowrap", children: formatDate(t.data) }), _jsx("td", { className: "px-4 py-3 align-middle whitespace-nowrap", children: origemBadges.length > 0 ? (_jsx("div", { className: "flex flex-wrap items-center gap-1.5", children: origemBadges.map((b) => (_jsx("span", { className: `inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${b.badgeClass}`, children: b.label }, b.key))) })) : (_jsx("span", { className: "text-muted-foreground", children: "-" })) }), _jsx("td", { className: "px-4 py-3 align-middle text-foreground", style: { width: `${produtoColCh}ch`, maxWidth: `${produtoColCh}ch` }, children: _jsx("span", { className: "block truncate", title: produtoLabel, children: produtoLabel }) }), _jsx("td", { className: "px-4 py-3 align-middle text-muted-foreground whitespace-nowrap w-0", children: t.cliente_nome || "-" }), _jsx("td", { className: "px-4 py-3 align-middle text-foreground font-medium whitespace-nowrap", children: volumeCell }), _jsx("td", { className: "px-4 py-3 align-middle text-foreground font-medium whitespace-nowrap", children: quantidadeCell }), _jsx("td", { className: "px-4 py-3 align-middle", children: _jsxs("div", { className: "flex flex-nowrap items-center gap-1 overflow-hidden", children: [(t.operadores || []).slice(0, 2).map((op) => (_jsx("span", { className: "inline-flex shrink-0 px-2 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-medium whitespace-nowrap", children: op.split(" ")[0] }, op))), (t.operadores || []).length > 2 && (_jsxs("span", { className: "text-xs text-muted-foreground shrink-0 whitespace-nowrap", children: ["+", t.operadores.length - 2] }))] }) }), _jsx("td", { className: "px-4 py-3 align-middle", children: _jsxs("div", { className: "flex items-center gap-1 whitespace-nowrap", children: [_jsx(RowActionButton, { onClick: () => handleView(t), title: "Visualizar", children: _jsx(Eye, {}) }), _jsx(RowActionButton, { onClick: () => handleEdit(t), title: "Editar", children: _jsx(Pencil, {}) }), _jsx(RowActionButton, { tone: "danger", onClick: () => setDeleteId(t.id), title: "Excluir", children: _jsx(Trash2, {}) })] }) })] }, t.id));
                                    })) })] }) }), _jsx(ServerPaginationBar, { page: page, pageSize: DEFAULT_PAGE_SIZE, total: filtered.length, onPageChange: setPage, className: "px-5 border-t border-border shrink-0 bg-card", meta: _jsxs(_Fragment, { children: [_jsxs("span", { children: ["Itens exibidos:", " ", _jsx("span", { className: "font-medium text-foreground", children: filtered.length })] }), _jsxs("span", { children: ["Volume total:", " ", _jsxs("span", { className: "font-medium text-foreground", children: [formatVolume(totalVolume), " L"] })] }), _jsxs("span", { children: ["Quantidade total:", " ", _jsxs("span", { className: "font-medium text-foreground", children: [formatMass(totalMassa), " kg"] })] })] }) })] }), _jsx(TransbordoModal, { open: modalOpen, onClose: () => {
                    setModalOpen(false);
                    setEditingTransbordo(null);
                    setActivePrefill(null);
                    clearPrefillNavigation();
                    setReadOnly(false);
                    setSaveError("");
                }, onSave: handleSave, editingTransbordo: editingTransbordo, readOnly: readOnly, clientes: clientes, produtos: produtos, entradas: entradas, isotanques: isotanques, vasilhames: vasilhames, transbordos: transbordos, validacoesPendentes: validacoesPendentes, prefillEntrada: activePrefill, externalError: saveError }), _jsx(TransbordoViewDialog, { open: viewOpen, onClose: () => {
                    setViewOpen(false);
                    setViewTransbordo(null);
                }, transbordo: viewTransbordo, produtos: produtos, entradas: entradas, isotanques: isotanques, vasilhames: vasilhames }), _jsx(AlertDialog, { open: !!deleteId, onOpenChange: (v) => !v && setDeleteId(null), children: _jsxs(AlertDialogContent, { children: [_jsxs(AlertDialogHeader, { children: [_jsx(AlertDialogTitle, { children: "Confirmar exclus\u00E3o" }), _jsx(AlertDialogDescription, { children: "Tem certeza que deseja excluir este transbordo? O volume dispon\u00EDvel nas origens ser\u00E1 restaurado e as embalagens criadas por esta opera\u00E7\u00E3o ser\u00E3o removidas. Esta a\u00E7\u00E3o n\u00E3o pode ser desfeita." })] }), _jsxs(AlertDialogFooter, { children: [_jsx(AlertDialogCancel, { children: "Cancelar" }), _jsx(AlertDialogAction, { onClick: (e) => {
                                        e.preventDefault();
                                        handleDelete();
                                    }, className: "bg-red-600 hover:bg-red-700", children: "Excluir" })] })] }) })] }));
}
