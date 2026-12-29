import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useMemo, useRef, useState } from "react";
import { Download, FileSpreadsheet, Loader2, Upload, X, } from "lucide-react";
import { Button } from "@shared/components/ui/button";
import { Label } from "@shared/components/ui/label";
import { useToast } from "@shared/components/ui/use-toast";
import { detectColumnMapping, parseProteusRows, readProteusSpreadsheet, reconcileEstoque, } from "@transbordo/lib/conciliacaoEstoque";
import { fetchIndustrializacaoStocksForConciliacao } from "@transbordo/lib/conciliacaoEstoqueIndFetch";
import { fetchTransbordoStocksForConciliacao } from "@transbordo/lib/conciliacaoEstoqueTransbordoFetch";
import { exportConciliacaoEstoqueExcel } from "@transbordo/lib/exportConciliacaoEstoqueExcel";
const ACCEPT = ".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv";
function SummaryCard({ label, value, emphasize = false }) {
    return (_jsxs("div", { className: "rounded-lg border border-border bg-muted/30 px-3 py-2 min-w-[7.5rem]", children: [_jsx("p", { className: "text-[11px] uppercase tracking-wide text-muted-foreground leading-tight", children: label }), _jsx("p", { className: `mt-1 text-lg font-semibold tabular-nums ${emphasize ? "text-amber-700 dark:text-amber-400" : "text-foreground"}`, children: value })] }));
}
function ColumnSelect({ id, label, value, onChange, headers, required }) {
    return (_jsxs("div", { className: "space-y-1.5 min-w-[10rem] flex-1", children: [_jsxs(Label, { htmlFor: id, className: "text-xs text-muted-foreground", children: [label, required ? " *" : ""] }), _jsxs("select", { id: id, value: value ?? "", onChange: (e) => onChange(e.target.value === "" ? null : Number(e.target.value)), className: "flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring", children: [_jsx("option", { value: "", children: "Selecionar coluna\u2026" }), headers.map((header, index) => (_jsx("option", { value: index, children: header || `(Coluna ${index + 1})` }, `${index}-${header}`)))] })] }));
}
/**
 * @param {object} props
 * @param {Array} [props.estoqueItems] Estoque Transbordo (ChemCtrl). Se vazio, busca ao processar.
 * @param {Array} [props.industrializacaoStocks] Saldos Ind já carregados (MP/PA).
 * @param {boolean} [props.skipIndustrializacaoFetch] Usa só os stocks passados (sem refetch).
 * @param {boolean} [props.skipTransbordoFetch] Usa só estoqueItems (sem buscar Transbordo).
 * @param {string} [props.description] Texto de ajuda sob o título.
 */
