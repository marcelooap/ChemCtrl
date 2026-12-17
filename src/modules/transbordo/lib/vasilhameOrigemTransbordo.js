/**
 * Origem vasilhame de transbordo: litros reais da entrada, baixa integral
 * e recuperação do código E### quando a entrada some da listagem.
 */

import {
  parseDensidade,
  roundMass,
  roundVolume,
  massaKgFromLitrosOperacionais,
} from "@transbordo/lib/format";
import { loteToLitros } from "@transbordo/lib/conversao";
import { placaKey } from "@transbordo/lib/vasilhameComposicao";

const TOL_L = 0.51;
const TOL_KG = 1.01;

function normCode(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

function isEntradaCode(value) {
  return /^E[1-9]\d*$/.test(normCode(value));
}

function dateOnly(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  return raw.slice(0, 10);
}

function isLiterUnit(unidade) {
  const um = String(unidade || "")
    .trim()
    .toLowerCase();
  return um === "l" || um === "lt" || um === "litro" || um === "litros";
}

function composicaoSoma(vasilhame, field) {
  return (vasilhame?.composicao || []).reduce(
    (sum, item) => sum + (Number(item?.[field]) || 0),
    0
  );
}

export function origemApontaVasilhame(origem, vasilhame) {
  if (!origem || !vasilhame) return false;
  const tipo = String(origem.tipo_origem || "")
    .trim()
    .toLowerCase();
  if (tipo && tipo !== "vasilhame") return false;
  if (origem.entrada_id && String(origem.entrada_id) === String(vasilhame.id)) {
    return true;
  }
  if (tipo !== "vasilhame") return false;
  const origemPlaca = placaKey(origem.placa || origem.vasilhame_placa, origem.barril);
  const tanquePlaca = placaKey(vasilhame.placa, vasilhame.barril);
  return Boolean(origemPlaca && tanquePlaca && origemPlaca === tanquePlaca);
}

export function retiradasDoVasilhame(vasilhame, transbordos = [], { excludeId } = {}) {
  const hits = [];
  for (const transbordo of transbordos || []) {
    if (!transbordo?.id) continue;
    if (excludeId && String(transbordo.id) === String(excludeId)) continue;
    let volume = 0;
    for (const origem of transbordo.origens || []) {
      if (!origemApontaVasilhame(origem, vasilhame)) continue;
      volume += Number(origem.volume_retirado) || 0;
    }
    volume = roundVolume(volume);
    if (volume > 0) {
      hits.push({
        transbordo,
        volume,
        data: dateOnly(transbordo.data || transbordo.created_at),
      });
    }
  }
  hits.sort((a, b) => String(a.data).localeCompare(String(b.data)));
  return hits;
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value || "").trim()
  );
}

function entradaDoVasilhame(vasilhame, entradas = []) {
  const codes = new Set(
    [vasilhame?.codigo, vasilhame?.numero_op]
      .map(normCode)
      .filter(isEntradaCode)
  );
  const entradaIds = new Set(
    (vasilhame?.composicao || [])
      .map((item) => item?.entrada_id)
      .filter(Boolean)
      .map(String)
  );
  return (
    (entradas || []).find((entrada) => {
      if (!entrada?.id) return false;
      if (entradaIds.has(String(entrada.id))) return true;
      const code = normCode(entrada.id_entrada || entrada.entrada_codigo);
      return code && codes.has(code);
    }) || null
  );
}

function loteDaEntrada(entrada, vasilhame) {
  const lotes = Array.isArray(entrada?.lotes) ? entrada.lotes : [];
  const key = placaKey(vasilhame?.placa, vasilhame?.barril);
  return (
    lotes.find((lote) => placaKey(lote?.placa, lote?.barril) === key) ||
    lotes[0] ||
    null
  );
}

/**
 * Litros declarados no recebimento do tanque.
 * A entrada em L é a fonte: 1.500 L não pode virar 2.100 porque 2.100 é kg.
 */
