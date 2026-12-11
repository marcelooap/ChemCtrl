import {
  alignDestinosMassaToQuantidade,
  formatVolume,
  formatMass,
  formatQuantidade,
  formatNum,
  qtdEmbalagensFromVolume,
  contarEmbalagensUnitarias,
  formatDensidade,
  parseDensidade,
  roundVolume,
  roundMass,
  distributeByWeights,
  litrosFromMassaKg,
  resolveMassaOperacionalKg,
  resolvePesoLiquidoForaMargemDasOrigens,
  resolveVolumeMassaOperacional,
} from "@transbordo/lib/format";
import {
  normalizeUnidadeEntrada,
  isUnidadeMassaEntrada,
  isUnidadeVolumeEntrada,
  isEstoqueEmbalado,
  resolveEstoqueIdFromOrigemTransbordo,
} from "@transbordo/lib/estoqueSaldo";
import {
  isDestinoEstoqueEmbalado,
  labelTipoEmbalagem,
} from "@transbordo/lib/tiposEmbalagem";
import {
  calculateFIFOAllocation,
  expandOrigensForFifo,
} from "@transbordo/lib/fifo";
import { sameTanqueIdentity } from "@transbordo/lib/vasilhameComposicao";
import { resolveDensidadeOperacional } from "@transbordo/lib/densidadeOperacional";

const LABEL_ORIGEM_EMBALADO = "IBC / BOMBONA / TAMBOR";

function formatDate(d) {
  if (!d) return "-";
  const date = new Date(d + "T00:00:00");
  return date.toLocaleDateString("pt-BR");
}

function isOrigemEmbalado(origem, entradas = []) {
  const tipo = String(origem?.tipo_origem || "").trim().toLowerCase();
  if (
    tipo === "embalado" ||
    tipo === "ibc" ||
    tipo === "bombona" ||
    tipo === "tambor" ||
    origem?.embalado
  ) {
    return true;
  }
  if (!origem?.entrada_id) return false;
  return isEstoqueEmbalado(entradas.find((e) => e.id === origem.entrada_id));
}

function origemTankaCodigo(origem, isotanques = []) {
  if (origem?.tanka_codigo) return String(origem.tanka_codigo).trim();
  const byId = (isotanques || []).find((i) => i.id && i.id === origem?.entrada_id);
  const fromCadastro = byId?.tanka || byId?.codigo_itku || "";
  if (fromCadastro) return String(fromCadastro).trim();
  const codigo = String(origem?.entrada_codigo || "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
  const sep = codigo.indexOf(" - ");
  if (sep > 0) return codigo.slice(0, sep).trim();
  return codigo;
}

function origemVasilhameCodigo(origem, vasilhames = []) {
  const byId = (vasilhames || []).find(
    (v) => v.id && origem?.entrada_id && String(v.id) === String(origem.entrada_id)
  );
  if (byId) {
    return (
      formatEmbalagemPlacaBarril(byId.placa, byId.barril) ||
      String(byId.codigo || "").trim() ||
      ""
    );
  }

  const fromOrigem = formatEmbalagemPlacaBarril(origem?.placa, origem?.barril);
  if (fromOrigem) return fromOrigem;

  // Fallback: rótulo persistido "PLACA - Produto (N L)" / "BARRIL - Produto..."
  const codigo = String(origem?.entrada_codigo || "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
  const sep = codigo.indexOf(" - ");
  const hint = (sep > 0 ? codigo.slice(0, sep) : codigo).trim();
  if (hint && hint.toLowerCase() !== "vasilhame") return hint;
  return "";
}

function labelOrigemLinha(
  origem,
  isotanques = [],
  entradas = [],
  vasilhames = []
) {
  const tipo = String(origem?.tipo_origem || "").trim().toLowerCase();
  if (tipo === "tanka") return origemTankaCodigo(origem, isotanques) || "-";
  if (isOrigemEmbalado(origem, entradas)) return LABEL_ORIGEM_EMBALADO;
  if (tipo === "vasilhame") {
    return origemVasilhameCodigo(origem, vasilhames) || "Vasilhame";
  }
  return "Granel";
}

function stripLoteDoRotulo(nome) {
  return String(nome || "")
    .replace(/\s*[—–-]\s*Lote\s+.+$/i, "")
    .replace(/\s*\(\s*Lote\s+[^)]*\)\s*$/i, "")
    .trim();
}

function origemProdutoNome(origem, fallbackProduto) {
  const granel = !origem?.tipo_origem || origem.tipo_origem === "entrada";
  const codigo = origem?.entrada_codigo || "";
  if (codigo) {
    const withoutVol = codigo.replace(/\s*\([^)]*\)\s*$/, "").trim();
    const sep = withoutVol.indexOf(" - ");
    if (sep >= 0) {
      const nome = withoutVol.slice(sep + 3).trim();
      if (nome) return granel ? stripLoteDoRotulo(nome) || nome : nome;
    }
    if (granel) {
      const semLote = stripLoteDoRotulo(withoutVol);
      if (semLote && semLote !== withoutVol) return semLote;
    }
  }
  return fallbackProduto || "-";
}

