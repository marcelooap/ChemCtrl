/**
 * Monta o view-model do relatório OT a partir dos registros finalizados
 * da Quitação OT (t_transbordos, ind_lista_producoes, ind_transbordo_ind).
 */

import {
  chemflowSupabase,
  isChemFlowConfigured,
  CHEMFLOW_CONFIG_ERROR,
} from '@/services/supabase/chemflow';
import { base44 } from '@industrializacao/api/base44Client';
import { getLatestRecipeForProduct } from '@industrializacao/lib/recipeRevisions';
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

function containersForProduction(containers, production) {
  const list = Array.isArray(containers) ? containers : [];
  const prodId = asText(production?.id);
  const op = asText(production?.op_number);
  return list.filter((c) => {
    if (prodId && asText(c?.production_id) === prodId) return true;
    if (op && asText(c?.op_number) === op) return true;
    return false;
  });
}

/** Preferência: tanques da OP; se não houver, todos os contentores da OP. */
export function resolveProducaoDestinoContainers(containers, production) {
  const linked = containersForProduction(containers, production);
  const tanks = linked.filter((c) => isTankType(c?.type));
  return tanks.length > 0 ? tanks : linked;
}

/**
 * View-model compatível com OrdemTransbordoRelatorio para produção (Industrialização).
 * Origem: uma linha agregada de matérias-primas (só quantidade).
 * Destino: tanques/contentores da OP.
 */
export function buildProducaoRelatorioViewModel(production, containers = [], recipe = null) {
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
  const destinos = resolveProducaoDestinoContainers(containers, production).map(
    (c) => {
      const vol = Number(c?.volume) || 0;
      const peso =
        Number(c?.net_weight) ||
        Number(c?.mass) ||
        (dens > 0 && vol > 0 ? vol * dens : 0);
      return {
        tipo_embalagem: 'Tankagem',
        tanka_id: c?.id || null,
        tanka_codigo:
          asText(c?.container_number) ||
          asText(c?.barril_number) ||
          asText(c?.code),
        volume: vol,
        volume_total: vol,
        peso_liquido: peso > 0 ? peso : null,
        lote: asText(c?.lot) || asText(production?.lot),
      };
    }
  );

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
});

export function quitacaoRelatorioDestinoFromFluxo(origemFluxo) {
  switch (asText(origemFluxo)) {
    case ORIGEM_FLUXO.PRODUCAO:
      return QUITACAO_RELATORIO_DESTINOS.PRODUCAO;
    case ORIGEM_FLUXO.TRANSBORDO_IND:
      return QUITACAO_RELATORIO_DESTINOS.TRANSBORDO_IND;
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
      .from('ind_lista_producoes')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    if (!production) return null;

    let containers = [];
    try {
      if (production.op_number) {
        containers = await base44.entities.Container.filter({
          op_number: production.op_number,
        });
      }
      if ((!containers || containers.length === 0) && production.id) {
        containers = await base44.entities.Container.filter({
          production_id: production.id,
        });
      }
    } catch {
      containers = [];
    }

    let recipe = null;
    try {
      const recipes = await base44.entities.Recipe.list('-created_date', 500);
      recipe = getLatestRecipeForProduct(recipes || [], production.product);
    } catch {
      recipe = null;
    }

    return buildProducaoRelatorioViewModel(
      production,
      Array.isArray(containers) ? containers : [],
      recipe
    );
  }

  if (destino === QUITACAO_RELATORIO_DESTINOS.TRANSBORDO) {
    const { data, error } = await chemflowSupabase
      .from('t_transbordos')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return buildTransbordoRelatorioViewModel(data);
  }

  if (destino === QUITACAO_RELATORIO_DESTINOS.TRANSBORDO_IND) {
    const { data, error } = await chemflowSupabase
      .from('ind_transbordo_ind')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;

    let recipe = null;
    try {
      const recipes = await base44.entities.Recipe.list('-created_date', 500);
      recipe = getLatestRecipeForProduct(recipes || [], data.product);
    } catch {
      recipe = null;
    }
    return buildTransbordoIndRelatorioViewModel(data, recipe);
  }

  return null;
}

export function isQuitacaoRelatorioDestino(destino) {
  return Object.values(QUITACAO_RELATORIO_DESTINOS).includes(asText(destino));
}
