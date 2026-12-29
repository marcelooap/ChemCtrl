import {
  parseArr,
  calcVolumeMetrics,
  mpQtyNeededKg,
} from './fractionalSupply.js';
import {
  effectiveOriginsOfContainer,
  recordBelongsToProduction,
} from './containerOrigins.js';
import {
  resolveProductionEnvaseContainers,
  isTransferDestinationContainer,
} from './productionViewUtils.js';
import { resolveRecipeForContainer } from './recipeRevisions.js';

const VOLUME_EPS = 0.05;
const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;

const toNum = (value) => {
  const n = typeof value === 'number' ? value : parseFloat(value);
  return Number.isFinite(n) ? n : 0;
};

const volumesClose = (a, b, eps = VOLUME_EPS) => Math.abs(toNum(a) - toNum(b)) <= eps;

export function resolveProductionRecipe(production, recipes = []) {
  if (!production) return null;
  return resolveRecipeForContainer(recipes, null, production);
}

/**
 * Volume apontado/pendente a partir das MPs atuais da OP.
 * Mesma regra da abertura e do complemento fracionado.
 */
export function calcProductionVolumeMetricsFromUsed(production, recipe) {
  const volume = toNum(production?.volume);
  const density = toNum(production?.density) || 1;
  const mass = toNum(production?.mass) || volume * density;
  const used = parseArr(production?.raw_materials_used);
  const totalOp = round3(used.reduce((s, u) => s + toNum(u.qty_operational), 0));
  const recipeMps = parseArr(recipe?.raw_materials);
  const totalNeeded = recipeMps.length
    ? round3(recipeMps.reduce((s, rm) => s + mpQtyNeededKg(rm, mass, density), 0))
    : mass;
  return calcVolumeMetrics(volume, totalOp, totalNeeded);
}

export function fractionalMetricsPatch(production, metrics) {
  const nextStatus = metrics.volume_pendente > 0.001 ? 'Pendente' : 'Completa';
  const patch = {};
  if (!volumesClose(production?.volume_apontado, metrics.volume_apontado, 0.001)) {
    patch.volume_apontado = metrics.volume_apontado;
  }
  if (!volumesClose(production?.volume_pendente, metrics.volume_pendente, 0.001)) {
    patch.volume_pendente = metrics.volume_pendente;
  }
  if ((production?.complement_status || '') !== nextStatus) {
    patch.complement_status = nextStatus;
  }
  return patch;
}

function containerHadTransfer(container, transfers) {
  if (!container?.id) return false;
  return (transfers || []).some((tr) =>
    parseArr(tr.origins).some((origin) => {
      if (String(origin?.container_id || '') !== String(container.id)) return false;
      return toNum(origin.volume_used) > 0.001;
    })
  );
}

function originIsIntact(origin) {
  const volume = toNum(origin?.volume);
  if (volume <= 0.001) return false;
  const initial = toNum(origin?.initial_volume);
  if (initial <= 0) return true;
  return Math.abs(volume - initial) <= 0.51;
}

function productionOriginsOf(container, origins, production) {
  return effectiveOriginsOfContainer(origins, container).filter((origin) =>
    recordBelongsToProduction(origin, production)
  );
}

function opShareVolume(container, origins, production) {
  const opOrigins = productionOriginsOf(container, origins, production);
  if (opOrigins.length > 0) {
    return round3(opOrigins.reduce((s, origin) => s + toNum(origin.volume), 0));
  }
  return round3(toNum(container?.volume));
}

function isIntactEnvaseContainer(container, production, origins, transfers) {
  if (!container?.id || !production) return false;
  if (isTransferDestinationContainer(container)) return false;
  if ((container.status || '') === 'Expedido') return false;
  if (toNum(container.volume) <= 0.001) return false;
  if (containerHadTransfer(container, transfers)) return false;

  const opOrigins = productionOriginsOf(container, origins, production);
  if (opOrigins.length === 0) return true;
  return opOrigins.every(originIsIntact);
}

function containerWeightPatch(container, nextVolume, production) {
  const density = toNum(production?.density) || toNum(container?.density) || 1;
  const tare = toNum(container?.tare);
  const net = Math.round(nextVolume * density);
  return {
    volume: round3(nextVolume),
    net_weight: net,
    gross_weight: net + tare,
  };
}

function containerFractionalFlag(container) {
  return container?.is_fractional === true || container?.fracionado === true;
}

function expectedFractionalFlag(production) {
  return toNum(production?.volume_pendente) > 0.001;
}

function packagingRowNeedsUpdate(row, nextShare, production) {
  const otherVolume = round3(Math.max(0, toNum(row.container.volume) - row.previousShare));
  const nextContainerVolume = round3(otherVolume + toNum(nextShare));
  return (
    !volumesClose(row.previousShare, nextShare) ||
    !volumesClose(row.container.volume, nextContainerVolume) ||
    containerFractionalFlag(row.container) !== expectedFractionalFlag(production)
  );
}

