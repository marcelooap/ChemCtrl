import {
  matchProdutoCliente,
  normProdutoKey,
} from "@transbordo/lib/cadastroProdutosCentral";

/**
 * Pares MP → PA em que o cadastro de tanka fica no produto acabado
 * (ex.: Ácido Acético Glacial usa as tankas de SISBRAX ACE 75).
 * Complementa o vínculo via receitas da Industrialização.
 */
export const TANKA_MP_PARA_PA = [
  {
    mp: {
      codigos: ["1023021", "01023021"],
      nomes: ["ACIDO ACETICO GLACIAL"],
    },
    pa: {
      codigos: ["1023175", "01023175"],
      nomes: ["SISBRAX ACE 75", "SISBRAX ACE 75 T"],
    },
  },
];

/** Código só numérico: dígitos sem zeros à esquerda; alfanumérico: normProdutoKey. */
export function normCodigoProduto(code) {
  const raw = String(code ?? "").trim();
  if (!raw) return "";
  if (/[a-zA-Z]/.test(raw)) return normProdutoKey(raw);
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  return digits.replace(/^0+/, "") || "0";
}

function sameProdutoCodigo(a, b) {
  const ca = normCodigoProduto(a);
  const cb = normCodigoProduto(b);
  return Boolean(ca && cb && ca === cb);
}

function parseRecipeRawMaterials(recipe) {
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

function contextKey(ctx) {
  const id = String(ctx?.produtoId || "").trim();
  if (id) return `id:${id}`;
  const cod = normCodigoProduto(ctx?.produtoCodigo);
  const nome = normProdutoKey(ctx?.produtoNome);
  if (cod || nome) return `ck:${cod}|${nome}`;
  return "";
}

function pushContexto(map, ctx) {
  const key = contextKey(ctx);
  if (!key || map.has(key)) return;
  map.set(key, {
    produtoId: String(ctx?.produtoId || "").trim(),
    produtoNome: String(ctx?.produtoNome || "").trim(),
    produtoCodigo: String(ctx?.produtoCodigo || "").trim(),
  });
}

function matchesMpItem(mp, { produtoId, produtoNome, produtoCodigo }) {
  const pid = String(produtoId || "").trim();
  const mpId = String(mp?.materia_prima_id || "").trim();
  if (pid && mpId && pid === mpId) return true;
  if (sameProdutoCodigo(produtoCodigo, mp?.mp_code)) return true;
  const nome = normProdutoKey(produtoNome);
  const mpNome = normProdutoKey(mp?.mp_name);
  return Boolean(nome && mpNome && nome === mpNome);
}

function recipeMatchesMp(recipe, ctx) {
  if (!recipe || !ctx) return false;
  const pid = String(ctx.produtoId || "").trim();
  const materiaId = String(recipe.materia_prima_id || "").trim();
  if (pid && materiaId && pid === materiaId) return true;

  // Modelo pós-047: linha física com colunas de MP na própria row.
  if (
    matchesMpItem(
      {
        materia_prima_id: recipe.materia_prima_id,
        mp_code: recipe.mp_code,
        mp_name: recipe.mp_name,
      },
      ctx
    )
  ) {
    return true;
  }

  return parseRecipeRawMaterials(recipe).some((mp) => matchesMpItem(mp, ctx));
}

function paContextFromRecipe(recipe) {
  if (!recipe) return null;
  const produtoId = String(recipe.produto_acabado_id || "").trim();
  const produtoNome = String(recipe.product_name || "").trim();
  const produtoCodigo = String(recipe.code || "").trim();
  if (!produtoId && !produtoNome && !produtoCodigo) return null;
  return { produtoId, produtoNome, produtoCodigo };
}

function ctxMatchesAliasSide(ctx, side) {
  const pidNome = normProdutoKey(ctx?.produtoNome);
  if (
    (side?.nomes || []).some((n) => {
      const alias = normProdutoKey(n);
      return alias && pidNome && alias === pidNome;
    })
  ) {
    return true;
  }
  return (side?.codigos || []).some((c) =>
    sameProdutoCodigo(ctx?.produtoCodigo, c)
  );
}

/**
 * Contextos de produto aceitos no filtro de tanka: o selecionado + PAs
 * equivalentes (receita Industrialização e mapa fixo MP→PA).
 */
export function collectContextosProdutoTanka(
  { produtoId, produtoNome, produtoCodigo } = {},
  recipes = []
) {
  const base = {
    produtoId: String(produtoId || "").trim(),
    produtoNome: String(produtoNome || "").trim(),
    produtoCodigo: String(produtoCodigo || "").trim(),
  };
  const map = new Map();
  pushContexto(map, base);

  for (const recipe of recipes || []) {
    if (!recipeMatchesMp(recipe, base)) continue;
    const pa = paContextFromRecipe(recipe);
    if (pa) pushContexto(map, pa);
  }

  for (const pair of TANKA_MP_PARA_PA) {
    if (!ctxMatchesAliasSide(base, pair.mp)) continue;
    for (const nome of pair.pa?.nomes || []) {
      pushContexto(map, {
        produtoNome: nome,
        produtoCodigo: pair.pa?.codigos?.[0] || "",
      });
    }
    for (const codigo of pair.pa?.codigos || []) {
      pushContexto(map, {
        produtoCodigo: codigo,
        produtoNome: pair.pa?.nomes?.[0] || "",
      });
    }
  }

  return Array.from(map.values());
}

/**
 * Verifica se um registro operacional (tanka, vasilhame, estoque…) refere-se
 * ao produto/cliente selecionados no transbordo.
 */
export function matchesProdutoOperacional(
  row,
  { produtoId, produtoNome, produtoCodigo, clienteId, clienteNome } = {},
  { requireCliente = false } = {}
) {
  if (!row) return false;

  const hasCliente = Boolean(
    String(clienteId || "").trim() || String(clienteNome || "").trim()
  );
  if (hasCliente || requireCliente) {
    if (
      !matchProdutoCliente(row, {
        clienteId,
        clienteNome,
      })
    ) {
      return false;
    }
  }

  const ctxPid = String(produtoId || "").trim();
  const rowPid = String(row.produto_id || "").trim();
  if (ctxPid && rowPid && ctxPid === rowPid) return true;

  const ctxNome = normProdutoKey(produtoNome);
  const rowNome = normProdutoKey(
    row.produto_nome || row.produto || row.product || ""
  );
  if (ctxNome && rowNome && ctxNome === rowNome) return true;

  const ctxCod = normCodigoProduto(produtoCodigo);
  const rowCod = normCodigoProduto(
    row.produto_codigo || row.codigo || row.code || ""
  );
  if (ctxCod && rowCod && ctxCod === rowCod) return true;

  return false;
}

/**
 * Match de tanka para envase/origem: inclui PAs equivalentes quando o
 * produto da ordem é MP da Industrialização (ex.: Ácido Acético → ACE 75).
 */
export function matchesProdutoOperacionalTanka(
  row,
  {
    produtoId,
    produtoNome,
    produtoCodigo,
    clienteId,
    clienteNome,
    recipes = [],
  } = {},
  { requireCliente = false } = {}
) {
  const contextos = collectContextosProdutoTanka(
    { produtoId, produtoNome, produtoCodigo },
    recipes
  );
  return contextos.some((ctx) =>
    matchesProdutoOperacional(
      row,
      {
        ...ctx,
        clienteId,
        clienteNome,
      },
      { requireCliente }
    )
  );
}
