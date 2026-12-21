import {
  chemflowSupabase,
  isChemFlowConfigured,
  CHEMFLOW_CONFIG_ERROR,
} from '@/services/supabase/chemflow';
import {
  rpcAbaterReservasSaida,
  rpcEstornarReservasSaida,
} from '@painel/lib/saidaReservas';
import { isAdminUser } from '@industrializacao/lib/permissions';
import { areAllItemsReleasable } from '@painel/lib/carregamentoChecklistConfig';
import { entities } from '@transbordo/services/entities';
import {
  formatSaidaItemEmbalagem,
  isItemSaidaVazio,
  isTanqueVazioItem,
  descricaoCarregamentoGenerico,
} from '@transbordo/lib/saidaOrigem';
import { notifyAgendamentoSePendenteValidacao } from '@transbordo/lib/saidaNovas';
import { LIST_PROJECTIONS } from '@shared/lib/pagination';

export const ENCAIXE_HORARIO = 'encaixe';
export const SLOT_STEP_MINUTES = 30;
export const MORNING_START = '07:30';
export const MORNING_END = '11:30';
export const LUNCH_START = '12:00';
export const LUNCH_END = '13:00';
export const AFTERNOON_START = '13:00';
/** Último horário da grade em dias anteriores ao corte de 16:30. */
export const AFTERNOON_END_MON_THU = '16:30';
/** A partir de 21/12/2026, segunda a quinta e sábado encerram às 16:00. */
export const AFTERNOON_END_MON_THU_FROM_CUTOFF = '16:00';
export const AFTERNOON_END_FRI = '15:30';
export const HORARIO_1630 = '16:30';
/** Primeiro dia em que 16:30 deixa de existir para novos agendamentos. */
export const HORARIO_1630_CUTOFF_ISO = '2026-12-21';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertConfigured(context) {
  if (!isChemFlowConfigured || !chemflowSupabase) {
    throw new Error(`[ChemFlow:${context}] ${CHEMFLOW_CONFIG_ERROR}`);
  }
}

function toUuidOrNull(value) {
  if (value == null || value === '') return null;
  const s = String(value).trim();
  return UUID_RE.test(s) ? s : null;
}

function toUserIdText(value) {
  if (value == null || value === '') return null;
  return String(value).trim() || null;
}