/**
 * Embalagens ainda com o envase original desta OP recebem o novo volume apontado.
 * Um único vasilhame fica com o apontado inteiro; vários são reescalados.
 */
export function planFractionalPackagingSync({
  production,
  previousApontado,
  nextApontado,
  containers = [],
  origins = [],
  transfers = [],
  requireCloserToPrevious = false,
}) {
  if (!production || toNum(nextApontado) < 0) return [];

  const intact = resolveProductionEnvaseContainers(containers, origins, production).filter(
    (container) => isIntactEnvaseContainer(container, production, origins, transfers)
  );
  if (intact.length === 0) return [];

  const rows = intact.map((container) => ({
    container,
    previousShare: opShareVolume(container, origins, production),
    origins: productionOriginsOf(container, origins, production),
  }));

  const shareSum = round3(rows.reduce((s, row) => s + row.previousShare, 0));
  if (shareSum <= 0.001) return [];

  const previous = toNum(previousApontado);
  if (requireCloserToPrevious && previous > 0) {
    const distPrev = Math.abs(shareSum - previous);
    const distNext = Math.abs(shareSum - toNum(nextApontado));
    if (distNext + VOLUME_EPS < distPrev) return [];
  }

  if (rows.every((row) => volumesClose(row.previousShare, nextApontado) && rows.length === 1)) {
    const only = rows[0];
    if (
      volumesClose(only.container.volume, nextApontado) &&
      containerFractionalFlag(only.container) === expectedFractionalFlag(production)
    ) {
      return [];
    }
  }

  const planned = [];
  if (rows.length === 1) {
    planned.push({ ...rows[0], nextShare: round3(toNum(nextApontado)) });
  } else {
    let allocated = 0;
    rows.forEach((row, index) => {
      const nextShare =
        index === rows.length - 1
          ? round3(toNum(nextApontado) - allocated)
          : round3(row.previousShare * (toNum(nextApontado) / shareSum));
      allocated = round3(allocated + nextShare);
      planned.push({ ...row, nextShare });
    });
  }

  return planned
    .filter((row) => packagingRowNeedsUpdate(row, row.nextShare, production))
    .map((row) => {
      const otherVolume = round3(Math.max(0, toNum(row.container.volume) - row.previousShare));
      const nextContainerVolume = round3(otherVolume + row.nextShare);
      return {
        container: row.container,
        origins: row.origins,
        previousShare: row.previousShare,
        nextShare: row.nextShare,
        nextContainerVolume,
        containerPatch: {
          ...containerWeightPatch(row.container, nextContainerVolume, production),
          is_fractional: expectedFractionalFlag(production),
        },
      };
    });
}

/** Volume ou tag Fracionado do envase ainda não acompanham o apontado atual. */
export function fractionalPackagingNeedsSync({
  production,
  containers = [],
  origins = [],
  transfers = [],
} = {}) {
  if (!production?.fractional_supply) return false;
  const nextApontado = toNum(production.volume_apontado);
  if (nextApontado < 0) return false;
  return (
    planFractionalPackagingSync({
      production,
      previousApontado: nextApontado,
      nextApontado,
      containers,
      origins,
      transfers,
      requireCloserToPrevious: false,
    }).length > 0
  );
}

async function loadProductionPackaging(entities, production, containers, origins) {
  let containerPool = [...(containers || [])];
  let originPool = [...(origins || [])];

  const known = resolveProductionEnvaseContainers(containerPool, originPool, production);
  if (known.length === 0 && production?.id && entities?.Container?.filter) {
    const fetched = [];
    const byProd = await entities.Container.filter({ production_id: production.id }, '-created_date', 200).catch(() => []);
    if (Array.isArray(byProd)) fetched.push(...byProd);
    if (production.op_number) {
      const byOp = await entities.Container.filter({ op_number: production.op_number }, '-created_date', 200).catch(() => []);
      if (Array.isArray(byOp)) fetched.push(...byOp);
    }
    const seen = new Set(containerPool.map((c) => c.id));
    for (const row of fetched) {
      if (row?.id && !seen.has(row.id)) {
        seen.add(row.id);
        containerPool.push(row);
      }
    }
  }

  const envase = resolveProductionEnvaseContainers(containerPool, originPool, production);
  if (entities?.ContainerOrigin?.filter) {
    const originIds = new Set(originPool.map((o) => o.id).filter(Boolean));
    const extra = await Promise.all(
      envase.slice(0, 50).map((container) =>
        entities.ContainerOrigin.filter({ container_id: container.id }).catch(() => [])
      )
    );
    for (const list of extra) {
      for (const origin of list || []) {
        if (origin?.id && !originIds.has(origin.id)) {
          originIds.add(origin.id);
          originPool.push(origin);
        }
      }
    }
  }

  return { containers: containerPool, origins: originPool };
}

