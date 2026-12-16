import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useState } from "react";
import { FileText, Loader2, Package, Printer, RotateCw, Scale, User, Warehouse, } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { useToast } from "@shared/components/ui/use-toast";
import PrintContainerLabelDialog from "@industrializacao/components/vasilhames/PrintContainerLabelDialog";
import EntradaEtiquetaDialog, { EMBALAGEM_ORIGEM_GRANEL_OPTIONS, } from "@transbordo/components/entrada/EntradaEtiquetaDialog";
import { buildEstoqueDisplayCodigoMap } from "@transbordo/lib/entradaCodigo";
import { resolveOrigemGranelRecebimento } from "@transbordo/lib/origemGranelRecebimento";
import { buildTransbordoViewModel } from "@transbordo/lib/transbordoViewData";
import { loadConvencionalLabelContext } from "@transbordo/lib/printSaidaAgendamento";
import { TIPO_CONVENCIONAL } from "@transbordo/lib/saidaOrigem";
import { isDynamicImportFailure, recoverFromStaleModule, } from "@/lib/staleModuleRecovery";
function destinoPodeImprimirEtiqueta(destino) {
    const tipo = String(destino?.tipo_embalagem || "").trim();
    if (!tipo || tipo === "Tankagem")
        return false;
    return true;
}
function buildLabelItemFromDestino(destino, transbordo) {
    return {
        tipo: TIPO_CONVENCIONAL,
        vasilhame_id: destino?.vasilhame_existente_id || destino?.vasilhame_id || null,
        vasilhame_placa: destino?.placa || "",
        vasilhame_barril: destino?.barril || "",
        produto_id: transbordo?.produto_id,
        produto_codigo: transbordo?.produto_codigo,
        produto_nome: transbordo?.produto_nome,
        tipo_embalagem: destino?.tipo_embalagem || "Vasilhame",
        volume_disponivel: destino?.volume_total || destino?.volume || 0,
        volume_solicitado: destino?.volume_total || destino?.volume || 0,
        volume_por_embalagem: destino?.volume_por_embalagem || 0,
        quantidade_embalagens: destino?.quantidade_embalagens,
        peso_liquido: destino?.peso_liquido,
        lote: destino?.lote || "",
        cliente_nome: transbordo?.cliente_nome,
    };
}
function SectionCard({ icon: Icon, title, children, action = null }) {
    return (_jsxs("section", { className: "rounded-xl border border-border/80 bg-card shadow-sm overflow-hidden", children: [_jsxs("div", { className: "flex items-center justify-between gap-3 border-b border-border/60 bg-muted/40 px-4 py-2.5", children: [_jsxs("div", { className: "flex items-center gap-2 min-w-0", children: [Icon ? (_jsx("span", { className: "inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary shrink-0", children: _jsx(Icon, { className: "h-3.5 w-3.5" }) })) : null, _jsx("h3", { className: "text-sm font-semibold text-foreground truncate", children: title })] }), action ? (_jsx("div", { className: "flex items-center gap-1.5 shrink-0", children: action })) : null] }), _jsx("div", { className: "p-4", children: children })] }));
}
function InfoField({ label, value, mono = false }) {
    const display = value === null || value === undefined || value === "" ? "—" : value;
    return (_jsxs("div", { className: "space-y-1", children: [_jsx("div", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground", children: label }), _jsx("div", { className: `text-sm text-foreground break-words ${mono ? "font-semibold tabular-nums" : "font-medium"}`, children: display })] }));
}
const thClass = "px-2 py-1.5 text-center text-[11px] font-medium text-muted-foreground uppercase bg-muted/40";
const tdClass = "px-2 py-1.5 text-center align-middle text-sm border-t border-border whitespace-nowrap";
const thDestinoClass = `${thClass}`;
const tdDestinoBase = "px-2 py-1.5 text-center align-middle text-sm border-t border-border";
export default function TransbordoViewDialog({ open, onClose, transbordo, produtos = [], entradas = [], isotanques = [], vasilhames = [], }) {
    const { toast } = useToast();
    const [generatingPdf, setGeneratingPdf] = useState(false);
    const [labelDialog, setLabelDialog] = useState(null);
    const [labelLoadingIndex, setLabelLoadingIndex] = useState(null);
    const [origemLabelDialog, setOrigemLabelDialog] = useState(null);
    const [origemLabelLoadingKey, setOrigemLabelLoadingKey] = useState(null);
    useEffect(() => {
        if (!open || !transbordo)
            return undefined;
        let cancelled = false;
        import("@transbordo/lib/pdfTransbordoView").catch((err) => {
            if (cancelled)
                return;
            void recoverFromStaleModule(err);
        });
        return () => {
            cancelled = true;
        };
    }, [open, transbordo]);
    if (!transbordo)
        return null;
    const view = buildTransbordoViewModel({
        transbordo,
        produtos,
        entradas,
        isotanques,
        vasilhames,
    });
    const codigo = transbordo.codigo_transbordo || "";
    const produtoSubtitle = [view.produto, view.cliente].filter(Boolean).join(" · ") || "—";
    const destinos = Array.isArray(transbordo.destinos) ? transbordo.destinos : [];
    const destinoColSpan = 5 + (view.showEmbalagem ? 1 : 0) + (view.showQtd ? 1 : 0);
    const showOrigemEtiqueta = view.origemRows.some((row) => row.isGranel);
    const origemColSpan = showOrigemEtiqueta ? 6 : 5;
    const estoqueCodigoMap = buildEstoqueDisplayCodigoMap(entradas);
    const handlePdf = async () => {
        setGeneratingPdf(true);
        try {
            const { downloadTransbordoViewPdf } = await import("@transbordo/lib/pdfTransbordoView");
            downloadTransbordoViewPdf({
                transbordo,
                produtos,
                entradas,
                isotanques,
                vasilhames,
            });
        }
        catch (err) {
            if (await recoverFromStaleModule(err))
                return;
            toast({
                title: "Gerar PDF",
                description: isDynamicImportFailure(err)
                    ? "Não foi possível carregar o gerador de PDF. Recarregue a página e tente novamente."
                    : err?.message || "Não foi possível gerar o PDF.",
                variant: "destructive",
            });
        }
        finally {
            setGeneratingPdf(false);
        }
    };
    const handlePrintEtiqueta = async (destinoIndex) => {
        const destino = destinos[destinoIndex];
        if (!destino || !destinoPodeImprimirEtiqueta(destino) || labelLoadingIndex != null) {
            return;
        }
        setLabelLoadingIndex(destinoIndex);
        try {
            const ctx = await loadConvencionalLabelContext(buildLabelItemFromDestino(destino, transbordo), {
                codigo: transbordo.codigo_transbordo,
                cliente_id: transbordo.cliente_id,
                cliente_nome: transbordo.cliente_nome,
            }, vasilhames);
            if (!ctx?.container) {
                throw new Error("Não foi possível montar a etiqueta deste destino.");
            }
            setLabelDialog(ctx);
        }
        catch (err) {
            toast({
                title: "Imprimir etiqueta",
                description: err?.message || "Não foi possível abrir a etiqueta.",
                variant: "destructive",
            });
        }
        finally {
            setLabelLoadingIndex(null);
        }
    };
    const handlePrintOrigemEtiqueta = async (origemRow) => {
        if (!origemRow?.isGranel || origemLabelLoadingKey != null)
            return;
        const loadingKey = `${origemRow.origemIndex}-${origemRow.groupIndex}`;
        setOrigemLabelLoadingKey(loadingKey);
        try {
            const origem = (transbordo?.origens || [])[origemRow.origemIndex] || null;
            const { entrada, entradaCodigo } = await resolveOrigemGranelRecebimento({
                origem,
                transbordo,
                estoqueList: entradas,
                estoqueCodigoMap,
            });
            setOrigemLabelDialog({
                entrada,
                entradaCodigo,
                initialLote: origemRow.loteKey || origem?.lote || "",
            });
        }
        catch (err) {
            toast({
                title: "Imprimir etiqueta",
                description: err?.message || "Não foi possível abrir a etiqueta.",
                variant: "destructive",
            });
        }
        finally {
            setOrigemLabelLoadingKey(null);
        }
    };
    const handleClose = () => {
        setLabelDialog(null);
        setLabelLoadingIndex(null);
        setOrigemLabelDialog(null);
        setOrigemLabelLoadingKey(null);
        onClose();
    };
    return (_jsxs(_Fragment, { children: [_jsx(Dialog, { open: open, onOpenChange: (v) => !v && handleClose(), children: _jsxs(DialogContent, { className: "w-[min(96vw,64rem)] max-w-[min(96vw,64rem)] max-h-[92vh] overflow-hidden flex flex-col gap-0 p-0", children: [_jsxs(DialogHeader, { className: "shrink-0 border-b border-border px-5 py-4 text-left space-y-1", children: [_jsxs(DialogTitle, { className: "flex items-center gap-3 flex-wrap text-base", children: [_jsxs("span", { children: ["Transbordo ", codigo] }), codigo ? (_jsx("span", { className: "inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-slate-50 text-slate-700 border-slate-200", children: codigo })) : null] }), _jsx("p", { className: "text-sm text-muted-foreground", children: produtoSubtitle })] }), _jsxs("div", { className: "min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4", children: [_jsx(SectionCard, { icon: Package, title: "Dados gerais", children: _jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4", children: [_jsx(InfoField, { label: "Data", value: view.data }), _jsx(InfoField, { label: "Cliente", value: view.cliente }), _jsx(InfoField, { label: "Produto", value: view.produto }), _jsx(InfoField, { label: "Densidade", value: view.densidade, mono: true }), _jsxs("div", { className: "col-span-2 sm:col-span-3 lg:col-span-4 space-y-1", children: [_jsx("div", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground", children: "Operadores" }), _jsx("div", { className: "flex flex-wrap gap-1.5", children: (view.operadores || []).length > 0 ? (view.operadores.map((op) => (_jsxs("span", { className: "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold bg-primary/5 text-primary border-primary/20", children: [_jsx(User, { className: "h-3 w-3" }), op] }, op)))) : (_jsx("span", { className: "text-sm text-muted-foreground", children: "\u2014" })) })] }), view.observacoes ? (_jsxs("div", { className: "col-span-2 sm:col-span-3 lg:col-span-4 rounded-lg border border-dashed border-border bg-muted/20 px-3 py-2.5", children: [_jsx("div", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1", children: "Observa\u00E7\u00F5es" }), _jsx("div", { className: "text-sm text-foreground whitespace-pre-wrap", children: view.observacoes })] })) : null] }) }), _jsx(SectionCard, { icon: Scale, title: "Origens", action: view.origemRows.length > 0 ? (_jsx("span", { className: "rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold tabular-nums text-foreground/70", children: view.origemRows.length })) : null, children: _jsx("div", { className: "-mx-1", children: _jsxs("table", { className: "w-full border border-border rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: thClass, children: "Origem" }), _jsx("th", { className: thClass, children: "Produto" }), _jsx("th", { className: thClass, children: "Lote" }), _jsx("th", { className: thClass, children: "Vol. Retirado (L)" }), _jsx("th", { className: thClass, children: "Massa (kg)" }), showOrigemEtiqueta ? (_jsx("th", { className: `${thClass} w-14`, children: "Etiqueta" })) : null] }) }), _jsx("tbody", { children: view.origemRows.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: origemColSpan, className: "px-3 py-3 text-center text-sm text-muted-foreground", children: "Nenhuma origem registrada." }) })) : (view.origemRows.map((row, i) => {
                                                        const showPrint = row.isGranel &&
                                                            (row.groupSize <= 1 || row.groupIndex === 0);
                                                        const loadingKey = `${row.origemIndex}-${row.groupIndex}`;
                                                        const printingThis = origemLabelLoadingKey === loadingKey;
                                                        return (_jsxs("tr", { children: [_jsx("td", { className: `${tdClass} font-medium text-foreground`, children: row.origem }), _jsx("td", { className: `${tdClass} text-foreground`, children: row.produto }), _jsx("td", { className: `${tdClass} text-muted-foreground`, children: row.lote }), _jsx("td", { className: `${tdClass} font-medium tabular-nums text-foreground`, children: row.volume }), _jsx("td", { className: `${tdClass} text-muted-foreground tabular-nums`, children: row.massa }), showOrigemEtiqueta ? (_jsx("td", { className: tdClass, children: showPrint ? (_jsx("button", { type: "button", className: "inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:bg-primary/5 hover:text-primary hover:border-primary/30 transition-colors disabled:opacity-50", title: "Imprimir etiqueta", "aria-label": "Imprimir etiqueta", disabled: origemLabelLoadingKey != null, onClick: () => handlePrintOrigemEtiqueta(row), children: printingThis ? (_jsx(Loader2, { className: "h-3.5 w-3.5 animate-spin" })) : (_jsx(Printer, { className: "h-3.5 w-3.5" })) })) : (_jsx("span", { className: "text-muted-foreground", children: "\u2014" })) })) : null] }, i));
                                                    })) })] }) }) }), _jsx(SectionCard, { icon: Warehouse, title: "Destinos", action: view.destinoRows.length > 0 ? (_jsx("span", { className: "rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold tabular-nums text-foreground/70", children: view.destinoRows.length })) : null, children: _jsxs("div", { className: "space-y-4", children: [_jsx("div", { className: "-mx-1", children: _jsxs("table", { className: "w-full table-fixed border border-border rounded-lg overflow-hidden", children: [_jsxs("colgroup", { children: [view.showEmbalagem ? _jsx("col", { style: { width: "12.5rem" } }) : null, _jsx("col", { style: { width: "7.5rem" } }), view.showQtd ? _jsx("col", { style: { width: "4rem" } }) : null, _jsx("col", { style: { width: "5.5rem" } }), _jsx("col", { style: { width: "6.5rem" } }), _jsx("col", {}), _jsx("col", { style: { width: "3rem" } })] }), _jsx("thead", { children: _jsxs("tr", { children: [view.showEmbalagem ? (_jsx("th", { className: thDestinoClass, children: "Embalagem" })) : null, _jsx("th", { className: thDestinoClass, children: "Lote" }), view.showQtd ? (_jsx("th", { className: thDestinoClass, children: "Qtd." })) : null, _jsx("th", { className: thDestinoClass, children: "Vol. (L)" }), _jsx("th", { className: thDestinoClass, children: "Massa (kg)" }), _jsx("th", { className: thDestinoClass, children: "Lacre" }), _jsx("th", { className: `${thDestinoClass} px-1`, title: "Etiqueta", "aria-label": "Etiqueta", children: _jsx(Printer, { className: "mx-auto h-3.5 w-3.5", "aria-hidden": true }) })] }) }), _jsx("tbody", { children: view.destinoRows.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: destinoColSpan, className: "px-3 py-3 text-center text-sm text-muted-foreground", children: "Nenhum destino registrado." }) })) : (view.destinoRows.map((row, i) => {
                                                                const mixed = row.groupSize > 1;
                                                                const firstOfGroup = row.groupIndex === 0;
                                                                const lastOfGroup = row.groupIndex === row.groupSize - 1;
                                                                const groupLastIndex = i + row.groupSize - row.groupIndex - 1;
                                                                const groupIsLast = groupLastIndex === view.destinoRows.length - 1;
                                                                const divider = lastOfGroup && !groupIsLast
                                                                    ? "border-b border-border"
                                                                    : "";
                                                                const destino = destinos[row.groupId];
                                                                const canPrint = destinoPodeImprimirEtiqueta(destino);
                                                                const printingThis = labelLoadingIndex === row.groupId;
                                                                return (_jsxs("tr", { children: [view.showEmbalagem ? (_jsx("td", { className: `${tdDestinoBase} font-medium text-foreground whitespace-nowrap ${divider}`, children: _jsxs("span", { className: "inline-flex items-center justify-center gap-1", children: [_jsx("span", { children: row.embalagem }), row.completado ? (_jsx("span", { className: "inline-flex items-center justify-center shrink-0", title: "Tanque completado neste transbordo", "aria-label": "Tanque completado neste transbordo", children: _jsx(RotateCw, { className: "h-3.5 w-3.5 text-orange-500" }) })) : null] }) })) : null, _jsx("td", { className: `${tdDestinoBase} text-muted-foreground whitespace-normal break-all overflow-hidden ${divider}`, children: row.lote }), view.showQtd ? (_jsx("td", { className: `${tdDestinoBase} text-muted-foreground whitespace-nowrap ${divider}`, children: row.qtd })) : null, _jsx("td", { className: `${tdDestinoBase} text-primary font-medium tabular-nums whitespace-nowrap ${divider}`, children: row.volume }), _jsx("td", { className: `${tdDestinoBase} text-muted-foreground tabular-nums whitespace-nowrap ${divider}`, children: row.massa }), !mixed || firstOfGroup ? (_jsx("td", { rowSpan: mixed ? row.groupSize : undefined, className: `${tdDestinoBase} text-muted-foreground whitespace-normal break-words overflow-hidden text-[12px] leading-snug ${groupIsLast ? "" : "border-b border-border"}`, children: _jsx("span", { className: "block min-w-0 max-w-full", children: row.lacre }) })) : null, !mixed || firstOfGroup ? (_jsx("td", { rowSpan: mixed ? row.groupSize : undefined, className: `${tdDestinoBase} bg-card px-1 align-middle ${groupIsLast ? "" : "border-b border-border"}`, children: canPrint ? (_jsx("button", { type: "button", className: "inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:bg-primary/5 hover:text-primary hover:border-primary/30 transition-colors disabled:opacity-50", title: "Imprimir etiqueta", "aria-label": "Imprimir etiqueta", disabled: labelLoadingIndex != null, onClick: () => handlePrintEtiqueta(row.groupId), children: printingThis ? (_jsx(Loader2, { className: "h-3.5 w-3.5 animate-spin" })) : (_jsx(Printer, { className: "h-3.5 w-3.5" })) })) : (_jsx("span", { className: "text-muted-foreground", children: "\u2014" })) })) : null] }, `${row.groupId}-${row.groupIndex}`));
                                                            })) })] }) }), _jsxs("div", { className: "rounded-lg border border-border bg-muted/30 px-4 py-3 flex flex-wrap justify-between gap-3 text-sm", children: [_jsxs("div", { className: "space-y-0.5", children: [_jsx("div", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground", children: "Volume total" }), _jsx("div", { className: "font-bold tabular-nums text-foreground", children: view.volumeTotal })] }), _jsxs("div", { className: "space-y-0.5 text-right", children: [_jsx("div", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground", children: view.massaCaption }), _jsx("div", { className: "font-bold tabular-nums text-foreground", children: view.massaTotal })] })] })] }) })] }), _jsxs("div", { className: "shrink-0 flex justify-end gap-2 border-t border-border px-5 py-3 bg-muted/20", children: [_jsxs(Button, { type: "button", className: "gap-2", onClick: handlePdf, disabled: generatingPdf, children: [generatingPdf ? (_jsx(Loader2, { className: "h-4 w-4 animate-spin" })) : (_jsx(FileText, { className: "h-4 w-4" })), "Gerar PDF"] }), _jsx(Button, { type: "button", variant: "outline", onClick: handleClose, children: "Fechar" })] })] }) }), _jsx(PrintContainerLabelDialog, { open: Boolean(labelDialog?.container), onOpenChange: (nextOpen) => {
                    if (!nextOpen)
                        setLabelDialog(null);
                }, container: labelDialog?.container || null, initialVolume: labelDialog?.initialVolume, density: labelDialog?.density, contexto: labelDialog?.contexto || "convencional", clienteId: labelDialog?.clienteId, clienteNome: labelDialog?.clienteNome, manufactureDate: labelDialog?.manufactureDate || undefined, expiryDate: labelDialog?.expiryDate || undefined, resolvePublicToken: labelDialog?.resolvePublicToken }, labelDialog?.container?.id || "closed"), _jsx(EntradaEtiquetaDialog, { open: Boolean(origemLabelDialog?.entrada), onOpenChange: (nextOpen) => {
                    if (!nextOpen)
                        setOrigemLabelDialog(null);
                }, entrada: origemLabelDialog?.entrada || null, entradaCodigo: origemLabelDialog?.entradaCodigo || "", initialLote: origemLabelDialog?.initialLote || "", embalagemOptions: EMBALAGEM_ORIGEM_GRANEL_OPTIONS }, origemLabelDialog?.entrada?.id || "origem-label-closed")] }));
}