export function litrosRecebidosDoVasilhame(vasilhame, { entradas = [], estoque = [] } = {}) {
  const entrada = entradaDoVasilhame(vasilhame, entradas);
  const lote = entrada ? loteDaEntrada(entrada, vasilhame) : null;
  if (lote) {
    const litros = loteToLitros({
      ...lote,
      quantidade: lote.quantidade ?? lote.volume ?? entrada.quantidade,
      unidade_medida: lote.unidade_medida || entrada.unidade_medida,
      densidade: lote.densidade || entrada.densidade || vasilhame?.densidade,
    });
    if (litros > 0) return roundVolume(litros);
  }

  const estoqueRow = (estoque || []).find((row) => {
    if (!row) return false;
    if (vasilhame?.id && String(row.vasilhame_id || "") === String(vasilhame.id)) {
      return true;
    }
    const code = normCode(vasilhame?.codigo || vasilhame?.numero_op);
    return code && normCode(row.entrada_codigo || row.grupo_entrada) === code;
  });
  if (estoqueRow) {
    const unidade = estoqueRow.unidade_medida || estoqueRow.lotes?.[0]?.unidade_medida;
    const litros = loteToLitros({
      quantidade: estoqueRow.quantidade ?? estoqueRow.saldo_inicial,
      unidade_medida: unidade,
      densidade: estoqueRow.densidade || vasilhame?.densidade,
      volume: estoqueRow.lotes?.[0]?.volume,
    });
    if (litros > 0 && (isLiterUnit(unidade) || Number(estoqueRow.lotes?.[0]?.volume) > 0)) {
      return roundVolume(litros);
    }
  }

  const stored = roundVolume(vasilhame?.volume || 0);
  const massa = roundMass(vasilhame?.peso_liquido || 0);
  const dens = parseDensidade(vasilhame?.densidade);
  const compL = roundVolume(composicaoSoma(vasilhame, "quantidade_l"));
  const compKg = roundMass(composicaoSoma(vasilhame, "quantidade_kg"));
  const kgGravadoComoLitro = (valor) => {
    const n = roundVolume(valor);
    if (!(n > 0) || !(dens > 0)) return 0;
    const litros = roundVolume(n / dens);
    if (!(litros > 0) || Math.abs(litros - n) <= TOL_L) return 0;
    // O campo de litros recebeu a massa: 2.100 no lugar de 1.500 L.
    if (massa > 0 && Math.abs(n - massa) <= TOL_KG) return litros;
    if (compKg > 0 && Math.abs(n - compKg) <= TOL_KG) return litros;
    return 0;
  };
  const litrosDoKg = kgGravadoComoLitro(compL) || kgGravadoComoLitro(stored);
  if (litrosDoKg > 0) return litrosDoKg;
  if (stored > 0 && massa > 0 && dens > 0 && Math.abs(stored - massa) <= TOL_KG) {
    const litros = roundVolume(massa / dens);
    if (litros > 0 && Math.abs(roundMass(litros * dens) - massa) <= TOL_KG) {
      return litros;
    }
  }
  return stored;
}

export function volumeGravadoComoMassa(volume, massa, dens, litrosReais) {
  const vol = roundVolume(volume);
  const kg = roundMass(massa);
  if (!(vol > 0) || !(litrosReais > 0)) return false;
  if (Math.abs(vol - litrosReais) <= TOL_L) return false;
  if (kg > 0 && Math.abs(vol - kg) <= TOL_KG) return true;
  if (dens > 0 && Math.abs(vol - roundMass(litrosReais * dens)) <= TOL_KG) {
    return true;
  }
  return false;
}

function composicaoComLitros(vasilhame, litros, dens, lote) {
  const base = Array.isArray(vasilhame?.composicao) ? vasilhame.composicao : [];
  const massa = dens > 0 ? massaKgFromLitrosOperacionais(litros, dens) : 0;
  if (base.length === 0) {
    return litros > 0
      ? [
          {
            lote: lote || vasilhame?.lote || "",
            quantidade_l: litros,
            quantidade_kg: massa,
          },
        ]
      : [];
  }
  const atual = roundVolume(composicaoSoma(vasilhame, "quantidade_l"));
  if (!(atual > 0) || Math.abs(atual - litros) <= TOL_L) {
    return base.map((item) => ({
      ...item,
      quantidade_l: roundVolume(item.quantidade_l || 0),
      quantidade_kg:
        dens > 0
          ? massaKgFromLitrosOperacionais(item.quantidade_l || 0, dens, item.quantidade_kg)
          : roundMass(item.quantidade_kg || 0),
    }));
  }
  const fator = litros / atual;
  return base.map((item, index) => {
    const quantidade_l =
      index === base.length - 1
        ? roundVolume(
            litros -
              base
                .slice(0, -1)
                .reduce((sum, prev) => sum + roundVolume((prev.quantidade_l || 0) * fator), 0)
          )
        : roundVolume((item.quantidade_l || 0) * fator);
    return {
      ...item,
      lote: lote && base.length === 1 ? lote : item.lote,
      quantidade_l,
      quantidade_kg:
        dens > 0
          ? massaKgFromLitrosOperacionais(quantidade_l, dens)
          : roundMass(item.quantidade_kg || 0),
    };
  });
}

