/**
 * Serviço de acesso à tabela `01_envase_solvente` via Supabase + RPCs atômicas.
 */
import {
  chemflowSupabase,
  isChemFlowConfigured,
  CHEMFLOW_CONFIG_ERROR,
} from '@/services/supabase/chemflow';
import {
  ENVASE_SOLVENTE_TABLE,
  ENVASE_SOLVENTE_COLUMNS,
  isMateriaPrimaGranel,
  isValidacaoMpGranel,
  mapDestinoToEnvaseSolventeRow,
  buildEnvaseSolventeRows,
  normalizeTanqueKey,
  pickLatestEnvaseSolventeByTanque,
  mapEnvaseSolventeToEnvaseFormFields,
} from './envaseSolventeRules';

export {
  ENVASE_SOLVENTE_TABLE,
  ENVASE_SOLVENTE_COLUMNS,
  isMateriaPrimaGranel,
  isValidacaoMpGranel,
  mapDestinoToEnvaseSolventeRow,
  buildEnvaseSolventeRows,
  normalizeTanqueKey,
  pickLatestEnvaseSolventeByTanque,
  mapEnvaseSolventeToEnvaseFormFields,
};

function assertConfigured(context) {
  if (!isChemFlowConfigured || !chemflowSupabase) {
    throw new Error(`[envaseSolvente:${context}] ${CHEMFLOW_CONFIG_ERROR}`);
  }
}

function isMissingEnvaseTableOrRpcError(error) {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    (msg.includes('01_envase_solvente') &&
      (msg.includes('does not exist') || msg.includes('could not find'))) ||
    (msg.includes('registrar_entrada_granel_envase_solvente') &&
      (msg.includes('does not exist') || msg.includes('could not find')))
  );
}

/**
 * Grava atomicamente a entrada principal em `01_estoque_produtos` e todos os
 * tanques/vasilhames de destino em `01_envase_solvente` via RPC transacional.
 */
export async function registrarEntradaGranelComEnvases({
  entradaPayload,
  destinos,
}) {
  assertConfigured('registrarEntradaGranelComEnvases');

  if (!entradaPayload || typeof entradaPayload !== 'object') {
    throw new Error('Dados gerais da entrada são obrigatórios.');
  }
  if (!Array.isArray(destinos) || destinos.length === 0) {
    throw new Error(
      'Informe ao menos um tanque ou vasilhame de destino para concluir a ordem.'
    );
  }

  const { data, error } = await chemflowSupabase.rpc(
    'registrar_entrada_granel_envase_solvente',
    {
      p_entrada: entradaPayload,
      p_destinos: destinos,
    }
  );

  if (error) {
    if (isMissingEnvaseTableOrRpcError(error)) {
      throw new Error(
        'A estrutura de 01_envase_solvente ainda não foi aplicada no Supabase. Execute a migration 095_01_envase_solvente.sql após autorização.'
      );
    }
    throw new Error(
      `Falha ao gravar entrada granel e destinos de envase: ${error.message}`
    );
  }

  if (!data?.entrada?.id) {
    throw new Error(
      'Não foi possível confirmar a gravação da entrada principal em 01_estoque_produtos.'
    );
  }

  const envases = Array.isArray(data.envases) ? data.envases : [];
  if (envases.length !== destinos.length) {
    throw new Error(
      `Divergência na confirmação dos tanques gravados (${envases.length}/${destinos.length}).`
    );
  }

  return {
    entrada: data.entrada,
    envases,
  };
}

/**
 * Atualiza atomicamente os registros de `01_envase_solvente` de uma entrada
 * ainda PENDENTE de validação.
 */
export async function atualizarEnvasesPendentes({ idEntrada, destinos }) {
  assertConfigured('atualizarEnvasesPendentes');

  const idNum = Number(idEntrada);
  if (!Number.isFinite(idNum) || idNum <= 0) {
    throw new Error('ID da entrada inválido para atualização dos tanques.');
  }
  if (!Array.isArray(destinos) || destinos.length === 0) {
    throw new Error('Informe ao menos um tanque ou vasilhame de destino.');
  }

  const { data, error } = await chemflowSupabase.rpc(
    'atualizar_envase_solvente_pendente',
    {
      p_id_entrada: idNum,
      p_destinos: destinos,
    }
  );

  if (error) {
    if (isMissingEnvaseTableOrRpcError(error)) {
      throw new Error(
        'A estrutura de 01_envase_solvente ainda não foi aplicada no Supabase. Execute a migration 095_01_envase_solvente.sql após autorização.'
      );
    }
    throw new Error(
      `Falha ao atualizar destinos em 01_envase_solvente: ${error.message}`
    );
  }

  return Array.isArray(data) ? data : [];
}

