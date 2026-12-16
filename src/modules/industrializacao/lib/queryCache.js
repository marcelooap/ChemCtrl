// Cache temporário em memória para consultas que mudam pouco (Clientes, Produtos/
// Receitas, Usuários, Configurações...). TTL configurável por entidade em
// rateLimitConfig.ts. Invalidação automática após qualquer escrita na mesma entidade.
const store = new Map();
const inFlight = new Map();
let generation = 0;
export function getCached(key) {
    const entry = store.get(key);
    if (!entry)
        return undefined;
    if (Date.now() > entry.expiresAt) {
        store.delete(key);
        return undefined;
    }
    return entry.value;
}
export function setCached(key, value, ttlMs) {
    if (ttlMs <= 0)
        return;
    store.set(key, { value, expiresAt: Date.now() + ttlMs });
}
/** Remove todas as entradas cujo key comece com `${prefix}:` (ex.: nome da entidade). */
export function invalidate(prefix) {
    const withColon = `${prefix}:`;
    generation += 1;
    for (const key of Array.from(store.keys())) {
        if (key.startsWith(withColon))
            store.delete(key);
    }
    for (const key of Array.from(inFlight.keys())) {
        if (key.startsWith(withColon))
            inFlight.delete(key);
    }
}
/** Limpa todo o cache — usado no logout para não vazar dados entre sessões/usuários. */
export function clearAllCache() {
    generation += 1;
    store.clear();
    inFlight.clear();
}
export async function withCache(key, ttlMs, fn) {
    if (ttlMs > 0) {
        const cached = getCached(key);
        if (cached !== undefined)
            return cached;
    }
    const existing = inFlight.get(key);
    if (existing)
        return existing;
    const startGen = generation;
    const req = fn()
        .then((value) => {
        if (ttlMs > 0 && generation === startGen) {
            setCached(key, value, ttlMs);
        }
        return value;
    })
        .finally(() => {
        if (inFlight.get(key) === req)
            inFlight.delete(key);
    });
    inFlight.set(key, req);
    return req;
}
