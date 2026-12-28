import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { Input } from "@shared/components/ui/input";
import { Label } from "@shared/components/ui/label";
import { Button } from "@shared/components/ui/button";
import { AlertCircle, Check, CheckCircle2, ChevronDown, ChevronUp, Plus, Trash2, } from "lucide-react";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import NumberInputBr from "@transbordo/components/NumberInputBr";
import { formatVolume, formatMass, parseDensidade, roundVolume, roundMass, } from "@transbordo/lib/format";
import { litrosToGal, saldoKgToLitros } from "@transbordo/lib/conversao";
import { isEstoqueEmbalado, normalizeUnidadeEntrada, } from "@transbordo/lib/estoqueSaldo";
const TIPOS_ORIGEM = [
    { value: "entrada", label: "Entrada (Estoque)" },
    { value: "tanka", label: "Tanka" },
    { value: "vasilhame", label: "Vasilhame" },
    { value: "embalado", label: "Embalado" },
];
/** Tipos disponíveis na lista suspensa (entrada só via fluxo travado da entrada). */
const TIPOS_ORIGEM_SELECIONAVEIS = TIPOS_ORIGEM.filter((t) => t.value !== "entrada");
function formatQtd(valor, unidade) {
    const um = normalizeUnidadeEntrada(unidade);
    if (um === "kg" || um === "lb")
        return formatMass(valor);
    return formatVolume(valor);
}
function labelUnidade(unidade) {
    const um = normalizeUnidadeEntrada(unidade);
    if (um === "kg")
        return "kg";
    if (um === "lb")
        return "lb";
    if (um === "gal")
        return "gal";
    return "L";
}
function buildLotesRetirados(lotesDisponiveis = [], previous = [], { fallbackVolume = 0, fallbackLote = "" } = {}) {
    const prevByLote = new Map((previous || []).map((l) => [(l.lote || "").trim(), l]));
    const hasPrev = (previous || []).some((l) => roundVolume(l.volume_retirado || 0) > 0);
    const fallbackKey = (fallbackLote || "").trim();
    const fbVol = roundVolume(fallbackVolume);
    return (lotesDisponiveis || []).map((l, i) => {
        const key = (l.lote || "").trim();
        const prev = prevByLote.get(key);
        const saldo = roundVolume(l.quantidade_l || l.saldo_disponivel || 0);
        let volume = roundVolume(prev?.volume_retirado || 0);
        if (!hasPrev && fbVol > 0) {
            if (fallbackKey ? key === fallbackKey : i === 0) {
                volume = fbVol;
            }
        }
        return {
            lote: l.lote || "",
            saldo_disponivel: saldo,
            volume_retirado: volume,
            bloqueado: Boolean(l.bloqueado || prev?.bloqueado),
            estoque_produtos_id: l.estoque_produtos_id ?? prev?.estoque_produtos_id ?? null,
        };
    });
}
export default function OrigemCard({ index, origem, entradaOptions = [], tankaOptions = [], vasilhameOptions = [], embaladoOptions = [], densidade, onChange, onDensidadeResolved, onRemove, readOnly, collapsed = false, onToggleCollapse, volumeDestinado = 0, destinosCount = 0, onAddDestino, children, lockOrigem = false, lockOrigemTipo = false, }) {
    const tipoOrigem = origem.tipo_origem || "";
    const origemLocked = readOnly || lockOrigem;
    const origemTipoLocked = origemLocked || lockOrigemTipo;
    const sourceOptions = tipoOrigem === "entrada"
        ? entradaOptions
        : tipoOrigem === "tanka"
            ? tankaOptions
            : tipoOrigem === "vasilhame"
                ? vasilhameOptions
                : tipoOrigem === "embalado"
                    ? embaladoOptions
                    : [];
    const selectedSource = sourceOptions.find((s) => s.id === origem.entrada_id);
    const isEntradaLocked = tipoOrigem === "entrada" &&
        !!origem.entrada_id &&
        !selectedSource;
    const isEmbaladoOrigem = tipoOrigem === "embalado" ||
        isEstoqueEmbalado(selectedSource) ||
        Boolean(origem.embalado);
    const lotesDisponiveis = selectedSource?.lotes_disponiveis ||
        origem.lotes_disponiveis ||
        [];
    // Tanka: sempre rastreia por lote (mesmo com 1 lote) para bloquear overdraw.
    const forceLotesTanka = tipoOrigem === "tanka" && lotesDisponiveis.length >= 1;
    const isMultiLote = lotesDisponiveis.length > 1 || forceLotesTanka;
    const lotesRetirados = isMultiLote
        ? buildLotesRetirados(lotesDisponiveis, origem.lotes_retirados, {
            fallbackVolume: origem.volume_retirado || 0,
            fallbackLote: origem.lote || "",
        })
        : [];
    const saldoDisponivel = selectedSource?.saldo_atual ?? origem.saldo_disponivel ?? 0;
    // Unidade do estoque (persistência). UI operacional de embalado é sempre L.
    const unidadeEntrada = selectedSource?.unidade_medida ||
        origem.unidade_medida ||
        (isEmbaladoOrigem ? "kg" : "L");
    const densOk = Number(densidade) > 0;
    const faltaDensidadeEmbalado = isEmbaladoOrigem && !densOk;
    // Embalado: quantidade sempre em L (igual aos demais tipos).
    const unidadeMedida = isEmbaladoOrigem
        ? "L"
        : selectedSource?.unidade_medida || "L";
    const unidadeLabel = labelUnidade(unidadeMedida);
    const volumeRetirado = roundVolume(isMultiLote
        ? lotesRetirados.reduce((s, l) => s + (l.volume_retirado || 0), 0)
        : origem.volume_retirado || 0);
    const massaRetirada = densOk
        ? roundMass(volumeRetirado * densidade)
        : roundMass(origem.massa_retirada || 0);
    // Opções já chegam em L (adjustOptionsForOrigem). Sem densidade no embalado, saldo 0.
    const saldoOperacional = faltaDensidadeEmbalado
        ? 0
        : unidadeMedida === "kg" && densOk
            ? saldoKgToLitros(saldoDisponivel, densidade, selectedSource)
            : roundVolume(saldoDisponivel);
    const saldoRestanteOp = Math.max(0, saldoOperacional - volumeRetirado);
    const saldoRestanteKg = densOk
        ? roundMass(saldoRestanteOp * densidade)
        : 0;
    const saldoRestanteEntrada = normalizeUnidadeEntrada(unidadeEntrada) === "gal"
        ? formatVolume(litrosToGal(saldoRestanteOp))
        : formatMass(saldoRestanteKg);
    const handleTipoChange = (label, item) => {
        onChange({
            ...origem,
            tipo_origem: item?.value || "",
            entrada_id: "",
            entrada_codigo: "",
            lote: "",
            volume_retirado: 0,
            massa_retirada: 0,
            saldo_restante: 0,
            saldo_disponivel: 0,
            unidade_medida: undefined,
            embalado: item?.value === "embalado",
            lotes_disponiveis: undefined,
            lotes_retirados: undefined,
        });
    };
    const handleSourceChange = (label, item) => {
        if (item) {
            if (item.bloqueado || item.disabled) {
                // Mantém a opção visível, mas impede seleção de lote bloqueado.
                window.alert?.("Este lote está bloqueado e não pode ser utilizado em uma operação de transbordo.");
                return;
            }
            const emb = isEstoqueEmbalado(item) || tipoOrigem === "embalado";
            // Preserva UOM do estoque (kg/lb) para persistência; saldo da opção já vem em L.
            const unid = item.unidade_medida || (emb ? "kg" : "L");
            const saldo = item.saldo_atual || 0;
            const densHint = parseDensidade(item.densidade) ||
                parseDensidade(item.lotes?.[0]?.densidade) ||
                parseDensidade(item.lotes_disponiveis?.[0]?.densidade) ||
                0;
            const densEfetiva = densHint > 0 ? densHint : Number(densidade) || 0;
            const semDens = emb && !(densEfetiva > 0);
            const saldoOp = semDens
                ? 0
                : unid === "kg" && !emb && densEfetiva > 0
                    ? saldoKgToLitros(saldo, densEfetiva, item)
                    : roundVolume(saldo);
            const lotes = item.lotes_disponiveis || [];
            const isTanka = tipoOrigem === "tanka";
            const multi = lotes.length > 1 || (isTanka && lotes.length >= 1);
            const lotesRet = multi ? buildLotesRetirados(lotes) : undefined;
            if (densHint > 0 && typeof onDensidadeResolved === "function") {
                onDensidadeResolved(densHint);
            }
            onChange({
                ...origem,
                entrada_id: item.id,
                entrada_codigo: label,
                lote: multi ? lotes[0]?.lote || "" : item.lote || "",
                saldo_disponivel: saldoOp,
                unidade_medida: unid,
                embalado: emb,
                lotes_disponiveis: multi ? lotes : undefined,
                lotes_retirados: lotesRet,
                volume_retirado: 0,
                massa_retirada: 0,
                saldo_restante: saldoOp,
                estoque_produtos_id: item.estoque_produtos_id || null,
                bloqueado: Boolean(item.bloqueado),
            });
        }
    };
    const handleVolumeChange = (val) => {
        const v = roundVolume(val);
        const massa = densOk ? roundMass(v * densidade) : 0;
        onChange({
            ...origem,
            volume_retirado: v,
            massa_retirada: massa,
            saldo_restante: Math.max(0, saldoOperacional - v),
            unidade_medida: unidadeEntrada,
            embalado: isEmbaladoOrigem,
            lotes_retirados: undefined,
        });
    };
    const handleLoteVolumeChange = (loteIdx, val) => {
        const target = lotesRetirados[loteIdx];
        if (target?.bloqueado) {
            return;
        }
        const v = roundVolume(val);
        const next = lotesRetirados.map((l, i) => i === loteIdx ? { ...l, volume_retirado: v } : l);
        const total = roundVolume(next.reduce((s, l) => s + (l.volume_retirado || 0), 0));
        const firstWithVol = next.find((l) => (l.volume_retirado || 0) > 0);
        const massa = densOk ? roundMass(total * densidade) : 0;
        onChange({
            ...origem,
            lotes_disponiveis: lotesDisponiveis,
            lotes_retirados: next,
            volume_retirado: total,
            massa_retirada: massa,
            lote: firstWithVol?.lote || next[0]?.lote || origem.lote || "",
            saldo_restante: Math.max(0, saldoOperacional - total),
            unidade_medida: unidadeEntrada,
            embalado: isEmbaladoOrigem,
        });
    };
    const excedeuSaldo = volumeRetirado > saldoOperacional;
    const excedeuLote = lotesRetirados.some((l) => roundVolume(l.volume_retirado) > roundVolume(l.saldo_disponivel));
    const usouLoteBloqueado = Boolean(origem.bloqueado && volumeRetirado > 0) ||
        lotesRetirados.some((l) => l.bloqueado && roundVolume(l.volume_retirado) > 0);
    const tipoValue = TIPOS_ORIGEM.find((t) => t.value === tipoOrigem)?.label || "";
    const volumeDestinadoL = roundVolume(volumeDestinado);
    const volumeDiffOrigem = Math.abs(volumeRetirado - volumeDestinadoL);
    const origemBalanceada = volumeRetirado > 0 && volumeDiffOrigem === 0 && destinosCount > 0;
    const volumePendenteOrigem = roundVolume(volumeRetirado - volumeDestinadoL);
    // Critérios alinhados à validação de submit em TransbordoModal.
    const origemPreenchida = !!tipoOrigem &&
        !!origem.entrada_id &&
        volumeRetirado > 0 &&
        !excedeuSaldo &&
        !excedeuLote &&
        !usouLoteBloqueado;
    const origemNumero = `ORIGEM ${String(index + 1).padStart(2, "0")}`;
    const origemTitulo = origem.entrada_codigo || origemNumero;
    const loteResumo = isMultiLote
        ? lotesRetirados
            .filter((l) => (l.volume_retirado || 0) > 0)
            .map((l) => l.lote || "—")
            .join(", ") || "—"
        : origem.lote || "—";
    const collapseControls = (_jsxs("div", { className: "flex items-center gap-2 shrink-0", onClick: (e) => e.stopPropagation(), onKeyDown: (e) => e.stopPropagation(), children: [onToggleCollapse && (_jsx("button", { type: "button", onClick: onToggleCollapse, className: "text-muted-foreground hover:text-foreground transition-colors p-1", title: collapsed ? "Expandir origem" : "Recolher origem", "aria-label": collapsed ? "Expandir origem" : "Recolher origem", children: collapsed ? (_jsx(ChevronDown, { className: "w-4 h-4" })) : (_jsx(ChevronUp, { className: "w-4 h-4" })) })), !readOnly && !lockOrigem && !lockOrigemTipo && !isEntradaLocked && (_jsx("button", { type: "button", onClick: onRemove, className: "text-red-400 hover:text-red-600 transition-colors p-1", title: "Excluir origem", "aria-label": "Excluir origem", children: _jsx(Trash2, { className: "w-4 h-4" }) }))] }));
    const origemHeaderCollapsed = (_jsxs("div", { className: "flex items-start justify-between gap-3", children: [_jsxs("div", { className: "min-w-0 flex-1 space-y-1", children: [_jsxs("div", { className: "flex items-center gap-1.5", children: [origemPreenchida && origemBalanceada && (_jsx(Check, { className: "w-3.5 h-3.5 text-green-600 shrink-0", "aria-hidden": true })), _jsx("span", { className: "text-sm font-semibold text-primary", children: origemNumero })] }), _jsx("p", { className: "text-sm text-foreground/90 truncate", children: [
                            origem.entrada_codigo || null,
                            loteResumo !== "—" ? loteResumo : null,
                        ]
                            .filter(Boolean)
                            .join(" • ") || "Origem não configurada" }), _jsxs("p", { className: "text-xs text-muted-foreground", children: [formatQtd(volumeRetirado, unidadeMedida), " ", unidadeLabel, " retirados \u2022", " ", formatQtd(volumeDestinadoL, unidadeMedida), " ", unidadeLabel, " destinados", destinosCount > 0
                                ? ` • ${destinosCount} destino${destinosCount === 1 ? "" : "s"}`
                                : "", volumePendenteOrigem > 0
                                ? ` • ${formatQtd(volumePendenteOrigem, unidadeMedida)} ${unidadeLabel} pendentes`
                                : ""] })] }), collapseControls] }));
    const origemHeaderExpanded = (_jsxs("div", { className: "flex items-start justify-between gap-3", children: [_jsx("div", { className: "min-w-0 flex-1 space-y-0.5", children: _jsxs("div", { className: "flex flex-wrap items-center gap-x-3 gap-y-1", children: [_jsxs("span", { className: "inline-flex items-center gap-1.5 text-sm font-semibold text-primary", children: [origemPreenchida && origemBalanceada && (_jsx(Check, { className: "w-3.5 h-3.5 text-green-600 shrink-0", "aria-hidden": true })), origemNumero] }), origem.entrada_codigo && (_jsxs("span", { className: "text-xs text-muted-foreground truncate", children: [origemTitulo, tipoValue ? ` · ${tipoValue}` : ""] }))] }) }), collapseControls] }));
    const multiLoteFields = isMultiLote && (_jsxs("div", { className: "col-span-full space-y-2", children: [_jsx(Label, { children: "Lotes dispon\u00EDveis" }), _jsx("div", { className: "rounded-md border border-border bg-card divide-y divide-border", children: lotesRetirados.map((l, i) => {
                    const excedeu = roundVolume(l.volume_retirado) > roundVolume(l.saldo_disponivel);
                    const loteBloqueado = Boolean(l.bloqueado);
                    return (_jsxs("div", { className: `grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 ${loteBloqueado ? "opacity-60" : ""}`, children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { className: "text-xs text-muted-foreground", children: "Lote \u2014 Quantidade" }), _jsx(Input, { value: `${l.lote || "—"} — ${formatQtd(l.saldo_disponivel, unidadeMedida)} ${unidadeLabel}${loteBloqueado ? " — Bloqueado" : ""}`, disabled: true, className: "bg-muted/40 font-medium" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsxs(Label, { className: "text-xs text-muted-foreground", children: ["Quantidade Retirada (", unidadeLabel, ") *"] }), _jsx(NumberInputBr, { decimals: 3, trimTrailingZeros: true, min: 0, max: l.saldo_disponivel || 0, value: l.volume_retirado || "", onChange: (v) => handleLoteVolumeChange(i, v), placeholder: "0", disabled: origemLocked || faltaDensidadeEmbalado || loteBloqueado, className: "bg-card" }), loteBloqueado && (_jsx("p", { className: "text-xs text-red-600", children: "Este lote est\u00E1 bloqueado e n\u00E3o pode ser utilizado em uma opera\u00E7\u00E3o de transbordo." })), excedeu && !loteBloqueado && (_jsxs("p", { className: "text-xs text-red-600", children: ["\u26A0 Superior ao saldo do lote (", formatQtd(l.saldo_disponivel, unidadeMedida), " ", unidadeLabel, ")"] }))] })] }, `${l.lote || "lote"}-${i}`));
                }) }), _jsxs("div", { className: "flex flex-wrap items-center gap-4 text-xs", children: [_jsxs("span", { className: "text-muted-foreground", children: ["Total retirado:", " ", _jsxs("span", { className: "font-medium text-primary", children: [formatQtd(volumeRetirado, unidadeMedida), " ", unidadeLabel] })] }), _jsxs("span", { className: "text-muted-foreground", children: ["Saldo restante:", " ", _jsxs("span", { className: "font-medium text-green-700", children: [formatQtd(saldoRestanteOp, unidadeMedida), " ", unidadeLabel] })] })] })] }));
    const destinosSection = (_jsxs("div", { className: "space-y-3 pt-4 mt-1 border-t border-primary/15", children: [_jsxs("div", { className: "flex items-center justify-between gap-3", children: [_jsx("h4", { className: "text-xs font-semibold uppercase tracking-wide text-primary/80", children: "Destinos" }), !readOnly && onAddDestino && (_jsxs(Button, { type: "button", variant: "outline", size: "sm", onClick: onAddDestino, className: "h-8", children: [_jsx(Plus, { className: "w-3.5 h-3.5 mr-1" }), "Adicionar destino"] }))] }), _jsx("div", { className: "rounded-lg border border-dashed border-primary/25 bg-muted/30 p-3 space-y-2.5", children: destinosCount === 0 ? (_jsx("p", { className: "text-sm text-muted-foreground py-3 px-2 text-center", children: "Nenhum destino nesta origem." })) : (children) })] }));
    const resumoOrigem = volumeRetirado > 0 || destinosCount > 0 ? (_jsxs("div", { className: `rounded-md border px-3 py-3 space-y-2 ${volumeRetirado > 0 && destinosCount > 0
            ? origemBalanceada
                ? "border-green-200 bg-green-50/40"
                : "border-amber-200 bg-amber-50/40"
            : "border-border/70 bg-muted/20"}`, children: [_jsx("p", { className: "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground", children: "Resumo da origem" }), _jsxs("div", { className: "grid grid-cols-3 gap-2 text-sm", children: [_jsxs("div", { children: [_jsx("p", { className: "text-[11px] text-muted-foreground", children: "Retirado" }), _jsxs("p", { className: "font-semibold tabular-nums", children: [formatQtd(volumeRetirado, unidadeMedida), " ", unidadeLabel] })] }), _jsxs("div", { children: [_jsx("p", { className: "text-[11px] text-muted-foreground", children: "Destinado" }), _jsxs("p", { className: "font-semibold tabular-nums", children: [formatQtd(volumeDestinadoL, unidadeMedida), " ", unidadeLabel] })] }), _jsxs("div", { children: [_jsx("p", { className: "text-[11px] text-muted-foreground", children: "Diferen\u00E7a" }), _jsxs("p", { className: `font-semibold tabular-nums ${volumeRetirado > 0 && destinosCount > 0
                                    ? origemBalanceada
                                        ? "text-green-700"
                                        : "text-amber-700"
                                    : ""}`, children: [formatQtd(volumeDiffOrigem, unidadeMedida), " ", unidadeLabel] })] })] }), volumeRetirado > 0 && destinosCount > 0 && (_jsx("div", { className: "pt-1", children: origemBalanceada ? (_jsxs("div", { className: "inline-flex items-center gap-1.5 text-xs font-medium text-green-700", children: [_jsx(CheckCircle2, { className: "w-3.5 h-3.5" }), "Origem balanceada"] })) : (_jsxs("div", { className: "space-y-0.5", children: [_jsxs("div", { className: "inline-flex items-center gap-1.5 text-xs font-medium text-amber-700", children: [_jsx(AlertCircle, { className: "w-3.5 h-3.5" }), "Diverg\u00EAncia"] }), _jsx("p", { className: "text-xs text-muted-foreground", children: volumePendenteOrigem > 0
                                ? `${formatQtd(volumePendenteOrigem, unidadeMedida)} ${unidadeLabel} ainda não destinados`
                                : `${formatQtd(Math.abs(volumePendenteOrigem), unidadeMedida)} ${unidadeLabel} destinados a mais` })] })) }))] })) : null;
    if (collapsed) {
        return (_jsx("div", { className: `rounded-xl border-2 border-primary/20 bg-card px-4 py-3.5 shadow-sm ${onToggleCollapse ? "cursor-pointer hover:border-primary/35 hover:bg-muted/20 transition-colors" : ""}`, onClick: onToggleCollapse, role: onToggleCollapse ? "button" : undefined, tabIndex: onToggleCollapse ? 0 : undefined, onKeyDown: onToggleCollapse
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onToggleCollapse();
                    }
                }
                : undefined, children: origemHeaderCollapsed }));
    }
    const fieldsLocked = isEntradaLocked && (_jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Tipo de Origem" }), _jsx(Input, { value: "Entrada (Estoque)", disabled: true, className: "bg-card font-medium text-primary" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Origem" }), _jsx(Input, { value: origem.entrada_codigo || "", disabled: true, className: "bg-card font-medium" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Lote" }), _jsx(Input, { value: origem.lote || "", disabled: true, className: "bg-card" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsxs(Label, { children: ["Saldo Dispon\u00EDvel (", unidadeLabel, ")"] }), _jsx(Input, { value: formatQtd(origem.saldo_disponivel || 0, unidadeMedida), disabled: true, className: "bg-muted/40" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsxs(Label, { children: ["Quantidade Retirada (", unidadeLabel, ")"] }), _jsx(NumberInputBr, { decimals: 3, trimTrailingZeros: true, min: 0, value: origem.volume_retirado ?? "", onChange: (v) => handleVolumeChange(v), disabled: origemLocked || faltaDensidadeEmbalado, className: "bg-card font-medium text-primary" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsxs(Label, { children: ["Saldo Restante (", unidadeLabel, ")"] }), _jsx(Input, { value: formatQtd(origem.saldo_restante ?? saldoRestanteOp, unidadeMedida), disabled: true, className: "bg-card font-medium text-green-600" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Massa Correspondente (kg)" }), _jsx(Input, { value: formatMass(massaRetirada), disabled: true, className: "bg-card font-medium" })] })] }));
    const labelOrigemSource = tipoOrigem === "tanka"
        ? "Tanka *"
        : tipoOrigem === "vasilhame"
            ? "Vasilhame *"
            : tipoOrigem === "embalado"
                ? "Embalado *"
                : "Origem *";
    const placeholderOrigemSource = tipoOrigem === "tanka"
        ? "Selecionar tanka"
        : tipoOrigem === "vasilhame"
            ? "Selecionar vasilhame"
            : tipoOrigem === "embalado"
                ? "Selecionar embalado"
                : tipoOrigem
                    ? "Selecionar origem"
                    : "Selecione um tipo primeiro";
    const fieldsNormal = !isEntradaLocked && (_jsxs(_Fragment, { children: [_jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-3", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Tipo de Origem *" }), _jsx(SearchableSelect, { value: tipoValue, onChange: handleTipoChange, options: TIPOS_ORIGEM_SELECIONAVEIS, getOptionLabel: (t) => t.label, getOptionValue: (t) => t.value, placeholder: "Selecionar tipo", disabled: origemTipoLocked, inputClassName: "bg-card" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: labelOrigemSource }), _jsx(SearchableSelect, { value: origem.entrada_codigo || "", onChange: handleSourceChange, options: sourceOptions, getOptionLabel: (s) => s.display_label || "", getOptionValue: (s) => s.id, placeholder: placeholderOrigemSource, disabled: origemLocked || !tipoOrigem, inputClassName: "bg-card", isOptionDisabled: (s) => Boolean(s?.bloqueado || s?.disabled) })] }), isMultiLote ? (multiLoteFields) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Lote (auto)" }), _jsx(Input, { value: `${origem.lote || ""}${selectedSource?.bloqueado || origem.bloqueado ? " — Bloqueado" : ""}`, disabled: true, className: "bg-card" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsxs(Label, { children: ["Quantidade Retirada (", unidadeLabel, ") *"] }), _jsx(NumberInputBr, { decimals: 3, trimTrailingZeros: true, min: 0, value: origem.volume_retirado || "", onChange: (v) => handleVolumeChange(v), placeholder: "0", disabled: origemLocked ||
                                            faltaDensidadeEmbalado ||
                                            Boolean(selectedSource?.bloqueado || origem.bloqueado), className: "bg-card" }), (selectedSource?.bloqueado || origem.bloqueado) && (_jsx("p", { className: "text-xs text-red-600", children: "Este lote est\u00E1 bloqueado e n\u00E3o pode ser utilizado em uma opera\u00E7\u00E3o de transbordo." })), (excedeuSaldo || excedeuLote) && !(selectedSource?.bloqueado || origem.bloqueado) && (_jsxs("p", { className: "text-xs text-red-600", children: ["\u26A0 Quantidade superior ao saldo dispon\u00EDvel (", formatQtd(saldoOperacional, unidadeMedida), " ", unidadeLabel, ")"] }))] })] })), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Massa Correspondente (kg)" }), _jsx(Input, { value: formatMass(massaRetirada), disabled: true, className: "bg-card font-medium" })] })] }), !isMultiLote && (_jsxs("div", { className: "flex items-center gap-4 text-xs", children: [_jsxs("span", { className: "text-muted-foreground", children: ["Saldo restante:", " ", _jsxs("span", { className: "font-medium text-green-700", children: [formatQtd(saldoRestanteOp, unidadeMedida), " ", unidadeLabel] })] }), isEmbaladoOrigem && densOk && (_jsxs("span", { className: "text-muted-foreground", children: ["/", " ", _jsxs("span", { className: "font-medium text-green-700", children: [saldoRestanteEntrada, " ", labelUnidade(unidadeEntrada)] })] }))] }))] }));
    return (_jsxs("div", { className: "rounded-xl border-2 border-primary/25 bg-card p-5 space-y-4 shadow-sm ring-1 ring-primary/5", children: [origemHeaderExpanded, faltaDensidadeEmbalado && (_jsxs("div", { className: "flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900", children: [_jsx(AlertCircle, { className: "mt-0.5 h-4 w-4 shrink-0", "aria-hidden": true }), _jsx("p", { children: "Produto embalado sem densidade cadastrada. Cadastre a densidade do produto para informar a quantidade em litros (L) e registrar o transbordo." })] })), fieldsLocked, fieldsNormal, destinosSection, resumoOrigem] }));
}
