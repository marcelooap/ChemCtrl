/**
 * Monta o view-model do relatório OT a partir dos registros finalizados
 * da Quitação OT (01_transbordos, 01_expedicao, 01_lista_producoes).
 */

import {
  chemflowSupabase,
  isChemFlowConfigured,
  CHEMFLOW_CONFIG_ERROR,
} from '@/services/supabase/chemflow';
import { base44 } from '@industrializacao/api/base44Client';
import { getLatestRecipeForProduct } from '@industrializacao/lib/recipeRevisions';
import {
  packagingRowsForProduction,
  recordBelongsToProduction,
} from '@industrializacao/lib/containerOrigins';
import { ORIGEM_FLUXO, resolveVolumeQuitacao } from '@painel/lib/quitacaoOt';

function assertConfigured() {
  if (!isChemFlowConfigured || !chemflowSupabase) {
    throw new Error(`[QuitacaoRelatorio] ${CHEMFLOW_CONFIG_ERROR}`);
  }
}

function parseArr(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') {
    try {
      const parsed = JSON.parse(v);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function asText(v) {
  return v == null ? '' : String(v).trim();
}

function isTankType(type) {
  return String(type || '')
    .toLowerCase()
    .includes('tank');
}

function mergeById(list) {
  const map = new Map();
  for (const item of list || []) {
    const id = asText(item?.id);
    if (!id) continue;
    if (!map.has(id)) map.set(id, item);
  }
  return [...map.values()];
}

/** Soma a quantidade operacional das MPs (kg). */
export function sumRawMaterialsQty(rawMaterials) {
  let sum = 0;
  let has = false;
  for (const mp of parseArr(rawMaterials)) {
    const lots = parseArr(mp?.lots);
    if (lots.length > 0) {
      for (const lot of lots) {
        const q = Number(
          lot?.qty_operational_raw ?? lot?.qty_operational ?? lot?.qty_fiscal
        );
        if (Number.isFinite(q)) {
          sum += q;
          has = true;
        }
      }
    } else {
      const q = Number(mp?.qty_operational ?? mp?.qty_fiscal ?? mp?.quantity);
      if (Number.isFinite(q)) {
        sum += q;
        has = true;
      }
    }
  }
  return has ? sum : 0;
}

function extractOtNumero(codigo) {
  const raw = asText(codigo);
  const match = raw.match(/(\d+)/);
  return match ? match[1] : raw;
}

/**
 * Destinos de envase da OP: agrega volume por contentor/tanka.
 * Usa composição (ContainerOrigin) — o volume do header do tanque pode estar 0
 * quando a tanka é compartilhada entre OPs.
 */
export function buildProducaoDestinos(production, containers = [], origins = [], dens = 0) {
  const rows = packagingRowsForProduction(containers, origins, production);
  const byKey = new Map();

  for (const row of rows) {
    const c = row?.container;
    if (!c) continue;

    // Em tanque compartilhado, só conta a fatia desta OP.
    if (row.origin && !recordBelongsToProduction(row.origin, production)) {
      continue;
    }
    if (
      !row.origin &&
      !recordBelongsToProduction(c, production) &&
      asText(c?.lot) !== asText(production?.lot)
    ) {
      continue;
    }

    const key = asText(c.id) || asText(c.container_number) || asText(c.barril_number);
    if (!key) continue;

    const vol = Number(row.volume) || 0;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, {
        container: c,
        volume: vol,
        lote: asText(row.lot) || asText(c.lot) || asText(production?.lot),
      });
    } else {
      prev.volume += vol;
      if (!prev.lote && (row.lot || c.lot)) {
        prev.lote = asText(row.lot) || asText(c.lot);
      }
    }
  }

  let destinos = [...byKey.values()].map(({ container: c, volume, lote }) => {
    const vol = Number(volume) || 0;
    const pesoHeader = Number(c?.net_weight) || Number(c?.mass) || 0;
    const peso =
      dens > 0 && vol > 0
        ? vol * dens
        : pesoHeader > 0
          ? pesoHeader
          : 0;
    return {
      tipo_embalagem: isTankType(c?.type) ? 'Tankagem' : asText(c?.type) || 'Tankagem',
      tanka_id: c?.id || null,
      tanka_codigo:
        asText(c?.container_number) ||
        asText(c?.barril_number) ||
        asText(c?.code),
      volume: vol,
      volume_total: vol,
      peso_liquido: peso > 0 ? peso : null,
      lote,
    };
  });

  const volumeOp = resolveVolumeQuitacao({
    ...production,
    origem_fluxo: ORIGEM_FLUXO.PRODUCAO,
  });

  // Preferência: tanques de envase. Se nenhum tanque tiver volume mas
  // existirem contentores com volume, mantém todos.
  const isTankaDest = (d) =>
    isTankType(d.tipo_embalagem) || /^tanka\b/i.test(String(d.tanka_codigo || ''));
  const tanks = destinos.filter(isTankaDest);
  if (tanks.length > 0) {
    const tanksWithVol = tanks.filter((d) => Number(d.volume) > 0);
    destinos = tanksWithVol.length > 0 ? tanksWithVol : tanks;
  }

  // Fallback: packaging_info / packaging_type da OP (ex.: "Tanka 53").
  if (destinos.length === 0) {
    const label =
      asText(production?.packaging_info) || asText(production?.packaging_type);
    if (label) {
      destinos = [
        {
          tipo_embalagem: 'Tankagem',
          tanka_id: null,
          tanka_codigo: label,
          volume: volumeOp,
          volume_total: volumeOp,
          peso_liquido: dens > 0 && volumeOp > 0 ? volumeOp * dens : null,
          lote: asText(production?.lot),
        },
      ];
    }
  } else {
    // Tanques sem composição (volume 0): reparte/atribui o volume da OP.
    const missingVol = destinos.filter((d) => !(Number(d.volume) > 0));
    if (missingVol.length > 0 && volumeOp > 0) {
      if (destinos.length === 1) {
        destinos[0] = {
          ...destinos[0],
          volume: volumeOp,
          volume_total: volumeOp,
          peso_liquido: dens > 0 ? volumeOp * dens : destinos[0].peso_liquido,
        };
      } else if (missingVol.length === destinos.length) {
        const each = volumeOp / destinos.length;
        destinos = destinos.map((d) => ({
          ...d,
          volume: each,
          volume_total: each,
          peso_liquido: dens > 0 ? each * dens : d.peso_liquido,
        }));
      }
    }
  }

  return destinos;
}

