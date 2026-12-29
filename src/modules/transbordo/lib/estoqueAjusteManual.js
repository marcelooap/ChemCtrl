/**
 * Ajuste manual de saldo (Estoque / Armazenagem) — exclusivo Administrador.
 *
 * - Ledger: 01_estoque_ajuste
 * - Persistência atômica: RPC t_ajustar_saldo_estoque
 * - Não cria OP / entrada / saída / produção
 */

import { callRPC } from "@industrializacao/api/rpcClient";
import {
  roundMass,
  roundVolume,
  roundQuantidade,
  parseDensidade,
} from "@transbordo/lib/format";
import {
  isVasilhameLinkedToEstoque,
  listTankaIdsLinkedToEstoque,
  listDestinosFifoForEstoque,
  listHistoricoTransbordosEncadeados,
  getEstoqueQuantidade,
  getEstoqueUnidade,
  getEstoqueUnidadeEntrada,
  isUnidadeVolumeEntrada,
  resolveQuantidadeVasilhameParaBaixa,
  isVasilhameExpedido,
} from "@transbordo/lib/estoqueSaldo";
import { isVasilhameNoPatio } from "@transbordo/lib/vasilhameComposicao";
import { isVasilhameLegadoEmbalado } from "@transbordo/lib/tiposEmbalagem";
import {
  computeTankaSaldo,
  computeTankaRemainingByEstoqueId,
  computeTankaLotesDisponiveis,
} from "@transbordo/lib/tankaVolume";
import { entities } from "@transbordo/services/entities";
import { chemflowSupabase, isChemFlowConfigured } from "@/services/supabase/chemflow";
import { fetchPagedRanges } from "@shared/lib/fetchPagedRanges";
import { toast } from "@shared/components/ui/use-toast";

export const AJUSTE_MANUAL_CODIGO = "AJUSTE-MANUAL";

export const TIPO_LOCAL = {
  EMBALADO: "embalado",
  TANQUE: "tanque",
  TANKA: "tanka",
};

export const TIPO_AJUSTE = {
  AUMENTAR: "aumentar",
  DIMINUIR: "diminuir",
};

function idsEqual(a, b) {
  if (a == null || b == null || a === "" || b === "") return false;
  return String(a) === String(b);
}

function normCodigo(value) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

/** Delta na UOM do estoque → litros (tanque/tanka). */
export function quantidadeParaLitros(quantidade, estoqueItem) {
  const q = Number(quantidade) || 0;
  if (!(q > 0)) return 0;
  if (isUnidadeVolumeEntrada(getEstoqueUnidadeEntrada(estoqueItem))) {
    return roundVolume(q);
  }
  const dens = parseDensidade(estoqueItem?.densidade);
  if (dens > 0) return roundVolume(q / dens);
  return roundVolume(q);
}

/** Litros → UOM do estoque. */
export function litrosParaQuantidade(litros, estoqueItem) {
  const v = roundVolume(litros);
  if (isUnidadeVolumeEntrada(getEstoqueUnidadeEntrada(estoqueItem))) {
    return v;
  }
  const dens = parseDensidade(estoqueItem?.densidade);
  if (dens > 0) return roundMass(v * dens);
  return roundQuantidade(v);
}

/**
 * Tipos de local disponíveis no modal.
 * Inclui locais com saldo > 0; sempre oferece Embalado (permite correção inventário).
 * Tanque/Tanka só entram se já houver saldo naquele local (há contentor vinculado).
 */
export function listTiposLocaisDisponiveis(locaisSaldo) {
  const locais = locaisSaldo || {};
  const out = [TIPO_LOCAL.EMBALADO];
  if ((Number(locais.vasilhames) || 0) > 0.0005) out.push(TIPO_LOCAL.TANQUE);
  if ((Number(locais.tankas) || 0) > 0.0005) out.push(TIPO_LOCAL.TANKA);
  return out;
}

/**
 * Tanques No Pátio vinculados ao estoque (exclui Tankagem e unitários embalados).
 */
