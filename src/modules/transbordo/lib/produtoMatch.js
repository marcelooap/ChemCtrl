import {
  matchProdutoCliente,
  normProdutoKey,
} from "@transbordo/lib/cadastroProdutosCentral";
import {
  containerDisplayVolume,
  isContainerFractional,
  productionOfContainer,
} from "@industrializacao/lib/fractionalSupply";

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

/**
 * Reda Energy: no destino Vasilhame da OT, a MP DOWSIL deve sugerir o tanque
 * fracionado do PA correspondente (cadastrado na Industrialização).
 * DOWSIL 9902 → RO SC F656 (Baixo Teor)
 * DOWSIL 9945 → RO SC F611 (Alto Teor)
 */
export const REDA_DESTINO_FRACIONADO_MP_PARA_PA = [
  {
    mp: {
      codigos: ["017490", "17490"],
      nomes: ["DOWSIL 9902"],
    },
    pa: {
      codigos: ["18068", "018068"],
      nomes: ["RO SC F656 (Baixo Teor)", "RO SC F656"],
    },
  },
  {
    mp: {
      codigos: ["017489", "17489"],
      nomes: ["DOWSIL 9945"],
    },
    pa: {
      codigos: ["018066", "18066"],
      nomes: ["RO SC F611 (Alto Teor)", "RO SC F611"],
    },
  },
];

/** Cliente Reda (cadastro: REDA ENERGY ou variações). */
export function isClienteReda(clienteNome) {
  const nome = normProdutoKey(clienteNome);
  if (!nome) return false;
  return nome === "REDA" || nome === "REDA ENERGY" || nome.startsWith("REDA ");
}

/** Cliente Veolia (cadastro: VEOLIA ou variações). */
export function isClienteVeolia(clienteNome) {
  const nome = normProdutoKey(clienteNome);
  if (!nome) return false;
  return nome === "VEOLIA" || nome.startsWith("VEOLIA ");
}

/**
 * Veolia: PROSOLV HS 8782 DW e PROSOLV HS 8785 são o mesmo produto físico
 * (mesmo código). O saldo de tanka fica no estoque 8785.
 * Na ordem, o operador pode escolher qualquer um dos nomes; o tanque de
 * destino (vasilhame) permanece com o produto selecionado.
 *
 * O código sozinho não distingue os dois nomes — o casamento do grupo é pelo nome.
 */