function labelUnidade(unidade) {
  const um = normalizeUnidadeEntrada(unidade);
  if (um === "kg") return "kg";
  if (um === "lb") return "lb";
  if (um === "gal") return "gal";
  return "L";
}

/**
 * volume_* da origem está em massa (kg/lb) e precisa ÷ densidade → L?
 *
 * Regra:
 * - Embalado em kg/lb → converte
 * - Embalado em L/gal → mantém
 * - Granel em kg/lb → converte (legado); se o valor já estiver em L
 *   (volume × dens ≈ massa), mantém — evita L÷densidade (5.000 → 3.816)
 * - Granel em L/gal → mantém
 */
function origemVolumeEmMassa(origem, densidade) {
  const embalado =
    origem?.tipo_origem === "embalado" || Boolean(origem?.embalado);
  const um = normalizeUnidadeEntrada(
    origem?.unidade_medida || (embalado ? "kg" : "l")
  );

  if (embalado) return isUnidadeMassaEntrada(um);
  if (!isUnidadeMassaEntrada(um)) return false;

  const vol = Number(origem?.volume_retirado) || 0;
  const massa = Number(origem?.massa_retirada) || 0;
  const dens = parseDensidade(densidade);
  if (vol <= 0 || massa <= 0 || dens <= 0) return true;

  const tol = Math.max(1, Math.abs(massa) * 0.02);
  const asLitros = Math.abs(vol * dens - massa) <= tol;
  const asMassa = Math.abs(vol - massa) <= tol;
  if (asLitros && !asMassa) return false;
  if (asMassa && !asLitros) return true;
  return true;
}

/** UOM do OP para legendas/totais — massa só quando volume_* ainda está em kg/lb. */
function resolveUnidadeTransbordo(transbordo, _produtos = [], entradas = []) {
  const origens = transbordo?.origens || [];
  const dens = transbordo?.densidade;

  for (const o of origens) {
    if (origemVolumeEmMassa(o, dens)) {
      return normalizeUnidadeEntrada(o.unidade_medida || "kg");
    }
  }

  for (const o of origens) {
    if (isOrigemEmbalado(o, entradas) && o?.unidade_medida) {
      return normalizeUnidadeEntrada(o.unidade_medida);
    }
  }

  for (const o of origens) {
    if (o?.unidade_medida && isUnidadeVolumeEntrada(o.unidade_medida)) {
      return normalizeUnidadeEntrada(o.unidade_medida);
    }
  }

  return "l";
}

function destinoVolumeEmMassa(destino, origens = [], densidade) {
  const linked = origens.find(
    (o) => o?._uid && o._uid === destino?.origem_uid
  );
  if (linked) return origemVolumeEmMassa(linked, densidade);
  return origens.some((o) => origemVolumeEmMassa(o, densidade));
}

