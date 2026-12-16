import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { UserMenu } from '@shared/components/user/UserMenu';
import { AppVersionBadge } from '@/pwa/components/AppVersionBadge';
import { TerminalWeatherInfo } from '@shared/components/layout/TerminalWeatherInfo';
export function AppTopBar({ topBarActions, userMenuExtras, getRoleLabel } = {}) {
    return (_jsxs("header", { className: "shrink-0 flex items-center justify-between gap-1 sm:gap-2 h-12 px-2 sm:px-4 mb-4 -mt-2 bg-background/90 backdrop-blur-sm border-b border-border", children: [_jsx(TerminalWeatherInfo, {}), _jsxs("div", { className: "flex items-center gap-1 sm:gap-2 shrink-0 ml-auto", children: [_jsx(AppVersionBadge, {}), topBarActions, _jsx(UserMenu, { menuExtras: userMenuExtras, getRoleLabel: getRoleLabel })] })] }));
}
