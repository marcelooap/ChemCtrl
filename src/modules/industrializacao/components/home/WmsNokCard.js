import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, FlaskConical, Loader2 } from 'lucide-react';
import { base44 } from '@industrializacao/api/base44Client';
import { upsertEntradaFromMp } from '@industrializacao/lib/syncMpEntradaTransbordo';
import { invalidateTransbordoWorkspaceCache } from '@transbordo/services/transbordoWorkspace';
import { useToast } from '@shared/components/ui/use-toast';
import { fmtNumber } from '@/i18n/formatters';
import RawMaterialViewDialog from '@industrializacao/components/estoque/RawMaterialViewDialog';
export default function WmsNokCard({ items = [] }) {
    const navigate = useNavigate();
    const { toast } = useToast();
    const [releasingId, setReleasingId] = useState(null);
    const [viewingItem, setViewingItem] = useState(null);
    // Ordena do mais antigo para o mais novo e limita a 3 itens
    const sortedOldestFirst = useMemo(() => {
        return [...items].sort((a, b) => {
            const ta = a.created_date ? new Date(a.created_date).getTime() : 0;
            const tb = b.created_date ? new Date(b.created_date).getTime() : 0;
            return ta - tb;
        });
    }, [items]);
    const visibleItems = sortedOldestFirst.slice(0, 3);
    const totalCount = sortedOldestFirst.length;
    const handleRelease = async (item) => {
        setReleasingId(item.id);
        try {
            await base44.entities.RawMaterialStock.update(item.id, { status_wms: true });
            await upsertEntradaFromMp({ ...item, status_wms: true });
            invalidateTransbordoWorkspaceCache();
            toast({ title: `Insumo ${item.mp_code || item.mp_name} liberado no WMS.` });
        }
        catch (err) {
            toast({
                title: 'Erro ao liberar insumo',
                description: err?.message,
                variant: 'destructive',
            });
        }
        finally {
            setReleasingId(null);
        }
    };
    return (_jsxs("div", { className: "bg-card rounded-xl border border-border shadow-sm flex flex-col min-h-0", children: [_jsxs("div", { className: "px-5 py-4 border-b border-border flex items-center justify-between gap-3 flex-wrap", children: [_jsxs("div", { className: "flex items-center gap-2.5 flex-wrap min-w-0", children: [_jsx("h3", { className: "text-sm font-semibold text-foreground truncate", children: "Mat\u00E9rias Primas - WMS" }), _jsxs("span", { className: "inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400 shrink-0", children: [_jsx(AlertTriangle, { className: "w-3 h-3 shrink-0" }), "Pendente de libera\u00E7\u00E3o no WMS"] })] }), _jsx("span", { className: "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold tabular-nums shrink-0 bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/25", children: totalCount })] }), _jsx("div", { className: "p-4 space-y-2.5 flex-1", children: visibleItems.length === 0 ? (_jsxs("div", { className: "rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-6 flex items-center justify-center gap-2 text-emerald-700 dark:text-emerald-400", children: [_jsx(CheckCircle2, { className: "w-4 h-4 shrink-0" }), _jsx("p", { className: "text-sm font-medium", children: "Nenhuma mat\u00E9ria-prima com status WMS NOK." })] })) : (visibleItems.map((s) => {
                    const qty = fmtNumber(Math.round(Number(s.current_stock) || 0), {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 0,
                    });
                    const isReleasing = releasingId === s.id;
                    return (_jsxs("div", { className: "rounded-xl border border-rose-500/30 bg-rose-500/[0.06] dark:bg-rose-950/25 px-4 py-3 flex items-center justify-between gap-3 transition-colors hover:border-rose-500/45", children: [_jsxs("div", { className: "flex items-center gap-3 min-w-0 flex-1", children: [_jsx("div", { className: "w-9 h-9 rounded-lg bg-rose-500/15 border border-rose-500/25 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0", children: _jsx(FlaskConical, { className: "w-4 h-4" }) }), _jsxs("div", { className: "min-w-0 flex-1", children: [_jsx("p", { className: "text-sm font-semibold text-foreground truncate", children: s.client || '—' }), _jsxs("p", { className: "text-xs text-muted-foreground mt-0.5 truncate", children: [_jsxs("span", { className: "font-mono", children: ["C\u00F3d: ", s.mp_code || '—'] }), _jsx("span", { className: "mx-1.5 opacity-50", children: "|" }), _jsxs("span", { children: ["MP: ", s.mp_name || '—'] }), _jsx("span", { className: "mx-1.5 opacity-50", children: "|" }), _jsxs("span", { children: ["Lote: ", s.lot || '—'] })] })] })] }), _jsxs("div", { className: "flex items-center gap-2 shrink-0", children: [_jsxs("span", { className: "inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold tabular-nums bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/25", children: [qty, " ", s.unit || ''] }), _jsxs("button", { type: "button", onClick: () => handleRelease(s), disabled: isReleasing, className: "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 disabled:opacity-50 transition-colors cursor-pointer", children: [isReleasing && _jsx(Loader2, { className: "w-3 h-3 animate-spin" }), "Liberar WMS"] }), _jsx("button", { type: "button", onClick: () => setViewingItem(s), className: "inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-medium border border-border bg-background/70 dark:bg-slate-800/80 text-foreground/90 hover:bg-accent transition-colors cursor-pointer", children: "Visualizar" })] })] }, s.id));
                })) }), totalCount > 3 && (_jsx("div", { className: "px-5 py-3 border-t border-border flex items-center justify-between", children: _jsxs("button", { type: "button", onClick: () => navigate('/estoque?wms=nok'), className: "text-xs font-medium inline-flex items-center gap-1.5 text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer", children: ["Ver todas as pend\u00EAncias WMS NOK (", totalCount, ")", _jsx(ArrowRight, { className: "w-3.5 h-3.5" })] }) })), _jsx(RawMaterialViewDialog, { item: viewingItem, open: Boolean(viewingItem), onOpenChange: (open) => {
                    if (!open)
                        setViewingItem(null);
                } })] }));
}
