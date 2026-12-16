/**
 * Diagnóstico somente leitura da tabela estoque_produtos para planejamento
 * da reestruturação (Seção 5). Não realiza nenhuma escrita no banco.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { enforceMainTesteIsolationOrExit } from './lib/testSupabaseGuard.mjs';
enforceMainTesteIsolationOrExit();

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const text = fs.readFileSync(filePath, 'utf8');
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    env[key] = val;
  }
  return env;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...loadEnv(path.join(root, '.env')), ...process.env };
const url = env.VITE_CHEMFLOW_SUPABASE_URL;
const key = env.VITE_CHEMFLOW_SUPABASE_ANON_KEY;

if (!url || !key) {
  console.error('Faltam VITE_CHEMFLOW_SUPABASE_URL ou VITE_CHEMFLOW_SUPABASE_ANON_KEY no .env');
  process.exit(1);
}

const headers = { apikey: key, Authorization: `Bearer ${key}` };

async function fetchAllRows() {
  const pageSize = 1000;
  let from = 0;
  const rows = [];
  for (;;) {
    const res = await fetch(
      `${url}/rest/v1/estoque_produtos?select=*&order=id.asc&offset=${from}&limit=${pageSize}`,
      { headers }
    );
    if (!res.ok) {
      throw new Error(`PostgREST ${res.status}: ${await res.text()}`);
    }
    const batch = await res.json();
    rows.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }
  return rows;
}

function normStr(v) {
  return v == null ? '' : String(v).trim();
}

async function main() {
  const rows = await fetchAllRows();
  const cols = rows.length > 0 ? Object.keys(rows[0]) : [];

  const byOrigem = {};
  const tipoRecebimentoDist = {};
  const unidadeDist = {};
  const localDist = {};
  const margemDist = {};

  let saldoPos = 0;
  let saldoZero = 0;
  let saldoNeg = 0;
  const saldoMaiorQueInicial = [];
  const expedidoDivergente = [];

  // Duplicadas / unificação
  let pkgTypeOnly = 0;
  let tipoEmbOnly = 0;
  let bothEmbSame = 0;
  const bothEmbDiff = [];

  let pkgQtyOnly = 0;
  let qtdEmbOnly = 0;
  let bothQtySame = 0;
  const bothQtyDiff = [];

  let pkgCapOnly = 0;
  let pesoLiqOnly = 0;
  let bothCapSame = 0;
  const bothCapDiff = [];

  // Embalado vs tipo_recebimento
  let embaladoTrueSemTipo = 0;
  let embaladoTrueTipoDiferente = 0;

  // Relacionamentos & JSON & Legado
  let withProdutoId = 0;
  let withClienteId = 0;
  let withVasilhameId = 0;
  let withTankEntries = 0;
  let withTankStorageTrue = 0;

  let withLegacyEstoqueId = 0;
  let withLegacyEntradaId = 0;
  let withLegacyMpIdText = 0;
  let withLegacyMpEntryId = 0;
  let withCodigoEstoque = 0;
  let withGrupoEntrada = 0;
  let grupoEntradaTB = 0;
  let grupoEntradaINDMP = 0;
  let withLegacyEntradaCodigo = 0;

  for (const r of rows) {
    const o = r.origem || '(null)';
    byOrigem[o] = (byOrigem[o] || 0) + 1;

    const tr = r.tipo_recebimento == null ? '(null)' : String(r.tipo_recebimento);
    tipoRecebimentoDist[tr] = (tipoRecebimentoDist[tr] || 0) + 1;

    const u = r.unidade_medida == null ? '(null)' : String(r.unidade_medida);
    unidadeDist[u] = (unidadeDist[u] || 0) + 1;

    const loc = r.local_armazenagem == null ? '(null)' : String(r.local_armazenagem);
    localDist[loc] = (localDist[loc] || 0) + 1;

    const mg = r.granel_margem == null ? '(null)' : String(r.granel_margem);
    margemDist[mg] = (margemDist[mg] || 0) + 1;

    const si = Number(r.saldo_inicial ?? 0);
    const sf = Number(r.saldo_final ?? 0);
    const exp = Number(r.expedido ?? 0);

    if (sf > 0) saldoPos += 1;
    else if (sf < 0) saldoNeg += 1;
    else saldoZero += 1;

    if (sf > si + 0.0001) {
      saldoMaiorQueInicial.push({ id: r.id, id_entrada: r.id_entrada, origem: r.origem, saldo_inicial: si, saldo_final: sf });
    }
    const expectedExp = Math.max(0, si - sf);
    if (Math.abs(exp - expectedExp) > 0.001) {
      expedidoDivergente.push({ id: r.id, saldo_inicial: si, saldo_final: sf, expedido: exp, expected: expectedExp });
    }

    // packaging_type vs tipo_embalagem
    const pt = normStr(r.packaging_type);
    const te = normStr(r.tipo_embalagem);
    if (pt && !te) pkgTypeOnly += 1;
    else if (!pt && te) tipoEmbOnly += 1;
    else if (pt && te) {
      if (pt.toLowerCase() === te.toLowerCase()) bothEmbSame += 1;
      else bothEmbDiff.push({ id: r.id, origem: r.origem, packaging_type: pt, tipo_embalagem: te });
    }

    // packaging_quantity vs quantidade_embalagens
    const pq = r.packaging_quantity != null ? Number(r.packaging_quantity) : null;
    const qe = r.quantidade_embalagens != null ? Number(r.quantidade_embalagens) : null;
    if (pq != null && qe == null) pkgQtyOnly += 1;
    else if (pq == null && qe != null) qtdEmbOnly += 1;
    else if (pq != null && qe != null) {
      if (Math.abs(pq - qe) < 0.0001) bothQtySame += 1;
      else bothQtyDiff.push({ id: r.id, origem: r.origem, packaging_quantity: pq, quantidade_embalagens: qe });
    }

    // packaging_capacity vs peso_liquido
    const pc = r.packaging_capacity != null ? Number(r.packaging_capacity) : null;
    const pl = r.peso_liquido != null ? Number(r.peso_liquido) : null;
    if (pc != null && pl == null) pkgCapOnly += 1;
    else if (pc == null && pl != null) pesoLiqOnly += 1;
    else if (pc != null && pl != null) {
      if (Math.abs(pc - pl) < 0.0001) bothCapSame += 1;
      else bothCapDiff.push({ id: r.id, origem: r.origem, packaging_capacity: pc, peso_liquido: pl });
    }

    if (r.embalado) {
      if (!r.tipo_recebimento) embaladoTrueSemTipo += 1;
      else if (String(r.tipo_recebimento).toUpperCase() !== 'EMBALADO') embaladoTrueTipoDiferente += 1;
    }

    if (r.produto_id) withProdutoId += 1;
    if (r.cliente_id) withClienteId += 1;
    if (r.vasilhame_id) withVasilhameId += 1;
    if (r.tank_storage) withTankStorageTrue += 1;
    if (r.tank_entries != null && !(Array.isArray(r.tank_entries) && r.tank_entries.length === 0)) {
      withTankEntries += 1;
    }

    if (r.legacy_estoque_id) withLegacyEstoqueId += 1;
    if (r.legacy_entrada_id) withLegacyEntradaId += 1;
    if (r.legacy_mp_id_text) withLegacyMpIdText += 1;
    if (r.legacy_mp_entry_id) withLegacyMpEntryId += 1;
    if (r.codigo_estoque != null) withCodigoEstoque += 1;
    if (r.grupo_entrada) {
      withGrupoEntrada += 1;
      if (String(r.grupo_entrada).startsWith('TB')) grupoEntradaTB += 1;
      if (String(r.grupo_entrada).startsWith('INDMP:')) grupoEntradaINDMP += 1;
    }
    if (r.legacy_entrada_codigo) withLegacyEntradaCodigo += 1;
  }

  const report = {
    total_registros: rows.length,
    total_colunas_atuais: cols.length,
    colunas_atuais_ordem: cols,
    por_origem: byOrigem,
    saldos: {
      positivo: saldoPos,
      zero: saldoZero,
      negativo: saldoNeg,
      saldo_final_maior_que_inicial_count: saldoMaiorQueInicial.length,
      saldo_final_maior_que_inicial_amostra: saldoMaiorQueInicial.slice(0, 10),
      expedido_divergente_count: expedidoDivergente.length,
    },
    distribuicoes: {
      tipo_recebimento: tipoRecebimentoDist,
      unidade_medida: unidadeDist,
      local_armazenagem: localDist,
      granel_margem: margemDist,
    },
    unificacao: {
      embalagem_tipo: { pkgTypeOnly, tipoEmbOnly, bothEmbSame, bothEmbDiff_count: bothEmbDiff.length, bothEmbDiff: bothEmbDiff.slice(0, 10) },
      embalagem_qtd: { pkgQtyOnly, qtdEmbOnly, bothQtySame, bothQtyDiff_count: bothQtyDiff.length, bothQtyDiff: bothQtyDiff.slice(0, 10) },
      capacidade_vs_peso_liquido: { pkgCapOnly, pesoLiqOnly, bothCapSame, bothCapDiff_count: bothCapDiff.length, bothCapDiff: bothCapDiff.slice(0, 10) },
      embalado_true_sem_tipo: embaladoTrueSemTipo,
      embalado_true_tipo_diferente: embaladoTrueTipoDiferente,
    },
    relacionamentos_e_json: {
      withProdutoId,
      withClienteId,
      withVasilhameId,
      withTankStorageTrue,
      withTankEntries,
    },
    colunas_legadas: {
      withLegacyEstoqueId,
      withLegacyEntradaId,
      withLegacyMpIdText,
      withLegacyMpEntryId,
      withCodigoEstoque,
      withGrupoEntrada,
      grupoEntradaTB,
      grupoEntradaINDMP,
      withLegacyEntradaCodigo,
    },
  };

  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