/**
 * Patch idempotente do tanque de origem.
 * Baixa integral: status Expedido e data de saída = data do transbordo que esgotou o tanque.
 * Volume e peso de auditoria permanecem em litros e kg reais.
 */
export function buildOrigemVasilhameHealPatch(
  vasilhame,
  { entradas = [], estoque = [], transbordos = [], excludeTransbordoId = null } = {}
) {
  if (!vasilhame?.id) return null;
  if ((vasilhame.tipo || "Vasilhame") === "Tankagem") return null;

  const litrosRecebidos = litrosRecebidosDoVasilhame(vasilhame, { entradas, estoque });
  if (!(litrosRecebidos > 0)) return null;

  const dens =
    parseDensidade(vasilhame.densidade) ||
    parseDensidade(entradaDoVasilhame(vasilhame, entradas)?.densidade);
  const massa =
    dens > 0
      ? massaKgFromLitrosOperacionais(litrosRecebidos, dens, vasilhame.peso_liquido)
      : roundMass(vasilhame.peso_liquido || 0);
  const entrada = entradaDoVasilhame(vasilhame, entradas);
  const loteEntrada = entrada ? String(loteDaEntrada(entrada, vasilhame)?.lote || entrada.lote || "").trim() : "";
  const loteManual = (vasilhame.composicao || []).some((item) => item?.lote_manual);
  const lote = !loteManual && loteEntrada ? loteEntrada : vasilhame.lote || loteEntrada || "";

  const storedVol = roundVolume(vasilhame.volume || 0);
  const storedKg = roundMass(vasilhame.peso_liquido || 0);
  const compL = roundVolume(composicaoSoma(vasilhame, "quantidade_l"));
  const kgComoLitro =
    volumeGravadoComoMassa(storedVol, storedKg, dens, litrosRecebidos) ||
    volumeGravadoComoMassa(compL, storedKg || massa, dens, litrosRecebidos);

  const retiradas = retiradasDoVasilhame(vasilhame, transbordos, {
    excludeId: excludeTransbordoId,
  });
  const retirado = roundVolume(retiradas.reduce((sum, item) => sum + item.volume, 0));
  const esgotado = retirado + TOL_L >= litrosRecebidos && retirado > 0;
  const dataSaida = esgotado ? retiradas[retiradas.length - 1]?.data || null : null;
  const restante = Math.max(0, roundVolume(litrosRecebidos - retirado));
  // Baixa integral guarda o conteúdo que saiu. Baixa parcial guarda o saldo.
  const volumeAlvo = esgotado || !(retirado > 0) ? litrosRecebidos : restante;
  const massaAlvo =
    dens > 0
      ? massaKgFromLitrosOperacionais(volumeAlvo, dens, esgotado ? vasilhame.peso_liquido : 0)
      : roundMass(vasilhame.peso_liquido || 0);
  const precisaVolume =
    kgComoLitro ||
    Math.abs(storedVol - volumeAlvo) > TOL_L ||
    (compL > 0 && Math.abs(compL - volumeAlvo) > TOL_L) ||
    (massaAlvo > 0 && Math.abs(storedKg - massaAlvo) > TOL_KG);
  const precisaLote = Boolean(lote && String(vasilhame.lote || "").trim() !== lote);
  const precisaStatus = esgotado
    ? String(vasilhame.status || "") !== "Expedido" ||
      dateOnly(vasilhame.data_saida) !== dateOnly(dataSaida)
    : false;

  if (!precisaVolume && !precisaLote && !precisaStatus) return null;

  const tara = roundMass(vasilhame.tara || 0);
  const composicao = composicaoComLitros(vasilhame, volumeAlvo, dens, lote);
  const patch = {};
  if (precisaVolume || kgComoLitro) {
    patch.volume = volumeAlvo;
    patch.peso_liquido = massaAlvo;
    patch.peso_bruto = roundMass(tara + massaAlvo);
    patch.composicao = composicao;
  }
  if (precisaLote) patch.lote = lote;
  if (esgotado) {
    patch.status = "Expedido";
    patch.data_saida = dataSaida;
  }
  return patch;
}

