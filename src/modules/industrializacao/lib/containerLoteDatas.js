import { base44 } from '@industrializacao/api/base44Client';
import { toDateInputValue } from '@/i18n/formatters';
import { productionOfContainer } from '@industrializacao/lib/fractionalSupply';
import { resolveValidityDays } from '@industrializacao/lib/recipeRevisions';
import { resolveQualityValidityDays } from '@industrializacao/lib/qualityValidity';
import { groupQualityTestRows } from '@industrializacao/lib/qualitySpecComposition';
import { calcValidityDate } from '@industrializacao/lib/labelprint';
import { containerLabelDateOverride } from '@industrializacao/lib/containerLabelDateOverride';

/**
 * Dias de validade do container: Cadastro CQ → receita (lista) → receita remota.
 * `tests` evita consultar o CQ a cada container quando o chamador já o carregou.
 */
export async function resolveValidityDaysForContainer(
  container,
  production,
  recipes,
  { tests = null } = {}
) {
  const cqProduct = container?.product || production?.product;
  const cqClient = container?.client || production?.client;
  try {
    const list = groupQualityTestRows(
      tests || (await base44.entities.QualityTest.list('-updated_date', 2000)),
    );
    const fromCq = resolveQualityValidityDays(list || [], cqProduct, cqClient);
    if (fromCq != null) return fromCq;
  } catch { /* Cadastro CQ indisponível: usa a receita como fallback */ }

  let validityDays = resolveValidityDays(recipes || [], container, production);

  if (validityDays == null && production?.recipe_id) {
    try {
      const remote = await base44.entities.Recipe.get(production.recipe_id);
      const n = Number(remote?.validity_days);
      if (Number.isFinite(n) && n > 0) validityDays = n;
    } catch { /* ignore */ }
  }
  if (validityDays == null) {
    const productName = container?.product || production?.product;
    if (productName) {
      try {
        const remoteList = await base44.entities.Recipe.filter(
          { product_name: productName },
          '-revision_number',
          20,
        );
        validityDays = resolveValidityDays(remoteList || [], container, production);
      } catch { /* ignore */ }
    }
  }
  return validityDays;
}

/** Fabricação do container: correção da etiqueta, fim da produção ou criação do vasilhame. */
export function resolveContainerFabricacao(container, production) {
  const override = containerLabelDateOverride(container);
  if (override?.manufactureDate) return override.manufactureDate;
  return production?.end_time || container?.created_date || null;
}

function containerIdentityFields(container) {
  const placa = String(container?.placa || container?.container_number || '').trim();
  const barril = String(container?.barril || container?.barril_number || '').trim();
  return {
    placa,
    barril,
    container_number: placa,
    barril_number: barril,
    lote: String(container?.lot || container?.lote || '').trim(),
    lacres: String(container?.seals || container?.lacres || '').trim(),
  };
}

/** Busca só os containers pedidos — evita listar o pátio inteiro. */
async function fetchContainersByIds(containerIds = []) {
  const ids = [...new Set((containerIds || []).filter(Boolean).map(String))];
  if (ids.length === 0) return [];
  const api = base44.entities.Container;
  if (typeof api?.getByIds === 'function') {
    const rows = (await api.getByIds(ids).catch(() => [])) || [];
    const found = new Set(rows.filter((row) => row?.id).map((row) => String(row.id)));
    const missing = ids.filter((id) => !found.has(id));
    if (missing.length === 0) return rows.filter((row) => row?.id);
    const extra = await Promise.all(
      missing.map((id) => api.get(id).catch(() => null))
    );
    return [...rows.filter((row) => row?.id), ...extra.filter(Boolean)];
  }
  const rows = await Promise.all(
    ids.map((id) => api.get(id).catch(() => null))
  );
  return rows.filter(Boolean);
}

/**
 * Identidade viva do container (placa/barril/lote/lacres), sem esperar
 * produção, receita ou CQ. O checklist usa isso para o nº do tanque.
 * @returns {Promise<Map<string, object>>}
 */
export async function loadContainerIdentityMap(containerIds = []) {
  const result = new Map();
  const selected = await fetchContainersByIds(containerIds);
  for (const container of selected) {
    result.set(String(container.id), {
      ...containerIdentityFields(container),
      data_fabricacao: null,
      data_validade: null,
    });
  }
  return result;
}

/**
 * Carrega containers, produções, receitas e CQ e devolve
 * `Map<containerId, { lote, lacres, placa, barril, data_fabricacao, data_validade }>`.
 */
export async function loadContainerLoteDatasMap(containerIds = []) {
  const wanted = new Set((containerIds || []).filter(Boolean).map(String));
  const result = new Map();
  if (wanted.size === 0) return result;

  // Cada consulta é independente: falha em produção/receita/CQ não pode esconder
  // lote, lacres e identidade do container.
  const [selected, productions, recipes, tests] = await Promise.all([
    fetchContainersByIds([...wanted]),
    base44.entities.Production.list('-created_date', 500).catch(() => []),
    import('@industrializacao/hooks/useRecipes')
      .then(({ listRecipesGrouped }) => listRecipesGrouped('-updated_date', 2000))
      .catch(() => []),
    base44.entities.QualityTest.list('-updated_date', 2000)
      .then((rows) => groupQualityTestRows(rows || []))
      .catch(() => null),
  ]);

  const datas = await Promise.all(
    selected.map((container) =>
      resolveContainerLoteDatas(container, { productions, recipes, tests }).catch(
        () => ({
          lote: String(container?.lot || '').trim(),
          lacres: String(container?.seals || '').trim(),
          data_fabricacao: null,
          data_validade: null,
        })
      )
    )
  );
  selected.forEach((container, i) => {
    result.set(String(container.id), {
      ...containerIdentityFields(container),
      ...datas[i],
    });
  });
  return result;
}

/**
 * Lote, lacres, fabricação e validade (YYYY-MM-DD) do container da Industrialização,
 * com as mesmas regras da etiqueta da tela de Vasilhames.
 */
export async function resolveContainerLoteDatas(
  container,
  { productions = [], recipes = [], tests = null } = {}
) {
  const production = productionOfContainer(container, productions || []);
  const dateOverride = containerLabelDateOverride(container);
  if (dateOverride) {
    return {
      lote: String(container?.lot || '').trim(),
      lacres: String(container?.seals || '').trim(),
      data_fabricacao: dateOverride.manufactureDate,
      data_validade: dateOverride.expiryDate,
    };
  }
  const fabricacao = resolveContainerFabricacao(container, production);
  const validityDays = await resolveValidityDaysForContainer(
    container,
    production,
    recipes,
    { tests }
  );
  return {
    lote: String(container?.lot || '').trim(),
    lacres: String(container?.seals || '').trim(),
    data_fabricacao: toDateInputValue(fabricacao) || null,
    data_validade: toDateInputValue(calcValidityDate(fabricacao, validityDays)) || null,
  };
}
