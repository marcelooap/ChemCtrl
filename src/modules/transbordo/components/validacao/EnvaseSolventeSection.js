import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from "react";
import { AlertCircle, Loader2, Warehouse } from "lucide-react";
import { formatMass, formatNum, formatVolume, } from "@transbordo/lib/format";
import { listEnvaseSolventeByEntrada } from "@shared/services/envaseSolvente";
function fmtOptionalText(value) {
    if (value === null || value === undefined)
        return "—";
    const text = String(value).trim();
    return text === "" ? "—" : text;
}
function fmtOptionalNumeric(value, formatter, suffix = "") {
    if (value === null || value === undefined || value === "")
        return "—";
    const n = Number(value);
    if (!Number.isFinite(n))
        return "—";
    return `${formatter(n)}${suffix ? ` ${suffix}` : ""}`;
}
/**
 * Seção exclusiva do modal de visualização da Validação para matérias-primas
 * de origem GRANEL. Consulta exclusivamente `01_envase_solvente` via
 * `id_entrada = 01_estoque_produtos.id` e exibe cada tanque/vasilhame
 * individualmente em tabela organizada.
 */
export default function EnvaseSolventeSection({ idEntrada, open = false, headerAction = null, }) {
    const [loading, setLoading] = useState(false);
    const [rows, setRows] = useState([]);
    const [error, setError] = useState(null);
    const [tableMissing, setTableMissing] = useState(false);
    useEffect(() => {
        if (!open || !idEntrada) {
            setRows([]);
            setError(null);
            setTableMissing(false);
            setLoading(false);
            return undefined;
        }
        let cancelled = false;
        setLoading(true);
        setError(null);
        listEnvaseSolventeByEntrada(idEntrada)
            .then((res) => {
            if (cancelled)
                return;
            setRows(res.rows || []);
            setError(res.error || null);
            setTableMissing(Boolean(res.tableMissing));
        })
            .catch((err) => {
            if (cancelled)
                return;
            setRows([]);
            setError(err?.message || "Não foi possível carregar os tanques de destino.");
        })
            .finally(() => {
            if (!cancelled)
                setLoading(false);
        });
        return () => {
            cancelled = true;
        };
    }, [open, idEntrada]);
    const th = "px-3 py-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground whitespace-nowrap";
    const td = "px-3 py-2.5 text-sm text-foreground align-middle";
    return (_jsxs("section", { className: "rounded-xl border border-border/80 bg-card shadow-sm overflow-hidden", children: [_jsxs("div", { className: "flex items-center justify-between gap-3 border-b border-border/60 bg-muted/40 px-4 py-2.5", children: [_jsxs("div", { className: "flex items-center gap-2 min-w-0", children: [_jsx("span", { className: "inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary shrink-0", children: _jsx(Warehouse, { className: "h-3.5 w-3.5" }) }), _jsx("h3", { className: "text-sm font-semibold text-foreground truncate", children: "Tanques / Vasilhames de Destino" })] }), _jsxs("div", { className: "flex items-center gap-1.5 shrink-0", children: [!loading && rows.length > 0 ? (_jsx("span", { className: "rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold tabular-nums text-foreground/70", children: rows.length })) : null, headerAction] })] }), _jsx("div", { className: "p-4", children: loading ? (_jsxs("div", { className: "flex items-center gap-2 py-4 text-xs text-muted-foreground", role: "status", "aria-live": "polite", children: [_jsx(Loader2, { className: "h-4 w-4 animate-spin text-primary" }), _jsx("span", { children: "Carregando tanques e vasilhames de destino..." })] })) : error ? (_jsxs("div", { className: "flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-800", children: [_jsx(AlertCircle, { className: "h-4 w-4 shrink-0" }), _jsx("span", { children: error })] })) : rows.length === 0 ? (_jsx("p", { className: "text-xs text-muted-foreground py-1", children: tableMissing
                        ? "A tabela 01_envase_solvente ainda não está disponível neste ambiente. Nenhum tanque/vasilhame de destino foi carregado."
                        : "Nenhum tanque ou vasilhame de destino registrado em 01_envase_solvente para esta entrada." })) : (_jsx("div", { className: "-mx-4 -my-4 overflow-x-auto", children: _jsxs("table", { className: "w-full min-w-[920px] text-sm", children: [_jsx("thead", { className: "border-b border-border/60 bg-muted/20", children: _jsxs("tr", { className: "text-left", children: [_jsx("th", { className: `${th} text-center w-12`, children: "#" }), _jsx("th", { className: th, children: "Barril / Tanque" }), _jsx("th", { className: th, children: "Placa" }), _jsx("th", { className: th, children: "Lote" }), _jsx("th", { className: `${th} text-right`, children: "Volume" }), _jsx("th", { className: `${th} text-right`, children: "Densidade" }), _jsx("th", { className: `${th} text-right`, children: "Massa" }), _jsx("th", { className: `${th} text-right`, children: "Tara" }), _jsx("th", { className: th, children: "Lacres" }), _jsx("th", { className: th, children: "GPS" }), _jsx("th", { className: th, children: "Menor Teste" })] }) }), _jsx("tbody", { children: rows.map((row, idx) => (_jsxs("tr", { className: "border-b border-border/40 last:border-0 hover:bg-muted/20 transition-colors", children: [_jsx("td", { className: `${td} text-center tabular-nums text-muted-foreground`, children: String(idx + 1).padStart(2, "0") }), _jsx("td", { className: `${td} font-medium whitespace-nowrap`, children: fmtOptionalText(row.n_barril) }), _jsx("td", { className: `${td} whitespace-nowrap`, children: fmtOptionalText(row.n_placa) }), _jsx("td", { className: `${td} whitespace-nowrap`, children: fmtOptionalText(row.lote) }), _jsx("td", { className: `${td} text-right font-semibold tabular-nums whitespace-nowrap`, children: fmtOptionalNumeric(row.volume, formatVolume, "L") }), _jsx("td", { className: `${td} text-right tabular-nums whitespace-nowrap`, children: _jsxs("div", { className: "inline-flex items-center justify-end gap-1.5", children: [_jsx("span", { children: fmtOptionalNumeric(row.densidade, (n) => formatNum(n, 4)) }), row.densidade_tabelada ? (_jsx("span", { className: "inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700", children: "Tabelada" })) : null] }) }), _jsx("td", { className: `${td} text-right tabular-nums whitespace-nowrap`, children: fmtOptionalNumeric(row.massa, formatMass, "kg") }), _jsx("td", { className: `${td} text-right tabular-nums whitespace-nowrap`, children: fmtOptionalNumeric(row.tara, formatMass, "kg") }), _jsx("td", { className: `${td} whitespace-nowrap`, children: fmtOptionalText(row.lacres) }), _jsx("td", { className: `${td} whitespace-nowrap`, children: fmtOptionalText(row.gps) }), _jsx("td", { className: `${td} whitespace-nowrap`, children: fmtOptionalText(row.menor_teste) })] }, row.id || idx))) })] }) })) })] }));
}
