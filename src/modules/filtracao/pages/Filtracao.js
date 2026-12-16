import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import FiltracaoTab from '@filtracao/components/filtracao/FiltracaoTab';
export default function Filtracao({ readOnly = false, lockedCliente = '' }) {
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden gap-3", children: [_jsxs("div", { className: "shrink-0", children: [_jsx("h1", { className: "text-2xl font-bold text-foreground leading-tight", children: "Filtra\u00E7\u00E3o" }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: readOnly
                            ? 'Consulta de filtrações'
                            : 'Controle de filtrações e elementos filtrantes em estoque' })] }), _jsx(FiltracaoTab, { readOnly: readOnly, lockedCliente: lockedCliente })] }));
}
