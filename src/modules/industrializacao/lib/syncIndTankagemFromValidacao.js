/**
 * Ao validar ordem Ind com destino Tankagem, atualiza os Containers
 * "No Pátio" que a tela Tankagem da Industrialização usa como fonte de volume.
 *
 * Mesmo produto: soma ao volume existente.
 * Produto diferente: substitui o volume (não acumula produto anterior).
 */
import { base44 } from "@industrializacao/api/base44Client";
import { computeIndTankState } from "@transbordo/lib/tankaUnificada";
import {
  parseDensidade,
  roundMass,
  roundVolume,
} from "@transbordo/lib/format";
import { round3 } from "@industrializacao/lib/mpStockForm";
import { zeroOutTankaStock } from "@industrializacao/lib/tankUtils";
import { normProdutoKey } from "@transbordo/lib/cadastroProdutosCentral";

function asObject(value) {
  if (value == null) return null;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return typeof parsed === "object" && parsed != null ? parsed : null;
    } catch {
      return null;
    }
  }
  return typeof value === "object" ? value : null;
}

function normKey(value) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
}

function isTankType(type) {
  return String(type || "")
    .toLowerCase()
    .includes("tank");
}

function isNoPatio(status) {
  const folded = normKey(status)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return folded === "NO PATIO";
}

function sameProduct(a, b) {
  const left = normProdutoKey(a);
  const right = normProdutoKey(b);
  if (!left || !right) return false;
  return left === right;
}

/** Containers de tankagem No Pátio com o mesmo número/nome da tanka. */
export function findPatioTankContainers(list, tankaCodigo) {
  const key = normKey(tankaCodigo);
  if (!key) return [];
  return (list || []).filter(
    (c) =>
      isTankType(c.type) &&
      isNoPatio(c.status) &&
      normKey(c.container_number) === key
  );
}

/**
 * Zera volume de containers No Pátio da tanka com produto diferente.
 * Mantém o histórico, mas evita acumular produto antigo no ocupado.
 */
async function clearDifferentProductPatioVolumes(
  containers,
  tankaCodigo,
  produtoNome
) {
  if (!produtoNome) return containers;
  let next = containers;
  for (const c of findPatioTankContainers(containers, tankaCodigo)) {
    if (!(Number(c.volume) > 0)) continue;
    if (sameProduct(c.product, produtoNome)) continue;
    const tare = Number(c.tare) || 0;
    const updates = {
      volume: 0,
      net_weight: 0,
      gross_weight: tare,
      is_fractional: false,
    };
    await base44.entities.Container.update(c.id, updates);
    next = next.map((row) =>
      row.id === c.id ? { ...row, ...updates } : row
    );
  }
  return next;
}

function nextRegistrationId(containers) {
  return (
    (containers || []).reduce(
      (max, c) => Math.max(max, Number(c.registration_id) || 0),
      0
    ) + 1
  );
}

/**
 * Destinos Tankagem do payload → entradas de tanka para o estoque MP
 * (exibidas na edição do estoque).
 */
export function tankEntriesFromDestinos(transbordoPayload, densidade = 0) {
  const payload = asObject(transbordoPayload) || {};
  const dens =
    parseDensidade(densidade) || parseDensidade(payload.densidade) || 0;
  const byTank = new Map();

  for (const destino of Array.isArray(payload.destinos) ? payload.destinos : []) {
    if (String(destino?.tipo_embalagem || "").trim() !== "Tankagem") continue;
    const tankName = String(
      destino.tanka_codigo || destino.placa || ""
    ).trim();
    const volume = roundVolume(destino.volume_total || destino.volume || 0);
    if (!tankName || !(volume > 0)) continue;
    byTank.set(tankName, roundVolume((byTank.get(tankName) || 0) + volume));
  }

  return Array.from(byTank.entries()).map(([tank_name, volume]) => ({
    tank_name,
    volume,
    mass: dens > 0 ? round3(dens * volume) : 0,
  }));
}

/** Aplica tank_storage + tank_entries nas linhas de MP (1ª linha). */
export function applyTankEntriesToMpRows(rows, transbordoPayload, densidade = 0) {
  const entries = tankEntriesFromDestinos(transbordoPayload, densidade);
  if (!entries.length || !Array.isArray(rows) || rows.length === 0) {
    return rows || [];
  }
  return rows.map((row, index) => {
    if (index !== 0) return row;
    return {
      ...row,
      tank_storage: true,
      tank_entries: entries,
    };
  });
}

