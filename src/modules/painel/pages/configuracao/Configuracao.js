import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Tag, HardHat, ClipboardCheck, MapPin, ClipboardList, Blend, } from 'lucide-react';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { canAccessRoute, isAdminUser } from '@industrializacao/lib/permissions';
import { cn } from '@shared/lib/utils';
import MicrosoftConnectionCard from '@painel/components/configuracao/MicrosoftConnectionCard';
const CARDS = [
    {
        id: 'etiquetas',
        path: '/painel/configuracao/etiquetas',
        icon: Tag,
        titleKey: 'painel.configuracao.hub.etiquetas',
        descriptionKey: 'painel.configuracao.hub.etiquetasHint',
    },
    {
        id: 'operadores',
        path: '/painel/configuracao/operadores',
        icon: HardHat,
        titleKey: 'painel.configuracao.hub.operadores',
        descriptionKey: 'painel.configuracao.hub.operadoresHint',
    },
    {
        id: 'checklist',
        path: '/painel/configuracao/checklist-expedicao',
        icon: ClipboardCheck,
        titleKey: 'painel.configuracao.hub.checklist',
        descriptionKey: 'painel.configuracao.hub.checklistHint',
    },
    {
        id: 'destinos',
        path: '/painel/configuracao/destino-carregamentos',
        icon: MapPin,
        titleKey: 'painel.configuracao.hub.destinos',
        descriptionKey: 'painel.configuracao.hub.destinosHint',
    },
    {
        id: 'justificativas',
        path: '/painel/configuracao/justificativas-atraso',
        icon: ClipboardList,
        titleKey: 'painel.configuracao.hub.justificativas',
        descriptionKey: 'painel.configuracao.hub.justificativasHint',
    },
    {
        id: 'misturadores',
        path: '/painel/configuracao/misturadores',
        icon: Blend,
        titleKey: 'painel.configuracao.hub.misturadores',
        descriptionKey: 'painel.configuracao.hub.misturadoresHint',
    },
];
export default function Configuracao() {
    const { t } = useTranslation();
    const { user } = useInternalAuth();
    const visibleCards = useMemo(() => CARDS.filter((card) => canAccessRoute(user, card.path)), [user]);
    return (_jsxs("div", { className: "h-full min-h-0 overflow-y-auto w-full space-y-6", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold text-foreground", children: t('painel.configuracao.title') }), _jsx("p", { className: "text-sm text-muted-foreground mt-0.5", children: t('painel.configuracao.subtitle') })] }), isAdminUser(user) ? _jsx(MicrosoftConnectionCard, {}) : null, visibleCards.length === 0 ? (_jsx("div", { className: "rounded-xl border border-border bg-card px-6 py-12 text-center text-muted-foreground", children: t('painel.configuracao.hub.empty') })) : (_jsx("div", { className: "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4", children: visibleCards.map((card) => {
                    const Icon = card.icon;
                    return (_jsxs(Link, { to: card.path, className: cn('group flex flex-col items-center justify-center gap-3', 'min-h-[140px] rounded-xl border border-border bg-card px-4 py-6', 'text-center shadow-sm', 'transition-[transform,box-shadow,border-color,background-color] duration-200', 'hover:-translate-y-0.5 hover:border-[#2575D1]/40 hover:shadow-md', 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2575D1]/40'), children: [_jsx("div", { className: "flex h-12 w-12 items-center justify-center rounded-xl bg-[#2575D1]/10 text-[#2575D1] transition-colors group-hover:bg-[#2575D1] group-hover:text-white", children: _jsx(Icon, { className: "h-6 w-6" }) }), _jsxs("div", { className: "space-y-1", children: [_jsx("p", { className: "text-sm font-semibold text-foreground leading-snug", children: t(card.titleKey) }), _jsx("p", { className: "text-[11px] text-muted-foreground leading-snug line-clamp-2", children: t(card.descriptionKey) })] })] }, card.id));
                }) }))] }));
}