export function listTanquesParaAjuste(
  estoqueItem,
  { vasilhames = [], transbordos = [] } = {}
) {
  if (!estoqueItem?.id) return [];
  const rows = [];
  for (const v of vasilhames || []) {
    if (!v?.id) continue;
    if (isVasilhameExpedido(v)) continue;
    if (!isVasilhameNoPatio(v)) continue;
    if ((v.tipo || "") === "Tankagem") continue;
    if (isVasilhameLegadoEmbalado(v.tipo)) continue;
    if (!isVasilhameLinkedToEstoque(v, estoqueItem, { transbordos, vasilhames })) {
      continue;
    }
    const volume = roundVolume(Number(v.volume) || 0);
    if (volume <= 0) continue;
    let qtdEstoque = litrosParaQuantidade(volume, estoqueItem);
    try {
      const resolved = resolveQuantidadeVasilhameParaBaixa(
        estoqueItem,
        v,
        transbordos
      );
      if (Number(resolved) > 0) qtdEstoque = roundQuantidade(resolved);
    } catch {
      // mantém conversão por densidade
    }

    rows.push({
      id: v.id,
      placa: v.placa || "",
      barril: v.barril || "",
      codigo: v.codigo || "",
      tipo: v.tipo || "Vasilhame",
      capacidade: Number(v.capacidade) || 0,
      volume,
      saldo_atual: qtdEstoque,
      densidade: v.densidade || estoqueItem.densidade || "",
      lote: v.lote || estoqueItem.lote || "",
      raw: v,
    });
  }
  rows.sort((a, b) => String(a.placa).localeCompare(String(b.placa), "pt-BR"));
  return rows;
}

/**
 * Tankas com saldo vinculadas ao estoque (via OP/FIFO + espelho No Pátio quando existir).
 */