export const PRODUTOS_TANKA_COMERCIAL_EQUIVALENTE = [
  {
    clienteNomes: ["VEOLIA"],
    estoque: {
      nomes: ["PROSOLV HS 8785", "PROSOLVE HS 8785", "PROSOLV HS8785"],
      codigos: ["5032146"],
    },
    comercial: {
      nomes: [
        "PROSOLV HS 8782 DW",
        "PROSOLVE HS 8782 DW",
        "PROSOLV HS8782DW",
        "PROSOLV HS 8782",
      ],
      codigos: ["5032146"],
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

function ctxMatchesNomeSide(ctx, side) {
  const pidNome = normProdutoKey(ctx?.produtoNome);
  if (!pidNome) return false;
  return (side?.nomes || []).some((n) => {
    const alias = normProdutoKey(n);
    return alias && alias === pidNome;
  });
}

function clientePermiteEquivalenciaComercial(grupo, clienteNome) {
  const informado = String(clienteNome || "").trim();
  if (!informado) return true;
  return (grupo?.clienteNomes || []).some((nome) => {
    const alias = normProdutoKey(nome);
    const atual = normProdutoKey(informado);
    return alias && atual && (atual === alias || atual.startsWith(`${alias} `));
  });
}

function findGrupoComercialEquivalente(ctx, clienteNome) {
  for (const grupo of PRODUTOS_TANKA_COMERCIAL_EQUIVALENTE) {
    if (!clientePermiteEquivalenciaComercial(grupo, clienteNome)) continue;
    if (
      ctxMatchesNomeSide(ctx, grupo.estoque) ||
      ctxMatchesNomeSide(ctx, grupo.comercial)
    ) {
      return grupo;
    }
  }
  return null;
}

/**
 * Nomes e códigos do par comercial (estoque físico + nome de destino).
 * Vazio quando o produto não pertence ao grupo.
 */
export function nomesCodigosProdutoTankaEquivalentes(
  { produtoNome, produtoCodigo, clienteNome } = {}
) {
  const grupo = findGrupoComercialEquivalente(
    { produtoNome, produtoCodigo },
    clienteNome
  );
  if (!grupo) return { nomes: [], codigos: [] };
  const nomes = [];
  const codigos = [];
  for (const side of [grupo.estoque, grupo.comercial]) {
    for (const nome of side?.nomes || []) {
      const label = String(nome || "").trim();
      if (label && !nomes.includes(label)) nomes.push(label);
    }
    for (const codigo of side?.codigos || []) {
      const code = String(codigo || "").trim();
      if (code && !codigos.includes(code)) codigos.push(code);
    }
  }
  return { nomes, codigos };
}

/**
 * Produto usado para sugerir tanque fracionado no destino Vasilhame.
 * Somente Reda + DOWSIL 9902/9945: remapeia para o PA da Industrialização.
 * Demais casos: mantém o produto da ordem.
 */
export function resolveProdutoFracionadoDestino({
  produtoId,
  produtoNome,
  produtoCodigo,
  clienteNome,
} = {}) {
  const base = {
    produtoId: String(produtoId || "").trim(),
    produtoNome: String(produtoNome || "").trim(),
    produtoCodigo: String(produtoCodigo || "").trim(),
    produtoNomes: [],
    produtoCodigos: [],
  };

  if (!isClienteReda(clienteNome)) return base;

  for (const pair of REDA_DESTINO_FRACIONADO_MP_PARA_PA) {
    if (!ctxMatchesAliasSide(base, pair.mp)) continue;
    const nomes = (pair.pa?.nomes || []).map((n) => String(n || "").trim()).filter(Boolean);
    const codigos = (pair.pa?.codigos || [])
      .map((c) => String(c || "").trim())
      .filter(Boolean);
    return {
      produtoId: "",
      produtoNome: nomes[0] || "",
      produtoCodigo: codigos[0] || "",
      produtoNomes: nomes,
      produtoCodigos: codigos,
      remappedFromMp: true,
    };
  }

  return base;
}

/**
 * Containers da Industrialização no formato de vasilhame fracionado
 * para auto-sugestão de destino (placa/barril/tara).
 * Usa a mesma regra da Home (isContainerFractional), não só is_fractional.
 */
export function mapIndContainersAsFracionadoVasilhames(
  containers = [],
  { productions = [], transfers = [] } = {}
) {
  const rows = [];
  for (const c of containers || []) {
    if (!c) continue;
    if ((c.status || "No Pátio") !== "No Pátio") continue;
    const production = productionOfContainer(c, productions);
    const isFracionado =
      c.is_fractional === true ||
      isContainerFractional(c, production, transfers);
    if (!isFracionado) continue;

    const placa = String(c.container_number || c.placa || "").trim();
    const barrilRaw = String(c.barril_number || c.barril || "").trim();
    const barril = barrilRaw === "-" ? "" : barrilRaw;
    if (!placa && !barril) continue;

    const volume = containerDisplayVolume(c, productions);
    rows.push({
      // Sem vínculo em 01_vasilhames — identidade por placa/barril.
      id: null,
      _indContainerId: c.id || null,
      _fromIndustrializacao: true,
      placa,
      barril,
      tara: c.tare ?? c.tara ?? 0,
      lacres: c.seals != null ? String(c.seals) : "",
      eslinga: c.sling != null ? String(c.sling) : "",
      gps: c.gps != null ? String(c.gps) : "",
      menor_teste: c.min_test_date || "",
      observacao: String(c.observations || "").trim(),
      volume: Number(volume) || Number(c.volume) || 0,
      capacidade: c.capacidade ?? null,
      fracionado: true,
      status: "No Pátio",
      produto_id: null,
      produto_nome: String(c.product || c.produto_nome || "").trim(),
      produto_codigo: String(c.produto_codigo || c.code || "").trim(),
      cliente_nome: String(c.client || c.cliente_nome || "").trim(),
      created_at: c.created_date || c.created_at || null,
      created_date: c.created_date || c.created_at || null,
    });
  }
  return rows;
}

/**
 * Une pátio Transbordo + fracionados Ind. Se a mesma placa já existe sem
 * fracionado=true, promove o registro com os dados Ind (volume/produto).
 */
export function mergeVasilhamesComIndFracionados(
  vasilhames = [],
  indFracionados = []
) {
  if (!indFracionados?.length) return vasilhames || [];

  const indByKey = new Map();
  for (const row of indFracionados) {
    const key = `${String(row?.placa || "").trim().toUpperCase()}|${String(
      row?.barril || ""
    )
      .trim()
      .toUpperCase()}`;
    if (!key || key === "|") continue;
    indByKey.set(key, row);
  }

  const usedKeys = new Set();
  const merged = (vasilhames || []).map((v) => {
    const key = `${String(v?.placa || "").trim().toUpperCase()}|${String(
      v?.barril || ""
    )
      .trim()
      .toUpperCase()}`;
    if (!key || key === "|") return v;
    const ind = indByKey.get(key);
    if (!ind) return v;
    usedKeys.add(key);
    if (v?.fracionado === true) {
      return {
        ...v,
        volume: Number(v.volume) > 0 ? v.volume : ind.volume,
        produto_nome: v.produto_nome || ind.produto_nome,
        produto_codigo: v.produto_codigo || ind.produto_codigo,
        _fromIndustrializacao: true,
        _indContainerId: ind._indContainerId,
      };
    }
    return {
      ...v,
      fracionado: true,
      status: v.status || "No Pátio",
      volume: Number(ind.volume) > 0 ? ind.volume : v.volume,
      produto_nome: ind.produto_nome || v.produto_nome,
      produto_codigo: ind.produto_codigo || v.produto_codigo,
      tara: Number(v.tara) > 0 ? v.tara : ind.tara,
      lacres: v.lacres || ind.lacres,
      eslinga: v.eslinga || ind.eslinga,
      gps: v.gps || ind.gps,
      menor_teste: v.menor_teste || ind.menor_teste,
      observacao: v.observacao || ind.observacao,
      _fromIndustrializacao: true,
      _indContainerId: ind._indContainerId,
    };
  });

  for (const [key, row] of indByKey) {
    if (!usedKeys.has(key)) merged.push(row);
  }
  return merged;
}

/**
 * Contextos de produto aceitos no filtro de tanka: o selecionado + PAs
 * equivalentes (receita Industrialização e mapa fixo MP→PA).
 */
export function collectContextosProdutoTanka(
  { produtoId, produtoNome, produtoCodigo, clienteNome } = {},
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

  const equivalentes = nomesCodigosProdutoTankaEquivalentes({
    produtoNome: base.produtoNome,
    produtoCodigo: base.produtoCodigo,
    clienteNome,
  });
  for (const nome of equivalentes.nomes) {
    pushContexto(map, {
      produtoNome: nome,
      produtoCodigo: equivalentes.codigos[0] || base.produtoCodigo,
    });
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
    { produtoId, produtoNome, produtoCodigo, clienteNome },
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
