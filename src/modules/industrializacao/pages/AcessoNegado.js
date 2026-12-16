import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ShieldOff } from 'lucide-react';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { getDefaultRoute } from '@industrializacao/lib/permissions';
import { Button } from '@shared/components/ui/button';
export default function AcessoNegado() {
    const { t } = useTranslation();
    const { user } = useInternalAuth();
    const home = getDefaultRoute(user);
    return (_jsx("div", { className: "flex h-full min-h-0 items-center justify-center", children: _jsxs("div", { className: "max-w-md text-center px-6", children: [_jsx("div", { className: "mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-50 dark:bg-red-950/40", children: _jsx(ShieldOff, { className: "h-7 w-7 text-red-500" }) }), _jsx("h1", { className: "text-xl font-bold text-foreground mb-2", children: t('accessDenied.title') }), _jsx("p", { className: "text-sm text-muted-foreground mb-6", children: t('accessDenied.description') }), _jsx(Button, { asChild: true, className: "text-white", style: { background: '#2575D1' }, children: _jsx(Link, { to: home, children: t('accessDenied.goBack') }) })] }) }));
}
