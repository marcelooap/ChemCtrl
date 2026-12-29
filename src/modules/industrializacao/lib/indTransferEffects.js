import { base44 } from "@industrializacao/api/base44Client";
import {
  applyProportionalOriginReduction,
  createOriginsFromSlices,
  dominantLotFromOrigins,
  ensureContainerHasOrigin,
  sliceOriginsForWithdrawal,
} from "@industrializacao/lib/containerOrigins";
import { getLatestRecipeForProduct } from "@industrializacao/lib/recipeRevisions";
import {
  allocateTransbordoCodigo,
  allocateExpedicaoCodigo,
} from "@transbordo/lib/allocateBusinessCodes";
import { splitIndFormPayload } from "@shared/services/transbordosMappers";
import { normTankName, zeroOutTankaStock } from "@industrializacao/lib/tankUtils";
import { syncSaidaVolumeDoContainer } from "@transbordo/lib/saidaIndContainer";
import {
  comFatias,
  desfazerCriacaoTransfer,
  scaleSlicesForVolume,
} from "@industrializacao/lib/transferFatias";
import { vasilhamesComDesfazer } from "@industrializacao/lib/vasilhamesCompensacao";
import { comCompensacao } from "@shared/lib/compensacao";
import {
  IND_OPERATIONAL_LIST_LIMIT,
  isTransbordoDestination,
} from "@industrializacao/lib/containerTransferIndex";

export const emptyDest = (type = "Transbordo") => ({
  type,
  placa: "",
  barril: "",
  volume: 0,
  mass: 0,
  packaging_type: "",
  seals: "",
  sling: "",
  gps: "",
  min_test_date: "",
  driver: "",
  tare: 0,
  net_weight: 0,
  gross_weight: 0,
});

export const emptyOrigin = () => ({
  container_id: "",
  container_number: "",
  barril_number: "",
  lot: "",
  volume_used: 0,
  remaining_stock: 0,
});

export const parseArr = (v) =>
  Array.isArray(v)
    ? v
    : typeof v === "string"
      ? (() => {
          try {
            return JSON.parse(v);
          } catch {
            return [];
          }
        })()
      : [];

const normKey = (v) => (v == null ? "" : String(v)).trim().toLowerCase();

/** Find an open patio row for the same physical tank (placa + barril + product). */
export const findExistingPatioContainer = (
  list,
  { placa, barril, product, excludeIds = [] }
) => {
  const cn = normKey(placa);
  if (!cn) return null;
  const bn = normKey(barril);
  const excluded = new Set((excludeIds || []).filter(Boolean));
  return (
    (list || []).find(
      (c) =>
        c.status === "No Pátio" &&
        !excluded.has(c.id) &&
        normKey(c.container_number) === cn &&
        normKey(c.barril_number) === bn &&
        (c.product || "") === (product || "")
    ) || null
  );
};

/**
 * Aplica baixa de origem e, para destinos tipo Transbordo, cria/merge no pátio.
 * Destinos tipo Expedição apenas debitam a origem (sem container de destino).
 */
