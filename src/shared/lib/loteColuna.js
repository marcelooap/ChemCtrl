/**
 * Rótulo da coluna Lote nas listas de validação e de pendentes da ordem.
 * Um lote mostra o código. Vários mostram a quantidade ("02 lotes").
 */

const JOIN_SEP = " / ";

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value == null || value === "") return [];
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return [];
    try {
      return asArray(JSON.parse(trimmed));
    } catch {
      return [];
    }
  }
  return [];
}

function addLote(list, value) {
  const raw = String(value ?? "").trim();
  if (!raw || raw === "-" || raw === "—") return;
  const parts = raw.includes(JOIN_SEP) ? raw.split(JOIN_SEP) : [raw];
  for (const part of parts) {
    const name = part.trim();
    if (!name || name === "-" || name === "—") continue;
    if (!list.includes(name)) list.push(name);
  }
}

function retiradoConta(item) {
  const vol = item?.volume_retirado;
  if (vol == null || vol === "") return Boolean(String(item?.lote || "").trim());
  return Number(vol) > 0;
}

/** Nomes de lote da operação, sem repetir, na ordem em que aparecem. */
export function coletarLotesValidacao(record) {
  const list = [];
  if (!record || typeof record !== "object") return list;

  const granel = record.granel_payload || record.entrada_payload || null;
  for (const lote of asArray(granel?.lotes)) {
    addLote(list, lote?.lote ?? lote);
  }

  const payload = record.transbordo_payload || null;
  const origens = [...asArray(payload?.origens), ...asArray(payload?.origins)];
  for (const origem of origens) {
    const retirados = asArray(origem?.lotes_retirados).filter(retiradoConta);
    if (retirados.length > 0) {
      retirados.forEach((item) => addLote(list, item?.lote));
    } else {
      addLote(list, origem?.lote || origem?.lot);
    }
  }

  addLote(list, granel?.lote);
  addLote(list, record.lote);
  return list;
}

/**
 * Texto da coluna Lote.
 * @returns {{ label: string, title: string, names: string[] }}
 */
export function formatLoteColuna(record) {
  const names = coletarLotesValidacao(record);
  if (names.length === 0) return { label: "-", title: "", names };
  if (names.length === 1) return { label: names[0], title: names[0], names };
  const count = String(names.length).padStart(2, "0");
  return {
    label: `${count} lotes`,
    title: names.join(", "),
    names,
  };
}
