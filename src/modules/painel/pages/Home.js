import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Factory, ArrowRightLeft, Filter, ArrowRight, Cylinder } from 'lucide-react';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { getAccessibleModules, resolveModuleEntryRoute } from '@/lib/modules/access';
import { MODULE_IDS } from '@/lib/modules/catalog';
import { countFiltracaoPendentes } from '@filtracao/lib/pendentesCount';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, } from '@shared/components/ui/card';
import { Button } from '@shared/components/ui/button';
import { cn } from '@shared/lib/utils';
const CARD_META = {
    [MODULE_IDS.INDUSTRIALIZACAO]: {
        icon: Factory,
        accent: '#2575D1',
    },
    [MODULE_IDS.TRANSBORDO]: {
        icon: ArrowRightLeft,
        accent: '#0D9488',
    },
    [MODULE_IDS.FILTRACAO]: {
        icon: Filter,
        accent: '#EA580C',
    },
};
function ModuleCard({ mod, user, t, pendingTanques = 0 }) {
    const meta = CARD_META[mod.id] || {};
    const Icon = meta.icon || Factory;
    const to = resolveModuleEntryRoute(user, mod.id);
    const accent = meta.accent || mod.accent;
    const showPendentes = mod.id === MODULE_IDS.FILTRACAO && pendingTanques > 0;
    return (_jsxs(Card, { className: cn('min-w-0 flex flex-col rounded-[20px] border border-border/80 bg-card', 'shadow-[0_8px_28px_rgba(15,23,42,0.06)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.28)]', 'transition-[transform,box-shadow,border-color] duration-200 ease-out', 'hover:-translate-y-1', 'hover:shadow-[0_16px_40px_rgba(15,23,42,0.10)] dark:hover:shadow-[0_16px_40px_rgba(0,0,0,0.4)]', 'hover:border-[var(--module-accent)]'), style: { '--module-accent': accent }, children: [_jsx(CardHeader, { className: "pb-3 pt-6 px-6", children: _jsxs("div", { className: "flex items-start justify-between gap-4", children: [_jsxs("div", { className: "min-w-0", children: [_jsxs("div", { className: "flex flex-wrap items-center gap-2", children: [_jsx(CardTitle, { className: "text-xl", children: t(mod.titleKey) }), showPendentes && (_jsxs("span", { className: cn('inline-flex items-center gap-1.5 rounded-full', 'border border-amber-200 bg-amber-500 px-2.5 py-1', 'text-xs font-semibold text-white shadow-sm', 'dark:border-amber-400/40'), title: t('painel.home.filtracaoPendentesHint', { count: pendingTanques }), children: [_jsx(Cylinder, { className: "h-3.5 w-3.5", "aria-hidden": true }), t('painel.home.filtracaoPendentes', { count: pendingTanques })] }))] }), _jsx(CardDescription, { className: "mt-2 text-sm leading-relaxed", children: t(mod.descriptionKey) })] }), _jsx("div", { className: "w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-sm", style: { background: accent }, children: _jsx(Icon, { className: "w-6 h-6 text-white" }) })] }) }), _jsx(CardContent, { className: "px-6 pb-6 mt-auto", children: _jsxs("div", { className: "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3", children: [_jsx("span", { className: "inline-flex w-fit items-center rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300", children: t('moduleSelection.accessGranted') }), _jsx(Button, { asChild: true, className: "w-full sm:w-auto text-white", style: { background: accent }, children: _jsxs(Link, { to: to, children: [t('painel.home.openModule'), _jsx(ArrowRight, { className: "w-4 h-4" })] }) })] }) })] }));
}
export default function Home() {
    const { t } = useTranslation();
    const { user } = useInternalAuth();
    const modules = useMemo(() => getAccessibleModules(user), [user]);
    const [pendentesFiltracao, setPendentesFiltracao] = useState(0);
    const primaryModules = useMemo(() => modules.filter((mod) => mod.id !== MODULE_IDS.FILTRACAO), [modules]);
    const filtracaoModule = useMemo(() => modules.find((mod) => mod.id === MODULE_IDS.FILTRACAO) || null, [modules]);
    useEffect(() => {
        if (!filtracaoModule) {
            setPendentesFiltracao(0);
            return undefined;
        }
        let cancelled = false;
        countFiltracaoPendentes()
            .then((count) => {
            if (!cancelled)
                setPendentesFiltracao(count);
        })
            .catch(() => {
            if (!cancelled)
                setPendentesFiltracao(0);
        });
        return () => {
            cancelled = true;
        };
    }, [filtracaoModule]);
    return (_jsxs("div", { className: "h-full min-h-0 overflow-y-auto w-full space-y-6", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: t('moduleSelection.title') }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: t('moduleSelection.subtitle') })] }), modules.length === 0 ? (_jsx(Card, { className: "max-w-lg", children: _jsxs(CardHeader, { children: [_jsx(CardTitle, { className: "text-lg", children: t('moduleSelection.emptyTitle') }), _jsx(CardDescription, { children: t('moduleSelection.emptyDescription') })] }) })) : (_jsxs("div", { className: "space-y-4 lg:space-y-6", children: [primaryModules.length > 0 && (_jsx("div", { className: "grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6", children: primaryModules.map((mod) => (_jsx(ModuleCard, { mod: mod, user: user, t: t }, mod.id))) })), filtracaoModule && (_jsx("div", { className: "grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6", children: _jsx(ModuleCard, { mod: filtracaoModule, user: user, t: t, pendingTanques: pendentesFiltracao }) }))] }))] }));
}
