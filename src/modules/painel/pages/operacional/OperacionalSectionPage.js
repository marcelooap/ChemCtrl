import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useTranslation } from 'react-i18next';
import { Card, CardDescription, CardHeader, CardTitle, } from '@shared/components/ui/card';
/**
 * Placeholder das seções de Operacional no Painel.
 * @param {{ sectionKey: string, icon: import('lucide-react').LucideIcon }} props
 */
export default function OperacionalSectionPage({ sectionKey, icon: Icon }) {
    const { t } = useTranslation();
    return (_jsxs("div", { className: "w-full space-y-6", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: t(`painel.operacional.sections.${sectionKey}.title`) }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: t(`painel.operacional.sections.${sectionKey}.subtitle`) })] }), _jsx(Card, { children: _jsx(CardHeader, { children: _jsxs("div", { className: "flex items-start justify-between gap-3", children: [_jsxs("div", { children: [_jsx(CardTitle, { className: "text-base", children: t(`painel.operacional.sections.${sectionKey}.emptyTitle`) }), _jsx(CardDescription, { className: "mt-1.5", children: t(`painel.operacional.sections.${sectionKey}.emptyDescription`) })] }), _jsx("div", { className: "w-10 h-10 rounded-full bg-muted flex items-center justify-center shrink-0", children: _jsx(Icon, { className: "w-5 h-5 text-muted-foreground" }) })] }) }) })] }));
}
