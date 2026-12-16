import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React from 'react';
import { useTranslation } from 'react-i18next';
import { useTheme } from 'next-themes';
import { Sun, Moon, Monitor } from 'lucide-react';
import { cn } from '@shared/lib/utils';
export function ThemeSelector() {
    const { t } = useTranslation();
    const { theme, setTheme } = useTheme();
    const [mounted, setMounted] = React.useState(false);
    const themes = [
        { value: 'light', labelKey: 'theme.light', icon: Sun },
        { value: 'dark', labelKey: 'theme.dark', icon: Moon },
        { value: 'system', labelKey: 'theme.system', icon: Monitor },
    ];
    React.useEffect(() => setMounted(true), []);
    if (!mounted) {
        return (_jsx("div", { className: "flex gap-1 p-1", children: themes.map((th) => (_jsx("div", { className: "flex-1 h-9 rounded-md bg-muted animate-pulse" }, th.value))) }));
    }
    return (_jsxs("div", { className: "px-2 py-2", children: [_jsx("p", { className: "text-xs font-medium text-muted-foreground mb-2 px-1", children: t('theme.label') }), _jsx("div", { className: "flex gap-1 p-1 bg-muted/50 rounded-lg", children: themes.map(({ value, labelKey, icon: Icon }) => {
                    const isActive = theme === value;
                    const label = t(labelKey);
                    return (_jsxs("button", { type: "button", onPointerDown: (event) => {
                            if (event.pointerType !== 'touch')
                                return;
                            setTheme(value);
                        }, onClick: () => setTheme(value), title: label, "aria-label": t('theme.ariaLabel', { theme: label }), "aria-pressed": isActive, className: cn('flex-1 flex flex-col items-center gap-1 py-2 px-1 rounded-md text-xs transition-all', isActive
                            ? 'bg-background text-primary shadow-sm ring-1 ring-primary/30'
                            : 'text-muted-foreground hover:text-foreground hover:bg-background/50'), children: [_jsx(Icon, { className: cn('w-4 h-4', isActive && 'text-primary') }), _jsx("span", { className: "text-[10px] font-medium", children: label })] }, value));
                }) })] }));
}
