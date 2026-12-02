/**
 * Visão unificada de tankas: Transbordo (isotanques + OPs) + Industrialização
 * (cadastro, containers e estoque MP), sem duplicar volume do mesmo tanque físico.
 */

import { roundMass, roundVolume } from "@transbordo/lib/format";
import {
  computeTankaSaldo,
  matchesTanka,
} from "@transbordo/lib/tankaVolume";

function asPayloadObject(value) {
  if (value == null) return null;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return typeof parsed === "object" && parsed != null ? parsed : null;
    } catch {
      return null;
    }
  }
  return typeof value === "object" ? value : null;
}

/**
 * Movimento líquido (entrada − saída) ainda só em validação pendente
 * para a tanka informada. Destinos Tankagem aumentam o ocupado;
 * origens tipo tanka liberam espaço / reduzem saldo retirável.
 */
export function sumPendenciasTankaVolume({
  isotanqueId,
  tankaCodigo = "",
  validacoesPendentes = [],
  excludeValidacaoId = null,
} = {}) {
  let entrada = 0;
  let saida = 0;

  for (const val of validacoesPendentes || []) {
    if (!val) continue;
    const status = String(val.status || "").trim().toLowerCase();
    if (status && status !== "pendente") continue;
    if (
      excludeValidacaoId &&
      String(val.id) === String(excludeValidacaoId)
    ) {
      continue;
    }

    const payload =
      asPayloadObject(val.transbordo_payload) ||
      asPayloadObject(val.payload) ||
      {};

    for (const d of payload.destinos || []) {
      if ((d?.tipo_embalagem || "") !== "Tankagem") continue;
      if (!matchesTanka(d, isotanqueId, tankaCodigo)) continue;
      entrada += roundVolume(d.volume_total || d.volume || 0);
    }

    for (const o of payload.origens || []) {
      if ((o?.tipo_origem || "") !== "tanka") continue;
      if (!matchesTanka(o, isotanqueId, tankaCodigo)) continue;
      saida += roundVolume(o.volume_retirado || 0);
    }
  }

  return {
    entrada: roundVolume(entrada),
    saida: roundVolume(saida),
    liquido: roundVolume(entrada - saida),
  };
}

function normName(value) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
}

function nameSet(tankName) {
  return new Set(
    (Array.isArray(tankName) ? tankName : [tankName])
      .map(normName)
      .filter(Boolean)
  );
}