function resolveDensidadeDisplay(transbordo, produtos = [], entradas = []) {
  const dens = resolveDensidadeOperacional({
    densidade: transbordo?.densidade,
    produtos,
    produto:
      produtos.find((p) => p.id === transbordo?.produto_id) ||
      produtos.find(
        (p) =>
          p.codigo &&
          transbordo?.produto_codigo &&
          String(p.codigo) === String(transbordo.produto_codigo)
      ),
    entradas,
    origens: transbordo?.origens,
  });
  return dens > 0 ? formatDensidade(dens) : "-";
}

function resolveDensOperacao(transbordo, produtos = [], entradas = []) {
  return resolveDensidadeOperacional({
    densidade: transbordo?.densidade,
    produtos,
    produto:
      produtos.find((p) => String(p.id) === String(transbordo?.produto_id)) ||
      produtos.find(
        (p) =>
          p.codigo &&
          transbordo?.produto_codigo &&
          String(p.codigo) === String(transbordo.produto_codigo)
      ),
    entradas,
    origens: transbordo?.origens,
  });
}

function isDestinoTanquePatio(tipo) {
  return tipo === "Vasilhame" || tipo === "Tankagem";
}

function formatEmbalagemPlacaBarril(placa, barril) {
  const plate = String(placa || "").trim();
  const barrel = String(barril || "").trim();
  const hasBarril = Boolean(barrel) && !/^[-–—]+$/.test(barrel);
  const hasPlaca = Boolean(plate) && !/^[-–—]+$/.test(plate);
  if (hasPlaca && hasBarril) return `${plate} (${barrel})`;
  if (hasPlaca) return plate;
  if (hasBarril) return barrel;
  return "";
}

function embalagemDestinoLabel(destino) {
  const tipo = destino?.tipo_embalagem || "";
  if (tipo === "Tankagem") {
    return String(destino?.tanka_codigo || "").trim() || "-";
  }
  if (isDestinoEstoqueEmbalado(tipo)) {
    return labelTipoEmbalagem(tipo) || tipo || "-";
  }
  return formatEmbalagemPlacaBarril(destino?.placa, destino?.barril) || "-";
}

function findVasilhameDoDestino(destino, vasilhames = []) {
  const id = destino?.vasilhame_existente_id || destino?.vasilhame_id;
  if (id) {
    const byId = (vasilhames || []).find((v) => String(v.id) === String(id));
    if (byId) return byId;
  }
  const placa = String(destino?.placa || "").trim().toUpperCase();
  if (!placa) return null;
  const barril = String(destino?.barril || "").trim().toUpperCase();
  return (
    (vasilhames || []).find((v) => {
      if (String(v.placa || "").trim().toUpperCase() !== placa) return false;
      if (!barril) return true;
      return String(v.barril || "").trim().toUpperCase() === barril;
    }) || null
  );
}

/**
 * Tanque que já estava no pátio (fracionado) e neste OP deixou de ser fracionado.
 * Indicativo visual no card Destinos — o volume da linha continua sendo só o aporte do OP.
 */
function destinoCompletouTanque(destino, vasilhames = []) {
  if ((destino?.tipo_embalagem || "") !== "Vasilhame") return false;
  if (destino?.fracionado === true) return false;

  if (destino?.vasilhame_existente_id) return true;

  const destVol = roundVolume(destino?.volume_total || destino?.volume || 0);
  if (destVol <= 0) return false;

  const vasilhame = findVasilhameDoDestino(destino, vasilhames);
  if (!vasilhame || vasilhame.fracionado === true) return false;

  const tankVol = roundVolume(vasilhame.volume || 0);
  // Volume do tanque > aporte deste OP → havia conteúdo prévio e o OP completou/topou.
  return tankVol > destVol + 0.01;
}

function textoLacre(value) {
  const text = Array.isArray(value)
    ? value.map((item) => String(item || "").trim()).filter(Boolean).join(", ")
    : String(value ?? "").trim();
  if (!text || /^[-–—]+$/.test(text)) return "";
  return text;
}

