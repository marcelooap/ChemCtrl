import { jsxs as _jsxs, jsx as _jsx } from "react/jsx-runtime";
import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { Input } from "@shared/components/ui/input";
import { Label } from "@shared/components/ui/label";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import { STATUS_ELEMENTO } from "@transbordo/lib/filtracao";
const STATUS_OPTIONS = STATUS_ELEMENTO.map((s) => ({ id: s, nome: s }));
export default function ElementoEditModal({ open, onClose, onSave, elemento, saving = false, }) {
    const [marca, setMarca] = useState("");
    const [tipo, setTipo] = useState("Cartucho");
    const [dataCompra, setDataCompra] = useState("");
    const [status, setStatus] = useState("Almoxarifado");
    useEffect(() => {
        if (!open || !elemento)
            return;
        setMarca(elemento.marca || "");
        setTipo(elemento.tipo || "Cartucho");
        setDataCompra(elemento.data_compra || "");
        setStatus(elemento.status || "Almoxarifado");
    }, [open, elemento]);
    const handleSave = async () => {
        await onSave({
            marca: (marca || "").trim(),
            tipo: tipo || "Cartucho",
            data_compra: dataCompra || null,
            status: status || "Almoxarifado",
        });
    };
    if (!elemento)
        return null;
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => !v && onClose(), children: _jsxs(DialogContent, { className: "max-w-md", children: [_jsx(DialogHeader, { children: _jsxs(DialogTitle, { children: ["Editar elemento ", elemento.codigo || ""] }) }), _jsxs("div", { className: "space-y-4", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "ID" }), _jsx(Input, { value: elemento.codigo || "", readOnly: true, className: "bg-muted/50" })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { htmlFor: "edit-marca", children: "Marca" }), _jsx(Input, { id: "edit-marca", value: marca, onChange: (e) => setMarca(e.target.value), placeholder: "Ex.: Pall, 3M..." })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { htmlFor: "edit-tipo", children: "Tipo" }), _jsx(Input, { id: "edit-tipo", value: tipo, onChange: (e) => setTipo(e.target.value) })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { htmlFor: "edit-data", children: "Data da compra" }), _jsx(Input, { id: "edit-data", type: "date", value: dataCompra, onChange: (e) => setDataCompra(e.target.value) })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { children: "Status" }), _jsx(SearchableSelect, { value: status, onChange: (label) => setStatus(label || "Almoxarifado"), options: STATUS_OPTIONS, getOptionLabel: (o) => o.nome, getOptionValue: (o) => o.id, placeholder: "Selecione o status" }), status === "Em uso" && elemento.status !== "Em uso" && (_jsx("p", { className: "text-xs text-muted-foreground", children: "O cartucho que estiver Em uso ser\u00E1 marcado como Descartado." }))] })] }), _jsxs(DialogFooter, { children: [_jsx(Button, { type: "button", variant: "ghost", onClick: onClose, disabled: saving, children: "Cancelar" }), _jsx(Button, { type: "button", className: "bg-primary hover:bg-primary/90", onClick: handleSave, disabled: saving, children: saving ? "Salvando..." : "Salvar" })] })] }) }));
}
