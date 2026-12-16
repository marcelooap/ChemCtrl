import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { getInstalledVersion } from '@/pwa/version';
import { DropdownMenu, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger, } from '@shared/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger, } from '@shared/components/ui/tooltip';
import { UserAvatar } from './UserAvatar';
import { ThemeSelector } from './ThemeSelector';
import { LanguageSelector } from './LanguageSelector';
import ConfirmDialog from '@shared/components/ConfirmDialog';
import { useToast } from '@shared/components/ui/use-toast';
import { LANGUAGE_LABELS, LANGUAGE_FLAGS, } from '@/i18n';
import { cn } from '@shared/lib/utils';
import { getSharedRoleLabel, getUserDisplayName, getUserFirstName, } from '@shared/lib/userDisplay';
export function UserMenu({ menuExtras, getRoleLabel }) {
    const { t } = useTranslation();
    const { toast } = useToast();
    const { user, updateLanguage } = useInternalAuth();
    const [languageConfirm, setLanguageConfirm] = useState({ open: false, pendingLocale: null });
    if (!user)
        return null;
    const displayName = getUserDisplayName(user);
    const firstName = getUserFirstName(user);
    const roleLabel = getRoleLabel
        ? getRoleLabel(user)
        : getSharedRoleLabel(user);
    const jobTitle = user.cargo?.trim() || '';
    const username = user.usuario || user.username || '—';
    const version = getInstalledVersion();
    const handleLanguageSelect = (locale) => {
        setLanguageConfirm({ open: true, pendingLocale: locale });
    };
    const handleLanguageConfirm = async () => {
        if (!languageConfirm.pendingLocale)
            return;
        await updateLanguage(languageConfirm.pendingLocale);
        toast({
            title: t('welcome.toast.title', { name: firstName }),
            description: t('welcome.toast.message', { name: firstName }),
        });
        setLanguageConfirm({ open: false, pendingLocale: null });
    };
    const pendingLabel = languageConfirm.pendingLocale
        ? `${LANGUAGE_FLAGS[languageConfirm.pendingLocale]} ${LANGUAGE_LABELS[languageConfirm.pendingLocale]}`
        : '';
    return (_jsxs(_Fragment, { children: [_jsxs(DropdownMenu, { children: [_jsxs(Tooltip, { children: [_jsx(TooltipTrigger, { asChild: true, children: _jsx(DropdownMenuTrigger, { asChild: true, children: _jsxs("button", { type: "button", "aria-haspopup": "menu", className: cn('flex items-center gap-2 rounded-lg px-2 py-1.5', 'hover:bg-accent/80 transition-colors outline-none', 'focus-visible:ring-2 focus-visible:ring-ring'), children: [_jsx(UserAvatar, { user: user, size: "sm" }), _jsxs("div", { className: "hidden sm:block min-w-0 max-w-[180px] text-left", children: [_jsx("p", { className: "text-sm font-medium text-foreground truncate leading-tight", children: displayName }), jobTitle && (_jsx("p", { className: "text-[11px] text-muted-foreground truncate leading-tight", children: jobTitle }))] }), _jsx(ChevronDown, { className: "w-3.5 h-3.5 text-muted-foreground shrink-0" })] }) }) }), _jsx(TooltipContent, { side: "bottom", align: "end", className: "max-w-xs", children: _jsxs("div", { className: "space-y-1 text-left", children: [_jsxs("p", { children: [_jsx("span", { className: "opacity-80", children: t('users.menu.fullName') }), _jsx("br", {}), _jsx("span", { className: "font-medium", children: displayName })] }), _jsxs("p", { children: [_jsx("span", { className: "opacity-80", children: t('users.menu.role') }), _jsx("br", {}), _jsx("span", { className: "font-medium", children: roleLabel })] }), _jsxs("p", { children: [_jsx("span", { className: "opacity-80", children: t('users.menu.username') }), _jsx("br", {}), _jsx("span", { className: "font-medium", children: username })] }), _jsxs("p", { children: [_jsx("span", { className: "opacity-80", children: t('users.menu.version') }), _jsx("br", {}), _jsx("span", { className: "font-medium", children: version })] })] }) })] }), _jsxs(DropdownMenuContent, { align: "end", className: "w-64 p-0", children: [_jsxs("div", { className: "px-4 py-4 flex items-start gap-3", children: [_jsx(UserAvatar, { user: user, size: "lg" }), _jsxs("div", { className: "min-w-0 flex-1", children: [_jsx("p", { className: "font-semibold text-sm text-foreground truncate", children: displayName }), _jsxs("p", { className: "text-xs text-muted-foreground truncate", children: ["@", username] }), _jsx("span", { className: "inline-block mt-1.5 text-[10px] font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary", children: roleLabel })] })] }), _jsx(DropdownMenuSeparator, {}), _jsx(ThemeSelector, {}), _jsx(DropdownMenuSeparator, {}), _jsx(LanguageSelector, { onSelectLocale: handleLanguageSelect }), menuExtras ? (_jsxs(_Fragment, { children: [_jsx(DropdownMenuSeparator, {}), menuExtras] })) : null, _jsx(DropdownMenuSeparator, {}), _jsx("div", { className: "px-4 py-2 text-center", children: _jsxs("span", { className: "text-[10px] text-muted-foreground", children: [t('common.versionShort'), " ", version] }) })] })] }), _jsx(ConfirmDialog, { open: languageConfirm.open, onOpenChange: (open) => !open && setLanguageConfirm({ open: false, pendingLocale: null }), title: t('language.changeTitle'), message: t('language.changeConfirm', { language: pendingLabel }), onConfirm: handleLanguageConfirm, confirmLabel: t('buttons.confirm'), cancelLabel: t('buttons.cancel') })] }));
}
