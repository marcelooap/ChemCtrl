import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { Input } from "@shared/components/ui/input";
import { Label } from "@shared/components/ui/label";
import { Switch } from "@shared/components/ui/switch";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import LoteBlock, { emptyLote } from "@transbordo/components/entrada/LoteBlock";
import NumberInputBr from "@transbordo/components/NumberInputBr";
import { AlertCircle, ArrowRight, CheckCircle, Loader2, Plus } from "lucide-react";
import { formatMass, formatNum } from "@transbordo/lib/format";
import { loteToKg, applyPesoLiquidoForaMargem, getLoteQuantidadeDeclarada, getQuantidadeNotaFiscal, } from "@transbordo/lib/conversao";
import { resolveTipoRecebimento } from "@transbordo/lib/tipoRecebimento";
import { asLoteList } from "@transbordo/lib/lotesList";
import { hasProdutoInformado } from "@transbordo/lib/entradaForm";
import { entities } from "@transbordo/services/entities";
import { findLinkedTransbordo, findAllLinkedTransbordos, } from "@transbordo/lib/findLinkedTransbordo";
import { useSubmitGuard } from "@/shared/hooks/useSubmitGuard";
function mapLoteFromEntrada(l, entrada = {}) {
    const embalado = l.embalado != null ? l.embalado : entrada.embalado || false;
    const tipo = resolveTipoRecebimento({
        ...l,
        embalado,
        tipo_recebimento: l.tipo_recebimento || entrada.tipo_recebimento,
    });
    const nfQtd = getQuantidadeNotaFiscal(l, entrada, {
        lotesCount: Array.isArray(entrada.lotes) ? entrada.lotes.length : 1,
    });
    const quantidadeNf = nfQtd != null && nfQtd !== "" ? String(nfQtd) : l.quantidade != null ? String(l.quantidade) : "";
    return {
        estoque_ref_id: l.estoque_ref_id || null,
        produto_id: l.produto_id || entrada.produto_id || "",
        produto_nome: l.produto_nome || entrada.produto_nome || "",
        produto_codigo: l.produto_codigo || entrada.produto_codigo || "",
        nota_fiscal: l.nota_fiscal || "",
        lote: l.lote || "",
        densidade: l.densidade || "",
        quantidade: quantidadeNf,
        quantidade_nf: quantidadeNf,
        unidade_medida: l.unidade_medida || "",
        data_fabricacao: l.data_fabricacao || "",
        data_validade: l.validade_indeterminada ? "" : l.data_validade || "",
        validade_indeterminada: !!l.validade_indeterminada,
        preco_unitario: l.preco_unitario != null
            ? String(l.preco_unitario)
            : entrada.preco_unitario != null
                ? String(entrada.preco_unitario)
                : "",
        tipo_recebimento: tipo,
        embalado: tipo === "embalado",
        tipo_embalagem: l.tipo_embalagem || entrada.tipo_embalagem || "",
        peso_liquido: l.peso_liquido != null
            ? String(l.peso_liquido)
            : entrada.peso_liquido != null
                ? String(entrada.peso_liquido)
                : "",
        quantidade_embalagens: l.quantidade_embalagens != null
            ? String(l.quantidade_embalagens)
            : entrada.quantidade_embalagens != null
                ? String(entrada.quantidade_embalagens)
                : "",
        local_armazenagem: l.local_armazenagem || entrada.local_armazenagem || "",
        qtd_paletes: l.qtd_paletes != null
            ? String(l.qtd_paletes)
            : entrada.qtd_paletes != null
                ? String(entrada.qtd_paletes)
                : "",
        placa: l.placa || "",
        barril: l.barril || "",
        volume: l.volume != null && l.volume !== "" ? String(l.volume) : "",
        tara: l.tara != null && l.tara !== "" ? String(l.tara) : "",
        lacres: l.lacres || "",
        eslinga: l.eslinga || "",
        gps: l.gps || "",
        menor_teste: l.menor_teste || "",
        fracionado: l.fracionado || false,
        vasilhame_existente_id: l.vasilhame_existente_id || null,
        vasilhame_id: l.vasilhame_id || null,
        peso_bruto: l.peso_bruto != null && l.peso_bruto !== "" ? String(l.peso_bruto) : "",
    };
}
const INPUT_EDITABLE = "bg-card";
const todayISO = () => {
    const d = new Date();
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
};
function resolveEntradaData(entrada) {
    if (!entrada)
        return todayISO();
    if (entrada.data)
        return String(entrada.data).slice(0, 10);
    const raw = entrada.created_at || entrada.created_date;
    if (!raw)
        return todayISO();
    return String(raw).slice(0, 10);
}
export default function EntradaModal({ open, onClose, onSave, editingEntrada, readOnly, clientes, produtos, transbordos: transbordosProp = [], estoque: estoqueProp = [], hideIrParaTransbordo = false, hidePesagemGranel = false, hideTipoSelect = false, hideProduto = false, lockTipo = false, allowedTipos = null, submitLabel = null, }) {
    const [dataEntrada, setDataEntrada] = useState(todayISO);
    const [clienteId, setClienteId] = useState("");
    const [clienteNome, setClienteNome] = useState("");
    const [lotes, setLotes] = useState([emptyLote()]);
    const [statusWms, setStatusWms] = useState(false);
    const [granelPesagem, setGranelPesagem] = useState(false);
    const [granelTicket, setGranelTicket] = useState("");
    const [granelPesoBruto, setGranelPesoBruto] = useState("");
    const [granelPesoLiquido, setGranelPesoLiquido] = useState("");
    const [error, setError] = useState("");
    const [collapsedLotes, setCollapsedLotes] = useState({});
    const [vasilhames, setVasilhames] = useState([]);
    const { busy: submitBusy, run: runSubmit } = useSubmitGuard();
    const [activeAction, setActiveAction] = useState(null);
    const navigate = useNavigate();
    useEffect(() => {
        if (!open)
            return;
        let cancelled = false;
        entities.vasilhames
            .list()
            .then((list) => {
            if (!cancelled)
                setVasilhames(list || []);
        })
            .catch(() => {
            if (!cancelled)
                setVasilhames([]);
        });
        return () => {
            cancelled = true;
        };
    }, [open]);
    useEffect(() => {
        if (!open)
            return;
        if (editingEntrada) {
            setDataEntrada(resolveEntradaData(editingEntrada));
            setClienteId(editingEntrada.cliente_id || "");
            setClienteNome(editingEntrada.cliente_nome || "");
            const lotesFonte = asLoteList(editingEntrada.lotes);
            const lotesCarregados = lotesFonte.length > 0
                ? lotesFonte.map((l) => mapLoteFromEntrada(l, editingEntrada))
                : [
                    mapLoteFromEntrada({
                        produto_id: editingEntrada.produto_id || "",
                        produto_nome: editingEntrada.produto_nome || "",
                        produto_codigo: editingEntrada.produto_codigo || "",
                        nota_fiscal: editingEntrada.nota_fiscal || "",
                        lote: editingEntrada.lote || "",
                        densidade: editingEntrada.densidade || "",
                        quantidade: editingEntrada.quantidade,
                        unidade_medida: editingEntrada.unidade_medida || "",
                        data_fabricacao: editingEntrada.data_fabricacao || "",
                        data_validade: editingEntrada.data_validade || "",
                        validade_indeterminada: !!editingEntrada.validade_indeterminada,
                        preco_unitario: editingEntrada.preco_unitario,
                        embalado: editingEntrada.embalado || false,
                        tipo_recebimento: editingEntrada.tipo_recebimento,
                        tipo_embalagem: editingEntrada.tipo_embalagem,
                        peso_liquido: editingEntrada.peso_liquido,
                        quantidade_embalagens: editingEntrada.quantidade_embalagens,
                        local_armazenagem: editingEntrada.local_armazenagem,
                        qtd_paletes: editingEntrada.qtd_paletes,
                        placa: editingEntrada.placa,
                        barril: editingEntrada.barril,
                        volume: editingEntrada.volume,
                        tara: editingEntrada.tara,
                        lacres: editingEntrada.lacres,
                        eslinga: editingEntrada.eslinga,
                        gps: editingEntrada.gps,
                        menor_teste: editingEntrada.menor_teste,
                        fracionado: editingEntrada.fracionado,
                        vasilhame_existente_id: editingEntrada.vasilhame_existente_id,
                        peso_bruto: editingEntrada.peso_bruto,
                    }, editingEntrada),
                ];
            setLotes(lotesCarregados);
            setCollapsedLotes(Object.fromEntries(lotesCarregados.map((_, i) => [i, true])));
            setStatusWms(editingEntrada.status_wms || false);
            setGranelPesagem(editingEntrada.granel_pesagem || false);
            setGranelTicket(editingEntrada.granel_ticket || "");
            setGranelPesoBruto(editingEntrada.granel_peso_bruto != null
                ? String(editingEntrada.granel_peso_bruto)
                : "");
            setGranelPesoLiquido(editingEntrada.granel_peso_liquido != null
                ? String(editingEntrada.granel_peso_liquido)
                : "");
        }
        else {
            setDataEntrada(todayISO());
            setClienteId("");
            setClienteNome("");
            setLotes([emptyLote()]);
            setCollapsedLotes({});
            setStatusWms(false);
            setGranelPesagem(false);
            setGranelTicket("");
            setGranelPesoBruto("");
            setGranelPesoLiquido("");
        }
        setError("");
    }, [editingEntrada, open]);
    const clientesComProdutos = (() => {
        const byNome = new Map();
        for (const c of clientes) {
            const nome = c.nome?.trim();
            if (!nome)
                continue;
            const key = nome.toLowerCase();
            if (!byNome.has(key)) {
                byNome.set(key, { id: c.id || "", nome });
            }
        }
        for (const p of produtos) {
            const nome = p.cliente_nome?.trim();
            if (!nome)
                continue;
            const key = nome.toLowerCase();
            if (!byNome.has(key)) {
                byNome.set(key, {
                    id: p.cliente_id || "",
                    nome,
                });
            }
        }
        return [...byNome.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    })();
    const filteredProdutos = (() => {
        if (!clienteNome)
            return [];
        const list = produtos.filter((p) => {
            const sameName = String(p.cliente_nome || "").trim().toLowerCase() ===
                clienteNome.trim().toLowerCase();
            const clienteIdReal = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(clienteId || ""));
            if (clienteIdReal && p.cliente_id) {
                return p.cliente_id === clienteId || sameName;
            }
            return sameName;
        });
        // Opção fantasma: produto já gravado no lote e fora do filtro (edição / origem)
        const seen = new Set(list.map((p) => String(p.id || "")));
        const ghosts = [];
        for (const l of lotes || []) {
            const pid = String(l.produto_id || "").trim();
            if (!pid || seen.has(pid))
                continue;
            seen.add(pid);
            ghosts.push({
                id: pid,
                codigo: l.produto_codigo || "",
                produto: l.produto_nome || "",
                cliente_id: clienteId || null,
                cliente_nome: clienteNome,
                densidade: l.densidade || "",
            });
        }
        return ghosts.length ? [...ghosts, ...list] : list;
    })();
    // ── Totais derivados dos lotes ──
    const qtd = lotes.reduce((sum, l) => sum + (parseFloat(getLoteQuantidadeDeclarada(l)) || 0), 0);
    // ── Quantidade operacional somando todos os lotes (valor efetivo da entrada) ──
    const qtdKg = lotes.reduce((sum, l) => sum + loteToKg(l), 0);
    // ── kg declarados (NF) — a margem compara pesagem contra este valor, não o ajustado ──
    const qtdKgDeclarada = lotes.reduce((sum, l) => {
        if (resolveTipoRecebimento(l) !== "granel")
            return sum;
        return (sum +
            loteToKg({
                ...l,
                quantidade: getLoteQuantidadeDeclarada(l),
            }));
    }, 0);
    // ── Verifica se todos os lotes têm o mesmo produto ──
    const allSameProduct = lotes.length > 0 &&
        lotes.every((l) => l.produto_id && l.produto_id === lotes[0].produto_id);
    const hasGranel = lotes.some((l) => resolveTipoRecebimento(l) === "granel");
    const blockIrParaTransbordo = lotes.some((l) => resolveTipoRecebimento(l) !== "granel");
    const showPesagemGranel = hasGranel;
    const granelPesagemAtiva = showPesagemGranel && granelPesagem;
    // ── Pesagem Granel ──
    const gPb = parseFloat(granelPesoBruto) || 0;
    const gPl = parseFloat(granelPesoLiquido) || 0;
    const valBruto = gPb >= 10000 && gPb <= 40000 ? 60 : 80;
    const valLiquido = gPl >= 10000 && gPl <= 40000 ? 60 : 80;
    const erroAdmissivel = granelPesagemAtiva ? valBruto + valLiquido : 0;
    const pesoMinimo = qtdKgDeclarada - erroAdmissivel;
    const pesoMaximo = qtdKgDeclarada + erroAdmissivel;
    const dentroMargem = granelPesagemAtiva && gPl > 0 && gPl >= pesoMinimo && gPl <= pesoMaximo;
    const foraMargem = granelPesagemAtiva && gPl > 0 && !dentroMargem;
    // ── Handlers dos lotes ──
    const addLote = () => {
        setCollapsedLotes(Object.fromEntries(lotes.map((_, i) => [i, true])));
        setLotes((prev) => [
            ...prev,
            {
                ...emptyLote(),
                unidade_medida: prev[0]?.unidade_medida || "",
                tipo_recebimento: prev[0]?.tipo_recebimento || emptyLote().tipo_recebimento,
                embalado: prev[0]?.embalado || false,
                produto_id: hideProduto ? prev[0]?.produto_id || "" : "",
                produto_nome: hideProduto ? prev[0]?.produto_nome || "" : "",
                produto_codigo: hideProduto ? prev[0]?.produto_codigo || "" : "",
            },
        ]);
    };
    const removeLote = (index) => {
        setLotes((prev) => prev.filter((_, i) => i !== index));
        setCollapsedLotes((prev) => {
            const next = {};
            Object.keys(prev).forEach((key) => {
                const i = Number(key);
                if (i < index)
                    next[i] = prev[i];
                else if (i > index)
                    next[i - 1] = prev[i];
            });
            return next;
        });
    };
    const updateLote = (index, data) => setLotes((prev) => prev.map((l, i) => {
        if (i !== index)
            return l;
        const qtdChanged = String(data.quantidade ?? "") !== String(l.quantidade ?? "");
        return {
            ...data,
            estoque_ref_id: l.estoque_ref_id || null,
            quantidade_nf: qtdChanged
                ? data.quantidade
                : data.quantidade_nf ?? l.quantidade_nf ?? l.quantidade ?? data.quantidade,
        };
    }));
    const toggleLoteCollapse = (index) => {
        setCollapsedLotes((prev) => ({
            ...prev,
            [index]: !prev[index],
        }));
    };
    const validateAndBuildData = () => {
        if (!dataEntrada) {
            setError("Data da entrada é obrigatória.");
            return null;
        }
        if (!clienteNome) {
            setError("Cliente é obrigatório.");
            return null;
        }
        if (lotes.length === 0) {
            setError("Adicione pelo menos um bloco de lote.");
            return null;
        }
        for (let i = 0; i < lotes.length; i++) {
            const l = lotes[i];
            const tipo = resolveTipoRecebimento(l);
            if (!hasProdutoInformado(l)) {
                setError(`Produto é obrigatório no bloco ${i + 1}.`);
                return null;
            }
            if (!l.nota_fiscal) {
                setError(`Nota Fiscal é obrigatória no bloco ${i + 1}.`);
                return null;
            }
            if (!l.lote) {
                setError(`Lote é obrigatório no bloco ${i + 1}.`);
                return null;
            }
            if (tipo === "vasilhame") {
                const lProduto = produtos.find((p) => p.id === l.produto_id);
                const lDensidadeTabelada = lProduto?.densidade_tabelada || false;
                if (!lDensidadeTabelada && !l.densidade) {
                    setError(`Densidade é obrigatória no bloco ${i + 1}.`);
                    return null;
                }
                if (!l.placa?.trim()) {
                    setError(`Nº da Placa é obrigatório no bloco ${i + 1}.`);
                    return null;
                }
                const vol = parseFloat(l.volume) || 0;
                if (!l.volume || vol <= 0) {
                    setError(`Volume deve ser positivo no bloco ${i + 1}.`);
                    return null;
                }
                continue;
            }
            const lQtd = parseFloat(l.quantidade) || 0;
            if (!l.quantidade || lQtd <= 0) {
                setError(`Quantidade deve ser positiva no bloco ${i + 1}.`);
                return null;
            }
            if (!l.unidade_medida) {
                setError(`Unidade de Medida é obrigatória no bloco ${i + 1}.`);
                return null;
            }
            if (tipo !== "embalado") {
                const lProduto = produtos.find((p) => p.id === l.produto_id);
                const lDensidadeTabelada = lProduto?.densidade_tabelada || false;
                if (!lDensidadeTabelada && !l.densidade) {
                    setError(`Densidade é obrigatória no bloco ${i + 1}.`);
                    return null;
                }
            }
            if (tipo === "embalado") {
                if (!String(l.tipo_embalagem || "").trim()) {
                    setError(`Tipo de Embalagem é obrigatório no bloco ${i + 1}.`);
                    return null;
                }
                const lPeso = parseFloat(l.peso_liquido) || 0;
                if (l.peso_liquido === "" || l.peso_liquido == null || lPeso <= 0) {
                    setError(`Peso Líquido é obrigatório no bloco ${i + 1}.`);
                    return null;
                }
                const lQtdEmb = parseFloat(l.quantidade_embalagens) || 0;
                if (l.quantidade_embalagens === "" ||
                    l.quantidade_embalagens == null ||
                    lQtdEmb <= 0) {
                    setError(`Qtd. Embalagens é obrigatória no bloco ${i + 1}.`);
                    return null;
                }
                const lTotalCalc = lPeso * lQtdEmb;
                if (Math.abs(lTotalCalc - lQtd) > 0.001) {
                    setError(`A soma do peso líquido das embalagens deve ser igual à quantidade no bloco ${i + 1}.`);
                    return null;
                }
                if (!String(l.local_armazenagem || "").trim()) {
                    setError(`Local Armazenagem é obrigatório no bloco ${i + 1}.`);
                    return null;
                }
                if (l.qtd_paletes === "" || l.qtd_paletes == null) {
                    setError(`Qtd Paletes é obrigatória no bloco ${i + 1}.`);
                    return null;
                }
                const lQtdPaletes = Number(l.qtd_paletes);
                if (!Number.isFinite(lQtdPaletes) || lQtdPaletes < 0) {
                    setError(`Qtd Paletes deve ser um número válido no bloco ${i + 1}.`);
                    return null;
                }
            }
        }
        const lotesEfetivos = foraMargem
            ? applyPesoLiquidoForaMargem(lotes, gPl)
            : lotes;
        const parsedLotes = lotesEfetivos.map((l, idx) => {
            const tipo = resolveTipoRecebimento(l);
            const isEmbalado = tipo === "embalado";
            const isVasilhame = tipo === "vasilhame";
            const volume = isVasilhame ? parseFloat(l.volume) || 0 : null;
            const tara = isVasilhame ? parseFloat(l.tara) || 0 : null;
            const pesoLiquido = isEmbalado || isVasilhame
                ? parseFloat(l.peso_liquido) || 0
                : null;
            const pesoBruto = isVasilhame ? parseFloat(l.peso_bruto) || 0 : null;
            const qtdDeclarada = parseFloat(getLoteQuantidadeDeclarada(lotes[idx] || l)) || 0;
            return {
                ...(l.estoque_ref_id ? { estoque_ref_id: l.estoque_ref_id } : {}),
                produto_id: l.produto_id,
                produto_nome: l.produto_nome,
                produto_codigo: l.produto_codigo,
                nota_fiscal: l.nota_fiscal,
                lote: l.lote,
                densidade: isEmbalado ? null : l.densidade,
                quantidade: isVasilhame
                    ? volume
                    : parseFloat(l.quantidade) || 0,
                quantidade_declarada: tipo === "granel" ? qtdDeclarada : null,
                quantidade_nf: tipo === "granel" ? qtdDeclarada : null,
                unidade_medida: isVasilhame ? "L" : l.unidade_medida,
                data_fabricacao: l.data_fabricacao,
                data_validade: l.validade_indeterminada ? null : l.data_validade,
                validade_indeterminada: !!l.validade_indeterminada,
                preco_unitario: parseFloat(l.preco_unitario) || 0,
                tipo_recebimento: tipo,
                embalado: isEmbalado,
                tipo_embalagem: isEmbalado ? l.tipo_embalagem || null : null,
                peso_liquido: pesoLiquido,
                quantidade_embalagens: isEmbalado
                    ? parseFloat(l.quantidade_embalagens) || 0
                    : null,
                local_armazenagem: isEmbalado ? l.local_armazenagem || null : null,
                qtd_paletes: isEmbalado
                    ? l.qtd_paletes === "" || l.qtd_paletes == null
                        ? null
                        : Number(l.qtd_paletes)
                    : null,
                ...(isVasilhame
                    ? {
                        placa: l.placa || "",
                        barril: l.barril || "",
                        volume,
                        tara,
                        lacres: l.lacres || "",
                        eslinga: l.eslinga || "",
                        gps: l.gps || "",
                        menor_teste: l.menor_teste || "",
                        fracionado: l.fracionado || false,
                        vasilhame_existente_id: l.vasilhame_existente_id || null,
                        vasilhame_id: l.vasilhame_id || null,
                        peso_bruto: pesoBruto,
                    }
                    : {}),
            };
        });
        const firstLote = parsedLotes[0];
        const qtdKgEfetiva = lotesEfetivos.reduce((sum, l) => sum + loteToKg(l), 0);
        const custoTotalEfetivo = lotesEfetivos.reduce((sum, l) => {
            const lQtd = parseFloat(l.quantidade) || 0;
            const lPreco = parseFloat(l.preco_unitario) || 0;
            return sum + lQtd * lPreco;
        }, 0);
        return {
            data: dataEntrada || todayISO(),
            cliente_id: clienteId,
            cliente_nome: clienteNome,
            produto_id: firstLote.produto_id,
            produto_nome: firstLote.produto_nome,
            produto_codigo: firstLote.produto_codigo,
            nota_fiscal: firstLote.nota_fiscal,
            lote: firstLote.lote,
            densidade: firstLote.densidade,
            data_fabricacao: firstLote.data_fabricacao,
            data_validade: firstLote.validade_indeterminada
                ? null
                : firstLote.data_validade,
            validade_indeterminada: !!firstLote.validade_indeterminada,
            saldo_inicial: qtdKgEfetiva,
            quantidade: qtdKgEfetiva,
            unidade_medida: "kg",
            preco_unitario: firstLote.preco_unitario,
            custo_total: custoTotalEfetivo,
            saldo_final: editingEntrada?.saldo_final ??
                editingEntrada?.saldo_atual ??
                qtdKgEfetiva,
            saldo_atual: editingEntrada?.saldo_final ??
                editingEntrada?.saldo_atual ??
                qtdKgEfetiva,
            embalado: firstLote.embalado,
            tipo_embalagem: firstLote.embalado ? firstLote.tipo_embalagem || null : null,
            peso_liquido: firstLote.embalado || firstLote.tipo_recebimento === "vasilhame"
                ? firstLote.peso_liquido
                : null,
            quantidade_embalagens: firstLote.embalado
                ? firstLote.quantidade_embalagens
                : null,
            local_armazenagem: firstLote.embalado
                ? firstLote.local_armazenagem || null
                : null,
            qtd_paletes: firstLote.embalado ? firstLote.qtd_paletes : null,
            status_wms: statusWms,
            granel_pesagem: granelPesagemAtiva,
            granel_ticket: granelPesagemAtiva ? granelTicket : null,
            granel_peso_bruto: granelPesagemAtiva ? gPb : null,
            granel_validacao_bruto: granelPesagemAtiva ? valBruto : null,
            granel_peso_liquido: granelPesagemAtiva ? gPl : null,
            granel_validacao_liquido: granelPesagemAtiva ? valLiquido : null,
            granel_erro_admissivel: granelPesagemAtiva ? erroAdmissivel : null,
            granel_peso_minimo: granelPesagemAtiva ? pesoMinimo : null,
            granel_peso_maximo: granelPesagemAtiva ? pesoMaximo : null,
            granel_margem: granelPesagemAtiva && gPl > 0 ? (dentroMargem ? "dentro" : "fora") : null,
            grupo_entrada: editingEntrada?.grupo_entrada || `GRP-${Date.now()}`,
            origem: editingEntrada?.origem || "convencional",
            lotes: parsedLotes,
        };
    };
    const handleSubmit = (e) => {
        e.preventDefault();
        void runSubmit(async () => {
            setActiveAction("save");
            try {
                const data = validateAndBuildData();
                if (!data)
                    return;
                await onSave(data);
            }
            catch (err) {
                setError(err?.message || "Não foi possível salvar. Tente novamente.");
            }
            finally {
                setActiveAction(null);
            }
        });
    };
    const handleSaveAndTransbordo = () => void runSubmit(async () => {
        setActiveAction("transbordo");
        try {
            const data = validateAndBuildData();
            if (!data)
                return;
            let saved;
            try {
                saved = await onSave(data);
            }
            catch (err) {
                setError(err?.message || "Não foi possível salvar. Tente novamente.");
                return;
            }
            if (saved) {
                const savedEstoques = Array.isArray(saved)
                    ? saved
                    : saved.savedEstoques || [];
                const savedEntrada = Array.isArray(saved) ? null : saved.savedEntrada;
                const prefillEntrada = {
                    ...data,
                    id: savedEntrada?.id,
                    entrada_codigo: saved.entrada_codigo,
                    savedEstoques,
                };
                // Preferência: OP único; se houver cadeia, abre o mais antigo (OP de entrada).
                let linkedTransbordo = null;
                try {
                    const [allTransbordos, estoqueDaEntrada, vasilhamesList] = await Promise.all([
                        entities.transbordos.list("-created_date"),
                        savedEntrada?.id
                            ? entities.estoque.filter({ entrada_id: savedEntrada.id })
                            : Promise.resolve(savedEstoques),
                        entities.vasilhames.list(),
                    ]);
                    const linked = findAllLinkedTransbordos(allTransbordos, prefillEntrada, estoqueDaEntrada, vasilhamesList);
                    linkedTransbordo =
                        findLinkedTransbordo(allTransbordos, prefillEntrada, estoqueDaEntrada, vasilhamesList) ||
                            linked[0] ||
                            null;
                }
                catch {
                    linkedTransbordo = null;
                }
                navigate("/chemflow/transbordo", {
                    state: {
                        prefillEntrada,
                        linkedTransbordoId: linkedTransbordo?.id || null,
                        linkedTransbordo: linkedTransbordo || null,
                    },
                });
            }
        }
        finally {
            setActiveAction(null);
        }
    });
    const title = readOnly
        ? "Visualizar Entrada"
        : editingEntrada
            ? "Editar Entrada"
            : "Nova Entrada";
    const savingLabel = activeAction === "transbordo" ? "Processando..." : "Salvando...";
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => {
            if (!v && !submitBusy)
                onClose();
        }, children: _jsxs(DialogContent, { className: "max-w-2xl max-h-[90vh] overflow-y-auto", onOpenAutoFocus: (e) => e.preventDefault(), "aria-busy": submitBusy || undefined, children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: title }) }), _jsxs("form", { onSubmit: handleSubmit, className: "space-y-4", children: [error && (_jsxs("div", { className: "flex items-center gap-2 px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm", children: [_jsx(AlertCircle, { className: "w-4 h-4 flex-shrink-0" }), error] })), _jsxs("div", { className: "grid grid-cols-2 gap-4", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Data *" }), _jsx(Input, { type: "date", value: dataEntrada, onChange: (e) => setDataEntrada(e.target.value), disabled: readOnly, className: INPUT_EDITABLE })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Cliente *" }), _jsx(SearchableSelect, { value: clienteNome, onChange: (label, item) => {
                                                setClienteNome(label);
                                                setClienteId(item?.id || "");
                                                setLotes((prev) => prev.map((l) => ({
                                                    ...l,
                                                    produto_id: "",
                                                    produto_nome: "",
                                                    produto_codigo: "",
                                                    densidade: "",
                                                })));
                                            }, options: clientesComProdutos, getOptionLabel: (c) => c.nome, getOptionValue: (c) => c.id, placeholder: "Selecione um cliente", disabled: readOnly, inputClassName: INPUT_EDITABLE })] })] }), _jsxs("div", { className: "space-y-3", children: [lotes.map((lote, i) => (_jsx(LoteBlock, { index: i, lote: lote, onChange: (data) => updateLote(i, data), onRemove: () => removeLote(i), readOnly: readOnly, produtos: filteredProdutos, vasilhames: vasilhames, clienteSelected: !!clienteNome, canRemove: lotes.length > 1, collapsed: !!collapsedLotes[i], onToggleCollapse: () => toggleLoteCollapse(i), hideTipoSelect: hideTipoSelect, hideProduto: hideProduto, lockTipo: lockTipo, allowedTipos: allowedTipos }, i))), !readOnly && (_jsxs(Button, { type: "button", variant: "outline", onClick: addLote, className: "w-full border-dashed gap-2", children: [_jsx(Plus, { className: "w-4 h-4" }), "Adicionar Bloco"] }))] }), _jsxs("div", { className: "flex items-center justify-between p-3 rounded-lg bg-primary/10 border border-blue-200", children: [_jsxs("span", { className: "text-sm text-muted-foreground", children: ["Quantidade Total (", lotes.length, " ", lotes.length === 1 ? "bloco" : "blocos", "):"] }), _jsxs("span", { className: "text-lg font-bold text-primary", children: [formatMass(qtdKg), " kg"] })] }), showPesagemGranel && !hidePesagemGranel && (_jsxs(_Fragment, { children: [_jsxs("div", { className: "flex items-center justify-between p-3 rounded-lg border border-border bg-muted/40/50", children: [_jsxs("div", { children: [_jsx(Label, { children: "Dados de Pesagem Granel" }), _jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: "Ativa os campos de pesagem para produtos a granel" })] }), _jsx(Switch, { checked: granelPesagem, onCheckedChange: (checked) => {
                                                setGranelPesagem(checked);
                                                if (!checked) {
                                                    setLotes((prev) => prev.map((l) => ({
                                                        ...l,
                                                        quantidade: getLoteQuantidadeDeclarada(l) ?? l.quantidade,
                                                    })));
                                                }
                                            }, disabled: readOnly })] }), granelPesagem && (_jsxs("div", { className: "space-y-4 p-4 rounded-lg border border-border", children: [_jsxs("div", { className: "grid grid-cols-3 gap-4", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Ticket" }), _jsx(Input, { value: granelTicket, onChange: (e) => setGranelTicket(e.target.value), placeholder: "N\u00BA do ticket", disabled: readOnly, className: INPUT_EDITABLE })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Peso Bruto (kg)" }), _jsx(NumberInputBr, { decimals: 0, min: 0, value: granelPesoBruto, onChange: (v) => setGranelPesoBruto(v === "" ? "" : v), placeholder: "0", disabled: readOnly, className: INPUT_EDITABLE })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { className: foraMargem ? "text-red-700" : undefined, children: "Peso L\u00EDquido (kg)" }), _jsx(NumberInputBr, { decimals: 0, min: 0, value: granelPesoLiquido, onChange: (v) => setGranelPesoLiquido(v === "" ? "" : v), placeholder: "0", disabled: readOnly, className: foraMargem
                                                                ? "bg-red-50 border-red-400 text-red-800 font-semibold"
                                                                : INPUT_EDITABLE })] })] }), qtdKgDeclarada > 0 && (_jsxs("div", { className: "flex items-center justify-between p-3 rounded-lg bg-primary/10 border border-blue-200", children: [_jsxs("span", { className: "text-sm text-muted-foreground", children: ["Peso Esperado (kg)", lotes[0]?.unidade_medida &&
                                                            lotes[0]?.unidade_medida !== "kg" &&
                                                            ` — convertido de ${formatNum(qtd, 0)} ${lotes[0]?.unidade_medida}`, ":"] }), _jsxs("span", { className: "text-lg font-bold text-primary", children: [formatMass(qtdKgDeclarada), " kg"] })] })), gPl > 0 && (_jsxs(_Fragment, { children: [_jsxs("div", { className: `flex items-center justify-center gap-2 py-3 rounded-lg text-sm font-medium ${dentroMargem
                                                        ? "bg-green-50 text-green-700 border border-green-200"
                                                        : "bg-red-50 text-red-700 border border-red-200"}`, children: [dentroMargem ? (_jsx(CheckCircle, { className: "w-5 h-5" })) : (_jsx(AlertCircle, { className: "w-5 h-5" })), dentroMargem ? "Dentro da margem" : "Fora da margem"] }), foraMargem && (_jsx("div", { className: "flex items-center justify-center gap-2 py-3 rounded-lg bg-amber-50 border-2 border-amber-400 text-amber-800", children: _jsxs("span", { className: "text-sm font-semibold text-center", children: ["Fora da margem: o estoque usar\u00E1 o peso l\u00EDquido (", formatMass(gPl), " kg). A quantidade da nota fiscal permanece inalterada."] }) }))] }))] }))] })), _jsxs("div", { className: "flex items-center justify-between p-3 rounded-lg border border-border bg-muted/40/50", children: [_jsxs("div", { children: [_jsx(Label, { children: "Status WMS" }), _jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: "Indica se o saldo est\u00E1 sincronizado com o WMS" })] }), _jsx(Switch, { checked: statusWms, onCheckedChange: setStatusWms, disabled: readOnly })] }), !readOnly && (_jsxs(DialogFooter, { className: "sm:justify-between flex-col sm:flex-row gap-3", children: [!blockIrParaTransbordo && !hideIrParaTransbordo ? (_jsxs(Button, { type: "button", onClick: handleSaveAndTransbordo, disabled: !allSameProduct || submitBusy, className: "bg-orange-500 hover:bg-orange-600 gap-2 disabled:opacity-50 disabled:cursor-not-allowed", title: !allSameProduct
                                        ? "Todos os lotes devem ter o mesmo produto para ir ao transbordo"
                                        : submitBusy
                                            ? "Processando a entrada..."
                                            : "", children: [activeAction === "transbordo" ? (_jsx(Loader2, { className: "w-4 h-4 animate-spin" })) : (_jsx(ArrowRight, { className: "w-4 h-4" })), activeAction === "transbordo"
                                            ? "Processando..."
                                            : "Ir para Transbordo"] })) : (_jsx("div", {})), _jsxs("div", { className: "flex gap-2", children: [_jsx(Button, { type: "button", variant: "ghost", onClick: onClose, disabled: submitBusy, children: "Cancelar" }), _jsxs(Button, { type: "submit", disabled: submitBusy, className: "gap-2", children: [activeAction === "save" ? (_jsx(Loader2, { className: "w-4 h-4 animate-spin" })) : null, activeAction === "save"
                                                    ? savingLabel
                                                    : submitLabel ||
                                                        (editingEntrada
                                                            ? "Salvar Alterações"
                                                            : "Cadastrar Entrada")] })] })] }))] })] }) }));
}