export async function applyTransferEffects({
  workingOrigins,
  dests,
  transferNumber,
  formData,
  recipes = [],
  productDensity = 0,
  operatorName = "",
  entities = base44.entities,
}) {
  const originSlicesByContainer = {};
  const density =
    parseFloat(getLatestRecipeForProduct(recipes, formData.product)?.density) ||
    productDensity ||
    0;

  /** Tankas esvaziadas neste transfer — limpar estoque MP residual depois. */
  const emptiedTankNames = new Set();

  for (const o of workingOrigins) {
    if (!o.container_id) continue;
    const c = await entities.Container.get(o.container_id);
    if (!c) {
      throw new Error(
        `Vasilhame de origem ${o.container_number || ""} não encontrado.`
      );
    }

    const physical = parseFloat(c.volume) || 0;
    const withdrawn = parseFloat(o.volume_used) || 0;
    let newVolume = Math.max(0, physical - withdrawn);
    if (newVolume <= 0.51 || withdrawn >= physical - 0.51) {
      newVolume = 0;
    }

    const updates = { volume: newVolume };
    if (newVolume <= 0.001) {
      updates.status = "Expedido";
      updates.departure_date = new Date().toISOString().split("T")[0];
      updates.is_fractional = false;
      updates.net_weight = 0;
      updates.gross_weight = Math.round(parseFloat(c.tare) || 0);
    } else if (withdrawn > 0) {
      updates.is_fractional = true;
    }

    await ensureContainerHasOrigin(entities, c, operatorName);
    const ensured = await entities.ContainerOrigin.filter({
      container_id: o.container_id,
    });
    originSlicesByContainer[o.container_id] = sliceOriginsForWithdrawal(
      ensured,
      withdrawn
    );

    let remainingOrigins = ensured;
    if (withdrawn > 0) {
      remainingOrigins = await applyProportionalOriginReduction(
        entities,
        ensured,
        o.container_id,
        withdrawn
      );
    }

    if (newVolume > 0.001) {
      if (density > 0) {
        const tare = parseFloat(c.tare) || 0;
        updates.net_weight = Math.round(newVolume * density);
        updates.gross_weight = Math.round(newVolume * density + tare);
      }
      const dominantLot = dominantLotFromOrigins(remainingOrigins);
      if (dominantLot) updates.lot = dominantLot;
    } else {
      const leftover = (remainingOrigins || []).filter(
        (x) => !x._legacy && (parseFloat(x.volume) || 0) > 0.0005
      );
      for (const row of leftover) {
        await entities.ContainerOrigin.delete(row.id);
      }
    }

    await entities.Container.update(o.container_id, updates);

    if (
      newVolume <= 0.001 &&
      String(c.type || "")
        .toLowerCase()
        .includes("tank") &&
      c.container_number
    ) {
      emptiedTankNames.add(String(c.container_number).trim());
    }
  }

  const allContainersList = await entities.Container.list(
    "-created_date",
    IND_OPERATIONAL_LIST_LIMIT
  );

  // Tanka sem volume no pátio → zera estoque MP residual (não volta glacial etc.).
  for (const tankName of emptiedTankNames) {
    const tankKey = normTankName(tankName);
    const stillOccupied = allContainersList.some(
      (row) =>
        String(row.status || "")
          .trim()
          .toUpperCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "") === "NO PATIO" &&
        String(row.type || "")
          .toLowerCase()
          .includes("tank") &&
        normTankName(row.container_number) === tankKey &&
        (Number(row.volume) || 0) > 0.001
    );
    if (stillOccupied) continue;
    try {
      await zeroOutTankaStock(tankName);
    } catch (stockError) {
      console.warn(
        "[indTransfer] zeroOutTankaStock ao esvaziar:",
        stockError?.message || stockError
      );
    }
  }
  let maxRegId = 0;
  allContainersList.forEach((c) => {
    if (c.registration_id != null && c.registration_id > maxRegId) {
      maxRegId = c.registration_id;
    }
  });
  const firstOriginContainer = workingOrigins[0]?.container_id
    ? allContainersList.find(
        (ct) => ct.id === workingOrigins[0].container_id
      ) || null
    : null;
  const originProductionId = firstOriginContainer?.production_id || "";

  const mergedDestSlices = [];
  for (const o of workingOrigins) {
    const slices = originSlicesByContainer[o.container_id] || [];
    for (const s of slices) mergedDestSlices.push({ ...s });
  }
  const mergedByKey = new Map();
  for (const s of mergedDestSlices) {
    const key = `${s.production_id || ""}|${s.op_number || ""}|${s.lot || ""}`;
    const prev = mergedByKey.get(key);
    if (!prev) mergedByKey.set(key, { ...s });
    else {
      prev.volume = (parseFloat(prev.volume) || 0) + (parseFloat(s.volume) || 0);
      prev.initial_volume = prev.volume;
    }
  }
  const destOriginSlices = Array.from(mergedByKey.values());
  const originIds = workingOrigins.map((o) => o.container_id).filter(Boolean);

  for (const d of dests) {
    if (!isTransbordoDestination(d)) continue;

    const destVol = parseFloat(d.volume) || 0;
    const scaledSlices =
      destOriginSlices.length > 0
        ? scaleSlicesForVolume(destOriginSlices, destVol)
        : [
            {
              production_id: originProductionId || null,
              op_number: firstOriginContainer?.op_number || null,
              lot: workingOrigins[0]?.lot || null,
              volume: destVol,
              initial_volume: destVol,
            },
          ];

    const existingPatio = findExistingPatioContainer(allContainersList, {
      placa: d.placa,
      barril: d.barril,
      product: formData.product,
      excludeIds: originIds,
    });

    if (existingPatio?.id) {
      await ensureContainerHasOrigin(
        entities,
        existingPatio,
        operatorName
      );
      const existingOrigins = await entities.ContainerOrigin.filter({
        container_id: existingPatio.id,
      });

      const newVolume = (parseFloat(existingPatio.volume) || 0) + destVol;
      const tare =
        parseFloat(d.tare) > 0
          ? parseFloat(d.tare)
          : parseFloat(existingPatio.tare) || 0;
      const dens =
        density > 0
          ? density
          : parseFloat(
              getLatestRecipeForProduct(recipes, formData.product)?.density
            ) || 0;
      const net_weight =
        dens > 0
          ? Math.round(newVolume * dens)
          : Math.round(
              (parseFloat(existingPatio.net_weight) || 0) + (d.net_weight || 0)
            );
      const gross_weight = net_weight + tare;

      const compositionAfter = [
        ...(existingOrigins || []),
        ...scaledSlices,
      ];
      const dominantLot =
        dominantLotFromOrigins(compositionAfter) ||
        existingPatio.lot ||
        workingOrigins[0]?.lot ||
        "";

      const updates = {
        volume: newVolume,
        tare,
        net_weight,
        gross_weight,
        status: "No Pátio",
        lot: dominantLot,
      };
      if (d.seals) updates.seals = d.seals;
      if (d.sling) updates.sling = d.sling;
      if (d.gps) updates.gps = d.gps;
      if (d.min_test_date) updates.min_test_date = d.min_test_date;
      if (d.packaging_type) updates.type = d.packaging_type;

      const previousVolume = parseFloat(existingPatio.volume) || 0;
      await entities.Container.update(existingPatio.id, updates);
      await createOriginsFromSlices(
        entities,
        existingPatio.id,
        scaledSlices,
        operatorName
      );

      Object.assign(existingPatio, updates);
      try {
        await syncSaidaVolumeDoContainer(existingPatio.id, existingPatio, {
          previousVolume,
        });
      } catch (err) {
        console.error(
          "[Ind] Falha ao alinhar saídas após top-up no transbordo:",
          err
        );
      }
      continue;
    }

    maxRegId += 1;
    const destLot =
      dominantLotFromOrigins(scaledSlices) || workingOrigins[0]?.lot || "";
    const created = await entities.Container.create({
      production_id: originProductionId,
      op_number: transferNumber,
      container_number: d.placa || "",
      barril_number: d.barril || "",
      registration_id: maxRegId,
      product: formData.product,
      client: formData.client || "",
      lot: destLot,
      type: d.packaging_type || "",
      volume: destVol,
      tare: parseFloat(d.tare) || 0,
      net_weight: d.net_weight || 0,
      gross_weight: d.gross_weight || 0,
      seals: d.seals || "",
      sling: d.sling || "",
      gps: d.gps || "",
      min_test_date: d.min_test_date || "",
      operator: operatorName,
      status: "No Pátio",
      is_fractional: false,
    });

    if (created?.id) {
      await createOriginsFromSlices(
        entities,
        created.id,
        scaledSlices,
        operatorName
      );
      allContainersList.push({ ...created, status: "No Pátio" });
    }
  }

  return comFatias(workingOrigins, originSlicesByContainer);
}

