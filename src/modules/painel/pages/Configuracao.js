import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useTranslation } from 'react-i18next';
import { Settings } from 'lucide-react';
import { Card, CardDescription, CardHeader, CardTitle, } from '@shared/components/ui/card';
export default function Configuracao() {
    const { t } = useTranslation();
    return (_jsxs("div", { className: "w-full space-y-6", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: t('painel.configuracao.title') }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: t('painel.configuracao.subtitle') })] }), _jsx(Card, { className: "rounded-[20px] border-border/80 shadow-[0_8px_28px_rgba(15,23,42,0.06)]", children: _jsx(CardHeader, { children: _jsxs("div", { className: "flex items-start justify-between gap-3", children: [_jsxs("div", { children: [_jsx(CardTitle, { className: "text-base", children: t('painel.configuracao.emptyTitle') }), _jsx(CardDescription, { className: "mt-1.5", children: t('painel.configuracao.emptyDescription') })] }), _jsx("div", { className: "w-10 h-10 rounded-2xl bg-muted flex items-center justify-center shrink-0", children: _jsx(Settings, { className: "w-5 h-5 text-muted-foreground" }) })] }) }) })] }));
}
