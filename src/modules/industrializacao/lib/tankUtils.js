/**
 * ChemCtrl - Tanka stock management
 *
 * Remove volumes/massas de uma tanka quando ela recebe
 * um vasilhame do tipo Tankagem ou é esvaziada.
 */

import { createSupabaseEntities } from '@industrializacao/api/supabaseClient';
import { normProdutoKey } from '@transbordo/lib/cadastroProdutosCentral';

const entities = createSupabaseEntities();

const parseArr = (v) => {
  if (!v) return [];
  if (Array.isArray(v)) return v;
  try {
    const parsed = typeof v === 'string' ? JSON.parse(v) : v;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const normTankName = (value) =>
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();

function sameProduct(a, b) {
  const left = normProdutoKey(a);
  const right = normProdutoKey(b);
  if (!left || !right) return false;
  return left === right;
}

function entryMatchesTank(te, tankKey) {
  return normTankName(te?.tank_name) === tankKey;
}

function hasPositiveTankVolume(entries) {
  return (entries || []).some(
    (te) => (Number(te.volume) || 0) > 0 || (Number(te.mass) || 0) > 0
  );
}

/**
 * Zera entradas de tanque no estoque de matéria-prima.
 *
 * @param {string} tankaName
 * @param {{
 *   excludeStockIds?: Array<string|number>,
 *   keepProduct?: string,
 * }} [options]
 *   keepProduct: se informado, só zera produtos diferentes (sobrescrita).
 *   Sem keepProduct: zera tudo da tanka (esvaziamento / envase PA).
 */
export async function zeroOutTankaStock(tankaName, options = {}) {
  if (!tankaName) return;

  const tankKey = normTankName(tankaName);
  if (!tankKey) return;

  const exclude = new Set(
    (options.excludeStockIds || []).map((id) => String(id)).filter(Boolean)
  );
  const keepProduct = String(options.keepProduct || '').trim();
  // Sem corte por data: a MP mais antiga também pode estar nesta tanka.
  const stockEntries = await entities.RawMaterialStock.list('-created_date', 20000);

  for (const stock of stockEntries || []) {
    if (stock?.id && exclude.has(String(stock.id))) continue;

    // Com keepProduct: não toca no estoque do produto que permanece na tanka.
    if (keepProduct && sameProduct(stock.mp_name, keepProduct)) continue;

    const entries = parseArr(stock.tank_entries);
    let modified = false;

    const updated = entries.map((te) => {
      if (
        entryMatchesTank(te, tankKey) &&
        (Number(te.volume) > 0 || Number(te.mass) > 0)
      ) {
        modified = true;
        return { ...te, volume: 0, mass: 0 };
      }
      return te;
    });

    const patch = {};
    if (modified) {
      patch.tank_entries = updated;
    }

    // Campos legados de tanka única
    const stockTankKey = normTankName(stock.tank_name);
    if (stock.tank_storage && stockTankKey === tankKey) {
      const vol = Number(stock.tank_volume) || 0;
      if (vol > 0) {
        modified = true;
        patch.tank_volume = 0;
      }
    }

    const finalEntries = modified ? updated : entries;
    const stillHasVolume = hasPositiveTankVolume(finalEntries);
    const legacyVol = Number(patch.tank_volume ?? stock.tank_volume) || 0;
    if (
      modified &&
      !stillHasVolume &&
      legacyVol <= 0 &&
      stock.tank_storage
    ) {
      patch.tank_storage = false;
    }

    if (Object.keys(patch).length > 0) {
      await entities.RawMaterialStock.update(stock.id, patch);
    }
  }
}
