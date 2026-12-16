import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React from 'react';
import { useTranslation } from 'react-i18next';
import { DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuSubContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, } from '@shared/components/ui/dropdown-menu';
import { SUPPORTED_LANGUAGES, LANGUAGE_LABELS, LANGUAGE_FLAGS, } from '@/i18n';
import i18n from '@/i18n';
export function LanguageSelector({ onSelectLocale }) {
    const { t } = useTranslation();
    const [mounted, setMounted] = React.useState(false);
    React.useEffect(() => setMounted(true), []);
    const currentLocale = (i18n.language || 'pt-BR');
    const handleSelect = (value) => {
        const locale = value;
        if (locale === currentLocale)
            return;
        onSelectLocale(locale);
    };
    if (!mounted) {
        return (_jsx("div", { className: "px-2 py-2", children: _jsx("div", { className: "h-9 rounded-md bg-muted animate-pulse" }) }));
    }
    return (_jsx("div", { className: "px-2 py-2", children: _jsxs(DropdownMenuSub, { children: [_jsx(DropdownMenuSubTrigger, { className: "flex items-center justify-between w-full px-2 py-2 text-xs font-medium text-muted-foreground rounded-md hover:bg-accent/50 cursor-pointer", children: _jsx("span", { children: t('language.label') }) }), _jsx(DropdownMenuSubContent, { className: "w-52", children: _jsx(DropdownMenuRadioGroup, { value: currentLocale, onValueChange: handleSelect, children: SUPPORTED_LANGUAGES.map((locale) => (_jsxs(DropdownMenuRadioItem, { value: locale, className: "text-xs", children: [_jsx("span", { className: "mr-2", children: LANGUAGE_FLAGS[locale] }), LANGUAGE_LABELS[locale]] }, locale))) }) })] }) }));
}
