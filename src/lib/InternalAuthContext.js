import { jsx as _jsx } from "react/jsx-runtime";
import React, { createContext, useState, useContext, useEffect, useCallback, useMemo } from 'react';
import { callRPC, setSessionId, clearSessionId, getSessionId } from '@industrializacao/api/rpcClient';
import { resetRealtimeClient } from '@industrializacao/lib/realtime';
import { applyLanguage, isSupportedLocale, DEFAULT_LOCALE } from '@/i18n';
import i18n from '@/i18n';
import { isHttpError } from '@industrializacao/lib/HttpError';
import { clearAllCache } from '@industrializacao/lib/queryCache';
import { queryClientInstance } from '@/lib/query-client';
import { invalidateTransbordoWorkspaceCache } from '@transbordo/services/transbordoWorkspace';
import { invalidateIndClientNamesCache } from '@painel/lib/saidaClientes';
import { safeLocalStorage, safeSessionStorage } from '@/lib/safeStorage';
const InternalAuthContext = createContext();
const SESSION_KEY = 'chemctrl_session';
export const WELCOME_SESSION_KEY = 'chemctrl_welcome';
function normalizeLanguage(value) {
    return isSupportedLocale(value) ? value : DEFAULT_LOCALE;
}
function normalizePermissions(raw) {
    if (Array.isArray(raw))
        return raw.filter((k) => typeof k === 'string');
    if (typeof raw === 'string') {
        try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed.filter((k) => typeof k === 'string') : [];
        }
        catch {
            return [];
        }
    }
    return [];
}
function normalizeModules(raw) {
    if (Array.isArray(raw))
        return raw.filter((k) => typeof k === 'string' && k.trim());
    if (typeof raw === 'string') {
        try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed.filter((k) => typeof k === 'string' && k.trim()) : [];
        }
        catch {
            return [];
        }
    }
    // undefined/null → sinaliza “ainda não veio do backend” (fallback em access.js)
    return raw == null ? undefined : [];
}
function mapUser(u) {
    if (!u)
        return null;
    const nivel = (u.nivel_acesso || '').toLowerCase();
    const permissions = normalizePermissions(u.permissions);
    const modules = normalizeModules(u.modules);
    const perfil = u.perfil && typeof u.perfil === 'object'
        ? u.perfil
        : (u.perfil_id
            ? { id: u.perfil_id, nome: u.perfil_nome || u.nivel_acesso || '', slug: u.perfil_slug || null }
            : null);
    return {
        ...u,
        id: u.id,
        nome: u.nome_completo,
        full_name: u.nome_completo,
        username: u.usuario,
        nivel,
        nivel_acesso: u.nivel_acesso,
        active: u.status === 'Ativo',
        tipo: u.tipo || 'interno',
        cliente: u.cliente || '',
        cargo: u.cargo || '',
        preferred_language: normalizeLanguage(u.preferred_language),
        perfil_id: u.perfil_id || perfil?.id || null,
        perfil,
        permissions,
        ...(modules !== undefined ? { modules } : {}),
    };
}
function persistUserSession(userData) {
    safeLocalStorage.setItem(SESSION_KEY, JSON.stringify(userData));
}
/** Aplica permissões/módulos/perfil vindos de `validate_session` sobre o usuário. */
function mergeValidatedSession(userData, session) {
    const merged = { ...userData };
    if (session.permissions != null)
        merged.permissions = normalizePermissions(session.permissions);
    if (session.modules != null)
        merged.modules = normalizeModules(session.modules) ?? [];
    if (session.perfil_id)
        merged.perfil_id = session.perfil_id;
    if (session.perfil && typeof session.perfil === 'object')
        merged.perfil = session.perfil;
    if (session.nivel_acesso)
        merged.nivel_acesso = session.nivel_acesso;
    return merged;
}
/** 4xx (exceto 429) = sessão rejeitada; rede/5xx/429 = falha transitória. */
function isSessionRejected(err) {
    return isHttpError(err) && err.status >= 400 && err.status < 500 && err.status !== 429;
}
function readCachedUser() {
    const raw = safeLocalStorage.getItem(SESSION_KEY);
    if (!raw)
        return null;
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
    }
    catch {
        return null;
    }
}
async function syncUserLanguage(userData) {
    const locale = normalizeLanguage(userData?.preferred_language);
    await applyLanguage(locale);
}
function clearLocalAuth() {
    clearSessionId();
    safeLocalStorage.removeItem(SESSION_KEY);
    safeSessionStorage.removeItem(WELCOME_SESSION_KEY);
}
export const InternalAuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    useEffect(() => {
        let active = true;
        const init = async () => {
            const sessionId = getSessionId();
            const cachedUser = sessionId ? readCachedUser() : null;
            if (!cachedUser) {
                if (sessionId)
                    clearLocalAuth();
                setLoading(false);
                return;
            }
            // Renderiza já com a sessão em cache: o RLS valida o x-session-id em cada
            // requisição, então a revalidação abaixo não precisa bloquear a abertura das telas.
            const cachedMapped = mapUser(cachedUser);
            setUser(cachedMapped);
            await syncUserLanguage(cachedMapped);
            if (!active)
                return;
            setLoading(false);
            try {
                const session = await callRPC('validate_session', { p_session_id: sessionId });
                if (!active)
                    return;
                if (session && session.session_id) {
                    const userData = mergeValidatedSession(cachedUser, session);
                    if (JSON.stringify(userData) !== JSON.stringify(cachedUser)) {
                        persistUserSession(userData);
                        setUser(mapUser(userData));
                    }
                }
                else {
                    clearLocalAuth();
                    setUser(null);
                }
            }
            catch (err) {
                if (!active)
                    return;
                // Sessão rejeitada pelo servidor obriga novo login; falha transitória
                // mantém a sessão em cache (o servidor continua barrando dados sem sessão válida).
                if (isSessionRejected(err)) {
                    clearLocalAuth();
                    setUser(null);
                }
            }
        };
        init();
        return () => {
            active = false;
        };
    }, []);
    const login = useCallback(async (username, password) => {
        try {
            let result;
            try {
                result = await callRPC('login_user', {
                    p_username: username,
                    p_password: password,
                });
            }
            catch (rpcErr) {
                // NÃO usar fallback com session_id falso — isso causa “pisca e volta ao login”.
                let detail = '';
                try {
                    const parsed = JSON.parse(String(rpcErr?.message || ''));
                    detail = parsed?.message || parsed?.hint || parsed?.code || '';
                }
                catch {
                    detail = String(rpcErr?.message || '').slice(0, 180);
                }
                // Rate limit de login (HTTP 429): usa a mensagem amigável do backend
                // diretamente, sem cair nas heurísticas de erro de schema abaixo, e
                // nunca revela se o bloqueio foi por IP ou por usuário.
                if (isHttpError(rpcErr) && rpcErr.status === 429) {
                    return {
                        success: false,
                        error: detail || i18n.t('login.errors.rateLimited'),
                        retryAfterSec: rpcErr.retryAfterSec,
                    };
                }
                const msg = String(rpcErr?.message || '');
                if (msg.includes('42703')
                    || msg.toLowerCase().includes('column')
                    || msg.includes('PGRST')
                    || msg.toLowerCase().includes('schema')) {
                    return {
                        success: false,
                        error: detail
                            ? `${i18n.t('login.errors.rpcSchema')} (${detail})`
                            : i18n.t('login.errors.rpcSchema'),
                    };
                }
                return {
                    success: false,
                    error: detail || i18n.t('login.errors.network'),
                };
            }
            if (!result || !result.success) {
                return { success: false, error: result?.error || 'Usuário ou senha inválidos.' };
            }
            if (!result.session_id || !result.user) {
                return {
                    success: false,
                    error: i18n.t('login.errors.generic'),
                };
            }
            let userData = {
                ...result.user,
                preferred_language: normalizeLanguage(result.user?.preferred_language),
                permissions: normalizePermissions(result.user?.permissions),
                ...(result.user?.modules != null
                    ? { modules: normalizeModules(result.user.modules) ?? [] }
                    : {}),
            };
            // Garante sincronização das permissões individuais (`usuario_permissoes`)
            // mesmo se `login_user` no banco ainda retornar apenas as do perfil base.
            try {
                const synced = await callRPC('validate_session', { p_session_id: result.session_id });
                if (synced && synced.session_id) {
                    userData = mergeValidatedSession(userData, synced);
                }
            }
            catch (_syncErr) {
                // Fallback silencioso para o payload retornado por login_user.
            }
            setSessionId(result.session_id);
            persistUserSession(userData);
            safeSessionStorage.setItem(WELCOME_SESSION_KEY, '1');
            // Recria o cliente Realtime com o novo x-session-id (headers são fixados no createClient)
            resetRealtimeClient();
            const mapped = mapUser(userData);
            setUser(mapped);
            await syncUserLanguage(mapped);
            return { success: true, user: mapped };
        }
        catch (_e) {
            return { success: false, error: i18n.t('login.errors.network') };
        }
    }, []);
    const updateLanguage = useCallback(async (locale) => {
        if (!isSupportedLocale(locale))
            return { success: false };
        const sessionId = getSessionId();
        try {
            if (sessionId) {
                const result = await callRPC('update_user_language', {
                    p_session_id: sessionId,
                    p_language: locale,
                });
                if (result && result.success === false) {
                    // continue with local fallback
                }
            }
        }
        catch (_) {
            // local only
        }
        await applyLanguage(locale);
        if (user) {
            const updated = { ...user, preferred_language: locale };
            const stored = JSON.parse(safeLocalStorage.getItem(SESSION_KEY) || '{}');
            const merged = { ...stored, preferred_language: locale };
            persistUserSession(merged);
            setUser(mapUser(updated));
        }
        return { success: true };
    }, [user]);
    const logout = useCallback(async () => {
        const sessionId = getSessionId();
        if (sessionId) {
            try {
                await callRPC('destroy_session', { p_session_id: sessionId });
            }
            catch (err) {
                console.warn('[Auth] destroy_session falhou no logout:', err);
            }
        }
        resetRealtimeClient();
        clearLocalAuth();
        clearAllCache(); // evita que dados da sessão anterior "vazem" para o próximo usuário no mesmo navegador
        invalidateTransbordoWorkspaceCache();
        invalidateIndClientNamesCache();
        queryClientInstance.clear();
        setUser(null);
        window.location.href = '/login';
    }, []);
    const value = useMemo(() => ({ user, isAuthenticated: !!user, loading, login, logout, updateLanguage }), [user, loading, login, logout, updateLanguage]);
    return (_jsx(InternalAuthContext.Provider, { value: value, children: children }));
};
export const useInternalAuth = () => {
    const context = useContext(InternalAuthContext);
    if (!context) {
        throw new Error('useInternalAuth must be used within an InternalAuthProvider');
    }
    return context;
};
