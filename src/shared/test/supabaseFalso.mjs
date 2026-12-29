/**
 * Supabase em memória para testes: cobre só o que os serviços usam.
 * `falharNaGravacao` derruba a N-ésima gravação, como uma queda de rede.
 */
export function criarSupabaseFalso(inicial = {}) {
  const tabelas = new Map(
    Object.entries(inicial).map(([nome, linhas]) => [nome, structuredClone(linhas)])
  );
  const estado = { gravacoes: 0, falharNaGravacao: 0, falharTudoApos: false };
  let seq = 0;
  const linhasDe = (t) => tabelas.get(t) || tabelas.set(t, []).get(t);

  const from = (tabela) => {
    const q = { acao: "select", filtros: [], dados: null, unico: null };
    const filtro = (fn) => (col, val) => {
      q.filtros.push((r) => fn(r[col], val));
      return api;
    };
    const executar = () => {
      const linhas = linhasDe(tabela);
      const casa = (r) => q.filtros.every((f) => f(r));
      if (q.acao !== "select") {
        estado.gravacoes += 1;
        const n = estado.falharNaGravacao;
        if (n && (estado.gravacoes === n || (estado.falharTudoApos && estado.gravacoes > n))) {
          return { data: null, error: { message: "queda de rede" } };
        }
      }
      let saida = [];
      if (q.acao === "select") saida = linhas.filter(casa);
      if (q.acao === "update") {
        saida = linhas.filter(casa);
        saida.forEach((r) => Object.assign(r, structuredClone(q.dados)));
      }
      if (q.acao === "insert" || q.acao === "upsert") {
        for (const d of [].concat(q.dados)) {
          const existente = q.acao === "upsert" && linhas.find((r) => r.id === d.id);
          if (existente) Object.assign(existente, structuredClone(d));
          else {
            seq += 1;
            const id = `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`;
            linhas.push({ id, ...structuredClone(d) });
          }
          saida.push(existente || linhas.at(-1));
        }
      }
      if (q.acao === "delete") {
        saida = linhas.filter(casa);
        tabelas.set(tabela, linhas.filter((r) => !casa(r)));
      }
      saida = structuredClone(saida);
      if (q.faixa) saida = saida.slice(q.faixa[0], q.faixa[1] + 1);
      if (q.unico === "single" && saida.length !== 1) {
        return { data: null, error: { message: "nenhuma linha" } };
      }
      return { data: q.unico ? saida[0] || null : saida, error: null };
    };
    const acao = (nome) => (dados) => {
      q.acao = nome;
      q.dados = dados;
      return api;
    };
    const api = {
      select: () => api,
      insert: acao("insert"),
      update: acao("update"),
      upsert: acao("upsert"),
      delete: acao("delete"),
      eq: filtro((a, b) => String(a ?? "") === String(b ?? "")),
      neq: filtro((a, b) => String(a ?? "") !== String(b ?? "")),
      ilike: filtro((a, b) => String(a ?? "").toLowerCase() === String(b ?? "").toLowerCase()),
      in: filtro((a, b) => b.map(String).includes(String(a))),
      is: filtro((a, b) => (a ?? null) === b),
      not: (col, op, val) => {
        if (op !== "is") throw new Error(`supabaseFalso: not.${op} não simulado`);
        q.filtros.push((r) => (r[col] ?? null) !== val);
        return api;
      },
      or: (texto) => {
        const partes = texto.split(",").map((p) => p.split("."));
        q.filtros.push((r) =>
          partes.some(([col, op, val]) => {
            if (op === "is" && val === "null") return r[col] == null;
            if (op === "neq") return r[col] != null && String(r[col]) !== val;
            if (op === "eq") return r[col] != null && String(r[col]) === val;
            throw new Error(`supabaseFalso: or.${op} não simulado`);
          })
        );
        return api;
      },
      order: () => api,
      limit: () => api,
      range: (a, b) => {
        q.faixa = [a, b];
        return api;
      },
      single: () => {
        q.unico = "single";
        return api;
      },
      maybeSingle: () => {
        q.unico = "maybe";
        return api;
      },
      then: (ok, erro) => Promise.resolve().then(executar).then(ok, erro),
    };
    // Filtros sem suporte aqui falham alto, para o teste não passar por engano.
    return new Proxy(api, {
      get(alvo, nome) {
        if (nome in alvo || typeof nome === "symbol") return alvo[nome];
        throw new Error(`supabaseFalso: método ${nome} não simulado (${tabela})`);
      },
    });
  };

  return {
    from,
    estado,
    foto: () =>
      structuredClone(Object.fromEntries(
        [...tabelas]
          .filter(([, l]) => l.length)
          .map(([n, l]) => [n, [...l].sort((a, b) => String(a.id).localeCompare(String(b.id)))])
          .sort(([a], [b]) => a.localeCompare(b))
      )),
  };
}
