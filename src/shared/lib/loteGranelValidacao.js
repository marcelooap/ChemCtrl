/**
 * Lote único de uma validação `granel_transbordo`.
 *
 * O mesmo lote é copiado na coluna do registro, no payload do granel e nas
 * origens/destinos do transbordo. Estas funções mantêm todas as cópias iguais.
 * Operações com mais de um lote ou com origem de estoque ficam intactas.
 */

const PENDING_GRANEL_PREFIX = "__PENDING_GRANEL__";
const JOIN_SEP = " / ";
const SUFIXO_LOTE = /(—\s*Lote\s+).*$/i;

const list = (value) => (Array.isArray(value) ? value : []);

function cleanLote(value) {
  const lote = String(value ?? "").replace(/[\t\r\n]+/g, " ").trim();
  return lote === "-" || lote === "—" ? "" : lote;
}

function isOrigemGranelPendente(origem) {
  const tipo = String(origem?.tipo_origem || "").trim().toLowerCase();
  if (tipo && tipo !== "entrada" && tipo !== "granel") return false;
  const id = String(origem?.entrada_id || "").trim();
  return !id || id.startsWith(PENDING_GRANEL_PREFIX);
}

function loteDaOrigem(transbordo) {
  for (const origem of list(transbordo?.origens)) {
    const lote = cleanLote(origem?.lote);
    if (lote) return lote;
  }
  return "";
}

function copiasDoLote(granel, transbordo) {
  return [
    granel?.lote,
    ...list(granel?.lotes).map((item) => item?.lote),
    ...list(transbordo?.origens).flatMap((origem) => [
      origem?.lote,
      ...list(origem?.lotes_retirados).map((item) => item?.lote),
    ]),
  ]
    .map(cleanLote)
    .filter(Boolean);
}

function isGranelLoteUnico(tipo, granel, transbordo) {
  if (tipo !== "granel_transbordo" || !granel || !transbordo) return false;
  if (typeof granel !== "object" || typeof transbordo !== "object") return false;
  if (list(granel.lotes).length > 1) return false;

  const origens = list(transbordo.origens);
  if (!origens.every(isOrigemGranelPendente)) return false;
  const lotesOrigem = new Set(copiasDoLote(null, transbordo));
  if (lotesOrigem.size > 1) return false;

  return !copiasDoLote(granel, transbordo).some((lote) => lote.includes(JOIN_SEP));
}

/**
 * Lote efetivo de um registro já gravado.
 * A coluna é gravada a partir do cabeçalho do granel; se divergir dele, foi
 * corrigida depois no estoque/tanque. Nos demais casos vale `lotes[0]`, que é
 * o lote usado para criar a entrada.
 * @returns {string} vazio quando a regra não se aplica
 */
function resolveLoteGranel({ tipo, lote, granel, transbordo }) {
  if (!isGranelLoteUnico(tipo, granel, transbordo)) return "";
  const coluna = cleanLote(lote);
  const cabecalho = cleanLote(granel.lote);
  const item = cleanLote(list(granel.lotes)[0]?.lote);
  const gravado = cabecalho || item;
  if (coluna && gravado && coluna !== gravado && !coluna.includes(JOIN_SEP)) {
    return coluna;
  }
  return item || cabecalho || coluna || loteDaOrigem(transbordo);
}

function withLote(obj, lote) {
  return obj && obj.lote !== lote ? { ...obj, lote } : obj;
}

function mapSame(items, fn) {
  const next = items.map(fn);
  return next.some((item, i) => item !== items[i]) ? next : items;
}

function alignOrigem(origem, lote) {
  let next = withLote(origem, lote);
  const codigo = origem.entrada_codigo;
  if (typeof codigo === "string" && SUFIXO_LOTE.test(codigo)) {
    const aligned = codigo.replace(SUFIXO_LOTE, (_, prefixo) => `${prefixo}${lote}`);
    if (aligned !== codigo) next = { ...next, entrada_codigo: aligned };
  }
  if (Array.isArray(origem.lotes_retirados)) {
    const retirados = mapSame(origem.lotes_retirados, (item) => withLote(item, lote));
    if (retirados !== origem.lotes_retirados) next = { ...next, lotes_retirados: retirados };
  }
  return next;
}