export function timeToMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesToTime(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function buildTimeRange(start, end, step = SLOT_STEP_MINUTES) {
  const times = [];
  for (let t = timeToMinutes(start); t <= timeToMinutes(end); t += step) {
    times.push(minutesToTime(t));
  }
  return times;
}

/** Semana operacional: segunda (1) a sábado (6). */
export const WEEKDAY_COUNT = 6;

/** 16:30 permanece só em datas anteriores a 21/12/2026. */
export function isHorario1630Disponivel(dateIso) {
  const iso = String(dateIso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  return iso < HORARIO_1630_CUTOFF_ISO;
}

/**
 * weekday: 1 = segunda … 6 = sábado; sexta fecha 15:30.
 * Sem data, mantém o fim legado (16:30) para chamadas antigas.
 */
export function getAfternoonEnd(weekday, dateIso) {
  if (Number(weekday) === 5) return AFTERNOON_END_FRI;
  if (dateIso && !isHorario1630Disponivel(dateIso)) {
    return AFTERNOON_END_MON_THU_FROM_CUTOFF;
  }
  return AFTERNOON_END_MON_THU;
}

export function getSlotsForWeekday(weekday, dateIso) {
  return {
    morning: buildTimeRange(MORNING_START, MORNING_END),
    afternoon: buildTimeRange(AFTERNOON_START, getAfternoonEnd(weekday, dateIso)),
    lunch: { start: LUNCH_START, end: LUNCH_END },
  };
}

/** Grade do dia: a data define se 16:30 ainda entra na tarde. */
export function getSlotsForDate(dateIso) {
  const iso = String(dateIso || '').slice(0, 10);
  const date = parseISODate(iso);
  const jsDay = Number.isNaN(date.getTime()) ? 1 : date.getDay();
  const weekday = jsDay === 0 ? 7 : jsDay;
  return getSlotsForWeekday(weekday, iso);
}

/** Horário regular precisa existir na grade daquela data. Encaixe segue livre. */
export function assertHorarioAgendavel(dateIso, horario, t) {
  if (!horario || horario === ENCAIXE_HORARIO) return;
  const slots = getSlotsForDate(dateIso);
  const allowed = slots.morning.includes(horario) || slots.afternoon.includes(horario);
  if (allowed) return;
  throw new Error(
    t?.('painel.comercial.agendamentos.errors.slotUnavailable') ||
      'Este horário não está disponível para agendamento nesta data.'
  );
}

export function startOfWeekMonday(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const day = d.getDay();
  const offset = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + offset);
  return d;
}

export function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

export function toISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseISODate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function isSameISODate(a, b) {
  return String(a) === String(b);
}

export function getWeekDays(weekStart) {
  return Array.from({ length: WEEKDAY_COUNT }, (_, i) => {
    const date = addDays(weekStart, i);
    return {
      date,
      iso: toISODate(date),
      weekday: i + 1,
    };
  });
}

/** Dia operacional atual (seg–sáb); no domingo, próxima segunda. */
export function getDefaultSelectedDate(now = new Date()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  const day = d.getDay();
  if (day >= 1 && day <= 6) return toISODate(d);
  const monday = startOfWeekMonday(d);
  return toISODate(addDays(monday, 7));
}

/**
 * Data da grade a partir da saída (prioriza data programada).
 * Domingo cai na segunda seguinte (fora da semana operacional).
 */
export function resolveScheduleDateFromSaida(saida) {
  const raw = String(saida?.data_programada || saida?.data_solicitacao || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const date = parseISODate(raw);
  if (Number.isNaN(date.getTime())) return null;
  const adjusted = date.getDay() === 0 ? addDays(date, 1) : date;
  return {
    iso: toISODate(adjusted),
    weekStart: startOfWeekMonday(adjusted),
  };
}

export function todayISO(now = new Date()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return toISODate(d);
}

export function produtosLabel(saida) {
  const itens = saida?.itens || [];
  const distinct = new Map();
  for (const item of itens) {
    const key = item.produto_id || item.produto_nome;
    if (!key) continue;
    if (!distinct.has(key)) {
      distinct.set(key, item.produto_nome || '—');
    }
  }
  const count = distinct.size;
  if (count === 0) return '—';
  if (count === 1) return [...distinct.values()][0];
  return `${String(count).padStart(2, '0')} produtos`;
}

const SEM_NUMERO_VASILHAME = new Set(['', '-', '—', '–', '−']);

/** Massa em kg do item. A quantidade solicitada entra no total da saída; o peso líquido cobre o vasilhame. */
function quantidadeItemKg(item) {
  if (!item || isTanqueVazioItem(item)) return null;
  const qtd = Number(item.quantidade_solicitada);
  const peso = Number(item.peso_liquido);
  if (Number.isFinite(qtd) && qtd > 0) return qtd;
  if (Number.isFinite(peso) && peso > 0) return peso;
  return Number.isFinite(qtd) ? qtd : null;
}

function produtoDoItem(item) {
  const nome = String(item?.produto_nome || '').trim();
  if (isTanqueVazioItem(item)) {
    return descricaoCarregamentoGenerico(item) || 'Carregamento genérico';
  }
  if (nome) return nome;
  return '—';
}

function vasilhameDoItem(item) {
  const label = String(formatSaidaItemEmbalagem(item) || '').trim();
  return SEM_NUMERO_VASILHAME.has(label) ? '—' : label;
}

/**
 * Uma linha por item da saída: produto, vasilhame e quantidade daquele item.
 * Placeholders vazios (salvos) e saída sem itens entram como "Aguardando Informações".
 */
export function listLinhasSlotSaida(saida) {
  const itens = Array.isArray(saida?.itens) ? saida.itens : [];
  if (itens.length === 0) {
    return [
      {
        produto: 'Aguardando Informações',
        vasilhame: '—',
        quantidade: null,
        aguardando: true,
      },
    ];
  }
  return itens.map((item) => {
    if (!item || isItemSaidaVazio(item)) {
      return {
        produto: 'Aguardando Informações',
        vasilhame: '—',
        quantidade: null,
        aguardando: true,
      };
    }
    return {
      produto: produtoDoItem(item),
      vasilhame: vasilhameDoItem(item),
      quantidade: quantidadeItemKg(item),
      aguardando: false,
    };
  });
}

/**
 * A saída pode ser agendada antes de o cliente informar produto/tanque.
 * Linhas vazias do formulário não contam como produto informado.
 */
export function saidaTemProdutoInformado(saida) {
  const itens = Array.isArray(saida?.itens) ? saida.itens : [];
  return itens.some((item) => item && !isItemSaidaVazio(item));
}

/** Há linha sem produto (array vazio ou placeholder salvo). */
export function saidaTemItemAguardandoInformacoes(saida) {
  return saidaStatusInformacoes(saida) !== 'none';
}

/**
 * Status das informações de produto da saída:
 * - `aguardando`: sem nenhum produto informado
 * - `parciais`: mistura de itens preenchidos e placeholders
 * - `none`: todos os itens preenchidos (ou sem pendência)
 */
export function saidaStatusInformacoes(saida) {
  const itens = Array.isArray(saida?.itens) ? saida.itens : [];
  if (itens.length === 0) return 'aguardando';
  let hasFilled = false;
  let hasEmpty = false;
  for (const item of itens) {
    if (!item || isItemSaidaVazio(item)) hasEmpty = true;
    else hasFilled = true;
    if (hasFilled && hasEmpty) return 'parciais';
  }
  if (!hasFilled) return 'aguardando';
  return 'none';
}

/**
 * Status agregado do horário/card:
 * - parcial se alguma saída estiver parcial, ou misturar completa + aguardando
 * - aguardando se só houver saídas sem produto
 */
export function slotStatusInformacoes(bookings, saidasById) {
  if (!saidasById || typeof saidasById.get !== 'function') return 'none';
  let hasAguardando = false;
  let hasParciais = false;
  let hasCompleto = false;
  for (const booking of normalizeBookings(bookings)) {
    const id = booking?.saida_id;
    if (!id) continue;
    const saida = saidasById.get(String(id));
    if (!saida) continue;
    const status = saidaStatusInformacoes(saida);
    if (status === 'parciais') hasParciais = true;
    else if (status === 'aguardando') hasAguardando = true;
    else hasCompleto = true;
  }
  if (hasParciais) return 'parciais';
  if (hasAguardando && hasCompleto) return 'parciais';
  if (hasAguardando) return 'aguardando';
  return 'none';
}

/** Alguma saída do horário ainda tem item pendente de produto/tanque. */
export function slotAguardandoInformacoes(bookings, saidasById) {
  return slotStatusInformacoes(bookings, saidasById) !== 'none';
}

/** Colunas da grade: o JSONB do checklist entra só ao abrir a conferência. */
export const AGENDAMENTOS_GRADE_SELECT =
  LIST_PROJECTIONS.t_agendamentos_carregamento;

/** Agendados e concluídos — a grade mantém o horário preenchido após o carregamento. */
export async function listAgendamentosByRange(fromIso, toIso) {
  assertConfigured('t_agendamentos_carregamento.listRange');
  const { data, error } = await chemflowSupabase
    .from('t_agendamentos_carregamento')
    .select(AGENDAMENTOS_GRADE_SELECT)
    .in('status', ['agendado', 'concluido'])
    .gte('data', fromIso)
    .lte('data', toIso)
    .order('data', { ascending: true })
    .order('horario', { ascending: true });

  if (error) {
    throw new Error(
      `[ChemFlow:t_agendamentos_carregamento.listRange] ${error.message || 'Erro desconhecido'}`
    );
  }
  return data || [];
}

export function slotKey(data, horario) {
  return `${String(data).slice(0, 10)}|${horario}`;
}

/** Agrupa agendamentos (ativos e concluídos) por horário. Valor: array de linhas. */
export function indexAgendamentosBySlot(agendamentos = []) {
  const map = new Map();
  for (const row of agendamentos) {
    if (!row || (row.status !== 'agendado' && row.status !== 'concluido')) continue;
    const key = slotKey(row.data, row.horario);
    const list = map.get(key) || [];
    list.push(row);
    map.set(key, list);
  }
  return map;
}

/** Slot já confirmado pela logística (carregamento concluído). */
export function isCarregado(bookings) {
  const list = normalizeBookings(bookings);
  if (list.length === 0) return false;
  return list.every((row) => row.status === 'concluido');
}

/** Checklist preenchido e validado para todas as linhas do carregamento. */
export function isChecklistValidado(bookings) {
  const list = normalizeBookings(bookings);
  if (list.length === 0) return false;
  return list.every((row) => Boolean(row.checklist_validado_em));
}

/**
 * Progresso parcial do checklist por item (não marca como validado
 * a menos que todos os itens estejam conferidos — aprovados ou reprovados).
 */
export async function saveCarregamentoChecklistProgress({
  bookings,
  payload,
  user,
  t,
  markValidated = false,
}) {
  const list = normalizeBookings(bookings);
  const ids = list.map((row) => row.id).filter(Boolean);
  if (ids.length === 0) throw new Error('Agendamento inválido.');

  if (!payload || typeof payload !== 'object') {
    throw new Error(
      t?.('painel.comercial.agendamentos.checklist.submitError') ||
        'Não foi possível salvar o checklist.'
    );
  }

  // Foto é obrigatória para validar tanque cheio e embalado.
  // Tanque vazio libera sem foto. Administrador pode liberar sem foto.
  // Itens reprovados permanecem registrados, mas não bloqueiam a liberação.
  // Checklists já liberados são preservados (edição posterior não pode
  // invalidar uma liberação anterior).
  const alreadyValidated = list.every((row) => Boolean(row.checklist_validado_em));
  const requirePhotos = !alreadyValidated && !isAdminUser(user);
  const releasable = areAllItemsReleasable(payload.items, { requirePhotos });
  const isLegacyPayload = payload.version !== 2;

  if (markValidated && !isLegacyPayload && !releasable) {
    throw new Error(
      t?.('painel.comercial.agendamentos.checklist.liberarBlockedHint') ||
        'O checklist precisa estar conferido e com foto em todos os itens.'
    );
  }

  const validated = isLegacyPayload ? markValidated || releasable : releasable;

  const patch = {
    checklist_respostas: payload,
    checklist_operador_id: toUserIdText(user?.id),
    checklist_operador_nome:
      user?.nome || user?.full_name || user?.username || user?.email || '—',
  };

  if (validated) {
    patch.checklist_validado_em = new Date().toISOString();
  } else {
    patch.checklist_validado_em = null;
  }

  await patchAgendamentosChecklist(ids, patch);
  return { validated, patch };
}

const CHECKLIST_NETWORK_RE = /failed to fetch|networkerror|load failed|network request failed|fetch failed/i;
const CHECKLIST_TIMEOUT_RE = /statement timeout|canceling statement|lock timeout/i;
const CHECKLIST_SAVE_ATTEMPTS = 4;

function isChecklistNetworkError(error) {
  return CHECKLIST_NETWORK_RE.test(String(error?.message || error || ''));
}

function isChecklistTimeoutError(error) {
  return CHECKLIST_TIMEOUT_RE.test(String(error?.message || error || ''));
}

function isChecklistRetryableError(error) {
  return isChecklistNetworkError(error) || isChecklistTimeoutError(error);
}

function waitMs(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Uma gravação por vez: PATCH concorrente na mesma linha espera o lock e estoura o timeout. */
let checklistSaveChain = Promise.resolve();

function enqueueChecklistSave(task) {
  const run = checklistSaveChain.then(task, task);
  checklistSaveChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/**
 * Grava o checklist em um único PATCH e pede só `id` na resposta.
 * `select *` devolvia o JSONB inteiro de novo; no tablet essa volta,
 * somada ao corpo do checklist, derrubava o fetch (`TypeError: Failed to fetch`).
 * PATCH aqui é idempotente: repetir a mesma gravação após queda de rede
 * ou statement timeout é seguro.
 */
async function patchAgendamentosChecklist(ids, patch) {
  return enqueueChecklistSave(() => patchAgendamentosChecklistNow(ids, patch));
}

async function patchAgendamentosChecklistNow(ids, patch) {
  const unique = uniqueIds(ids);
  if (unique.length === 0) {
    throw new Error('Agendamento inválido.');
  }

  let lastError = null;
  for (let attempt = 0; attempt < CHECKLIST_SAVE_ATTEMPTS; attempt += 1) {
    const { data, error } = await chemflowSupabase
      .from('t_agendamentos_carregamento')
      .update(patch)
      .in('id', unique)
      .select('id');

    if (!error) {
      const updatedIds = new Set(
        (Array.isArray(data) ? data : []).map((row) => String(row?.id || ''))
      );
      const missing = unique.filter((id) => !updatedIds.has(id));
      if (missing.length > 0) {
        throw new Error(
          '[ChemFlow:t_agendamentos_carregamento.update] Registro não encontrado ou sem permissão para atualizar. Atualize a página ou faça login novamente.'
        );
      }
      return;
    }

    lastError = error;
    if (!isChecklistRetryableError(error) || attempt === CHECKLIST_SAVE_ATTEMPTS - 1) {
      break;
    }
    await waitMs(700 * (attempt + 1));
  }

  if (isChecklistNetworkError(lastError)) {
    throw new Error(
      'Não foi possível salvar o checklist por falha de conexão. Verifique a rede do tablet e toque em Salvar progresso novamente.'
    );
  }

  if (isChecklistTimeoutError(lastError)) {
    throw new Error(
      'O servidor demorou para gravar o checklist. Aguarde alguns segundos e toque em Salvar progresso novamente.'
    );
  }

  const detail = [lastError?.details, lastError?.hint].filter(Boolean).join(' — ');
  const message = lastError?.message || 'Erro desconhecido';
  throw new Error(
    `[ChemFlow:t_agendamentos_carregamento.update] ${message}${detail ? ` (${detail})` : ''}`
  );
}

export function normalizeBookings(bookings) {
  if (!bookings) return [];
  return Array.isArray(bookings) ? bookings.filter(Boolean) : [bookings];
}

export function summarizeSlotBookings(bookings) {
  const list = normalizeBookings(bookings);
  const codes = [
    ...new Set(list.map((b) => b.saida_codigo).filter(Boolean)),
  ];
  const clientes = [
    ...new Set(list.map((b) => b.cliente_nome).filter(Boolean)),
  ];
  const first = list[0] || null;
  return {
    bookings: list,
    count: list.length,
    codes,
    clientes,
    codesLabel: codes.join(', ') || '—',
    clientesLabel: clientes.join(', ') || '—',
    first,
    transportadora: first?.transportadora || null,
    motorista: first?.motorista || null,
    placa: first?.placa || null,
  };
}

/** Chave de carregamento independente no Encaixe: sempre uma saída por card. */
function saidaGroupKey(row) {
  if (row?.saida_id) return `saida:${row.saida_id}`;
  if (row?.id) return `row:${row.id}`;
  return `saida:${row?.saida_codigo || '—'}`;
}

/**
 * No Encaixe, cada saída é um carregamento independente (card próprio),
 * mesmo quando o cliente é o mesmo. Horários regulares têm no máximo
 * uma saída ativa por slot (um único grupo).
 *
 * `splitBySaida` (ou o alias legado `splitByCliente`) ativa a divisão.
 */
export function groupSlotCarregamentos(
  bookings = [],
  { splitBySaida = false, splitByCliente = false } = {}
) {
  const list = normalizeBookings(bookings);
  if (list.length === 0) return [];
  if (!splitBySaida && !splitByCliente) {
    return [
      {
        key: 'all',
        bookings: list,
        summary: summarizeSlotBookings(list),
      },
    ];
  }

  const map = new Map();
  for (const row of list) {
    const key = saidaGroupKey(row);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  return [...map.entries()].map(([key, groupBookings]) => ({
    key,
    bookings: groupBookings,
    summary: summarizeSlotBookings(groupBookings),
  }));
}

export function findAgendamentoBySaida(agendamentos = [], saidaId) {
  if (!saidaId) return null;
  return (
    agendamentos.find(
      (row) => row.status === 'agendado' && String(row.saida_id) === String(saidaId)
    ) || null
  );
}

function agendamentoDisplayRank(status) {
  if (status === 'agendado') return 2;
  if (status === 'concluido') return 1;
  return 0;
}

/**
 * Índice saida_id → agendamento de exibição (agendado > concluido > outros).
 * Evita filter O(n) por linha em listagens grandes.
 */
export function indexAgendamentosDisplayBySaidaId(agendamentos = []) {
  const map = new Map();
  for (const row of agendamentos || []) {
    const saidaId = row?.saida_id;
    if (saidaId == null || row.status === 'cancelado') continue;
    const key = String(saidaId);
    const existing = map.get(key);
    if (
      !existing ||
      agendamentoDisplayRank(row.status) > agendamentoDisplayRank(existing.status)
    ) {
      map.set(key, row);
    }
  }
  return map;
}

/** Agendamento ativo ou concluído (para exibição em listagens). */
export function findAgendamentoDisplayBySaida(agendamentos = [], saidaId) {
  if (!saidaId) return null;
  const matches = (agendamentos || []).filter(
    (row) =>
      String(row.saida_id) === String(saidaId) &&
      row.status !== 'cancelado'
  );
  return (
    matches.find((row) => row.status === 'agendado') ||
    matches.find((row) => row.status === 'concluido') ||
    matches[0] ||
    null
  );
}

/** Lookup O(1) quando o índice já foi montado. */
export function getAgendamentoDisplayFromIndex(index, saidaId) {
  if (!saidaId || !index) return null;
  return index.get(String(saidaId)) || null;
}

function bookingPayload({ dateIso, horario, tipo, saida, user, observacao }) {
  return {
    data: dateIso,
    horario,
    tipo: tipo === 'encaixe' ? 'encaixe' : 'regular',
    saida_id: toUuidOrNull(saida?.id),
    saida_codigo: saida?.codigo || null,
    cliente_id: toUuidOrNull(saida?.cliente_id),
    cliente_nome: saida?.cliente_nome || null,
    status: 'agendado',
    usuario_id: toUserIdText(user?.id),
    usuario_nome: user?.nome || user?.full_name || user?.username || user?.email || '—',
    observacao: observacao || null,
  };
}

function isUniqueViolation(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return msg.includes('duplicate') || msg.includes('unique') || msg.includes('uq_t_agendamentos');
}

/**
 * Agenda saídas em um horário.
 * - Horário regular: no máximo 1 saída ativa (mesmo cliente).
 * - Encaixe: várias saídas no dia, com 1 saída por card.
 * Cada saída permanece exclusiva de um único horário ativo.
 *
 * `scopeSaidaIds`:
 * - `null` (padrão): sincroniza o horário inteiro (horários regulares).
 * - `Set`: no Encaixe, edita só esse carregamento e preserva os demais.
 * - `Set` vazio: adiciona um novo card de encaixe sem alterar os já agendados.
 */
export async function bookSlotSaidas({
  dateIso,
  horario,
  tipo,
  saidas = [],
  user,
  observacao = '',
  t,
  scopeSaidaIds = null,
}) {
  if (!dateIso || !horario) throw new Error('Horário inválido.');
  assertHorarioAgendavel(dateIso, horario, t);
  const selected = (saidas || []).filter((s) => s?.id);
  if (selected.length === 0) {
    throw new Error(
      t?.('painel.comercial.agendamentos.errors.selectSaida') ||
        'Selecione ao menos uma saída.'
    );
  }

  const isEncaixe = tipo === 'encaixe' || horario === ENCAIXE_HORARIO;

  // Regular e cada card de encaixe: exatamente uma saída por agendamento.
  if (selected.length > 1) {
    throw new Error(
      t?.('painel.comercial.agendamentos.errors.singleSaida') ||
        'Selecione apenas uma saída por horário. Use o Encaixe para várias saídas (uma por card).'
    );
  }

  const ativos = await entities.agendamentosCarregamento.filter({ status: 'agendado' });
  const concluidosNoSlot = (
    (await entities.agendamentosCarregamento.filter({
      status: 'concluido',
      data: dateIso,
      horario,
    })) || []
  ).filter((row) => String(row.data).slice(0, 10) === dateIso && row.horario === horario);

  // Horário regular já carregado permanece ocupado (não reagenda).
  // No Encaixe, outros carregamentos (outras saídas) podem continuar sendo adicionados.
  if (!isEncaixe && concluidosNoSlot.length > 0) {
    throw new Error(
      t?.('painel.comercial.agendamentos.errors.slotCarregado') ||
        'Este horário já foi carregado e não pode ser reagendado.'
    );
  }

  const noSlot = (ativos || []).filter(
    (row) => String(row.data).slice(0, 10) === dateIso && row.horario === horario
  );
  const selectedIds = new Set(selected.map((s) => String(s.id)));

  // Horário regular: bloqueia se já houver outra saída agendada no mesmo slot.
  if (!isEncaixe) {
    const occupiedByOther = noSlot.find(
      (row) => !selectedIds.has(String(row.saida_id))
    );
    if (occupiedByOther) {
      throw new Error(
        t?.('painel.comercial.agendamentos.errors.slotOccupied', {
          codigo: occupiedByOther.saida_codigo || '',
        }) ||
          `Este horário já possui a saída ${occupiedByOther.saida_codigo || ''} agendada.`
      );
    }
  }

  const scoped =
    scopeSaidaIds instanceof Set
      ? noSlot.filter((row) => scopeSaidaIds.has(String(row.saida_id)))
      : noSlot;
  const existingBySaida = new Map(
    scoped.map((row) => [String(row.saida_id), row])
  );

  for (const saida of selected) {
    const other = (ativos || []).find(
      (row) =>
        String(row.saida_id) === String(saida.id) &&
        !(String(row.data).slice(0, 10) === dateIso && row.horario === horario)
    );
    if (other) {
      throw new Error(
        t?.('painel.comercial.agendamentos.errors.saidaAssigned', {
          codigo: saida.codigo || '',
          slot: formatSlotRef(other),
        }) ||
          `A saída ${saida.codigo || ''} já está agendada em ${formatSlotRef(other)}.`
      );
    }
  }

  // Transporte só herda do mesmo carregamento (escopo); no Encaixe novo, começa vazio.
  const transporteSource = scoped[0] || (scopeSaidaIds instanceof Set ? null : noSlot[0]);
  const transporte = {
    transportadora: transporteSource?.transportadora || null,
    motorista: transporteSource?.motorista || null,
    placa: transporteSource?.placa || null,
  };

  try {
    for (const row of scoped) {
      if (!selectedIds.has(String(row.saida_id))) {
        await entities.agendamentosCarregamento.update(row.id, { status: 'cancelado' });
      }
    }

    for (const saida of selected) {
      if (existingBySaida.has(String(saida.id))) continue;
      // Já estava no slot em outro carregamento do Encaixe? Não duplicar.
      const alreadyInSlot = noSlot.find(
        (row) => String(row.saida_id) === String(saida.id)
      );
      if (alreadyInSlot) continue;
      await entities.agendamentosCarregamento.create({
        ...bookingPayload({ dateIso, horario, tipo, saida, user, observacao }),
        ...transporte,
      });
    }

    // Mantém a data programada da saída alinhada ao slot agendado.
    await Promise.all(
      selected.map((saida) =>
        entities.saidas.update(saida.id, { data_programada: dateIso })
      )
    );

    // Alerta "Novo" só para módulos ainda pendentes de validação operacional.
    await Promise.all(
      selected.map((saida) => notifyAgendamentoSePendenteValidacao(saida))
    );
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new Error(
        t?.('painel.comercial.agendamentos.errors.conflict') ||
          'Este horário ou saída acabou de ser ocupado. Atualize a grade e tente novamente.'
      );
    }
    throw err;
  }
}

export async function rescheduleSaidaAgendamento({
  saida,
  dateIso,
  horario,
  tipo = 'regular',
  user,
  t,
}) {
  if (!saida?.id || !dateIso || !horario) throw new Error('Agendamento inválido.');

  const ativos = (await entities.agendamentosCarregamento.filter({ status: 'agendado' })) || [];
  const current = ativos.find((row) => String(row.saida_id) === String(saida.id));
  const sameSlot =
    current &&
    String(current.data).slice(0, 10) === dateIso &&
    current.horario === horario;
  if (sameSlot) return current;
  assertHorarioAgendavel(dateIso, horario, t);

  const concluidos = (
    (await entities.agendamentosCarregamento.filter({
      status: 'concluido',
      data: dateIso,
      horario,
    })) || []
  ).filter((row) => String(row.data).slice(0, 10) === dateIso && row.horario === horario);

  const isEncaixe = tipo === 'encaixe' || horario === ENCAIXE_HORARIO;

  if (concluidos.length > 0 && !isEncaixe) {
    throw new Error(
      t?.('painel.comercial.agendamentos.errors.slotCarregado') ||
        'Este horário já foi carregado e não pode ser reagendado.'
    );
  }

  // Horário regular: não move para slot que já tem outra saída.
  if (!isEncaixe) {
    const occupiedByOther = ativos.find(
      (row) =>
        String(row.data).slice(0, 10) === dateIso &&
        row.horario === horario &&
        String(row.saida_id) !== String(saida.id)
    );
    if (occupiedByOther) {
      throw new Error(
        t?.('painel.comercial.agendamentos.errors.slotOccupied', {
          codigo: occupiedByOther.saida_codigo || '',
        }) ||
          `Este horário já possui a saída ${occupiedByOther.saida_codigo || ''} agendada.`
      );
    }
  }

  if (current) {
    await entities.agendamentosCarregamento.update(current.id, {
      data: dateIso,
      horario,
      tipo: isEncaixe ? 'encaixe' : 'regular',
    });
    await entities.saidas.update(saida.id, { data_programada: dateIso });
    await notifyAgendamentoSePendenteValidacao(saida);
    return;
  }

  await bookSlotSaidas({
    dateIso,
    horario,
    tipo: isEncaixe ? 'encaixe' : 'regular',
    saidas: [saida],
    user,
    t,
    // Encaixe novo: card isolado, sem sincronizar os demais.
    scopeSaidaIds: isEncaixe ? new Set() : null,
  });
}

export async function releaseSlotBookings(bookings) {
  const list = normalizeBookings(bookings);
  if (list.length === 0) throw new Error('Agendamento inválido.');
  await Promise.all(
    list.map((row) =>
      entities.agendamentosCarregamento.update(row.id, { status: 'cancelado' })
    )
  );
}

/**
 * Cancela o agendamento ativo da saída (status → cancelado).
 * Opcionalmente zera `data_programada` para a listagem voltar a "Pendente".
 */
export async function cancelSaidaAgendamento({
  saida,
  clearDataProgramada = true,
} = {}) {
  if (!saida?.id) throw new Error('Saída inválida.');

  const ativos =
    (await entities.agendamentosCarregamento.filter({ status: 'agendado' })) ||
    [];
  const current = ativos.filter(
    (row) => String(row.saida_id) === String(saida.id)
  );
  if (current.length > 0) {
    await releaseSlotBookings(current);
  }

  if (clearDataProgramada) {
    await entities.saidas.update(saida.id, { data_programada: null });
  }
}

export function normalizePlaca(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

/** Nome de transportadora/motorista sempre em maiúsculas, sem espaços extras. */
export function normalizeNomeTransporte(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleUpperCase('pt-BR');
}

const SUGESTOES_PAGE_SIZE = 1000;
const SUGESTOES_MAX_PAGES = 10;

/**
 * Nomes de transportadoras e motoristas já registrados nos agendamentos
 * (únicos, em maiúsculas e ordenados) para alimentar as listas suspensas.
 */
export async function listTransporteSugestoes() {
  assertConfigured('t_agendamentos_carregamento.listTransporteSugestoes');

  const transportadoras = new Set();
  const motoristas = new Set();

  for (let page = 0; page < SUGESTOES_MAX_PAGES; page += 1) {
    const from = page * SUGESTOES_PAGE_SIZE;
    const { data, error } = await chemflowSupabase
      .from('t_agendamentos_carregamento')
      .select('transportadora, motorista')
      .or('transportadora.not.is.null,motorista.not.is.null')
      .order('id', { ascending: true })
      .range(from, from + SUGESTOES_PAGE_SIZE - 1);

    if (error) {
      throw new Error(
        `[ChemFlow:t_agendamentos_carregamento.listTransporteSugestoes] ${error.message || 'Erro desconhecido'}`
      );
    }

    for (const row of data || []) {
      const transportadora = normalizeNomeTransporte(row.transportadora);
      const motorista = normalizeNomeTransporte(row.motorista);
      if (transportadora) transportadoras.add(transportadora);
      if (motorista) motoristas.add(motorista);
    }

    if ((data || []).length < SUGESTOES_PAGE_SIZE) break;
  }

  const sortPtBr = (a, b) => a.localeCompare(b, 'pt-BR');
  return {
    transportadoras: [...transportadoras].sort(sortPtBr),
    motoristas: [...motoristas].sort(sortPtBr),
  };
}

export function hasTransporte(booking) {
  if (!booking) return false;
  return Boolean(
    String(booking.transportadora || '').trim() ||
      String(booking.motorista || '').trim() ||
      String(booking.placa || '').trim()
  );
}

function isUuid(value) {
  return UUID_RE.test(String(value || '').trim());
}

function uniqueIds(values) {
  return [
    ...new Set(
      (values || []).map((value) => String(value || '').trim()).filter(isUuid)
    ),
  ];
}

function throwTransporteError(error) {
  const detail = [error?.details, error?.hint].filter(Boolean).join(' — ');
  const message = error?.message || 'Erro desconhecido';
  throw new Error(
    `[ChemFlow:t_agendamentos_carregamento.update] ${message}${detail ? ` (${detail})` : ''}`
  );
}

/**
 * Atualiza transporte sem `.single()`.
 * O PostgREST responde "Cannot coerce the result to a single JSON object"
 * quando o PATCH não devolve exatamente uma linha (0 ou várias). Pedir só
 * `id` e aceitar a lista evita o erro e ainda confirma quantas linhas mudaram.
 */
async function patchTransporte(applyFilters, patch) {
  let query = chemflowSupabase.from('t_agendamentos_carregamento').update(patch);
  query = applyFilters(query);
  const { data, error } = await query.select('id');
  if (error) throwTransporteError(error);
  return Array.isArray(data) ? data : [];
}

export async function updateTransporte({
  bookings,
  agendamentoId,
  transportadora,
  motorista,
  placa,
}) {
  const list = normalizeBookings(bookings);
  const ids = uniqueIds([...list.map((row) => row.id), agendamentoId]);
  const saidaIds = uniqueIds(list.map((row) => row.saida_id));
  const codigos = [
    ...new Set(list.map((row) => String(row.saida_codigo || '').trim()).filter(Boolean)),
  ];
  const slot = list.find((row) => row?.data && row?.horario) || list[0] || {};
  const dataIso = String(slot.data || '').slice(0, 10);
  const horario = String(slot.horario || '').trim();

  if (ids.length === 0 && saidaIds.length === 0 && codigos.length === 0) {
    throw new Error('Agendamento inválido.');
  }

  const transportadoraNorm = normalizeNomeTransporte(transportadora);
  const motoristaNorm = normalizeNomeTransporte(motorista);
  const placaNorm = normalizePlaca(placa);

  // Campos opcionais: permite limpar e salvar vazio para corrigir dados.
  const patch = {
    transportadora: transportadoraNorm || null,
    motorista: motoristaNorm || null,
    placa: placaNorm || null,
  };

  const ativos = ['agendado', 'concluido'];
  let updated = [];
  if (ids.length > 0) {
    updated = await patchTransporte((query) => query.in('id', ids), patch);
  }
  // O card pode estar com um id que não é o da linha (ou a linha mudou).
  // O slot da saída continua identificando o agendamento visível.
  if (updated.length === 0 && saidaIds.length > 0) {
    updated = await patchTransporte((query) => {
      let next = query.in('saida_id', saidaIds).in('status', ativos);
      if (dataIso) next = next.eq('data', dataIso);
      if (horario) next = next.eq('horario', horario);
      return next;
    }, patch);
  }
  if (updated.length === 0 && codigos.length > 0 && dataIso && horario) {
    updated = await patchTransporte(
      (query) =>
        query
          .in('saida_codigo', codigos)
          .eq('data', dataIso)
          .eq('horario', horario)
          .in('status', ativos),
      patch
    );
  }
  if (updated.length === 0) {
    throw new Error(
      'Não foi possível salvar o transporte deste agendamento. Atualize a grade e tente novamente.'
    );
  }
}

/** Horário atual em America/Sao_Paulo no formato HH:MM. */
export function nowBrasiliaHHMM(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const hour = parts.find((p) => p.type === 'hour')?.value || '00';
  const minute = parts.find((p) => p.type === 'minute')?.value || '00';
  // en-GB pode retornar "24" em meia-noite em alguns ambientes
  const h = hour === '24' ? '00' : hour;
  return `${h}:${minute}`;
}

export function normalizeHoraHHMM(value) {
  const raw = String(value || '').trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Data YYYY-MM-DD no fuso America/Sao_Paulo.
 */
export function isoDateInBrasilia(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  if (!y || !m || !d) return null;
  return `${y}-${m}-${d}`;
}

function combineDateAndTime(isoDate, hhmm) {
  const date = String(isoDate || '').slice(0, 10);
  const time = normalizeHoraHHMM(hhmm);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !time) return null;
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return new Date(y, mo - 1, d, h, mi, 0, 0);
}

/**
 * Conclui o carregamento do(s) agendamento(s) do horário.
 * O horário permanece na grade como "carregado" (status = concluido).
 */
export async function concluirCarregamento({
  bookings,
  horaCarregamento,
  dataCarregamento,
  justificativa,
  quantidadesCarregadas,
  operador,
  user,
  t,
}) {
  const list = normalizeBookings(bookings);
  const ids = list.map((row) => row.id).filter(Boolean);
  if (ids.length === 0) throw new Error('Agendamento inválido.');

  if (!isChecklistValidado(list)) {
    throw new Error(
      t?.('painel.comercial.agendamentos.checklist.concluirBlockedHint') ||
        'Preencha e valide o checklist antes de concluir o carregamento.'
    );
  }

  const hora = normalizeHoraHHMM(horaCarregamento);
  if (!hora) {
    throw new Error(
      t?.('painel.comercial.agendamentos.errors.horaCarregamento') ||
        'Informe um horário de carregamento válido.'
    );
  }

  const dataIso = String(dataCarregamento || list[0]?.data || todayISO()).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataIso)) {
    throw new Error(
      t?.('painel.comercial.agendamentos.errors.dataCarregamento') ||
        'Informe uma data de carregamento válida.'
    );
  }

  const operadorNome = String(operador?.nome || '').trim();
  const operadorId = String(operador?.id || '').trim();
  if (!operadorNome) {
    throw new Error(
      t?.('painel.comercial.agendamentos.concluir.operadorRequired') ||
        'Selecione o operador responsável pelo carregamento.'
    );
  }

  const dataAgendada = String(list[0]?.data || '').slice(0, 10);
  const atrasado = isCarregamentoAtrasado({
    horarioAgendado: list[0]?.horario,
    horaCarregamento: hora,
    dataAgendada,
    dataCarregamento: dataIso,
  });

  if (atrasado) {
    const responsavel = String(justificativa?.responsavel || '').trim();
    const motivo = normalizeMotivoAtraso(justificativa?.motivo);
    const responsavelOk = JUSTIFICATIVA_ATRASO_RESPONSAVEIS.some((o) => o.value === responsavel);
    if (!responsavelOk || !motivo) {
      throw new Error(
        t?.('painel.comercial.agendamentos.justificativa.required') ||
          'Informe a justificativa do atraso.'
      );
    }
  }

  const grupoId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : null;

  const saidaIds = [
    ...new Set(list.map((row) => row.saida_id).filter(Boolean)),
  ];
  for (const saidaId of saidaIds) {
    const qtds = quantidadesCarregadas?.[saidaId] || null;
    await rpcAbaterReservasSaida(saidaId, qtds, 'carregamento');
  }

  const patch = {
    status: 'concluido',
    hora_carregamento: hora,
    data_carregamento: dataIso,
    operador_conclusao_id: operadorId || toUserIdText(user?.id),
    operador_conclusao_nome: operadorNome,
    justificativa_atraso_responsavel: atrasado
      ? String(justificativa.responsavel).trim()
      : null,
    justificativa_atraso_motivo: atrasado ? normalizeMotivoAtraso(justificativa.motivo) : null,
    ...(grupoId ? { grupo_conclusao_id: grupoId } : {}),
  };
  await Promise.all(ids.map((id) => entities.agendamentosCarregamento.update(id, patch)));
}

/**
 * Atualiza data/hora/operador/justificativa de um carregamento já concluído.
 * Não altera status nem reserva de estoque.
 */
export async function atualizarDadosCarregamento({
  bookings,
  horaCarregamento,
  dataCarregamento,
  justificativa,
  operador,
  user,
  t,
}) {
  const list = normalizeBookings(bookings);
  const ids = list.map((row) => row.id).filter(Boolean);
  if (ids.length === 0) throw new Error('Agendamento inválido.');

  const notConcluido = list.find((row) => row.status !== 'concluido');
  if (notConcluido) {
    throw new Error(
      t?.('painel.logistica.carregamentos.editNotConcluido') ||
        'Só é possível editar carregamentos já concluídos.'
    );
  }

  const hora = normalizeHoraHHMM(horaCarregamento);
  if (!hora) {
    throw new Error(
      t?.('painel.comercial.agendamentos.errors.horaCarregamento') ||
        'Informe um horário de carregamento válido.'
    );
  }

  const dataIso = String(dataCarregamento || list[0]?.data || todayISO()).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataIso)) {
    throw new Error(
      t?.('painel.comercial.agendamentos.errors.dataCarregamento') ||
        'Informe uma data de carregamento válida.'
    );
  }

  const operadorNome = String(operador?.nome || '').trim();
  const operadorId = String(operador?.id || '').trim();
  if (!operadorNome) {
    throw new Error(
      t?.('painel.comercial.agendamentos.concluir.operadorRequired') ||
        'Selecione o operador responsável pelo carregamento.'
    );
  }

  const dataAgendada = String(list[0]?.data || '').slice(0, 10);
  const atrasado = isCarregamentoAtrasado({
    horarioAgendado: list[0]?.horario,
    horaCarregamento: hora,
    dataAgendada,
    dataCarregamento: dataIso,
  });

  let justificativaResponsavel = null;
  let justificativaMotivo = null;
  if (atrasado) {
    const responsavel = String(justificativa?.responsavel || '').trim();
    const motivo = normalizeMotivoAtraso(justificativa?.motivo);
    const responsavelOk = JUSTIFICATIVA_ATRASO_RESPONSAVEIS.some((o) => o.value === responsavel);
    if (!responsavelOk || !motivo) {
      throw new Error(
        t?.('painel.comercial.agendamentos.justificativa.required') ||
          'Informe a justificativa do atraso.'
      );
    }
    justificativaResponsavel = responsavel;
    justificativaMotivo = motivo;
  }

  const patch = {
    hora_carregamento: hora,
    data_carregamento: dataIso,
    operador_conclusao_id: operadorId || toUserIdText(user?.id),
    operador_conclusao_nome: operadorNome,
    justificativa_atraso_responsavel: justificativaResponsavel,
    justificativa_atraso_motivo: justificativaMotivo,
  };
  await Promise.all(ids.map((id) => entities.agendamentosCarregamento.update(id, patch)));
  return patch;
}

export async function submitCarregamentoChecklist({ bookings, respostas, user, t }) {
  // Aceita payload v2 ({ version, items }) ou array legado
  const payload =
    respostas && typeof respostas === 'object' && !Array.isArray(respostas)
      ? respostas
      : Array.isArray(respostas) && respostas.length > 0
        ? { version: 1, items: [], legacy_answers: respostas }
        : null;

  if (!payload) {
    throw new Error(
      t?.('painel.comercial.agendamentos.checklist.submitError') ||
        'Não foi possível salvar o checklist.'
    );
  }

  return saveCarregamentoChecklistProgress({
    bookings,
    payload,
    user,
    t,
    markValidated: payload.version === 1 || (payload.items || []).every((it) => it.status === 'aprovado'),
  });
}

/**
 * Reverte a expedição: apaga horário/operador de carregamento e volta o slot
 * para "agendado" (card deixa de aparecer como carregado; saída volta a ser editável).
 * A conferência permanece: respostas, fotos, operador e liberação do checklist.
 */
export async function reverterCarregamento({ bookings }) {
  const list = normalizeBookings(bookings);
  const ids = list.map((row) => row.id).filter(Boolean);
  if (ids.length === 0) throw new Error('Agendamento inválido.');

  const saidaIds = [...new Set(list.map((row) => row.saida_id).filter(Boolean))];
  for (const saidaId of saidaIds) {
    await rpcEstornarReservasSaida(saidaId, 'carregamento');
  }

  const patch = {
    status: 'agendado',
    hora_carregamento: null,
    data_carregamento: null,
    operador_conclusao_id: null,
    operador_conclusao_nome: null,
    grupo_conclusao_id: null,
    justificativa_atraso_responsavel: null,
    justificativa_atraso_motivo: null,
  };
  await Promise.all(ids.map((id) => entities.agendamentosCarregamento.update(id, patch)));
}

/** Colunas mínimas para apuração de faturamento embalados. */
export const FATURAMENTO_AGENDAMENTO_SELECT =
  'id,status,saida_id,data,data_carregamento,updated_at,hora_carregamento';

const CONCLUIDOS_PAGE_SIZE = 150;
const CONCLUIDOS_MAX_PAGES = 100;
const SAIDA_ID_IN_BATCH = 80;

/**
 * Busca apenas `checklist_respostas` de um agendamento sob demanda (evita
 * transferir JSONB pesado nas listagens).
 * @param {string|number} id
 */
export async function getAgendamentoChecklistRespostas(id) {
  if (!id) return null;
  assertConfigured('t_agendamentos_carregamento.getChecklist');

  let lastError = null;
  for (let attempt = 0; attempt < CHECKLIST_SAVE_ATTEMPTS; attempt += 1) {
    const { data, error } = await chemflowSupabase
      .from('t_agendamentos_carregamento')
      .select('checklist_respostas')
      .eq('id', id)
      .maybeSingle();
    if (!error) return data?.checklist_respostas ?? null;
    lastError = error;
    if (!isChecklistRetryableError(error) || attempt === CHECKLIST_SAVE_ATTEMPTS - 1) {
      break;
    }
    await waitMs(700 * (attempt + 1));
  }

  throw new Error(
    `[ChemFlow:t_agendamentos_carregamento.getChecklist] ${lastError?.message || 'Erro desconhecido'}`
  );
}

/**
 * Completa `checklist_respostas` só nos agendamentos que ainda não trouxeram o JSONB.
 * A grade lista sem essa coluna para o reload não competir com o save.
 */
export async function hydrateChecklistBookings(bookings) {
  const list = normalizeBookings(bookings);
  return Promise.all(
    list.map(async (row) => {
      if (!row?.id || row.checklist_respostas !== undefined) return row;
      const checklist_respostas = await getAgendamentoChecklistRespostas(row.id);
      return { ...row, checklist_respostas };
    })
  );
}

/**
 * Lista agendamentos concluídos (paginado).
 * Prefira passar `from`/`to` (YYYY-MM-DD) e/ou `saidaIds` para evitar timeout.
 * @param {{
 *   from?: string,
 *   to?: string,
 *   select?: string,
 *   saidaIds?: Array<string|number>,
 * }} [options]
 */
export async function listAgendamentosConcluidos(options = {}) {
  assertConfigured('t_agendamentos_carregamento.listConcluidos');
  const from = String(options.from || '').slice(0, 10);
  const to = String(options.to || '').slice(0, 10);
  const select = options.select || AGENDAMENTOS_GRADE_SELECT;
  const saidaIds = [
    ...new Set(
      (options.saidaIds || [])
        .map((id) => String(id || '').trim())
        .filter(Boolean)
    ),
  ];

  if (options.saidaIds && saidaIds.length === 0) return [];

  const fetchPage = async (extraFilter) => {
    const rows = [];
    for (let page = 0; page < CONCLUIDOS_MAX_PAGES; page += 1) {
      const start = page * CONCLUIDOS_PAGE_SIZE;
      let builder = chemflowSupabase
        .from('t_agendamentos_carregamento')
        .select(select)
        .eq('status', 'concluido')
        .order('data', { ascending: false })
        .order('hora_carregamento', { ascending: false })
        .range(start, start + CONCLUIDOS_PAGE_SIZE - 1);

      // Filtra pela data do slot (coluna indexada); a UI ainda pode refinar por data_carregamento.
      if (from) builder = builder.gte('data', from);
      if (to) builder = builder.lte('data', to);
      if (typeof extraFilter === 'function') {
        builder = extraFilter(builder);
      }

      const { data, error } = await builder;
      if (error) {
        throw new Error(
          `[ChemFlow:t_agendamentos_carregamento.listConcluidos] ${error.message || 'Erro desconhecido'}`
        );
      }
      const chunk = data || [];
      rows.push(...chunk);
      if (chunk.length < CONCLUIDOS_PAGE_SIZE) break;
    }
    return rows;
  };

  if (saidaIds.length === 0) {
    return fetchPage();
  }

  // PostgREST limita o tamanho da URL — consulta em lotes de saida_id.
  const rows = [];
  for (let i = 0; i < saidaIds.length; i += SAIDA_ID_IN_BATCH) {
    const batch = saidaIds.slice(i, i + SAIDA_ID_IN_BATCH);
    const part = await fetchPage((builder) => builder.in('saida_id', batch));
    rows.push(...part);
  }
  return rows;
}

/**
 * @deprecated Prefer `@transbordo/lib/saidaExpedicao` — reexport para compatibilidade.
 */
export {
  listSaidaIdsExpedidas,
  isSaidaExpedida,
} from '@transbordo/lib/saidaExpedicao';

/**
 * Limite do agendamento = data + horário do slot (+29 min da janela).
 * Carregar antes ou dentro da janela = dentro; depois = fora.
 * Encaixe: sem horário fixo — atraso só pela data (data carregamento > data agendada).
 */
export function getStatusPontualidade(
  horarioAgendado,
  horaCarregamento,
  { dataAgendada, dataCarregamento } = {}
) {
  const dataAgendadaIso = String(dataAgendada || '').slice(0, 10);
  const dataCarregamentoIso = String(dataCarregamento || dataAgendada || '').slice(0, 10);

  if (horarioAgendado === ENCAIXE_HORARIO) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataAgendadaIso) || !/^\d{4}-\d{2}-\d{2}$/.test(dataCarregamentoIso)) {
      return 'dentro';
    }
    return dataCarregamentoIso > dataAgendadaIso ? 'fora' : 'dentro';
  }

  if (!horaCarregamento) return 'fora';

  const scheduledStart = combineDateAndTime(dataAgendadaIso, horarioAgendado);
  const actual = combineDateAndTime(
    dataCarregamentoIso || dataAgendadaIso,
    horaCarregamento
  );

  if (scheduledStart && actual) {
    const windowEnd = new Date(scheduledStart.getTime() + 29 * 60 * 1000);
    return actual.getTime() <= windowEnd.getTime() ? 'dentro' : 'fora';
  }

  const start = timeToMinutes(horarioAgendado);
  if (!Number.isFinite(start)) return 'fora';
  const windowEnd = start + 29;
  const actualMins = timeToMinutes(horaCarregamento);
  if (!Number.isFinite(actualMins)) return 'fora';
  return actualMins <= windowEnd ? 'dentro' : 'fora';
}

