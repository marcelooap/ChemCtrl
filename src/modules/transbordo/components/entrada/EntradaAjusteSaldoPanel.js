import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { AlertCircle, Plus } from "lucide-react";
import { Label } from "@shared/components/ui/label";
import { Button } from "@shared/components/ui/button";
import NumberInputBr from "@transbordo/components/NumberInputBr";
import { formatQuantidade, roundVolume } from "@transbordo/lib/format";
import { deltaEntradaParaLitros, sumDeltaAlocacoesLitros, } from "@transbordo/lib/entradaAjusteSaldo";
function Metric({ label, value, unidade, emphasis = false, tone = "default" }) {
    const toneClass = tone === "danger"
        ? "text-red-700"
        : tone === "warning"
            ? "text-amber-700"
            : tone === "success"
                ? "text-emerald-700"
                : "text-foreground";
    return (_jsxs("div", { className: `rounded-lg border px-3 py-2 ${emphasis ? "bg-blue-50/80 border-blue-200" : "bg-muted/30 border-border"}`, children: [_jsx("p", { className: "text-[11px] uppercase tracking-wide text-muted-foreground", children: label }), _jsxs("p", { className: `text-sm font-semibold tabular-nums ${toneClass}`, children: [formatQuantidade(value), " ", unidade] })] }));
}
/**
 * Painel de ajuste de saldos remanescentes na edição de entrada.
 */