export async function reconcileOrigemVasilhameTransbordo({
  vasilhames = [],
  transbordos = [],
  entradas = [],
  estoque = [],
  entities,
} = {}) {
  const patches = [];
  const next = (vasilhames || []).map((vasilhame) => {
    const patch = buildOrigemVasilhameHealPatch(vasilhame, {
      entradas,
      estoque,
      transbordos,
    });
    if (!patch) return vasilhame;
    patches.push({ id: vasilhame.id, ...patch });
    return { ...vasilhame, ...patch };
  });
  if (patches.length > 0 && entities?.vasilhames?.bulkUpdate) {
    await entities.vasilhames.bulkUpdate(patches);
  } else if (patches.length > 0 && entities?.vasilhames?.update) {
    for (const patch of patches) {
      const { id, ...changes } = patch;
      await entities.vasilhames.update(id, changes);
    }
  }
  return { changed: patches.length > 0, vasilhames: next, patches };
}

export async function restoreOrigemVasilhamesAfterExclude({
  transbordo,
  transbordos = [],
  vasilhames = [],
  entradas = [],
  estoque = [],
  entities,
} = {}) {
  if (!transbordo?.id || !entities?.vasilhames) return;
  let entradasFonte = entradas;
  let estoqueFonte = estoque;
  if ((!entradasFonte || entradasFonte.length === 0) && entities.entradas?.list) {
    entradasFonte = await entities.entradas.list().catch(() => []);
  }
  if ((!estoqueFonte || estoqueFonte.length === 0) && entities.estoque?.list) {
    estoqueFonte = await entities.estoque.list().catch(() => []);
  }
  const dataOp = dateOnly(transbordo.data);
  for (const origem of transbordo.origens || []) {
    const vasilhame = (vasilhames || []).find((row) =>
      origemApontaVasilhame(origem, row)
    );
    if (!vasilhame) continue;
    const expedidoPorEste =
      String(vasilhame.status || "") === "Expedido" &&
      (!dataOp || dateOnly(vasilhame.data_saida) === dataOp);
    if (!expedidoPorEste) continue;

    const restantes = retiradasDoVasilhame(vasilhame, transbordos, {
      excludeId: transbordo.id,
    });
    const litrosRecebidos = litrosRecebidosDoVasilhame(vasilhame, {
      entradas: entradasFonte,
      estoque: estoqueFonte,
    });
    const retirado = roundVolume(
      restantes.reduce((sum, item) => sum + item.volume, 0)
    );
    const aindaEsgotado =
      litrosRecebidos > 0 && retirado + TOL_L >= litrosRecebidos;
    const dens = parseDensidade(vasilhame.densidade);
    const massa =
      dens > 0
        ? massaKgFromLitrosOperacionais(litrosRecebidos, dens)
        : roundMass(vasilhame.peso_liquido || 0);
    const patch = aindaEsgotado
      ? {
          status: "Expedido",
          data_saida: restantes[restantes.length - 1]?.data || dataOp || null,
          volume: litrosRecebidos,
          peso_liquido: massa,
        }
      : {
          status: "No Pátio",
          data_saida: null,
          volume: litrosRecebidos,
          peso_liquido: massa,
          peso_bruto: roundMass((vasilhame.tara || 0) + massa),
          composicao: composicaoComLitros(
            vasilhame,
            litrosRecebidos,
            dens,
            vasilhame.lote
          ),
        };
    await entities.vasilhames.update(vasilhame.id, patch);
    Object.assign(vasilhame, patch);
  }
}