function lacreDoDestino(destino, transbordo, vasilhames = []) {
  const fromDestino = textoLacre(destino?.lacres);
  if ((destino?.tipo_embalagem || "") !== "Vasilhame") {
    return fromDestino || "-";
  }
  if (fromDestino) return fromDestino;

  const codigo = String(transbordo?.codigo_transbordo || "").trim();
  const id = transbordo?.id;
  const fromVasilhame = (vasilhames || [])
    .filter((v) => {
      if (!sameTanqueIdentity(v.placa, v.barril, destino?.placa, destino?.barril)) {
        return false;
      }
      if (id && v.transbordo_id && String(v.transbordo_id) === String(id)) return true;
      if (codigo && String(v.numero_op || "").trim() === codigo) return true;
      if (codigo && String(v.codigo || "").trim() === codigo) return true;
      return (v.composicao || []).some(
        (c) => codigo && String(c.transbordo_codigo || "").trim() === codigo
      );
    })
    .map((v) => textoLacre(v.lacres))
    .find(Boolean);

  return fromVasilhame || "-";
}

function slicesPorLote(composicao = []) {
  const order = [];
  const map = new Map();
  for (const c of composicao) {
    const qL = roundVolume(c.quantidade_l || 0);
    if (qL <= 0) continue;
    const lote = String(c.lote || "").trim();
    const key = lote.toUpperCase();
    if (!map.has(key)) {
      map.set(key, { lote: lote || "-", quantidade_l: 0 });
      order.push(key);
    }
    const row = map.get(key);
    row.quantidade_l = roundVolume(row.quantidade_l + qL);
  }
  return order.map((key) => map.get(key));
}

function alignSlicesToVolume(slices, volume) {
  if (!slices.length) return slices;
  const target = roundVolume(volume || 0);
  const sum = roundVolume(slices.reduce((s, row) => s + row.quantidade_l, 0));
  if (target <= 0 || sum === target) return slices;
  const next = slices.map((row) => ({ ...row }));
  const last = next[next.length - 1];
  last.quantidade_l = roundVolume(Math.max(0, last.quantidade_l + (target - sum)));
  return next.filter((row) => row.quantidade_l > 0);
}

/**
 * Massa canônica do OP embalado: volume_* persistido em kg/lb.
 * Detecta massa corrompida por dens×kg (ex.: 1.665 → 1.848,15).
 */
function massaEmbaladoCanonico(volumePersistido, massaDeclarada, densidade) {
  const volKg = Number(volumePersistido) || 0;
  const massKg = Number(massaDeclarada) || 0;
  const densN = parseDensidade(densidade);
  if (
    volKg > 0 &&
    massKg > 0 &&
    densN > 0 &&
    Math.abs(densN - 1) > 1e-6 &&
    Math.abs(massKg - roundMass(volKg * densN)) <=
      Math.max(1, Math.abs(volKg) * 0.02) &&
    Math.abs(massKg - volKg) > Math.max(1, Math.abs(volKg) * 0.02)
  ) {
    return volKg;
  }
  return massKg > 0 ? massKg : volKg;
}

function massaDestino(destino, volume, densidade, isMassa) {
  if (isMassa) {
    const stored = Number(destino?.peso_liquido);
    const vol = Number(volume) || 0;
    if (Number.isFinite(stored) && stored > 0) {
      return massaEmbaladoCanonico(vol, stored, densidade);
    }
    return vol;
  }
  const vol = Number(volume) || 0;
  const dens = parseDensidade(densidade);
  const stored = Number(destino?.peso_liquido);
  // Prefere peso_liquido persistido (já alinhado ao residual fora da margem).
  if (Number.isFinite(stored) && stored > 0) {
    return resolveMassaOperacionalKg({
      volumeL: vol,
      densidade: dens,
      massaInformada: stored,
    });
  }
  if (vol > 0 && dens > 0) return roundMass(vol * dens);
  return null;
}

