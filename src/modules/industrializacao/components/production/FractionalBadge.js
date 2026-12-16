import { jsx as _jsx } from "react/jsx-runtime";
import React from 'react';
import { useTranslation } from 'react-i18next';
import { isComplementPending, isContainerFractional } from '@industrializacao/lib/fractionalSupply';
export default function FractionalBadge({ production, container, transfers, 
/** Quando definido, evita recalcular isContainerFractional (listas grandes). */
fractional, variant = 'pending', className = '', }) {
    const { t } = useTranslation();
    const pending = isComplementPending(production);
    if (variant === 'container') {
        const isFrac = typeof fractional === 'boolean'
            ? fractional
            : isContainerFractional(container, production, transfers);
        if (!isFrac)
            return null;
        return (_jsx("span", { className: `text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground ${className}`.trim(), children: t('production.fractional.badgeContainer') }));
    }
    if (!pending)
        return null;
    const label = pending
        ? t('production.fractional.badgePending')
        : t('production.fractional.badge');
    return (_jsx("span", { className: `text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 ${className}`.trim(), children: label }));
}