/**
 * Recoloca na lista a entrada cujo código ficou só no vasilhame (E799)
 * e restaura `id_entrada` quando o estoque perdeu o código.
 */
export async function reconcileEntradasComVasilhames({
  entradas = [],
  vasilhames = [],
  entities,
} = {}) {
  const lista = [...(entradas || [])];
  const byCode = new Map();
  const byId = new Map();
  for (const entrada of lista) {
    if (entrada?.id) byId.set(String(entrada.id), entrada);
    const code = normCode(entrada?.id_entrada || entrada?.entrada_codigo);
    if (isEntradaCode(code) && entrada?.id) byCode.set(code, entrada);
  }

  const alvos = [];
  const vistos = new Set();
  for (const vasilhame of vasilhames || []) {
    const code = normCode(vasilhame?.codigo || vasilhame?.numero_op);
    if (!isEntradaCode(code) || vistos.has(code)) continue;
    vistos.add(code);
    alvos.push({ code, vasilhame });
  }

  let changed = false;
  for (const { code, vasilhame } of alvos) {
    const listada = byCode.get(code);
    if (listada && normCode(listada.id_entrada || listada.entrada_codigo) === code && isUuid(listada.id)) {
      continue;
    }

    let found = listada ? [listada] : [];
    if (found.length === 0) {
      try {
        found = (await entities?.entradas?.filter?.({ id_entrada: code })) || [];
      } catch {
        found = [];
      }
    }

    const entradaId = (vasilhame?.composicao || [])
      .map((item) => item?.entrada_id)
      .find(Boolean);
    if (found.length === 0 && entradaId) {
      const local = byId.get(String(entradaId));
      if (local) found = [local];
      else if (entities?.entradas?.get) {
        const row = await entities.entradas.get(entradaId).catch(() => null);
        if (row?.id || row?.id_entrada) found = [row];
      }
    }

    if (found.length === 0) {
      const placa = placaKey(vasilhame?.placa, vasilhame?.barril);
      const candidatas = lista.filter((entrada) =>
        (entrada?.lotes || []).some(
          (lote) => placa && placaKey(lote?.placa, lote?.barril) === placa
        )
      );
      if (candidatas.length === 1) found = candidatas;
    }

    for (const entrada of found) {
      if (!entrada) continue;
      const atual = normCode(entrada.id_entrada || entrada.entrada_codigo);
      const precisaCodigo = atual !== code;
      const precisaId = !isUuid(entrada.id);
      if ((precisaCodigo || precisaId) && entities?.estoque?.filter && entities?.estoque?.update) {
        try {
          let linhas = [];
          if (isUuid(entrada.id)) {
            linhas = (await entities.estoque.filter({ entrada_id: entrada.id })) || [];
          }
          if (linhas.length === 0 && atual) {
            linhas = (await entities.estoque.filter({ entrada_codigo: atual })) || [];
          }
          if (linhas.length === 0) {
            linhas = (await entities.estoque.filter({ entrada_codigo: code })) || [];
          }
          const novoId = precisaId ? crypto.randomUUID() : entrada.id;
          for (const linha of linhas) {
            if (!linha?.id) continue;
            const patch = { entrada_codigo: code, id_entrada: code };
            if (precisaId) patch.legacy_entrada_id = novoId;
            await entities.estoque.update(linha.id, patch);
          }
          if (linhas.length > 0) {
            entrada.id = novoId;
            entrada.id_entrada = code;
            entrada.entrada_codigo = code;
            entrada.grupo_entrada = code;
            changed = true;
          }
        } catch (err) {
          console.error("[Entrada] Falha ao restaurar código", code, err);
        }
      }
      if (entrada.id && !lista.some((row) => String(row.id) === String(entrada.id))) {
        lista.push(entrada);
        changed = true;
      } else if (entrada.id) {
        const index = lista.findIndex((row) => String(row.id) === String(entrada.id));
        if (index >= 0) lista[index] = { ...lista[index], ...entrada };
      }
      byCode.set(code, entrada);
      if (entrada.id) byId.set(String(entrada.id), entrada);
    }
  }

  return { changed, entradas: lista };
}
