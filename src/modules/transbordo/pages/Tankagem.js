import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState, useEffect, useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { entities } from "@transbordo/services/entities";
import { base44 } from "@industrializacao/api/base44Client";
import { Search, X } from "lucide-react";
import { Input } from "@shared/components/ui/input";
import { useToast } from "@shared/components/ui/use-toast";
import TankSilo from "@transbordo/components/tankagem/TankSilo";
import TankagemViewDialog from "@transbordo/components/tankagem/TankagemViewDialog";
import TankaObservacaoDialog from "@transbordo/components/tankagem/TankaObservacaoDialog";
import { formatVolume } from "@transbordo/lib/format";
import { applyDeclaredVolumeDecimals, persistDeclaredVolumeDecimals, } from "@transbordo/lib/declaredVolume";
import { buildTankaDetalhe } from "@transbordo/lib/tankaVolume";
import { mergeTankasUnificadas, buildIndTankaDetalhe, } from "@transbordo/lib/tankaUnificada";
import { listTankaIdsLinkedToEstoque } from "@transbordo/lib/estoqueSaldo";
import { listTankas, normalizeTankaRow, updateTanka, } from "@transbordo/lib/cadastroTankaCentral";
import { listAllAjustesManuais } from "@transbordo/lib/estoqueAjusteManual";
import { listBloqueiosAtivos, peekBloqueiosAtivos, indexBloqueiosAtivos, getBloqueioTanka, BLOQUEIOS_CHANGED_EVENT, } from "@shared/lib/bloqueiosSaldo";
const PRODUCT_COLORS = [
    "#90EE90", "#87CEEB", "#DDA0DD", "#F0E68C", "#FFB6C1",
    "#E6E6FA", "#98FB98", "#FABD74", "#B0E0E6", "#DEB887",
    "#BC8F8F", "#AED581", "#4FC3F7", "#FFD54F", "#FF8A65",
    "#BA68C8", "#7986CB", "#4DB6AC", "#F06292", "#81C784",
];
/** Mesmas cores da Tankagem da Industrialização. */
function tankProductColor(product) {
    if (!product)
        return null;
    const p = String(product)
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
    if (p.includes("sisbrax") && p.includes("ace") && p.includes("75")) {
        return "#86EFAC";
    }
    if (p.includes("acido") && p.includes("acet") && p.includes("glacial")) {
        return "#15803D";
    }
    return null;
}
export default function Tankagem() {
    const location = useLocation();
    const navigate = useNavigate();
    const { toast } = useToast();
    const [tankas, setTankas] = useState([]);
    const [transbordos, setTransbordos] = useState([]);
    const [vasilhames, setVasilhames] = useState([]);
    const [ajustesManuais, setAjustesManuais] = useState([]);
    const [indContainers, setIndContainers] = useState([]);
    const [indStock, setIndStock] = useState([]);
    const [estoqueFilterItem, setEstoqueFilterItem] = useState(null);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [viewDetalhe, setViewDetalhe] = useState(null);
    const [viewOpen, setViewOpen] = useState(false);
    const [obsTank, setObsTank] = useState(null);
    const [obsOpen, setObsOpen] = useState(false);
    const [obsSaving, setObsSaving] = useState(false);
    const [bloqueiosAtivos, setBloqueiosAtivos] = useState(() => peekBloqueiosAtivos() || []);
    const bloqueiosIndex = useMemo(() => indexBloqueiosAtivos(bloqueiosAtivos), [bloqueiosAtivos]);
    useEffect(() => {
        let active = true;
        const refresh = (force = false) => {
            listBloqueiosAtivos({ force })
                .then((rows) => {
                if (active)
                    setBloqueiosAtivos(rows || []);
            })
                .catch(() => { });
        };
        refresh(false);
        const onChanged = () => refresh(true);
        window.addEventListener(BLOQUEIOS_CHANGED_EVENT, onChanged);
        return () => {
            active = false;
            window.removeEventListener(BLOQUEIOS_CHANGED_EVENT, onChanged);
        };
    }, []);
    const estoqueFilterId = location.state?.estoqueId || null;
    const estoqueFilterCodigo = location.state?.estoqueCodigo || null;
    const clearEstoqueFilter = () => {
        setEstoqueFilterItem(null);
        navigate(location.pathname, { replace: true, state: {} });
    };
    useEffect(() => {
        const loadData = async () => {
            try {
                // `entradas.list` antes de `estoque.list`: ambos leem 01_estoque_produtos e
                // compartilham a mesma ida ao banco (ver estoqueProdutos.js).
                const [masterRows, trans, vas, ents, ests, ajustes] = await Promise.all([
                    listTankas(),
                    entities.transbordos.list(),
                    entities.vasilhames.list(),
                    entities.entradas.list(),
                    entities.estoque.list(),
                    listAllAjustesManuais().catch(() => []),
                ]);
                const volumes = applyDeclaredVolumeDecimals({
                    estoque: ests,
                    entradas: ents,
                    transbordos: trans,
                    vasilhames: vas,
                });
                void persistDeclaredVolumeDecimals(volumes);
                setTankas((masterRows || []).map(normalizeTankaRow));
                setTransbordos(volumes.transbordos);
                setVasilhames(volumes.vasilhames);
                setAjustesManuais(ajustes || []);
                try {
                    const loadIndList = async (fn) => {
                        try {
                            const rows = await fn();
                            return Array.isArray(rows) ? rows : [];
                        }
                        catch {
                            return [];
                        }
                    };
                    const [containersInd, stockInd] = await Promise.all([
                        loadIndList(async () => {
                            const tanksOnly = await base44.entities.Container.filter({ type: "Tankagem" }, "-created_date", 1000);
                            if (Array.isArray(tanksOnly) && tanksOnly.length > 0)
                                return tanksOnly;
                            return base44.entities.Container.list("-created_date", 2000);
                        }),
                        loadIndList(() => base44.entities.RawMaterialStock.list("-created_date", 1000)),
                    ]);
                    setIndContainers(containersInd);
                    setIndStock(stockInd);
                }
                catch (indErr) {
                    console.warn("[Tankagem] Industrialização:", indErr);
                    setIndContainers([]);
                    setIndStock([]);
                }
            }
            catch {
                setTankas([]);
                setTransbordos([]);
                setVasilhames([]);
                setIndContainers([]);
                setIndStock([]);
            }
            setLoading(false);
        };
        loadData();
    }, []);
    useEffect(() => {
        if (!estoqueFilterId) {
            setEstoqueFilterItem(null);
            return;
        }
        let cancelled = false;
        entities.estoque
            .list()
            .then((list) => {
            if (cancelled)
                return;
            setEstoqueFilterItem((list || []).find((e) => e.id === estoqueFilterId) || {
                id: estoqueFilterId,
            });
        })
            .catch(() => {
            if (!cancelled)
                setEstoqueFilterItem({ id: estoqueFilterId });
        });
        return () => {
            cancelled = true;
        };
    }, [estoqueFilterId]);
    const tanksWithVolume = useMemo(() => {
        return mergeTankasUnificadas({
            tankas,
            transbordos,
            indContainers,
            indStock,
            ajustes: ajustesManuais,
        }).filter((tank) => !tank.orfaoOperacional);
    }, [tankas, transbordos, indContainers, indStock, ajustesManuais]);
    const sortedTanks = useMemo(() => {
        return [...tanksWithVolume].sort((a, b) => {
            const ta = (a.tanka || a.codigo_itku || "").toString();
            const tb = (b.tanka || b.codigo_itku || "").toString();
            return ta.localeCompare(tb, undefined, { numeric: true });
        });
    }, [tanksWithVolume]);
    const linkedTankaFilter = useMemo(() => {
        if (!estoqueFilterId || !estoqueFilterItem)
            return null;
        return listTankaIdsLinkedToEstoque(estoqueFilterItem, {
            transbordos,
            vasilhames,
        });
    }, [estoqueFilterId, estoqueFilterItem, transbordos, vasilhames]);
    const filteredTanks = useMemo(() => {
        let list = sortedTanks;
        if (linkedTankaFilter) {
            list = list.filter((tank) => {
                const codigo = String(tank.tanka || tank.codigo_itku || "")
                    .trim()
                    .toUpperCase();
                return (linkedTankaFilter.ids.has(tank.id) ||
                    (codigo && linkedTankaFilter.codigos.has(codigo)));
            });
        }
        const q = search.toLowerCase().trim();
        if (!q)
            return list;
        return list.filter((tank) => {
            const tanka = String(tank.tanka || tank.codigo_itku || "").toLowerCase();
            const produto = String(tank.produto || "").toLowerCase();
            const cliente = String(tank.cliente_nome || "").toLowerCase();
            return (tanka.includes(q) ||
                produto.includes(q) ||
                cliente.includes(q));
        });
    }, [sortedTanks, search, linkedTankaFilter]);
    const productColorMap = useMemo(() => {
        const map = {};
        let colorIndex = 0;
        filteredTanks.forEach((tank) => {
            const prod = tank.produto || "";
            if (prod && !(prod in map)) {
                const fixed = tankProductColor(prod);
                if (fixed) {
                    map[prod] = fixed;
                }
                else {
                    map[prod] = PRODUCT_COLORS[colorIndex % PRODUCT_COLORS.length];
                    colorIndex++;
                }
            }
        });
        return map;
    }, [filteredTanks]);
    const groupedByClient = useMemo(() => {
        return filteredTanks.reduce((acc, tank) => {
            const cliente = tank.cliente_nome || "Sem cliente";
            if (!acc[cliente])
                acc[cliente] = [];
            acc[cliente].push(tank);
            return acc;
        }, {});
    }, [filteredTanks]);
    const applyObservacaoLocal = (tank, observacao) => {
        const id = tank?.id || tank?.isotanque?.id;
        if (!id)
            return;
        setTankas((prev) => prev.map((item) => item.id === id ? { ...item, observacao } : item));
    };
    const handleSaveObservacao = async (texto) => {
        if (!obsTank)
            return;
        const value = String(texto || "").trim();
        const tankaId = obsTank.id || obsTank.isotanque?.id;
        if (!tankaId || String(tankaId).startsWith("orfao:")) {
            toast({
                title: "Não foi possível salvar",
                description: "Esta tanka não tem cadastro mestre para receber a observação.",
                variant: "destructive",
            });
            return;
        }
        setObsSaving(true);
        try {
            const saved = await updateTanka(tankaId, { observacao: value || null });
            if (value && String(saved?.observacao || "").trim() !== value) {
                throw new Error("Execute o script 044_tanka_observacao.sql / 049_cadastro_tanka_central.sql no SQL Editor.");
            }
            applyObservacaoLocal(obsTank, value);
            setObsOpen(false);
            setObsTank(null);
            toast({ title: value ? "Observação salva" : "Observação removida" });
        }
        catch (err) {
            toast({
                title: "Não foi possível salvar",
                description: err?.message || "Tente novamente.",
                variant: "destructive",
            });
        }
        finally {
            setObsSaving(false);
        }
    };
    const handleView = (tank) => {
        const fromIndustrializacao = tank.volumeSource === "ind_container" ||
            tank.volumeSource === "ind_stock";
        if (fromIndustrializacao) {
            setViewDetalhe(buildIndTankaDetalhe(tank));
        }
        else {
            setViewDetalhe(buildTankaDetalhe({
                isotanque: {
                    ...(tank.isotanque || tank),
                    produto_nome: tank.produto || tank.isotanque?.produto_nome,
                    cliente_nome: tank.cliente_nome || tank.isotanque?.cliente_nome,
                    capacidade: tank.isotanque?.capacidade || tank.capacidade,
                },
                transbordos,
                ajustes: ajustesManuais,
            }));
        }
        setViewOpen(true);
    };
    return (_jsxs("div", { className: "h-full min-h-0 overflow-y-auto space-y-6", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: "Tankagem" }), _jsxs("p", { className: "text-sm text-muted-foreground mt-0.5", children: [tankas.length, " tanka(s) no cadastro mestre"] })] }), _jsxs("div", { className: "flex items-center gap-4 flex-wrap", children: [_jsxs("div", { className: "relative flex-1 min-w-[260px] max-w-md", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { value: search, onChange: (e) => setSearch(e.target.value), placeholder: "Buscar por tanka, produto ou cliente...", className: "pl-10 bg-card" })] }), estoqueFilterId && (_jsxs("div", { className: "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-primary/10 text-primary text-xs font-medium", children: ["Estoque ", estoqueFilterCodigo || estoqueFilterId, _jsx("button", { type: "button", onClick: clearEstoqueFilter, className: "hover:text-primary/80", title: "Limpar filtro de estoque", "aria-label": "Limpar filtro de estoque", children: _jsx(X, { className: "w-3.5 h-3.5" }) })] }))] }), loading ? (_jsx("div", { className: "flex items-center justify-center py-20", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-blue-600 rounded-full animate-spin" }) })) : Object.entries(groupedByClient).length === 0 ? (_jsx("div", { className: "text-center py-20 text-muted-foreground", children: estoqueFilterId || search.trim()
                    ? "Nenhuma tanka encontrada para o filtro."
                    : "Nenhuma tanka cadastrada." })) : (Object.entries(groupedByClient).map(([cliente, tanks]) => {
                const totalVolume = tanks.reduce((sum, t) => sum + t.volumeAtual, 0);
                return (_jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm p-6", children: [_jsxs("div", { className: "flex items-center gap-3 mb-6 pb-4 border-b border-border flex-wrap", children: [_jsx("span", { className: "w-3 h-3 rounded-full bg-primary/100 flex-shrink-0" }), _jsx("h2", { className: "text-lg font-bold text-foreground", children: cliente }), _jsxs("span", { className: "text-sm text-muted-foreground", children: [tanks.length, " tanka(s)"] }), _jsxs("span", { className: "text-sm font-medium text-foreground/80 ml-auto", children: [formatVolume(totalVolume), " L"] })] }), _jsx("div", { className: "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-6", children: tanks.map((tank) => {
                                const bloqTanka = getBloqueioTanka(bloqueiosIndex, {
                                    tankaId: tank.id || tank.isotanque?.id || null,
                                    tankaCodigo: tank.tanka || tank.isotanque?.nome || "",
                                    codigoItku: tank.codigo_itku || tank.isotanque?.codigo_itku || "",
                                });
                                return (_jsx(TankSilo, { tanka: tank.tanka || tank.codigo_itku, capacidade: Number(tank.isotanque?.capacidade) ||
                                        Number(tank.capacidade) ||
                                        0, volume: tank.volumeAtual, produto: tank.produto, fillColor: tank.produto ? productColorMap[tank.produto] : null, observacao: tank.observacao, bloqueadoVolume: bloqTanka.totalVolumeL, bloqueioMotivo: bloqTanka.motivoTexto, onView: () => handleView(tank), onEdit: () => {
                                        setObsTank(tank);
                                        setObsOpen(true);
                                    } }, tank.id));
                            }) })] }, cliente));
            })), _jsx(TankagemViewDialog, { open: viewOpen, onClose: () => {
                    setViewOpen(false);
                    setViewDetalhe(null);
                }, detalhe: viewDetalhe, bloqueios: viewDetalhe
                    ? getBloqueioTanka(bloqueiosIndex, {
                        tankaId: viewDetalhe.id || viewDetalhe.isotanque_id || null,
                        tankaCodigo: viewDetalhe.tanka || "",
                        codigoItku: viewDetalhe.codigo_itku || "",
                    }).items
                    : [] }), _jsx(TankaObservacaoDialog, { open: obsOpen, tank: obsTank, saving: obsSaving, onClose: () => {
                    if (obsSaving)
                        return;
                    setObsOpen(false);
                    setObsTank(null);
                }, onSave: handleSaveObservacao })] }));
}
