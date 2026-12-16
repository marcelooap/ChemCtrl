import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Component } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeft } from 'lucide-react';
import { safeSessionStorage } from '@/lib/safeStorage';
import { clearStaleModuleReloadFlag, hasAttemptedStaleModuleReload, isDynamicImportFailure, markStaleModuleReloadAttempt, selfHealStaleCache, } from '@/lib/staleModuleRecovery';
/**
 * Captura falhas de carregamento do módulo (lazy import / runtime)
 * para evitar tela em branco no React.
 *
 * Props:
 * - title?: string
 * - homeTo?: string  (rota de recuperação)
 * - onError?: (error, info) => void
 */
export default class ModuleErrorBoundary extends Component {
    constructor(props) {
        super(props);
        this.state = { error: null };
    }
    static getDerivedStateFromError(error) {
        return { error };
    }
    componentDidCatch(error, info) {
        const payload = {
            message: error?.message || String(error),
            stack: error?.stack,
            componentStack: info?.componentStack,
            title: this.props.title || null,
            ts: new Date().toISOString(),
            href: typeof window !== 'undefined' ? window.location.href : null,
        };
        try {
            // Telemetria leve: console estruturado (substitui por Sentry/etc. depois)
            console.error('[ChemCtrl ErrorBoundary]', payload);
            if (typeof window !== 'undefined') {
                const key = 'chemctrl_error_log';
                const prev = JSON.parse(safeSessionStorage.getItem(key) || '[]');
                prev.push(payload);
                safeSessionStorage.setItem(key, JSON.stringify(prev.slice(-30)));
            }
        }
        catch {
            // ignore telemetry failures
        }
        if (typeof this.props.onError === 'function') {
            try {
                this.props.onError(error, info);
            }
            catch {
                // ignore
            }
        }
        if (!isDynamicImportFailure(error))
            return;
        if (hasAttemptedStaleModuleReload())
            return;
        markStaleModuleReloadAttempt();
        selfHealStaleCache();
    }
    render() {
        const { error } = this.state;
        if (!error)
            return this.props.children;
        const staleModule = isDynamicImportFailure(error);
        // Nunca expor detalhes internos (tabelas, PostgREST, stacks) ao usuário
        const safeMessage = staleModule
            ? 'Falha ao carregar um módulo atualizado. Recarregue a página.'
            : 'Ocorreu um erro inesperado. Você pode tentar novamente ou voltar ao início.';
        const handleRetry = () => {
            if (staleModule) {
                clearStaleModuleReloadFlag();
                selfHealStaleCache();
                return;
            }
            this.setState({ error: null });
        };
        const homeTo = this.props.homeTo || '/painel/home';
        return (_jsx("div", { className: "min-h-screen flex items-center justify-center bg-background p-6", children: _jsx("div", { className: "max-w-lg w-full rounded-xl border border-border bg-card p-8 shadow-sm", children: _jsxs("div", { className: "flex items-start gap-3", children: [_jsx("div", { className: "rounded-lg bg-amber-50 p-2 text-amber-700 dark:bg-amber-950/40 dark:text-amber-200", children: _jsx(AlertTriangle, { className: "h-5 w-5" }) }), _jsxs("div", { className: "min-w-0", children: [_jsx("h1", { className: "text-lg font-semibold text-foreground", children: this.props.title || 'Não foi possível carregar o módulo' }), _jsx("p", { className: "mt-2 text-sm text-muted-foreground break-words", children: safeMessage }), staleModule && (_jsx("p", { className: "mt-2 text-xs text-muted-foreground", children: "Isso costuma acontecer ap\u00F3s um deploy. Confirme a conex\u00E3o e recarregue a p\u00E1gina." })), _jsxs("div", { className: "mt-6 flex flex-wrap gap-3", children: [_jsx("button", { type: "button", onClick: handleRetry, className: "inline-flex items-center rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90", children: "Tentar novamente" }), _jsxs(Link, { to: homeTo, className: "inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted/50", children: [_jsx(ArrowLeft, { className: "h-4 w-4" }), "Voltar"] })] })] })] }) }) }));
    }
}