function tankEntryVolumeMap(entries) {
  const map = new Map();
  for (const te of Array.isArray(entries) ? entries : []) {
    const name = String(te?.tank_name || "").trim();
    const volume = roundVolume(te?.volume || 0);
    if (!name || !(volume > 0)) continue;
    map.set(name, roundVolume((map.get(name) || 0) + volume));
  }
  return map;
}

async function addVolumeToPatioTank(
  tankaCodigo,
  deltaVol,
  {
    containers,
    dens = 0,
    produtoNome = "",
    clienteNome = "",
    lote = "",
    operatorName = "",
    maxRegIdRef,
  }
) {
  const delta = roundVolume(deltaVol);
  if (!tankaCodigo || !delta) {
    return { containers, updated: 0, created: 0, maxRegId: maxRegIdRef.value };
  }

  let workingContainers = containers;
  if (produtoNome && delta > 0) {
    workingContainers = await clearDifferentProductPatioVolumes(
      workingContainers,
      tankaCodigo,
      produtoNome
    );
    try {
      await zeroOutTankaStock(tankaCodigo, { keepProduct: produtoNome });
    } catch (err) {
      console.warn(
        "[syncIndTankagem] zeroOutTankaStock (addVolume):",
        err?.message || err
      );
    }
  }

  const matches = findPatioTankContainers(workingContainers, tankaCodigo).filter(
    (c) => !produtoNome || !c.product || sameProduct(c.product, produtoNome)
  );
  let existing = matches[0] || null;

  if (existing?.id) {
    let currentVol = Number(existing.volume) || 0;
    try {
      const fresh = await base44.entities.Container.get(existing.id);
      if (fresh) {
        existing = { ...existing, ...fresh };
        currentVol = Number(fresh.volume) || 0;
      }
    } catch {
      /* lista */
    }
    const isSame =
      !produtoNome || !existing.product || sameProduct(existing.product, produtoNome);
    // Mesmo produto: soma. Produto diferente: substitui (só em acréscimo).
    const newVolume = roundVolume(
      Math.max(0, isSame || delta < 0 ? currentVol + delta : delta)
    );
    const tare = Number(existing.tare) || 0;
    const netWeight =
      dens > 0
        ? roundMass(newVolume * dens)
        : roundMass(Number(existing.net_weight) || 0);
    const updates = {
      volume: newVolume,
      net_weight: netWeight,
      gross_weight: roundMass(netWeight + tare),
      status: "No Pátio",
      type: existing.type || "Tankagem",
    };
    if (lote) updates.lot = lote;
    if (produtoNome) updates.product = produtoNome;
    if (clienteNome) updates.client = clienteNome;
    await base44.entities.Container.update(existing.id, updates);
    const nextList = workingContainers.map((c) =>
      c.id === existing.id ? { ...c, ...updates } : c
    );
    return { containers: nextList, updated: 1, created: 0, maxRegId: maxRegIdRef.value };
  }

  if (!(delta > 0)) {
    return { containers: workingContainers, updated: 0, created: 0, maxRegId: maxRegIdRef.value };
  }

  maxRegIdRef.value += 1;
  const newVolume = roundVolume(delta);
  const netWeight = dens > 0 ? roundMass(newVolume * dens) : 0;
  const createdRow = await base44.entities.Container.create({
    container_number: tankaCodigo,
    barril_number: "-",
    registration_id: maxRegIdRef.value,
    product: produtoNome || "",
    client: clienteNome || "",
    lot: lote || "",
    type: "Tankagem",
    volume: newVolume,
    initial_volume: newVolume,
    tare: 0,
    net_weight: netWeight,
    gross_weight: netWeight,
    seals: "-",
    sling: "-",
    gps: "-",
    operator: operatorName || "",
    status: "No Pátio",
    is_fractional: false,
  });
  return {
    containers: createdRow ? [...workingContainers, createdRow] : workingContainers,
    updated: 0,
    created: createdRow ? 1 : 0,
    maxRegId: maxRegIdRef.value,
  };
}

/**
 * Sincroniza Containers Ind a partir das tank_entries do estoque MP.
 * 1) Aplica delta (novo − antigo) desta ficha
 * 2) Se a soma de todos os MP na tanka > volume do container, completa a diferença
 *    (corrige casos em que o volume ficou só no estoque e a Tankagem não somou).
 */