function alignDestino(destino, lote, conhecidos) {
  if (!destino) return destino;
  const herdado = (value) => conhecidos.has(cleanLote(value));
  let next = destino;
  const composicao = list(destino.composicao);
  if (composicao.length > 0) {
    const aligned = mapSame(composicao, (item) =>
      item && !item.lote_manual && herdado(item.lote) ? withLote(item, lote) : item
    );
    if (aligned !== composicao) next = { ...next, composicao: aligned };
  }
  const temManual = composicao.some((item) => item?.lote_manual);
  return !temManual && herdado(destino.lote) ? withLote(next, lote) : next;
}

function alignPayloads(granel, transbordo, lote, conhecidos) {
  let nextGranel = withLote(granel, lote);
  if (Array.isArray(granel.lotes)) {
    const lotes = mapSame(granel.lotes, (item) => withLote(item, lote));
    if (lotes !== granel.lotes) nextGranel = { ...nextGranel, lotes };
  }

  let nextTransbordo = transbordo.lote ? withLote(transbordo, lote) : transbordo;
  if (Array.isArray(transbordo.origens)) {
    const origens = mapSame(transbordo.origens, (o) => (o ? alignOrigem(o, lote) : o));
    if (origens !== transbordo.origens) nextTransbordo = { ...nextTransbordo, origens };
  }
  if (Array.isArray(transbordo.destinos)) {
    const destinos = mapSame(transbordo.destinos, (d) => alignDestino(d, lote, conhecidos));
    if (destinos !== transbordo.destinos) nextTransbordo = { ...nextTransbordo, destinos };
  }
  return { lote, granel: nextGranel, transbordo: nextTransbordo };
}

/** Alinha cópias defasadas de um registro lido do banco. */
export function alinharLoteGranel({ tipo, lote, granel, transbordo }) {
  const efetivo = resolveLoteGranel({ tipo, lote, granel, transbordo });
  if (!efetivo) return { lote, granel, transbordo };
  const conhecidos = new Set([...copiasDoLote(granel, transbordo), efetivo]);
  return alignPayloads(granel, transbordo, efetivo, conhecidos);
}

function camposEditaveis(lote, granel, transbordo) {
  return [
    cleanLote(lote),
    cleanLote(list(granel?.lotes)[0]?.lote),
    cleanLote(granel?.lote),
    loteDaOrigem(transbordo),
  ];
}

/**
 * Propaga para todas as cópias o lote alterado em qualquer ponto da edição.
 * @returns {{ lote: string, granel: object, transbordo: object } | null}
 *   null quando a regra não se aplica
 */
export function sincronizarLoteGranelEditado(atual, { lote, granel, transbordo }) {
  const tipo = atual?.tipo;
  if (!isGranelLoteUnico(tipo, granel, transbordo)) return null;

  const granelAntes = atual.granel_payload || atual.entrada_payload || null;
  const transbordoAntes = atual.transbordo_payload || null;
  const antes = camposEditaveis(atual.lote, granelAntes, transbordoAntes);
  const depois = camposEditaveis(lote, granel, transbordo);
  const editado = depois.find((valor, i) => valor && valor !== antes[i]);
  const efetivo =
    editado ||
    resolveLoteGranel({
      tipo,
      lote: atual.lote,
      granel: granelAntes,
      transbordo: transbordoAntes,
    }) ||
    depois.find(Boolean);
  if (!efetivo) return null;

  const conhecidos = new Set([
    ...copiasDoLote(granelAntes, transbordoAntes),
    ...copiasDoLote(granel, transbordo),
    ...antes.filter(Boolean),
  ]);
  return alignPayloads(granel, transbordo, efetivo, conhecidos);
}
