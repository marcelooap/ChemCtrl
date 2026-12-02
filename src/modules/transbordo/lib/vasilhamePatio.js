import { roundMass, roundVolume } from "@transbordo/lib/format";
import {
  resolveMassaVasilhameParaBaixa,
  resolveVolumeVasilhameParaBaixa,
} from "@transbordo/lib/estoqueSaldo";
import {
  isDestinoEmbalagemUnitaria,
  getQuantidadeEmbalagensFromVasilhame,
  getVolumePorEmbalagemFromVasilhame,
  buildPlacaEmbalagens,
} from "@transbordo/lib/tiposEmbalagem";

function parseDensidade(value) {
  return parseFloat(String(value || "0").replace(",", ".")) || 0;
}

/**
 * Itens de saída convencional vinculados a um vasilhame/tanque.
 */
export function collectConvencionalItemsForVasilhame(saidas = [], vasilhameId) {
  if (!vasilhameId) return [];
  const items = [];
  for (const saida of saidas || []) {
    for (const item of saida.itens || []) {
      if (item?.tipo === "convencional" && item.vasilhame_id === vasilhameId) {
        items.push({ saida, item });
      }
    }
  }
  return items;
}

function sumComposicaoField(composicao, field) {
  return (composicao || []).reduce((s, c) => s + (Number(c?.[field]) || 0), 0);
}

/**
 * Monta patch para devolver o vasilhame/tanque ao pátio com volume e peso restaurados.
 * Ordem: volume atual → snapshot da saída → composição → OP / densidade.
 */
export function buildVasilhameYardRestorePatch(
  vasilhame,
  { linkedItems = [], transbordos = [] } = {}
) {
  if (!vasilhame) return null;

  const tara = Number(vasilhame.tara) || 0;
  const dens = parseDensidade(vasilhame.densidade);
  const currentVol = Number(vasilhame.volume) || 0;
  const currentPeso = Number(vasilhame.peso_liquido) || 0;

  const fromCompL = sumComposicaoField(vasilhame.composicao, "quantidade_l");
  const fromCompKg = sumComposicaoField(vasilhame.composicao, "quantidade_kg");

  let volumeDisponivel = null;
  let volTaken = 0;
  let pesoTaken = 0;
  let qtdEmbTaken = 0;

  for (const row of linkedItems) {
    const item = row?.item || row;
    if (!item) continue;
    volTaken += Number(item.volume_solicitado) || 0;
    pesoTaken +=
      Number(item.peso_liquido) || Number(item.quantidade_solicitada) || 0;
    qtdEmbTaken += Math.max(0, Math.round(Number(item.quantidade_embalagens) || 0));
    if (
      volumeDisponivel == null &&
      item.volume_disponivel != null &&
      Number(item.volume_disponivel) > 0
    ) {
      volumeDisponivel = Number(item.volume_disponivel);
    }
  }

  let newVol = currentVol;
  if (newVol <= 0) {
    if (volumeDisponivel != null && volumeDisponivel > 0) {
      newVol = volumeDisponivel;
    } else if (fromCompL > 0) {
      newVol = fromCompL;
    } else if (volTaken > 0) {
      newVol = currentVol + volTaken;
    } else {
      newVol = resolveVolumeVasilhameParaBaixa(vasilhame, transbordos);
    }
  }

  let newPeso = currentPeso;
  if (newPeso <= 0) {
    if (fromCompKg > 0) {
      newPeso = fromCompKg;
    } else if (dens > 0 && newVol > 0) {
      newPeso = newVol * dens;
    } else if (pesoTaken > 0) {
      newPeso = currentPeso + pesoTaken;
    } else {
      newPeso = resolveMassaVasilhameParaBaixa(vasilhame, transbordos);
    }
  }

  if (newVol <= 0 && newPeso > 0 && dens > 0) {
    newVol = newPeso / dens;
  }
  if (newPeso <= 0 && newVol > 0 && dens > 0) {
    newPeso = newVol * dens;
  }

  newVol = roundVolume(Math.max(0, newVol));
  newPeso = roundMass(Math.max(0, newPeso));

  const patch = {
    status: "No Pátio",
    data_saida: null,
    volume: newVol,
    peso_liquido: newPeso,
    peso_bruto: roundMass(tara + newPeso),
  };

  if (isDestinoEmbalagemUnitaria(vasilhame.tipo)) {
    let qtdNova = getQuantidadeEmbalagensFromVasilhame(vasilhame);
    if (qtdNova <= 0) {
      if (qtdEmbTaken > 0) {
        qtdNova = qtdEmbTaken;
      } else {
        const volPorEmb = getVolumePorEmbalagemFromVasilhame(vasilhame);
        if (volPorEmb > 0 && newVol > 0) {
          qtdNova = Math.max(1, Math.round(newVol / volPorEmb));
        }
      }
    }

    if (qtdNova > 0) {
      const volPorEmb =
        getVolumePorEmbalagemFromVasilhame(vasilhame) ||
        (qtdNova > 0 ? roundVolume(newVol / qtdNova) : 0);
      patch.placa = buildPlacaEmbalagens(qtdNova, vasilhame.tipo);
      patch.composicao = (vasilhame.composicao || []).map((c, i) =>
        i === 0
          ? {
              ...c,
              quantidade_embalagens: qtdNova,
              quantidade_l: newVol,
              quantidade_kg: newPeso,
              volume_por_embalagem: volPorEmb || c.volume_por_embalagem,
            }
          : c
      );
    }
  }

  return patch;
}