export async function syncIndContainersFromMpTankEntries({
  oldEntries = [],
  newEntries = [],
  allStockEntries = [],
  densidade = 0,
  produtoNome = "",
  clienteNome = "",
  lote = "",
  operatorName = "",
} = {}) {
  const dens = parseDensidade(densidade) || 0;
  const oldMap = tankEntryVolumeMap(oldEntries);
  const newMap = tankEntryVolumeMap(newEntries);
  const tankNames = new Set([...oldMap.keys(), ...newMap.keys()]);

  let containers = await base44.entities.Container.list("-created_date", 1000);
  const maxRegIdRef = { value: nextRegistrationId(containers) - 1 };
  let updated = 0;
  let created = 0;

  const meta = {
    dens,
    produtoNome,
    clienteNome,
    lote,
    operatorName,
    maxRegIdRef,
  };

  for (const tankaCodigo of tankNames) {
    const delta = roundVolume(
      (newMap.get(tankaCodigo) || 0) - (oldMap.get(tankaCodigo) || 0)
    );
    if (!delta) continue;
    const result = await addVolumeToPatioTank(tankaCodigo, delta, {
      ...meta,
      containers,
    });
    containers = result.containers;
    updated += result.updated;
    created += result.created;
  }

  // Top-up: estoque MP do MESMO produto não pode ficar maior que o container.
  const stockByTank = new Map();
  for (const stock of allStockEntries || []) {
    const balance = Number(stock.current_stock);
    if (Number.isFinite(balance) && balance <= 0.001) continue;
    if (!stock?.tank_storage) continue;
    if (produtoNome && !sameProduct(stock.mp_name, produtoNome)) continue;
    const entries = Array.isArray(stock.tank_entries)
      ? stock.tank_entries
      : typeof stock.tank_entries === "string"
        ? (() => {
            try {
              const parsed = JSON.parse(stock.tank_entries);
              return Array.isArray(parsed) ? parsed : [];
            } catch {
              return [];
            }
          })()
        : [];
    for (const te of entries) {
      const name = String(te?.tank_name || "").trim();
      const volume = roundVolume(te?.volume || 0);
      if (!name || !(volume > 0)) continue;
      stockByTank.set(name, roundVolume((stockByTank.get(name) || 0) + volume));
    }
  }

  for (const [tankaCodigo, stockVol] of stockByTank) {
    const containerVol = roundVolume(
      findPatioTankContainers(containers, tankaCodigo)
        .filter(
          (c) =>
            !produtoNome ||
            !c.product ||
            sameProduct(c.product, produtoNome)
        )
        .reduce((sum, c) => sum + (Number(c.volume) || 0), 0)
    );
    const missing = roundVolume(stockVol - containerVol);
    if (!(missing > 0)) continue;
    const result = await addVolumeToPatioTank(tankaCodigo, missing, {
      ...meta,
      containers,
    });
    containers = result.containers;
    updated += result.updated;
    created += result.created;
  }

  return { updated, created };
}

/**
 * Aplica o volume dos destinos Tankagem nos Containers Ind (cria se não houver).
 * Match por `container_number` === tanka_codigo — mesma regra da Tankagem Ind.
 * Mesmo produto: soma. Produto diferente: substitui.
 * Se a tanka só tinha volume no estoque MP do mesmo produto, migra esse saldo.
 *
 * @returns {{ updated: number, created: number }}
 */
