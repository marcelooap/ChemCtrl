import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { Input } from "@shared/components/ui/input";
import { Label } from "@shared/components/ui/label";
import NumberInputBr from "@transbordo/components/NumberInputBr";
export default function EntradaElementosModal({ open, onClose, onSave, saving = false, proximosPreview = "F001", }) {
    const [dataCompra, setDataCompra] = useState("");
    const [tipo, setTipo] = useState("Cartucho");
    const [marca, setMarca] = useState("");
    const [quantidade, setQuantidade] = useState("1");
    useEffect(() => {
        if (!open)
            return;
        setDataCompra(new Date().toISOString().split("T")[0]);
        setTipo("Cartucho");
        setMarca("");
        setQuantidade("1");
    }, [open]);
    const qtd = Math.max(0, Math.round(Number(quantidade) || 0));
    const handleSave = async () => {
        if (qtd < 1)
            return;
        await onSave({
            data_compra: dataCompra || null,
            tipo: tipo || "Cartucho",
            marca: (marca || "").trim(),
            quantidade: qtd,
        });
    };
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && onClose(), children: _jsxs(DialogContent, { className: "max-w-md", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: "Entrada de elementos" }) }), _jsxs("div", { className: "space-y-4", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { htmlFor: "elem-data", children: "Data da compra" }), _jsx(Input, { id: "elem-data", type: "date", value: dataCompra, onChange: (e) => setDataCompra(e.target.value) })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { htmlFor: "elem-tipo", children: "Tipo" }), _jsx(Input, { id: "elem-tipo", value: tipo, readOnly: true, className: "bg-muted/50" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { htmlFor: "elem-marca", children: "Marca" }), _jsx(Input, { id: "elem-marca", value: marca, onChange: (e) => setMarca(e.target.value), placeholder: "Ex.: Pall, 3M..." })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { htmlFor: "elem-qtd", children: "Quantidade" }), _jsx(NumberInputBr, { id: "elem-qtd", decimals: 0, min: 1, value: quantidade, onChange: (v) => setQuantidade(v === "" ? "" : v), placeholder: "Ex.: 3" }), _jsxs("p", { className: "text-xs text-muted-foreground", children: ["Ser\u00E3o gerados ", qtd || 0, " ID(s) em sequ\u00EAncia a partir de", " ", _jsx("span", { className: "font-medium text-foreground", children: proximosPreview }), qtd > 1 ? "…" : "", "."] })] })] }), _jsxs(DialogFooter, { children: [_jsx(Button, { type: "button", variant: "ghost", onClick: onClose, disabled: saving, children: "Cancelar" }), _jsx(Button, { type: "button", className: "bg-primary hover:bg-primary/90", onClick: handleSave, disabled: saving || qtd < 1, children: saving ? "Salvando..." : "Salvar" })] })] }) }));
}
