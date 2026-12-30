import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useState, useEffect, useRef, useMemo } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { Input } from "@shared/components/ui/input";
import { Label } from "@shared/components/ui/label";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from "@shared/components/ui/alert-dialog";
import { Plus, AlertCircle, X, ChevronDown } from "lucide-react";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import OrigemCard from "./OrigemCard";
import DestinoCard from "./DestinoCard";
import { assertLotesDisponiveis, assertOrigensNaoBloqueadas } from "@industrializacao/lib/lotBlockRpc";
import { listBloqueiosAtivos, peekBloqueiosAtivos, indexBloqueiosAtivos, getResumoBloqueioEstoque, getBloqueioVasilhame, isTankaLoteBloqueado, BLOQUEIOS_CHANGED_EVENT, } from "@shared/lib/bloqueiosSaldo";
import { alinharDestinosAsOrigens, distributeByWeights, formatVolume, formatMass, parseDensidade, roundVolume, roundMass, kgLotesToLitrosInteiros, qtdEmbalagensFromVolume, litrosFromMassaKg, massaKgFromLitrosOperacionais, resolveMassaOperacionalKg, } from "@transbordo/lib/format";
import { loteToKg, loteToLitros, saldoKgToLitros, applyPesoLiquidoForaMargem } from "@transbordo/lib/conversao";
import { computeDisponivelTransbordo, computeEstoqueLocaisPersistidos, embaladoSaldoToLitros, getEstoqueUnidadeEntrada, isEstoqueEmbalado, isUnidadeMassaEntrada, normalizeUnidadeEntrada, saldoPatioGalEmLitros, } from "@transbordo/lib/estoqueSaldo";
import { findAllLinkedTransbordos, multipleTransbordosMessage, } from "@transbordo/lib/findLinkedTransbordo";
import { buildEstoqueDisplayCodigoMap } from "@transbordo/lib/entradaCodigo";
import { densFromEntradasByLote } from "@transbordo/lib/densidadeOperacional";
import { computeTankaSaldo } from "@transbordo/lib/tankaVolume";
import { availableTankaLotesMap } from "@transbordo/lib/tankaLoteSaldoGuard";
import { matchesProdutoOperacional } from "@transbordo/lib/produtoMatch";
import { aggregateComposicaoByLote, destinoLancaTanqueDuplicado, isOrigemEmbaladoMassa, seedComposicaoFromVasilhame, VASILHAME_EM_ESTOQUE_MSG, } from "@transbordo/lib/vasilhameComposicao";
import { isDestinoEstoqueEmbalado } from "@transbordo/lib/tiposEmbalagem";
import { listOperadoresAtivosNomes, mergeOperadoresDropdown, } from "@transbordo/lib/operadoresCadastro";
import { computeOperationDuration, formatTimeHHMMInput, isValidTimeHHMM, } from "@shared/lib/operationHours";
const INPUT_EDITABLE = "bg-card";
/** Nº placa (nº barril), ou só o que estiver cadastrado. */
function formatVasilhameOrigemLabel(vasilhame) {
    const placa = String(vasilhame?.placa || "").trim();
    const barril = String(vasilhame?.barril || "").trim();
    if (placa && barril)
        return `${placa} (${barril})`;
    return placa || barril || String(vasilhame?.codigo || "").trim() || "Vasilhame";
}
/** UID estável na sessão do formulário (não confundir com composicao.origem_index do FIFO). */
function createClientUid() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
        return crypto.randomUUID();
    }
    return `uid_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}
function ensureOrigemUids(origens = []) {
    return (origens || []).map((o) => o?._uid ? o : { ...o, _uid: createClientUid() });
}
/**
 * Garante origem_uid em cada destino.
 * Registros legados (sem vínculo) ficam associados à primeira origem.
 */
function linkDestinosToOrigens(destinos = [], origens = []) {
    const firstUid = origens[0]?._uid;
    return (destinos || []).map((d) => ({
        ...d,
        origem_uid: d.origem_uid || firstUid || createClientUid(),
    }));
}
function destinoItemLabel(d) {
    if (d.tipo_embalagem === "Vasilhame") {
        const parts = [d.placa, d.barril].filter(Boolean);
        return parts.length ? parts.join(" / ") : "vasilhame";
    }
    if (d.tipo_embalagem === "Tankagem") {
        return d.tanka_codigo || "tanka";
    }
    if (d.tipo_embalagem) {
        const qtd = d.quantidade_embalagens;
        return qtd > 0
            ? `${d.tipo_embalagem} (${qtd})`
            : d.tipo_embalagem;
    }
    return "item";
}
function destinoMassaKg(d, dens) {
    const vol = roundVolume(d.volume_total || d.volume || 0);
    if (d.peso_liquido != null && d.peso_liquido > 0) {
        return roundMass(d.peso_liquido);
    }
    return roundMass(dens > 0 ? vol * dens : 0);
}
/** kg/lb do estoque embalado → litros do formulário. */
function embaladoMassaToLitros(qty, unidade, dens) {
    const raw = Number(qty) || 0;
    if (!(raw > 0) || !(dens > 0))
        return 0;
    const um = normalizeUnidadeEntrada(unidade);
    const kg = um === "lb" ? roundMass(raw * 0.453592) : roundMass(raw);
    return roundVolume(litrosFromMassaKg(kg, dens));
}
/** litros do formulário → kg/lb persistido no estoque embalado. */
function embaladoLitrosToMassa(qtyL, unidade, dens, massaPreferida = 0) {
    const vol = Number(qtyL) || 0;
    if (!(vol > 0) || !(dens > 0))
        return 0;
    const um = normalizeUnidadeEntrada(unidade);
    const preferidaKg = um === "lb"
        ? roundMass((Number(massaPreferida) || 0) * 0.453592)
        : roundMass(massaPreferida);
    const kg = massaKgFromLitrosOperacionais(vol, dens, preferidaKg);
    return um === "lb" ? roundMass(kg / 0.453592) : kg;
}
/**
 * Registros salvos em kg/lb entram no formulário em L (UI unificada).
 * Mantém unidade_medida do estoque para converter de volta no save.
 */
function hydrateEmbaladoFormVolumes(origens = [], destinos = [], dens) {
    if (!(dens > 0)) {
        return { origens, destinos };
    }
    const nextOrigens = (origens || []).map((o) => {
        if (!isOrigemEmbaladoMassa(o))
            return o;
        const um = o.unidade_medida || "kg";
        const toL = (q) => embaladoMassaToLitros(q, um, dens);
        const volL = toL(o.volume_retirado);
        const massaKg = normalizeUnidadeEntrada(um) === "lb"
            ? roundMass((Number(o.volume_retirado) || 0) * 0.453592)
            : roundMass(o.volume_retirado || o.massa_retirada || 0);
        return {
            ...o,
            volume_retirado: volL,
            massa_retirada: massaKg > 0 ? massaKg : roundMass(volL * dens),
            saldo_disponivel: toL(o.saldo_disponivel),
            saldo_restante: toL(o.saldo_restante),
            lotes_retirados: (o.lotes_retirados || []).map((l) => ({
                ...l,
                volume_retirado: toL(l.volume_retirado),
                saldo_disponivel: toL(l.saldo_disponivel),
            })),
            lotes_disponiveis: (o.lotes_disponiveis || []).map((l) => ({
                ...l,
                quantidade_l: toL(l.quantidade_l),
            })),
        };
    });
    const origemByUid = new Map(nextOrigens.filter((o) => o._uid).map((o) => [o._uid, o]));
    const nextDestinos = (destinos || []).map((d) => {
        const origem = origemByUid.get(d.origem_uid);
        if (!origem || !isOrigemEmbaladoMassa(origem))
            return d;
        const um = origem.unidade_medida || "kg";
        const toL = (q) => embaladoMassaToLitros(q, um, dens);
        const volume_total = toL(d.volume_total || d.volume || 0);
        const volume_por_embalagem = toL(d.volume_por_embalagem || 0);
        const peso = d.peso_liquido != null && d.peso_liquido !== ""
            ? roundMass(d.peso_liquido)
            : roundMass(volume_total * dens);
        return {
            ...d,
            volume: volume_total,
            volume_total,
            volume_por_embalagem,
            peso_liquido: peso,
            peso_bruto: roundMass((d.tara || 0) + peso),
            quantidade_embalagens: isDestinoEstoqueEmbalado(d.tipo_embalagem)
                ? qtdEmbalagensFromVolume(volume_total, volume_por_embalagem)
                : d.quantidade_embalagens,
        };
    });
    return { origens: nextOrigens, destinos: nextDestinos };
}
const createdAt = (row) => row?.created_at || row?.created_date || 0;
function collapseMap(items = []) {
    return Object.fromEntries(items.map((_, i) => [i, true]));
}
/**
 * Atualiza cabeçalho/lotes do OP com a entrada recém-salva,
 * preservando destinos e volumes já lançados no transbordo.
 */
function applyPrefillIdentity(transbordo, prefill) {
    if (!transbordo || !prefill)
        return transbordo;
    const dens = parseDensidade(prefill.densidade);
    const savedEstoques = prefill.savedEstoques || prefill.savedEntradas || [];
    const loteByEstoqueId = new Map(savedEstoques
        .filter((e) => e?.id)
        .map((e) => [e.id, e.lote || ""]));
    const entradaLotes = prefill.lotes && prefill.lotes.length > 0
        ? prefill.lotes
        : [{ lote: prefill.lote || "" }];
    const nextOrigens = (transbordo.origens || []).map((o) => {
        const next = {
            ...o,
            tipo_origem: o.tipo_origem || (o.entrada_id ? "entrada" : o.tipo_origem),
        };
        if (o.entrada_id && loteByEstoqueId.has(o.entrada_id)) {
            const newLote = loteByEstoqueId.get(o.entrada_id);
            if (newLote) {
                const oldLote = o.lote || "";
                next.lote = newLote;
                if (oldLote && next.entrada_codigo) {
                    next.entrada_codigo = String(next.entrada_codigo).replace(new RegExp(`Lote\\s+${oldLote.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i"), `Lote ${newLote}`);
                }
            }
        }
        else if (!o.entrada_id && entradaLotes[0]?.lote) {
            next.lote = entradaLotes[0].lote;
        }
        return next;
    });
    return {
        ...transbordo,
        cliente_id: prefill.cliente_id || transbordo.cliente_id,
        cliente_nome: prefill.cliente_nome || transbordo.cliente_nome,
        produto_id: prefill.produto_id || transbordo.produto_id,
        produto_nome: prefill.produto_nome || transbordo.produto_nome,
        produto_codigo: prefill.produto_codigo || transbordo.produto_codigo,
        densidade: dens || parseDensidade(transbordo.densidade),
        origens: nextOrigens,
    };
}
export default function TransbordoModal({ open, onClose, onSave, editingTransbordo, readOnly, clientes, produtos, entradas, isotanques, vasilhames, transbordos, validacoesPendentes = [], prefillEntrada, prefillOrigemTipo = "", headerPrefill = null, destinosOnly = false, lockHeader = false, externalError = "", fixedOperador = null, }) {
    const [data, setData] = useState("");
    const [clienteId, setClienteId] = useState("");
    const [clienteNome, setClienteNome] = useState("");
    const [produtoId, setProdutoId] = useState("");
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
        if (open)
            refresh(true);
        const onChanged = () => refresh(true);
        window.addEventListener(BLOQUEIOS_CHANGED_EVENT, onChanged);
        return () => {
            active = false;
            window.removeEventListener(BLOQUEIOS_CHANGED_EVENT, onChanged);
        };
    }, [open]);
    const [produtoNome, setProdutoNome] = useState("");
    const [produtoCodigo, setProdutoCodigo] = useState("");
    const [produtoDisplay, setProdutoDisplay] = useState("");
    const [densidade, setDensidade] = useState(0);
    const [operadores, setOperadores] = useState([]);
    const [operadoresAtivos, setOperadoresAtivos] = useState([]);
    const [hrInicia, setHrInicia] = useState("");
    const [hrFinal, setHrFinal] = useState("");
    const [observacoes, setObservacoes] = useState("");
    const [origens, setOrigens] = useState([]);
    const [destinos, setDestinos] = useState([]);
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);
    const [operadoresOpen, setOperadoresOpen] = useState(false);
    const [collapsedOrigens, setCollapsedOrigens] = useState({});
    const [collapsedDestinos, setCollapsedDestinos] = useState({});
    /** Com origens: cabeçalho compacto (só cliente/produto), a menos que o usuário expanda. */
    const [headerExpanded, setHeaderExpanded] = useState(false);
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [confirmMessage, setConfirmMessage] = useState("");
    const [pendingPayload, setPendingPayload] = useState(null);
    const operadoresRef = useRef(null);
    const resolvedEditIdRef = useRef(null);
    const initializedKeyRef = useRef(null);
    const [isEditingResolved, setIsEditingResolved] = useState(false);
    useEffect(() => {
        if (!open) {
            initializedKeyRef.current = null;
            return;
        }
        const initKey = `${editingTransbordo?.id || "new"}|${prefillEntrada?.id || ""}|${prefillOrigemTipo || ""}|${headerPrefill?.cliente_id || ""}|${headerPrefill?.produto_id || ""}`;
        if (initializedKeyRef.current === initKey)
            return;
        initializedKeyRef.current = initKey;
        let nextOrigens = [];
        let nextDestinos = [];
        const fromPrefill = !!prefillEntrada || !!headerPrefill;
        // Se veio da entrada sem editingTransbordo no parent, tenta resolver o OP aqui
        const allLinkedFromPrefill = !editingTransbordo && prefillEntrada
            ? findAllLinkedTransbordos(transbordos, prefillEntrada, entradas, vasilhames)
            : [];
        if (!editingTransbordo && allLinkedFromPrefill.length > 1) {
            setError(multipleTransbordosMessage(allLinkedFromPrefill));
            resolvedEditIdRef.current = null;
            setIsEditingResolved(false);
            setOrigens([]);
            setDestinos([]);
            setCollapsedOrigens({});
            setCollapsedDestinos({});
            setHeaderExpanded(true);
            setSaving(false);
            setConfirmOpen(false);
            setConfirmMessage("");
            setPendingPayload(null);
            return;
        }
        const linkedFromPrefill = allLinkedFromPrefill.length === 1 ? allLinkedFromPrefill[0] : null;
        const effectiveEditing = editingTransbordo || linkedFromPrefill;
        resolvedEditIdRef.current = effectiveEditing?.id || null;
        setIsEditingResolved(!!effectiveEditing);
        if (effectiveEditing) {
            const source = fromPrefill
                ? applyPrefillIdentity(effectiveEditing, prefillEntrada)
                : effectiveEditing;
            setData(source.data || "");
            setClienteId(source.cliente_id || "");
            setClienteNome(source.cliente_nome || "");
            setProdutoId(source.produto_id || "");
            setProdutoNome(source.produto_nome || "");
            setProdutoCodigo(source.produto_codigo || "");
            setProdutoDisplay(source.produto_codigo
                ? `${source.produto_codigo} - ${source.produto_nome}`
                : source.produto_nome || "");
            const densEdit = parseDensidade(source.densidade);
            setDensidade(densEdit);
            setOperadores(source.operadores || []);
            setHrInicia(String(source.hr_inicia || "").slice(0, 5));
            setHrFinal(String(source.hr_final || "").slice(0, 5));
            setObservacoes(source.observacoes || "");
            nextOrigens = ensureOrigemUids((source.origens || []).map((o) => o.entrada_id && !o.tipo_origem ? { ...o, tipo_origem: "entrada" } : o));
            nextDestinos = linkDestinosToOrigens(Array.isArray(source.destinos) ? source.destinos : [], nextOrigens);
            // Embalado persistido em kg/lb → formulário sempre em L.
            ({ origens: nextOrigens, destinos: nextDestinos } =
                hydrateEmbaladoFormVolumes(nextOrigens, nextDestinos, densEdit));
            setOrigens(nextOrigens);
            setDestinos(nextDestinos);
        }
        else if (prefillEntrada) {
            resolvedEditIdRef.current = null;
            const dens = parseDensidade(prefillEntrada.densidade);
            // Código E00N pela entrada-pai (não pelo índice da linha de estoque)
            const idMap = buildEstoqueDisplayCodigoMap(entradas);
            const savedEstoques = prefillEntrada.savedEstoques || prefillEntrada.savedEntradas || [];
            const entradaKey = prefillEntrada.id ||
                savedEstoques[0]?.entrada_id ||
                savedEstoques[0]?.id;
            const codigoEntrada = prefillEntrada.entrada_codigo ||
                savedEstoques[0]?.entrada_codigo ||
                idMap[entradaKey] ||
                idMap[savedEstoques[0]?.id] ||
                "E000";
            const entradaCodigo = `${codigoEntrada} - ${prefillEntrada.produto_nome || ""}`;
            setData(prefillEntrada.data || new Date().toISOString().split("T")[0]);
            setClienteId(prefillEntrada.cliente_id || "");
            setClienteNome(prefillEntrada.cliente_nome || "");
            setProdutoId(prefillEntrada.produto_id || "");
            setProdutoNome(prefillEntrada.produto_nome || "");
            setProdutoCodigo(prefillEntrada.produto_codigo || "");
            setProdutoDisplay(prefillEntrada.produto_codigo
                ? `${prefillEntrada.produto_codigo} - ${prefillEntrada.produto_nome}`
                : prefillEntrada.produto_nome || "");
            setDensidade(dens);
            setOperadores([]);
            setHrInicia("");
            setHrFinal("");
            setObservacoes("");
            const lotesRaw = prefillEntrada.lotes && prefillEntrada.lotes.length > 0
                ? prefillEntrada.lotes
                : [
                    {
                        lote: prefillEntrada.lote || "",
                        densidade: prefillEntrada.densidade || "",
                        quantidade: prefillEntrada.quantidade || 0,
                        unidade_medida: prefillEntrada.unidade_medida || "L",
                    },
                ];
            const pesoLiqPesagem = Number(prefillEntrada.granel_peso_liquido) || 0;
            const entradaLotes = prefillEntrada.granel_margem === "fora" && pesoLiqPesagem > 0
                ? applyPesoLiquidoForaMargem(lotesRaw, pesoLiqPesagem)
                : lotesRaw;
            // Prefer volume declarado em L/gal (evita perda de 1 L no round-trip L→kg→L).
            // Fallback: kg por lote → litros inteiros com soma = total.
            const lotesKg = entradaLotes.map((lt, i) => {
                const estoqueRow = savedEstoques[i];
                const lDens = parseDensidade(lt.densidade || estoqueRow?.densidade || dens);
                let quantidade_kg;
                if (prefillEntrada.granel_margem === "fora") {
                    quantidade_kg = loteToKg(lt);
                }
                else if (estoqueRow) {
                    quantidade_kg = estoqueRow.quantidade ?? estoqueRow.saldo_atual ?? 0;
                }
                else if ((lt.unidade_medida || "L") === "kg") {
                    quantidade_kg = lt.quantidade || 0;
                }
                else {
                    quantidade_kg = loteToKg(lt);
                }
                return {
                    quantidade_kg,
                    densidade: lDens || dens,
                    lote: lt.lote || estoqueRow?.lote || "",
                    estoqueRow,
                    lt,
                };
            });
            const fromKg = kgLotesToLitrosInteiros(lotesKg);
            const litrosPorLote = lotesKg.map((item, i) => {
                const declared = item.lt?.unidade_medida === "L" || item.lt?.unidade_medida === "gal"
                    ? item.lt
                    : item.estoqueRow?.lotes?.[0]?.unidade_medida === "L" ||
                        item.estoqueRow?.lotes?.[0]?.unidade_medida === "gal"
                        ? item.estoqueRow.lotes[0]
                        : null;
                if (declared) {
                    const vol = loteToLitros(declared);
                    if (vol > 0)
                        return vol;
                }
                return fromKg[i] || 0;
            });
            // Fora da margem: rateia o peso líquido entre lotes (soma === ticket).
            const porcoesMassaForaMargem = prefillEntrada.granel_margem === "fora" && pesoLiqPesagem > 0
                ? distributeByWeights(roundMass(pesoLiqPesagem), lotesKg.map((item) => item.quantidade_kg || 0))
                : null;
            nextOrigens = ensureOrigemUids(lotesKg.map((item, i) => {
                const volumeL = litrosPorLote[i] || 0;
                const lDens = item.densidade || dens;
                const massaOperacional = porcoesMassaForaMargem != null
                    ? roundMass(porcoesMassaForaMargem[i] || 0)
                    : resolveMassaOperacionalKg({
                        volumeL,
                        densidade: lDens,
                        massaInformada: item.quantidade_kg,
                    });
                return {
                    tipo_origem: "entrada",
                    entrada_id: item.estoqueRow?.id || prefillEntrada.id,
                    entrada_codigo: `${entradaCodigo} — Lote ${item.lote || i + 1}`,
                    lote: item.lote,
                    // Entrada kg ou L: formulário já normaliza para litros.
                    unidade_medida: "L",
                    volume_retirado: volumeL,
                    massa_retirada: massaOperacional > 0
                        ? massaOperacional
                        : roundMass(volumeL * lDens),
                    saldo_restante: 0,
                    saldo_disponivel: volumeL,
                };
            }));
            nextDestinos = [];
            setOrigens(nextOrigens);
            setDestinos(nextDestinos);
        }
        else if (headerPrefill) {
            resolvedEditIdRef.current = null;
            const dens = parseDensidade(headerPrefill.densidade);
            setData(headerPrefill.data || new Date().toISOString().split("T")[0]);
            setClienteId(headerPrefill.cliente_id || "");
            setClienteNome(headerPrefill.cliente_nome || "");
            setProdutoId(headerPrefill.produto_id || "");
            setProdutoNome(headerPrefill.produto_nome || "");
            setProdutoCodigo(headerPrefill.produto_codigo || "");
            setProdutoDisplay(headerPrefill.produto_codigo
                ? `${headerPrefill.produto_codigo} - ${headerPrefill.produto_nome}`
                : headerPrefill.produto_nome || "");
            setDensidade(dens);
            setOperadores([]);
            setHrInicia("");
            setHrFinal("");
            setObservacoes("");
            if (prefillOrigemTipo) {
                nextOrigens = ensureOrigemUids([
                    {
                        tipo_origem: prefillOrigemTipo,
                        entrada_id: "",
                        entrada_codigo: "",
                        lote: "",
                        volume_retirado: 0,
                        massa_retirada: 0,
                        saldo_restante: 0,
                        saldo_disponivel: 0,
                        embalado: prefillOrigemTipo === "embalado",
                    },
                ]);
            }
            else {
                nextOrigens = [];
            }
            nextDestinos = [];
            setOrigens(nextOrigens);
            setDestinos(nextDestinos);
        }
        else {
            resolvedEditIdRef.current = null;
            setData(new Date().toISOString().split("T")[0]);
            setClienteId("");
            setClienteNome("");
            setProdutoId("");
            setProdutoNome("");
            setProdutoCodigo("");
            setProdutoDisplay("");
            setDensidade(0);
            setOperadores([]);
            setHrInicia("");
            setHrFinal("");
            setObservacoes("");
            setOrigens([]);
            setDestinos([]);
        }
        setError("");
        setSaving(false);
        // Ao vir da entrada, origem/destino abrem minimizados
        setCollapsedOrigens(fromPrefill ? collapseMap(nextOrigens) : {});
        setCollapsedDestinos(fromPrefill ? collapseMap(nextDestinos) : {});
        // Com origens já carregadas, cabeçalho inicia compacto (cliente + produto).
        setHeaderExpanded(nextOrigens.length === 0);
        setConfirmOpen(false);
        setConfirmMessage("");
        setPendingPayload(null);
        if (fixedOperador?.nome) {
            setOperadores([String(fixedOperador.nome)]);
        }
    }, [editingTransbordo, open, prefillEntrada, prefillOrigemTipo, headerPrefill, entradas, transbordos, vasilhames, fixedOperador]);
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (operadoresRef.current && !operadoresRef.current.contains(e.target)) {
                setOperadoresOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);
    useEffect(() => {
        if (!open || fixedOperador?.nome)
            return undefined;
        let cancelled = false;
        listOperadoresAtivosNomes({ setor: "Transbordo" })
            .then((ativos) => {
            if (!cancelled)
                setOperadoresAtivos(ativos);
        })
            .catch(() => {
            if (!cancelled)
                setOperadoresAtivos([]);
        });
        return () => {
            cancelled = true;
        };
    }, [open, fixedOperador]);
    const operadoresOpcoes = useMemo(() => mergeOperadoresDropdown(operadoresAtivos, operadores), [operadoresAtivos, operadores]);
    const clientesComProdutos = produtos
        .filter((p) => p.cliente_nome)
        .reduce((acc, p) => {
        if (!acc.find((c) => c.nome === p.cliente_nome)) {
            const matched = clientes.find((c) => c.nome.toLowerCase() === p.cliente_nome.toLowerCase());
            acc.push({ id: matched?.id || p.cliente_id || "", nome: p.cliente_nome });
        }
        return acc;
    }, []);
    const filteredProdutos = produtos.filter((p) => !clienteNome || p.cliente_nome?.toLowerCase() === clienteNome.toLowerCase());
    // Em edição, o OP atual é excluído do histórico para não subtrair em dobro.
    const editingIdForSaldo = resolvedEditIdRef.current || editingTransbordo?.id || null;
    const editingCodigoTransbordo = editingTransbordo?.codigo_transbordo ||
        (transbordos || []).find((t) => String(t.id) === String(editingIdForSaldo))
            ?.codigo_transbordo ||
        "";
    const saldoOpts = { excludeTransbordoId: editingIdForSaldo };
    const produtosComSaldo = (() => {
        const withSaldo = filteredProdutos.filter((p) => entradas.some((e) => {
            if (!(e.produto_id === p.id || e.produto_nome === p.produto))
                return false;
            const disponivel = computeDisponivelTransbordo(e, transbordos, saldoOpts);
            return disponivel > 0 || (e.saldo_atual || 0) > 0;
        }));
        // Fantasma na edição: produto já selecionado sem saldo atual / fora do filtro
        if (produtoId &&
            !withSaldo.some((p) => String(p.id) === String(produtoId))) {
            const fromCatalog = produtos.find((p) => String(p.id) === String(produtoId));
            return [
                fromCatalog || {
                    id: produtoId,
                    codigo: produtoCodigo || "",
                    produto: produtoNome || produtoDisplay || "",
                    cliente_id: clienteId || null,
                    cliente_nome: clienteNome,
                    densidade,
                },
                ...withSaldo,
            ];
        }
        return withSaldo;
    })();
    const sortedEntradas = [...entradas].sort((a, b) => new Date(createdAt(a)) - new Date(createdAt(b)));
    const entradaIdMap = buildEstoqueDisplayCodigoMap(sortedEntradas);
    // Índice de lotes com bloqueio TOTAL no estoque ARMAZENAGEM (por lote+produto).
    // Bloqueios granulares (embalado parcial, tanque específico ou tanka específica)
    // são avaliados por local via `bloqueiosIndex`.
    const blockedEstoqueByLoteProduto = useMemo(() => {
        const map = new Map();
        for (const e of entradas || []) {
            const resumo = getResumoBloqueioEstoque(bloqueiosIndex, e);
            if (!resumo.hasTotalBlock)
                continue;
            const loteKey = String(e.lote || "").trim().toLowerCase();
            const prodKey = String(e.produto_codigo || "").trim().toLowerCase();
            if (!loteKey)
                continue;
            map.set(`${loteKey}|${prodKey}`, {
                estoque_produtos_id: e.estoque_produtos_id || null,
                bloqueio_motivo: e.bloqueio_motivo || null,
            });
        }
        return map;
    }, [entradas, bloqueiosIndex]);
    const resolveLoteBloqueio = (loteText, prodCodigo = produtoCodigo) => {
        const key = `${String(loteText || "").trim().toLowerCase()}|${String(prodCodigo || "").trim().toLowerCase()}`;
        return blockedEstoqueByLoteProduto.get(key) || null;
    };
    // Estoque por lote (granel) — disponível = quantidade − já transbordado
    const filteredEntradas = entradas
        .filter((e) => {
        if (e.embalado)
            return false;
        if (e.lotes?.[0]?.tipo_recebimento === "vasilhame")
            return false;
        if (e.lotes?.[0]?.embalado)
            return false;
        if (!(e.produto_id === produtoId || e.produto_nome === produtoNome)) {
            return false;
        }
        return computeDisponivelTransbordo(e, transbordos, saldoOpts) > 0;
    })
        .map((e) => {
        const bloqueado = Boolean(e.bloqueado);
        const baseLabel = `${entradaIdMap[e.id] || "E000"} - ${e.produto_nome || ""}${e.lote ? ` (Lote ${e.lote})` : ""}`;
        return {
            ...e,
            saldo_atual: computeDisponivelTransbordo(e, transbordos, saldoOpts),
            display_codigo: entradaIdMap[e.id] || "E000",
            display_label: bloqueado ? `${baseLabel} — Bloqueado` : baseLabel,
            disabled: bloqueado,
            disabledReason: "Este lote está bloqueado e não pode ser utilizado em uma operação de transbordo.",
        };
    });
    // Tankas com saldo > 0 (entrada Tankagem − saída como origem tanka)
    const produtoCtx = {
        produtoId,
        produtoNome,
        produtoCodigo,
        clienteId,
        clienteNome,
    };
    const filteredIsotanques = isotanques
        .filter((i) => matchesProdutoOperacional(i, produtoCtx))
        .map((i) => {
        const tankaCodigo = i.nome || i.tanka || i.codigo_itku || "";
        const saldo = computeTankaSaldo({
            isotanqueId: i.id,
            tankaCodigo,
            transbordos,
            excludeTransbordoId: editingIdForSaldo,
        });
        const capacidade = roundVolume(i.capacidade || 26000);
        const volumeDisponivel = Math.max(0, capacidade - saldo);
        return {
            ...i,
            capacidade,
            saldo_atual: saldo,
            volume_disponivel: volumeDisponivel,
        };
    });
    const tankasOperacionais = filteredIsotanques.map((i) => {
        const tankaCodigo = i.nome || i.tanka || i.codigo_itku || "";
        const lotesMap = availableTankaLotesMap({
            isotanqueId: i.id,
            tankaCodigo,
            transbordos,
            excludeTransbordoId: editingIdForSaldo,
            validacoesPendentes,
        });
        const lotesDisponiveis = [...lotesMap.entries()]
            .map(([lote, quantidade_l]) => {
            const loteText = lote === "—" ? "" : lote;
            const blockTotal = resolveLoteBloqueio(loteText, i.produto_codigo || produtoCodigo);
            const blockTanka = isTankaLoteBloqueado(bloqueiosIndex, {
                tankaId: i.id,
                tankaCodigo,
                codigoItku: i.codigo_itku || "",
                lote: loteText,
            });
            const isBloq = Boolean(blockTotal || blockTanka);
            return {
                lote: loteText,
                quantidade_l: roundVolume(quantidade_l),
                bloqueado: isBloq,
                estoque_produtos_id: blockTanka?.estoque_produtos_id ||
                    blockTotal?.estoque_produtos_id ||
                    null,
            };
        })
            .filter((l) => roundVolume(l.quantidade_l) > 0);
        const todosBloqueados = lotesDisponiveis.length > 0 && lotesDisponiveis.every((l) => l.bloqueado);
        const lotePrincipal = lotesDisponiveis[0]?.lote || "";
        const densTanka = densFromEntradasByLote(lotePrincipal, entradas) ||
            parseDensidade(i.densidade) ||
            0;
        const baseLabel = `${tankaCodigo || "Tanka"} - ${i.produto_nome || ""} (${formatVolume(i.saldo_atual || 0)} L)`;
        return {
            ...i,
            unidade_medida: "L",
            lote: lotePrincipal,
            densidade: densTanka || i.densidade || "",
            lotes_disponiveis: lotesDisponiveis,
            bloqueado: todosBloqueados,
            disabled: todosBloqueados,
            disabledReason: todosBloqueados
                ? "Todo o saldo desta tanka está bloqueado e não pode ser utilizado para envase."
                : undefined,
            display_label: todosBloqueados ? `${baseLabel} — Bloqueado` : baseLabel,
        };
    });
    const tankasComSaldo = tankasOperacionais.filter((i) => (i.saldo_atual || 0) > 0);
    // Vasilhames No Pátio (com composição por lote quando houver)
    const vasilhamesNoPatio = vasilhames
        .filter((v) => v.status === "No Pátio" &&
        (v.produto_id === produtoId ||
            v.produto_nome?.toLowerCase() === produtoNome?.toLowerCase()))
        .map((v) => {
        const bloqVas = getBloqueioVasilhame(bloqueiosIndex, v);
        const composicaoRaw = seedComposicaoFromVasilhame(v);
        const lotesDisponiveis = aggregateComposicaoByLote(composicaoRaw)
            .filter((l) => roundVolume(l.quantidade_l || 0) > 0)
            .map((l) => {
            const loteText = l.lote || "";
            // Preferência: estoque_id na composição; fallback lote+produto (ARMAZENAGEM).
            const fromComp = (composicaoRaw || []).find((c) => String(c.lote || "").trim() === String(loteText).trim() &&
                c.estoque_id);
            const estoqueMatch = fromComp?.estoque_id
                ? (entradas || []).find((e) => String(e.id) === String(fromComp.estoque_id))
                : null;
            const matchTotalBloq = estoqueMatch
                ? getResumoBloqueioEstoque(bloqueiosIndex, estoqueMatch).hasTotalBlock
                : false;
            const block = matchTotalBloq
                ? { estoque_produtos_id: estoqueMatch.estoque_produtos_id }
                : resolveLoteBloqueio(loteText, v.produto_codigo || produtoCodigo);
            return {
                lote: loteText,
                quantidade_l: roundVolume(l.quantidade_l || 0),
                bloqueado: Boolean(bloqVas || block || matchTotalBloq),
                estoque_produtos_id: block?.estoque_produtos_id ||
                    estoqueMatch?.estoque_produtos_id ||
                    null,
            };
        });
        const lotePrincipal = lotesDisponiveis[0]?.lote || v.lote || "";
        const densVas = densFromEntradasByLote(lotePrincipal, entradas) ||
            parseDensidade(v.densidade) ||
            0;
        const baseLabel = `${formatVasilhameOrigemLabel(v)} - ${v.produto_nome || ""} (${formatVolume(v.volume || 0)} L)`;
        return {
            ...v,
            saldo_atual: v.volume || 0,
            unidade_medida: "L",
            lote: lotePrincipal,
            densidade: densVas || v.densidade || "",
            lotes_disponiveis: lotesDisponiveis,
            bloqueado: Boolean(bloqVas),
            disabled: Boolean(bloqVas),
            disabledReason: bloqVas
                ? `Este tanque está bloqueado e não pode ser utilizado.${bloqVas.motivoTexto ? ` Motivo: ${bloqVas.motivoTexto}` : ""}`
                : undefined,
            display_label: bloqVas ? `${baseLabel} — Bloqueado` : baseLabel,
        };
    });
    // Origem embalada: só o que ainda está em embalagem no pátio.
    // Saldo já transbordado para tanque/tanka aparece em Vasilhame/Tanka, não aqui.
    const entradasEmbaladas = entradas
        .filter((e) => isEstoqueEmbalado(e) &&
        (e.produto_id === produtoId || e.produto_nome === produtoNome))
        .map((e) => {
        const locais = computeEstoqueLocaisPersistidos(e, {
            transbordos,
            vasilhames,
        });
        const saldoPatio = Number(locais?.patio) || 0;
        if (saldoPatio <= 0)
            return null;
        const umEntrada = getEstoqueUnidadeEntrada(e);
        const emGal = normalizeUnidadeEntrada(umEntrada) === "gal";
        const um = emGal ? umEntrada : e.unidade_medida || locais.unidade || "kg";
        const resumoBloq = getResumoBloqueioEstoque(bloqueiosIndex, e);
        const qtdBloqEmb = resumoBloq.embalado || 0;
        const saldoLivre = Math.max(0, Math.round((saldoPatio - qtdBloqEmb) * 1000) / 1000);
        const bloqTotal = resumoBloq.hasTotalBlock || saldoLivre <= 0.0005;
        const saldoDisponivel = bloqTotal ? 0 : saldoLivre;
        const saldo = emGal ? saldoDisponivel : Math.round(saldoDisponivel);
        const fmtSaldo = (v) => (emGal ? formatVolume(v) : Math.round(v));
        const baseLabel = qtdBloqEmb > 0 && !bloqTotal
            ? `${entradaIdMap[e.id] || "E000"} - ${e.produto_nome || ""} (${fmtSaldo(saldo)} ${um} disp. · ${fmtSaldo(qtdBloqEmb)} ${um} bloq.)`
            : `${entradaIdMap[e.id] || "E000"} - ${e.produto_nome || ""} (${fmtSaldo(saldoPatio)} ${um})`;
        return {
            ...e,
            embalado: true,
            unidade_medida: um,
            saldo_atual: saldo,
            saldo_litros_gal: emGal ? saldoPatioGalEmLitros(locais, saldo) : 0,
            bloqueado: bloqTotal,
            display_label: bloqTotal ? `${baseLabel} — Bloqueado` : baseLabel,
            disabled: bloqTotal,
            disabledReason: "Este lote está bloqueado e não pode ser utilizado em uma operação de transbordo.",
        };
    })
        .filter(Boolean);
    // Saldo consumido por fonte (para excluir fontes esgotadas em origens subsequentes)
    const consumedBySource = {};
    const consumedLotesBySource = {};
    origens.forEach((o) => {
        if (!o.entrada_id)
            return;
        consumedBySource[o.entrada_id] =
            (consumedBySource[o.entrada_id] || 0) + (o.volume_retirado || 0);
        const lotes = (o.lotes_retirados || []).filter((l) => roundVolume(l.volume_retirado || 0) > 0);
        if (lotes.length > 0) {
            if (!consumedLotesBySource[o.entrada_id]) {
                consumedLotesBySource[o.entrada_id] = {};
            }
            for (const l of lotes) {
                const key = (l.lote || "").trim();
                consumedLotesBySource[o.entrada_id][key] =
                    (consumedLotesBySource[o.entrada_id][key] || 0) +
                        roundVolume(l.volume_retirado || 0);
            }
        }
        else if ((o.lote || "").trim()) {
            if (!consumedLotesBySource[o.entrada_id]) {
                consumedLotesBySource[o.entrada_id] = {};
            }
            const key = (o.lote || "").trim();
            consumedLotesBySource[o.entrada_id][key] =
                (consumedLotesBySource[o.entrada_id][key] || 0) +
                    roundVolume(o.volume_retirado || 0);
        }
    });
    const adjustOptionsForOrigem = (options, currentOrigem, { keepZeroSaldo = false } = {}) => {
        // Volumes/lotes desta origem não entram no consumo (já estão no card)
        const selfVol = roundVolume(currentOrigem.volume_retirado || 0);
        const selfLotes = {};
        for (const l of currentOrigem.lotes_retirados || []) {
            const key = (l.lote || "").trim();
            selfLotes[key] =
                (selfLotes[key] || 0) + roundVolume(l.volume_retirado || 0);
        }
        if (Object.keys(selfLotes).length === 0 &&
            (currentOrigem.lote || "").trim()) {
            selfLotes[(currentOrigem.lote || "").trim()] = selfVol;
        }
        return options
            .map((opt) => {
            const isSelf = opt.id === currentOrigem.entrada_id;
            const consumedL = roundVolume((consumedBySource[opt.id] || 0) - (isSelf ? selfVol : 0));
            const saldo = opt.saldo_atual || 0;
            const embaladoOpt = isEstoqueEmbalado(opt);
            const unid = opt.unidade_medida || (embaladoOpt ? "kg" : "L");
            const embaladoGal = embaladoOpt && normalizeUnidadeEntrada(unid) === "gal";
            // Embalado em massa: saldo do estoque (kg/lb) → L no formulário (exige densidade).
            const saldoOp = (() => {
                if (embaladoGal) {
                    return embaladoSaldoToLitros(saldo, unid, densidade, opt.saldo_litros_gal);
                }
                if (embaladoOpt && isUnidadeMassaEntrada(unid)) {
                    if (!(densidade > 0))
                        return 0;
                    return embaladoMassaToLitros(saldo, unid, densidade);
                }
                if (unid === "kg" && densidade > 0) {
                    return saldoKgToLitros(saldo, densidade, opt);
                }
                return roundVolume(saldo);
            })();
            const available = roundVolume(saldoOp - consumedL);
            // Embalado em massa ou gal: preserva UOM do estoque para o save.
            // Demais origens: unidade operacional do formulário é L.
            const unidadeForm = embaladoGal || (embaladoOpt && isUnidadeMassaEntrada(unid)) ? unid : "L";
            if (!isSelf && available <= 0) {
                if (!keepZeroSaldo)
                    return null;
                return {
                    ...opt,
                    saldo_atual: 0,
                    unidade_medida: unidadeForm,
                    embalado: embaladoOpt || opt.embalado,
                    lotes_disponiveis: [],
                };
            }
            const baseLotes = opt.lotes_disponiveis || [];
            if (baseLotes.length === 0) {
                return {
                    ...opt,
                    saldo_atual: isSelf ? saldoOp : available,
                    unidade_medida: unidadeForm,
                    embalado: embaladoOpt || opt.embalado,
                };
            }
            const consumedLotes = { ...(consumedLotesBySource[opt.id] || {}) };
            if (isSelf) {
                for (const [k, v] of Object.entries(selfLotes)) {
                    consumedLotes[k] = Math.max(0, (consumedLotes[k] || 0) - v);
                }
            }
            // Card atual: desconta só o que outras origens já consumiram desta fonte
            const lotesParaCard = baseLotes
                .map((l) => {
                const key = (l.lote || "").trim();
                const otherConsumed = isSelf
                    ? Math.max(0, roundVolume((consumedLotesBySource[opt.id]?.[key] || 0) -
                        (selfLotes[key] || 0)))
                    : roundVolume(consumedLotes[key] || 0);
                const qtdRaw = Number(l.quantidade_l || 0) || 0;
                const qtdL = embaladoOpt && isUnidadeMassaEntrada(unid)
                    ? embaladoMassaToLitros(qtdRaw, unid, densidade)
                    : roundVolume(qtdRaw);
                return {
                    lote: l.lote || "",
                    quantidade_l: Math.max(0, roundVolume(qtdL - otherConsumed)),
                };
            })
                .filter((l) => l.quantidade_l > 0);
            const saldoAjustado = roundVolume(lotesParaCard.reduce((s, l) => s + l.quantidade_l, 0));
            return {
                ...opt,
                saldo_atual: saldoAjustado > 0 ? saldoAjustado : available,
                unidade_medida: unidadeForm,
                embalado: embaladoOpt || opt.embalado,
                lotes_disponiveis: lotesParaCard,
                display_label: opt.display_label,
            };
        })
            .filter(Boolean);
    };
    // Formulário operacional sempre em L; massa operacional preserva residual
    // (peso líquido fora da margem) quando coerente com L×densidade.
    const volumeOrigens = roundVolume(origens.reduce((sum, o) => sum + (o.volume_retirado || 0), 0));
    // Sobra de arredondamento (< 0,01 L) já absorvida: é o que confere e o que grava.
    const destinosAlinhados = alinharDestinosAsOrigens(origens, destinos);
    const volumeDestinos = roundVolume(destinosAlinhados.reduce((sum, d) => sum + (d.volume_total || d.volume || 0), 0));
    const massaFromOrigens = roundMass(origens.reduce((sum, o) => {
        const vol = Number(o.volume_retirado) || 0;
        const fromVol = densidade > 0 ? roundMass(vol * densidade) : 0;
        const informed = roundMass(o.massa_retirada || 0);
        return (sum +
            resolveMassaOperacionalKg({
                volumeL: vol,
                densidade,
                massaInformada: informed > 0 ? informed : fromVol,
            }));
    }, 0));
    const massaFromPrefill = prefillEntrada?.granel_margem === "fora"
        ? roundMass(prefillEntrada.granel_peso_liquido || 0)
        : editingTransbordo?.massa_total
            ? roundMass(editingTransbordo.massa_total)
            : 0;
    const massaTotal = resolveMassaOperacionalKg({
        volumeL: volumeOrigens,
        densidade,
        massaInformada: massaFromPrefill > 0 ? massaFromPrefill : massaFromOrigens,
    });
    const embaladoSemDensidade = origens.some((o) => (o?.tipo_origem === "embalado" || o?.embalado) && !(densidade > 0));
    const volumesMatch = Math.abs(volumeOrigens - volumeDestinos) === 0;
    const findOrigemDesbalanceada = () => origens.find((o) => {
        const volO = roundVolume(o.volume_retirado || 0);
        const volD = roundVolume(destinosAlinhados
            .filter((d) => d.origem_uid === o._uid)
            .reduce((s, d) => s + (d.volume_total || d.volume || 0), 0));
        return volO !== volD;
    });
    const origemDesbalanceadaAtual = findOrigemDesbalanceada();
    const resumoOrigemOk = origens.length > 0 &&
        destinos.length > 0 &&
        !origemDesbalanceadaAtual &&
        volumesMatch;
    const tankaExcedido = destinos.some((d) => {
        if (d.tipo_embalagem !== "Tankagem" || !d.tanka_id)
            return false;
        const tanka = filteredIsotanques.find((i) => i.id === d.tanka_id) ||
            isotanques.find((i) => i.id === d.tanka_id);
        if (!tanka)
            return false;
        const cap = roundVolume(tanka.capacidade || 26000);
        const saldo = tanka.saldo_atual != null
            ? roundVolume(tanka.saldo_atual)
            : computeTankaSaldo({
                isotanqueId: tanka.id,
                tankaCodigo: tanka.nome || tanka.tanka || tanka.codigo_itku || "",
                transbordos,
                excludeTransbordoId: editingIdForSaldo,
            });
        const disp = Math.max(0, cap - saldo);
        const totalDestinoTanka = destinos
            .filter((other) => other.tipo_embalagem === "Tankagem" &&
            (other.tanka_id === d.tanka_id ||
                (d.tanka_codigo && other.tanka_codigo === d.tanka_codigo)))
            .reduce((sum, other) => sum + roundVolume(other.volume || 0), 0);
        return roundVolume(totalDestinoTanka) > disp;
    });
    const allOrigemOptions = [
        ...filteredEntradas,
        ...tankasComSaldo,
        ...vasilhamesNoPatio,
        ...entradasEmbaladas,
    ];
    const saldoExcedido = origens.some((o) => {
        const lotes = (o.lotes_retirados || []).filter((l) => roundVolume(l.volume_retirado || 0) > 0);
        // Por lote: multi-lote OU tanka com lotes_retirados (inclusive 1 lote).
        if (lotes.length > 1 ||
            (o.tipo_origem === "tanka" && lotes.length >= 1)) {
            return lotes.some((l) => roundVolume(l.volume_retirado) > roundVolume(l.saldo_disponivel));
        }
        // Tanka single-lote sem lotes_retirados: usa lotes_disponiveis da origem/fonte.
        if (o.tipo_origem === "tanka") {
            const adjusted = adjustOptionsForOrigem(allOrigemOptions, o);
            const src = adjusted.find((opt) => opt.id === o.entrada_id);
            const lotesDisp = src?.lotes_disponiveis || o.lotes_disponiveis || [];
            const loteKey = String(o.lote || "").trim();
            const loteRow = lotesDisp.find((l) => String(l.lote || "").trim() === loteKey) ||
                (lotesDisp.length === 1 ? lotesDisp[0] : null);
            if (loteRow) {
                return (roundVolume(o.volume_retirado) >
                    roundVolume(loteRow.quantidade_l || loteRow.saldo_disponivel || 0));
            }
        }
        const adjusted = adjustOptionsForOrigem(allOrigemOptions, o);
        const src = adjusted.find((opt) => opt.id === o.entrada_id);
        if (!src) {
            if (o.tipo_origem === "entrada" && o.saldo_disponivel != null) {
                return roundVolume(o.volume_retirado) > roundVolume(o.saldo_disponivel);
            }
            return false;
        }
        // adjustOptionsForOrigem já devolve saldo_atual em litros
        return roundVolume(o.volume_retirado) > roundVolume(src.saldo_atual || 0);
    });
    const handleClienteChange = (label, item) => {
        setClienteNome(label);
        setClienteId(item?.id || "");
        setProdutoId("");
        setProdutoNome("");
        setProdutoCodigo("");
        setProdutoDisplay("");
        setDensidade(0);
        setOrigens([]);
        setDestinos([]);
        setCollapsedOrigens({});
        setCollapsedDestinos({});
    };
    const handleProdutoChange = (label, item) => {
        setProdutoDisplay(label);
        if (item) {
            setProdutoId(item.id);
            setProdutoNome(item.produto);
            setProdutoCodigo(item.codigo || "");
            // Densidade tabelada: cadastro do produto. Senão, aguarda dens da origem/entrada.
            setDensidade(item.densidade_tabelada ? parseDensidade(item.densidade) : 0);
        }
        else {
            setProdutoId("");
            setProdutoNome("");
            setProdutoCodigo("");
            setDensidade(0);
        }
        setOrigens([]);
        setDestinos([]);
        setCollapsedOrigens({});
        setCollapsedDestinos({});
    };
    const handleDensidadeFromOrigem = (densHint) => {
        const dens = parseDensidade(densHint);
        if (!(dens > 0))
            return;
        const produto = (produtos || []).find((p) => String(p.id) === String(produtoId));
        // Produto com dens tabelada não herda dens da entrada.
        if (produto?.densidade_tabelada)
            return;
        setDensidade(dens);
    };
    const toggleOperador = (op) => {
        setOperadores((prev) => prev.includes(op) ? prev.filter((o) => o !== op) : [...prev, op]);
    };
    const handleAddOrigem = () => {
        // Recolhe todas as origens existentes; a nova fica expandida (fora do map).
        setCollapsedOrigens(Object.fromEntries(origens.map((_, i) => [i, true])));
        setCollapsedDestinos(Object.fromEntries(destinos.map((_, i) => [i, true])));
        // Foco na operação: cabeçalho compacto (cliente + produto).
        setHeaderExpanded(false);
        setOperadoresOpen(false);
        const produtoEhEmbalado = entradas.some((e) => (e.embalado === true ||
            e.lotes?.[0]?.embalado === true ||
            e.lotes?.[0]?.tipo_recebimento === "embalado") &&
            (e.produto_id === produtoId || e.produto_nome === produtoNome) &&
            (e.saldo_atual || 0) > 0);
        setOrigens((prev) => [
            ...prev,
            {
                _uid: createClientUid(),
                tipo_origem: produtoEhEmbalado ? "embalado" : "",
                embalado: produtoEhEmbalado,
                entrada_id: "",
                entrada_codigo: "",
                lote: "",
                volume_retirado: 0,
                massa_retirada: 0,
                saldo_restante: 0,
            },
        ]);
    };
    const handleUpdateOrigem = (idx, data) => {
        const vol = roundVolume(data.volume_retirado);
        const massa = roundMass(vol * densidade);
        setOrigens((prev) => prev.map((o, i) => i === idx
            ? { ...data, _uid: o._uid || data._uid || createClientUid(), volume_retirado: vol, massa_retirada: massa }
            : o));
    };
    const handleRemoveOrigem = (idx) => {
        const removedUid = origens[idx]?._uid;
        const remainingDestinos = removedUid
            ? destinos.filter((d) => d.origem_uid !== removedUid)
            : destinos;
        const remainingCount = origens.length - 1;
        setOrigens((prev) => prev.filter((_, i) => i !== idx));
        setDestinos(remainingDestinos);
        setCollapsedDestinos(Object.fromEntries(remainingDestinos.map((_, i) => [i, true])));
        setCollapsedOrigens((prev) => {
            const next = {};
            Object.keys(prev).forEach((key) => {
                const i = Number(key);
                if (i < idx)
                    next[i] = prev[i];
                else if (i > idx)
                    next[i - 1] = prev[i];
            });
            return next;
        });
        if (remainingCount <= 0)
            setHeaderExpanded(true);
    };
    const toggleOrigemCollapse = (idx) => {
        setCollapsedOrigens((prev) => {
            const isCollapsed = !!prev[idx];
            if (isCollapsed) {
                // Expande esta e recolhe as demais (apenas uma origem aberta).
                return Object.fromEntries(origens.map((_, i) => [i, i !== idx]));
            }
            return { ...prev, [idx]: true };
        });
    };
    const handleAddDestino = (origemUid) => {
        const origemIdx = origens.findIndex((o) => o._uid === origemUid);
        if (origemIdx >= 0) {
            setCollapsedOrigens(Object.fromEntries(origens.map((_, i) => [i, i !== origemIdx])));
        }
        // Recolhe destinos existentes; o novo fica expandido.
        setCollapsedDestinos(Object.fromEntries(destinos.map((_, i) => [i, true])));
        setDestinos((prev) => [
            ...prev,
            {
                tipo_embalagem: "",
                volume_total: 0,
                origem_uid: origemUid,
            },
        ]);
    };
    const handleUpdateDestino = (idx, data) => {
        setDestinos((prev) => prev.map((d, i) => i === idx
            ? { ...data, origem_uid: data.origem_uid || d.origem_uid }
            : d));
    };
    const handleRemoveDestino = (idx) => {
        setDestinos((prev) => prev.filter((_, i) => i !== idx));
        setCollapsedDestinos((prev) => {
            const next = {};
            Object.keys(prev).forEach((key) => {
                const i = Number(key);
                if (i < idx)
                    next[i] = prev[i];
                else if (i > idx)
                    next[i - 1] = prev[i];
            });
            return next;
        });
    };
    const toggleDestinoCollapse = (idx) => {
        const origemUid = destinos[idx]?.origem_uid;
        setCollapsedDestinos((prev) => {
            const isCollapsed = !!prev[idx];
            if (isCollapsed) {
                // Expande este e recolhe os demais da mesma origem.
                const next = { ...prev };
                destinos.forEach((d, i) => {
                    if (!origemUid || d.origem_uid === origemUid) {
                        next[i] = i !== idx;
                    }
                });
                return next;
            }
            return { ...prev, [idx]: true };
        });
    };
    const buildPayload = () => {
        // Formulário em L; só embalado em kg/lb persiste volume_retirado na UOM de massa.
        // Granel (kg ou L na entrada) e embalado em L já estão em litros no form.
        const origensNorm = origens.map((o) => {
            const embalado = o.tipo_origem === "embalado" || Boolean(o.embalado);
            const um = o.unidade_medida || (embalado ? "kg" : "L");
            const origemEmbaladoMassa = isOrigemEmbaladoMassa({
                ...o,
                embalado,
                unidade_medida: um,
            });
            // saldo_atual (kg do IBC) tem prioridade sobre massa já convertida.
            const massaPreferida = Number(o.saldo_atual) || Number(o.massa_retirada) || 0;
            const toPersist = (qtyL) => origemEmbaladoMassa && densidade > 0
                ? embaladoLitrosToMassa(qtyL, um, densidade, massaPreferida)
                : roundVolume(qtyL);
            const lotesRet = (o.lotes_retirados || []).map((l) => ({
                lote: l.lote || "",
                saldo_disponivel: toPersist(l.saldo_disponivel || 0),
                volume_retirado: toPersist(l.volume_retirado || 0),
            }));
            let lotesComVolume = lotesRet.filter((l) => l.volume_retirado > 0);
            // Tanka com 1 lote: sempre persiste lotes_retirados (evita rótulo livre).
            if (o.tipo_origem === "tanka" &&
                lotesComVolume.length === 0 &&
                roundVolume(o.volume_retirado) > 0) {
                const loteLabel = o.lote ||
                    (o.lotes_disponiveis || [])[0]?.lote ||
                    "";
                const saldoLote = (o.lotes_disponiveis || []).find((l) => String(l.lote || "") === String(loteLabel))?.quantidade_l ?? o.saldo_disponivel;
                lotesComVolume = [
                    {
                        lote: loteLabel,
                        saldo_disponivel: toPersist(saldoLote || 0),
                        volume_retirado: toPersist(o.volume_retirado),
                    },
                ];
            }
            const persistLotes = lotesComVolume.length > 1 ||
                (o.tipo_origem === "tanka" && lotesComVolume.length >= 1);
            const volumeFormL = (o.lotes_retirados || []).filter((l) => roundVolume(l.volume_retirado || 0) > 0)
                .length > 0
                ? roundVolume((o.lotes_retirados || []).reduce((s, l) => s + (Number(l.volume_retirado) || 0), 0))
                : roundVolume(o.volume_retirado);
            const volumePersistido = toPersist(volumeFormL);
            const massaKg = origemEmbaladoMassa
                ? normalizeUnidadeEntrada(um) === "lb"
                    ? roundMass(volumePersistido * 0.453592)
                    : roundMass(volumePersistido)
                : resolveMassaOperacionalKg({
                    volumeL: volumeFormL,
                    densidade,
                    massaInformada: o.massa_retirada,
                });
            const firstLote = lotesComVolume[0]?.lote || o.lote || "";
            return {
                ...o,
                lote: firstLote,
                volume_retirado: volumePersistido,
                massa_retirada: massaKg,
                unidade_medida: um,
                embalado: o.tipo_origem === "embalado" || Boolean(o.embalado),
                saldo_disponivel: toPersist(o.saldo_disponivel),
                saldo_restante: toPersist(Math.max(0, roundVolume(o.saldo_disponivel) - volumeFormL)),
                ...(persistLotes
                    ? {
                        lotes_retirados: lotesComVolume,
                        lotes_disponiveis: (o.lotes_disponiveis || []).map((l) => ({
                            lote: l.lote || "",
                            quantidade_l: toPersist(l.quantidade_l || 0),
                        })),
                    }
                    : { lotes_retirados: undefined, lotes_disponiveis: undefined }),
            };
        });
        const destinosOrdered = [
            ...origens.flatMap((o) => destinosAlinhados.filter((d) => d.origem_uid && d.origem_uid === o._uid)),
            ...destinosAlinhados.filter((d) => !d.origem_uid || !origens.some((o) => o._uid === d.origem_uid)),
        ];
        const origemPorUid = new Map(origensNorm.map((o) => [o._uid, o]));
        const destinosNorm = destinosOrdered.map((d) => {
            const origem = origemPorUid.get(d.origem_uid);
            const origemEmbalado = origem?.tipo_origem === "embalado" || Boolean(origem?.embalado);
            const um = origem?.unidade_medida || (origemEmbalado ? "kg" : "L");
            const origemEmbaladoMassa = isOrigemEmbaladoMassa({
                ...origem,
                embalado: origemEmbalado,
                unidade_medida: um,
            });
            const massaPreferida = Number(origem?.saldo_atual) || Number(origem?.massa_retirada) || 0;
            const toPersist = (qtyL) => origemEmbaladoMassa && densidade > 0
                ? embaladoLitrosToMassa(qtyL, um, densidade, massaPreferida)
                : roundVolume(qtyL);
            const volumeFormL = roundVolume(d.volume_total || d.volume || 0);
            const volumePorFormL = roundVolume(d.volume_por_embalagem || 0);
            const volume_total = toPersist(volumeFormL);
            const volume_por_embalagem = toPersist(volumePorFormL);
            const quantidade_embalagens = isDestinoEstoqueEmbalado(d.tipo_embalagem)
                ? qtdEmbalagensFromVolume(volumeFormL, volumePorFormL)
                : roundVolume(d.quantidade_embalagens || 0);
            const massaDestino = d.peso_liquido ||
                (densidade > 0
                    ? roundMass(volumeFormL * densidade)
                    : origemEmbaladoMassa
                        ? roundMass(volume_total)
                        : 0);
            return {
                ...d,
                volume: volume_total,
                volume_total,
                volume_por_embalagem,
                quantidade_embalagens,
                tara: roundMass(d.tara || 0),
                peso_liquido: roundMass(massaDestino),
                peso_bruto: roundMass((d.tara || 0) + roundMass(massaDestino)),
            };
        });
        const volumeTotalPersistido = roundVolume(origensNorm.reduce((s, o) => s + (Number(o.volume_retirado) || 0), 0));
        return {
            id: resolvedEditIdRef.current || editingTransbordo?.id || null,
            data,
            cliente_id: clienteId || null,
            cliente_nome: clienteNome,
            produto_id: produtoId || null,
            produto_nome: produtoNome,
            produto_codigo: produtoCodigo,
            densidade: String(densidade),
            volume_total: volumeTotalPersistido,
            massa_total: massaTotal,
            operadores: fixedOperador?.nome
                ? [String(fixedOperador.nome)]
                : operadores,
            hr_inicia: hrInicia.trim(),
            hr_final: hrFinal.trim(),
            ...(fixedOperador?.id
                ? { operador_usuario_id: String(fixedOperador.id) }
                : {}),
            observacoes,
            origens: origensNorm,
            destinos: destinosNorm,
        };
    };
    const buildConfirmMessage = (destinosNorm) => {
        const fracionados = destinosNorm.filter((d) => d.fracionado);
        if (fracionados.length === 0) {
            return "Para esta operação nenhuma embalagem ficou fracionada, confirma essa informação?";
        }
        return fracionados
            .map((d) => {
            const item = destinoItemLabel(d);
            const origem = origens.find((o) => o._uid === d.origem_uid);
            const origemEmbaladoMassa = isOrigemEmbaladoMassa(origem);
            // Payload de embalado massa já está em kg; demais em L.
            let vol = roundVolume(d.volume_total || d.volume || 0);
            if (d.tipo_embalagem === "Vasilhame" &&
                d.vasilhame_existente_id &&
                !origemEmbaladoMassa) {
                const existente = vasilhames.find((v) => v.id === d.vasilhame_existente_id);
                if (existente?.fracionado) {
                    vol = roundVolume((existente.volume || 0) + vol);
                }
            }
            if (origemEmbaladoMassa) {
                const massa = roundMass(d.peso_liquido || vol);
                const volL = densidade > 0 ? roundVolume(litrosFromMassaKg(massa, densidade)) : 0;
                return volL > 0
                    ? `Após confirmação o item ${item} ficará fracionado com ${formatVolume(volL)} L e ${formatMass(massa)} kg.`
                    : `Após confirmação o item ${item} ficará fracionado com ${formatMass(massa)} kg.`;
            }
            const massa = roundMass(densidade > 0 ? vol * densidade : destinoMassaKg(d, densidade));
            return `Após confirmação o item ${item} ficará fracionado com ${formatVolume(vol)} L e ${formatMass(massa)} kg.`;
        })
            .join("\n");
    };
    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!clienteNome) {
            setError("Cliente é obrigatório.");
            return;
        }
        if (!produtoId && !produtoNome) {
            setError("Produto é obrigatório.");
            return;
        }
        if (embaladoSemDensidade) {
            setError("Produto embalado sem densidade cadastrada. Cadastre a densidade do produto para converter litros e registrar o transbordo.");
            return;
        }
        if (operadores.length === 0 && !fixedOperador?.nome) {
            setError("Selecione ao menos um operador.");
            return;
        }
        if (!isValidTimeHHMM(hrInicia) || !isValidTimeHHMM(hrFinal)) {
            setError("Informe o horário inicial e o horário final da operação no formato HH:MM.");
            return;
        }
        if (origens.length === 0) {
            setError("Adicione ao menos uma origem.");
            return;
        }
        if (origens.some((o) => !o.tipo_origem)) {
            setError("Todas as origens devem ter um tipo selecionado.");
            return;
        }
        if (origens.some((o) => !o.entrada_id)) {
            setError("Todas as origens devem ter uma origem selecionada.");
            return;
        }
        if (origens.some((o) => {
            if (o.bloqueado && (o.volume_retirado || 0) > 0)
                return true;
            return (o.lotes_retirados || []).some((l) => l.bloqueado && roundVolume(l.volume_retirado || 0) > 0);
        })) {
            setError("Este lote está bloqueado e não pode ser utilizado em uma operação de transbordo.");
            return;
        }
        if (origens.some((o) => !o.volume_retirado || o.volume_retirado <= 0)) {
            setError("Todas as origens devem ter um volume retirado maior que zero.");
            return;
        }
        if (origens.some((o) => {
            const lotes = o.lotes_retirados || [];
            return (lotes.length > 1 &&
                lotes.every((l) => roundVolume(l.volume_retirado || 0) <= 0));
        })) {
            setError("Informe o volume retirado em ao menos um lote da origem.");
            return;
        }
        if (saldoExcedido) {
            setError("Uma ou mais origens têm volume superior ao saldo disponível (total ou por lote).");
            return;
        }
        if (destinos.length === 0) {
            setError("Adicione ao menos um destino.");
            return;
        }
        if (destinos.some((d) => !d.tipo_embalagem)) {
            setError("Todos os destinos devem ter um tipo de destino selecionado.");
            return;
        }
        if (destinos.some((d) => d.tipo_embalagem === "Vasilhame" && !(Number(d.tara) > 0))) {
            setError("Informe a tara (kg) em todos os destinos Vasilhame.");
            return;
        }
        if (destinos.some((d) => destinoLancaTanqueDuplicado(d, vasilhames, {
            excludeTransbordoId: editingIdForSaldo,
            excludeTransbordoCodigo: editingCodigoTransbordo,
        }))) {
            setError(VASILHAME_EM_ESTOQUE_MSG);
            return;
        }
        if (destinos.some((d) => isDestinoEstoqueEmbalado(d.tipo_embalagem) &&
            (!(roundVolume(d.volume_total || d.volume || 0) > 0 &&
                roundVolume(d.volume_por_embalagem || 0) > 0)))) {
            setError("Informe volume total e volume por embalagem nos destinos IBC/Bombona/Tambor.");
            return;
        }
        if (tankaExcedido) {
            setError("Um ou mais destinos excedem o volume disponível do tanka.");
            return;
        }
        // Cada origem: quantidade retirada = destinada (mesmo critério do Resumo da origem).
        const origemDesbalanceada = findOrigemDesbalanceada();
        if (origemDesbalanceada) {
            const label = origemDesbalanceada.entrada_codigo ||
                `Origem ${origens.indexOf(origemDesbalanceada) + 1}`;
            setError(`Não é possível registrar: no resumo da origem "${label}", a quantidade retirada deve coincidir com a destinada.`);
            return;
        }
        if (!volumesMatch) {
            setError("Não é possível registrar: a quantidade total retirada nas origens deve ser igual à destinada.");
            return;
        }
        setError("");
        const payload = buildPayload();
        setPendingPayload(payload);
        setConfirmMessage(buildConfirmMessage(payload.destinos));
        setConfirmOpen(true);
    };
    const handleConfirmSave = async () => {
        if (!pendingPayload)
            return;
        setConfirmOpen(false);
        setSaving(true);
        setError("");
        try {
            const epIds = [];
            for (const o of pendingPayload.origens || []) {
                if (o.estoque_produtos_id)
                    epIds.push(o.estoque_produtos_id);
                // Entrada/embalado: resolve pelo id do estoque selecionado
                if ((o.tipo_origem === "entrada" || o.tipo_origem === "embalado") &&
                    o.entrada_id) {
                    const match = (entradas || []).find((e) => String(e.id) === String(o.entrada_id));
                    if (match?.estoque_produtos_id)
                        epIds.push(match.estoque_produtos_id);
                }
                for (const l of o.lotes_retirados || []) {
                    if (roundVolume(l.volume_retirado || 0) <= 0)
                        continue;
                    if (l.estoque_produtos_id) {
                        epIds.push(l.estoque_produtos_id);
                        continue;
                    }
                    const block = resolveLoteBloqueio(l.lote, produtoCodigo);
                    if (block?.estoque_produtos_id)
                        epIds.push(block.estoque_produtos_id);
                }
            }
            await assertLotesDisponiveis(epIds);
            await assertOrigensNaoBloqueadas(pendingPayload?.origens || []);
            await onSave(pendingPayload);
        }
        catch (err) {
            setError(err?.message ||
                "Este lote está bloqueado e não pode ser utilizado em uma operação de transbordo.");
        }
        finally {
            setSaving(false);
            setPendingPayload(null);
        }
    };
    const headerLocked = readOnly || lockHeader;
    const lockOrigens = destinosOnly && !!prefillEntrada;
    const lockOrigemTipo = destinosOnly || !!prefillOrigemTipo;
    const title = destinosOnly
        ? "Informar destinos"
        : readOnly
            ? "Visualizar Transbordo"
            : editingTransbordo || isEditingResolved
                ? "Editar Transbordo"
                : "Novo Transbordo";
    return (_jsxs(_Fragment, { children: [_jsx(Dialog, { open: open, onOpenChange: (v) => !v && onClose(), children: _jsxs(DialogContent, { className: "max-w-5xl max-h-[92vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: title }) }), _jsxs("form", { onSubmit: handleSubmit, className: "space-y-8", children: [(error || externalError) && (_jsxs("div", { className: "flex items-center gap-2 px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm", children: [_jsx(AlertCircle, { className: "w-4 h-4 flex-shrink-0" }), error || externalError] })), _jsxs("section", { className: `rounded-lg border transition-all ${origens.length > 0 && !headerExpanded
                                        ? "border-border/70 bg-muted/20 px-3 py-2.5 space-y-0"
                                        : "border-transparent space-y-4"}`, children: [origens.length > 0 && (_jsxs("div", { className: "flex items-center justify-between gap-2 mb-2", children: [_jsx("p", { className: "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground", children: headerExpanded ? "Dados da operação" : "Operação" }), _jsxs("button", { type: "button", onClick: () => setHeaderExpanded((v) => !v), className: "inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors px-1.5 py-1 rounded-md hover:bg-muted/60", "aria-expanded": headerExpanded, "aria-label": headerExpanded
                                                        ? "Recolher dados da operação"
                                                        : "Expandir dados da operação", children: [headerExpanded ? "Recolher" : "Mais detalhes", _jsx(ChevronDown, { className: `w-3.5 h-3.5 transition-transform ${headerExpanded ? "rotate-180" : ""}` })] })] })), _jsxs("div", { className: `grid grid-cols-1 sm:grid-cols-2 gap-3 ${origens.length > 0 && !headerExpanded
                                                ? ""
                                                : "lg:grid-cols-12 gap-4"}`, children: [(origens.length === 0 || headerExpanded) && (_jsxs("div", { className: "space-y-1.5 lg:col-span-2", children: [_jsx(Label, { children: "Data *" }), _jsx(Input, { type: "date", value: data, onChange: (e) => setData(e.target.value), disabled: headerLocked, className: INPUT_EDITABLE })] })), _jsxs("div", { className: `space-y-1.5 ${origens.length > 0 && !headerExpanded
                                                        ? ""
                                                        : "lg:col-span-4"}`, children: [_jsx(Label, { children: "Cliente *" }), _jsx(SearchableSelect, { value: clienteNome, onChange: handleClienteChange, options: clientesComProdutos, getOptionLabel: (c) => c.nome, getOptionValue: (c) => c.id, placeholder: "Selecione um cliente", disabled: headerLocked, inputClassName: INPUT_EDITABLE })] }), _jsxs("div", { className: `space-y-1.5 ${origens.length > 0 && !headerExpanded
                                                        ? "sm:col-span-1"
                                                        : "sm:col-span-2 lg:col-span-6"}`, children: [_jsx(Label, { children: "Produto *" }), _jsx(SearchableSelect, { value: produtoDisplay, onChange: handleProdutoChange, options: produtosComSaldo, getOptionLabel: (p) => `${p.codigo || ""} - ${p.produto}`, getOptionValue: (p) => p.id, placeholder: clienteNome
                                                                ? "Selecione um produto"
                                                                : "Selecione um cliente primeiro", disabled: headerLocked || !clienteNome, inputClassName: INPUT_EDITABLE })] })] })] }), _jsxs("section", { className: `space-y-3 ${origens.length > 0 ? "pt-1" : ""}`, children: [_jsxs("div", { className: "flex items-center justify-between gap-3 border-b border-border pb-2", children: [_jsx("h3", { className: `font-semibold text-primary ${origens.length > 0 ? "text-base" : "text-sm"}`, children: destinosOnly ? "Destinos" : "Origens e Destinos" }), !readOnly && !destinosOnly && (_jsxs(Button, { type: "button", variant: "outline", size: "sm", onClick: handleAddOrigem, disabled: !produtoId && !produtoNome, children: [_jsx(Plus, { className: "w-4 h-4 mr-1" }), "Adicionar Origem"] }))] }), _jsx("div", { className: "space-y-3", children: origens.length === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground text-center py-4 border border-dashed border-border rounded-lg", children: "Nenhuma origem adicionada." })) : (origens.map((origem, idx) => {
                                                const destinosDaOrigem = destinos
                                                    .map((d, globalIdx) => ({ d, globalIdx }))
                                                    .filter(({ d }) => d.origem_uid === origem._uid);
                                                const volumeDestinadoOrigem = roundVolume(destinosDaOrigem.reduce((s, { globalIdx }) => s + (destinosAlinhados[globalIdx].volume_total || destinosAlinhados[globalIdx].volume || 0), 0));
                                                return (_jsx(OrigemCard, { index: idx, origem: origem, entradaOptions: adjustOptionsForOrigem(filteredEntradas, origem), tankaOptions: adjustOptionsForOrigem(tankasOperacionais, origem, { keepZeroSaldo: true }), vasilhameOptions: adjustOptionsForOrigem(vasilhamesNoPatio, origem), embaladoOptions: adjustOptionsForOrigem(entradasEmbaladas, origem), densidade: densidade, onChange: (data) => handleUpdateOrigem(idx, data), onDensidadeResolved: handleDensidadeFromOrigem, onRemove: () => handleRemoveOrigem(idx), readOnly: readOnly, lockOrigem: lockOrigens, lockOrigemTipo: lockOrigemTipo, collapsed: !!collapsedOrigens[idx], onToggleCollapse: () => toggleOrigemCollapse(idx), volumeDestinado: volumeDestinadoOrigem, destinosCount: destinosDaOrigem.length, onAddDestino: () => handleAddDestino(origem._uid), children: destinosDaOrigem.map(({ d, globalIdx }, localIdx) => {
                                                        return (_jsx(DestinoCard, { index: localIdx, destino: d, isotanques: tankasOperacionais, vasilhames: vasilhames, produtoId: produtoId, produtoNome: produtoNome, produtoCodigo: produtoCodigo, clienteId: clienteId, clienteNome: clienteNome, densidade: densidade, preserveEntryMass: false, unidadeEntrada: "L", exigeDensidade: origem.tipo_origem === "embalado" ||
                                                                Boolean(origem.embalado), onChange: (data) => handleUpdateDestino(globalIdx, data), onRemove: () => handleRemoveDestino(globalIdx), readOnly: readOnly, collapsed: !!collapsedDestinos[globalIdx], onToggleCollapse: () => toggleDestinoCollapse(globalIdx), excludeTransbordoId: editingIdForSaldo, excludeTransbordoCodigo: editingCodigoTransbordo, todosDestinos: destinos, validacoesPendentes: validacoesPendentes }, `${d.origem_uid || "d"}-${globalIdx}`));
                                                    }) }, origem._uid || idx));
                                            })) })] }), _jsxs("section", { className: "space-y-4 pt-1", children: [_jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-12 gap-4", children: [_jsx("div", { className: "space-y-1.5 sm:col-span-5", children: fixedOperador?.nome ? (_jsxs(_Fragment, { children: [_jsx(Label, { children: "Operador" }), _jsx("div", { className: "px-3 py-2 rounded-md border border-border bg-muted/40 text-sm text-foreground", children: fixedOperador.nome })] })) : (_jsxs(_Fragment, { children: [_jsx(Label, { children: "Operadores *" }), _jsxs("div", { className: "relative", ref: operadoresRef, children: [_jsxs("button", { type: "button", onClick: () => !readOnly && setOperadoresOpen(!operadoresOpen), disabled: readOnly, className: "w-full flex items-center justify-between px-3 py-2 rounded-md border border-border bg-card text-sm hover:border-slate-400 transition-colors disabled:bg-muted/40 disabled:cursor-not-allowed", children: [_jsx("span", { className: operadores.length
                                                                                    ? "text-foreground"
                                                                                    : "text-muted-foreground", children: operadores.length
                                                                                    ? `${operadores.length} operador(es) selecionado(s)`
                                                                                    : "Selecionar operadores" }), _jsx(ChevronDown, { className: `w-4 h-4 text-muted-foreground transition-transform ${operadoresOpen ? "rotate-180" : ""}` })] }), operadoresOpen && !readOnly && (_jsx("div", { className: "absolute z-50 mt-1 w-full bg-card rounded-md border border-border shadow-lg overflow-hidden", children: _jsx("div", { className: "max-h-48 overflow-y-auto", children: operadoresOpcoes.length === 0 ? (_jsx("p", { className: "px-3 py-3 text-sm text-muted-foreground", children: "Nenhum operador cadastrado. Cadastre em Painel \u2192 Configura\u00E7\u00F5es \u2192 Operadores." })) : (operadoresOpcoes.map((op) => (_jsxs("label", { className: "flex items-center gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-muted/40", children: [_jsx("input", { type: "checkbox", checked: operadores.includes(op), onChange: () => toggleOperador(op), className: "w-4 h-4 rounded border-border" }), _jsx("span", { className: "text-foreground/80", children: op })] }, op)))) }) }))] }), operadores.length > 0 && (_jsx("div", { className: "flex flex-wrap gap-1.5 mt-2", children: operadores.map((op) => (_jsxs("span", { className: "inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-xs font-medium", children: [op, !readOnly && (_jsx("button", { type: "button", onClick: () => toggleOperador(op), className: "hover:text-blue-900", children: _jsx(X, { className: "w-3 h-3" }) }))] }, op))) }))] })) }), _jsxs("div", { className: "space-y-1.5 sm:col-span-2", children: [_jsx(Label, { htmlFor: "transbordo-hr-inicia", children: "Hor\u00E1rio inicial *" }), _jsx(Input, { id: "transbordo-hr-inicia", type: "text", inputMode: "numeric", maxLength: 5, placeholder: "HH:MM", required: true, disabled: readOnly, value: hrInicia, onChange: (e) => setHrInicia(formatTimeHHMMInput(e.target.value)), className: `${INPUT_EDITABLE} tabular-nums` })] }), _jsxs("div", { className: "space-y-1.5 sm:col-span-2", children: [_jsx(Label, { htmlFor: "transbordo-hr-final", children: "Hor\u00E1rio final *" }), _jsx(Input, { id: "transbordo-hr-final", type: "text", inputMode: "numeric", maxLength: 5, placeholder: "HH:MM", required: true, disabled: readOnly, value: hrFinal, onChange: (e) => setHrFinal(formatTimeHHMMInput(e.target.value)), className: `${INPUT_EDITABLE} tabular-nums` })] }), _jsxs("div", { className: "space-y-1.5 sm:col-span-3", children: [_jsx(Label, { children: "Tempo da opera\u00E7\u00E3o" }), _jsx("div", { className: "flex h-10 items-center rounded-md border border-border bg-muted/40 px-3 text-sm font-semibold tabular-nums text-foreground", children: (() => {
                                                                const dur = computeOperationDuration(hrInicia, hrFinal);
                                                                return dur.valid ? dur.label : "—";
                                                            })() })] })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Observa\u00E7\u00F5es" }), _jsx(Input, { value: observacoes, onChange: (e) => setObservacoes(e.target.value), placeholder: "Observa\u00E7\u00F5es...", disabled: readOnly, className: INPUT_EDITABLE })] })] }), !readOnly && (_jsxs(DialogFooter, { className: "flex-col sm:flex-row sm:items-center gap-2 sm:gap-3", children: [embaladoSemDensidade ? (_jsx("p", { className: "text-xs text-amber-700 sm:mr-auto order-last sm:order-first", children: "Cadastre a densidade do produto embalado para informar quantidade em L e salvar." })) : (!resumoOrigemOk &&
                                            origens.length > 0 && (_jsx("p", { className: "text-xs text-amber-700 sm:mr-auto order-last sm:order-first", children: "Ajuste o resumo da origem: quantidade retirada e destinada devem coincidir." }))), _jsx(Button, { type: "button", variant: "ghost", onClick: onClose, children: fixedOperador?.nome ? "Voltar" : "Cancelar" }), _jsx(Button, { type: "submit", className: "bg-primary hover:bg-primary/90", disabled: saving || !resumoOrigemOk || embaladoSemDensidade, title: embaladoSemDensidade
                                                ? "Cadastre a densidade do produto embalado para salvar"
                                                : !resumoOrigemOk
                                                    ? "Quantidade retirada e destinada devem coincidir no resumo da origem"
                                                    : undefined, children: saving
                                                ? "Salvando..."
                                                : editingTransbordo
                                                    ? "Salvar Alterações"
                                                    : "Registrar Transbordo" })] }))] })] }) }), _jsx(AlertDialog, { open: confirmOpen, onOpenChange: (v) => {
                    if (!v) {
                        setConfirmOpen(false);
                        setPendingPayload(null);
                    }
                }, children: _jsxs(AlertDialogContent, { children: [_jsxs(AlertDialogHeader, { children: [_jsx(AlertDialogTitle, { children: "Confirmar transbordo" }), _jsx(AlertDialogDescription, { className: "text-foreground/80 whitespace-pre-wrap", children: confirmMessage })] }), _jsxs(AlertDialogFooter, { children: [_jsx(AlertDialogCancel, { disabled: saving, children: "Cancelar" }), _jsx(AlertDialogAction, { onClick: (e) => {
                                        e.preventDefault();
                                        handleConfirmSave();
                                    }, disabled: saving, className: "bg-primary hover:bg-primary/90", children: saving ? "Salvando..." : "Confirmar" })] })] }) })] }));
}
