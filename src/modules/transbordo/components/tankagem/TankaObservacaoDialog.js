import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from "react";
import { Button } from "@shared/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, } from "@shared/components/ui/dialog";
import { Textarea } from "@shared/components/ui/textarea";
import { formatVolume } from "@transbordo/lib/format";
const MAX_OBS = 160;
function InfoItem({ label, value }) {
    return (_jsxs("div", { className: "min-w-0 space-y-0.5", children: [_jsx("p", { className: "text-xs text-muted-foreground", children: label }), _jsx("p", { className: "truncate text-sm font-semibold text-foreground", title: value || undefined, children: value || "—" })] }));
}
export default function TankaObservacaoDialog({ open, tank, saving = false, onClose, onSave, }) {
    const [texto, setTexto] = useState("");
    useEffect(() => {
        if (!open)
            return;
        setTexto(String(tank?.observacao || ""));
    }, [open, tank]);
    const nome = tank?.tanka || tank?.tankaCodigo || tank?.codigo_itku || "—";
    const capacidade = Number(tank?.isotanque?.capacidade) ||
        Number(tank?.indTank?.capacity) ||
        Number(tank?.capacidade) ||
        0;
    return (_jsx(Dialog, { open: open, onOpenChange: (next) => !next && !saving && onClose(), children: _jsxs(DialogContent, { className: "max-w-lg", children: [_jsx(DialogHeader, { children: _jsxs(DialogTitle, { children: ["Tanka ", nome] }) }), _jsxs("div", { className: "grid grid-cols-2 gap-4 rounded-lg bg-muted/40 p-4", children: [_jsx(InfoItem, { label: "Produto", value: tank?.produto }), _jsx(InfoItem, { label: "Cliente", value: tank?.cliente_nome }), _jsx(InfoItem, { label: "Volume", value: `${formatVolume(tank?.volumeAtual || 0)} L` }), _jsx(InfoItem, { label: "Capacidade", value: capacidade > 0 ? `${formatVolume(capacidade)} L` : "—" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx("label", { htmlFor: "tanka-observacao", className: "text-sm font-medium text-foreground", children: "Observa\u00E7\u00E3o" }), _jsx(Textarea, { id: "tanka-observacao", value: texto, maxLength: MAX_OBS, rows: 3, placeholder: "Ex.: aguardando an\u00E1lise, reservado para embarque...", onChange: (event) => setTexto(event.target.value), disabled: saving }), _jsxs("p", { className: "text-right text-xs text-muted-foreground", children: [texto.trim().length, "/", MAX_OBS] })] }), _jsxs(DialogFooter, { children: [_jsx(Button, { type: "button", variant: "outline", onClick: onClose, disabled: saving, children: "Cancelar" }), _jsx(Button, { type: "button", onClick: () => onSave(texto), disabled: saving, children: saving ? "Salvando..." : "Salvar" })] })] }) }));
}