/** True quando o carregamento informado está em atraso em relação ao agendamento. */
export function isCarregamentoAtrasado({
  horarioAgendado,
  horaCarregamento,
  dataAgendada,
  dataCarregamento,
} = {}) {
  return (
    getStatusPontualidade(horarioAgendado, horaCarregamento, {
      dataAgendada,
      dataCarregamento,
    }) === 'fora'
  );
}

export const JUSTIFICATIVA_ATRASO_RESPONSAVEIS = [
  { value: 'cliente', labelKey: 'painel.comercial.agendamentos.justificativa.responsaveis.cliente' },
  { value: 'intertank', labelKey: 'painel.comercial.agendamentos.justificativa.responsaveis.intertank' },
];

/** Motivos legados (chave i18n) — usados só para exibir histórico antigo. */
export const JUSTIFICATIVA_ATRASO_MOTIVOS = [
  { value: 'nota_fiscal', labelKey: 'painel.comercial.agendamentos.justificativa.motivos.notaFiscal' },
  {
    value: 'divergencias_conferencia',
    labelKey: 'painel.comercial.agendamentos.justificativa.motivos.divergencias',
  },
  { value: 'empilhadeira', labelKey: 'painel.comercial.agendamentos.justificativa.motivos.empilhadeira' },
  {
    value: 'aguardando_carreta',
    labelKey: 'painel.comercial.agendamentos.justificativa.motivos.aguardandoCarreta',
  },
];

