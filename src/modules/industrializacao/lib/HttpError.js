// Erro tipado usado em toda a camada de rede (rpcClient, supabaseClient, storage,
// publicApi). Sempre carrega o status HTTP e, quando disponível, quantos segundos
// o cliente deve esperar antes de tentar de novo.
export class HttpError extends Error {
    status;
    retryAfterSec;
    code;
    endpoint;
    constructor(status, message, options = {}) {
        super(message);
        this.name = 'HttpError';
        this.status = status;
        this.retryAfterSec = options.retryAfterSec;
        this.code = options.code ?? null;
        this.endpoint = options.endpoint;
    }
}
export function isHttpError(err) {
    return err instanceof HttpError;
}
/** Lê o header Retry-After (segundos) de uma Response real, quando presente. */
export function parseRetryAfterHeader(resp) {
    const header = resp?.headers?.get?.('Retry-After');
    if (!header)
        return undefined;
    const seconds = Number(header);
    return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}
/**
 * PostgREST devolve exceções do Postgres como JSON `{ message, code, details, hint }`.
 * Quando o backend embute `retry_after_seconds` no DETAIL (ex.: bloqueio de login),
 * extrai o valor para permitir que a UI mostre um tempo de espera preciso.
 */
export function parseRetryAfterFromBody(bodyText) {
    if (!bodyText)
        return undefined;
    try {
        const parsed = JSON.parse(bodyText);
        const details = parsed?.details ?? parsed?.detail;
        if (!details)
            return undefined;
        const detailsParsed = typeof details === 'string' ? JSON.parse(details) : details;
        const seconds = Number(detailsParsed?.retry_after_seconds);
        return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
    }
    catch {
        return undefined;
    }
}
/**
 * Extrai mensagem legível de erros PostgREST/Postgres
 * (`{ message, code, details, hint }` ou texto puro).
 */
export function getRpcErrorMessage(err, fallback = 'Erro inesperado') {
    const raw = err instanceof Error ? err.message : String(err || '');
    if (!raw)
        return fallback;
    try {
        const parsed = JSON.parse(raw);
        if (parsed?.message)
            return String(parsed.message);
        if (parsed?.error)
            return String(parsed.error);
        if (typeof parsed === 'string' && parsed.trim())
            return parsed;
    }
    catch {
        // not JSON
    }
    const messageMatch = raw.match(/"message"\s*:\s*"((?:\\.|[^"\\])*)"/);
    if (messageMatch?.[1]) {
        return messageMatch[1].replace(/\\"/g, '"').replace(/\\n/g, ' ');
    }
    return raw || fallback;
}
