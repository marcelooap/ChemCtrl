/**
 * Acompanha as gravações dos reparos de dados.
 *
 * `simular: true`  → nada vai para o banco. As gravações ficam anotadas e as
 *                    leituras seguintes já as enxergam, como se tivessem ocorrido.
 * `simular: false` → grava de verdade e conta o que deu certo e o que falhou.
 *
 * Assim a prévia e a correção usam exatamente a mesma regra de reparo.
 */
const LEITURAS = new Set(['list', 'listPage', 'get', 'getByIds', 'filter']);
const GRAVACOES = new Set(['create', 'bulkCreate', 'update', 'bulkUpdate', 'delete', 'deleteMany']);
const IGNORADOS = new Set(['id', 'updated_at', 'updated_date']);

const igual = (a, b) =>
  (a ?? '') === (b ?? '') || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const rotuloDe = (row = {}) =>
  String(
    row.placa || row.container_number || row.codigo_transbordo || row.op_number ||
      row.numero_op || row.id_entrada || row.entrada_codigo || row.codigo || row.lote || row.id || ''
  );

/** O que identifica a linha criada ou excluída na prévia. */
const resumoDe = (row = {}, excluir = false) =>
  ['volume', 'lote', 'lot', 'status']
    .filter((campo) => row[campo] != null && row[campo] !== '')
    .map((campo) => ({
      campo,
      antes: excluir ? row[campo] : null,
      depois: excluir ? 'excluído' : row[campo],
    }));