/**
 * Textos padrão (maiúsculas) enquanto t_justificativas_atraso não existir.
 * Cadastro editável: Painel → Configuração → Justificativas Atraso - logística.
 */
export const JUSTIFICATIVA_ATRASO_MOTIVOS_FALLBACK = Object.freeze([
  'NOTA FISCAL',
  'DIVERGÊNCIAS DE CONFERÊNCIA',
  'EMPILHADEIRA',
  'AGUARDANDO CARRETA',
]);

const MOTIVO_ATRASO_MAX_LENGTH = 200;

/** Mantém a digitação em maiúsculas sem apagar o espaço entre palavras. */
export function toMotivoAtrasoInput(value) {
  return String(value || '')
    .replace(/^\s+/, '')
    .replace(/\s+/g, ' ')
    .toLocaleUpperCase('pt-BR')
    .slice(0, MOTIVO_ATRASO_MAX_LENGTH);
}

/** Motivo livre do atraso, sempre em maiúsculas e sem espaços extras. */
export function normalizeMotivoAtraso(value) {
  return toMotivoAtrasoInput(value).trim();
}

/** Pontualidade de um registro de agendamento concluído. */
export function getAgendamentoPontualidade(agendamento) {
  if (!agendamento || agendamento.status !== 'concluido') return null;
  const dataAgendada = String(agendamento.data || '').slice(0, 10);
  const dataCarregamento =
    (agendamento.data_carregamento && String(agendamento.data_carregamento).slice(0, 10)) ||
    dataAgendada;
  return getStatusPontualidade(agendamento.horario, agendamento.hora_carregamento, {
    dataAgendada,
    dataCarregamento,
  });
}