function volumeLitrosDisplay(valor, densidade, isMassa) {
  const n = Number(valor) || 0;
  if (n <= 0) return "-";
  if (isMassa) {
    const dens = parseDensidade(densidade);
    if (dens <= 0) return "-";
    return `${formatVolume(litrosFromMassaKg(n, dens), { empty: "-" })} L`;
  }
  return `${formatVolume(n, { empty: "-" })} L`;
}

function buildDestinoLinhas(destino, composicao, densidade, isMassa) {
  const tipo = destino?.tipo_embalagem || "";
  const volume = tipo === "Tankagem" ? destino?.volume : destino?.volume_total;
  const massa = massaDestino(destino, volume, densidade, isMassa);
  const slices = slicesPorLote(composicao);
  const lotesNome = [];
  for (const slice of slices) {
    if (!slice.lote || slice.lote === "-") continue;
    if (!lotesNome.includes(slice.lote)) lotesNome.push(slice.lote);
  }
  const loteUnico = lotesNome.length > 0 ? lotesNome.join(", ") : "-";

  if (tipo !== "Vasilhame" || slices.length < 2) {
    return [{ lote: loteUnico, volume, massa }];
  }

  const linhas = alignSlicesToVolume(slices, volume);
  if (linhas.length < 2) {
    return [{ lote: loteUnico, volume, massa }];
  }

  const massParts =
    massa != null
      ? distributeByWeights(
          massa,
          linhas.map((linha) => linha.quantidade_l)
        )
      : linhas.map(() => null);

  return linhas.map((linha, index) => ({
    lote: linha.lote || "-",
    volume: linha.quantidade_l,
    massa: massParts[index],
  }));
}

function isOrigemGranel(origem, entradas = []) {
  if (isOrigemEmbalado(origem, entradas)) return false;
  const tipo = String(origem?.tipo_origem || "").trim().toLowerCase();
  return !tipo || tipo === "entrada" || tipo === "granel";
}

function buildOrigemRows(
  transbordo,
  { isotanques, entradas, vasilhames, produtoNome, densOperacao, massaOperacionalKg }
) {
  const dens = densOperacao > 0 ? densOperacao : parseDensidade(transbordo?.densidade);
  const massaOp = roundMass(massaOperacionalKg || 0);
  const rows = [];
  const origens = transbordo?.origens || [];

  // Pré-calcula massas granel alinhadas à massa operacional do OP.
  const granelMassByIndex = new Map();
  if (massaOp > 0 && dens > 0) {
    const seeds = origens.map((o, idx) => {
      if (origemVolumeEmMassa(o, dens) || !isOrigemGranel(o, entradas)) {
        return { idx, massa: null };
      }
      const vol = Number(o.volume_retirado) || 0;
      return {
        idx,
        massa: resolveMassaOperacionalKg({
          volumeL: vol,
          densidade: dens,
          massaInformada: o.massa_retirada,
        }),
      };
    });
    const alignable = seeds.filter((s) => s.massa != null && s.massa > 0);
    if (alignable.length > 0) {
      const aligned = alignDestinosMassaToQuantidade(
        alignable.map((s) => ({ massa: s.massa })),
        massaOp
      );
      alignable.forEach((s, i) => {
        granelMassByIndex.set(s.idx, roundMass(aligned[i].massa));
      });
    }
  }

  origens.forEach((o, origemIndex) => {
    const origem = labelOrigemLinha(o, isotanques, entradas, vasilhames);
    const lotes = (o.lotes_retirados || []).filter((l) => (l.volume_retirado || 0) > 0);
    const produto = origemProdutoNome(o, produtoNome);
    const origemEmMassa = origemVolumeEmMassa(o, dens);
    const granel = isOrigemGranel(o, entradas);
    const entradaId = resolveEstoqueIdFromOrigemTransbordo(o) || o?.entrada_id || null;
    const massaOrigemAligned = granelMassByIndex.get(origemIndex);

    if (lotes.length > 1) {
      const volParts = lotes.map((l) => Number(l.volume_retirado) || 0);
      const massaTotalOrigem =
        massaOrigemAligned != null
          ? massaOrigemAligned
          : origemEmMassa
            ? massaEmbaladoCanonico(
                o.volume_retirado,
                o.massa_retirada,
                dens
              )
            : resolveMassaOperacionalKg({
                volumeL: o.volume_retirado,
                densidade: dens,
                massaInformada: o.massa_retirada,
              });
      const massParts =
        massaTotalOrigem > 0
          ? (() => {
              const aligned = alignDestinosMassaToQuantidade(
                volParts.map((v) => ({
                  massa:
                    dens > 0
                      ? roundMass(v * dens)
                      : 0,
                })),
                massaTotalOrigem
              );
              return aligned.map((row) => row.massa);
            })()
          : volParts.map(() => null);

      lotes.forEach((l, groupIndex) => {
        const vol = l.volume_retirado || 0;
        const massa = origemEmMassa
          ? massaEmbaladoCanonico(vol, l.massa_retirada ?? o.massa_retirada, dens)
          : massParts[groupIndex] != null
            ? massParts[groupIndex]
            : dens > 0
              ? roundMass(vol * dens)
              : o.massa_retirada;
        rows.push({
          origem,
          produto,
          lote: l.lote || "-",
          loteKey: String(l.lote || "").trim(),
          volume: volumeLitrosDisplay(vol, dens, origemEmMassa),
          massa: formatMass(massa, { empty: "-" }),
          isGranel: granel,
          origemIndex,
          entradaId,
          groupIndex,
          groupSize: lotes.length,
        });
      });
      return;
    }

    const vol = o.volume_retirado || 0;
    const massa = origemEmMassa
      ? massaEmbaladoCanonico(vol, o.massa_retirada, dens)
      : massaOrigemAligned != null
        ? massaOrigemAligned
        : resolveMassaOperacionalKg({
            volumeL: vol,
            densidade: dens,
            massaInformada: o.massa_retirada,
          });
    rows.push({
      origem,
      produto,
      lote: o.lote || "-",
      loteKey: String(o.lote || "").trim(),
      volume: volumeLitrosDisplay(vol, dens, origemEmMassa),
      massa: formatMass(massa, { empty: "-" }),
      isGranel: granel,
      origemIndex,
      entradaId,
      groupIndex: 0,
      groupSize: 1,
    });
  });
  return rows;
}