async function loadProductionEnvaseContext(production) {
  const fetched = [];
  try {
    if (production?.id) {
      const byProd = await base44.entities.Container.filter(
        { production_id: production.id },
        '-created_date',
        200
      );
      if (Array.isArray(byProd)) fetched.push(...byProd);
    }
    if (production?.op_number) {
      const byOp = await base44.entities.Container.filter(
        { op_number: production.op_number },
        '-created_date',
        200
      );
      if (Array.isArray(byOp)) fetched.push(...byOp);
    }
    if (production?.lot) {
      const byLot = await base44.entities.Container.filter(
        { lot: production.lot },
        '-created_date',
        200
      );
      if (Array.isArray(byLot)) fetched.push(...byLot);
    }
    if (production?.complement_container_id) {
      try {
        const one = await base44.entities.Container.get(
          production.complement_container_id
        );
        if (one) fetched.push(one);
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore */
  }

  const containers = mergeById(fetched);
  const originLists = await Promise.all(
    containers
      .map((c) => c.id)
      .filter(Boolean)
      .slice(0, 80)
      .map((cid) =>
        base44.entities.ContainerOrigin.filter({ container_id: cid }).catch(() => [])
      )
  );
  const origins = mergeById(originLists.flat().filter(Boolean));
  return { containers, origins };
}

/**
 * View-model compatível com OrdemTransbordoRelatorio para produção (Industrialização).
 * Origem: uma linha agregada de matérias-primas (só quantidade).
 * Destino: tanques/contentores de envase da OP.
 */
export function buildProducaoRelatorioViewModel(
  production,
  containers = [],
  recipe = null,
  origins = []
) {
  if (!production) return null;

  const dens =
    Number(recipe?.density) ||
    Number(production?.density) ||
    Number(production?.densidade) ||
    0;
  const totalMp = sumRawMaterialsQty(production.raw_materials_used);
  const volumeOp = resolveVolumeQuitacao({
    ...production,
    origem_fluxo: ORIGEM_FLUXO.PRODUCAO,
  });
  const destinos = buildProducaoDestinos(production, containers, origins, dens);

  return {
    id: production.id,
    numero: asText(production.op_number) || extractOtNumero(production.op_number),
    data: production.date || production.end_time || production.created_date,
    produto_codigo: asText(recipe?.code),
    produto_nome: asText(production.product),
    cliente_nome: asText(production.client),
    lote: asText(production.lot),
    quantidade: volumeOp || totalMp,
    densidade: dens > 0 ? dens : null,
    tipo: 'producao',
    _quitacaoOperacao: 'industrializacao',
    _quitacaoOrigemFluxo: ORIGEM_FLUXO.PRODUCAO,
    transbordo_payload: {
      densidade: dens > 0 ? dens : null,
      density: dens > 0 ? dens : null,
      observacoes: asText(production.observations),
      produto_nome: asText(production.product),
      produto_codigo: asText(recipe?.code),
      cliente_nome: asText(production.client),
      // Marcador interno: o relatório agrega em uma linha "Matérias-primas".
      origens: [
        {
          _uid: 'mp-total',
          tipo_origem: 'materia_prima',
          produto_nome: 'Matérias-primas',
          volume_retirado: totalMp,
          unidade_medida: 'kg',
          massa_retirada: totalMp,
        },
      ],
      destinos,
    },
  };
}

export function buildTransbordoRelatorioViewModel(transbordo) {
  if (!transbordo) return null;
  const dens = Number(transbordo.densidade) || 0;
  return {
    id: transbordo.id,
    numero: extractOtNumero(transbordo.codigo_transbordo),
    data: transbordo.data,
    produto_codigo: asText(transbordo.produto_codigo),
    produto_nome: asText(transbordo.produto_nome),
    cliente_nome: asText(transbordo.cliente_nome),
    lote: asText(transbordo.lote),
    quantidade: Number(transbordo.volume_total) || Number(transbordo.volume) || 0,
    densidade: dens > 0 ? String(transbordo.densidade) : null,
    tipo: 'transbordo',
    _quitacaoOrigemFluxo: ORIGEM_FLUXO.TRANSBORDO,
    produto_filtrado: Boolean(transbordo.produto_filtrado),
    transbordo_payload: {
      densidade: transbordo.densidade,
      observacoes: asText(transbordo.observacoes),
      produto_nome: asText(transbordo.produto_nome),
      produto_codigo: asText(transbordo.produto_codigo),
      cliente_nome: asText(transbordo.cliente_nome),
      hr_inicia: asText(transbordo.hr_inicia) || null,
      hr_final: asText(transbordo.hr_final) || null,
      origens: parseArr(transbordo.origens),
      destinos: parseArr(transbordo.destinos),
      operadores: parseArr(transbordo.operadores),
    },
    granel_payload: null,
  };
}

export function buildTransbordoIndRelatorioViewModel(transfer, recipe = null) {
  if (!transfer) return null;
  const dens =
    Number(transfer.density) ||
    Number(transfer.densidade) ||
    Number(recipe?.density) ||
    0;
  const destinations = parseArr(transfer.destinations);
  const origins = parseArr(transfer.origins);
  const isExpedicao = destinations.some((d) => {
    const tipo = asText(d?.type || d?.tipo_embalagem)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return tipo === 'expedicao';
  });

  return {
    id: transfer.id,
    numero: extractOtNumero(transfer.transfer_number),
    data: transfer.date || transfer.created_date,
    produto_codigo: asText(recipe?.code),
    produto_nome: asText(transfer.product),
    cliente_nome: asText(transfer.client),
    lote: asText(transfer.lot),
    quantidade: Number(transfer.volume) || 0,
    densidade: dens > 0 ? dens : null,
    tipo: isExpedicao ? 'expedicao' : 'transbordo',
    _quitacaoOrigemFluxo: ORIGEM_FLUXO.TRANSBORDO_IND,
    transbordo_payload: {
      densidade: dens > 0 ? dens : null,
      density: dens > 0 ? dens : null,
      modo: isExpedicao ? 'expedicao' : undefined,
      destination_type: isExpedicao ? 'Expedição' : undefined,
      observacoes: asText(transfer.observations),
      produto_nome: asText(transfer.product),
      cliente_nome: asText(transfer.client),
      origins,
      destinations,
      origens: origins,
      destinos: destinations,
    },
  };
}

/**
 * Destinos de rota aceitos pelo relatório quando a origem é a Quitação OT.
 * `producao` | `quitacao-transbordo` | `quitacao-transbordo-ind`
 */
export const QUITACAO_RELATORIO_DESTINOS = Object.freeze({
  PRODUCAO: 'producao',
  TRANSBORDO: 'quitacao-transbordo',
  TRANSBORDO_IND: 'quitacao-transbordo-ind',
  EXPEDICAO: 'quitacao-expedicao',
});

export function quitacaoRelatorioDestinoFromFluxo(origemFluxo) {
  switch (asText(origemFluxo)) {
    case ORIGEM_FLUXO.PRODUCAO:
      return QUITACAO_RELATORIO_DESTINOS.PRODUCAO;
    case ORIGEM_FLUXO.TRANSBORDO_IND:
      return QUITACAO_RELATORIO_DESTINOS.TRANSBORDO_IND;
    case ORIGEM_FLUXO.EXPEDICAO:
      return QUITACAO_RELATORIO_DESTINOS.EXPEDICAO;
    case ORIGEM_FLUXO.TRANSBORDO:
    default:
      return QUITACAO_RELATORIO_DESTINOS.TRANSBORDO;
  }
}

/** Carrega e monta o view-model do relatório a partir da Quitação OT. */
export async function loadQuitacaoRelatorioValidacao(destino, recordId) {
  assertConfigured();
  const id = asText(recordId);
  if (!id) return null;

  if (destino === QUITACAO_RELATORIO_DESTINOS.PRODUCAO) {
    const { data: production, error } = await chemflowSupabase
      .from('01_lista_producoes')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    if (!production) return null;

    const { containers, origins } = await loadProductionEnvaseContext(production);

    let recipe = null;
    try {
      const recipes = await base44.entities.Recipe.list('-created_date', 500);
      recipe = getLatestRecipeForProduct(recipes || [], production.product);
    } catch {
      recipe = null;
    }

    return buildProducaoRelatorioViewModel(
      production,
      containers,
      recipe,
      origins
    );
  }

  if (destino === QUITACAO_RELATORIO_DESTINOS.TRANSBORDO) {
    const { data, error } = await chemflowSupabase
      .from('01_transbordos')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return buildTransbordoRelatorioViewModel(data);
  }

  if (
    destino === QUITACAO_RELATORIO_DESTINOS.TRANSBORDO_IND ||
    destino === QUITACAO_RELATORIO_DESTINOS.EXPEDICAO
  ) {
    const isExp = destino === QUITACAO_RELATORIO_DESTINOS.EXPEDICAO;
    const { data: row, error } = await chemflowSupabase
      .from(isExp ? '01_expedicao' : '01_transbordos')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    if (!row) return null;

    const normalizedTransfer = isExp
      ? {
          id: row.id,
          transfer_number: row.codigo_expedicao,
          date: row.data,
          created_date: row.created_at,
          product: row.produto_nome,
          client: row.cliente_nome,
          lot: row.lote,
          volume: row.volume_total,
          observations: row.observacoes,
          origins: row.origens,
          destinations:
            Array.isArray(row.destinos) && row.destinos.length > 0
              ? row.destinos
              : [
                  {
                    type: 'Expedição',
                    placa: row.placa || '',
                    barril: row.barril || '',
                    driver: row.motorista || '',
                    volume: row.volume_total || 0,
                    mass: row.massa_total || 0,
                    tare: row.tara || 0,
                    net_weight: row.peso_liquido ?? row.massa_total ?? 0,
                    gross_weight: row.peso_bruto || 0,
                    seals: row.lacres || '',
                  },
                ],
        }
      : {
          id: row.id,
          transfer_number: row.codigo_transbordo,
          date: row.data,
          created_date: row.created_at,
          product: row.produto_nome,
          client: row.cliente_nome,
          lot: '',
          volume: row.volume_total,
          observations: row.observacoes,
          origins: row.origens,
          destinations: row.destinos,
        };

    let recipe = null;
    try {
      const recipes = await base44.entities.Recipe.list('-created_date', 500);
      recipe = getLatestRecipeForProduct(recipes || [], normalizedTransfer.product);
    } catch {
      recipe = null;
    }
    return buildTransbordoIndRelatorioViewModel(normalizedTransfer, recipe);
  }

  return null;
}

export function isQuitacaoRelatorioDestino(destino) {
  return Object.values(QUITACAO_RELATORIO_DESTINOS).includes(asText(destino));
}