export async function applyTankagemDestinosToIndContainers(
  transbordoPayload,
  {
    clienteNome = "",
    produtoNome = "",
    densidade = 0,
    lote = "",
    operatorName = "",
    excludeStockIds = [],
  } = {}
) {
  const payload = asObject(transbordoPayload) || {};
  const destinos = (Array.isArray(payload.destinos) ? payload.destinos : []).filter(
    (d) => String(d?.tipo_embalagem || "").trim() === "Tankagem"
  );
  if (destinos.length === 0) return { updated: 0, created: 0 };

  const dens =
    parseDensidade(densidade) ||
    parseDensidade(payload.densidade) ||
    0;
  const resolvedProduct = produtoNome || payload.produto_nome || "";

  let containers = await base44.entities.Container.list("-created_date", 1000);
  const indStock = await base44.entities.RawMaterialStock.list(
    "-created_date",
    2000
  ).catch(() => []);
  const stockForState = (indStock || []).filter(
    (s) => !excludeStockIds.includes(String(s?.id || ""))
  );

  let updated = 0;
  let created = 0;
  let maxRegId = nextRegistrationId(containers) - 1;

  for (const destino of destinos) {
    const tankaCodigo = String(
      destino.tanka_codigo || destino.placa || ""
    ).trim();
    const destVol = roundVolume(destino.volume_total || destino.volume || 0);
    if (!tankaCodigo || !(destVol > 0)) continue;

    const destLote = String(
      destino.lote || lote || payload.lote || ""
    ).trim();

    if (resolvedProduct) {
      containers = await clearDifferentProductPatioVolumes(
        containers,
        tankaCodigo,
        resolvedProduct
      );
      // Produto diferente (ex.: glacial → ACE 75): zera estoque MP residual
      // do produto anterior para a Tankagem não voltar o saldo antigo.
      try {
        await zeroOutTankaStock(tankaCodigo, {
          excludeStockIds,
          keepProduct: resolvedProduct,
        });
      } catch (err) {
        console.warn(
          "[syncIndTankagem] zeroOutTankaStock (overwrite):",
          err?.message || err
        );
      }
    }

    const matches = findPatioTankContainers(containers, tankaCodigo).filter(
      (c) =>
        !resolvedProduct ||
        !c.product ||
        sameProduct(c.product, resolvedProduct)
    );
    let existing = matches[0] || null;

    // Volume já existente na Ind (container e/ou estoque MP).
    const indState = computeIndTankState(
      [tankaCodigo],
      stockForState,
      containers
    );

    if (existing?.id) {
      // Volume fresco do banco — evita lista stale e sobrescrita.
      let currentVol = Number(existing.volume) || 0;
      try {
        const fresh = await base44.entities.Container.get(existing.id);
        if (fresh) {
          existing = { ...existing, ...fresh };
          currentVol = Number(fresh.volume) || 0;
        }
      } catch {
        /* mantém volume da lista */
      }

      const isSame =
        !resolvedProduct ||
        !existing.product ||
        sameProduct(existing.product, resolvedProduct);
      const newVolume = roundVolume(isSame ? currentVol + destVol : destVol);
      const tare = Number(existing.tare) || 0;
      const netWeight =
        dens > 0
          ? roundMass(newVolume * dens)
          : roundMass(Number(existing.net_weight) || 0);
      const updates = {
        volume: newVolume,
        net_weight: netWeight,
        gross_weight: roundMass(netWeight + tare),
        status: "No Pátio",
        type: existing.type || "Tankagem",
      };
      if (destLote) updates.lot = destLote;
      if (resolvedProduct) updates.product = resolvedProduct;
      if (clienteNome) updates.client = clienteNome;

      await base44.entities.Container.update(existing.id, updates);
      Object.assign(existing, updates);
      const idx = containers.findIndex((c) => c.id === existing.id);
      if (idx >= 0) containers[idx] = { ...containers[idx], ...updates };
      updated += 1;
      continue;
    }

    // Sem container do mesmo produto: migra estoque MP só se for o mesmo produto.
    const priorSameProduct =
      indState.source === "ind_stock" &&
      roundVolume(indState.volume || 0) > 0 &&
      (!resolvedProduct ||
        !indState.produto ||
        sameProduct(indState.produto, resolvedProduct));
    const priorVol = priorSameProduct ? roundVolume(indState.volume || 0) : 0;
    const newVolume = roundVolume(priorVol + destVol);
    const migratedFromStock = priorSameProduct;

    maxRegId += 1;
    const netWeight = dens > 0 ? roundMass(newVolume * dens) : 0;
    const createdRow = await base44.entities.Container.create({
      container_number: tankaCodigo,
      barril_number: "-",
      registration_id: maxRegId,
      product: resolvedProduct || indState.produto || "",
      client:
        clienteNome ||
        payload.cliente_nome ||
        indState.cliente ||
        "",
      lot: destLote || indState.lote || "",
      type: "Tankagem",
      volume: newVolume,
      initial_volume: newVolume,
      tare: 0,
      net_weight: netWeight,
      gross_weight: netWeight,
      seals: "-",
      sling: "-",
      gps: "-",
      operator: operatorName || "",
      status: "No Pátio",
      is_fractional: false,
    });

    if (createdRow) {
      containers = [...containers, createdRow];
      created += 1;
      // Estoque MP legado já migrado para o container — evita residual.
      if (migratedFromStock) {
        try {
          await zeroOutTankaStock(tankaCodigo, { excludeStockIds });
        } catch (err) {
          console.warn(
            "[syncIndTankagem] zeroOutTankaStock:",
            err?.message || err
          );
        }
      }
    }
  }

  return { updated, created };
}