function buildDestinoRows(
  transbordo,
  { vasilhames, densOperacao: densResolved, massaOperacionalKg }
) {
  const origens = transbordo?.origens || [];
  const destinos = transbordo?.destinos || [];
  const densOperacao =
    densResolved > 0
      ? densResolved
      : parseDensidade(transbordo?.densidade);
  const destinoCompositions = calculateFIFOAllocation(
    expandOrigensForFifo(origens, densOperacao),
    destinos,
    densOperacao
  ).destinoCompositions;

  const massaOp = roundMass(massaOperacionalKg || 0);
  const massaByDestinoIndex = new Map();
  if (massaOp > 0 && densOperacao > 0) {
    const seeds = destinos.map((d, idx) => {
      if (destinoVolumeEmMassa(d, origens, densOperacao)) {
        return { idx, massa: null };
      }
      const tipo = d?.tipo_embalagem || "";
      const volume = tipo === "Tankagem" ? d?.volume : d?.volume_total;
      const massa = massaDestino(d, volume, densOperacao, false);
      return { idx, massa: massa != null ? roundMass(massa) : null };
    });
    const alignable = seeds.filter((s) => s.massa != null && s.massa > 0);
    if (alignable.length > 0) {
      const aligned = alignDestinosMassaToQuantidade(
        alignable.map((s) => ({ massa: s.massa })),
        massaOp
      );
      alignable.forEach((s, i) => {
        massaByDestinoIndex.set(s.idx, roundMass(aligned[i].massa));
      });
    }
  }

  const rows = [];
  destinos.forEach((d, i) => {
    const tipo = d.tipo_embalagem || "";
    const tanque = isDestinoTanquePatio(tipo);
    const embalado = isDestinoEstoqueEmbalado(tipo);
    const volumeEmMassa = destinoVolumeEmMassa(d, origens, densOperacao);
    const qtdFisica = embalado
      ? qtdEmbalagensFromVolume(
          d.volume_total ?? d.volume,
          d.volume_por_embalagem
        ) || contarEmbalagensUnitarias(d.quantidade_embalagens)
      : 0;
    const qtdEmb = embalado
      ? qtdFisica > 0
        ? formatNum(qtdFisica)
        : null
      : d.quantidade_embalagens != null && d.quantidade_embalagens !== ""
        ? formatQuantidade(Number(d.quantidade_embalagens) || 0, { empty: "" })
        : null;
    const linhas = buildDestinoLinhas(
      d,
      destinoCompositions[i],
      densOperacao,
      volumeEmMassa
    );
    const massaAligned = massaByDestinoIndex.get(i);
    const linhasComMassa =
      !volumeEmMassa &&
      massaAligned != null &&
      linhas.length === 1
        ? linhas.map((linha) => ({ ...linha, massa: massaAligned }))
        : !volumeEmMassa &&
            massaAligned != null &&
            linhas.length > 1
          ? (() => {
              const parts = alignDestinosMassaToQuantidade(
                linhas.map((linha) => ({
                  massa:
                    linha.massa != null
                      ? roundMass(linha.massa)
                      : densOperacao > 0
                        ? roundMass((Number(linha.volume) || 0) * densOperacao)
                        : 0,
                })),
                massaAligned
              );
              return linhas.map((linha, idx) => ({
                ...linha,
                massa: parts[idx].massa,
              }));
            })()
          : linhas;
    const lacre = lacreDoDestino(d, transbordo, vasilhames);
    const completado = destinoCompletouTanque(d, vasilhames);
    linhasComMassa.forEach((linha, groupIndex) => {
      rows.push({
        embalagem: tanque || embalado ? embalagemDestinoLabel(d) : "-",
        lote: linha.lote || "-",
        qtd: embalado ? (qtdEmb != null ? String(qtdEmb) : "-") : "-",
        volume: volumeLitrosDisplay(linha.volume, densOperacao, volumeEmMassa),
        massa: formatMass(linha.massa, { empty: "-" }),
        lacre,
        completado,
        groupId: i,
        groupIndex,
        groupSize: linhasComMassa.length,
      });
    });
  });
  return rows;
}

