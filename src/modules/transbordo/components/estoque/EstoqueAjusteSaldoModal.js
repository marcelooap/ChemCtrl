import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { Label } from "@shared/components/ui/label";
import { Textarea } from "@shared/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@shared/components/ui/radio-group";
import NumberInputBr from "@transbordo/components/NumberInputBr";
import { AlertCircle, ArrowDownCircle, ArrowUpCircle } from "lucide-react";
import { formatQuantidade, formatVolume, parseDensidade, roundMass, roundVolume, } from "@transbordo/lib/format";
import { isUnidadeVolumeEntrada } from "@transbordo/lib/estoqueSaldo";
import { listTankas } from "@transbordo/lib/cadastroTankaCentral";
import { TIPO_AJUSTE, TIPO_LOCAL, labelTipoLocal, labelTipoAjuste, listTiposLocaisDisponiveis, listTanquesParaAjuste, listTankasParaAjuste, saldoAtualDoLocal, unidadeDoEstoque, quantidadeParaLitros, validateAjusteManualPayload, persistAjusteManualSaldo, } from "@transbordo/lib/estoqueAjusteManual";
function InfoCell({ label, value }) {
    return (_jsxs("div", { className: "space-y-0.5 min-w-0", children: [_jsx("p", { className: "text-[11px] uppercase tracking-wide text-muted-foreground", children: label }), _jsx("p", { className: "text-sm font-medium text-foreground break-words", children: value || "—" })] }));
}
export default function EstoqueAjusteSaldoModal({ open, onClose, onSuccess, item, locaisSaldo, vasilhames = [], transbordos = [], ajustes = [], }) {
    const [tipoLocal, setTipoLocal] = useState(TIPO_LOCAL.EMBALADO);
    const [tipoAjuste, setTipoAjuste] = useState(TIPO_AJUSTE.AUMENTAR);
    const [quantidade, setQuantidade] = useState("");
    const [volumeAjuste, setVolumeAjuste] = useState("");
    const [massaAjuste, setMassaAjuste] = useState("");
    const [justificativa, setJustificativa] = useState("");
    const [containerId, setContainerId] = useState("");
    const [tankasMaster, setTankasMaster] = useState([]);
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);
    const savingRef = useRef(false);
    const tankasLoadedRef = useRef(false);
    const itemId = item?.id;
    useEffect(() => {
        if (!open || tankasLoadedRef.current)
            return;
        tankasLoadedRef.current = true;
        listTankas()
            .then((rows) => {
            setTankasMaster(Array.isArray(rows) ? rows : []);
        })
            .catch(() => {
            tankasLoadedRef.current = false;
        });
    }, [open]);
    const tiposDisponiveis = useMemo(() => listTiposLocaisDisponiveis(locaisSaldo || {}), [locaisSaldo]);
    const tanques = useMemo(() => listTanquesParaAjuste(item, { vasilhames, transbordos }), [item, vasilhames, transbordos]);
    const tankas = useMemo(() => listTankasParaAjuste(item, {
        vasilhames,
        transbordos,
        ajustes,
        tankasMaster,
    }), [item, vasilhames, transbordos, ajustes, tankasMaster]);
    const containers = tipoLocal === TIPO_LOCAL.TANKA
        ? tankas
        : tipoLocal === TIPO_LOCAL.TANQUE
            ? tanques
            : [];
    const selectedContainer = useMemo(() => containers.find((c) => String(c.id) === String(containerId)) || null, [containers, containerId]);
    const unidade = unidadeDoEstoque(item);
    const isTanque = tipoLocal === TIPO_LOCAL.TANQUE;
    const isUnidadeVolume = isUnidadeVolumeEntrada(unidade);
    const densidadeAtiva = parseDensidade(selectedContainer?.densidade || item?.densidade);
    const saldoLocal = useMemo(() => {
        if (tipoLocal === TIPO_LOCAL.EMBALADO) {
            return saldoAtualDoLocal(locaisSaldo, TIPO_LOCAL.EMBALADO);
        }
        if (selectedContainer) {
            return Number(selectedContainer.saldo_atual) || 0;
        }
        return saldoAtualDoLocal(locaisSaldo, tipoLocal);
    }, [tipoLocal, locaisSaldo, selectedContainer]);
    const volumeAtualTanque = isTanque
        ? roundVolume(Number(selectedContainer?.volume) || 0)
        : 0;
    const volNum = Number(volumeAjuste) || 0;
    const massaNum = Number(massaAjuste) || 0;
    const qtdNum = isTanque
        ? isUnidadeVolume
            ? volNum
            : massaNum
        : Number(quantidade) || 0;
    const canDecrease = saldoLocal > 0.0005;
    const signed = tipoAjuste === TIPO_AJUSTE.AUMENTAR ? qtdNum : -qtdNum;
    const signedVol = tipoAjuste === TIPO_AJUSTE.AUMENTAR ? volNum : -volNum;
    const novoSaldo = Math.max(0, Math.round((saldoLocal + signed) * 1000) / 1000);
    const novoVolumeTanque = Math.max(0, Math.round((volumeAtualTanque + signedVol) * 1000) / 1000);
    const isEntrada = tipoAjuste === TIPO_AJUSTE.AUMENTAR;
    const handleVolumeAjusteChange = (val) => {
        if (val === "") {
            setVolumeAjuste("");
            setMassaAjuste("");
            return;
        }
        setVolumeAjuste(val);
        const v = Number(val);
        if (Number.isFinite(v) && v >= 0) {
            const m = densidadeAtiva > 0 ? roundMass(v * densidadeAtiva) : roundMass(v);
            setMassaAjuste(m);
        }
    };
    useEffect(() => {
        if (!canDecrease && tipoAjuste === TIPO_AJUSTE.DIMINUIR) {
            setTipoAjuste(TIPO_AJUSTE.AUMENTAR);
        }
    }, [canDecrease, tipoAjuste]);
    const liveBlockReason = useMemo(() => {
        if ((tipoLocal === TIPO_LOCAL.TANKA || tipoLocal === TIPO_LOCAL.TANQUE) &&
            containers.length === 0) {
            return `Nenhum ${tipoLocal === TIPO_LOCAL.TANKA ? "Tanka" : "tanque"} vinculado com saldo disponível para este estoque.`;
        }
        if ((tipoLocal === TIPO_LOCAL.TANKA || tipoLocal === TIPO_LOCAL.TANQUE) &&
            !selectedContainer) {
            return tipoLocal === TIPO_LOCAL.TANKA
                ? "Selecione a Tanka que receberá o ajuste."
                : "Selecione o tanque que receberá o ajuste.";
        }
        if (tipoAjuste === TIPO_AJUSTE.DIMINUIR && !canDecrease) {
            return `Não é possível diminuir o saldo em ${labelTipoLocal(tipoLocal)} porque o saldo atual está zerado.`;
        }
        if (qtdNum > 0 || (isTanque && volNum > 0)) {
            if (tipoAjuste === TIPO_AJUSTE.DIMINUIR && qtdNum > saldoLocal + 0.0005) {
                return `A redução (${formatQuantidade(qtdNum)} ${unidade}) é superior ao saldo disponível (${formatQuantidade(saldoLocal)} ${unidade}).`;
            }
            if (isTanque &&
                tipoAjuste === TIPO_AJUSTE.DIMINUIR &&
                volNum > volumeAtualTanque + 0.0005) {
                return `A redução de volume (${formatVolume(volNum)} L) é superior ao volume atual do tanque (${formatVolume(volumeAtualTanque)} L).`;
            }
            if (tipoAjuste === TIPO_AJUSTE.AUMENTAR &&
                (tipoLocal === TIPO_LOCAL.TANKA || tipoLocal === TIPO_LOCAL.TANQUE) &&
                selectedContainer &&
                Number(selectedContainer.capacidade) > 0) {
                const capacidade = Number(selectedContainer.capacidade);
                const volumeAtual = tipoLocal === TIPO_LOCAL.TANKA
                    ? Number(selectedContainer.volume_total_tanka ?? selectedContainer.volume) || 0
                    : Number(selectedContainer.volume) || 0;
                const deltaL = isTanque ? volNum : quantidadeParaLitros(qtdNum, item);
                const volumeFinal = Math.round((volumeAtual + deltaL) * 1000) / 1000;
                if (volumeFinal > capacidade + 1e-6) {
                    const disponivel = Math.max(0, Math.round((capacidade - volumeAtual) * 1000) / 1000);
                    const nomeContainer = selectedContainer.tanka_codigo ||
                        selectedContainer.placa ||
                        selectedContainer.codigo ||
                        (tipoLocal === TIPO_LOCAL.TANKA ? "Tanka" : "Tanque");
                    const labelTipo = tipoLocal === TIPO_LOCAL.TANKA ? "da Tanka" : "do tanque";
                    return `O aumento excede a capacidade ${labelTipo} ${nomeContainer} (${formatVolume(capacidade)} L). Volume atual: ${formatVolume(volumeAtual)} L · Após ajuste: ${formatVolume(volumeFinal)} L · Espaço disponível: ${formatVolume(disponivel)} L.`;
                }
            }
        }
        return "";
    }, [
        tipoLocal,
        containers.length,
        selectedContainer,
        tipoAjuste,
        canDecrease,
        qtdNum,
        isTanque,
        volNum,
        volumeAtualTanque,
        saldoLocal,
        unidade,
        item,
    ]);
    useEffect(() => {
        if (!open || !item)
            return;
        const tipos = listTiposLocaisDisponiveis(locaisSaldo);
        const initialTipo = tipos[0] || TIPO_LOCAL.EMBALADO;
        setTipoLocal(initialTipo);
        setTipoAjuste(TIPO_AJUSTE.AUMENTAR);
        setQuantidade("");
        setVolumeAjuste("");
        setMassaAjuste("");
        setJustificativa("");
        setContainerId("");
        setError("");
        savingRef.current = false;
        setSaving(false);
    }, [open, itemId]);
    useEffect(() => {
        if (!open)
            return;
        if (tipoLocal === TIPO_LOCAL.EMBALADO) {
            setContainerId("");
            return;
        }
        const list = tipoLocal === TIPO_LOCAL.TANKA
            ? listTankasParaAjuste(item, {
                vasilhames,
                transbordos,
                ajustes,
                tankasMaster,
            })
            : listTanquesParaAjuste(item, { vasilhames, transbordos });
        if (list.length === 1) {
            setContainerId(String(list[0].id));
        }
        else if (containerId &&
            !list.some((c) => String(c.id) === String(containerId))) {
            setContainerId("");
        }
    }, [tipoLocal, open, itemId, vasilhames, transbordos, ajustes, tankasMaster]);
    const produtoLabel = item?.produto_codigo && item?.produto_nome
        ? `${item.produto_codigo} — ${item.produto_nome}`
        : item?.produto_nome || item?.produto_codigo || "—";
    const handleSubmit = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (savingRef.current)
            return;
        const resolvedVasilhameId = tipoLocal === TIPO_LOCAL.TANQUE
            ? containerId || null
            : tipoLocal === TIPO_LOCAL.TANKA
                ? selectedContainer?.vasilhame_id || null
                : null;
        const validation = validateAjusteManualPayload({
            tipoLocal,
            tipoAjuste,
            quantidade: qtdNum,
            justificativa,
            saldoLocalAtual: saldoLocal,
            vasilhameId: resolvedVasilhameId,
            tankaId: selectedContainer?.tanka_id || null,
            tankaCodigo: selectedContainer?.tanka_codigo || selectedContainer?.placa || null,
            selectedContainer,
            estoqueItem: item,
            volumeL: isTanque ? volNum : null,
        });
        if (!validation.ok) {
            setError(validation.message);
            return;
        }
        savingRef.current = true;
        setSaving(true);
        setError("");
        try {
            const result = await persistAjusteManualSaldo({
                estoqueItem: item,
                tipoLocal,
                tipoAjuste,
                quantidade: qtdNum,
                justificativa,
                vasilhameId: resolvedVasilhameId,
                tankaId: selectedContainer?.tanka_id || null,
                tankaCodigo: selectedContainer?.tanka_codigo || selectedContainer?.placa || null,
                saldoLocalAtual: saldoLocal,
                volumeL: isTanque ? volNum : null,
            });
            await onSuccess?.(result);
        }
        catch (err) {
            const msg = err?.message ||
                err?.body ||
                "Não foi possível salvar o ajuste. Tente novamente.";
            setError(typeof msg === "string" ? msg : String(msg));
            savingRef.current = false;
            setSaving(false);
        }
    };
    return (_jsx(Dialog, { open: open && !!item, onOpenChange: (v) => {
            if (!v && !savingRef.current)
                onClose();
        }, children: _jsxs(DialogContent, { className: "max-w-xl max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: "Ajuste manual de saldo" }) }), !item ? null : (_jsxs("form", { onSubmit: handleSubmit, className: "space-y-4", children: [error && (_jsxs("div", { className: "flex items-start gap-2 px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm", children: [_jsx(AlertCircle, { className: "w-4 h-4 flex-shrink-0 mt-0.5" }), _jsx("span", { children: error })] })), _jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg border border-border bg-muted/40", children: [_jsx(InfoCell, { label: "C\u00F3digo / Produto", value: produtoLabel }), _jsx(InfoCell, { label: "Cliente", value: item.cliente_nome }), _jsx(InfoCell, { label: "Lote", value: item.lote }), _jsx(InfoCell, { label: "Unidade", value: unidade })] }), _jsxs("div", { className: "space-y-2", children: [_jsx(Label, { children: "Tipo de estoque" }), _jsx("div", { className: "flex flex-wrap gap-2", children: tiposDisponiveis.map((tipo) => {
                                        const active = tipoLocal === tipo;
                                        return (_jsx("button", { type: "button", disabled: saving, onClick: () => setTipoLocal(tipo), className: `px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${active
                                                ? "bg-primary text-primary-foreground border-primary"
                                                : "bg-card text-foreground border-border hover:bg-muted/60"}`, children: labelTipoLocal(tipo) }, tipo));
                                    }) })] }), (tipoLocal === TIPO_LOCAL.TANQUE ||
                            tipoLocal === TIPO_LOCAL.TANKA) && (_jsxs("div", { className: "space-y-2", children: [_jsx(Label, { children: tipoLocal === TIPO_LOCAL.TANKA
                                        ? "Selecionar Tanka *"
                                        : "Selecionar tanque *" }), containers.length === 0 ? (_jsxs("p", { className: "text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2", children: ["Nenhum ", tipoLocal === TIPO_LOCAL.TANKA ? "Tanka" : "tanque", " ", "No P\u00E1tio vinculado a este estoque."] })) : (_jsx("div", { className: "space-y-2 max-h-48 overflow-y-auto", children: containers.map((c) => {
                                        const selected = String(c.id) === String(containerId);
                                        return (_jsx("button", { type: "button", disabled: saving, onClick: () => setContainerId(String(c.id)), className: `w-full text-left rounded-lg border px-3 py-2.5 transition-colors ${selected
                                                ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                                                : "border-border bg-card hover:bg-muted/40"}`, children: _jsxs("div", { className: "flex items-start justify-between gap-3", children: [_jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "text-sm font-semibold text-foreground truncate", children: c.placa || c.tanka_codigo || c.codigo || c.id }), _jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: [
                                                                    c.barril ? `Barril ${c.barril}` : null,
                                                                    c.tipo,
                                                                    tipoLocal === TIPO_LOCAL.TANQUE
                                                                        ? `Vol. ${formatVolume(c.volume)} L`
                                                                        : c.capacidade
                                                                            ? `Cap. ${formatVolume(c.capacidade)} L`
                                                                            : null,
                                                                ]
                                                                    .filter(Boolean)
                                                                    .join(" · ") })] }), _jsxs("div", { className: "text-right shrink-0", children: [_jsx("p", { className: "text-[11px] text-muted-foreground", children: "Saldo" }), _jsxs("p", { className: "text-sm font-semibold tabular-nums", children: [formatQuantidade(c.saldo_atual), " ", unidade] })] })] }) }, c.id));
                                    }) }))] })), _jsxs("div", { className: "space-y-2", children: [_jsx(Label, { children: "Tipo de ajuste" }), _jsxs(RadioGroup, { value: tipoAjuste, onValueChange: setTipoAjuste, className: "grid grid-cols-1 sm:grid-cols-2 gap-2", disabled: saving, children: [_jsxs("label", { className: `flex items-center gap-2 rounded-lg border px-3 py-2.5 cursor-pointer ${isEntrada
                                                ? "border-emerald-500 bg-emerald-50"
                                                : "border-border bg-card"}`, children: [_jsx(RadioGroupItem, { value: TIPO_AJUSTE.AUMENTAR, id: "ajuste-up" }), _jsx(ArrowUpCircle, { className: "w-4 h-4 text-emerald-600" }), _jsx("span", { className: "text-sm font-medium", children: labelTipoAjuste(TIPO_AJUSTE.AUMENTAR) })] }), _jsxs("label", { className: `flex items-center gap-2 rounded-lg border px-3 py-2.5 ${!canDecrease
                                                ? "border-border bg-muted/50 opacity-60 cursor-not-allowed"
                                                : !isEntrada
                                                    ? "border-red-400 bg-red-50 cursor-pointer"
                                                    : "border-border bg-card cursor-pointer"}`, children: [_jsx(RadioGroupItem, { value: TIPO_AJUSTE.DIMINUIR, id: "ajuste-down", disabled: saving || !canDecrease }), _jsx(ArrowDownCircle, { className: "w-4 h-4 text-red-600" }), _jsx("span", { className: "text-sm font-medium", children: labelTipoAjuste(TIPO_AJUSTE.DIMINUIR) })] })] }), !canDecrease && (_jsxs("p", { className: "text-xs text-muted-foreground", children: ["Saldo atual zerado em ", labelTipoLocal(tipoLocal), " \u2014 apenas aumento de saldo est\u00E1 dispon\u00EDvel."] }))] }), isTanque ? (_jsxs("div", { className: "space-y-3", children: [_jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-3", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Volume atual (Tanque)" }), _jsxs("div", { className: "h-10 flex items-center px-3 rounded-md border border-border bg-muted/40 text-sm font-semibold tabular-nums", children: [formatVolume(volumeAtualTanque), " L"] })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Saldo atual (Tanque)" }), _jsxs("div", { className: "h-10 flex items-center px-3 rounded-md border border-border bg-muted/40 text-sm font-semibold tabular-nums", children: [formatQuantidade(saldoLocal), " ", unidade] })] })] }), _jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-3", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Volume a ajustar (L) *" }), _jsx(NumberInputBr, { decimals: 3, min: 0, value: volumeAjuste, onChange: handleVolumeAjusteChange, placeholder: "0", disabled: saving, className: "bg-card" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Massa a ajustar (kg) *" }), _jsx(NumberInputBr, { decimals: 3, min: 0, value: massaAjuste, onChange: (v) => setMassaAjuste(v === "" ? "" : v), placeholder: "0", disabled: saving, className: "bg-card" })] })] })] })) : (_jsxs("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-3", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsxs(Label, { children: ["Saldo atual (", labelTipoLocal(tipoLocal), ")"] }), _jsxs("div", { className: "h-10 flex items-center px-3 rounded-md border border-border bg-muted/40 text-sm font-semibold tabular-nums", children: [formatQuantidade(saldoLocal), " ", unidade] })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Quantidade a ajustar *" }), _jsx(NumberInputBr, { decimals: 3, min: 0, value: quantidade, onChange: (v) => setQuantidade(v === "" ? "" : v), placeholder: "0", disabled: saving, className: "bg-card" })] })] })), _jsxs("div", { className: `rounded-lg border px-3 py-3 ${isEntrada
                                ? "border-emerald-200 bg-emerald-50/70"
                                : "border-red-200 bg-red-50/70"}`, children: [_jsx("p", { className: "text-[11px] uppercase tracking-wide text-muted-foreground mb-2", children: "Pr\u00E9via do ajuste" }), _jsxs("div", { className: "grid grid-cols-3 gap-2 text-center", children: [_jsxs("div", { children: [_jsx("p", { className: "text-[11px] text-muted-foreground", children: "Anterior" }), _jsxs("p", { className: "text-sm font-semibold tabular-nums", children: [formatQuantidade(saldoLocal), " ", unidade] }), isTanque && !isUnidadeVolume && (_jsxs("p", { className: "text-xs text-muted-foreground tabular-nums", children: [formatVolume(volumeAtualTanque), " L"] }))] }), _jsxs("div", { children: [_jsx("p", { className: "text-[11px] text-muted-foreground", children: "Ajuste" }), _jsxs("p", { className: `text-sm font-semibold tabular-nums ${isEntrada ? "text-emerald-700" : "text-red-700"}`, children: [isEntrada ? "+" : "−", formatQuantidade(qtdNum), " ", unidade] }), isTanque && !isUnidadeVolume && (_jsxs("p", { className: `text-xs tabular-nums ${isEntrada ? "text-emerald-700" : "text-red-700"}`, children: [isEntrada ? "+" : "−", formatVolume(volNum), " L"] }))] }), _jsxs("div", { children: [_jsx("p", { className: "text-[11px] text-muted-foreground", children: "Novo saldo" }), _jsxs("p", { className: "text-sm font-semibold tabular-nums", children: [formatQuantidade(novoSaldo), " ", unidade] }), isTanque && !isUnidadeVolume && (_jsxs("p", { className: "text-xs text-muted-foreground tabular-nums", children: [formatVolume(novoVolumeTanque), " L"] }))] })] })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Justificativa *" }), _jsx(Textarea, { value: justificativa, onChange: (e) => setJustificativa(e.target.value), placeholder: "Informe o motivo do ajuste (obrigat\u00F3rio)", disabled: saving, rows: 3, className: "bg-card resize-y min-h-[80px]" })] }), liveBlockReason && (_jsxs("div", { className: "flex items-start gap-2 px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-sm", children: [_jsx(AlertCircle, { className: "w-4 h-4 flex-shrink-0 mt-0.5 text-amber-600" }), _jsx("span", { children: liveBlockReason })] })), _jsxs(DialogFooter, { className: "gap-2 sm:gap-0", children: [_jsx(Button, { type: "button", variant: "outline", onClick: onClose, disabled: saving, children: "Cancelar" }), _jsx(Button, { type: "submit", disabled: saving || Boolean(liveBlockReason), children: saving ? "Salvando…" : "Confirmar ajuste" })] })] }))] }) }));
}