/**
 * Exclui atomicamente uma entrada PENDENTE em `01_estoque_produtos` e seus
 * respectivos tanques em `01_envase_solvente`.
 */
export async function excluirEntradaGranelPendente(idEntrada) {
  assertConfigured('excluirEntradaGranelPendente');

  const idNum = Number(idEntrada);
  if (!Number.isFinite(idNum) || idNum <= 0) {
    throw new Error('ID da entrada inválido para exclusão.');
  }

  const { data, error } = await chemflowSupabase.rpc(
    'excluir_entrada_granel_pendente',
    { p_id_entrada: idNum }
  );

  if (error) {
    throw new Error(
      `Falha ao excluir entrada pendente e seus envases: ${error.message}`
    );
  }

  return Boolean(data);
}

/**
 * Consulta todos os registros de `01_envase_solvente` vinculados a uma entrada
 * de `01_estoque_produtos` (`01_envase_solvente.id_entrada = 01_estoque_produtos.id`).
 */
export async function listEnvaseSolventeByEntrada(idEntrada) {
  if (!isChemFlowConfigured || !chemflowSupabase) {
    return { rows: [], error: null, tableMissing: false };
  }

  const idNum = Number(idEntrada);
  if (!Number.isFinite(idNum) || idNum <= 0) {
    return { rows: [], error: null, tableMissing: false };
  }

  const { data, error } = await chemflowSupabase
    .from(ENVASE_SOLVENTE_TABLE)
    .select(
      'id, id_entrada, lote, n_placa, n_barril, volume, densidade, densidade_tabelada, massa, lacres, tara, gps, menor_teste, created_at'
    )
    .eq('id_entrada', idNum)
    .order('created_at', { ascending: true });

  if (error) {
    if (isMissingEnvaseTableOrRpcError(error)) {
      return { rows: [], error: null, tableMissing: true };
    }
    return {
      rows: [],
      error: error.message || 'Erro ao consultar tanques/vasilhames.',
      tableMissing: false,
    };
  }

  return {
    rows: Array.isArray(data) ? data : [],
    error: null,
    tableMissing: false,
  };
}

/**
 * Busca o último registro de envase (`created_at DESC`) na tabela
 * `01_envase_solvente` para um determinado número de tanque (`n_placa` ou `n_barril`).
 */
export async function getLatestEnvaseSolventeByTanque(tanqueNumero) {
  if (!isChemFlowConfigured || !chemflowSupabase) return null;

  const key = normalizeTanqueKey(tanqueNumero);
  if (!key) return null;

  const cols =
    'id, id_entrada, lote, n_placa, n_barril, volume, densidade, densidade_tabelada, massa, lacres, tara, gps, menor_teste, created_at';
  const pattern = `%${key}%`;

  const [byPlaca, byBarril] = await Promise.all([
    chemflowSupabase
      .from(ENVASE_SOLVENTE_TABLE)
      .select(cols)
      .ilike('n_placa', pattern)
      .order('created_at', { ascending: false })
      .limit(20),
    chemflowSupabase
      .from(ENVASE_SOLVENTE_TABLE)
      .select(cols)
      .ilike('n_barril', pattern)
      .order('created_at', { ascending: false })
      .limit(20),
  ]);

  if (byPlaca.error && !isMissingEnvaseTableOrRpcError(byPlaca.error)) {
    console.warn('[envaseSolvente] getLatestEnvaseSolventeByTanque (n_placa):', byPlaca.error.message);
  }
  if (byBarril.error && !isMissingEnvaseTableOrRpcError(byBarril.error)) {
    console.warn('[envaseSolvente] getLatestEnvaseSolventeByTanque (n_barril):', byBarril.error.message);
  }
  if (byPlaca.error && byBarril.error) {
    return null;
  }

  const seen = new Set();
  const combined = [];
  for (const row of [...(byPlaca.data || []), ...(byBarril.data || [])]) {
    if (!row?.id || seen.has(row.id)) continue;
    seen.add(row.id);
    combined.push(row);
  }

  return pickLatestEnvaseSolventeByTanque(combined, key);
}
