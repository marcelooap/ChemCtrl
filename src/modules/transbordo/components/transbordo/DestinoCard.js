import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect } from "react";
import { Input } from "@shared/components/ui/input";
import { Textarea } from "@shared/components/ui/textarea";
import { Label } from "@shared/components/ui/label";
import { Switch } from "@shared/components/ui/switch";
import { AlertCircle, Check, ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import NumberInputBr from "@transbordo/components/NumberInputBr";
import { formatVolume, formatNum, formatMass, formatQuantidade, roundVolume, roundMass, qtdEmbalagensFromVolume, } from "@transbordo/lib/format";
/** Volume do tanque fracionado na UI: inteiro PT-BR (3.990 L). */
function formatVolumeFracionadoAtual(volume) {
    return formatNum(volume, 0);
}
import { TIPOS_EMBALAGEM_DESTINO, VOLUME_PADRAO_EMBALAGEM, isDestinoEstoqueEmbalado, isVasilhameLegadoEmbalado, labelTipoEmbalagem, } from "@transbordo/lib/tiposEmbalagem";
import { VASILHAME_EM_ESTOQUE_MSG, destinoLancaTanqueDuplicado, tanqueEstaCheio, volumeAcumuladoDoTanque, } from "@transbordo/lib/vasilhameComposicao";
import { resolveFracionadosParaEnvase } from "@transbordo/lib/validacaoTransbordo";
import { mapIndContainersAsFracionadoVasilhames, mergeVasilhamesComIndFracionados, resolveProdutoFracionadoDestino, nomesCodigosProdutoTankaEquivalentes, } from "@transbordo/lib/produtoMatch";
const INPUT_EDITABLE = "bg-card";
function isRealVasilhameId(id) {
    if (id == null || id === "")
        return false;
    return !String(id).startsWith("pending-fracionado:");
}
function findVasilhameCadastro(placa, vasilhames = []) {
    if (!placa)
        return null;
    const key = String(placa).trim().toUpperCase();
    if (!key)
        return null;
    const matches = (vasilhames || []).filter((v) => String(v.placa || "").trim().toUpperCase() === key);
    if (matches.length === 0)
        return null;
    const withTara = matches.find((v) => Number(v.tara) > 0);
    return withTara || matches[0];
}
function formatMenorTesteInput(value) {
    if (!value)
        return "";
    return String(value).slice(0, 10);
}
function tanqueIdentityKey(placa, barril) {
    return `${String(placa || "").trim().toUpperCase()}|${String(barril || "")
        .trim()
        .toUpperCase()}`;
}
/** Próximo tanque fracionado livre (FIFO), ignorando os já usados em outras linhas. */
function pickNextFracionadoDisponivel(fracionadosSorted = [], todosDestinos = [], currentDestino = null) {
    const usedIds = new Set();
    const usedKeys = new Set();
    (todosDestinos || []).forEach((d) => {
        // Referência (não índice): no TransbordoModal o index do card é local por origem.
        if (currentDestino && d === currentDestino)
            return;
        if ((d?.tipo_embalagem || "") !== "Vasilhame")
            return;
        if (d.vasilhame_existente_id)
            usedIds.add(String(d.vasilhame_existente_id));
        const placa = String(d.placa || "").trim();
        const barril = String(d.barril || "").trim();
        if (placa || barril)
            usedKeys.add(tanqueIdentityKey(placa, barril));
    });
    return (fracionadosSorted.find((v) => {
        if (v?.id && usedIds.has(String(v.id)))
            return false;
        const key = tanqueIdentityKey(v.placa, v.barril);
        if (!key || key === "|")
            return false;
        return !usedKeys.has(key);
    }) || null);
}
/** Preenche identidade + lacres/eslinga/gps/menor teste a partir do tanque fracionado. */
function applyFracionadoTanqueToDestino(destino, matched, { keepFracionadoFlag = false } = {}) {
    if (!matched)
        return { ...destino };
    const semPlaca = !String(matched.placa || "").trim() && String(matched.barril || "").trim();
    const placaText = semPlaca ? "" : String(matched.placa || "").trim();
    let novaTara = destino.tara;
    if (matched.tara != null &&
        matched.tara !== "" &&
        Number(matched.tara) >= 0) {
        novaTara = roundMass(matched.tara);
    }
    return {
        ...destino,
        placa: placaText,
        barril: semPlaca
            ? matched.barril
            : matched.barril || destino.barril || "",
        tara: novaTara,
        vasilhame_existente_id: isRealVasilhameId(matched.id) ? matched.id : null,
        fracionado: keepFracionadoFlag ? !!destino.fracionado : false,
        lacres: matched.lacres != null ? String(matched.lacres) : "",
        eslinga: matched.eslinga != null ? String(matched.eslinga) : "",
        gps: matched.gps != null ? String(matched.gps) : "",
        menor_teste: formatMenorTesteInput(matched.menor_teste),
        observacao: String(matched.observacao || "").trim(),
    };
}
/**
 * Critérios alinhados à validação por destino em TransbordoModal.handleSubmit:
 * - tipo obrigatório
 * - IBC/Bombona/Tambor: volume total e volume por embalagem > 0 (qtd editável)
 * - Vasilhame: volume > 0 e tara > 0
 * - demais: volume_total > 0 (necessário para a conferência fechar)
 */
function isDestinoPreenchido(destino, volumeExcedido) {
    const tipo = destino.tipo_embalagem || "";
    if (!tipo)
        return false;
    if (volumeExcedido)
        return false;
    if (isDestinoEstoqueEmbalado(tipo)) {
        return (roundVolume(destino.volume_total || destino.volume || 0) > 0 &&
            roundVolume(destino.volume_por_embalagem || 0) > 0 &&
            Number(destino.quantidade_embalagens) > 0);
    }
    if (tipo === "Vasilhame") {
        return (roundVolume(destino.volume_total || destino.volume || 0) > 0 &&
            Number(destino.tara) > 0);
    }
    return roundVolume(destino.volume_total || destino.volume || 0) > 0;
}
function buildDestinoResumo(destino, tipoLabel, index) {
    const tipo = destino.tipo_embalagem || "";
    const fallback = `DESTINO ${String(index + 1).padStart(2, "0")}`;
    if (tipo === "Tankagem") {
        return {
            title: destino.tanka_codigo || fallback,
            subtitle: tipoLabel || "Tankagem",
        };
    }
    if (tipo === "Vasilhame") {
        const parts = [];
        if (destino.placa)
            parts.push(destino.placa);
        if (destino.barril)
            parts.push(`Barril ${destino.barril}`);
        return {
            title: parts.length ? parts.join(" • ") : fallback,
            subtitle: destino.fracionado
                ? `${tipoLabel || "Vasilhames"} · Fracionado`
                : tipoLabel || "Vasilhames",
        };
    }
    if (isDestinoEstoqueEmbalado(tipo)) {
        const qtd = roundVolume(destino.quantidade_embalagens || 0);
        const qtdLabel = formatQuantidade(qtd, { empty: "" });
        return {
            title: qtd > 0
                ? `${tipoLabel} · ${qtdLabel} ${qtd === 1 ? "embalagem" : "embalagens"}`
                : tipoLabel || fallback,
            subtitle: tipoLabel || "",
        };
    }
    return {
        title: fallback,
        subtitle: tipoLabel || "Selecione o tipo de destino",
    };
}
function FieldGroup({ title, children }) {
    return (_jsxs("div", { className: "space-y-2", children: [_jsx("p", { className: "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground", children: title }), _jsx("div", { className: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3", children: children })] }));
}
export default function DestinoCard({ index, destino, isotanques, vasilhames = [], 
/** Containers Industrialização (tanques fracionados de PA, ex.: RO SC F656/F611). */
indContainers = [], 
/** Produções/transfers Ind — mesma regra de fracionado da Home. */
indProductions = [], indTransfers = [], produtoId, produtoNome, produtoCodigo = "", clienteId = "", clienteNome = "", densidade, preserveEntryMass = false, unidadeEntrada = "L", exigeDensidade = false, onChange, onRemove, readOnly, collapsed = false, onToggleCollapse, excludeTransbordoId = null, excludeTransbordoCodigo = "", todosDestinos = [], 
/** Validações ainda pendentes (Ordem de Transbordo) — fracionados ainda não materializados. */
validacoesPendentes = [], excludeValidacaoId = null, }) {
    const tipo = destino.tipo_embalagem || "";
    const tipoLabel = labelTipoEmbalagem(tipo) || tipo;
    // Reda + DOWSIL 9902/9945 → busca fracionado do PA Industrialização (F656/F611).
    const produtoFracionadoCtx = resolveProdutoFracionadoDestino({
        produtoId,
        produtoNome,
        produtoCodigo,
        clienteNome,
    });
    const equivalentesTanka = nomesCodigosProdutoTankaEquivalentes({
        produtoNome: produtoFracionadoCtx.produtoNome || produtoNome,
        produtoCodigo: produtoFracionadoCtx.produtoCodigo || produtoCodigo,
        clienteNome,
    });
    const produtoNomesFracionado = [
        ...(produtoFracionadoCtx.produtoNomes || []),
        ...equivalentesTanka.nomes,
    ];
    const produtoCodigosFracionado = [
        ...(produtoFracionadoCtx.produtoCodigos || []),
        ...equivalentesTanka.codigos,
    ];
    const vasilhamesParaFracionado = mergeVasilhamesComIndFracionados(vasilhames, mapIndContainersAsFracionadoVasilhames(indContainers, {
        productions: indProductions,
        transfers: indTransfers,
    }));
    // Inclui tanques fracionados do pátio + destinos fracionados de OPs ainda não validados.
    // Em Reda+DOWSIL o contexto já vem remapeado para o PA (F656/F611) — não cair no MP.
    const fracionadoVasilhames = resolveFracionadosParaEnvase({
        vasilhames: vasilhamesParaFracionado,
        validacoesPendentes,
        produtoId: produtoFracionadoCtx.produtoId,
        produtoNome: produtoFracionadoCtx.produtoNome,
        produtoNomes: produtoNomesFracionado,
        produtoCodigos: produtoCodigosFracionado,
        excludeValidacaoId,
    });
    const selectedFracionado = fracionadoVasilhames.find((v) => (destino.vasilhame_existente_id &&
        v.id === destino.vasilhame_existente_id) ||
        (v.placa &&
            v.placa === destino.placa &&
            String(v.barril || "") === String(destino.barril || ""))) ||
        fracionadoVasilhames.find((v) => v.placa && v.placa === destino.placa) ||
        (!String(destino.placa || "").trim() && String(destino.barril || "").trim()
            ? fracionadoVasilhames.find((v) => !String(v.placa || "").trim() &&
                String(v.barril || "").trim().toUpperCase() ===
                    String(destino.barril || "").trim().toUpperCase())
            : null);
    // Lista suspensa: tanques fracionados no pátio com prioridade + todos os tanques cadastrados
    const vasilhameOpcoes = (() => {
        const fracionadosKeys = new Set();
        const result = [];
        // 1. Tanques fracionados no pátio do produto (placa ou só barril)
        for (const v of fracionadoVasilhames) {
            const placa = String(v.placa || "").trim();
            const barril = String(v.barril || "").trim();
            if (!placa && !barril)
                continue;
            const key = `${placa.toUpperCase()}|${barril.toUpperCase()}`;
            if (!fracionadosKeys.has(key)) {
                fracionadosKeys.add(key);
                result.push({
                    ...v,
                    _isFracionado: true,
                    displayLabel: placa
                        ? `${placa}${barril ? ` - ${barril}` : ""} (Fracionado · ${formatVolumeFracionadoAtual(v.volume)} L)`
                        : `${barril} (Fracionado · ${formatVolumeFracionadoAtual(v.volume)} L)`,
                });
            }
        }
        // 2. Todos os demais tanques cadastrados em Vasilhames
        const allKeys = new Set(fracionadosKeys);
        for (const v of vasilhames || []) {
            if (!v.placa)
                continue;
            if (isDestinoEstoqueEmbalado(v.tipo) ||
                isVasilhameLegadoEmbalado(v.tipo) ||
                v.tipo === "Tankagem") {
                continue;
            }
            const key = `${String(v.placa).trim().toUpperCase()}|${String(v.barril || "").trim().toUpperCase()}`;
            if (!allKeys.has(key)) {
                allKeys.add(key);
                result.push({
                    ...v,
                    _isFracionado: false,
                    displayLabel: `${v.placa}${v.barril ? ` - ${v.barril}` : ""}${Number(v.tara) > 0 ? ` (Tara: ${formatMass(v.tara)} kg)` : ""}`,
                });
            }
        }
        return result;
    })();
    const volumeEnvasado = roundVolume(destino.volume_total || destino.volume || 0);
    const qtdEmbalagensExibida = qtdEmbalagensFromVolume(destino.volume_total ?? destino.volume, destino.volume_por_embalagem) || destino.quantidade_embalagens || "";
    const unidadeLabel = String(unidadeEntrada || "L").trim().toLowerCase() === "kg"
        ? "kg"
        : String(unidadeEntrada || "L").trim().toLowerCase() === "lb"
            ? "lb"
            : "L";
    const recalc = (d) => {
        const pesoFromQty = (qty) => preserveEntryMass ? roundMass(qty) : roundMass(qty * densidade);
        if (d.tipo_embalagem === "Vasilhame") {
            d.volume = roundVolume(d.volume);
            d.volume_total = d.volume;
            d.peso_liquido = pesoFromQty(d.volume);
            d.peso_bruto = roundMass((d.tara || 0) + (d.peso_liquido || 0));
        }
        else if (d.tipo_embalagem === "Tankagem") {
            d.volume = roundVolume(d.volume);
            d.volume_total = d.volume;
            d.peso_liquido = pesoFromQty(d.volume);
        }
        else {
            d.volume_por_embalagem = roundVolume(d.volume_por_embalagem);
            d.volume_total = roundVolume(d.volume_total ?? d.volume ?? 0);
            d.volume = d.volume_total;
            d.quantidade_embalagens = qtdEmbalagensFromVolume(d.volume_total, d.volume_por_embalagem);
            d.peso_liquido = pesoFromQty(d.volume_total);
        }
    };
    const updateField = (field, value) => {
        const updated = { ...destino, [field]: value };
        recalc(updated);
        onChange(updated);
    };
    const volumeAcumulado = tipo === "Vasilhame"
        ? volumeAcumuladoDoTanque(todosDestinos.length > 0 ? todosDestinos : [destino], {
            placa: destino.placa,
            barril: destino.barril,
            vasilhames,
            codigoOp: excludeTransbordoCodigo,
        })
        : 0;
    const cadastroTanque = findVasilhameCadastro(destino.placa, vasilhames);
    const capacidadeTanque = selectedFracionado?.capacidade ??
        (destino.vasilhame_existente_id
            ? vasilhames.find((v) => v.id === destino.vasilhame_existente_id)
                ?.capacidade
            : undefined) ??
        cadastroTanque?.capacidade;
    const tanqueCheio = tipo === "Vasilhame" && tanqueEstaCheio(volumeAcumulado, capacidadeTanque);
    useEffect(() => {
        if (readOnly || !tanqueCheio || !destino.fracionado)
            return;
        updateField("fracionado", false);
    }, [tanqueCheio, destino.fracionado, readOnly]);
    const handleTipoChange = (label, item) => {
        const tipoValue = item?.value || label;
        const volumePadrao = VOLUME_PADRAO_EMBALAGEM[tipoValue];
        let updated = {
            ...destino,
            tipo_embalagem: tipoValue,
            volume: 0,
            quantidade_embalagens: 0,
            volume_por_embalagem: volumePadrao ?? 0,
            peso_liquido: 0,
            peso_bruto: 0,
            tara: 0,
            volume_total: 0,
        };
        // Ao selecionar Vasilhame: sugere o tanque fracionado mais antigo ainda livre.
        if (tipoValue === "Vasilhame") {
            const nextFracionado = pickNextFracionadoDisponivel(fracionadoVasilhames, todosDestinos.length > 0 ? todosDestinos : [destino], destino);
            if (nextFracionado) {
                updated = applyFracionadoTanqueToDestino(updated, nextFracionado);
            }
            else {
                updated = {
                    ...updated,
                    placa: "",
                    barril: "",
                    vasilhame_existente_id: null,
                    fracionado: false,
                    lacres: "",
                    eslinga: "",
                    gps: "",
                    menor_teste: "",
                };
            }
        }
        recalc(updated);
        onChange(updated);
    };
    const handleTankaChange = (label, item) => {
        if (item) {
            const codigo = item.nome || item.tanka || item.codigo_itku || label || "";
            const updated = {
                ...destino,
                tanka_id: item.id,
                tanka_codigo: codigo,
            };
            recalc(updated);
            onChange(updated);
        }
    };
    const selectedTanka = isotanques.find((i) => i.id === destino.tanka_id) ||
        isotanques.find((i) => {
            const nome = i.nome || i.tanka || i.name || "";
            return ((nome && nome === destino.tanka_codigo) ||
                (i.codigo_itku && i.codigo_itku === destino.tanka_codigo));
        });
    const tankaCapacidade = roundVolume(selectedTanka?.capacidade || 0);
    const tankaSaldoAtual = roundVolume(selectedTanka?.saldo_atual || 0);
    const tankaVolumeDisponivelBruto = selectedTanka?.volume_disponivel != null
        ? roundVolume(selectedTanka.volume_disponivel)
        : Math.max(0, tankaCapacidade - tankaSaldoAtual);
    // Reserva o espaço já apontado em outras linhas deste envase para o mesmo tanka.
    const volumeOutrosDestinosMesmoTanka = (todosDestinos || []).reduce((sum, other, i) => {
        if (i === index)
            return sum;
        if (other?.tipo_embalagem !== "Tankagem")
            return sum;
        const mesmoTanka = (destino.tanka_id && other.tanka_id === destino.tanka_id) ||
            (destino.tanka_codigo &&
                other.tanka_codigo === destino.tanka_codigo);
        if (!mesmoTanka)
            return sum;
        return sum + roundVolume(other.volume_total || other.volume || 0);
    }, 0);
    const tankaVolumeDisponivel = Math.max(0, roundVolume(tankaVolumeDisponivelBruto - volumeOutrosDestinosMesmoTanka));
    const volumeExcedido = tipo === "Tankagem" &&
        tankaCapacidade > 0 &&
        roundVolume(destino.volume || 0) > tankaVolumeDisponivel;
    const tanqueDuplicadoNoPatio = destinoLancaTanqueDuplicado(destino, vasilhames, {
        excludeTransbordoId,
        excludeTransbordoCodigo,
    });
    const destinoPreenchido = isDestinoPreenchido(destino, volumeExcedido) && !tanqueDuplicadoNoPatio;
    const { title: destinoTitulo, subtitle: destinoSubtitulo } = buildDestinoResumo(destino, tipoLabel, index);
    const collapseControls = (_jsxs("div", { className: "flex items-center gap-2 shrink-0", onClick: (e) => e.stopPropagation(), onKeyDown: (e) => e.stopPropagation(), children: [onToggleCollapse && (_jsx("button", { type: "button", onClick: onToggleCollapse, className: "text-muted-foreground hover:text-foreground transition-colors p-1", title: collapsed ? "Expandir destino" : "Recolher destino", "aria-label": collapsed ? "Expandir destino" : "Recolher destino", children: collapsed ? (_jsx(ChevronDown, { className: "w-4 h-4" })) : (_jsx(ChevronUp, { className: "w-4 h-4" })) })), !readOnly && (_jsx("button", { type: "button", onClick: onRemove, className: "text-red-400 hover:text-red-600 transition-colors p-1", title: "Excluir destino", "aria-label": "Excluir destino", children: _jsx(Trash2, { className: "w-4 h-4" }) }))] }));
    const destinoHeader = (_jsxs("div", { className: "flex items-start justify-between gap-3", children: [_jsxs("div", { className: "min-w-0 flex-1 space-y-0.5", children: [_jsxs("div", { className: "flex items-center gap-1.5 min-w-0", children: [destinoPreenchido && (_jsx(Check, { className: "w-3.5 h-3.5 text-green-600 shrink-0", "aria-hidden": true })), _jsx("span", { className: "text-sm font-semibold text-foreground truncate", children: destinoTitulo })] }), _jsx("p", { className: "text-xs text-muted-foreground truncate pl-5", children: destinoSubtitulo })] }), _jsxs("div", { className: "flex items-center gap-3 shrink-0", children: [_jsx("span", { className: "text-sm font-semibold text-foreground tabular-nums", children: preserveEntryMass
                            ? `${formatMass(volumeEnvasado)} ${unidadeLabel}`
                            : `${formatVolume(volumeEnvasado)} L` }), collapseControls] })] }));
    if (collapsed) {
        return (_jsx("div", { className: `rounded-lg border-2 border-border bg-card px-3.5 py-3 shadow-sm ${onToggleCollapse ? "cursor-pointer hover:border-primary/30 hover:bg-muted/20 transition-colors" : ""}`, onClick: onToggleCollapse, role: onToggleCollapse ? "button" : undefined, tabIndex: onToggleCollapse ? 0 : undefined, onKeyDown: onToggleCollapse
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onToggleCollapse();
                    }
                }
                : undefined, children: destinoHeader }));
    }
    const faltaDensidade = exigeDensidade && !(Number(densidade) > 0);
    return (_jsxs("div", { className: "rounded-lg border-2 border-border bg-card p-4 space-y-4 shadow-sm", children: [destinoHeader, faltaDensidade && (_jsxs("div", { className: "flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900", children: [_jsx(AlertCircle, { className: "mt-0.5 h-4 w-4 shrink-0", "aria-hidden": true }), _jsx("p", { children: "Cadastre a densidade do produto embalado para informar o volume em litros (L) neste destino e salvar o transbordo." })] })), _jsxs("div", { className: "space-y-1.5 max-w-md", children: [_jsx(Label, { children: "Tipo de Destino *" }), _jsx(SearchableSelect, { value: labelTipoEmbalagem(tipo) || tipo, onChange: handleTipoChange, options: TIPOS_EMBALAGEM_DESTINO, getOptionLabel: (o) => o.label, getOptionValue: (o) => o.value, placeholder: "Selecione...", disabled: readOnly, inputClassName: INPUT_EDITABLE })] }), tipo === "Vasilhame" && (_jsxs("div", { className: "space-y-3", children: [_jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-3 gap-3", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "N\u00BA da Placa" }), _jsx(SearchableSelect, { value: destino.placa || "", onChange: (label, item) => {
                                            const semPlaca = item && !String(item.placa || "").trim() && item.barril;
                                            const placaText = semPlaca
                                                ? ""
                                                : String(item?.placa || label || "").trim();
                                            const matched = item || findVasilhameCadastro(placaText, vasilhames);
                                            const fracionadoCtxNome = produtoFracionadoCtx.produtoNome || produtoNome;
                                            const fracionadoCtxNomes = [
                                                fracionadoCtxNome,
                                                ...produtoNomesFracionado,
                                            ]
                                                .map((n) => String(n || "").trim().toLowerCase())
                                                .filter(Boolean);
                                            const matchedProdutoNome = String(matched?.produto_nome || "")
                                                .trim()
                                                .toLowerCase();
                                            const isFracionadoPatio = matched?.fracionado === true &&
                                                (matched?.status || "No Pátio") === "No Pátio" &&
                                                (matched?._isFracionado === true ||
                                                    matched?._fromIndustrializacao === true ||
                                                    matched?._fromValidacaoPendente ||
                                                    (produtoFracionadoCtx.produtoId &&
                                                        matched?.produto_id ===
                                                            produtoFracionadoCtx.produtoId) ||
                                                    (!produtoFracionadoCtx.remappedFromMp &&
                                                        matched?.produto_id === produtoId) ||
                                                    (matchedProdutoNome &&
                                                        fracionadoCtxNomes.includes(matchedProdutoNome)));
                                            const sameTank = destino.vasilhame_existente_id === matched?.id;
                                            let updated;
                                            if (isFracionadoPatio && matched) {
                                                updated = applyFracionadoTanqueToDestino(destino, matched, {
                                                    keepFracionadoFlag: sameTank,
                                                });
                                                // Mantém a placa digitada quando o match veio só por texto.
                                                if (!semPlaca && placaText)
                                                    updated.placa = placaText;
                                            }
                                            else {
                                                let novaTara = destino.tara;
                                                if (matched &&
                                                    matched.tara != null &&
                                                    matched.tara !== "" &&
                                                    Number(matched.tara) >= 0) {
                                                    novaTara = roundMass(matched.tara);
                                                }
                                                updated = {
                                                    ...destino,
                                                    placa: placaText,
                                                    barril: semPlaca
                                                        ? item.barril
                                                        : matched?.barril || destino.barril || "",
                                                    tara: novaTara,
                                                    vasilhame_existente_id: null,
                                                    fracionado: false,
                                                    observacao: item
                                                        ? String(item.observacao || "").trim()
                                                        : destino.observacao || "",
                                                };
                                            }
                                            recalc(updated);
                                            onChange(updated);
                                        }, options: vasilhameOpcoes, getOptionLabel: (v) => v.displayLabel ||
                                            `${v.placa || ""}${v.barril ? ` - ${v.barril}` : ""}`, getOptionValue: (v) => v.id || v.placa, placeholder: "Digite ou selecione a placa...", disabled: readOnly, inputClassName: INPUT_EDITABLE }), tanqueDuplicadoNoPatio ? (_jsx("p", { className: "text-[11px] font-medium leading-tight text-red-600", children: VASILHAME_EM_ESTOQUE_MSG })) : null, selectedFracionado && (_jsxs("p", { className: "text-xs text-primary font-medium", children: [selectedFracionado._fromValidacaoPendente
                                                ? "Tanque fracionado em OP pendente de validação"
                                                : "Tanque no pátio (fracionado)", " ", "\u2014 volume atual: ", formatVolumeFracionadoAtual(selectedFracionado.volume), " L. O volume informado ser\u00E1 somado a este registro. Deixe \"Destino fracionado\" desmarcado se o tanque estiver sendo completado."] }))] }), _jsx(Field, { label: "N\u00BA do Barril", value: destino.barril, hint: tanqueDuplicadoNoPatio ? VASILHAME_EM_ESTOQUE_MSG : "", onChange: (v) => {
                                    const barril = String(v || "");
                                    const placa = String(destino.placa || "").trim();
                                    const matched = !placa
                                        ? fracionadoVasilhames.find((row) => !String(row.placa || "").trim() &&
                                            String(row.barril || "").trim().toUpperCase() ===
                                                barril.trim().toUpperCase())
                                        : null;
                                    let updated;
                                    if (matched) {
                                        updated = applyFracionadoTanqueToDestino(destino, matched, {
                                            keepFracionadoFlag: destino.vasilhame_existente_id === matched.id,
                                        });
                                        updated.barril = barril;
                                    }
                                    else {
                                        updated = {
                                            ...destino,
                                            barril,
                                            vasilhame_existente_id: !placa
                                                ? null
                                                : destino.vasilhame_existente_id,
                                        };
                                    }
                                    recalc(updated);
                                    onChange(updated);
                                }, placeholder: "N\u00BA barril", readOnly: readOnly }), _jsx(IntegerField, { label: selectedFracionado
                                    ? preserveEntryMass
                                        ? `Quantidade (${unidadeLabel}) * · atual ${formatVolumeFracionadoAtual(selectedFracionado.volume)} L`
                                        : `Volume (L) * · atual ${formatVolumeFracionadoAtual(selectedFracionado.volume)} L`
                                    : preserveEntryMass
                                        ? `Quantidade (${unidadeLabel}) *`
                                        : "Volume (L) *", value: destino.volume, onChange: (v) => updateField("volume", v), readOnly: readOnly || faltaDensidade, decimals: 3 })] }), _jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-3 gap-3", children: [_jsx(IntegerField, { label: "Tara (kg) *", value: destino.tara, onChange: (v) => updateField("tara", v), readOnly: readOnly }), _jsx("div", { className: "sm:col-span-2", children: _jsx(Field, { label: "Lacres", value: destino.lacres, onChange: (v) => updateField("lacres", v), placeholder: "N\u00BA lacres", readOnly: readOnly }) })] }), _jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-3 gap-3", children: [_jsx(Field, { label: "Eslinga", value: destino.eslinga, onChange: (v) => updateField("eslinga", v), placeholder: "Eslinga", readOnly: readOnly }), _jsx(Field, { label: "GPS", value: destino.gps, onChange: (v) => updateField("gps", v), placeholder: "GPS", readOnly: readOnly }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Menor Teste" }), _jsx(Input, { type: "date", value: destino.menor_teste || "", onChange: (e) => updateField("menor_teste", e.target.value), disabled: readOnly, className: INPUT_EDITABLE })] })] }), _jsxs("div", { className: "rounded-md border border-border/80 bg-background/60 px-3 py-3 space-y-1", children: [_jsxs("div", { className: "flex items-center gap-2", children: [_jsx(Switch, { checked: !tanqueCheio && (destino.fracionado || false), onCheckedChange: (checked) => updateField("fracionado", checked), disabled: readOnly || tanqueCheio }), _jsx(Label, { className: `font-medium ${tanqueCheio || readOnly ? "" : "cursor-pointer"}`, onClick: () => !readOnly &&
                                            !tanqueCheio &&
                                            updateField("fracionado", !destino.fracionado), children: "Destino fracionado" })] }), _jsx("p", { className: "text-xs text-muted-foreground pl-0 sm:pl-[2.25rem]", children: tanqueCheio
                                    ? "Tanque completo. A tag de fracionado sai ao atingir a capacidade cadastrada."
                                    : "Permite registrar o destino antes de completar sua capacidade. Desmarque ao completar o tanque." })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { htmlFor: `destino-observacao-${index}`, children: "Observa\u00E7\u00E3o" }), _jsx(Textarea, { id: `destino-observacao-${index}`, value: destino.observacao || "", onChange: (e) => updateField("observacao", e.target.value), placeholder: "Apontamentos sobre este vasilhame", disabled: readOnly, rows: 3, className: INPUT_EDITABLE })] })] })), tipo === "Tankagem" && (_jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-2xl", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Tanka *" }), _jsx(SearchableSelect, { value: destino.tanka_codigo || "", onChange: handleTankaChange, options: isotanques, getOptionLabel: (i) => i.nome || i.tanka || i.codigo_itku || "", renderOption: (i) => i.display_label ||
                                    i.nome ||
                                    i.tanka ||
                                    i.codigo_itku ||
                                    "", getOptionValue: (i) => i.id, placeholder: "Selecionar tanka", disabled: readOnly, inputClassName: INPUT_EDITABLE }), tankaCapacidade > 0 && (_jsxs("p", { className: "text-xs text-muted-foreground", children: ["Capacidade: ", formatVolume(tankaCapacidade), " L"] }))] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Volume (L) *" }), _jsx(NumberInputBr, { decimals: 3, trimTrailingZeros: true, value: destino.volume || "", onChange: (v) => updateField("volume", v === "" ? "" : roundVolume(v)), placeholder: "0", disabled: readOnly || faltaDensidade, className: INPUT_EDITABLE }), selectedTanka && tankaCapacidade > 0 && (_jsxs("p", { className: "text-xs text-muted-foreground", children: ["Volume dispon\u00EDvel: ", formatVolume(tankaVolumeDisponivel), " L"] })), volumeExcedido && (_jsx("p", { className: "text-xs text-red-600", children: "\u26A0 Capacidade dispon\u00EDvel do tanka excedida!" }))] })] })), isDestinoEstoqueEmbalado(tipo) && (_jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-3xl", children: [_jsx(IntegerField, { label: preserveEntryMass
                            ? `Quantidade Total (${unidadeLabel}) *`
                            : "Volume Total (L) *", value: destino.volume_total ?? destino.volume ?? "", onChange: (v) => updateField("volume_total", v), readOnly: readOnly || faltaDensidade, decimals: 3 }), _jsx(IntegerField, { label: preserveEntryMass
                            ? `Quantidade por Embalagem (${unidadeLabel}) *`
                            : "Volume por Embalagem (L) *", value: destino.volume_por_embalagem, onChange: (v) => updateField("volume_por_embalagem", v), readOnly: readOnly || faltaDensidade, decimals: 3 }), _jsx(IntegerField, { label: "Qtd. Embalagens *", value: qtdEmbalagensExibida, onChange: (v) => {
                            const qtd = Math.max(0, Math.round(Number(v) || 0));
                            const volPor = roundVolume(destino.volume_por_embalagem || 0);
                            const volAtual = roundVolume(destino.volume_total ?? destino.volume ?? 0);
                            const qtdAtual = qtdEmbalagensFromVolume(volAtual, volPor);
                            // Só expande o volume quando a contagem muda.
                            // IBC parcial (411 L / 1.000 L) já é 1 — blur não pode virar 1.000 L.
                            if (volPor > 0 && qtd > 0 && qtd !== qtdAtual) {
                                updateField("volume_total", roundVolume(qtd * volPor));
                            }
                            else {
                                const updated = {
                                    ...destino,
                                    quantidade_embalagens: qtd > 0 ? qtd : qtdAtual,
                                };
                                recalc(updated);
                                onChange(updated);
                            }
                        }, readOnly: readOnly || faltaDensidade, decimals: 0 })] })), tipo && (_jsx("div", { className: "flex justify-end pt-1 border-t border-border/60", children: _jsxs("span", { className: "text-xs text-muted-foreground", children: [preserveEntryMass ? "Quantidade deste destino:" : "Volume deste destino:", " ", _jsx("span", { className: "font-medium text-primary", children: preserveEntryMass
                                ? `${formatMass(destino.volume_total || 0)} ${unidadeLabel}`
                                : `${formatVolume(destino.volume_total || 0)} L` })] }) }))] }));
}
function Field({ label, value, onChange, placeholder, readOnly, hint }) {
    return (_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: label }), _jsx(Input, { value: value || "", onChange: (e) => onChange(e.target.value), placeholder: placeholder, disabled: readOnly, className: INPUT_EDITABLE }), hint ? (_jsx("p", { className: "text-[11px] font-medium leading-tight text-red-600", children: hint })) : null] }));
}
function IntegerField({ label, value, onChange, readOnly, decimals = 0 }) {
    return (_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: label }), _jsx(NumberInputBr, { decimals: decimals, trimTrailingZeros: decimals > 0, value: value ?? "", onChange: (v) => onChange(v === "" ? "" : roundVolume(v)), placeholder: "0", disabled: readOnly, className: INPUT_EDITABLE })] }));
}
