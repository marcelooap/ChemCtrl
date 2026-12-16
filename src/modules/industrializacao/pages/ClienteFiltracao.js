import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useOutletContext } from 'react-router-dom';
import Filtracao from '@filtracao/pages/Filtracao';
import { getUserClient } from '@industrializacao/lib/permissions';
export default function ClienteFiltracao() {
    const { user } = useOutletContext();
    const cliente = getUserClient(user);
    if (!cliente) {
        return (_jsxs("div", { className: "space-y-1", children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: "Filtra\u00E7\u00E3o" }), _jsx("p", { className: "text-sm text-muted-foreground", children: "Este usu\u00E1rio n\u00E3o est\u00E1 vinculado a um cliente." })] }));
    }
    return _jsx(Filtracao, { readOnly: true, lockedCliente: cliente });
}
