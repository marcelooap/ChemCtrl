import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Construction } from 'lucide-react';
export default function PlaceholderPage({ title }) {
    return (_jsxs("div", { className: "space-y-6 max-w-7xl mx-auto", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: title }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: "Em desenvolvimento" })] }), _jsxs("div", { className: "bg-card rounded-xl border border-border p-16 shadow-sm flex flex-col items-center justify-center text-center", children: [_jsx("div", { className: "w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4", children: _jsx(Construction, { className: "w-8 h-8 text-muted-foreground" }) }), _jsx("p", { className: "text-lg font-semibold text-foreground", children: title }), _jsx("p", { className: "text-sm text-muted-foreground mt-1", children: "Esta tela ser\u00E1 implementada em breve." })] })] }));
}