export function listTankasParaAjuste(
  estoqueItem,
  { vasilhames = [], transbordos = [], ajustes = [], tankasMaster = [] } = {}
) {
  if (!estoqueItem?.id) return [];

  const masterById = new Map();
  const masterByCodigo = new Map();
  for (const t of tankasMaster || []) {
    if (!t) continue;
    if (t.id) masterById.set(String(t.id), t);
    const nomeNorm = normCodigo(t.nome || t.tanka || t.name || "");
    if (nomeNorm && !masterByCodigo.has(nomeNorm)) masterByCodigo.set(nomeNorm, t);
    const itkuNorm = normCodigo(t.codigo_itku || "");
    if (itkuNorm && !masterByCodigo.has(itkuNorm)) masterByCodigo.set(itkuNorm, t);
  }

  const mirrorByTankaId = new Map();
  const mirrorByCodigo = new Map();
  for (const v of vasilhames || []) {
    if (!v?.id) continue;
    if ((v.tipo || "") !== "Tankagem") continue;
    if (isVasilhameExpedido(v)) continue;
    if (!isVasilhameNoPatio(v)) continue;
    if (v.tanka_id) mirrorByTankaId.set(String(v.tanka_id), v);
    const cNorm = normCodigo(v.placa || v.tanka || "");
    if (cNorm && !mirrorByCodigo.has(cNorm)) mirrorByCodigo.set(cNorm, v);
  }

  const byKey = new Map();

  // 1) Fonte primária: destinos Tankagem nas OPs (FIFO + encadeados), mesmo sem espelho em t_vasilhames.
  const tankaEntries = new Map();
  const opRows = [
    ...listDestinosFifoForEstoque(estoqueItem, transbordos),
    ...listHistoricoTransbordosEncadeados(estoqueItem, transbordos, vasilhames),
  ];
  for (const row of opRows) {
    const d = row?.rawDestino;
    if (!d || d.tipo_embalagem !== "Tankagem") continue;
    const tankaId = d.tanka_id || null;
    const codigo = String(d.tanka_codigo || d.placa || "").trim();
    const codigoNorm = normCodigo(codigo);
    const key = codigoNorm || (tankaId ? String(tankaId) : "");
    if (!key) continue;
    if (!tankaEntries.has(key)) {
      tankaEntries.set(key, {
        tankaId,
        codigo,
        codigoNorm,
        enviado: 0,
      });
    }
    const entry = tankaEntries.get(key);
    if (!entry.tankaId && tankaId) entry.tankaId = tankaId;
    if (!entry.codigo && codigo) entry.codigo = codigo;
    entry.enviado += Number(row.volume) || 0;
  }

  const loteEstoque = normCodigo(
    estoqueItem.lote || estoqueItem.lotes?.[0]?.lote || ""
  );

  for (const [key, { tankaId, codigo, codigoNorm, enviado }] of tankaEntries) {
    const mirror =
      (tankaId && mirrorByTankaId.get(String(tankaId))) ||
      (codigoNorm && mirrorByCodigo.get(codigoNorm)) ||
      null;

    const byEstoque = computeTankaRemainingByEstoqueId({
      isotanqueId: tankaId || mirror?.tanka_id || null,
      tankaCodigo: codigo || mirror?.placa || mirror?.tanka || "",
      transbordos,
    });
    let litros = 0;
    for (const [estId, vol] of byEstoque) {
      if (idsEqual(estId, estoqueItem.id)) {
        litros += Number(vol) || 0;
      }
    }

    if (!(litros > 0) && byEstoque.size === 0) {
      const lotes = computeTankaLotesDisponiveis({
        isotanqueId: tankaId || mirror?.tanka_id || null,
        tankaCodigo: codigo || mirror?.placa || mirror?.tanka || "",
        transbordos,
      });
      for (const l of lotes) {
        const loteL = normCodigo(l.lote || "");
        if (loteEstoque && loteL && loteL !== loteEstoque) continue;
        litros += Number(l.quantidade_l) || 0;
      }
    }

    if (enviado > 0) litros = Math.min(litros, enviado);

    const volumeAjuste = sumAjustesTankaLitros(ajustes, {
      tankaId: tankaId || mirror?.tanka_id || null,
      tankaCodigo: codigo || mirror?.placa || mirror?.tanka || "",
      vasilhameId: mirror?.id || null,
      estoqueId: estoqueItem.id,
    });
    const volume = roundVolume(Math.max(0, litros + volumeAjuste));
    if (volume <= 0.0005) continue;

    const labelCodigo = codigo || mirror?.placa || mirror?.tanka || "";
    const master =
      (tankaId && masterById.get(String(tankaId))) ||
      (codigoNorm && masterByCodigo.get(codigoNorm)) ||
      (labelCodigo && masterByCodigo.get(normCodigo(labelCodigo))) ||
      null;
    const capacidade = Number(master?.capacidade || mirror?.capacidade) || 0;
    const volumeOpTotal = computeTankaSaldo({
      isotanqueId: tankaId || mirror?.tanka_id || master?.id || null,
      tankaCodigo: labelCodigo,
      transbordos,
    });
    const volumeAjusteTotal = sumAjustesTankaLitros(ajustes, {
      tankaId: tankaId || mirror?.tanka_id || master?.id || null,
      tankaCodigo: labelCodigo,
      vasilhameId: mirror?.id || null,
    });
    const volumeTotalTanka = roundVolume(
      Math.max(volume, volumeOpTotal + volumeAjusteTotal, Number(mirror?.volume) || 0)
    );

    byKey.set(key, {
      id: mirror?.id || (tankaId ? `tanka:${tankaId}` : `tanka:${key}`),
      vasilhame_id: mirror?.id || null,
      tanka_id: tankaId || mirror?.tanka_id || master?.id || null,
      placa: labelCodigo,
      tanka_codigo: labelCodigo,
      barril: mirror?.barril || "",
      codigo: mirror?.codigo || master?.codigo_itku || "",
      tipo: "Tankagem",
      capacidade,
      volume,
      volume_total_tanka: volumeTotalTanka,
      saldo_atual: litrosParaQuantidade(volume, estoqueItem),
      densidade: mirror?.densidade || estoqueItem.densidade || "",
      lote: mirror?.lote || estoqueItem.lote || "",
      raw: mirror || null,
    });
  }

  // 2) Fallback legado: espelhos No Pátio em t_vasilhames com stamp na composição.
  const linked = listTankaIdsLinkedToEstoque(estoqueItem, {
    transbordos,
    vasilhames,
  });

  for (const v of vasilhames || []) {
    if (!v?.id) continue;
    if ((v.tipo || "") !== "Tankagem") continue;
    if (isVasilhameExpedido(v)) continue;
    if (!isVasilhameNoPatio(v)) continue;
    const codigo = v.placa || v.tanka || "";
    const codigoNorm = normCodigo(codigo);
    const key = codigoNorm || (v.tanka_id ? String(v.tanka_id) : String(v.id));
    if (byKey.has(key)) continue;

    const idOk = v.tanka_id && linked.ids.has(v.tanka_id);
    const codigoOk = codigoNorm && linked.codigos.has(codigoNorm);
    const stampOk = (Array.isArray(v.composicao) ? v.composicao : []).some(
      (c) =>
        idsEqual(c.estoque_id, estoqueItem.id) ||
        idsEqual(c.entrada_id, estoqueItem.id)
    );
    if (!idOk && !codigoOk && !stampOk) continue;

    const volumeOp = computeTankaSaldo({
      isotanqueId: v.tanka_id || null,
      tankaCodigo: codigo,
      transbordos,
    });
    const volumeAjuste = sumAjustesTankaLitros(ajustes, {
      tankaId: v.tanka_id,
      tankaCodigo: codigo,
      vasilhameId: v.id,
      estoqueId: estoqueItem.id,
    });
    const volume = roundVolume(
      Math.max(Number(v.volume) || 0, volumeOp + volumeAjuste)
    );
    if (volume <= 0.0005 && !stampOk) continue;

    byKey.set(key, {
      id: v.id,
      vasilhame_id: v.id,
      tanka_id: v.tanka_id || null,
      placa: codigo,
      tanka_codigo: codigo,
      barril: v.barril || "",
      codigo: v.codigo || "",
      tipo: "Tankagem",
      capacidade: Number(v.capacidade) || 0,
      volume,
      saldo_atual: litrosParaQuantidade(volume, estoqueItem),
      densidade: v.densidade || estoqueItem.densidade || "",
      lote: v.lote || estoqueItem.lote || "",
      raw: v,
    });
  }

  const rows = [...byKey.values()];
  rows.sort((a, b) =>
    String(a.tanka_codigo || a.placa).localeCompare(
      String(b.tanka_codigo || b.placa),
      "pt-BR",
      { numeric: true }
    )
  );
  return rows;
}