export default function EntradaAjusteSaldoPanel({ resumo, quantidadeNova, alocacoes, onChangeAlocacao, onAddNovoTanque, readOnly = false, manterNaOrigem = false, onChangeManterNaOrigem, }) {
    if (!resumo)
        return null;
    const { quantidade, movimentado, disponivel, disponivelOrigem, disponivelPatio, unidade, emLitros, densidade, minimoPermitido, } = resumo;
    const qtdNova = Number(quantidadeNova) || 0;
    const delta = roundVolume(qtdNova - (Number(quantidade) || 0));
    const deltaL = deltaEntradaParaLitros(delta, {
        emLitros,
        dens: densidade,
    });
    const alocadoL = sumDeltaAlocacoesLitros(alocacoes);
    const origemDispL = deltaEntradaParaLitros(disponivelOrigem, {
        emLitros,
        dens: densidade,
    });
    let restanteL = deltaL - alocadoL;
    if (deltaL < 0) {
        const absorvidoOrigem = Math.min(-deltaL, Math.max(0, origemDispL));
        restanteL = deltaL + absorvidoOrigem - alocadoL;
    }
    if (deltaL > 0 && manterNaOrigem) {
        restanteL = Math.min(0, restanteL);
    }
    const abaixoDoMinimo = qtdNova > 0 && qtdNova + 1e-9 < (Number(minimoPermitido) || 0);
    const temDelta = Math.abs(delta) > 0.05;
    const um = unidade || (emLitros ? "L" : "kg");
    return (_jsxs("div", { className: "space-y-3 rounded-xl border border-border bg-card/40 p-3", children: [_jsxs("div", { children: [_jsx("p", { className: "text-sm font-medium text-foreground", children: "Saldos e ajuste de quantidade" }), _jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: "Transbordos vinculados n\u00E3o bloqueiam a edi\u00E7\u00E3o. S\u00F3 saldos ainda no p\u00E1tio (ou dispon\u00EDveis na origem) podem ser ajustados." })] }), _jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 gap-2", children: [_jsx(Metric, { label: "Quantidade original", value: quantidade, unidade: um }), _jsx(Metric, { label: "Quantidade atualizada", value: qtdNova || quantidade, unidade: um, emphasis: true }), _jsx(Metric, { label: "J\u00E1 movimentado", value: movimentado, unidade: um, tone: "warning" }), _jsx(Metric, { label: "Dispon\u00EDvel no p\u00E1tio", value: disponivelPatio, unidade: um, tone: "success" }), _jsx(Metric, { label: "Dispon\u00EDvel na origem", value: disponivelOrigem, unidade: um }), _jsx(Metric, { label: "Saldo total dispon\u00EDvel", value: disponivel, unidade: um })] }), temDelta && (_jsxs("div", { className: `flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${abaixoDoMinimo
                    ? "bg-red-50 border-red-200 text-red-800"
                    : Math.abs(restanteL) > 0.05
                        ? "bg-amber-50 border-amber-200 text-amber-900"
                        : "bg-emerald-50 border-emerald-200 text-emerald-800"}`, children: [_jsx(AlertCircle, { className: "w-4 h-4 shrink-0 mt-0.5" }), _jsxs("div", { className: "space-y-1", children: [_jsxs("p", { children: [delta > 0 ? "Volume adicional" : "Redução", ":", " ", _jsxs("strong", { children: [formatQuantidade(Math.abs(delta)), " ", um] }), !emLitros && densidade > 0 && (_jsxs("span", { className: "text-muted-foreground", children: [" ", "(\u2248 ", formatQuantidade(Math.abs(deltaL)), " L)"] }))] }), abaixoDoMinimo ? (_jsxs("p", { children: ["M\u00EDnimo permitido: ", formatQuantidade(minimoPermitido), " ", um, " ", "(volume j\u00E1 movimentado)."] })) : Math.abs(restanteL) > 0.05 ? (_jsxs("p", { children: ["Ainda falta ", deltaL > 0 ? "alocar" : "remover", " ", _jsxs("strong", { children: [formatQuantidade(Math.abs(restanteL)), " L"] }), " nos itens do p\u00E1tio", deltaL > 0 && manterNaOrigem
                                        ? " (ou manter na origem)."
                                        : "."] })) : (_jsx("p", { children: "Aloca\u00E7\u00E3o fechada. Pode salvar o ajuste." }))] })] })), deltaL > 0 && typeof onChangeManterNaOrigem === "function" && (_jsxs("label", { className: "flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none", children: [_jsx("input", { type: "checkbox", className: "rounded border-border", checked: !!manterNaOrigem, disabled: readOnly, onChange: (e) => onChangeManterNaOrigem(e.target.checked) }), "Manter volume n\u00E3o alocado dispon\u00EDvel na origem (para novo transbordo)"] })), (alocacoes || []).length > 0 && (_jsxs("div", { className: "space-y-2", children: [_jsx(Label, { className: "text-xs", children: "Itens dispon\u00EDveis no p\u00E1tio" }), _jsx("div", { className: "space-y-2", children: alocacoes.map((item) => (_jsxs("div", { className: "grid grid-cols-[1fr_auto_auto] gap-2 items-end rounded-lg border border-border bg-background px-3 py-2", children: [_jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "text-sm font-medium truncate", children: item.label }), _jsxs("p", { className: "text-[11px] text-muted-foreground", children: ["Atual: ", formatQuantidade(item.volume_atual), " L", item.lote ? ` · Lote ${item.lote}` : "", item.kind === "tanka" ? " · Tanka" : ""] })] }), _jsxs("div", { className: "w-[120px] space-y-1", children: [_jsx(Label, { className: "text-[11px]", children: "Novo volume (L)" }), _jsx(NumberInputBr, { value: item.volume_novo, onChange: (v) => onChangeAlocacao(item.id, v === "" ? "" : Number(v)), decimals: 3, disabled: readOnly, className: "h-8 bg-card", min: 0, max: item.capacidade || undefined })] }), _jsxs("div", { className: "w-[72px] text-right pb-1", children: [_jsx("p", { className: "text-[11px] text-muted-foreground", children: "\u0394" }), _jsx("p", { className: `text-xs font-medium tabular-nums ${roundVolume((Number(item.volume_novo) || 0) -
                                                (Number(item.volume_atual) || 0)) >= 0
                                                ? "text-emerald-700"
                                                : "text-amber-700"}`, children: formatQuantidade(roundVolume((Number(item.volume_novo) || 0) -
                                                (Number(item.volume_atual) || 0))) })] })] }, item.id))) })] })), !readOnly && temDelta && delta > 0 && typeof onAddNovoTanque === "function" && (_jsxs(Button, { type: "button", variant: "outline", size: "sm", className: "gap-1.5", onClick: onAddNovoTanque, children: [_jsx(Plus, { className: "w-3.5 h-3.5" }), "Adicionar tanque / vasilhame para aloca\u00E7\u00E3o"] })), (alocacoes || []).length === 0 && temDelta && (_jsxs("p", { className: "text-xs text-muted-foreground", children: ["Nenhum item com saldo no p\u00E1tio foi encontrado para esta entrada.", delta > 0
                        ? " Adicione um tanque/vasilhame ou mantenha o volume na origem."
                        : disponivelOrigem > 0
                            ? " A redução será aplicada sobre o saldo ainda disponível na origem."
                            : " Não há saldo remanescente para reduzir."] }))] }));
}
