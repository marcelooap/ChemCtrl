import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, Printer } from "lucide-react";
import { Button } from "@shared/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, } from "@shared/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from "@shared/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@shared/components/ui/radio-group";
import { useToast } from "@shared/components/ui/use-toast";
import EtiquetaPreview from "@painel/components/configuracao/EtiquetaPreview";
import NumberInputBr from "@transbordo/components/NumberInputBr";
import { fmtNumber } from "@/i18n/formatters";
import { resolveEtiquetaPrintConfig, resolveResponsavelTecnico, } from "@transbordo/lib/etiquetaConfig";
import { ensureEntradaPublicToken, CONSULTA_ENTRADA_PATH } from "@transbordo/lib/ensureEntradaPublicToken";
import { buildEntradaEtiquetaModel, entradaEtiquetaOptionLabel, getEntradaLotes, printEntradaEtiqueta, withEntradaEtiquetaCampos, } from "@transbordo/lib/entradaEtiqueta";
/** Opções de embalagem para etiqueta de origem granel no transbordo. */
export const EMBALAGEM_ORIGEM_GRANEL_OPTIONS = [
    "ORIGEM SUPERIOR",
    "ORIGEM INFERIOR",
    "CONTAGEM PARTICULA",
];
function resolveInitialLoteIndex(lotes, initialLote) {
    const key = String(initialLote || "").trim().toLowerCase();
    if (!key || !lotes.length)
        return 0;
    const found = lotes.findIndex((item) => String(item?.lote || "").trim().toLowerCase() === key);
    return found >= 0 ? found : 0;
}
export default function EntradaEtiquetaDialog({ open, onOpenChange, entrada, entradaCodigo, 
/** Pré-seleciona o lote (ex.: lote da origem do transbordo). */
initialLote = "", 
/**
 * Quando informado, substitui o campo embalagem da etiqueta por um select
 * (ex.: ORIGEM SUPERIOR / ORIGEM INFERIOR / CONTAGEM PARTICULA no print de granel no OP).
 */
embalagemOptions = null, }) {
    const { t, i18n } = useTranslation();
    const { toast } = useToast();
    const lotes = entrada ? getEntradaLotes(entrada) : [];
    const hasEmbalagemChoices = Array.isArray(embalagemOptions) && embalagemOptions.length > 0;
    const embalagemChoices = hasEmbalagemChoices
        ? embalagemOptions.map((opt) => String(opt || "").trim()).filter(Boolean)
        : [];
    const sessionKey = open && entrada
        ? `${entrada.id || ""}|${String(initialLote || "").trim()}|${embalagemChoices.join(",")}`
        : "";
    const [formSession, setFormSession] = useState("");
    const [selectedIndex, setSelectedIndex] = useState(0);
    const [qty, setQty] = useState(1);
    const [volumeOverride, setVolumeOverride] = useState(null);
    const [embalagemChoice, setEmbalagemChoice] = useState(embalagemChoices[0] || "");
    const [printing, setPrinting] = useState(false);
    const [loading, setLoading] = useState(false);
    const [printConfig, setPrintConfig] = useState(null);
    const [publicToken, setPublicToken] = useState("");
    const [responsavelTecnico, setResponsavelTecnico] = useState("");
    const [tokenError, setTokenError] = useState("");
    if (sessionKey !== formSession) {
        setFormSession(sessionKey);
        setSelectedIndex(resolveInitialLoteIndex(lotes, initialLote));
        setQty(1);
        setVolumeOverride(null);
        setEmbalagemChoice(embalagemChoices[0] || "");
        setPrintConfig(null);
        setPublicToken("");
        setResponsavelTecnico("");
        setTokenError("");
        setLoading(Boolean(sessionKey));
    }
    const loteIndex = Math.min(selectedIndex, Math.max(lotes.length - 1, 0));
    const lote = lotes[loteIndex] || null;
    const multiple = lotes.length > 1;
    const qtyOk = Number.isFinite(Number(qty)) && Number(qty) >= 1;
    const baseModel = useMemo(() => lote
        ? buildEntradaEtiquetaModel(entrada, lote, { entradaCodigo })
        : null, [entrada, lote, entradaCodigo]);
    const seedVolume = baseModel?.volumeLitros != null && Number(baseModel.volumeLitros) > 0
        ? Math.round(Number(baseModel.volumeLitros))
        : "";
    const volume = volumeOverride !== null ? volumeOverride : seedVolume;
    const volumeOk = Number(volume) > 0;
    const embalagemOk = !hasEmbalagemChoices || Boolean(String(embalagemChoice || "").trim());
    const model = baseModel
        ? {
            ...baseModel,
            volumeLitros: volumeOk ? Number(volume) : baseModel.volumeLitros,
            embalagem: hasEmbalagemChoices
                ? String(embalagemChoice || "").trim() || "—"
                : baseModel.embalagem,
        }
        : null;
    const etiquetaCampos = printConfig?.campos
        ? withEntradaEtiquetaCampos(printConfig.campos, {
            hasNet: model?.netWeight != null,
            hasGross: model?.grossWeight != null,
            hasVolume: model?.volumeLitros != null,
        })
        : null;
    useEffect(() => {
        if (!open || !entrada?.id)
            return undefined;
        let cancelled = false;
        setLoading(true);
        setTokenError("");
        Promise.all([
            resolveEtiquetaPrintConfig({
                clienteId: entrada.cliente_id,
                clienteNome: entrada.cliente_nome,
                contexto: "convencional",
            }),
            resolveResponsavelTecnico({
                clienteId: entrada.cliente_id,
                clienteNome: entrada.cliente_nome,
            }).catch(() => ""),
            ensureEntradaPublicToken(entrada)
                .then((token) => ({ token: token || "", error: "" }))
                .catch((err) => ({ token: "", error: err?.message || t("errors.saveFailed") })),
        ])
            .then(([config, responsavel, tokenResult]) => {
            if (cancelled)
                return;
            setPrintConfig(config);
            setResponsavelTecnico(responsavel || "");
            setPublicToken(tokenResult.token);
            setTokenError(tokenResult.error);
        })
            .catch((err) => {
            if (!cancelled)
                setTokenError(err?.message || t("errors.saveFailed"));
        })
            .finally(() => {
            if (!cancelled)
                setLoading(false);
        });
        return () => {
            cancelled = true;
        };
    }, [open, entrada?.id, entrada?.cliente_id, entrada?.cliente_nome, entrada?.public_token, t]);
    const handlePrint = async () => {
        if (!model || !qtyOk || !publicToken || !embalagemOk)
            return;
        if (hasEmbalagemChoices && !volumeOk) {
            toast({
                title: t("containers.vasilhames.validationTitle"),
                description: t("containers.vasilhames.printLabelVolumeRequired"),
                variant: "destructive",
            });
            return;
        }
        setPrinting(true);
        try {
            await printEntradaEtiqueta(model, {
                copies: Math.round(Number(qty)),
                orientation: printConfig?.orientation || "horizontal",
                locale: i18n.language,
                dateFormat: printConfig?.dateFormat || "dmy",
                campos: etiquetaCampos,
                publicToken,
                responsavelTecnico,
                qrHint: t("pdf.label.qrHintEntrada"),
            });
            onOpenChange?.(false);
        }
        catch (err) {
            toast({
                title: t("errors.saveFailed"),
                description: err?.message,
                variant: "destructive",
            });
        }
        finally {
            setPrinting(false);
        }
    };
    const previewValues = model
        ? {
            product: model.produto,
            client: model.cliente,
            op_number: model.id,
            lot: model.lote,
            manufactureDate: model.fabricacao,
            fillingDate: model.envase,
            expiryDate: model.validade,
            net_weight: model.netWeight || 0,
            gross_weight: model.grossWeight || 0,
            volume: model.volumeLitros,
            embalagem: model.embalagem,
            publicToken: publicToken || "preview",
            responsavel_tecnico: responsavelTecnico,
        }
        : null;
    const canPrint = !printing &&
        !loading &&
        qtyOk &&
        !!model &&
        !!publicToken &&
        embalagemOk &&
        (!hasEmbalagemChoices || volumeOk);
    return (_jsx(Dialog, { open: open, onOpenChange: onOpenChange, children: _jsxs(DialogContent, { className: "flex max-h-[92vh] max-w-[760px] flex-col overflow-hidden", children: [_jsx(DialogHeader, { className: "shrink-0", children: _jsx(DialogTitle, { children: t("containers.vasilhames.printLabelTitle") }) }), model && (_jsxs("div", { className: "min-h-0 flex-1 space-y-5 overflow-y-auto pr-1", children: [loading && !printConfig ? (_jsxs("div", { className: "flex items-center justify-center h-[220px] text-muted-foreground", children: [_jsx(Loader2, { className: "w-5 h-5 animate-spin mr-2" }), t("common.loading")] })) : (_jsxs("div", { className: "overflow-x-auto rounded-lg bg-muted/40 px-3 py-4", children: [_jsx(EtiquetaPreview, { chrome: false, weightDecimals: 0, convencional: true, campos: etiquetaCampos, dateFormat: printConfig?.dateFormat || "dmy", orientation: printConfig?.orientation || "horizontal", consultaPath: CONSULTA_ENTRADA_PATH, values: previewValues }), _jsx("p", { className: "mt-3 text-center text-xs text-muted-foreground", children: t("pdf.label.entradaPublicNote") })] })), tokenError ? (_jsx("p", { className: "rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive", children: tokenError })) : null, multiple && (_jsxs("div", { className: "rounded-lg border border-border bg-muted/30 px-3 py-3", children: [_jsx("label", { htmlFor: "entrada-etiqueta-lote", className: "text-xs font-medium text-muted-foreground mb-1.5 block", children: t("common.lot") }), _jsxs(Select, { value: String(loteIndex), onValueChange: (value) => {
                                        setSelectedIndex(Number(value));
                                        setVolumeOverride(null);
                                    }, children: [_jsx(SelectTrigger, { id: "entrada-etiqueta-lote", className: "bg-white", children: _jsx(SelectValue, {}) }), _jsx(SelectContent, { children: lotes.map((item, index) => (_jsx(SelectItem, { value: String(index), children: entradaEtiquetaOptionLabel(item, index, lotes) }, `${item.produto_id || "p"}-${index}`))) })] }), _jsx("p", { className: "text-xs text-muted-foreground mt-2", children: t("containers.vasilhames.printLabelLoteHint") })] })), _jsxs("div", { className: `grid grid-cols-1 gap-4 ${hasEmbalagemChoices ? "sm:grid-cols-2" : ""}`, children: [hasEmbalagemChoices ? (_jsxs("div", { children: [_jsxs("label", { htmlFor: "entrada-etiqueta-volume", className: "text-xs font-medium text-muted-foreground mb-1 block", children: [t("containers.fields.volume"), " (L) *"] }), _jsx(NumberInputBr, { id: "entrada-etiqueta-volume", value: volume, onChange: setVolumeOverride, decimals: 0, min: 0, placeholder: "0", "aria-label": t("containers.fields.volume") }, `vol-${sessionKey}-${seedVolume || "empty"}`), _jsx("p", { className: "text-xs text-muted-foreground mt-1", children: t("containers.vasilhames.printLabelVolumeHintTank") })] })) : null, _jsxs("div", { className: hasEmbalagemChoices ? "" : "max-w-xs", children: [_jsxs("label", { htmlFor: "entrada-etiqueta-qty", className: "text-xs font-medium text-muted-foreground mb-1 block", children: [t("containers.vasilhames.printLabelQty"), " *"] }), _jsx(NumberInputBr, { id: "entrada-etiqueta-qty", value: qty, onChange: (value) => setQty(value === "" ? "" : Math.max(1, Math.round(Number(value) || 1))), decimals: 0, min: 1, placeholder: "1", "aria-label": t("containers.vasilhames.printLabelQty") })] })] }), hasEmbalagemChoices ? (_jsxs("div", { className: "grid grid-cols-2 gap-3 text-sm", children: [_jsxs("div", { className: "rounded-lg bg-muted/50 p-3", children: [_jsx("p", { className: "text-xs text-muted-foreground mb-0.5", children: t("containers.fields.netWeight") }), _jsx("p", { className: "font-semibold text-green-700", children: model.netWeight != null
                                                ? `${fmtNumber(Math.round(Number(model.netWeight)), { minimumFractionDigits: 0, maximumFractionDigits: 0 }, i18n.language)} kg`
                                                : "—" })] }), _jsxs("div", { className: "rounded-lg bg-muted/50 p-3", children: [_jsx("p", { className: "text-xs text-muted-foreground mb-0.5", children: t("containers.fields.grossWeight") }), _jsx("p", { className: "font-semibold", children: model.grossWeight != null
                                                ? `${fmtNumber(Math.round(Number(model.grossWeight)), { minimumFractionDigits: 0, maximumFractionDigits: 0 }, i18n.language)} kg`
                                                : "—" })] })] })) : null, hasEmbalagemChoices ? (_jsxs("div", { className: "rounded-lg border border-border bg-muted/30 px-3 py-3", children: [_jsxs("div", { className: "text-xs font-medium text-muted-foreground mb-2", children: [t("containers.vasilhames.printLabelEmbalagem"), " *"] }), _jsx(RadioGroup, { value: embalagemChoice || embalagemChoices[0] || "", onValueChange: setEmbalagemChoice, className: `grid grid-cols-1 gap-2 ${embalagemChoices.length >= 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`, children: embalagemChoices.map((opt) => {
                                        const selected = embalagemChoice === opt;
                                        const id = `entrada-etiqueta-embalagem-${opt.replace(/\s+/g, "-").toLowerCase()}`;
                                        return (_jsxs("label", { htmlFor: id, className: `flex items-center gap-2 rounded-lg border px-3 py-2.5 cursor-pointer transition-colors ${selected
                                                ? "border-primary bg-primary/5"
                                                : "border-border bg-card hover:bg-muted/40"}`, children: [_jsx(RadioGroupItem, { value: opt, id: id }), _jsx("span", { className: "text-sm font-medium", children: opt })] }, opt));
                                    }) }), _jsx("p", { className: "text-xs text-muted-foreground mt-2", children: "Informa\u00E7\u00E3o impressa no campo embalagem da etiqueta." })] })) : null] })), _jsxs(DialogFooter, { className: "mt-2 shrink-0", children: [_jsx(Button, { variant: "outline", onClick: () => onOpenChange?.(false), disabled: printing, children: t("buttons.cancel") }), _jsx(Button, { onClick: handlePrint, disabled: !canPrint, className: "text-white", style: { background: "#2575D1" }, children: printing ? (_jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 mr-2 animate-spin" }), t("containers.vasilhames.printingLabels")] })) : (_jsxs(_Fragment, { children: [_jsx(Printer, { className: "w-4 h-4 mr-2" }), t("containers.vasilhames.printLabelConfirm")] })) })] })] }) }));
}