export function transbordoPdfFileName(codigo) {
  const safe = String(codigo || "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return `${safe || "Transbordo"}.pdf`;
}

/**
 * Volume operacional do transbordo em litros (mesma regra do modal de visualização).
 * Embalado em kg/lb persiste volume_* em massa — converte ÷ densidade → L.
 */
export function resolveTransbordoVolumeLitros(
  transbordo,
  { produtos = [], entradas = [] } = {}
) {
  if (!transbordo) return 0;

  const unidade = resolveUnidadeTransbordo(transbordo, produtos, entradas);
  const densOperacao = resolveDensOperacao(transbordo, produtos, entradas);
  const dens = densOperacao || parseDensidade(transbordo.densidade);
  const volRaw = Number(transbordo.volume_total ?? transbordo.volume) || 0;

  if (isUnidadeVolumeEntrada(unidade)) {
    return roundVolume(volRaw);
  }

  if (isUnidadeMassaEntrada(unidade)) {
    if (!(volRaw > 0)) return 0;
    // Sem densidade não dá para converter kg→L; mantém o persistido.
    if (!(dens > 0)) return roundVolume(volRaw);
    const massa = massaEmbaladoCanonico(
      volRaw,
      transbordo.massa_total,
      dens
    );
    return roundVolume(litrosFromMassaKg(massa, dens));
  }

  const totais = resolveVolumeMassaOperacional({
    volume: 0,
    massa: Number(transbordo.massa_total) || volRaw || 0,
    densidade: dens,
  });
  return totais.volume > 0 ? totais.volume : roundVolume(volRaw);
}

/** Mesmos dados e formatação do modal de visualização do transbordo. */
export function buildTransbordoViewModel({
  transbordo,
  produtos = [],
  entradas = [],
  isotanques = [],
  vasilhames = [],
} = {}) {
  if (!transbordo) return null;

  const produtoNome = transbordo.produto_nome || "";
  const unidade = resolveUnidadeTransbordo(transbordo, produtos, entradas);
  const unidadeLabel = labelUnidade(unidade);
  const isMassa = isUnidadeMassaEntrada(unidade);
  const isVolume = isUnidadeVolumeEntrada(unidade);
  const destinos = transbordo.destinos || [];
  const formatQtyOperacional = (valor) =>
    isMassa ? formatMass(valor, { empty: "-" }) : formatVolume(valor, { empty: "-" });
  const densOperacao = resolveDensOperacao(transbordo, produtos, entradas);
  const massaFromEntrada = isVolume
    ? resolvePesoLiquidoForaMargemDasOrigens(transbordo.origens, entradas)
    : 0;
  const massaOperacionalKg = isVolume
    ? resolveMassaOperacionalKg({
        volumeL: transbordo.volume_total,
        densidade: densOperacao || transbordo.densidade,
        massaInformada:
          massaFromEntrada > 0
            ? massaFromEntrada
            : transbordo.massa_total,
      })
    : roundMass(transbordo.massa_total || 0);
  const totaisResolvidos = resolveVolumeMassaOperacional({
    volume: isVolume ? transbordo.volume_total : 0,
    // Preserva massa operacional (fora da margem); só cai em L×dens se vazia.
    massa:
      isVolume && massaOperacionalKg > 0
        ? massaOperacionalKg
        : densOperacao > 0 && isVolume
          ? 0
          : transbordo.massa_total ??
            (isMassa ? transbordo.volume_total : 0) ??
            0,
    densidade: densOperacao || transbordo.densidade,
  });

  const codigo = String(transbordo.codigo_transbordo || "").trim();
  const massaTotalKg = isVolume
    ? totaisResolvidos.massa || massaOperacionalKg || transbordo.massa_total
    : null;

  return {
    codigo,
    fileName: transbordoPdfFileName(codigo),
    data: formatDate(transbordo.data),
    produto: `${transbordo.produto_codigo || ""} - ${produtoNome}`,
    produtoNome: produtoNome || "-",
    cliente: transbordo.cliente_nome || "-",
    densidade: resolveDensidadeDisplay(transbordo, produtos, entradas),
    operadores: transbordo.operadores || [],
    observacoes: transbordo.observacoes || "",
    showEmbalagem: destinos.some(
      (d) =>
        isDestinoTanquePatio(d.tipo_embalagem) ||
        isDestinoEstoqueEmbalado(d.tipo_embalagem)
    ),
    showQtd: destinos.some((d) => isDestinoEstoqueEmbalado(d.tipo_embalagem)),
    isMassa,
    isVolume,
    unidadeLabel,
    origemRows: buildOrigemRows(transbordo, {
      isotanques,
      entradas,
      vasilhames,
      produtoNome,
      densOperacao,
      massaOperacionalKg: isVolume ? massaTotalKg : 0,
    }),
    destinoRows: buildDestinoRows(transbordo, {
      vasilhames,
      densOperacao,
      massaOperacionalKg: isVolume ? massaTotalKg : 0,
    }),
    // Granel: volume_total já é L. Embalado em massa: volume_* é kg → L.
    volumeTotal: (() => {
      const litros = resolveTransbordoVolumeLitros(transbordo, {
        produtos,
        entradas,
      });
      return litros > 0
        ? `${formatVolume(litros, { empty: "-" })} L`
        : "-";
    })(),
    massaCaption: isMassa ? "Quantidade Total" : "Massa Total",
    massaTotal: isMassa
      ? `${formatQtyOperacional(
          massaEmbaladoCanonico(
            transbordo.volume_total,
            transbordo.massa_total,
            densOperacao || transbordo.densidade
          )
        )} ${unidadeLabel}`
      : `${formatMass(massaTotalKg, { empty: "-" })} kg`,
  };
}