function parseDensity(value) {
  const n = parseFloat(String(value ?? "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function containerDensity(container) {
  const direct = parseDensity(container?.density);
  if (direct > 0) return direct;
  const volume = Number(container?.volume) || 0;
  const net = Number(container?.net_weight) || 0;
  if (volume > 0 && net > 0) return net / volume;
  return 0;
}

const EMPTY_IND_STATE = {
  volume: 0,
  produto: "",
  cliente: "",
  lote: "",
  densidade: "",
  lotes: [],
  source: null,
};

function parseArr(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") {
    try {
      const parsed = JSON.parse(v);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function isTankContainer(c) {
  return String(c?.type || "")
    .toLowerCase()
    .includes("tank");
}

function isNoPatio(status) {
  const folded = normName(status)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return folded === "NO PATIO";
}

function isExpedido(status) {
  const folded = normName(status)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return folded === "EXPEDIDO";
}

function cleanText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

/**
 * Ind já gerenciou esta tanka e hoje não há volume positivo no pátio/estoque.
 * Cobre esvaziamento real (container → Expedido + stock zerado) sem deixar o
 * ledger residual de OPs de Transbordo "ressuscitar" ocupação fantasma.
 */
function hasIndEmptyFootprint(tankName, stockEntries = [], containers = []) {
  const names = nameSet(tankName);
  if (names.size === 0) return false;
  const matches = (value) => names.has(normName(value));

  for (const c of containers || []) {
    if (!isTankContainer(c) || !matches(c.container_number)) continue;
    if (isNoPatio(c.status) || isExpedido(c.status)) return true;
  }

  for (const s of stockEntries || []) {
    const entries = parseArr(s.tank_entries);
    if (entries.length) {
      if (entries.some((te) => matches(te.tank_name))) return true;
    } else if (matches(s.tank_name) && s.tank_storage) {
      return true;
    }
  }

  return false;
}

/**
 * Precedência compartilhada entre merge e ocupado:
 * 1) Ind container/estoque com volume > 0
 * 2) Ind vazio com footprint (No Pátio vol 0, Expedido, tank_entries zerados)
 * 3) Saldo por OPs de Transbordo — se `allowTransbordoFallback` (tankas só-TB,
 *    ex. REPCLEAN na Ordem sem Expedição)
 */
function resolveTankaVolumeAuthority(
  indState,
  volumeTb,
  { allowTransbordoFallback = true } = {}
) {
  if (
    (indState?.source === "ind_container" || indState?.source === "ind_stock") &&
    Number(indState.volume) > 0
  ) {
    return {
      volume: roundVolume(indState.volume),
      source: indState.source,
    };
  }
  if (indState?.source === "ind_empty") {
    return { volume: 0, source: "ind_empty" };
  }
  if (allowTransbordoFallback && volumeTb > 0) {
    return { volume: roundVolume(volumeTb), source: "transbordo" };
  }
  return { volume: 0, source: "none" };
}

/**
 * Volume/produto atuais da tanka no módulo Industrialização.
 * Vasilhame tipo Tankagem "No Pátio" (container_number = nome da tanka)
 * tem prioridade sobre o estoque de MP armazenado em tanka.
 * `tankName` pode ser string ou lista (tanka e código ITKU).
 *
 * Quando o volume Ind é 0 mas há footprint (No Pátio/Expedido/tank_entries),
 * retorna `source: "ind_empty"` para não cair no ledger residual de Transbordo.
 */
export function computeIndTankState(tankName, stockEntries = [], containers = []) {
  const names = nameSet(tankName);
  if (names.size === 0) return { ...EMPTY_IND_STATE };

  const matches = (value) => names.has(normName(value));

  const tankContainers = (containers || []).filter((c) => {
    if (!isTankContainer(c) || !isNoPatio(c.status)) return false;
    return matches(c.container_number);
  });

  let latestDate = 0;
  let produto = "";
  let cliente = "";
  let lote = "";
  let densidade = 0;

  // Produto vigente = container No Pátio mais recente.
  for (const c of tankContainers) {
    const d = new Date(c.created_date || c.created_at || 0).getTime();
    if (d >= latestDate && (c.product || c.lot)) {
      latestDate = d;
      const productName = cleanText(c.product);
      const clientName = cleanText(c.client);
      const lotName = cleanText(c.lot);
      if (productName) produto = productName;
      if (clientName) cliente = clientName;
      if (lotName) lote = lotName;
      const dens = containerDensity(c);
      if (dens > 0) densidade = dens;
    }
  }

  // Fallback de metadados pelo estoque MP.
  if (!produto) {
    for (const s of stockEntries || []) {
      if (!s?.tank_storage) continue;
      const entries = parseArr(s.tank_entries);
      const consider = (vol) => {
        if (!(Number(vol) > 0)) return;
        const d = new Date(s.created_date || s.entry_date || 0).getTime();
        if (d < latestDate) return;
        latestDate = d;
        if (s.mp_name) produto = s.mp_name;
        if (s.client) cliente = s.client;
        if (s.lot) lote = s.lot;
        const dens = parseDensity(s.density ?? s.densidade);
        if (dens > 0) densidade = dens;
      };
      if (entries.length) {
        for (const te of entries) {
          if (!matches(te.tank_name)) continue;
          consider(te.volume);
        }
      } else if (matches(s.tank_name)) {
        consider(s.tank_volume);
      }
    }
  }

  const produtoKey = normName(produto);
  let containerVolume = 0;
  const lotes = [];

  for (const c of tankContainers) {
    const itemVolume = Number(c.volume) || 0;
    if (!(itemVolume > 0)) continue;
    if (produtoKey && normName(c.product) !== produtoKey) continue;
    containerVolume += itemVolume;
    lotes.push({
      lote: cleanText(c.lot) || "—",
      volume: roundVolume(itemVolume),
      produto: cleanText(c.product),
      data_envase: c.created_date || c.created_at || null,
      operadores: c.operator ? [cleanText(c.operator)] : [],
    });
  }

  // Estoque MP do mesmo produto — prioridade quando existir (corrige Container legado inflado).
  let stockVolume = 0;
  const stockLotes = [];
  for (const s of stockEntries || []) {
    const balance = Number(s.current_stock);
    if (Number.isFinite(balance) && balance <= 0.001) continue;
    if (!s?.tank_storage) continue;
    if (produtoKey && normName(s.mp_name) !== produtoKey) continue;
    const entries = parseArr(s.tank_entries);
    if (entries.length) {
      for (const te of entries) {
        if (!matches(te.tank_name) || !te.volume) continue;
        const itemVolume = Number(te.volume) || 0;
        if (!(itemVolume > 0)) continue;
        stockVolume += itemVolume;
        stockLotes.push({
          lote: cleanText(s.lot) || "—",
          volume: roundVolume(itemVolume),
          produto: cleanText(s.mp_name),
          data_envase: s.created_date || s.entry_date || null,
          operadores: [],
        });
      }
    } else if (matches(s.tank_name) && s.tank_volume) {
      const itemVolume = Number(s.tank_volume) || 0;
      if (!(itemVolume > 0)) continue;
      stockVolume += itemVolume;
      stockLotes.push({
        lote: cleanText(s.lot) || "—",
        volume: roundVolume(itemVolume),
        produto: cleanText(s.mp_name),
        data_envase: s.created_date || s.entry_date || null,
        operadores: [],
      });
    }
  }

  const useStock = stockVolume > 0;
  const volume = useStock ? stockVolume : containerVolume;
  if (volume > 0) {
    return {
      volume: roundVolume(volume),
      produto,
      cliente,
      lote,
      densidade: densidade > 0 ? densidade : "",
      lotes: useStock ? stockLotes : lotes,
      source: useStock ? "ind_stock" : "ind_container",
    };
  }

  // Volume 0 com footprint Ind → autoridade vazia (não usar residual TB).
  if (hasIndEmptyFootprint(tankName, stockEntries, containers)) {
    return {
      volume: 0,
      produto: "",
      cliente: "",
      lote: "",
      densidade: "",
      lotes: [],
      source: "ind_empty",
    };
  }

  return { ...EMPTY_IND_STATE };
}

function resolveTransbordoProduto(iso, tankaCodigo, transbordos) {
  if (iso?.produto_nome) return iso.produto_nome;
  const fillings = (transbordos || [])
    .filter((t) =>
      (t.destinos || []).some(
        (d) =>
          d.tipo_embalagem === "Tankagem" &&
          (d.tanka_id === iso?.id || d.tanka_codigo === tankaCodigo)
      )
    )
    .sort(
      (a, b) =>
        new Date(b.created_at || b.created_date || b.data || 0) -
        new Date(a.created_at || a.created_date || a.data || 0)
    );
  return fillings[0]?.produto_nome || "";
}

function resolveTransbordoCliente(iso, tankaCodigo, transbordos) {
  if (iso?.cliente_nome) return iso.cliente_nome;
  const fillings = (transbordos || [])
    .filter((t) =>
      (t.destinos || []).some(
        (d) =>
          d.tipo_embalagem === "Tankagem" &&
          (d.tanka_id === iso?.id || d.tanka_codigo === tankaCodigo)
      )
    )
    .sort(
      (a, b) =>
        new Date(b.created_at || b.created_date || b.data || 0) -
        new Date(a.created_at || a.created_date || a.data || 0)
    );
  return fillings[0]?.cliente_nome || "";
}

/** Resolve lista mestre a partir de `cadastro_tanka` (via listTankas). */
function resolveMasterTankas({ tankas = [] } = {}) {
  return (tankas || [])
    .map((row) => {
      const nome = String(row?.nome || row?.tanka || row?.name || "").trim();
      if (!nome) return null;
      return {
        id: row.id,
        nome,
        codigo_itku: row.codigo_itku || "",
        capacidade: Number(row.capacidade ?? row.capacity) || 0,
        cliente_nome: row.cliente_nome || row.client || "",
        produto_nome: row.produto_nome || row.product || "",
        observacao: row.observacao || "",
        densidade: row.densidade || row.density || "",
        lot: row.lot || "",
        raw: row,
      };
    })
    .filter(Boolean);
}

/**
 * Nomes operacionais (container / estoque MP) sem linha no mestre.
 * @returns {Map<string, string>} key normalizada → nome de exibição
 */
function collectOrphanOperacionalNames(masterKeys, indContainers, indStock) {
  const orphans = new Map();
  const remember = (raw) => {
    const display = String(raw || "").trim();
    const key = normName(display);
    if (key && !masterKeys.has(key) && !orphans.has(key)) {
      orphans.set(key, display || key);
    }
  };
  for (const c of indContainers || []) {
    if (!isTankContainer(c) || !isNoPatio(c.status)) continue;
    remember(c.container_number);
  }
  for (const s of indStock || []) {
    if (!s?.tank_storage) continue;
    const entries = parseArr(s.tank_entries);
    if (entries.length) {
      for (const te of entries) {
        if (Number(te.volume) > 0) remember(te.tank_name);
      }
    } else if (Number(s.tank_volume) > 0) {
      remember(s.tank_name);
    }
  }
  return orphans;
}

/**
 * Visão unificada a partir do mestre `cadastro_tanka` (+ volume operacional TB/Ind).
 *
 * Precedência do estado real:
 * 1) Vasilhame Tankagem "No Pátio" / estoque MP da Industrialização com volume > 0
 * 2) Ind vazia com footprint (No Pátio vol 0, Expedido, tank_entries zerados)
 * 3) Saldo por OPs de Transbordo (quando > 0 e sem footprint Ind)
 * 4) Metadados de cadastro (volume 0)
 *
 * Órfãos operacionais (container/estoque sem mestre) entram com `orfaoOperacional: true`.
 */
export function mergeTankasUnificadas({
  tankas = [],
  transbordos = [],
  indContainers = [],
  indStock = [],
  ajustes = [],
} = {}) {
  const masters = resolveMasterTankas({ tankas });
  const byName = new Map();

  for (const m of masters) {
    const tankaCodigo = m.nome;
    const key = normName(tankaCodigo);
    if (!key) continue;

    const volumeTb = roundVolume(
      computeTankaSaldo({
        isotanqueId: m.id,
        tankaCodigo,
        transbordos,
        ajustes,
      })
    );

    // Compat: isotanque/indTank apontam ao mesmo registro mestre
    const asIso = {
      id: m.id,
      codigo_itku: m.codigo_itku,
      tanka: m.nome,
      nome: m.nome,
      capacidade: m.capacidade,
      cliente_nome: m.cliente_nome,
      produto_nome: m.produto_nome,
      observacao: m.observacao,
      densidade: m.densidade,
    };
    const asInd = {
      id: m.id,
      name: m.nome,
      client: m.cliente_nome,
      capacity: m.capacidade,
      product: m.produto_nome,
      observacao: m.observacao,
      density: m.densidade,
      lot: m.lot,
    };

    byName.set(key, {
      id: m.id,
      sourceIds: { transbordo: m.id, industrializacao: m.id, mestre: m.id },
      tanka: tankaCodigo,
      tankaCodigo,
      codigo_itku: m.codigo_itku || "",
      capacidade: m.capacidade || 0,
      densidade: m.densidade || "",
      volumeTb,
      produtoTb: resolveTransbordoProduto(asIso, tankaCodigo, transbordos),
      clienteTb: resolveTransbordoCliente(asIso, tankaCodigo, transbordos),
      isotanque: asIso,
      indTank: asInd,
      hasTransbordo: true,
      hasIndustrializacao: true,
      orfaoOperacional: false,
      cadastroProduto: m.produto_nome || "",
      cadastroCliente: m.cliente_nome || "",
      cadastroLote: m.lot || "",
      observacao: m.observacao || "",
    });
  }

  const orphanMap = collectOrphanOperacionalNames(
    byName,
    indContainers,
    indStock
  );
  for (const [key, displayName] of orphanMap) {
    if (byName.has(key)) continue;
    byName.set(key, {
      id: `orfao:${key}`,
      sourceIds: { transbordo: null, industrializacao: null, mestre: null },
      tanka: displayName,
      tankaCodigo: displayName,
      codigo_itku: "",
      capacidade: 26000,
      densidade: "",
      volumeTb: 0,
      produtoTb: "",
      clienteTb: "",
      isotanque: null,
      indTank: null,
      hasTransbordo: false,
      hasIndustrializacao: false,
      orfaoOperacional: true,
      cadastroProduto: "",
      cadastroCliente: "",
      cadastroLote: "",
      observacao: "",
    });
  }

  return [...byName.values()]
    .map((row) => {
      const indState = computeIndTankState(
        [row.tankaCodigo, row.codigo_itku],
        indStock,
        indContainers
      );

      const indCadastroProduto = row.cadastroProduto || row.indTank?.product || "";
      const indCadastroCliente = row.cadastroCliente || row.indTank?.client || "";
      const indCadastroLote = row.cadastroLote || row.indTank?.lot || "";

      const authority = resolveTankaVolumeAuthority(indState, row.volumeTb);
      let volumeAtual = authority.volume;
      let volumeSource = authority.source;
      let produto = "";
      let cliente_nome = "";
      let lote = "";
      let densidade = row.densidade || "";

      if (
        volumeSource === "ind_container" ||
        volumeSource === "ind_stock"
      ) {
        produto = indState.produto || indCadastroProduto || row.produtoTb || "";
        cliente_nome =
          indState.cliente || indCadastroCliente || row.clienteTb || "";
        lote = indState.lote || indCadastroLote || "";
        if (indState.densidade) densidade = indState.densidade;
      } else if (volumeSource === "transbordo") {
        produto = row.produtoTb || indState.produto || indCadastroProduto || "";
        cliente_nome =
          row.clienteTb || indState.cliente || indCadastroCliente || "";
      } else if (volumeSource === "ind_empty") {
        volumeAtual = 0;
        produto = "";
        cliente_nome =
          indCadastroCliente || row.clienteTb || indState.cliente || "";
        lote = "";
      } else {
        volumeAtual = 0;
        produto = row.produtoTb || indCadastroProduto || indState.produto || "";
        cliente_nome =
          row.clienteTb || indCadastroCliente || indState.cliente || "";
        lote = indCadastroLote || indState.lote || "";
        volumeSource = row.orfaoOperacional
          ? "orfao_operacional"
          : row.hasTransbordo || row.hasIndustrializacao
            ? "cadastro_mestre"
            : "none";
      }

      return {
        id: row.id,
        tanka: row.tanka,
        tankaCodigo: row.tankaCodigo,
        codigo_itku: row.codigo_itku,
        capacidade: row.capacidade || 26000,
        densidade,
        volumeAtual: roundVolume(volumeAtual),
        produto,
        cliente_nome,
        lote,
        lotesFonte:
          volumeSource === "ind_container" || volumeSource === "ind_stock"
            ? indState.lotes
            : [],
        volumeSource,
        hasTransbordo: row.hasTransbordo,
        hasIndustrializacao: row.hasIndustrializacao,
        orfaoOperacional: Boolean(row.orfaoOperacional),
        isotanque: row.isotanque,
        indTank: row.indTank,
        sourceIds: row.sourceIds,
        produto_nome: produto,
        observacao: cleanText(row.observacao || ""),
      };
    })
    .sort((a, b) =>
      String(a.tankaCodigo).localeCompare(String(b.tankaCodigo), undefined, {
        numeric: true,
      })
    );
}

/**
 * Volume ocupado da tanka para Ordem de Transbordo / Validação.
 *
 * Precedência (via resolveTankaVolumeAuthority):
 * 1) Industrialização com volume > 0 (container / estoque MP)
 * 2) Ind vazia com footprint (Expedido / No Pátio 0 / tank_entries) → 0
 *    — ignora residual fantasma de OPs TB (ex.: TANKA 36)
 * 3) Saldo do ledger de Transbordo — tankas só-TB (ex.: REPCLEAN) precisam
 *    aparecer como origem e ocupar capacidade no destino
 *
 * Soma o líquido de validações pendentes (destinos Tankagem − origens tanka).
 *
 * @param {boolean} [aplicarPendenciasDestino=true] se false, só abate origens
 *   pendentes (saldo retirável na origem), sem contar fills ainda não físicos.
 */
export function computeTankaVolumeOcupado({
  isotanqueId,
  tankaCodigo,
  codigoItku = "",
  transbordos = [],
  ajustes = [],
  indStock = [],
  indContainers = [],
  validacoesPendentes = [],
  excludeValidacaoId = null,
  aplicarPendenciasDestino = true,
} = {}) {
  const indState = computeIndTankState(
    [tankaCodigo, codigoItku].filter(Boolean),
    indStock,
    indContainers
  );

  const volumeTb = computeTankaSaldo({
    isotanqueId,
    tankaCodigo,
    transbordos,
    ajustes,
  });

  const base = resolveTankaVolumeAuthority(indState, volumeTb, {
    allowTransbordoFallback: true,
  }).volume;

  const pend = sumPendenciasTankaVolume({
    isotanqueId,
    tankaCodigo,
    validacoesPendentes,
    excludeValidacaoId,
  });
  const pendNet =
    (aplicarPendenciasDestino ? pend.entrada : 0) - pend.saida;

  return roundVolume(Math.max(0, base + pendNet));
}

/**
 * Detalhe para visualização de tanka somente Industrialização
 * (ou quando o volume ativo veio do Ind).
 */
export function buildIndTankaDetalhe(tank) {
  if (!tank) return null;
  const volume = roundVolume(tank.volumeAtual || 0);
  const dens =
    parseFloat(String(tank.densidade || tank.indTank?.density || "0").replace(",", ".")) ||
    0;
  const lote = tank.lote || tank.indTank?.lot || "";
  const fonte = (Array.isArray(tank.lotesFonte) ? tank.lotesFonte : []).filter(
    (item) => (Number(item?.volume) || 0) > 0
  );

  const lotes =
    fonte.length > 0
      ? fonte.map((item) => {
          const itemVolume = roundVolume(item.volume || 0);
          const label = [item.lote || "—", item.produto].filter(Boolean).join(" · ");
          return {
            lote: fonte.length > 1 && item.produto ? label : item.lote || "—",
            volume: itemVolume,
            massa: dens > 0 ? roundMass(itemVolume * dens) : 0,
            data_envase: item.data_envase || null,
            operadores: item.operadores || [],
            transbordo_codigo: "",
          };
        })
      : volume > 0
        ? [
            {
              lote: lote || "—",
              volume,
              massa: dens > 0 ? roundMass(volume * dens) : 0,
              data_envase: null,
              operadores: [],
              transbordo_codigo: "",
            },
          ]
        : [];

  const origem =
    tank.volumeSource === "ind_container"
      ? "Industrialização — vasilhame"
      : tank.volumeSource === "ind_stock"
        ? "Industrialização — estoque"
        : tank.volumeSource === "ind_empty"
          ? "Industrialização — vazia"
          : tank.volumeSource === "ind_cadastro"
            ? "Industrialização — cadastro"
            : "";

  return {
    id: tank.id,
    tanka: tank.tankaCodigo || tank.tanka || "",
    codigo_itku: tank.codigo_itku || "",
    produto_nome: tank.produto || tank.produto_nome || "",
    produto_codigo: "",
    cliente_nome: tank.cliente_nome || "",
    densidade: dens || tank.densidade || "",
    capacidade: roundVolume(tank.capacidade || 0),
    volume_atual: volume,
    massa_atual: dens > 0 ? roundMass(volume * dens) : 0,
    origem_volume: origem,
    lotes,
    historico: [],
  };
}
