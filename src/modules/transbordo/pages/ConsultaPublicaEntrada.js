import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { ThemeProvider } from "@/lib/theme/ThemeProvider";
import { fetchPublicEntradaInfo } from "@transbordo/api/publicApi";
import { getQuantidadeNotaFiscal } from "@transbordo/lib/conversao";
import { formatDensidade, formatMass, formatQuantidade, formatVolume, parseNumero } from "@transbordo/lib/format";
import { formatEtiquetaEmbalagemPlaca } from "@transbordo/lib/etiquetaConfig";
import { getTipoRecebimentoLabel, resolveTipoRecebimento } from "@transbordo/lib/tipoRecebimento";
import { AlertCircle, Loader2, Package, ShieldCheck } from "lucide-react";
function useForceLightMode() {
    useEffect(() => {
        const html = document.documentElement;
        const hadDark = html.classList.contains("dark");
        html.classList.remove("dark");
        html.classList.add("light");
        html.style.colorScheme = "light";
        return () => {
            html.classList.remove("light");
            html.style.colorScheme = "";
            if (hadDark)
                html.classList.add("dark");
        };
    }, []);
}
function asArray(value) {
    if (Array.isArray(value))
        return value;
    if (typeof value === "string" && value.trim()) {
        try {
            const parsed = JSON.parse(value);
            return Array.isArray(parsed) ? parsed : [];
        }
        catch {
            return [];
        }
    }
    return [];
}
function filled(value) {
    if (value == null)
        return false;
    const text = String(value).trim();
    return text !== "" && text !== "—" && text !== "-";
}
function formatDate(value) {
    if (!filled(value))
        return "";
    const raw = String(value);
    const date = raw.includes("T") ? new Date(raw) : new Date(`${raw.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(date.getTime()))
        return raw;
    return date.toLocaleDateString("pt-BR");
}
function origemLabel(origem) {
    return origem === "industrializacao" || origem === "MATERIA_PRIMA"
        ? "Matéria-prima"
        : "Armazenagem";
}
function embalagemTexto(lote) {
    const tipo = resolveTipoRecebimento(lote);
    if (tipo === "granel")
        return "Granel";
    if (tipo === "vasilhame") {
        return formatEtiquetaEmbalagemPlaca(lote?.placa, lote?.barril) || "Vasilhame";
    }
    const named = String(lote?.tipo_embalagem || "").trim();
    if (named && !/^embalado$/i.test(named))
        return named;
    return "Embalado";
}
function Field({ label, value }) {
    if (!filled(value))
        return null;
    return (_jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "text-[11px] font-medium uppercase tracking-wide text-gray-500", children: label }), _jsx("p", { className: "text-sm font-semibold text-gray-900 break-words", children: value })] }));
}
function Section({ title, children }) {
    return (_jsxs("section", { className: "bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden", children: [_jsx("div", { className: "px-5 py-3 border-b border-gray-100", children: _jsx("h2", { className: "text-xs font-semibold uppercase tracking-wide text-gray-500", children: title }) }), _jsx("div", { className: "px-5 py-4", children: children })] }));
}
function quantidadeTexto(lote, info, lotesCount) {
    const quantidade = getQuantidadeNotaFiscal(lote, {
        granel_margem: info?.pesagem?.margem,
        granel_peso_minimo: info?.pesagem?.peso_minimo,
        granel_erro_admissivel: info?.pesagem?.erro_admissivel,
        quantidade: info?.quantidade,
        unidade_medida: lote?.unidade_medida || info?.unidade,
    }, { lotesCount });
    return formatQuantidade(quantidade, { empty: "" });
}
function quantidadeRecebidaTexto(lote) {
    const declarada = getQuantidadeNotaFiscal(lote, {}, { lotesCount: 99 });
    const operacional = parseNumero(lote?.quantidade);
    if (!operacional)
        return "";
    if (declarada != null && Math.abs(Number(declarada) - operacional) <= 0.5)
        return "";
    return formatQuantidade(operacional, { empty: "" });
}
function ConsultaPublicaEntradaPage() {
    const { token } = useParams();
    const [info, setInfo] = useState(null);
    const [loading, setLoading] = useState(true);
    const [notFound, setNotFound] = useState(false);
    useForceLightMode();
    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const data = await fetchPublicEntradaInfo(token);
                if (cancelled)
                    return;
                if (data?.codigo || data?.cliente || asArray(data?.lotes).length > 0) {
                    setInfo(data);
                    return;
                }
                setNotFound(true);
            }
            catch {
                if (!cancelled)
                    setNotFound(true);
            }
            finally {
                if (!cancelled)
                    setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [token]);
    if (loading) {
        return (_jsx("div", { className: "min-h-screen flex items-center justify-center bg-gradient-to-b from-gray-50 to-gray-100", style: { colorScheme: "light" }, children: _jsxs("div", { className: "flex flex-col items-center gap-3", children: [_jsx(Loader2, { className: "w-8 h-8 animate-spin", style: { color: "#1e56a0" } }), _jsx("p", { className: "text-sm text-gray-500", children: "Carregando recebimento\u2026" })] }) }));
    }
    if (notFound || !info) {
        return (_jsx("div", { className: "min-h-screen flex items-center justify-center bg-gradient-to-b from-gray-50 to-gray-100 p-4", style: { colorScheme: "light" }, children: _jsxs("div", { className: "max-w-md w-full bg-white rounded-2xl shadow-lg border border-gray-200 p-8 text-center", children: [_jsx(AlertCircle, { className: "w-12 h-12 mx-auto mb-3 text-gray-400" }), _jsx("h1", { className: "text-xl font-bold text-gray-800 mb-2", children: "Recebimento n\u00E3o encontrado" }), _jsxs("p", { className: "text-sm text-gray-500", children: ["Este c\u00F3digo QR n\u00E3o corresponde a um recebimento v\u00E1lido.", _jsx("br", {}), "Verifique a etiqueta e tente novamente."] })] }) }));
    }
    const lotes = asArray(info.lotes);
    const transbordos = asArray(info.transbordos);
    const pesagem = info.pesagem && typeof info.pesagem === "object" ? info.pesagem : null;
    const titulo = lotes.length === 1
        ? (lotes[0].produto_nome || "Recebimento")
        : "Recebimento";
    return (_jsx("div", { className: "min-h-screen bg-gradient-to-b from-gray-50 to-gray-100 py-4 px-4 sm:py-8", style: { colorScheme: "light" }, children: _jsxs("div", { className: "max-w-3xl mx-auto space-y-4", children: [_jsxs("div", { className: "bg-white rounded-2xl shadow-lg border border-gray-200 overflow-hidden", children: [_jsxs("div", { className: "px-6 py-4 flex items-center justify-between", style: { background: "#1e56a0" }, children: [_jsx("span", { className: "text-white text-lg font-bold", children: "ChemCtrl" }), _jsx("span", { className: "text-white text-xs font-medium opacity-90", children: "Consulta p\u00FAblica" })] }), _jsxs("div", { className: "px-6 py-5", children: [_jsxs("div", { className: "flex items-center gap-2 mb-1", children: [_jsx(ShieldCheck, { className: "w-4 h-4", style: { color: "#00875a" } }), _jsx("p", { className: "text-xs font-semibold uppercase tracking-wider text-gray-500", children: "Recebimento verificado" })] }), _jsx("h1", { className: "text-xl font-bold text-gray-900", children: titulo }), info.codigo ? _jsx("p", { className: "text-sm text-gray-500 mt-0.5", children: info.codigo }) : null] }), _jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 gap-4 px-6 pb-5", children: [_jsx(Field, { label: "Data", value: formatDate(info.data) }), _jsx(Field, { label: "Cliente", value: info.cliente }), _jsx(Field, { label: "Nota fiscal", value: info.nota_fiscal }), _jsx(Field, { label: "Fornecedor", value: info.fornecedor }), _jsx(Field, { label: "Origem", value: info.origem ? origemLabel(info.origem) : "" })] })] }), _jsx(Section, { title: "Lotes", children: lotes.length === 0 ? (_jsx("p", { className: "text-sm text-gray-500", children: "Nenhum lote informado." })) : (_jsx("div", { className: "space-y-4", children: lotes.map((lote, index) => {
                            const nota = filled(lote.nota_fiscal) && lote.nota_fiscal !== info.nota_fiscal
                                ? lote.nota_fiscal
                                : "";
                            return (_jsxs("article", { className: "rounded-xl border border-gray-200 p-4", children: [_jsxs("div", { className: "flex items-start gap-2 mb-3", children: [_jsx(Package, { className: "w-4 h-4 mt-0.5 text-gray-400 shrink-0" }), _jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "font-semibold text-gray-900 break-words", children: lote.produto_nome || "Produto" }), filled(lote.produto_codigo) ? (_jsxs("p", { className: "text-xs text-gray-500", children: ["C\u00F3digo ", lote.produto_codigo] })) : null] })] }), _jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 gap-3", children: [_jsx(Field, { label: "Lote", value: lote.lote }), _jsx(Field, { label: "Nota fiscal", value: nota || (!info.nota_fiscal ? lote.nota_fiscal : "") }), _jsx(Field, { label: "Quantidade", value: quantidadeTexto(lote, info, lotes.length) }), _jsx(Field, { label: "Unidade", value: lote.unidade_medida || info.unidade }), _jsx(Field, { label: "Quantidade recebida", value: quantidadeRecebidaTexto(lote) }), _jsx(Field, { label: "Fabrica\u00E7\u00E3o", value: formatDate(lote.data_fabricacao) }), _jsx(Field, { label: "Validade", value: formatDate(lote.data_validade) }), _jsx(Field, { label: "Densidade", value: filled(lote.densidade) ? formatDensidade(lote.densidade, { empty: "" }) : "" }), _jsx(Field, { label: "Tipo", value: getTipoRecebimentoLabel(resolveTipoRecebimento(lote)) }), _jsx(Field, { label: "Embalagem", value: embalagemTexto(lote) }), _jsx(Field, { label: "Volume", value: filled(lote.volume) ? `${formatVolume(lote.volume, { empty: "" })} L` : "" }), _jsx(Field, { label: "Peso l\u00EDquido", value: filled(lote.peso_liquido) ? `${formatMass(lote.peso_liquido, { empty: "" })} kg` : "" }), _jsx(Field, { label: "Peso bruto", value: filled(lote.peso_bruto) ? `${formatMass(lote.peso_bruto, { empty: "" })} kg` : "" }), _jsx(Field, { label: "Tara", value: filled(lote.tara) ? `${formatMass(lote.tara, { empty: "" })} kg` : "" }), _jsx(Field, { label: "Embalagens", value: filled(lote.quantidade_embalagens) ? formatQuantidade(lote.quantidade_embalagens, { empty: "" }) : "" }), _jsx(Field, { label: "Lacres", value: lote.lacres })] })] }, `${lote.lote || "lote"}-${index}`));
                        }) })) }), pesagem ? (_jsx(Section, { title: "Pesagem", children: _jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-3 gap-3", children: [_jsx(Field, { label: "Ticket", value: pesagem.ticket }), _jsx(Field, { label: "Peso bruto", value: filled(pesagem.peso_bruto) ? `${formatMass(pesagem.peso_bruto, { empty: "" })} kg` : "" }), _jsx(Field, { label: "Peso l\u00EDquido", value: filled(pesagem.peso_liquido) ? `${formatMass(pesagem.peso_liquido, { empty: "" })} kg` : "" }), _jsx(Field, { label: "Valida\u00E7\u00E3o bruto", value: filled(pesagem.validacao_bruto) ? `${formatMass(pesagem.validacao_bruto, { empty: "" })} kg` : "" }), _jsx(Field, { label: "Valida\u00E7\u00E3o l\u00EDquido", value: filled(pesagem.validacao_liquido) ? `${formatMass(pesagem.validacao_liquido, { empty: "" })} kg` : "" }), _jsx(Field, { label: "Margem", value: pesagem.margem === "dentro" ? "Dentro" : pesagem.margem === "fora" ? "Fora" : "" }), _jsx(Field, { label: "Peso m\u00EDnimo", value: filled(pesagem.peso_minimo) ? `${formatMass(pesagem.peso_minimo, { empty: "" })} kg` : "" }), _jsx(Field, { label: "Peso m\u00E1ximo", value: filled(pesagem.peso_maximo) ? `${formatMass(pesagem.peso_maximo, { empty: "" })} kg` : "" }), _jsx(Field, { label: "Erro admiss\u00EDvel", value: filled(pesagem.erro_admissivel) ? `${formatMass(pesagem.erro_admissivel, { empty: "" })} kg` : "" })] }) })) : null, transbordos.length > 0 ? (_jsx(Section, { title: "Transbordo", children: _jsx("div", { className: "space-y-4", children: transbordos.map((op, index) => {
                            const destinos = asArray(op.destinos);
                            return (_jsxs("article", { className: "rounded-xl border border-gray-200 p-4", children: [_jsxs("div", { className: "grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3", children: [_jsx(Field, { label: "OP", value: op.codigo }), _jsx(Field, { label: "Data", value: formatDate(op.data) }), _jsx(Field, { label: "Volume", value: filled(op.volume_total) ? `${formatVolume(op.volume_total, { empty: "" })} L` : "" }), _jsx(Field, { label: "Massa", value: filled(op.massa_total) ? `${formatMass(op.massa_total, { empty: "" })} kg` : "" })] }), destinos.length > 0 ? (_jsx("div", { className: "overflow-x-auto", children: _jsxs("table", { className: "w-full text-sm border border-gray-200 rounded-lg overflow-hidden", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-gray-50 text-left text-[11px] uppercase tracking-wide text-gray-500", children: [_jsx("th", { className: "px-3 py-2 font-medium", children: "Destino" }), _jsx("th", { className: "px-3 py-2 font-medium", children: "Volume" }), _jsx("th", { className: "px-3 py-2 font-medium", children: "Peso l\u00EDquido" }), _jsx("th", { className: "px-3 py-2 font-medium", children: "Lacres" })] }) }), _jsx("tbody", { children: destinos.map((destino, destinoIndex) => {
                                                        const nome = [destino.tipo, formatEtiquetaEmbalagemPlaca(destino.placa, destino.barril) || destino.tanka]
                                                            .filter(filled)
                                                            .join(" · ") || "—";
                                                        return (_jsxs("tr", { className: "border-t border-gray-100", children: [_jsx("td", { className: "px-3 py-2 text-gray-800", children: nome }), _jsx("td", { className: "px-3 py-2 text-gray-800", children: filled(destino.volume) ? `${formatVolume(destino.volume, { empty: "—" })} L` : "—" }), _jsx("td", { className: "px-3 py-2 text-gray-800", children: filled(destino.peso_liquido) ? `${formatMass(destino.peso_liquido, { empty: "—" })} kg` : "—" }), _jsx("td", { className: "px-3 py-2 text-gray-800", children: filled(destino.lacres) ? destino.lacres : "—" })] }, destinoIndex));
                                                    }) })] }) })) : null] }, `${op.codigo || "op"}-${index}`));
                        }) }) })) : null, _jsx("p", { className: "text-center text-xs text-gray-400 leading-relaxed pb-4", children: "Consulta p\u00FAblica do recebimento. N\u00E3o requer login." })] }) }));
}
export default function ConsultaPublicaEntrada() {
    return (_jsx(ThemeProvider, { forcedTheme: "light", enableSystem: false, children: _jsx(ConsultaPublicaEntradaPage, {}) }));
}
