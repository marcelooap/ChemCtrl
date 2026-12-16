import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import InsumosTab from '@filtracao/components/filtracao/InsumosTab';
export default function Insumos({ readOnly = false }) {
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden gap-3", children: [_jsxs("div", { className: "shrink-0", children: [_jsx("h1", { className: "text-2xl font-bold text-foreground leading-tight", children: "Insumos" }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: "Elementos filtrantes em estoque" })] }), _jsx(InsumosTab, { readOnly: readOnly })] }));
}