/**
 * Cria um Transfer Ind e aplica os efeitos de estoque (mesma regra da tela Transbordo).
 */
export async function createIndTransferFromForm({
  form,
  workingOrigins,
  dests,
  recipes = [],
  productDensity = 0,
  operatorName = "",
}) {
  const split = splitIndFormPayload({ origins: workingOrigins, destinations: dests });
  const isPureExpedicao = split.hasExpedicao && !split.hasTransbordo;
  const transferNumber = isPureExpedicao
    ? await allocateExpedicaoCodigo()
    : await allocateTransbordoCodigo();
  return comCompensacao(async (compensacao) => {
  const created = await base44.entities.Transfer.create({
    origem_modulo: "INDUSTRIALIZACAO",
    date: form.date,
    product: form.product,
    client: form.client || "",
    observations: form.observations || "",
    transfer_number: transferNumber,
    operator: operatorName,
    origins: workingOrigins,
    destinations: dests,
  });

  if (!created?.id) {
    throw new Error("A transferência não foi confirmada pelo banco.");
  }
  compensacao.registrar(`registro ${transferNumber}`, () =>
    desfazerCriacaoTransfer(base44.entities.Transfer, created)
  );

  const origins = await applyTransferEffects({
    entities: vasilhamesComDesfazer(base44.entities, compensacao),
    workingOrigins,
    dests,
    transferNumber,
    formData: form,
    recipes,
    productDensity,
    operatorName,
  });
  await base44.entities.Transfer.update(created.id, {
    _entityTable: created._entityTable,
    origins,
  });

  return { ...created, origins };
  });
}
