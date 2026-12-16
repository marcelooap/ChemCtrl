import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Package, ExternalLink, CheckCircle2 } from "lucide-react";
import { formatVolume } from "@transbordo/lib/format";
import { getDominantLote } from "@transbordo/lib/vasilhameComposicao";
function getDataEnvase(v) {
    const fromComp = (v.composicao || []).map((c) => c?.data).find(Boolean);
    return fromComp || v.created_date || v.created_at || null;
}
function calcDiasNoPatio(v) {
    const dataEnvase = getDataEnvase(v);
    if (!dataEnvase)
        return null;
    const envase = new Date(String(dataEnvase).slice(0, 10) + "T00:00:00");
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    return Math.floor((hoje - envase) / (1000 * 60 * 60 * 24));
}
export default function FractionalYardCard({ items = [], loading = false }) {
    const navigate = useNavigate();
    const visibleItems = items.slice(0, 3);
    return (_jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm flex flex-col min-h-0", children: [_jsxs("div", { className: "px-5 py-4 border-b border-border flex items-center justify-between gap-3", children: [_jsxs("div", { className: "flex items-baseline gap-2 min-w-0", children: [_jsx("h3", { className: "text-sm font-semibold text-foreground truncate", children: "Vasilhames Fracionados no P\u00E1tio" }), _jsxs("span", { className: "text-xs font-medium text-muted-foreground tabular-nums", children: ["(", loading ? "…" : items.length, ")"] })] }), _jsxs("button", { type: "button", onClick: () => navigate("/chemflow/vasilhames"), className: "text-xs font-medium inline-flex items-center gap-1.5 text-cyan-600 dark:text-cyan-400 hover:underline shrink-0 cursor-pointer", children: ["Visualizar P\u00E1tio", _jsx(ArrowRight, { className: "w-3.5 h-3.5" })] })] }), _jsx("div", { className: "p-4 space-y-2.5 flex-1", children: loading ? (_jsx("div", { className: "px-4 py-6 text-center text-sm text-muted-foreground", children: "Carregando vasilhames..." })) : visibleItems.length === 0 ? (_jsxs("div", { className: "rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-6 flex items-center justify-center gap-2 text-emerald-700 dark:text-emerald-400", children: [_jsx(CheckCircle2, { className: "w-4 h-4 shrink-0" }), _jsx("p", { className: "text-sm font-medium", children: "Nenhum vasilhame fracionado no p\u00E1tio." })] })) : (visibleItems.map((v) => {
                    const codigo = v.codigo || "—";
                    const placa = v.placa || "—";
                    const barril = v.barril || "—";
                    const produto = v.produto_nome || "—";
                    const lote = getDominantLote(v.composicao) || v.lote || "—";
                    const dias = calcDiasNoPatio(v);
                    const volumeLabel = `${formatVolume(v.volume, { empty: "—" })} L`;
                    return (_jsxs("div", { onClick: () => navigate("/chemflow/vasilhames"), className: "group rounded-xl border border-border bg-muted/25 dark:bg-slate-900/50 hover:bg-muted/45 dark:hover:bg-slate-800/60 px-4 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer", children: [_jsxs("div", { className: "flex items-center gap-3 min-w-0 flex-1", children: [_jsx("div", { className: "w-9 h-9 rounded-lg bg-cyan-500/15 border border-cyan-500/25 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0", children: _jsx(Package, { className: "w-4 h-4" }) }), _jsxs("div", { className: "min-w-0 flex-1", children: [_jsxs("div", { className: "flex items-center gap-2 flex-wrap", children: [_jsx("span", { className: "text-xs font-mono text-muted-foreground tabular-nums", children: codigo }), _jsx("span", { className: "text-sm font-semibold text-foreground truncate", children: placa }), barril !== "—" && (_jsxs(_Fragment, { children: [_jsx("span", { className: "text-muted-foreground/50 text-xs", children: "\u2022" }), _jsxs("span", { className: "text-xs font-medium text-foreground/85 truncate", children: ["Barril ", barril] })] })), produto !== "—" && (_jsxs(_Fragment, { children: [_jsx("span", { className: "text-muted-foreground/50 text-xs", children: "\u2022" }), _jsx("span", { className: "text-xs font-medium text-foreground/85 truncate", children: produto })] }))] }), _jsxs("p", { className: "text-xs text-muted-foreground mt-0.5 truncate", children: [_jsxs("span", { children: ["Lote: ", lote] }), _jsx("span", { className: "mx-1.5 opacity-50", children: "|" }), _jsx("span", { children: dias == null
                                                            ? "Dias no pátio: —"
                                                            : `${dias} dia${dias !== 1 ? "s" : ""} no pátio` })] })] })] }), _jsxs("div", { className: "flex items-center gap-2.5 shrink-0", children: [_jsx("span", { className: "inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold tabular-nums bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/25", children: volumeLabel }), _jsx(ExternalLink, { className: "w-3.5 h-3.5 text-muted-foreground group-hover:text-cyan-600 dark:group-hover:text-cyan-400 transition-colors" })] })] }, v.id));
                })) }), !loading && items.length > 3 && (_jsx("div", { className: "px-5 py-3 border-t border-border flex items-center justify-between", children: _jsxs("button", { type: "button", onClick: () => navigate("/chemflow/vasilhames"), className: "text-xs font-medium inline-flex items-center gap-1.5 text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer", children: ["Ver todos os vasilhames fracionados (", items.length, ")", _jsx(ArrowRight, { className: "w-3.5 h-3.5" })] }) }))] }));
}
