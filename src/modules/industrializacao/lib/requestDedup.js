// Deduplicação de requisições em voo — se duas chamadas idênticas (mesma URL,
// método e corpo) ocorrerem enquanto a primeira ainda está em andamento, a segunda
// reaproveita a mesma Promise em vez de gerar uma nova requisição de rede.
// Cobre tanto F5/remounts simultâneos (leituras) quanto duplo clique em botões (escritas).
// Cada consumidor de Response recebe um clone: o corpo HTTP só pode ser lido uma vez.
const inFlight = new Map();
function shareResult(value) {
    if (typeof Response !== "undefined" && value instanceof Response) {
        return value.clone();
    }
    return value;
}
export function dedupFetch(key, fn) {
    const existing = inFlight.get(key);
    if (existing)
        return existing.then((value) => shareResult(value));
    const promise = fn().finally(() => {
        inFlight.delete(key);
    });
    inFlight.set(key, promise);
    return promise.then((value) => shareResult(value));
}