export function isVasilhameExpedido(vasilhame) {
  return (
    (vasilhame?.status || "") === "Expedido" ||
    (vasilhame?.data_saida != null && String(vasilhame.data_saida).trim() !== "")
  );
}

/**
 * Localiza um tanque expedido vinculado à entrada, inclusive em registros
 * legados cujo vínculo existe apenas na composição ou no código da entrada.
 */
export function findVasilhameExpedidoDaEntrada(
  entrada,
  vasilhames = [],
  entradaCodigo = ""
) {
  if (!entrada) return null;

  const ids = new Set(
    (Array.isArray(entrada.lotes) ? entrada.lotes : [])
      .map((lote) => lote?.vasilhame_id)
      .filter(Boolean)
      .map(String)
  );
  const entradaId = entrada.id != null ? String(entrada.id) : "";
  const codigo = String(entradaCodigo || entrada.id_entrada || "").trim();

  return (
    (vasilhames || []).find((vasilhame) => {
      if (!isVasilhameExpedido(vasilhame)) return false;
      if (vasilhame?.id != null && ids.has(String(vasilhame.id))) return true;
      const composicao = Array.isArray(vasilhame?.composicao)
        ? vasilhame.composicao
        : [];
      const matchComposicao = composicao.some(
        (item) =>
          entradaId &&
          item?.entrada_id != null &&
          String(item.entrada_id) === entradaId
      );
      if (matchComposicao) return true;

      // Código é fallback apenas para dados legados sem vínculo estrutural.
      const possuiOutraEntradaNaComposicao = composicao.some(
        (item) => item?.entrada_id != null && String(item.entrada_id).trim()
      );
      if (ids.size > 0 || possuiOutraEntradaNaComposicao) return false;
      return codigo && String(vasilhame?.codigo || "").trim() === codigo;
    }) || null
  );
}

/**
 * Valores de volume/peso para EXIBIÇÃO de vasilhame expedido.
 * A baixa zera `volume`/`peso_liquido` no cadastro; aqui recuperamos o conteúdo
 * (snapshot da saída → composição → OP/densidade) sem alterar o registro.
 *
 * Importante: se o volume já foi zerado mas o peso líquido sobrou (ex.: densidade
 * ausente na validação fiscal), ainda assim restauramos o volume — senão boleta
 * e telas de consulta saem com 0 L.
 */
export function resolveVasilhameExpedidoDisplay(
  vasilhame,
  { linkedItems = [], transbordos = [] } = {}
) {
  if (!vasilhame || !isVasilhameExpedido(vasilhame)) return vasilhame;

  const currentVol = Number(vasilhame.volume) || 0;
  const currentPeso = Number(vasilhame.peso_liquido) || 0;
  if (currentVol > 0 && currentPeso > 0) return vasilhame;

  const restored = buildVasilhameYardRestorePatch(vasilhame, {
    linkedItems,
    transbordos,
  });
  if (!restored) return vasilhame;

  const nextVol = currentVol > 0 ? currentVol : Number(restored.volume) || 0;
  const nextPeso =
    currentPeso > 0 ? currentPeso : Number(restored.peso_liquido) || 0;
  if (nextVol <= 0 && nextPeso <= 0) return vasilhame;

  const tara = Number(vasilhame.tara) || 0;
  return {
    ...vasilhame,
    volume: nextVol,
    peso_liquido: nextPeso,
    peso_bruto:
      nextPeso > 0
        ? Number(restored.peso_bruto) || roundMass(tara + nextPeso)
        : Number(vasilhame.peso_bruto) || tara,
  };
}

/** True quando o tanque está no pátio sem volume/peso, mas ainda há conteúdo recuperável. */
export function needsVasilhameYardVolumeHeal(vasilhame, linkedItems = []) {
  if (!vasilhame) return false;
  const expedido =
    (vasilhame.status || "") === "Expedido" ||
    (vasilhame.data_saida != null && String(vasilhame.data_saida).trim() !== "");
  if (expedido) return false;
  if ((vasilhame.tipo || "") === "Tankagem") return false;

  const vol = Number(vasilhame.volume) || 0;
  const peso = Number(vasilhame.peso_liquido) || 0;
  if (vol > 0 || peso > 0) return false;

  const fromCompL = sumComposicaoField(vasilhame.composicao, "quantidade_l");
  const fromCompKg = sumComposicaoField(vasilhame.composicao, "quantidade_kg");
  if (fromCompL > 0 || fromCompKg > 0) return true;

  for (const row of linkedItems || []) {
    const item = row?.item || row;
    if (!item) continue;
    if (Number(item.volume_disponivel) > 0) return true;
    if (Number(item.volume_solicitado) > 0) return true;
    if (Number(item.peso_liquido) > 0) return true;
  }
  return false;
}
