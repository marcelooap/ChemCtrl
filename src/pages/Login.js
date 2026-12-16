import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { resolvePostLoginRoute } from '@/lib/modules/access';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import { Factory, User, Lock, Loader2, ArrowRight, Eye, EyeOff } from 'lucide-react';
export default function Login() {
    const { t } = useTranslation();
    const { login } = useInternalAuth();
    const navigate = useNavigate();
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setLoading(true);
        try {
            const result = await login(username, password);
            if (result.success) {
                navigate(resolvePostLoginRoute(result.user), { replace: true });
            }
            else {
                setError(result.error || t('login.errors.invalidCredentials'));
            }
        }
        catch (err) {
            setError(t('login.errors.invalidCredentials'));
        }
        finally {
            setLoading(false);
        }
    };
    return (_jsxs("div", { className: "min-h-screen flex", children: [_jsx("div", { className: "hidden lg:flex lg:w-1/2 flex-col justify-center px-16 relative", style: { background: 'radial-gradient(circle at 50% 50%, #081125 0%, #0f1c37 100%)' }, children: _jsxs("div", { className: "max-w-md mx-auto", children: [_jsxs("div", { className: "relative w-14 h-14 mb-6", children: [_jsx("div", { className: "w-14 h-14 rounded-xl flex items-center justify-center", style: { background: '#2563eb' }, children: _jsx(Factory, { className: "w-7 h-7 text-white", strokeWidth: 1.5 }) }), _jsx("img", { src: "/icons/seasonal/santa-hat.png", alt: "", "aria-hidden": "true", className: "pointer-events-none absolute select-none drop-shadow-md", style: {
                                        width: '58px',
                                        height: '58px',
                                        top: '-30px',
                                        left: '-18px',
                                        transform: 'rotate(-12deg)',
                                        zIndex: 2,
                                    } })] }), _jsx("h1", { className: "text-4xl font-bold text-white tracking-tight mb-2", children: t('login.branding.title') }), _jsx("p", { className: "text-base text-blue-200/70 font-light mb-6", children: t('login.branding.subtitle') }), _jsx("div", { className: "w-24 h-px mb-6", style: { background: 'linear-gradient(to right, #3b82f6, transparent)' } }), _jsx("p", { className: "text-sm text-blue-100/60 leading-relaxed", children: t('login.branding.description') })] }) }), _jsx("div", { className: "flex-1 flex flex-col items-center justify-center px-6 bg-background", children: _jsxs("div", { className: "w-full max-w-sm", children: [_jsxs("div", { className: "mb-8", children: [_jsx("h2", { className: "text-2xl font-bold mb-1 text-foreground", children: t('login.title') }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('login.subtitle') })] }), error && (_jsx("div", { className: "mb-4 p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-sm", children: error })), _jsxs("form", { onSubmit: handleSubmit, className: "space-y-5", children: [_jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { htmlFor: "username", className: "text-sm font-medium text-foreground", children: t('login.username') }), _jsxs("div", { className: "relative", children: [_jsx(User, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { id: "username", type: "text", autoFocus: true, placeholder: t('login.usernamePlaceholder'), value: username, onChange: (e) => setUsername(e.target.value), className: "pl-10 h-11", required: true })] })] }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { htmlFor: "password", className: "text-sm font-medium text-foreground", children: t('login.password') }), _jsxs("div", { className: "relative", children: [_jsx(Lock, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { id: "password", type: showPassword ? 'text' : 'password', placeholder: "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022", value: password, onChange: (e) => setPassword(e.target.value), className: "pl-10 pr-10 h-11", required: true }), _jsx("button", { type: "button", onClick: () => setShowPassword(!showPassword), className: "absolute right-3 top-1/2 -translate-y-1/2", style: { color: '#94a3b8' }, children: showPassword ? _jsx(EyeOff, { className: "w-4 h-4" }) : _jsx(Eye, { className: "w-4 h-4" }) })] })] }), _jsx(Button, { type: "submit", disabled: loading, className: "w-full h-11 text-white font-medium rounded-lg flex items-center justify-center gap-2", style: { background: '#2563eb' }, children: loading ? (_jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 animate-spin" }), " ", t('login.submitting')] })) : (_jsxs(_Fragment, { children: [t('login.submit'), " ", _jsx(ArrowRight, { className: "w-4 h-4" })] })) })] }), _jsx("p", { className: "text-center text-xs mt-8", style: { color: '#94a3b8' }, children: t('login.footer', { year: new Date().getFullYear() }) })] }) })] }));
}