export function criarMonitorGravacoes(entities, { simular = true, seed = {} } = {}) {
  const tabelas = new Map();
  const pendencias = new Map();
  const resultado = { feitas: 0, falhas: [] };
  let sequencia = 0;

  const estadoDe = (nome) => {
    if (!tabelas.has(nome)) {
      tabelas.set(nome, { base: null, patches: new Map(), criadas: new Map(), excluidas: new Set() });
    }
    return tabelas.get(nome);
  };
  const aplicar = (nome, row) => {
    if (!row?.id) return row;
    const st = estadoDe(nome);
    if (st.excluidas.has(String(row.id))) return null;
    const patch = st.patches.get(String(row.id));
    return patch ? { ...row, ...patch } : row;
  };
  const originalDe = async (nome, id) => {
    const st = estadoDe(nome);
    if (!st.base && seed[nome]) {
      st.base = new Map(seed[nome].filter((r) => r?.id).map((r) => [String(r.id), r]));
    }
    if (!st.base) st.base = new Map();
    if (!st.base.has(id)) st.base.set(id, (await entities[nome].get(id)) || { id });
    return st.base.get(id);
  };

  const simulado = {
    async update(nome, id, patch = {}) {
      const chave = String(id);
      const st = estadoDe(nome);
      if (st.criadas.has(chave)) {
        st.criadas.set(chave, { ...st.criadas.get(chave), ...patch });
        return st.criadas.get(chave);
      }
      const antes = await originalDe(nome, chave);
      const acumulado = { ...(st.patches.get(chave) || {}), ...patch };
      st.patches.set(chave, acumulado);
      const campos = Object.keys(acumulado)
        .filter((c) => !IGNORADOS.has(c) && acumulado[c] !== undefined && !igual(antes[c], acumulado[c]))
        .map((campo) => ({ campo, antes: antes[campo], depois: acumulado[campo] }));
      const pend = `${nome}|${chave}`;
      if (campos.length) {
        pendencias.set(pend, { acao: 'alterar', tabela: nome, id, rotulo: rotuloDe(antes), campos });
      } else pendencias.delete(pend);
      return { ...antes, ...acumulado, id };
    },
    async bulkUpdate(nome, records = []) {
      const linhas = [];
      for (const { id, ...patch } of records || []) linhas.push(await simulado.update(nome, id, patch));
      return linhas;
    },
    async create(nome, payload = {}) {
      sequencia += 1;
      const row = { ...payload, id: payload.id || `simulado-${sequencia}` };
      estadoDe(nome).criadas.set(String(row.id), row);
      pendencias.set(`${nome}|${row.id}`, {
        acao: 'criar', tabela: nome, id: row.id, rotulo: rotuloDe(row), campos: resumoDe(row),
      });
      return row;
    },
    async bulkCreate(nome, payloads = []) {
      const linhas = [];
      for (const p of payloads || []) linhas.push(await simulado.create(nome, p));
      return linhas;
    },
    async delete(nome, id) {
      const chave = String(id);
      const st = estadoDe(nome);
      if (st.criadas.delete(chave)) {
        pendencias.delete(`${nome}|${chave}`);
        return;
      }
      const antes = await originalDe(nome, chave);
      st.excluidas.add(chave);
      pendencias.set(`${nome}|${chave}`, {
        acao: 'excluir', tabela: nome, id, rotulo: rotuloDe(antes), campos: resumoDe(antes, true),
      });
    },
    async deleteMany(nome, query) {
      for (const row of await ler(nome, 'filter', [query])) await simulado.delete(nome, row.id);
    },
  };

  async function ler(nome, metodo, args) {
    if (metodo === 'get') {
      const criada = estadoDe(nome).criadas.get(String(args[0]));
      return criada || aplicar(nome, await entities[nome].get(...args));
    }
    const dados =
      metodo === 'list' && seed[nome] ? seed[nome] : await entities[nome][metodo](...args);
    if (!Array.isArray(dados)) return dados;
    const linhas = dados.map((r) => aplicar(nome, r)).filter(Boolean);
    const criadas = [...estadoDe(nome).criadas.values()];
    if (metodo === 'list') return [...linhas, ...criadas];
    const casa = (r) =>
      metodo === 'getByIds'
        ? (args[0] || []).map(String).includes(String(r.id))
        : Object.entries(args[0] || {}).every(([k, v]) => String(r[k] ?? '') === String(v ?? ''));
    return [...linhas, ...criadas.filter(casa)];
  }

  const gravar = async (nome, metodo, args) => {
    const vazio = metodo.startsWith('bulk') && !(args[0] || []).length;
    try {
      const retorno = await entities[nome][metodo](...args);
      if (!vazio) resultado.feitas += metodo.startsWith('bulk') ? args[0].length : 1;
      return retorno;
    } catch (err) {
      resultado.falhas.push(`${nome}: ${err?.message || err}`);
      throw err;
    }
  };

  const tabela = (nome) =>
    new Proxy({}, {
      get(_alvo, metodo) {
        if (typeof entities[nome][metodo] !== 'function') return undefined;
        if (!simular) {
          return GRAVACOES.has(metodo)
            ? (...args) => gravar(nome, metodo, args)
            : (...args) => entities[nome][metodo](...args);
        }
        if (LEITURAS.has(metodo)) return (...args) => ler(nome, metodo, args);
        if (GRAVACOES.has(metodo)) return (...args) => simulado[metodo](nome, ...args);
        return async () => {
          throw new Error(`Operação ${nome}.${String(metodo)} não permitida na simulação.`);
        };
      },
    });

  return {
    simular,
    resultado,
    pendentes: () => [...pendencias.values()],
    entities: new Proxy({}, {
      get: (_alvo, nome) =>
        typeof nome === 'string' && entities[nome] ? tabela(nome) : undefined,
    }),
  };
}

/** Une as prévias de vários monitores sem repetir o mesmo registro. */
export function juntarPendentes(...monitores) {
  const porRegistro = new Map();
  for (const m of monitores) {
    for (const p of m?.pendentes() || []) {
      const chave = `${p.tabela}|${p.id}`;
      const atual = porRegistro.get(chave);
      if (!atual || (atual.acao === 'alterar' && p.acao !== 'alterar')) porRegistro.set(chave, p);
    }
  }
  return [...porRegistro.values()];
}