export function formatJustificativaAtrasoResponsavel(value, t) {
  const key = String(value || '').trim();
  if (!key) return '';
  const opt = JUSTIFICATIVA_ATRASO_RESPONSAVEIS.find((o) => o.value === key);
  return opt ? t(opt.labelKey) : key;
}

export function formatJustificativaAtrasoMotivo(value, t) {
  const key = String(value || '').trim();
  if (!key) return '';
  const opt = JUSTIFICATIVA_ATRASO_MOTIVOS.find((o) => o.value === key);
  return opt ? t(opt.labelKey) : key;
}

/** Contagem de produtos distintos: "01 produto", "02 produtos". */
export function produtosCountLabel(saidas = [], t) {
  const distinct = new Map();
  for (const saida of saidas || []) {
    for (const item of saida?.itens || []) {
      const key = item.produto_id || item.produto_nome;
      if (!key) continue;
      if (!distinct.has(key)) distinct.set(key, true);
    }
  }
  const count = distinct.size;
  if (count === 0) return '—';
  const padded = String(count).padStart(2, '0');
  if (count === 1) {
    return t?.('painel.logistica.carregamentos.produtoCountOne', { count: padded }) || `${padded} produto`;
  }
  return (
    t?.('painel.logistica.carregamentos.produtoCountMany', { count: padded }) ||
    `${padded} produtos`
  );
}