/**
 * Soma quantidade_signed do ledger para um estoque.
 * @param {Array} ajustes
 * @param {string} estoqueId
 * @param {string|null} tipoLocal filtrar por local (embalado|tanque|tanka) ou todos
 */
export function sumAjustesQuantidadeSigned(
  ajustes = [],
  estoqueId,
  tipoLocal = null
) {
  if (!estoqueId) return 0;
  const id = String(estoqueId);
  let sum = 0;
  for (const a of ajustes || []) {
    if (String(a?.estoque_id || "") !== id) continue;
    if (tipoLocal && a?.tipo_local !== tipoLocal) continue;
    sum += Number(a.quantidade_signed) || 0;
  }
  return roundQuantidade(sum);
}

/** Soma signed volume_l dos ajustes de uma tanka. */
export function sumAjustesTankaLitros(
  ajustes = [],
  { tankaId = null, tankaCodigo = "", vasilhameId = null, estoqueId = null } = {}
) {
  const codigo = normCodigo(tankaCodigo);
  let sum = 0;
  for (const a of ajustes || []) {
    if (a?.tipo_local !== TIPO_LOCAL.TANKA) continue;
    if (estoqueId && !idsEqual(a.estoque_id, estoqueId)) continue;
    const matchId = tankaId && idsEqual(a.tanka_id, tankaId);
    const matchVas = vasilhameId && idsEqual(a.vasilhame_id, vasilhameId);
    const matchCodigo =
      codigo &&
      (normCodigo(a.tanka_codigo) === codigo ||
        normCodigo(a.vasilhame_placa) === codigo);
    if (!matchId && !matchVas && !matchCodigo) continue;
    const vol = Number(a.volume_l);
    if (Number.isFinite(vol)) {
      sum += vol;
    } else {
      const signed = Number(a.quantidade_signed) || 0;
      // Sem volume_l: assume já em L se unidade volume; senão ignora no ledger L
      sum += signed;
    }
  }
  return roundVolume(sum);
}

