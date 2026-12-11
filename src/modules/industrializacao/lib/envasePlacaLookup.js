import { entities } from '@transbordo/services/entities';
import { createSupabaseEntities } from '@industrializacao/api/supabaseClient';
import { LIST_PROJECTIONS } from '@shared/lib/pagination';
import {
  getLatestEnvaseSolventeByTanque,
  mapEnvaseSolventeToEnvaseFormFields,
} from '@shared/services/envaseSolvente';

const indEntities = createSupabaseEntities();

const VASILIAME_SELECT =
  LIST_PROJECTIONS['01_vasilhames'] ||
  'id,created_at,updated_at,placa,barril,volume,tara,lacres,eslinga,gps,menor_teste,status';

const CONTAINER_SELECT =
  'id,created_date,container_number,barril_number,volume,tare,seals,sling,gps,min_test_date,status';

export const normalizePlacaKey = (value) =>
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();

const formatMenorTesteInput = (value) => {
  if (!value) return '';
  return String(value).slice(0, 10);
};

const toFormNumber = (value) => {
  if (value == null || value === '') return '';
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : String(value).trim();
};

const scoreLogistics = (row) => {
  let score = 0;
  if (Number(row.tara ?? row.tare) > 0) score += 4;
  if (String(row.lacres ?? row.seals ?? '').trim()) score += 2;
  if (String(row.eslinga ?? row.sling ?? '').trim()) score += 1;
  if (String(row.gps || '').trim()) score += 1;
  if (row.menor_teste || row.min_test_date) score += 1;
  if (Number(row.volume) > 0) score += 1;
  return score;
};

const pickBestMatch = (rows = []) => {
  if (!rows.length) return null;
  return [...rows].sort((a, b) => {
    const scoreDiff = scoreLogistics(b) - scoreLogistics(a);
    if (scoreDiff !== 0) return scoreDiff;
    const aDate = Date.parse(a.updated_at || a.created_at || a.created_date || 0) || 0;
    const bDate = Date.parse(b.updated_at || b.created_at || b.created_date || 0) || 0;
    return bDate - aDate;
  })[0];
};

const mapVasilhameToEnvaseFields = (row) => {
  if (!row) return null;
  return {
    barril: row.barril != null ? String(row.barril).trim() : '',
    volume: toFormNumber(row.volume),
    tare: toFormNumber(row.tara),
    seals: row.lacres != null ? String(row.lacres) : '',
    sling: row.eslinga != null ? String(row.eslinga) : '',
    gps: row.gps != null ? String(row.gps) : '',
    min_test_date: formatMenorTesteInput(row.menor_teste),
    source: 'transbordo',
  };
};

const mapContainerToEnvaseFields = (row) => {
  if (!row) return null;
  return {
    barril: row.barril_number != null ? String(row.barril_number).trim() : '',
    volume: toFormNumber(row.volume),
    tare: toFormNumber(row.tare),
    seals: row.seals != null ? String(row.seals) : '',
    sling: row.sling != null ? String(row.sling) : '',
    gps: row.gps != null ? String(row.gps) : '',
    min_test_date: formatMenorTesteInput(row.min_test_date),
    source: 'industrializacao',
  };
};

async function lookupInTransbordoVasilhames(placaKey) {
  const page = await entities.vasilhames.listPage({
    page: 1,
    pageSize: 30,
    select: VASILIAME_SELECT,
    ilike: { placa: placaKey },
    sort: '-updated_at',
  });
  const exact = (page?.rows || []).filter(
    (row) => normalizePlacaKey(row.placa) === placaKey
  );
  return pickBestMatch(exact);
}

/** Fallback: varre destinos JSON das OTs recentes (dados registrados no envase do transbordo). */
async function lookupInTransbordoDestinos(placaKey) {
  const page = await entities.transbordos.listPage({
    page: 1,
    pageSize: 40,
    select: 'id,created_at,updated_at,destinos',
    sort: '-created_at',
  });
  const matches = [];
  for (const ot of page?.rows || []) {
    const destinos = Array.isArray(ot.destinos) ? ot.destinos : [];
    for (const d of destinos) {
      if (normalizePlacaKey(d?.placa) !== placaKey) continue;
      matches.push({
        ...d,
        created_at: ot.created_at,
        updated_at: ot.updated_at || ot.created_at,
        volume: d.volume_total ?? d.volume,
      });
    }
  }
  return pickBestMatch(matches);
}

async function lookupInIndustrializacao(placaKey) {
  const page = await indEntities.Container.listPage({
    page: 1,
    pageSize: 30,
    select: CONTAINER_SELECT,
    ilike: { container_number: placaKey },
    sort: '-created_date',
  });
  const exact = (page?.rows || []).filter(
    (row) => normalizePlacaKey(row.container_number) === placaKey
  );
  return pickBestMatch(exact);
}

/**
 * Busca dados de embalagem já registrados (prioridade: último registro em
 * `01_envase_solvente` por `created_at DESC`, com fallback em `01_vasilhames` / OTs).
 * Retorna campos no formato do formulário de Envase (EN keys).
 */
export async function lookupEnvasePackagingByPlaca(placa) {
  const placaKey = normalizePlacaKey(placa);
  if (!placaKey) return null;

  try {
    const latestEnvase = await getLatestEnvaseSolventeByTanque(placaKey);
    if (latestEnvase) {
      return mapEnvaseSolventeToEnvaseFormFields(latestEnvase);
    }
  } catch (err) {
    console.warn('[envasePlacaLookup] falha ao consultar 01_envase_solvente:', err);
  }

  try {
    const fromVasilhame = await lookupInTransbordoVasilhames(placaKey);
    if (fromVasilhame && scoreLogistics(fromVasilhame) > 0) {
      return mapVasilhameToEnvaseFields(fromVasilhame);
    }

    const fromDestino = await lookupInTransbordoDestinos(placaKey);
    if (fromDestino && scoreLogistics(fromDestino) > 0) {
      return mapVasilhameToEnvaseFields(fromDestino);
    }

    if (fromVasilhame) return mapVasilhameToEnvaseFields(fromVasilhame);
    if (fromDestino) return mapVasilhameToEnvaseFields(fromDestino);
  } catch (err) {
    console.warn('[envasePlacaLookup] falha ao consultar ordens de transbordo:', err);
  }

  try {
    const fromInd = await lookupInIndustrializacao(placaKey);
    if (fromInd) return mapContainerToEnvaseFields(fromInd);
  } catch (err) {
    console.warn('[envasePlacaLookup] falha ao consultar 01_vasilhames (Industrialização):', err);
  }

  return null;
}

/**
 * Aplica o resultado do lookup sobre o container do formulário.
 * Campos permanecem editáveis; só sobrescreve o que veio do cadastro.
 */
export function applyEnvasePlacaAutofill(container, lookup) {
  if (!container || !lookup) return container;
  const next = { ...container };

  if (lookup.barril !== undefined && lookup.barril !== '') {
    next.barril = lookup.barril;
  }
  if (lookup.volume !== undefined && lookup.volume !== '') {
    next.volume = lookup.volume;
  }
  if (lookup.tare !== undefined && lookup.tare !== '') {
    next.tare = lookup.tare;
  }
  if (lookup.seals !== undefined) {
    next.seals = lookup.seals;
  }
  if (lookup.sling !== undefined) {
    next.sling = lookup.sling;
  }
  if (lookup.gps !== undefined) {
    next.gps = lookup.gps;
  }
  if (lookup.min_test_date !== undefined) {
    next.min_test_date = lookup.min_test_date;
  }

  return next;
}