export default function ConciliacaoEstoqueSection({ estoqueItems = [], industrializacaoStocks: industrializacaoStocksProp, skipIndustrializacaoFetch = false, skipTransbordoFetch = false, description, }) {
    const { toast } = useToast();
    const fileInputRef = useRef(null);
    const [file, setFile] = useState(null);
    const [headers, setHeaders] = useState([]);
    const [rawRows, setRawRows] = useState([]);
    const [mapping, setMapping] = useState({
        produto: null,
        lote: null,
        saldo: null,
        unidade: null,
    });
    const [needsManualMapping, setNeedsManualMapping] = useState(false);
    const [loadError, setLoadError] = useState("");
    const [processing, setProcessing] = useState(false);
    const [downloading, setDownloading] = useState(false);
    const [resultRows, setResultRows] = useState(null);
    const [summary, setSummary] = useState(null);
    const helpText = description ||
        "Compare os saldos do Proteus com o estoque do ChemCtrl (Transbordo + matérias-primas da Industrialização por lote). Somente leitura — nenhum dado é alterado.";
    const mappingComplete = useMemo(() => mapping.produto != null &&
        mapping.lote != null &&
        mapping.saldo != null, [mapping]);
    const resetResult = () => {
        setResultRows(null);
        setSummary(null);
    };
    const clearFile = () => {
        setFile(null);
        setHeaders([]);
        setRawRows([]);
        setMapping({ produto: null, lote: null, saldo: null, unidade: null });
        setNeedsManualMapping(false);
        setLoadError("");
        resetResult();
        if (fileInputRef.current)
            fileInputRef.current.value = "";
    };
    const handleFileChange = async (event) => {
        const selected = event.target.files?.[0];
        if (!selected)
            return;
        setProcessing(true);
        setLoadError("");
        resetResult();
        try {
            const parsed = await readProteusSpreadsheet(selected);
            if (parsed.error) {
                clearFile();
                setLoadError(parsed.error);
                toast({
                    title: "Conciliação de Estoque",
                    description: parsed.error,
                    variant: "destructive",
                });
                return;
            }
            if (!parsed.headers.length || !parsed.rows.length) {
                clearFile();
                const msg = "A planilha está vazia ou sem dados.";
                setLoadError(msg);
                toast({
                    title: "Conciliação de Estoque",
                    description: msg,
                    variant: "destructive",
                });
                return;
            }
            const detected = detectColumnMapping(parsed.headers);
            setFile(selected);
            setHeaders(parsed.headers);
            setRawRows(parsed.rows);
            setMapping({
                produto: detected.produto,
                lote: detected.lote,
                saldo: detected.saldo,
                unidade: detected.unidade,
            });
            setNeedsManualMapping(detected.missing.length > 0);
            if (detected.missing.length > 0) {
                toast({
                    title: "Mapeamento necessário",
                    description: `Selecione manualmente: ${detected.missing.join(", ")}. Preferência: Produto, Lote e Saldo Lote.`,
                });
            }
        }
        catch (err) {
            console.error(err);
            clearFile();
            const msg = "Não foi possível ler o arquivo. Verifique o formato.";
            setLoadError(msg);
            toast({
                title: "Conciliação de Estoque",
                description: msg,
                variant: "destructive",
            });
        }
        finally {
            setProcessing(false);
        }
    };
    const handleProcess = async () => {
        if (!file || !mappingComplete) {
            toast({
                title: "Conciliação de Estoque",
                description: "Anexe um arquivo e confirme as colunas Produto, Lote e Saldo.",
                variant: "destructive",
            });
            return;
        }
        setProcessing(true);
        setLoadError("");
        try {
            // Yield para pintar o spinner
            await new Promise((r) => setTimeout(r, 0));
            const { rows: proteusRows, invalidBalance, skippedEmpty } = parseProteusRows(rawRows, mapping);
            if (!proteusRows.length) {
                const msg = invalidBalance > 0
                    ? "Nenhuma linha válida encontrada. Verifique códigos, lotes e saldos numéricos."
                    : "Nenhuma linha válida encontrada na planilha.";
                setLoadError(msg);
                resetResult();
                toast({
                    title: "Conciliação de Estoque",
                    description: msg,
                    variant: "destructive",
                });
                return;
            }
            // Estoque que não carregou vira divergência falsa: o resultado precisa avisar.
            const naoCarregados = [];
            let industrializacaoStocks = [];
            if (skipIndustrializacaoFetch) {
                industrializacaoStocks = Array.isArray(industrializacaoStocksProp)
                    ? industrializacaoStocksProp
                    : [];
            }
            else {
                try {
                    industrializacaoStocks =
                        await fetchIndustrializacaoStocksForConciliacao();
                }
                catch (indErr) {
                    console.warn("[Conciliação] Industrialização:", indErr);
                    industrializacaoStocks = [];
                    naoCarregados.push("Industrialização");
                }
            }
            let estoqueTransbordo = Array.isArray(estoqueItems) ? estoqueItems : [];
            const shouldFetchTransbordo = !skipTransbordoFetch && estoqueTransbordo.length === 0;
            if (shouldFetchTransbordo) {
                try {
                    estoqueTransbordo = await fetchTransbordoStocksForConciliacao();
                }
                catch (tbErr) {
                    console.warn("[Conciliação] Transbordo:", tbErr);
                    estoqueTransbordo = [];
                    naoCarregados.push("Transbordo");
                }
            }
            const { rows, summary: nextSummary } = reconcileEstoque(proteusRows, estoqueTransbordo, { industrializacaoStocks });
            setResultRows(rows);
            setSummary(nextSummary);
            const extras = [];
            if (naoCarregados.length > 0) {
                extras.push(`Estoque não carregado: ${naoCarregados.join(" e ")}. Não use este resultado; tente novamente`);
            }
            if (invalidBalance > 0) {
                extras.push(`${invalidBalance} linha(s) com saldo inválido ignorada(s)`);
            }
            if (skippedEmpty > 0) {
                extras.push(`${skippedEmpty} linha(s) incompleta(s) ignorada(s)`);
            }
            toast({
                title: naoCarregados.length
                    ? "Conciliação incompleta"
                    : "Conciliação concluída",
                variant: naoCarregados.length ? "destructive" : undefined,
                description: extras.length > 0
                    ? `${nextSummary.total} registro(s) processado(s). ${extras.join(". ")}.`
                    : `${nextSummary.total} registro(s) processado(s).`,
            });
        }
        catch (err) {
            console.error(err);
            const msg = "Falha ao processar a conciliação.";
            setLoadError(msg);
            toast({
                title: "Conciliação de Estoque",
                description: msg,
                variant: "destructive",
            });
        }
        finally {
            setProcessing(false);
        }
    };
    const handleDownload = async () => {
        if (!resultRows?.length)
            return;
        setDownloading(true);
        try {
            await exportConciliacaoEstoqueExcel(resultRows);
            toast({ title: "Download iniciado" });
        }
        catch (err) {
            console.error(err);
            toast({
                title: "Conciliação de Estoque",
                description: "Não foi possível gerar o Excel de resultado.",
                variant: "destructive",
            });
        }
        finally {
            setDownloading(false);
        }
    };
    return (_jsxs("section", { className: "shrink-0 bg-card rounded-xl border border-border shadow-sm p-4 sm:p-5 space-y-4", children: [_jsx("div", { className: "flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between", children: _jsxs("div", { className: "min-w-0", children: [_jsxs("h2", { className: "text-base font-semibold text-foreground flex items-center gap-2", children: [_jsx(FileSpreadsheet, { className: "w-4 h-4 text-muted-foreground shrink-0" }), "Concilia\u00E7\u00E3o de Estoque"] }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: helpText })] }) }), _jsxs("div", { className: "flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center", children: [_jsx("input", { ref: fileInputRef, type: "file", accept: ACCEPT, className: "hidden", onChange: handleFileChange }), _jsxs(Button, { type: "button", variant: "outline", onClick: () => fileInputRef.current?.click(), disabled: processing, children: [_jsx(Upload, { className: "w-4 h-4" }), "Anexar planilha"] }), file ? (_jsxs("div", { className: "flex items-center gap-2 min-w-0 flex-1 text-sm text-foreground", children: [_jsx(FileSpreadsheet, { className: "w-4 h-4 text-muted-foreground shrink-0" }), _jsx("span", { className: "truncate", title: file.name, children: file.name }), _jsx("button", { type: "button", onClick: clearFile, className: "inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground", "aria-label": "Remover arquivo", children: _jsx(X, { className: "w-4 h-4" }) })] })) : (_jsx("span", { className: "text-sm text-muted-foreground", children: "Aceita .xlsx e .csv" })), _jsxs("div", { className: "flex flex-wrap items-center gap-2 sm:ml-auto", children: [_jsxs(Button, { type: "button", onClick: handleProcess, disabled: !file || !mappingComplete || processing, children: [processing ? (_jsx(Loader2, { className: "w-4 h-4 animate-spin" })) : null, "Processar concilia\u00E7\u00E3o"] }), _jsxs(Button, { type: "button", variant: "secondary", onClick: handleDownload, disabled: !resultRows?.length || downloading || processing, children: [downloading ? (_jsx(Loader2, { className: "w-4 h-4 animate-spin" })) : (_jsx(Download, { className: "w-4 h-4" })), "Baixar Excel"] })] })] }), (needsManualMapping || (file && headers.length > 0)) && (_jsxs("div", { className: "rounded-lg border border-border bg-muted/20 p-3 space-y-3", children: [_jsx("p", { className: "text-xs text-muted-foreground", children: needsManualMapping
                            ? "Selecione as colunas correspondentes da planilha Proteus:"
                            : "Colunas identificadas (ajuste se necessário):" }), _jsxs("div", { className: "flex flex-col sm:flex-row gap-3", children: [_jsx(ColumnSelect, { id: "conc-col-produto", label: "Produto / C\u00F3digo", value: mapping.produto, onChange: (v) => {
                                    setMapping((m) => ({ ...m, produto: v }));
                                    resetResult();
                                }, headers: headers, required: true }), _jsx(ColumnSelect, { id: "conc-col-lote", label: "Lote", value: mapping.lote, onChange: (v) => {
                                    setMapping((m) => ({ ...m, lote: v }));
                                    resetResult();
                                }, headers: headers, required: true }), _jsx(ColumnSelect, { id: "conc-col-saldo", label: "Saldo", value: mapping.saldo, onChange: (v) => {
                                    setMapping((m) => ({ ...m, saldo: v }));
                                    resetResult();
                                }, headers: headers, required: true })] })] })), loadError ? (_jsx("p", { className: "text-sm text-destructive", role: "alert", children: loadError })) : null, summary ? (_jsxs("div", { className: "space-y-2", children: [_jsx("p", { className: "text-xs font-medium uppercase tracking-wide text-muted-foreground", children: "Resumo da concilia\u00E7\u00E3o" }), _jsxs("div", { className: "flex flex-wrap gap-2", children: [_jsx(SummaryCard, { label: "Nos dois sistemas", value: summary.matched }), _jsx(SummaryCard, { label: "S\u00F3 ChemCtrl", value: summary.onlyChemCtrl }), _jsx(SummaryCard, { label: "S\u00F3 Proteus", value: summary.onlyProteus }), _jsx(SummaryCard, { label: "Saldos iguais", value: summary.equal }), _jsx(SummaryCard, { label: "Saldos divergentes", value: summary.divergent, emphasize: summary.divergent > 0 }), summary.ambiguous > 0 ? (_jsx(SummaryCard, { label: "Amb\u00EDguos (unidade)", value: summary.ambiguous, emphasize: true })) : null] })] })) : null] }));
}