export function saidasCodigosLabel(bookings = []) {
  const codes = [
    ...new Set(
      normalizeBookings(bookings)
        .map((b) => b.saida_codigo)
        .filter(Boolean)
    ),
  ];
  if (codes.length === 0) return '—';
  return codes.join(' - ');
}

export function clientesLabelFromBookings(bookings = []) {
  const names = [
    ...new Set(
      normalizeBookings(bookings)
        .map((b) => b.cliente_nome)
        .filter(Boolean)
    ),
  ];
  if (names.length === 0) return '—';
  return names.join(' · ');
}

/**
 * Agrupa linhas concluídas do mesmo carregamento (mesmo grupo / slot + horário).
 * @returns {Array<{ id: string, bookings: object[], data: string, horario: string, hora_carregamento: string, transportadora: string|null, motorista: string|null, placa: string|null, operador_nome: string, pontualidade: 'dentro'|'fora' }>}
 */
export function groupCarregamentosConcluidos(agendamentos = []) {
  const groups = new Map();

  for (const row of agendamentos || []) {
    if (!row || row.status !== 'concluido') continue;
    const data = String(row.data).slice(0, 10);
    const key =
      row.grupo_conclusao_id ||
      `${data}|${row.horario}|${row.hora_carregamento || ''}|${row.transportadora || ''}|${row.motorista || ''}|${row.placa || ''}`;

    if (!groups.has(key)) {
      groups.set(key, {
        id: key,
        bookings: [],
        data,
        horario: row.horario,
        hora_carregamento: row.hora_carregamento || null,
        data_carregamento:
          (row.data_carregamento && String(row.data_carregamento).slice(0, 10)) ||
          isoDateInBrasilia(row.updated_at) ||
          data,
        transportadora: row.transportadora || null,
        motorista: row.motorista || null,
        placa: row.placa || null,
        operador_nome: row.operador_conclusao_nome || row.usuario_nome || '—',
        updated_at: row.updated_at || null,
      });
    }
    const group = groups.get(key);
    group.bookings.push(row);
    if (!group.operador_nome || group.operador_nome === '—') {
      group.operador_nome = row.operador_conclusao_nome || row.usuario_nome || '—';
    }
    if (row.updated_at && (!group.updated_at || row.updated_at > group.updated_at)) {
      group.updated_at = row.updated_at;
      if (!row.data_carregamento) {
        group.data_carregamento = isoDateInBrasilia(row.updated_at) || group.data_carregamento;
      }
    }
    if (row.data_carregamento) {
      group.data_carregamento = String(row.data_carregamento).slice(0, 10);
    }
  }

  const rows = [...groups.values()].map((group) => ({
    ...group,
    codesLabel: saidasCodigosLabel(group.bookings),
    clientesLabel: clientesLabelFromBookings(group.bookings),
    pontualidade: getStatusPontualidade(group.horario, group.hora_carregamento, {
      dataAgendada: group.data,
      dataCarregamento: group.data_carregamento,
    }),
  }));

  rows.sort((a, b) => {
    // Mais recente primeiro: data/hora reais do carregamento
    const dataA = String(a.data_carregamento || a.data || '').slice(0, 10);
    const dataB = String(b.data_carregamento || b.data || '').slice(0, 10);
    const dataCmp = dataB.localeCompare(dataA);
    if (dataCmp !== 0) return dataCmp;

    const ha = timeToMinutes(a.hora_carregamento || '00:00');
    const hb = timeToMinutes(b.hora_carregamento || '00:00');
    if (Number.isFinite(hb) && Number.isFinite(ha) && hb !== ha) return hb - ha;

    // Desempate: conclusão mais recente no banco
    return String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
  });

  return rows;
}

export function formatSlotRef(row) {
  if (!row) return '—';
  const data = formatDateBR(row.data);
  const hora = row.horario === ENCAIXE_HORARIO ? 'Encaixe' : row.horario;
  return `${data} ${hora}`;
}

export function formatDateBR(iso) {
  if (!iso) return '—';
  const d = parseISODate(iso);
  return d.toLocaleDateString('pt-BR');
}
