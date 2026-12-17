import { getRevisionNumber } from "@industrializacao/lib/recipeRevisions";
import {
  isDestinoEstoqueEmbalado,
  isVasilhameLegadoEmbalado,
} from "@transbordo/lib/tiposEmbalagem";
import { resolveTipoRecebimentoEstoque } from "@transbordo/lib/tipoRecebimento";
import {
  isEstoqueEmbalado,
  computeEstoqueQuantidadesPorLocal,
} from "@transbordo/lib/estoqueSaldo";
import {
  computeTankaSaldo,
  matchesTanka,
} from "@transbordo/lib/tankaVolume";
import {
  normProdutoKey,
  produtoIdentityKey,
  ORIGEM_INDUSTRIALIZACAO,
  ORIGEM_AMBOS,
  ORIGEM_ARMAZENAGEM,
} from "@transbordo/lib/cadastroProdutosCentral";
import { isClienteNomeAlias } from "@transbordo/lib/saidaOrigem";
import { matchesProdutoOperacionalTanka } from "@transbordo/lib/produtoMatch";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isPersistedClienteId(id) {
  return UUID_RE.test(String(id || ""));
}

/** Prefer UUID do cadastro e o nome mais completo ("VIBRA ENERGIA" > "vibra"). */
function preferClienteOption(a, b) {
  const aUuid = isPersistedClienteId(a?.id);
  const bUuid = isPersistedClienteId(b?.id);
  if (aUuid !== bUuid) return aUuid ? a : b;
  const aLen = String(a?.nome || "").trim().length;
  const bLen = String(b?.nome || "").trim().length;
  if (aLen !== bLen) return aLen >= bLen ? a : b;
  return a;
}

/** Insere ou funde aliases ("vibra" + "VIBRA ENERGIA") na lista acumulada. */
function upsertClienteOption(list, candidate) {
  const nome = String(candidate?.nome || "").trim();
  if (!nome) return;
  const next = { ...candidate, nome };
  const idx = list.findIndex((existing) => isClienteNomeAlias(existing.nome, next.nome));
  if (idx === -1) {
    list.push(next);
    return;
  }
  list[idx] = preferClienteOption(list[idx], next);
}