/**
 * Valida payload do modal antes de chamar a RPC.
 * @returns {{ ok: boolean, message?: string, volumeL?: number, signed?: number }}
 */
export function validateAjusteManualPayload({
  tipoLocal,
  tipoAjuste,
  quantidade,
  justificativa,
  saldoLocalAtual,
  vasilhameId,
  tankaId = null,
  tankaCodigo = null,
  selectedContainer,
  estoqueItem = null,
  volumeL = null,
}) {
  const saldo = Number(saldoLocalAtual) || 0;
  if (tipoAjuste === TIPO_AJUSTE.DIMINUIR && saldo <= 0.0005) {
    return {
      ok: false,
      message: `Não é possível diminuir o saldo em ${labelTipoLocal(tipoLocal)} porque o saldo atual está zerado.`,
    };
  }

  const qtd = Number(quantidade);
  if (!Number.isFinite(qtd) || qtd <= 0) {
    return { ok: false, message: "Informe uma quantidade maior que zero." };
  }
  if (!justificativa || !String(justificativa).trim()) {
    return { ok: false, message: "A justificativa é obrigatória." };
  }
  const hasTankaRef =
    tipoLocal === TIPO_LOCAL.TANKA &&
    Boolean(
      selectedContainer?.id ||
        tankaId ||
        (tankaCodigo && String(tankaCodigo).trim()) ||
        vasilhameId
    );
  const hasTanqueRef =
    tipoLocal === TIPO_LOCAL.TANQUE &&
    Boolean(vasilhameId || selectedContainer?.id);
  if (tipoLocal === TIPO_LOCAL.TANKA && !hasTankaRef) {
    return {
      ok: false,
      message: "Selecione a Tanka que receberá o ajuste.",
    };
  }
  if (tipoLocal === TIPO_LOCAL.TANQUE && !hasTanqueRef) {
    return {
      ok: false,
      message: "Selecione o tanque que receberá o ajuste.",
    };
  }

  const signed = tipoAjuste === TIPO_AJUSTE.AUMENTAR ? qtd : -qtd;
  const novo = roundQuantidade(saldo + signed);
  if (novo < -0.0005) {
    return {
      ok: false,
      message: "O ajuste geraria saldo negativo.",
    };
  }
  if (tipoAjuste === TIPO_AJUSTE.DIMINUIR && qtd > saldo + 0.0005) {
    return {
      ok: false,
      message: "A redução é superior ao saldo disponível.",
    };
  }

  if (
    tipoAjuste === TIPO_AJUSTE.AUMENTAR &&
    (tipoLocal === TIPO_LOCAL.TANKA || tipoLocal === TIPO_LOCAL.TANQUE) &&
    selectedContainer &&
    Number(selectedContainer.capacidade) > 0
  ) {
    const capacidade = roundVolume(Number(selectedContainer.capacidade));
    const volumeAtual = roundVolume(
      tipoLocal === TIPO_LOCAL.TANKA
        ? Number(selectedContainer.volume_total_tanka ?? selectedContainer.volume) || 0
        : Number(selectedContainer.volume) || 0
    );
    const deltaL =
      volumeL != null && Number(volumeL) > 0
        ? roundVolume(Number(volumeL))
        : estoqueItem
          ? quantidadeParaLitros(qtd, estoqueItem)
          : roundVolume(qtd);
    const volumeFinal = roundVolume(volumeAtual + deltaL);
    if (volumeFinal > capacidade + 1e-6) {
      const disponivel = roundVolume(Math.max(0, capacidade - volumeAtual));
      const nomeContainer =
        selectedContainer.tanka_codigo ||
        selectedContainer.placa ||
        selectedContainer.codigo ||
        (tipoLocal === TIPO_LOCAL.TANKA ? "Tanka" : "Tanque");
      const labelTipo = tipoLocal === TIPO_LOCAL.TANKA ? "da Tanka" : "do tanque";
      return {
        ok: false,
        message: `O aumento excede a capacidade ${labelTipo} ${nomeContainer} (${capacidade.toLocaleString("pt-BR")} L). Volume atual: ${volumeAtual.toLocaleString("pt-BR")} L · Após ajuste: ${volumeFinal.toLocaleString("pt-BR")} L · Espaço disponível: ${disponivel.toLocaleString("pt-BR")} L.`,
      };
    }
  }

  return { ok: true, signed, novoSaldo: Math.max(0, novo) };
}