/**
 * Recalcula volume apontado e realinha embalagens/vasilhames após edição de MP.
 * `forcePackaging` aplica o realinhamento mesmo quando o apontado já bate com as MPs.
 */
export async function syncFractionalVolumesAfterMpChange({
  entities,
  production,
  recipe,
  containers = [],
  origins = [],
  transfers = [],
  forcePackaging = false,
}) {
  if (!entities || !production?.id || !production.fractional_supply) {
    return { production, changed: false, containers, origins };
  }
  if (parseArr(production.raw_materials_used).length === 0) {
    return { production, changed: false, containers, origins };
  }

  const metrics = calcProductionVolumeMetricsFromUsed(production, recipe);
  const previousApontado = toNum(production.volume_apontado);
  const metricsPatch = fractionalMetricsPatch(production, metrics);
  const apontadoChanged = Object.prototype.hasOwnProperty.call(metricsPatch, 'volume_apontado');
  const pendingProduction = { ...production, ...metricsPatch };

  const shouldSyncPackaging = forcePackaging || apontadoChanged;
  let nextContainers = containers;
  let nextOrigins = origins;
  let packagingChanged = false;

  if (shouldSyncPackaging) {
    const packaging = await loadProductionPackaging(entities, pendingProduction, containers, origins);
    const plan = planFractionalPackagingSync({
      production: pendingProduction,
      previousApontado,
      nextApontado: metrics.volume_apontado,
      containers: packaging.containers,
      origins: packaging.origins,
      transfers,
      requireCloserToPrevious: !forcePackaging,
    });
    nextContainers = [...packaging.containers];
    nextOrigins = [...packaging.origins];

    for (const row of plan) {
      for (const origin of row.origins) {
        if (!origin?.id || origin._legacy) continue;
        const originPatch = {
          volume: row.nextShare,
          initial_volume: row.nextShare,
        };
        const savedOrigin = await entities.ContainerOrigin.update(origin.id, {
          ...originPatch,
          container_id: row.container.id,
        });
        const idx = nextOrigins.findIndex((item) => item.id === origin.id);
        const merged = { ...origin, ...(savedOrigin || {}), ...originPatch };
        if (idx >= 0) nextOrigins[idx] = merged;
        else nextOrigins.push(merged);
      }

      const savedContainer = await entities.Container.update(row.container.id, row.containerPatch);
      const cIdx = nextContainers.findIndex((item) => item.id === row.container.id);
      const mergedContainer = { ...row.container, ...(savedContainer || {}), ...row.containerPatch };
      if (cIdx >= 0) nextContainers[cIdx] = mergedContainer;
      else nextContainers.push(mergedContainer);
    }
    packagingChanged = plan.length > 0;
  }

  let nextProduction = production;
  if (Object.keys(metricsPatch).length > 0) {
    const saved = await entities.Production.update(production.id, metricsPatch);
    nextProduction = { ...production, ...(saved || {}), ...metricsPatch };
  }

  return {
    production: nextProduction,
    changed: Object.keys(metricsPatch).length > 0 || packagingChanged,
    containers: nextContainers,
    origins: nextOrigins,
    metrics,
  };
}

// Uma execução por origem de dados: a prévia (simulada) nunca substitui a gravação real.
const healInFlight = new WeakMap();

/** Corrige OPs fracionadas com apontado defasado ou vasilhame ainda no saldo anterior. */
export async function healStaleFractionalMpVolumes({
  entities,
  productions = [],
  recipes = [],
  containers = [],
  origins = [],
  transfers = [],
}) {
  if (!entities || !productions.length) return 0;
  if (healInFlight.has(entities)) return healInFlight.get(entities);

  const execucao = (async () => {
    let changed = 0;
    for (const production of productions) {
      if (!production?.fractional_supply) continue;
      if (parseArr(production.raw_materials_used).length === 0) continue;
      const recipe = resolveProductionRecipe(production, recipes);
      const metrics = calcProductionVolumeMetricsFromUsed(production, recipe);
      const apontadoStale = !volumesClose(production.volume_apontado, metrics.volume_apontado);
      const pendingProduction = apontadoStale
        ? { ...production, ...fractionalMetricsPatch(production, metrics) }
        : production;
      const packagingStale = fractionalPackagingNeedsSync({
        production: pendingProduction,
        containers,
        origins,
        transfers,
      });
      if (!apontadoStale && !packagingStale) continue;
      const result = await syncFractionalVolumesAfterMpChange({
        entities,
        production,
        recipe,
        containers,
        origins,
        transfers,
        forcePackaging: true,
      });
      if (result.changed) changed += 1;
    }
    return changed;
  })().finally(() => {
    healInFlight.delete(entities);
  });
  healInFlight.set(entities, execucao);

  return execucao;
}
