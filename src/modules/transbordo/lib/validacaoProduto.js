/**
 * Troca de produto em uma validação pendente.
 * Mantém id, código e nome coerentes no cabeçalho e nos payloads.
 */

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PRODUTO_KEYS = ["produto_id", "produto_nome", "produto_codigo"];

const ORIGENS_DE_ESTOQUE = new Set([
  "tanka",
  "vasilhame",
  "embalado",
  "expedicao",
  "ind_container",
]);

function text(value) {
  return String(value ?? "").trim();
}

function norm(value) {
  return text(value)
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function identityKey(codigo, nome) {
  return `${norm(codigo)}|${norm(nome)}`;
}

function uuidOrNull(value) {
  const raw = text(value);
  return UUID_RE.test(raw) ? raw : null;
}

function produtoNomeOf(produto) {
  return text(produto?.produto || produto?.nome);
}

export function produtoOptionKey(produto) {
  return text(produto?.id) || identityKey(produto?.codigo, produtoNomeOf(produto));
}

export function produtoOptionLabel(produto) {
  return [text(produto?.codigo), produtoNomeOf(produto)].filter(Boolean).join(" — ");
}

/** Produto atual da validação, com fallback nos payloads. */
export function produtoAtualValidacao(view) {
  const granel = view?.granel_payload || {};
  const transbordo = view?.transbordo_payload || {};
  return {
    produto_id: view?.produto_id || transbordo.produto_id || granel.produto_id || null,
    produto_nome:
      text(view?.produto_nome || transbordo.produto_nome || granel.produto_nome),
    produto_codigo:
      text(view?.produto_codigo || transbordo.produto_codigo || granel.produto_codigo),
  };
}

export function isSameProduto(produto, atual) {
  if (!produto || !atual) return false;
  const id = text(produto.id);
  if (id && id === text(atual.produto_id)) return true;
  const key = identityKey(produto.codigo, produtoNomeOf(produto));
  return key !== "|" && key === identityKey(atual.produto_codigo, atual.produto_nome);
}

/** Colunas de produto a gravar a partir de uma opção do catálogo. */
export function toProdutoColumns(produto) {
  return {
    produto_id: uuidOrNull(produto?.id),
    produto_nome: produtoNomeOf(produto),
    produto_codigo: text(produto?.codigo) || null,
  };
}

/**
 * Lê a troca explícita de produto enviada no `header`.
 * Retorna null quando o produto não foi alterado.
 */
export function resolveProdutoHeaderPatch(header) {
  const nome = text(header?.produto_nome);
  if (!nome) return null;
  return {
    produto_id: uuidOrNull(header.produto_id),
    produto_nome: nome,
    produto_codigo: text(header.produto_codigo) || null,
  };
}

function belongsToCliente(produto, clienteId, clienteNome) {
  const pId = text(produto?.cliente_id);
  if (clienteId && pId && pId === clienteId) return true;
  const pNome = norm(produto?.cliente_nome);
  return Boolean(clienteNome && pNome && pNome === clienteNome);
}

/**
 * Opções do seletor: produtos do cliente da validação, sem duplicatas.
 * Sem produtos vinculados ao cliente, oferece o catálogo do módulo.
 */
export function buildValidacaoProdutoOptions(produtos, { clienteId, clienteNome } = {}) {
  const list = (produtos || []).filter((p) => produtoNomeOf(p));
  const id = text(clienteId);
  const nome = norm(clienteNome);
  const doCliente = id || nome ? list.filter((p) => belongsToCliente(p, id, nome)) : [];
  const filtradoPorCliente = doCliente.length > 0;
  const seen = new Set();
  const options = [];
  for (const produto of filtradoPorCliente ? doCliente : list) {
    const key = identityKey(produto.codigo, produtoNomeOf(produto));
    if (seen.has(key)) continue;
    seen.add(key);
    options.push(produto);
  }
  options.sort((a, b) => produtoNomeOf(a).localeCompare(produtoNomeOf(b), "pt-BR"));
  return { options, filtradoPorCliente };
}

/** Origens que consomem um item de estoque já existente. */
export function hasOrigemDeEstoque(view) {
  if (view?.tipo === "expedicao") return true;
  const origens = Array.isArray(view?.transbordo_payload?.origens)
    ? view.transbordo_payload.origens
    : [];
  return [view?.origem_tipo, ...origens.map((o) => o?.tipo_origem)].some((tipo) =>
    ORIGENS_DE_ESTOQUE.has(text(tipo).toLowerCase())
  );
}

function refersToProduto(item, anterior) {
  const id = text(item?.produto_id);
  const codigo = norm(item?.produto_codigo);
  const nome = norm(item?.produto_nome);
  if (!id && !codigo && !nome) return true;
  if (id && id === text(anterior?.produto_id)) return true;
  if (codigo && codigo === norm(anterior?.produto_codigo)) return true;
  return Boolean(nome && nome === norm(anterior?.produto_nome));
}

function patchExistingKeys(item, next, anterior) {
  if (!item || typeof item !== "object") return item;
  const keys = PRODUTO_KEYS.filter((k) => Object.prototype.hasOwnProperty.call(item, k));
  if (!keys.length || !refersToProduto(item, anterior)) return item;
  const patched = { ...item };
  for (const k of keys) patched[k] = next[k] ?? (k === "produto_id" ? null : "");
  return patched;
}

function replaceNomeNoRotulo(rotulo, anterior, next) {
  const label = text(rotulo);
  const from = text(anterior?.produto_nome);
  if (!label || !from || from === next.produto_nome) return rotulo;
  const index = label.indexOf(from);
  if (index < 0) return rotulo;
  return label.slice(0, index) + next.produto_nome + label.slice(index + from.length);
}

function payloadColumns(next) {
  return {
    produto_id: next.produto_id,
    produto_nome: next.produto_nome,
    produto_codigo: next.produto_codigo || "",
  };
}

export function applyProdutoToGranel(granel, next, anterior, { densidadeTabelada } = {}) {
  if (!granel) return granel;
  const columns = payloadColumns(next);
  return {
    ...granel,
    ...columns,
    ...(densidadeTabelada !== undefined ? { densidade_tabelada: Boolean(densidadeTabelada) } : {}),
    ...(Array.isArray(granel.lotes)
      ? {
          lotes: granel.lotes.map((lote) =>
            lote && refersToProduto(lote, anterior) ? { ...lote, ...columns } : lote
          ),
        }
      : {}),
  };
}

export function applyProdutoToTransbordo(transbordo, next, anterior) {
  if (!transbordo) return transbordo;
  const patchList = (list) => list.map((item) => patchExistingKeys(item, next, anterior));
  return {
    ...transbordo,
    ...payloadColumns(next),
    ...(Object.prototype.hasOwnProperty.call(transbordo, "product")
      ? { product: next.produto_nome }
      : {}),
    ...(Array.isArray(transbordo.origens)
      ? {
          origens: transbordo.origens.map((origem) => {
            const patched = patchExistingKeys(origem, next, anterior);
            if (!patched || !refersToProduto(origem, anterior)) return patched;
            const entradaCodigo = replaceNomeNoRotulo(patched.entrada_codigo, anterior, next);
            return entradaCodigo === patched.entrada_codigo
              ? patched
              : { ...patched, entrada_codigo: entradaCodigo };
          }),
        }
      : {}),
    ...(Array.isArray(transbordo.destinos) ? { destinos: patchList(transbordo.destinos) } : {}),
  };
}