/**
 * Persiste o ajuste via RPC admin-only.
 */
export async function persistAjusteManualSaldo({
  estoqueItem,
  tipoLocal,
  tipoAjuste,
  quantidade,
  justificativa,
  vasilhameId = null,
  tankaId = null,
  tankaCodigo = null,
  saldoLocalAtual = null,
  volumeL: volumeLParam = null,
}) {
  if (!estoqueItem?.id) {
    throw new Error("Registro de estoque inválido.");
  }
  const qtd = roundQuantidade(Number(quantidade) || 0);
  const validation = validateAjusteManualPayload({
    tipoLocal,
    tipoAjuste,
    quantidade: qtd,
    justificativa,
    saldoLocalAtual:
      saldoLocalAtual != null
        ? saldoLocalAtual
        : Number(estoqueItem.saldo_atual) || 0,
    vasilhameId,
    tankaId,
    tankaCodigo,
    volumeL: volumeLParam,
  });
  if (!validation.ok) {
    throw new Error(validation.message);
  }

  let volumeL = null;
  if (tipoLocal === TIPO_LOCAL.TANQUE || tipoLocal === TIPO_LOCAL.TANKA) {
    volumeL =
      volumeLParam != null && Number(volumeLParam) > 0
        ? roundVolume(Number(volumeLParam))
        : quantidadeParaLitros(qtd, estoqueItem);
  }

  try {
    const result = await callRPC("t_ajustar_saldo_estoque", {
      p_estoque_id: String(estoqueItem.id),
      p_tipo_local: tipoLocal,
      p_tipo_ajuste: tipoAjuste,
      p_quantidade: qtd,
      p_justificativa: String(justificativa).trim(),
      p_vasilhame_id: vasilhameId || null,
      p_tanka_id: tankaId || null,
      p_tanka_codigo: tankaCodigo || null,
      p_volume_l: volumeL,
      p_saldo_local_atual:
        saldoLocalAtual != null ? Number(saldoLocalAtual) : null,
    });
    return result;
  } catch (err) {
    const raw = err?.message || err?.body || "";
    let message = typeof raw === "string" ? raw : "Falha ao gravar o ajuste.";
    try {
      const parsed = JSON.parse(message);
      if (parsed?.message) message = parsed.message;
    } catch {
      // texto puro do PostgREST
    }
    // Remove prefixos técnicos comuns
    message = message
      .replace(/^.*ERROR:\s*/i, "")
      .replace(/\s+CONTEXT:[\s\S]*$/i, "")
      .trim();
    throw new Error(message || "Falha ao gravar o ajuste.");
  }
}

/**
 * Lista ajustes do ledger (filtros opcionais).
 */
