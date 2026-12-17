/**
 * Nome comercial do vasilhame após transbordo convencional.
 *
 * SCAVTREAT DF 18111 (código 33241829766) entra no transbordo com o nome de
 * origem. No tanque registrado em Vasilhames, e na boleta desse tanque, o nome
 * passa a ser SCAVTREAT DF 18112. O código permanece o mesmo.
 *
 * A regra vale só para esse produto e só quando o tanque veio de transbordo.
 * Transbordo, estoque, validação e demais telas continuam com o nome de origem.
 */

export const PRODUTO_SCAVTREAT_DF_18111_CODIGO = "33241829766";
export const PRODUTO_SCAVTREAT_DF_18111_NOME = "SCAVTREAT DF 18111";
export const PRODUTO_SCAVTREAT_DF_18112_NOME = "SCAVTREAT DF 18112";

function normKey(value) {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

function normCodigo(code) {
  const digits = String(code ?? "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.replace(/^0+/, "") || "0";
}

/** Remove o código do início do nome, se o cadastro tiver gravado os dois juntos. */
function nomeSemCodigo(nome, codigo) {
  let key = normKey(nome);
  const codeKey = normKey(codigo);
  const digits = normCodigo(codigo);
  if (codeKey && key.startsWith(codeKey)) {
    key = key.slice(codeKey.length).replace(/^[\s\-–—:]+/, "");
  } else if (digits && key.startsWith(digits)) {
    key = key.slice(digits.length).replace(/^[\s\-–—:]+/, "");
  }
  return key.trim();
}

function nomeEhOrigem(nomeKey) {
  return nomeKey === normKey(PRODUTO_SCAVTREAT_DF_18111_NOME);
}

function nomeEhVasilhame(nomeKey) {
  return nomeKey === normKey(PRODUTO_SCAVTREAT_DF_18112_NOME);
}

/**
 * True quando o produto é o SCAVTREAT DF 18111 (ou já o nome de vasilhame 18112).
 * Exige o código informado pelo usuário. Nome sozinho não dispara a regra,
 * para não atingir outro item com descrição parecida.
 */
export function isProdutoScavtreatTransbordo(produto) {
  if (!produto) return false;
  const codigo = normCodigo(produto.produto_codigo || produto.codigo);
  if (codigo !== PRODUTO_SCAVTREAT_DF_18111_CODIGO) return false;

  const nomeKey = nomeSemCodigo(
    produto.produto_nome || produto.produto || produto.nome,
    produto.produto_codigo || produto.codigo
  );
  if (!nomeKey) return true;
  return nomeEhOrigem(nomeKey) || nomeEhVasilhame(nomeKey);
}

/**
 * Nome que o vasilhame deve exibir e gravar. Demais produtos voltam inalterados.
 */
export function resolveNomeProdutoVasilhame(produto) {
  const current = String(
    produto?.produto_nome || produto?.produto || produto?.nome || ""
  ).trim();
  if (!isProdutoScavtreatTransbordo(produto)) return current;

  const nomeKey = nomeSemCodigo(
    current,
    produto?.produto_codigo || produto?.codigo
  );
  if (nomeEhVasilhame(nomeKey)) return current || PRODUTO_SCAVTREAT_DF_18112_NOME;
  return PRODUTO_SCAVTREAT_DF_18112_NOME;
}

function isModuloIndustrializacao(row) {
  return (
    String(row?.origem_modulo || "")
      .trim()
      .toUpperCase() === "INDUSTRIALIZACAO"
  );
}

/**
 * Tanque do módulo convencional cujo conteúdo veio de transbordo
 * (cadastro direto, complemento ou composição com OP T…).
 */
export function vasilhameVeioDeTransbordoConvencional(vasilhame) {
  if (!vasilhame || isModuloIndustrializacao(vasilhame)) return false;

  const origem = String(
    vasilhame.origem || vasilhame.tipo_origem_cadastro || ""
  )
    .trim()
    .toLowerCase();
  if (origem === "transbordo") return true;
  if (vasilhame.transbordo_id) return true;

  const op = String(vasilhame.numero_op || vasilhame.codigo || "")
    .trim()
    .toUpperCase();
  if (/^T\d/.test(op)) return true;

  const composicao = Array.isArray(vasilhame.composicao)
    ? vasilhame.composicao
    : [];
  return composicao.some((item) =>
    /^T\d/i.test(String(item?.transbordo_codigo || "").trim())
  );
}

/**
 * Cópia do vasilhame com o nome comercial da tela, quando a regra se aplica.
 * Não altera o registro se o nome já é o de vasilhame.
 */
export function withNomeProdutoVasilhame(vasilhame) {
  if (!vasilhame || !vasilhameVeioDeTransbordoConvencional(vasilhame)) {
    return vasilhame;
  }
  const nome = resolveNomeProdutoVasilhame(vasilhame);
  const atual = String(vasilhame.produto_nome || "").trim();
  if (!nome || nome === atual) return vasilhame;
  return { ...vasilhame, produto_nome: nome };
}

/** Nome a gravar no vasilhame ao materializar um transbordo convencional. */
export function nomeProdutoRegistroTransbordo(data) {
  const origemModulo = String(data?.origem_modulo || "TRANSBORDO")
    .trim()
    .toUpperCase();
  const atual = String(data?.produto_nome || "").trim();
  if (origemModulo === "INDUSTRIALIZACAO") return atual;
  return resolveNomeProdutoVasilhame(data) || atual;
}

/**
 * Grava o nome comercial nos tanques de transbordo que ainda estão com 18111.
 * Atualiza só `produto_nome`, sem mexer em filtração, estoque ou transbordo.
 */
export async function healNomesProdutoVasilhameTransbordo(
  vasilhames,
  entitiesApi,
  { concurrency = 3 } = {}
) {
  const list = Array.isArray(vasilhames) ? vasilhames : [];
  const pending = [];
  const next = list.map((row) => {
    const mapped = withNomeProdutoVasilhame(row);
    if (mapped !== row && row?.id) pending.push(mapped);
    return mapped;
  });

  if (!entitiesApi?.vasilhames?.update || pending.length === 0) {
    return { changed: false, vasilhames: next };
  }

  let wrote = false;
  const size = Math.max(1, Number(concurrency) || 3);
  for (let i = 0; i < pending.length; i += size) {
    const chunk = pending.slice(i, i + size);
    await Promise.all(
      chunk.map(async (row) => {
        try {
          await entitiesApi.vasilhames.update(row.id, {
            produto_nome: row.produto_nome,
          });
          wrote = true;
        } catch (err) {
          console.error(
            "[Transbordo] Falha ao gravar o nome comercial do vasilhame:",
            err
          );
        }
      })
    );
  }

  return { changed: wrote, vasilhames: next };
}