export function parseRecipeRawMaterials(recipe) {
  const raw = recipe?.raw_materials;
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function uniqueClientsFromNames(names) {
  const list = [];
  (names || []).forEach((raw) => {
    const nome = String(raw || "").trim();
    if (!nome) return;
    upsertClienteOption(list, { id: `ind-cli:${nome.toLowerCase()}`, nome });
  });
  return list.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

function toProdutoOption({
  id,
  codigo,
  produto,
  clienteId,
  clienteNome,
  densidade,
  origem,
  fonte,
}) {
  const dens =
    densidade != null && densidade !== "" ? String(densidade) : "";
  const densNum = parseFloat(String(dens).replace(",", ".")) || 0;
  return {
    id,
    codigo: codigo || "",
    produto: produto || "",
    cliente_id: clienteId || null,
    cliente_nome: clienteNome || "",
    densidade: dens,
    densidade_tabelada: densNum > 0,
    origem: origem || null,
    fonte: fonte || null,
  };
}

function catalogByIdentity(produtosCatalog) {
  const byId = new Map();
  const byIdentity = new Map();
  const byNomeCliente = new Map();
  for (const p of produtosCatalog || []) {
    if (p?.id) byId.set(String(p.id), p);
    const ident = produtoIdentityKey(p.codigo, p.produto);
    if (ident !== "|") byIdentity.set(ident, p);
    const nc = `${normProdutoKey(p.cliente_nome)}|${normProdutoKey(p.produto)}`;
    if (nc !== "|") byNomeCliente.set(nc, p);
  }
  return { byId, byIdentity, byNomeCliente };
}

function isOrigemInd(origem) {
  const o = String(origem || "").toUpperCase();
  // Origem vazia/nula NÃO é Industrialização — evita MP falsa e roteamento
  // errado para ind_validacoes de produtos só de Armazenagem/Transbordo.
  return o === ORIGEM_INDUSTRIALIZACAO || o === ORIGEM_AMBOS;
}

/**
 * Matérias-primas: prioriza UUID de cadastro_produtos (IND/AMBOS).
 * Usa receitas/estoque só para descobrir quais MPs existem por cliente;
 * resolve id real no catálogo. Fallback `ind-mp:` apenas se não houver match.
 */
export function buildMpProdutos(recipes, stocks, produtosCatalog = []) {
  const { byIdentity, byId } = catalogByIdentity(
    (produtosCatalog || []).filter((p) => isOrigemInd(p.origem))
  );
  const map = new Map();

  const upsert = (client, mpCode, mpName, density, materiaPrimaId) => {
    const clienteNome = String(client || "").trim();
    const codigo = String(mpCode || "").trim();
    const produto = String(mpName || "").trim() || codigo;
    if (!clienteNome || (!codigo && !produto)) return;

    let catalog = null;
    if (materiaPrimaId && byId.has(String(materiaPrimaId))) {
      catalog = byId.get(String(materiaPrimaId));
    }
    if (!catalog && codigo && produto) {
      catalog = byIdentity.get(produtoIdentityKey(codigo, produto)) || null;
    }

    const key = catalog?.id
      ? `id:${catalog.id}`
      : `${clienteNome.toLowerCase()}|${(codigo || produto).toLowerCase()}`;
    if (map.has(key)) return;

    if (catalog) {
      map.set(
        key,
        toProdutoOption({
          id: catalog.id,
          codigo: catalog.codigo || codigo,
          produto: catalog.produto || produto,
          clienteId: catalog.cliente_id,
          clienteNome: catalog.cliente_nome || clienteNome,
          densidade: catalog.densidade || density,
          origem: catalog.origem,
          fonte: "industrializacao",
        })
      );
      return;
    }

    // Transição: sem linha no cadastro — id sintético mapeável depois
    map.set(
      key,
      toProdutoOption({
        id: `ind-mp:${key}`,
        codigo,
        produto,
        clienteNome,
        densidade: density,
        origem: ORIGEM_INDUSTRIALIZACAO,
        fonte: "industrializacao",
      })
    );
  };

  (recipes || []).forEach((r) => {
    parseRecipeRawMaterials(r).forEach((mp) => {
      upsert(
        r.client,
        mp.mp_code,
        mp.mp_name,
        mp.mp_density,
        r.materia_prima_id || mp.materia_prima_id
      );
    });
  });
  (stocks || []).forEach((s) => {
    upsert(s.client, s.mp_code, s.mp_name, s.density, s.materia_prima_id);
  });

  return Array.from(map.values()).sort((a, b) =>
    a.produto.localeCompare(b.produto, "pt-BR")
  );
}

/**
 * Produtos acabados: UUID de cadastro_produtos quando houver match
 * (produto_acabado_id ou codigo+nome); senão fallback sintético.
 */
export function buildPaProdutos(recipes, produtosCatalog = []) {
  const { byId, byIdentity, byNomeCliente } = catalogByIdentity(
    (produtosCatalog || []).filter((p) => isOrigemInd(p.origem))
  );
  const map = new Map();

  (recipes || []).forEach((r) => {
    const produto = String(r.product_name || "").trim();
    const clienteNome = String(r.client || "").trim();
    if (!produto || !clienteNome) return;
    const revKey = `${clienteNome.toLowerCase()}|${produto.toLowerCase()}`;
    const current = map.get(revKey);
    if (current && getRevisionNumber(r) <= getRevisionNumber(current.recipe)) {
      return;
    }

    let catalog = null;
    if (r.produto_acabado_id && byId.has(String(r.produto_acabado_id))) {
      catalog = byId.get(String(r.produto_acabado_id));
    }
    if (!catalog && r.code) {
      catalog = byIdentity.get(produtoIdentityKey(r.code, produto)) || null;
    }
    if (!catalog) {
      catalog =
        byNomeCliente.get(
          `${normProdutoKey(clienteNome)}|${normProdutoKey(produto)}`
        ) || null;
    }

    const option = catalog
      ? toProdutoOption({
          id: catalog.id,
          codigo: catalog.codigo || r.code || "",
          produto: catalog.produto || produto,
          clienteId: catalog.cliente_id,
          clienteNome: catalog.cliente_nome || clienteNome,
          densidade: catalog.densidade || r.density,
          origem: catalog.origem,
          fonte: "industrializacao",
        })
      : toProdutoOption({
          id: r.id ? `ind-pa:${r.id}` : `ind-pa:${revKey}`,
          codigo: r.code || "",
          produto,
          clienteNome,
          densidade: r.density,
          origem: ORIGEM_INDUSTRIALIZACAO,
          fonte: "industrializacao",
        });

    map.set(revKey, { recipe: r, option });
  });

  return Array.from(map.values())
    .map((x) => x.option)
    .sort((a, b) => a.produto.localeCompare(b.produto, "pt-BR"));
}

export function uniqueClientesByNome(clientes) {
  const list = [];
  (clientes || []).forEach((c) => {
    const nome = String(c?.nome || "").trim();
    if (!nome) return;
    upsertClienteOption(list, { ...c, nome });
  });
  return list.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export function clientsFromProdutos(produtos) {
  return uniqueClientsFromNames((produtos || []).map((p) => p.cliente_nome));
}

/**
 * Une clientes do Transbordo com clientes extras (ex.: Industrialização),
 * preservando o cadastro do Transbordo quando o nome coincide ou é alias
 * ("vibra" absorvido por "VIBRA ENERGIA").
 */
export function mergeClientesByNome(clientesTb, extraClientes) {
  const list = uniqueClientesByNome(clientesTb);
  (extraClientes || []).forEach((c) => {
    const nome = String(c?.nome || "").trim();
    if (!nome) return;
    upsertClienteOption(list, { ...c, nome });
  });
  return list.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/**
 * Lista da solicitação de saída: cadastro do Transbordo + nomes da
 * Industrialização (e de estoque/produto). Um nome, um item.
 * O id do Transbordo prevalece; nome só da Industrialização fica com id temporário.
 * Aliases curtos/completos do mesmo cliente são fundidos.
 */
export function buildSaidaClienteOptions(clientesTransbordo, nomesExtras) {
  const extras = [];
  const seen = new Set();
  for (const raw of nomesExtras || []) {
    const nome = String(raw || "").trim();
    const key = nome.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    extras.push({ id: `ind-cli:${key}`, nome });
  }
  return mergeClientesByNome(clientesTransbordo, extras);
}

function sortProdutosByNome(produtos) {
  return [...(produtos || [])].sort((a, b) => {
    const byName = String(a.produto || a.nome || "").localeCompare(
      String(b.produto || b.nome || ""),
      "pt-BR"
    );
    if (byName !== 0) return byName;
    return String(a.codigo || "").localeCompare(String(b.codigo || ""), "pt-BR");
  });
}

function produtoHasDensidade(p) {
  if (p?.densidade_tabelada) return true;
  const n = parseFloat(String(p?.densidade ?? "").replace(",", "."));
  return Number.isFinite(n) && n > 0;
}

/** Prefer UUID persistido e cadastro com densidade preenchida. */
function preferProdutoOption(a, b) {
  const aUuid = UUID_RE.test(String(a?.id || ""));
  const bUuid = UUID_RE.test(String(b?.id || ""));
  if (aUuid !== bUuid) return aUuid ? a : b;
  const aDens = produtoHasDensidade(a);
  const bDens = produtoHasDensidade(b);
  if (aDens !== bDens) return aDens ? a : b;
  return a;
}

/**
 * No Recebimento a lista é única por código/nome: se o mesmo produto existir
 * em Transbordo e Industrialização, prevalece o cadastro Ind (destino Ind).
 */
function preferProdutoRecebimento(a, b) {
  const aUuid = UUID_RE.test(String(a?.id || ""));
  const bUuid = UUID_RE.test(String(b?.id || ""));
  if (aUuid !== bUuid) return aUuid ? a : b;
  const aDens = produtoHasDensidade(a);
  const bDens = produtoHasDensidade(b);
  if (aDens !== bDens) return aDens ? a : b;

  const score = (p) => {
    const o = String(p?.origem || "").toUpperCase();
    const f = String(p?.fonte || "").toLowerCase();
    if (o === ORIGEM_INDUSTRIALIZACAO) return 3;
    if (f === "industrializacao") return 2;
    if (o === ORIGEM_AMBOS) return 1;
    return 0;
  };
  const sa = score(a);
  const sb = score(b);
  if (sa !== sb) return sa > sb ? a : b;
  return a;
}

/**
 * Um produto por cliente + código/nome (e opcionalmente fonte).
 * Evita o mesmo item repetido no select da Ordem de Transbordo.
 *
 * Cliente: prioriza nome normalizado (UUIDs duplicados do mesmo nome — ex.
 * ARKEMA COATEX — não geram linhas repetidas). Sem nome, cai no cliente_id.
 * Com `byCliente: false`, deduplica só por código/nome (+ fonte), útil depois
 * que a lista já foi filtrada para um cliente.
 */
export function uniqueProdutosByIdentity(
  produtos,
  { byFonte = false, byCliente = true, prefer = preferProdutoOption } = {}
) {
  const map = new Map();
  const preferFn =
    typeof prefer === "function" ? prefer : preferProdutoOption;
  for (const p of produtos || []) {
    const codigo = String(p?.codigo || "").trim();
    const nome = String(p?.produto || p?.nome || "").trim();
    if (!codigo && !nome) continue;
    let clienteKey = "";
    if (byCliente) {
      const clienteNomeKey = normProdutoKey(p?.cliente_nome);
      clienteKey = clienteNomeKey
        ? `nome:${clienteNomeKey}`
        : p?.cliente_id
          ? `id:${String(p.cliente_id)}`
          : "nome:";
    }
    const ident = produtoIdentityKey(codigo, nome);
    const fonte = byFonte ? String(p?.fonte || "") : "";
    const key = `${clienteKey}|${ident}|${fonte}`;
    const prev = map.get(key);
    map.set(key, prev ? preferFn(prev, p) : p);
  }
  return sortProdutosByNome([...map.values()]);
}

/** Filtra produtos do cadastro para uso no Transbordo (ARMAZENAGEM|AMBOS). */
export function filterProdutosArmazenagem(produtosCatalog = []) {
  return uniqueProdutosByIdentity(
    (produtosCatalog || [])
      .filter((p) => {
        const o = String(p.origem || "").toUpperCase();
        return (
          !o ||
          o === ORIGEM_ARMAZENAGEM ||
          o === ORIGEM_AMBOS ||
          !["INDUSTRIALIZACAO", "ARMAZENAGEM", "AMBOS"].includes(o)
        );
      })
      .map((p) => ({ ...p, fonte: "transbordo" }))
  );
}

/**
 * Matéria-prima (ou produto acabado) vinda do cadastro da Industrialização.
 * Esses itens devem ir para a validação da Industrialização, nunca do Transbordo.
 *
 * Regras:
 * - fonte "transbordo" ou origem ARMAZENAGEM → nunca Ind
 * - fonte "industrializacao" (opção MP no granel) → Ind, salvo ARMAZENAGEM pura
 * - id sintético ind-* → Ind
 * - origem INDUSTRIALIZACAO (cadastro) → Ind
 * - AMBOS só conta como Ind quando a opção foi marcada como MP (fonte)
 */
export function isProdutoIndustrializacao(produto) {
  if (!produto) return false;
  const fonte = String(produto.fonte || "").toLowerCase();
  const o = String(produto.origem || "").toUpperCase();
  if (fonte === "transbordo" || o === ORIGEM_ARMAZENAGEM) return false;
  if (fonte === "industrializacao") return true;
  const id = String(produto.id || produto.produto_id || "");
  if (id.startsWith("ind-")) return true;
  return o === ORIGEM_INDUSTRIALIZACAO;
}

/**
 * Destino da validação na Ordem de Transbordo / fluxos operacionais.
 * Não usa ref sticky: decide só pelo produto selecionado e marcadores do payload.
 */
export function resolveDestinoValidacaoOrdem({
  produtoId,
  produtoFonte,
  produtoOrigem,
  granelPayload = null,
} = {}) {
  const origem = String(produtoOrigem || "").toUpperCase();
  if (origem === ORIGEM_ARMAZENAGEM) return "convencional";

  const produto = {
    id: produtoId,
    fonte: produtoFonte,
    origem: produtoOrigem,
  };
  if (isProdutoIndustrializacao(produto)) return "industrializacao";

  const payloadOrigem = String(granelPayload?.origem || "").toLowerCase();
  if (
    payloadOrigem === "industrializacao" ||
    payloadOrigem === "materia_prima"
  ) {
    return "industrializacao";
  }

  if (String(produtoId || "").startsWith("ind-")) return "industrializacao";
  return "convencional";
}

/**
 * Granel na Ordem de Transbordo: produtos cadastrados no Transbordo
 * e matérias-primas cadastradas na Industrialização.
 * Mantém TB e IND como opções distintas; remove duplicatas dentro de cada fonte.
 */
export function catalogProdutosGranel(produtosTb, produtosMp) {
  return uniqueProdutosByIdentity(
    [
      ...(produtosTb || []).map((p) => ({ ...p, fonte: "transbordo" })),
      ...(produtosMp || []).map((p) => ({ ...p, fonte: "industrializacao" })),
    ],
    { byFonte: true }
  );
}

/**
 * Catálogo de produtos por destino (Recebimento / Ordem de Transbordo).
 * Industrialização + vasilhame → produto acabado; demais origens/tipos → MP.
 */
export function catalogProdutosByDestino({
  destino,
  tipoOrOrigem,
  produtosTb,
  produtosMp,
  produtosPa,
}) {
  if (destino === "industrializacao") {
    if (!tipoOrOrigem) return [];
    if (tipoOrOrigem === "vasilhame") return produtosPa || [];
    return produtosMp || [];
  }
  if (destino === "convencional") return produtosTb || [];
  return [];
}

/**
 * Catálogo unificado do Recebimento: Transbordo + MP + PA.
 * Um item por código/nome (sem sufixo de fonte). Em colisão, prevalece Ind.
 */
export function catalogProdutosRecebimento({
  produtosTb,
  produtosMp,
  produtosPa,
}) {
  return uniqueProdutosByIdentity(
    [
      ...(produtosTb || []).map((p) => ({ ...p, fonte: "transbordo" })),
      ...(produtosMp || []).map((p) => ({ ...p, fonte: "industrializacao" })),
      ...(produtosPa || []).map((p) => ({ ...p, fonte: "industrializacao" })),
    ],
    { byFonte: false, prefer: preferProdutoRecebimento }
  );
}

function norm(val) {
  return String(val ?? "").trim().toLowerCase();
}

/**
 * Verifica se o registro pertence ao cliente selecionado (por ID ou Nome).
 */
export function matchClienteRecord(clienteId, clienteNome, record) {
  if (!record) return false;
  const cId = record.cliente_id ? String(record.cliente_id).trim() : "";
  const cNome = norm(record.cliente_nome || record.client);
  const targetId = clienteId ? String(clienteId).trim() : "";
  const targetNome = norm(clienteNome);

  if (targetId && cId && targetId === cId) return true;
  if (targetNome && cNome && targetNome === cNome) return true;
  if (!targetId && !targetNome) return true;
  return false;
}

/**
 * Verifica se um registro de estoque/vasilhame/tanka corresponde ao produto de catálogo.
 */
export function matchProdutoRecord(produto, record) {
  if (!produto || !record) return false;
  const pId = produto.id ? String(produto.id).trim() : "";
  const rProdId = record.produto_id ? String(record.produto_id).trim() : "";
  if (pId && rProdId && pId === rProdId) return true;

  const pNome = norm(produto.produto || produto.nome);
  const rNome = norm(record.produto_nome || record.produto || record.product);
  if (pNome && rNome && pNome === rNome) return true;

  const pCod = norm(produto.codigo || produto.code);
  const rCod = norm(record.produto_codigo || record.product_code || record.codigo);
  if (pCod && rCod && pCod === rCod) return true;

  return false;
}

/**
 * Filtra a lista de produtos de um cliente de acordo com o tipo de origem selecionado.
 *
 * Regras:
 * - vasilhame: somente produtos desse cliente que possuem vasilhame (tanque) em estoque no pátio.
 * - embalado (IBC / Bombona / Tambor): somente produtos desse cliente com estoque do tipo embalado.
 * - granel: todos os produtos desse cliente.
 * - tanka: produtos desse cliente com saldo em tanka do Transbordo
 *   (entradas e saídas de OP). Volume e produto da Industrialização não entram.
 */
export function filterProdutosByOrigem({
  produtos = [],
  origemTipo = "",
  clienteId = "",
  clienteNome = "",
  vasilhames = [],
  estoque = [],
  isotanques = [],
  transbordos = [],
  containers = [],
}) {
  if (!origemTipo || origemTipo === "granel") {
    return produtos;
  }

  if (origemTipo === "vasilhame") {
    const vasilhamesTanqueNoPatio = (vasilhames || []).filter((v) => {
      if (!v) return false;
      if (!matchClienteRecord(clienteId, clienteNome, v)) return false;
      const status = v.status || (v.data_saida ? "Expedido" : "No Pátio");
      if (status !== "No Pátio") return false;
      const vol =
        Number(v.volume) ||
        Number(v.peso_liquido) ||
        Number(v.saldo_atual) ||
        0;
      if (vol <= 0) return false;
      if (
        isDestinoEstoqueEmbalado(v.tipo) ||
        isVasilhameLegadoEmbalado(v.tipo)
      ) {
        return false;
      }
      if ((v.tipo || "") === "Tankagem") return false;
      return true;
    });

    const containersNoPatio = (containers || []).filter((c) => {
      if (!c) return false;
      const cClient = norm(c.client);
      const targetNome = norm(clienteNome);
      if (targetNome && cClient && cClient !== targetNome) return false;
      const status = c.status || "No Pátio";
      if (status !== "No Pátio") return false;
      const type = norm(c.type);
      if (type.includes("tank")) return false;
      return true;
    });

    return produtos.filter((p) => {
      const hasVasilhame = vasilhamesTanqueNoPatio.some((v) =>
        matchProdutoRecord(p, v)
      );
      if (hasVasilhame) return true;
      const hasContainer = containersNoPatio.some((c) =>
        matchProdutoRecord(p, c)
      );
      return hasContainer;
    });
  }

  if (origemTipo === "embalado") {
    // Mesma regra do módulo Transbordo: entrada embalada com saldo no pátio > 0.
    // saldo_atual/quantidade sozinhos incluem itens já transbordados sem saldo real.
    const estoqueEmbaladoComSaldo = (estoque || []).filter((e) => {
      if (!e) return false;
      if (!matchClienteRecord(clienteId, clienteNome, e)) return false;
      const isEmb =
        resolveTipoRecebimentoEstoque(e) === "embalado" ||
        isEstoqueEmbalado(e);
      if (!isEmb) return false;
      const locais = computeEstoqueQuantidadesPorLocal(e, {
        transbordos,
        vasilhames,
        saldo: e.saldo_atual,
      });
      return (Number(locais?.patio) || 0) > 0;
    });

    return produtos.filter((p) =>
      estoqueEmbaladoComSaldo.some((e) => matchProdutoRecord(p, e))
    );
  }

  if (origemTipo === "tanka") {
    const tankasComSaldo = (isotanques || [])
      .map((iso) => {
        if (!iso) return null;
        const tankaCodigo = iso.tanka || iso.codigo_itku || "";
        const volume = computeTankaSaldo({
          isotanqueId: iso.id,
          tankaCodigo,
          transbordos,
        });
        if (!(volume > 0)) return null;

        const latest = [...(transbordos || [])]
          .filter((t) =>
            (t.destinos || []).some(
              (d) =>
                d.tipo_embalagem === "Tankagem" &&
                matchesTanka(d, iso.id, tankaCodigo)
            )
          )
          .sort(
            (a, b) =>
              new Date(b.created_at || b.created_date || b.data || 0) -
              new Date(a.created_at || a.created_date || a.data || 0)
          )[0];

        return {
          produto_id: iso.produto_id || latest?.produto_id || null,
          produto_nome: iso.produto_nome || latest?.produto_nome || "",
          produto_codigo: iso.produto_codigo || latest?.produto_codigo || "",
          produto: iso.produto_nome || latest?.produto_nome || "",
          cliente_id: iso.cliente_id || latest?.cliente_id || null,
          cliente_nome: iso.cliente_nome || latest?.cliente_nome || "",
        };
      })
      .filter(
        (t) => t && matchClienteRecord(clienteId, clienteNome, t)
      );

    return produtos.filter((p) => {
      if (isProdutoIndustrializacao(p)) return false;
      return tankasComSaldo.some(
        (t) =>
          matchProdutoRecord(p, t) ||
          matchesProdutoOperacionalTanka(t, {
            produtoId: p.id,
            produtoNome: p.produto || p.nome,
            produtoCodigo: p.codigo,
            clienteId,
            clienteNome,
          })
      );
    });
  }

  return produtos;
}
