import { jsx as _jsx } from "react/jsx-runtime";
import { cn } from '@shared/lib/utils';
import i18n from '@/i18n';
const sizeClasses = {
    sm: 'w-7 h-7 text-[10px]',
    md: 'w-9 h-9 text-xs',
    lg: 'w-12 h-12 text-sm',
};
function getInitial(user) {
    const name = user?.nome || user?.full_name || user?.nome_completo || 'U';
    return name.charAt(0).toUpperCase();
}
export function UserAvatar({ user, size = 'md', className }) {
    return (_jsx("div", { className: cn('rounded-full flex items-center justify-center font-bold text-white shrink-0', sizeClasses[size], className), style: { background: '#2575D1' }, children: getInitial(user) }));
}
export function getUserDisplayName(user) {
    return user?.nome || user?.full_name || user?.nome_completo || i18n.t('common.defaultUser');
}
export function getUserFirstName(user) {
    const full = getUserDisplayName(user);
    return full.split(' ')[0] || full;
}
