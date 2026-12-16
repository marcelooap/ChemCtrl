import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import React from 'react';
import { Button } from './button';
import { Loader2 } from 'lucide-react';
/**
 * Thin presentational wrapper for save/submit actions.
 * Pair with `useSubmitGuard` and pass `busy` (or legacy `saving`) from the hook.
 */
export default function SubmitButton({ saving, busy, savingLabel, children, onClick, disabled, ...props }) {
    const isBusy = Boolean(saving || busy);
    return (_jsx(Button, { onClick: onClick, disabled: isBusy || disabled, ...props, children: isBusy ? (_jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 mr-2 animate-spin" }), savingLabel || 'Processando...'] })) : (children) }));
}
