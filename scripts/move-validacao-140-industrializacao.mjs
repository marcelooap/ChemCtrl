/**
 * Move exclusivamente a OT pendente 140 do SISBRAX ACE 75, sem aprová-la.
 * Consulta: node --env-file=.env scripts/move-validacao-140-industrializacao.mjs
 * Aplicação: mesmo comando com --apply.
 */
import { createClient } from "@supabase/supabase-js";
import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

const ID = "7e7d32d8-2e99-42bd-b833-ec6a744bfc45";
const NUMERO = 140;
const PRODUTO = "SISBRAX ACE 75";
const CLIENTE = "VIBRA ENERGIA";
const CODIGO_IND = "01023175";
const TABELA_TB = "t_transbordo_validacoes";
const TABELA_IND = "ind_validacoes";
const apply = process.argv.includes("--apply");
const db = createClient(
  process.env.VITE_CHEMFLOW_SUPABASE_URL || process.env.VITE_SUPABASE_URL,
  process.env.VITE_CHEMFLOW_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
  { auth: { persistSession: false } }
);

async function dataOf(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

function getRow(table, id = ID) {
  return dataOf(db.from(table).select("*").eq("id", id).maybeSingle());
}

function sameOrder(row) {
  return row?.id === ID && row.numero === NUMERO && row.produto_nome === PRODUTO &&
    row.cliente_nome === CLIENTE && row.tipo === "granel_transbordo" &&
    row.lote === "261201-350";
}

let [source, target] = await Promise.all([getRow(TABELA_TB), getRow(TABELA_IND)]);
if (target && (!sameOrder(target) || target.transbordo_payload?.produto_acabado_industrializacao !== true)) {
  throw new Error("O ID de destino pertence a uma validação diferente.");
}
if (!source && target?.status === "pendente") {
  console.log("OT 140 já está pendente na Industrialização.");
  process.exit(0);
}
if (source && (!sameOrder(source) || source.entrada_id || source.transbordo_id)) {
  throw new Error("A origem não corresponde à OT pendente sem movimentação.");
}
if (target && (target.status !== "processando" || target.entrada_id || target.transbordo_id)) {
  throw new Error("A validação de destino não está na etapa de reclassificação.");
}
if ((!source && !target) || (source && source.status !== (target ? "processando" : "pendente"))) {
  throw new Error("A validação não está disponível para reclassificação.");
}

const collision = await dataOf(db.from(TABELA_IND).select("id").eq("numero", NUMERO).maybeSingle());
if (collision && collision.id !== ID) throw new Error("O número 140 está em uso na Industrialização.");

if (!apply) {
  console.log("OT 140 disponível para mover; nenhuma alteração feita.");
  process.exit(0);
}

if (!target) {
  const claimed = await dataOf(db.from(TABELA_TB).update({ status: "processando" })
    .eq("id", ID).eq("status", "pendente").eq("updated_at", source.updated_at)
    .select("*").maybeSingle());
  if (!claimed) throw new Error("A OT 140 foi alterada por outra sessão; nenhuma cópia criada.");
  source = claimed;
  try {
    target = await dataOf(db.from(TABELA_IND).insert({
      id: ID,
      numero: NUMERO,
      status: "processando",
      tipo: source.tipo,
      data: source.data,
      cliente_nome: source.cliente_nome,
      produto_nome: source.produto_nome,
      produto_codigo: CODIGO_IND,
      lote: source.lote,
      quantidade: source.quantidade,
      unidade_medida: source.unidade_medida,
      origem_tipo: source.origem_tipo,
      entrada_payload: source.granel_payload,
      transbordo_payload: {
        ...source.transbordo_payload,
        produto_acabado_industrializacao: true,
      },
      criado_por_id: source.criado_por_id,
      criado_por_nome: source.criado_por_nome,
      created_date: source.created_at,
    }).select("*").single());
  } catch (error) {
    if (!(await getRow(TABELA_IND))) {
      await dataOf(db.from(TABELA_TB).update({ status: "pendente" })
        .eq("id", ID).eq("status", "processando").eq("updated_at", source.updated_at));
    }
    throw error;
  }
}

if (source) {
  const removed = await dataOf(db.from(TABELA_TB).delete()
    .eq("id", ID).eq("status", "processando").eq("updated_at", source.updated_at)
    .select("id").maybeSingle());
  if (!removed && await getRow(TABELA_TB)) {
    throw new Error("Não foi possível retirar a ordem da fila de Transbordo.");
  }
}

const pending = await dataOf(db.from(TABELA_IND).update({ status: "pendente" })
  .eq("id", target.id).eq("status", "processando").select("numero,status").maybeSingle());
if (!pending) throw new Error("Não foi possível liberar a validação industrial como pendente.");
console.log(`OT ${pending.numero} movida para Industrialização, status ${pending.status}.`);