export async function listAjustesManuais({
  estoqueId = null,
  vasilhameId = null,
  tankaId = null,
  tankaCodigo = null,
  limit = 200,
} = {}) {
  if (!isChemFlowConfigured || !chemflowSupabase) return [];

  let q = chemflowSupabase
    .from("01_estoque_ajuste")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (estoqueId) q = q.eq("estoque_id", String(estoqueId));
  if (vasilhameId) q = q.eq("vasilhame_id", String(vasilhameId));
  if (tankaId) q = q.eq("tanka_id", String(tankaId));
  if (tankaCodigo) q = q.eq("tanka_codigo", String(tankaCodigo));

  const { data, error } = await q;
  if (error) {
    // Tabela ainda não aplicada no ambiente: falha silenciosa para não quebrar telas.
    console.warn("[ajuste-manual] Falha ao listar ajustes:", error.message || error);
    return [];
  }
  return data || [];
}

/** Tabela ainda não criada neste ambiente: de fato não existem ajustes. */
function isTabelaAjusteAusente(error) {
  const code = String(error?.code || "");
  return code === "42P01" || code === "PGRST205";
}

/**
 * Carrega todos os ajustes (workspace / tanka saldo), em páginas.
 *
 * Lança erro se a leitura falhar: devolver lista vazia faria o saldo ser
 * calculado (e gravado) como se nenhum ajuste existisse.
 */
export async function listAllAjustesManuais() {
  if (!isChemFlowConfigured || !chemflowSupabase) return [];
  try {
    return await fetchPagedRanges(
      async (from, size) => {
        const { data, error } = await chemflowSupabase
          .from("01_estoque_ajuste")
          .select("*")
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, from + size - 1);
        if (error) throw error;
        return data || [];
      },
      { batchSize: 1000, hardCap: Number.POSITIVE_INFINITY }
    );
  } catch (error) {
    if (isTabelaAjusteAusente(error)) return [];
    const err = new Error(
      `Não foi possível carregar os ajustes manuais de estoque: ${error?.message || error}`
    );
    err.cause = error;
    throw err;
  }
}

/** Para telas de consulta: segue sem os ajustes, mas avisa que o saldo pode divergir. */
export async function listAllAjustesManuaisComAviso() {
  try {
    return await listAllAjustesManuais();
  } catch (err) {
    console.error("[ajuste-manual]", err);
    toast({
      title: "Ajustes manuais não carregados",
      description:
        "Os saldos exibidos podem estar incorretos. Atualize a página antes de movimentar o estoque.",
      variant: "destructive",
    });
    return [];
  }
}

export function labelTipoLocal(tipo) {
  if (tipo === TIPO_LOCAL.EMBALADO) return "Embalado";
  if (tipo === TIPO_LOCAL.TANQUE) return "Tanque";
  if (tipo === TIPO_LOCAL.TANKA) return "Tanka";
  return tipo || "—";
}

export function labelTipoAjuste(tipo) {
  if (tipo === TIPO_AJUSTE.AUMENTAR) return "Aumentar saldo (+)";
  if (tipo === TIPO_AJUSTE.DIMINUIR) return "Diminuir saldo (-)";
  return tipo || "—";
}

export function formatAjusteDateTime(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString("pt-BR");
}

/** Unidade de exibição do item. */
export function unidadeDoEstoque(estoqueItem) {
  return getEstoqueUnidadeEntrada(estoqueItem) || getEstoqueUnidade(estoqueItem) || "kg";
}

export function saldoAtualDoLocal(locaisSaldo, tipoLocal) {
  const locais = locaisSaldo || {};
  if (tipoLocal === TIPO_LOCAL.EMBALADO) return Number(locais.patio) || 0;
  if (tipoLocal === TIPO_LOCAL.TANQUE) return Number(locais.vasilhames) || 0;
  if (tipoLocal === TIPO_LOCAL.TANKA) return Number(locais.tankas) || 0;
  return 0;
}

export { getEstoqueQuantidade, entities };
