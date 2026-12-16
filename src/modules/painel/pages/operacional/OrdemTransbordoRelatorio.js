import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AlertCircle, ArrowLeft, Printer } from "lucide-react";
import { Button } from "@shared/components/ui/button";
import { A4Sheet, A4Viewer, ReportBadge, ReportFooter, ReportHeader, ReportInfoGrid, ReportNote, ReportSection, ReportSignatures, ReportTable, } from "@shared/components/report/A4Document";
import { entities } from "@transbordo/services/entities";
import { base44 } from "@industrializacao/api/base44Client";
import { resumoQuantidadeValidacao } from "@transbordo/lib/validacaoTransbordo";
import { toValidacaoViewModel } from "@industrializacao/lib/validacaoIndustrializacao";
import { VALIDACAO_MODULO, getValidacaoUnificadaById, } from "@shared/services/validacaoUnificada";
import { formatDensidade, formatMass, formatNum, qtdEmbalagensFromVolume, contarEmbalagensUnitarias, litrosFromMassaKg, massaKgFromLitrosOperacionais, parseDensidade, roundMass, roundVolume, } from "@transbordo/lib/format";
import { getLoteQuantidadeDeclarada, getQuantidadeNotaFiscal, kgToLoteUnidade, loteToKg, } from "@transbordo/lib/conversao";
import { normalizeUnidadeEntrada } from "@transbordo/lib/estoqueSaldo";
import { isOrigemEmbaladoMassa } from "@transbordo/lib/vasilhameComposicao";
import { isDestinoEstoqueEmbalado, isVasilhameLegadoEmbalado, labelTipoEmbalagem, } from "@transbordo/lib/tiposEmbalagem";
import { OPERACAO, OPERACAO_LABEL_KEY, ORIGEM_FLUXO, resolveOperacao, } from "@painel/lib/quitacaoOt";
import { resolveBackNav } from "@painel/lib/ordemTransbordoRelatorioNav";
import { isQuitacaoRelatorioDestino, loadQuitacaoRelatorioValidacao, } from "@painel/lib/ordemTransbordoRelatorioFromQuitacao";
import { computeOperationDuration } from "@shared/lib/operationHours";
const LOGO_SRC = "/icons/chemctrl-logo.svg";
const ORIGEM_TIPO_LABEL_KEYS = {
    entrada: "transbordo.validacao.origemTipo.granel",
    granel: "transbordo.validacao.origemTipo.granel",
    tanka: "transbordo.validacao.origemTipo.tanka",
    // Expedição Ind grava origem como container no pátio (= tanka).
    ind_container: "transbordo.validacao.origemTipo.tanka",
    expedicao: "transbordo.validacao.origemTipo.tanka",
    vasilhame: "transbordo.validacao.origemTipo.vasilhame",
    embalado: "transbordo.validacao.origemTipo.embalado",
    materia_prima: "painel.operacional.ordemTransbordo.relatorio.origemTipo.materiaPrima",
};
const DASH = "-";
function isExpedicaoTipo(value) {
    const tipo = String(value || "")
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
    return tipo === "expedicao";
}
function isExpedicaoRelatorio(validacao, transbordo) {
    if (!validacao && !transbordo)
        return false;
    if (validacao?.tipo === "expedicao")
        return true;
    if (String(transbordo?.modo || "").toLowerCase() === "expedicao")
        return true;
    if (isExpedicaoTipo(transbordo?.destination_type))
        return true;
    const destinos = Array.isArray(transbordo?.destinos) ? transbordo.destinos : [];
    if (destinos.some((d) => isExpedicaoTipo(d?.tipo_embalagem)))
        return true;
    const destinations = Array.isArray(transbordo?.destinations)
        ? transbordo.destinations
        : [];
    return destinations.some((d) => isExpedicaoTipo(d?.type));
}
/** Rótulo de tanka no relatório: "Tanka 38". */
function formatTankaIdentificacao(value) {
    const raw = String(value || "").trim();
    if (!raw)
        return "";
    return /^tanka\b/i.test(raw) ? raw : `Tanka ${raw}`;
}
/**
 * Densidade do payload de expedição: ChemFlow usa `densidade`;
 * Ind historicamente gravava `density`.
 */
function resolveDensidadePayload(transbordo, granel) {
    const candidates = [
        transbordo?.densidade,
        transbordo?.density,
        granel?.densidade,
        granel?.lotes?.[0]?.densidade,
    ];
    for (const value of candidates) {
        const dens = parseDensidade(value);
        if (dens > 0)
            return dens;
    }
    return 0;
}
/** Inferência dens = massa / volume quando o payload antigo omitiu densidade. */
function densFromMassaVolume(transbordo) {
    const pools = [
        ...(Array.isArray(transbordo?.destinos) ? transbordo.destinos : []),
        ...(Array.isArray(transbordo?.destinations) ? transbordo.destinations : []),
    ];
    for (const d of pools) {
        const vol = Number(d?.volume_total ?? d?.volume) || 0;
        const mass = Number(d?.peso_liquido) ||
            Number(d?.net_weight) ||
            Number(d?.mass) ||
            0;
        if (vol > 0 && mass > 0) {
            const dens = mass / vol;
            if (dens > 0)
                return dens;
        }
    }
    return 0;
}
function asPayloadObject(v) {
    if (v == null)
        return null;
    if (typeof v === "string") {
        try {
            const parsed = JSON.parse(v);
            return typeof parsed === "object" && parsed != null ? parsed : null;
        }
        catch {
            return null;
        }
    }
    return typeof v === "object" ? v : null;
}
function fmtDate(value) {
    if (!value)
        return DASH;
    const raw = String(value);
    const iso = raw.length === 10 ? `${raw}T00:00:00` : raw;
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? raw : date.toLocaleDateString("pt-BR");
}
function fmtDateTime(value) {
    if (!value)
        return DASH;
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? String(value)
        : date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}
function isMassaUnidade(unidade) {
    const u = String(unidade || "").toLowerCase();
    return u === "kg" || u === "lb";
}
function orDash(value) {
    const text = typeof value === "string" ? value.trim() : value;
    return text || text === 0 ? text : DASH;
}
function volumeOrDash(value) {
    const n = Number(value) || 0;
    return n > 0 ? `${formatNum(n, 2)} L` : DASH;
}
function massaOrDash(value, unidade = "kg") {
    const n = Number(value) || 0;
    return n > 0 ? `${formatMass(n)} ${unidade}` : DASH;
}
/**
 * Massa exibida na origem embalada: recupera o saldo inteiro perdido no
 * round-trip kg→L→kg (1.000 kg @ 1,09 → 917 L → 999,53 kg).
 */
function origemMassaExibida(origem, dens) {
    const raw = Number(origem?.massa_retirada) || Number(origem?.volume_retirado) || 0;
    if (!(raw > 0))
        return 0;
    const densN = parseDensidade(dens);
    if (!(densN > 0))
        return raw;
    const litros = litrosFromMassaKg(raw, densN);
    return massaKgFromLitrosOperacionais(litros, densN, raw);
}
/**
 * Destino com origem embalada em kg/lb persiste volume_* na UOM de massa.
 * Ex.: volume_total=6125 + peso_liquido=6125 + dens=1,25 → 4.900 L.
 */
function destinoVolumeOperacionalL(destino, origens = [], dens) {
    const raw = Number(destino?.volume_total ?? destino?.volume) || 0;
    if (!(raw > 0))
        return 0;
    const densN = parseDensidade(dens);
    const massa = Number(destino?.peso_liquido) || 0;
    const list = Array.isArray(origens) ? origens : [];
    const origemLinked = list.find((o) => o?._uid && o._uid === destino?.origem_uid);
    const origemEmbaladoMassa = (origemLinked && isOrigemEmbaladoMassa(origemLinked)) ||
        list.some(isOrigemEmbaladoMassa);
    let volumeEmMassa = origemEmbaladoMassa;
    if (!volumeEmMassa && densN > 0 && massa > 0) {
        const tol = Math.max(1, Math.abs(massa) * 0.02);
        const asLitros = Math.abs(raw * densN - massa) <= tol;
        const asMassa = Math.abs(raw - massa) <= tol;
        volumeEmMassa = asMassa && !asLitros;
    }
    if (!volumeEmMassa || !(densN > 0)) {
        return roundVolume(raw);
    }
    if (massa > 0) {
        return roundVolume(litrosFromMassaKg(massa, densN));
    }
    const um = normalizeUnidadeEntrada(origemLinked?.unidade_medida ||
        list.find(isOrigemEmbaladoMassa)?.unidade_medida ||
        "kg");
    const kg = um === "lb" ? roundMass(raw * 0.453592) : roundMass(raw);
    return roundVolume(litrosFromMassaKg(kg, densN));
}
const GRANEL_TIPOS = new Set(["entrada", "granel"]);
/**
 * Identificação da origem.
 * Para granel o tipo já aparece na coluna ao lado — basta a NF-e.
 * Expedição / tanka Ind: identifica a tanka (ex.: "Tanka 38").
 */
function origemIdentificacao(origem, granel) {
    const codigo = String(origem?.entrada_codigo || "").trim();
    const tipoOrigem = String(origem?.tipo_origem || "").toLowerCase();
    if (GRANEL_TIPOS.has(tipoOrigem)) {
        const nf = String(granel?.nota_fiscal || "").trim() ||
            (codigo.match(/NF-?e?\s*[:nº]*\s*([\w./-]+)/i)?.[1] ?? "");
        return nf ? `NF-e ${nf}` : DASH;
    }
    if (tipoOrigem === "ind_container" ||
        tipoOrigem === "expedicao" ||
        tipoOrigem === "tanka") {
        const tankaRaw = String(origem?.tanka_codigo || "").trim() ||
            String(origem?.container_number || "").trim() ||
            String(origem?.placa || "").trim();
        if (tankaRaw)
            return orDash(formatTankaIdentificacao(tankaRaw));
        if (codigo) {
            const semVolume = codigo.replace(/\s*\([^)]*\)\s*$/, "").trim();
            const sep = semVolume.indexOf(" - ");
            const head = sep > 0 ? semVolume.slice(0, sep).trim() : semVolume;
            return orDash(formatTankaIdentificacao(head));
        }
    }
    // Rótulos de tanka/vasilhame vêm como "TANKA 34 - PRODUTO (20.805 L)";
    // produto e volume já têm colunas próprias, então basta o código.
    const semVolume = codigo.replace(/\s*\([^)]*\)\s*$/, "").trim();
    const sep = semVolume.indexOf(" - ");
    return orDash(sep > 0 ? semVolume.slice(0, sep).trim() : semVolume);
}
/** Classifica o destino para escolher o layout de colunas da tabela. */
function classifyDestinoKind(destino) {
    const tipo = String(destino?.tipo_embalagem || "");
    const tipoLower = tipo.toLowerCase();
    if (isExpedicaoTipo(tipo))
        return "expedicao";
    if (tipoLower === "vasilhame")
        return "vasilhame";
    if (tipoLower === "tankagem")
        return "tankagem";
    if (isDestinoEstoqueEmbalado(tipo) || isVasilhameLegadoEmbalado(tipo)) {
        return "embalado";
    }
    if (destino?.tanka_id || destino?.tanka_codigo)
        return "tankagem";
    // Fallback: envase em tanque (placa/barril) sem tanka.
    if (destino?.placa || destino?.barril)
        return "vasilhame";
    return "vasilhame";
}
/**
 * Quantidade de operações da OT por categoria de destino.
 * Vasilhame = 1; Tankagem = 1; IBC/Bombona/Tambor (qualquer combinação) = 1.
 * Categorias distintas somam (ex.: vasilhame + tankagem = 2).
 */
function countOperacoesDestino(destinos) {
    const categories = new Set();
    for (const destino of destinos || []) {
        const kind = classifyDestinoKind(destino);
        if (kind === "embalado")
            categories.add("embalado");
        else if (kind === "tankagem")
            categories.add("tankagem");
        else if (kind === "vasilhame")
            categories.add("vasilhame");
        else if (kind === "expedicao")
            categories.add("expedicao");
        else
            categories.add(kind || "vasilhame");
    }
    return categories.size;
}
function destinoGroupKey(destino) {
    const tipo = String(destino?.tipo_embalagem || "").trim();
    if (tipo)
        return tipo;
    return classifyDestinoKind(destino);
}
function formatLacres(value) {
    if (Array.isArray(value)) {
        const list = value.map((v) => String(v || "").trim()).filter(Boolean);
        return list.length > 0 ? list.join(", ") : DASH;
    }
    return orDash(value);
}
/** Placa e barril em uma célula: "PLACA (BARRIL)", ou só o que existir. */
function formatPlacaBarril(placa, barril) {
    const p = String(placa || "").trim();
    const b = String(barril || "").trim();
    if (p && b)
        return `${p} (${b})`;
    if (p)
        return p;
    if (b)
        return b;
    return DASH;
}
function firstLoteGranel(granel) {
    if (Array.isArray(granel?.lotes) && granel.lotes.length > 0) {
        return granel.lotes[0];
    }
    return granel || null;
}
/** Quantidade da NF informada na Nova Ordem (não o peso líquido ajustado). */
function qtdNotaFromGranel(granel) {
    if (!granel)
        return null;
    const lote = firstLoteGranel(granel);
    const lotesCount = Array.isArray(granel.lotes) ? granel.lotes.length : 1;
    const quantidade = Number(getLoteQuantidadeDeclarada(lote)) ||
        Number(getQuantidadeNotaFiscal(lote, granel, { lotesCount })) ||
        0;
    // UOM do lote (formulário); o header do payload granel é sempre kg.
    const unidade = String(lote?.unidade_medida || "").trim() || "kg";
    if (!(quantidade > 0))
        return null;
    return { quantidade, unidade };
}
/**
 * Diferença pesagem × NF quando fora da margem.
 * Positivo = peso líquido maior que a NF; negativo = menor.
 */
function diferencaPesagemGranel(granel) {
    if (!granel || granel.granel_margem !== "fora")
        return null;
    const pesoLiquido = Number(granel.granel_peso_liquido) || 0;
    if (!(pesoLiquido > 0))
        return null;
    const lote = firstLoteGranel(granel);
    const qtdNota = qtdNotaFromGranel(granel);
    if (!qtdNota)
        return null;
    const densidade = lote?.densidade || granel.densidade || "";
    const unidade = qtdNota.unidade || "kg";
    const qtdNotaKg = loteToKg({
        quantidade: qtdNota.quantidade,
        unidade_medida: unidade,
        densidade,
        tipo_recebimento: "granel",
    });
    const difKg = pesoLiquido - qtdNotaKg;
    if (!Number.isFinite(difKg) || Math.abs(difKg) < 0.5)
        return null;
    const qtdRealUnidade = kgToLoteUnidade(pesoLiquido, unidade, densidade);
    const difUnidade = qtdRealUnidade - qtdNota.quantidade;
    const sign = difKg > 0 ? "+" : "";
    const um = String(unidade).toLowerCase();
    const texto = um === "kg" || um === "kgs"
        ? `${sign}${formatMass(difKg)} kg`
        : `${sign}${formatNum(difUnidade, 2)} ${unidade} (${sign}${formatMass(difKg)} kg)`;
    return { difKg, difUnidade, texto };
}
function colItem(t) {
    return {
        key: "item",
        label: t("painel.operacional.ordemTransbordo.relatorio.columns.item"),
        align: "center",
        width: "7%",
        nowrap: true,
    };
}
function columnsForDestinoKind(kind, t) {
    if (kind === "expedicao") {
        return [
            colItem(t),
            {
                key: "placaBarril",
                label: t("painel.operacional.ordemTransbordo.relatorio.columns.placaBarril"),
                width: "22%",
                nowrap: true,
            },
            {
                key: "volume",
                label: t("painel.operacional.ordemTransbordo.relatorio.columns.volume"),
                align: "right",
                width: "16%",
                nowrap: true,
            },
            {
                key: "peso",
                label: t("painel.operacional.ordemTransbordo.relatorio.columns.pesoLiquido"),
                align: "right",
                width: "14%",
                nowrap: true,
            },
            {
                key: "motorista",
                label: t("painel.operacional.ordemTransbordo.relatorio.columns.motorista"),
                width: "14%",
                nowrap: true,
            },
            {
                key: "lacres",
                label: t("painel.operacional.ordemTransbordo.relatorio.columns.lacres"),
                width: "27%",
                nowrap: true,
            },
        ];
    }
    if (kind === "vasilhame") {
        return [
            colItem(t),
            {
                key: "placaBarril",
                label: t("painel.operacional.ordemTransbordo.relatorio.columns.placaBarril"),
                width: "22%",
                nowrap: true,
            },
            {
                key: "volume",
                label: t("painel.operacional.ordemTransbordo.relatorio.columns.volume"),
                align: "right",
                width: "16%",
                nowrap: true,
            },
            {
                key: "peso",
                label: t("painel.operacional.ordemTransbordo.relatorio.columns.pesoLiquido"),
                align: "right",
                width: "14%",
                nowrap: true,
            },
            {
                key: "eslinga",
                label: t("painel.operacional.ordemTransbordo.relatorio.columns.eslinga"),
                width: "14%",
                nowrap: true,
            },
            {
                key: "lacres",
                label: t("painel.operacional.ordemTransbordo.relatorio.columns.lacres"),
                width: "27%",
                nowrap: true,
            },
        ];
    }
    if (kind === "tankagem") {
        return [
            colItem(t),
            {
                key: "identificacao",
                label: t("painel.operacional.ordemTransbordo.relatorio.columns.identificacao"),
                width: "40%",
            },
            {
                key: "volume",
                label: t("painel.operacional.ordemTransbordo.relatorio.columns.volume"),
                align: "right",
                width: "26%",
                nowrap: true,
            },
            {
                key: "peso",
                label: t("painel.operacional.ordemTransbordo.relatorio.columns.pesoLiquido"),
                align: "right",
                width: "27%",
                nowrap: true,
            },
        ];
    }
    // IBC / Bombona / Tambor / demais embalados unitários
    return [
        colItem(t),
        {
            key: "quantidade",
            label: t("painel.operacional.ordemTransbordo.relatorio.columns.quantidadeEmbalagens"),
            align: "right",
            width: "22%",
            nowrap: true,
        },
        {
            key: "volume",
            label: t("painel.operacional.ordemTransbordo.relatorio.columns.volume"),
            align: "right",
            width: "35%",
            nowrap: true,
        },
        {
            key: "peso",
            label: t("painel.operacional.ordemTransbordo.relatorio.columns.pesoLiquido"),
            align: "right",
            width: "36%",
            nowrap: true,
        },
    ];
}
function destinoPesoLiquido(item, volL, dens) {
    const informado = Number(item?.peso_liquido) ||
        Number(item?.net_weight) ||
        Number(item?.mass) ||
        0;
    if (informado > 0)
        return informado;
    const densN = parseDensidade(dens);
    if (volL > 0 && densN > 0)
        return roundMass(volL * densN);
    return 0;
}
/** IBC/bombona/tambor: fração de embalagem (ex.: 0,411) ainda é 1 unidade física. */
function qtdEmbFisicaDestino(item) {
    const fromVol = qtdEmbalagensFromVolume(item?.volume_total ?? item?.volume, item?.volume_por_embalagem);
    if (fromVol > 0)
        return fromVol;
    return contarEmbalagensUnitarias(item?.quantidade_embalagens);
}
function buildDestinoRow(item, index, kind, t, { origens = [], densidade } = {}) {
    const volL = destinoVolumeOperacionalL(item, origens, densidade);
    const volumeText = volumeOrDash(volL);
    const fracionado = kind === "vasilhame" && item?.fracionado === true;
    const peso = destinoPesoLiquido(item, volL, densidade);
    return {
        __key: `${item?.origem_uid || "destino"}-${index}`,
        item: String(index + 1).padStart(2, "0"),
        identificacao: orDash(kind === "tankagem"
            ? formatTankaIdentificacao(item?.tanka_codigo)
            : item?.tanka_codigo),
        placaBarril: formatPlacaBarril(item?.placa, item?.barril),
        quantidade: kind === "embalado"
            ? (() => {
                const qtd = qtdEmbFisicaDestino(item);
                return qtd > 0 ? formatNum(qtd) : DASH;
            })()
            : Number(item?.quantidade_embalagens) > 0
                ? formatNum(Number(item.quantidade_embalagens))
                : DASH,
        volume: fracionado ? (_jsxs("div", { className: "a4-cell-stack", children: [_jsx("span", { children: volumeText }), _jsx(ReportBadge, { variant: "neutral", children: t("painel.operacional.ordemTransbordo.relatorio.fracionado") })] })) : (volumeText),
        peso: massaOrDash(peso),
        eslinga: orDash(item?.eslinga),
        motorista: orDash(item?.motorista || item?.driver),
        lacres: formatLacres(item?.lacres),
    };
}
/**
 * Agrupa destinos por tipo de embalagem, preservando a ordem de aparição.
 * Cada grupo vira uma tabela com colunas adequadas ao tipo.
 */
function groupDestinosByTipo(destinos, t, { origens = [], densidade } = {}) {
    const groups = [];
    const indexByKey = new Map();
    destinos.forEach((destino) => {
        const key = destinoGroupKey(destino);
        const kind = classifyDestinoKind(destino);
        let group = indexByKey.has(key) ? groups[indexByKey.get(key)] : null;
        if (!group) {
            const tipo = String(destino?.tipo_embalagem || "").trim();
            const label = labelTipoEmbalagem(tipo) ||
                t(`painel.operacional.ordemTransbordo.relatorio.destinoTipos.${kind}`);
            group = {
                key,
                kind,
                label,
                columns: columnsForDestinoKind(kind, t),
                rows: [],
            };
            indexByKey.set(key, groups.length);
            groups.push(group);
        }
        group.rows.push(buildDestinoRow(destino, group.rows.length, group.kind, t, {
            origens,
            densidade,
        }));
    });
    return groups;
}
/** Lotes envolvidos na operação, sem repetição, na ordem em que aparecem. */
function coletarLotes(validacao, origens, granel = null) {
    const lotes = [];
    const push = (value) => {
        const lote = String(value || "").trim();
        if (lote && !lotes.includes(lote))
            lotes.push(lote);
    };
    origens.forEach((origem) => {
        const retirados = Array.isArray(origem?.lotes_retirados)
            ? origem.lotes_retirados
            : [];
        if (retirados.length > 0) {
            retirados
                .filter((item) => Number(item?.volume_retirado) > 0)
                .forEach((item) => push(item?.lote));
        }
        push(origem?.lote);
    });
    const granelLotes = Array.isArray(granel?.lotes) ? granel.lotes : [];
    granelLotes.forEach((lote) => push(lote?.lote));
    push(granel?.lote);
    push(validacao?.lote);
    return lotes;
}
/** Nº do documento estável e legível, usado no cabeçalho e no rodapé. */
function buildDocumentId(validacao, { recebimento = false } = {}) {
    if (recebimento) {
        const numero = String(validacao?.numero ?? "").padStart(4, "0");
        return `REC-${numero || "0000"}`;
    }
    if (validacao?._quitacaoOrigemFluxo === ORIGEM_FLUXO.PRODUCAO ||
        validacao?.tipo === "producao") {
        const op = String(validacao?.numero || "").trim();
        if (op) {
            if (/^op\b/i.test(op))
                return op.toUpperCase().replace(/\s+/g, "-");
            const digits = op.match(/(\d+)/)?.[1];
            return digits ? `OP-${digits.padStart(4, "0")}` : op;
        }
    }
    const numero = String(validacao?.numero ?? "").padStart(4, "0");
    return `OT-${numero || "0000"}`;
}
function isRecebimentoRelatorioPath(pathname) {
    return String(pathname || "").includes("/logistica/recebimento");
}
/** Normaliza origem do recebimento para embalado | vasilhame. */
function resolveTipoRecebimentoRelatorio(validacao, entrada) {
    const firstLote = Array.isArray(entrada?.lotes) && entrada.lotes.length > 0
        ? entrada.lotes[0]
        : null;
    const candidates = [
        validacao?.origem_tipo,
        validacao?.tipo_recebimento,
        firstLote?.tipo_recebimento,
        firstLote?.embalado || entrada?.embalado ? "embalado" : null,
    ];
    for (const value of candidates) {
        const tipo = String(value || "")
            .trim()
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "");
        if (tipo === "embalado")
            return "embalado";
        if (tipo === "vasilhame")
            return "vasilhame";
    }
    // Fallback estrutural: placa/barril ⇒ vasilhame; embalagem unitária ⇒ embalado.
    if (firstLote?.placa ||
        validacao?.placa ||
        firstLote?.barril ||
        validacao?.barril) {
        return "vasilhame";
    }
    if (firstLote?.tipo_embalagem || entrada?.tipo_embalagem) {
        return "embalado";
    }
    return "embalado";
}
function coletarLotesRecebimento(validacao, entrada) {
    const lotes = Array.isArray(entrada?.lotes) ? entrada.lotes : [];
    if (lotes.length > 0)
        return lotes;
    if (!entrada && !validacao)
        return [];
    return [
        {
            lote: validacao?.lote || entrada?.lote || "",
            nota_fiscal: validacao?.nota_fiscal || entrada?.nota_fiscal || "",
            tipo_embalagem: entrada?.tipo_embalagem || "",
            peso_liquido: entrada?.peso_liquido ?? validacao?.quantidade,
            quantidade_embalagens: entrada?.quantidade_embalagens,
            local_armazenagem: entrada?.local_armazenagem,
            qtd_paletes: entrada?.qtd_paletes,
            placa: validacao?.placa || entrada?.placa || "",
            barril: validacao?.barril || entrada?.barril || "",
            volume: entrada?.volume ?? validacao?.quantidade,
            tara: entrada?.tara,
            peso_bruto: entrada?.peso_bruto,
            lacres: entrada?.lacres,
            eslinga: entrada?.eslinga,
            gps: entrada?.gps,
            menor_teste: entrada?.menor_teste,
            densidade: entrada?.densidade,
            data_fabricacao: entrada?.data_fabricacao,
            data_validade: entrada?.data_validade,
            quantidade: entrada?.quantidade ?? validacao?.quantidade,
            unidade_medida: entrada?.unidade_medida || validacao?.unidade_medida,
        },
    ];
}
/**
 * Flag `filtrado` do cadastro — mesma base usada na coluna Operação da Quitação OT
 * para distinguir Filtração de Convencional.
 */
async function resolveProdutoFiltrado(record) {
    const produtoId = record?.produto_id;
    const produtoCodigo = String(record?.produto_codigo || "").trim();
    try {
        if (produtoId != null && produtoId !== "") {
            const row = await entities.produtos.get(produtoId);
            if (row)
                return Boolean(row.filtrado);
        }
        if (produtoCodigo) {
            const rows = await entities.produtos.filter({ codigo: produtoCodigo });
            if (Array.isArray(rows) && rows[0])
                return Boolean(rows[0].filtrado);
        }
    }
    catch {
        /* cadastro indisponível: assume não filtrado (Convencional) */
    }
    return false;
}
/**
 * Classifica a OT com a mesma regra da Quitação OT (coluna Operação).
 * Produção → Industrialização; demais seguem resolveOperacao.
 */
function resolveOperacaoRelatorio({ destino, origens, produtoFiltrado, quitacaoOperacao, quitacaoOrigemFluxo, }) {
    if (quitacaoOperacao === OPERACAO.INDUSTRIALIZACAO ||
        destino === "producao" ||
        quitacaoOrigemFluxo === ORIGEM_FLUXO.PRODUCAO) {
        return OPERACAO.INDUSTRIALIZACAO;
    }
    const origemFluxo = quitacaoOrigemFluxo ||
        (destino === "quitacao-expedicao"
            ? ORIGEM_FLUXO.EXPEDICAO
            : destino === "industrializacao" ||
                destino === "quitacao-transbordo-ind"
                ? ORIGEM_FLUXO.TRANSBORDO_IND
                : ORIGEM_FLUXO.TRANSBORDO);
    return resolveOperacao({
        origem_fluxo: origemFluxo,
        origens,
        produto_filtrado: Boolean(produtoFiltrado),
    });
}
export default function OrdemTransbordoRelatorio() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const { destino, id } = useParams();
    const backNav = useMemo(() => resolveBackNav(location), [location]);
    const isRecebimentoRelatorio = useMemo(() => isRecebimentoRelatorioPath(location?.pathname), [location?.pathname]);
    const [validacao, setValidacao] = useState(null);
    const [produtoFiltrado, setProdutoFiltrado] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    useEffect(() => {
        let active = true;
        async function load() {
            setLoading(true);
            setError("");
            setProdutoFiltrado(false);
            try {
                let record = null;
                if (isQuitacaoRelatorioDestino(destino)) {
                    record = await loadQuitacaoRelatorioValidacao(destino, id);
                }
                else if (destino === "industrializacao") {
                    record = toValidacaoViewModel(await getValidacaoUnificadaById({
                        id,
                        modulo: VALIDACAO_MODULO.INDUSTRIALIZACAO,
                    }));
                }
                else {
                    record = await getValidacaoUnificadaById({
                        id,
                        modulo: VALIDACAO_MODULO.TRANSBORDO,
                    });
                }
                if (!active)
                    return;
                if (!record) {
                    setError(t(isRecebimentoRelatorio
                        ? "painel.logistica.recebimento.relatorio.notFound"
                        : "painel.operacional.ordemTransbordo.relatorio.notFound"));
                    setValidacao(null);
                    return;
                }
                setValidacao(record);
                // Filtração só se aplica a OTs ChemFlow (Quitação OT / resolveOperacao).
                if (!isRecebimentoRelatorio &&
                    destino !== "industrializacao" &&
                    destino !== "producao" &&
                    destino !== "quitacao-transbordo-ind" &&
                    destino !== "quitacao-expedicao") {
                    const filtrado = await resolveProdutoFiltrado(record);
                    if (active)
                        setProdutoFiltrado(filtrado || Boolean(record.produto_filtrado));
                }
            }
            catch (err) {
                console.error("[OrdemTransbordoRelatorio] load:", err);
                if (active) {
                    setError(t(isRecebimentoRelatorio
                        ? "painel.logistica.recebimento.relatorio.loadError"
                        : "painel.operacional.ordemTransbordo.relatorio.loadError"));
                    setValidacao(null);
                    setProdutoFiltrado(false);
                }
            }
            finally {
                if (active)
                    setLoading(false);
            }
        }
        load();
        return () => {
            active = false;
        };
    }, [destino, id, isRecebimentoRelatorio, t]);
    const handleBack = useCallback(() => navigate(backNav.path), [backNav.path, navigate]);
    const backLabel = t(backNav.labelKey);
    const handlePrint = useCallback(() => window.print(), []);
    const transbordo = asPayloadObject(validacao?.transbordo_payload) ||
        validacao?.transbordo_payload ||
        null;
    const granel = asPayloadObject(validacao?.granel_payload) ||
        asPayloadObject(validacao?.entrada_payload) ||
        validacao?.granel_payload ||
        null;
    // Nome do documento na impressão / aba (Recebimento - Nº X - Tipo).
    useEffect(() => {
        if (!isRecebimentoRelatorio || !validacao)
            return;
        const entrada = asPayloadObject(validacao?.entrada_payload) ||
            asPayloadObject(validacao?.granel_payload) ||
            validacao?.entrada_payload ||
            validacao?.granel_payload ||
            null;
        const tipoRecebimento = resolveTipoRecebimentoRelatorio(validacao, entrada);
        const tipoLabel = t(`painel.logistica.recebimento.tipo.${tipoRecebimento}`, {
            defaultValue: tipoRecebimento === "vasilhame" ? "Vasilhame" : "Embalado",
        });
        const rawNumero = String(validacao?.numero ?? "").trim();
        const numeroLabel = /^\d+$/.test(rawNumero)
            ? rawNumero.padStart(2, "0")
            : rawNumero || "-";
        const previousTitle = document.title;
        document.title = t("painel.logistica.recebimento.relatorio.titleFull", {
            numero: numeroLabel,
            tipo: tipoLabel,
            defaultValue: `Recebimento - Nº ${numeroLabel} - ${tipoLabel}`,
        });
        return () => {
            document.title = previousTitle;
        };
    }, [isRecebimentoRelatorio, t, validacao]);
    const isExpedicao = useMemo(() => isExpedicaoRelatorio(validacao, transbordo), [validacao, transbordo]);
    const origens = useMemo(() => {
        const list = Array.isArray(transbordo?.origens) ? transbordo.origens : [];
        const legacy = Array.isArray(transbordo?.origins) ? transbordo.origins : [];
        const enrichExpedicaoOrigem = (o, leg = null) => {
            const tipo = String(o?.tipo_origem || "").toLowerCase();
            const isLegacyExp = tipo === "ind_container" || tipo === "expedicao";
            if (!isLegacyExp)
                return o;
            const codigo = String(o?.tanka_codigo || "").trim() ||
                String(o?.container_number || "").trim() ||
                String(leg?.container_number || "").trim() ||
                String(o?.placa || "").trim() ||
                String(o?.barril || "").trim() ||
                String(leg?.barril_number || "").trim();
            const label = formatTankaIdentificacao(codigo);
            return {
                ...o,
                tipo_origem: "tanka",
                tanka_codigo: codigo || o?.tanka_codigo || null,
                entrada_codigo: o?.entrada_codigo || label || null,
                container_number: o?.container_number || leg?.container_number || codigo || "",
            };
        };
        if (list.length === 0 && legacy.length > 0) {
            return legacy.map((leg) => enrichExpedicaoOrigem({
                lote: leg?.lot || "",
                volume_retirado: parseFloat(leg?.volume_used) || 0,
                tipo_origem: "ind_container",
                container_id: leg?.container_id,
                placa: leg?.container_number || "",
                barril: leg?.barril_number || "",
            }, leg));
        }
        return list.map((o, i) => enrichExpedicaoOrigem(o, legacy[i] || null));
    }, [transbordo]);
    const destinos = useMemo(() => {
        const list = Array.isArray(transbordo?.destinos) ? transbordo.destinos : [];
        const legacy = Array.isArray(transbordo?.destinations)
            ? transbordo.destinations
            : [];
        const normalizeLegacy = (d) => {
            const vol = Number(d?.volume) || 0;
            const peso = Number(d?.peso_liquido) ||
                Number(d?.net_weight) ||
                Number(d?.mass) ||
                0;
            return {
                tipo_embalagem: d?.type || d?.tipo_embalagem || "Expedição",
                placa: d?.placa || "",
                barril: d?.barril || "",
                motorista: d?.driver || d?.motorista || "",
                driver: d?.driver || d?.motorista || "",
                volume: vol,
                volume_total: vol,
                peso_liquido: peso,
                tara: Number(d?.tare ?? d?.tara) || 0,
                lacres: d?.seals || d?.lacres || "",
                eslinga: d?.sling || d?.eslinga || "",
            };
        };
        if (list.length === 0 && legacy.length > 0) {
            return legacy.map(normalizeLegacy);
        }
        return list.map((d, i) => {
            const leg = legacy[i];
            const peso = Number(d?.peso_liquido) ||
                Number(leg?.net_weight) ||
                Number(leg?.mass) ||
                Number(d?.net_weight) ||
                Number(d?.mass) ||
                0;
            return {
                ...d,
                tipo_embalagem: d?.tipo_embalagem ||
                    (isExpedicao ? "Expedição" : d?.tipo_embalagem),
                peso_liquido: peso > 0 ? peso : d?.peso_liquido,
                motorista: d?.motorista || d?.driver || leg?.driver || "",
                driver: d?.driver || d?.motorista || leg?.driver || "",
                lacres: d?.lacres || leg?.seals || "",
            };
        });
    }, [transbordo, isExpedicao]);
    const resumo = useMemo(() => (validacao ? resumoQuantidadeValidacao(validacao) : null), [validacao]);
    const origemTipoLabel = useCallback((tipo) => {
        const key = ORIGEM_TIPO_LABEL_KEYS[String(tipo || "").toLowerCase()];
        return key ? t(key) : orDash(tipo);
    }, [t]);
    if (loading) {
        return (_jsx("div", { className: "flex min-h-screen items-center justify-center bg-muted/30", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" }) }));
    }
    if (error || !validacao) {
        return (_jsxs("div", { className: "flex min-h-screen flex-col items-center justify-center gap-4 bg-muted/30 px-6 text-center", children: [_jsxs("div", { className: "flex items-center gap-2 text-red-700", children: [_jsx(AlertCircle, { className: "w-5 h-5" }), _jsx("span", { className: "text-sm font-medium", children: error ||
                                t(isRecebimentoRelatorio
                                    ? "painel.logistica.recebimento.relatorio.notFound"
                                    : "painel.operacional.ordemTransbordo.relatorio.notFound") })] }), _jsxs(Button, { variant: "outline", onClick: handleBack, className: "gap-2", children: [_jsx(ArrowLeft, { className: "w-4 h-4" }), backLabel] })] }));
    }
    // Relatório de Recebimento (Logística): layout distinto da OT.
    if (isRecebimentoRelatorio) {
        const entrada = asPayloadObject(validacao?.entrada_payload) ||
            asPayloadObject(validacao?.granel_payload) ||
            validacao?.entrada_payload ||
            validacao?.granel_payload ||
            null;
        const tipoRecebimento = resolveTipoRecebimentoRelatorio(validacao, entrada);
        const isEmbalado = tipoRecebimento === "embalado";
        const tipoLabel = t(`painel.logistica.recebimento.tipo.${tipoRecebimento}`, {
            defaultValue: isEmbalado ? "Embalado" : "Vasilhame",
        });
        const rawNumero = String(validacao?.numero ?? "").trim();
        const numeroLabel = /^\d+$/.test(rawNumero)
            ? rawNumero.padStart(2, "0")
            : rawNumero || DASH;
        const reportTitle = t("painel.logistica.recebimento.relatorio.titleFull", {
            numero: numeroLabel,
            tipo: tipoLabel,
            defaultValue: `Recebimento - Nº ${numeroLabel} - ${tipoLabel}`,
        });
        const documentId = buildDocumentId(validacao, { recebimento: true });
        const lotesRecebimento = coletarLotesRecebimento(validacao, entrada);
        const resumoRecebimento = resumoQuantidadeValidacao(validacao);
        const densidadeRecebimento = parseDensidade(entrada?.densidade ||
            lotesRecebimento[0]?.densidade ||
            validacao?.densidade) || 0;
        const quantidadeRecebimento = resumoRecebimento?.quantidade > 0
            ? `${formatNum(resumoRecebimento.quantidade, 2)} ${resumoRecebimento.unidade_medida || ""}`.trim()
            : DASH;
        const infoItemsRecebimento = [
            {
                label: t("painel.operacional.ordemTransbordo.fields.date"),
                value: fmtDate(validacao.data),
            },
            {
                label: t("painel.logistica.recebimento.fields.type"),
                value: tipoLabel,
            },
            {
                label: t("painel.operacional.ordemTransbordo.fields.client"),
                value: orDash(validacao.cliente_nome || entrada?.cliente_nome),
            },
            {
                label: t("painel.operacional.ordemTransbordo.fields.product"),
                value: [
                    validacao.produto_codigo || entrada?.produto_codigo,
                    validacao.produto_nome || entrada?.produto_nome,
                ]
                    .filter(Boolean)
                    .join(" - ") || DASH,
            },
            {
                label: t("painel.operacional.ordemTransbordo.fields.qty"),
                value: quantidadeRecebimento,
            },
            ...(isEmbalado
                ? []
                : [
                    {
                        label: t("painel.operacional.ordemTransbordo.fields.density"),
                        value: densidadeRecebimento > 0
                            ? formatDensidade(densidadeRecebimento)
                            : DASH,
                    },
                ]),
        ];
        const detalheRows = lotesRecebimento.map((lote, index) => {
            const base = {
                __key: `lote-${index}`,
                item: String(index + 1).padStart(2, "0"),
                lote: orDash(lote?.lote),
                notaFiscal: orDash(lote?.nota_fiscal || entrada?.nota_fiscal),
            };
            if (isEmbalado) {
                const qtdEmb = Number(lote?.quantidade_embalagens) || 0;
                const paletes = Number(lote?.qtd_paletes);
                return {
                    ...base,
                    tipoEmbalagem: orDash(lote?.tipo_embalagem || entrada?.tipo_embalagem),
                    pesoLiquido: massaOrDash(lote?.peso_liquido),
                    quantidadeEmbalagens: qtdEmb > 0 ? formatNum(qtdEmb) : DASH,
                    localArmazenagem: orDash(lote?.local_armazenagem || entrada?.local_armazenagem),
                    qtdPaletes: Number.isFinite(paletes) && paletes > 0
                        ? formatNum(paletes, 0)
                        : DASH,
                };
            }
            return {
                ...base,
                placaBarril: formatPlacaBarril(lote?.placa, lote?.barril),
                volume: volumeOrDash(lote?.volume),
                tara: massaOrDash(lote?.tara),
                pesoLiquido: massaOrDash(lote?.peso_liquido),
                pesoBruto: massaOrDash(lote?.peso_bruto),
                lacres: formatLacres(lote?.lacres),
                eslinga: orDash(lote?.eslinga),
                gps: orDash(lote?.gps),
                menorTeste: fmtDate(lote?.menor_teste),
            };
        });
        const embaladoColumns = [
            {
                key: "item",
                label: t("painel.logistica.recebimento.relatorio.columns.item"),
                align: "center",
                width: "7%",
                nowrap: true,
            },
            {
                key: "lote",
                label: t("painel.logistica.recebimento.relatorio.columns.lote"),
                width: "14%",
                nowrap: true,
            },
            {
                key: "notaFiscal",
                label: t("painel.logistica.recebimento.relatorio.columns.notaFiscal"),
                width: "12%",
                nowrap: true,
            },
            {
                key: "tipoEmbalagem",
                label: t("painel.logistica.recebimento.relatorio.columns.tipoEmbalagem"),
                width: "14%",
                nowrap: true,
            },
            {
                key: "pesoLiquido",
                label: t("painel.logistica.recebimento.relatorio.columns.pesoLiquido"),
                align: "right",
                width: "14%",
                nowrap: true,
            },
            {
                key: "quantidadeEmbalagens",
                label: t("painel.logistica.recebimento.relatorio.columns.quantidadeEmbalagens"),
                align: "right",
                width: "12%",
                nowrap: true,
            },
            {
                key: "localArmazenagem",
                label: t("painel.logistica.recebimento.relatorio.columns.localArmazenagem"),
                width: "13%",
                nowrap: true,
            },
            {
                key: "qtdPaletes",
                label: t("painel.logistica.recebimento.relatorio.columns.qtdPaletes"),
                align: "right",
                width: "14%",
                nowrap: true,
            },
        ];
        const vasilhameColumns = [
            {
                key: "item",
                label: t("painel.logistica.recebimento.relatorio.columns.item"),
                align: "center",
                width: "6%",
                nowrap: true,
            },
            {
                key: "lote",
                label: t("painel.logistica.recebimento.relatorio.columns.lote"),
                width: "10%",
                nowrap: true,
            },
            {
                key: "placaBarril",
                label: t("painel.logistica.recebimento.relatorio.columns.placaBarril"),
                width: "14%",
                nowrap: true,
            },
            {
                key: "volume",
                label: t("painel.logistica.recebimento.relatorio.columns.volume"),
                align: "right",
                width: "10%",
                nowrap: true,
            },
            {
                key: "tara",
                label: t("painel.logistica.recebimento.relatorio.columns.tara"),
                align: "right",
                width: "9%",
                nowrap: true,
            },
            {
                key: "pesoLiquido",
                label: t("painel.logistica.recebimento.relatorio.columns.pesoLiquido"),
                align: "right",
                width: "11%",
                nowrap: true,
            },
            {
                key: "pesoBruto",
                label: t("painel.logistica.recebimento.relatorio.columns.pesoBruto"),
                align: "right",
                width: "11%",
                nowrap: true,
            },
            {
                key: "lacres",
                label: t("painel.logistica.recebimento.relatorio.columns.lacres"),
                width: "11%",
                nowrap: true,
            },
            {
                key: "eslinga",
                label: t("painel.logistica.recebimento.relatorio.columns.eslinga"),
                width: "9%",
                nowrap: true,
            },
            {
                key: "menorTeste",
                label: t("painel.logistica.recebimento.relatorio.columns.menorTeste"),
                width: "9%",
                nowrap: true,
            },
        ];
        return (_jsx(A4Viewer, { toolbar: _jsxs(_Fragment, { children: [_jsxs(Button, { variant: "outline", onClick: handleBack, className: "gap-2", children: [_jsx(ArrowLeft, { className: "w-4 h-4" }), backLabel] }), _jsx("span", { className: "text-sm text-muted-foreground", children: t("painel.logistica.recebimento.relatorio.viewerHint") }), _jsxs(Button, { onClick: handlePrint, className: "gap-2 bg-primary hover:bg-primary/90", children: [_jsx(Printer, { className: "w-4 h-4" }), t("painel.logistica.recebimento.relatorio.print")] })] }), children: _jsxs(A4Sheet, { children: [_jsx(ReportHeader, { organization: t("painel.operacional.ordemTransbordo.relatorio.organization"), title: reportTitle, logoSrc: LOGO_SRC }), _jsx(ReportSection, { title: t("painel.logistica.recebimento.relatorio.sections.geral"), children: _jsx(ReportInfoGrid, { items: infoItemsRecebimento, columns: 3 }) }), detalheRows.length > 0 && (_jsx(ReportSection, { title: t(isEmbalado
                            ? "painel.logistica.recebimento.relatorio.sections.embalado"
                            : "painel.logistica.recebimento.relatorio.sections.vasilhame"), children: _jsx(ReportTable, { columns: isEmbalado ? embaladoColumns : vasilhameColumns, rows: detalheRows }) })), _jsx(ReportSignatures, { signatures: [
                            {
                                role: t("painel.logistica.recebimento.relatorio.signatures.responsavel", { defaultValue: "Responsável pelo recebimento" }),
                                name: orDash(validacao.criado_por_nome),
                            },
                        ] }), _jsx(ReportFooter, { left: t("pdf.footer"), right: t("painel.logistica.recebimento.relatorio.footerDoc", {
                            numero: documentId,
                            data: fmtDateTime(validacao.created_at),
                        }) })] }) }));
    }
    const documentId = buildDocumentId(validacao);
    const densidadeNum = resolveDensidadePayload(transbordo, granel) || densFromMassaVolume(transbordo);
    const densidade = densidadeNum > 0 ? densidadeNum : "";
    const lotes = coletarLotes(validacao, origens, granel);
    const qtdNota = qtdNotaFromGranel(granel);
    const diferencaGranel = diferencaPesagemGranel(granel);
    const observacoes = String(transbordo?.observacoes || transbordo?.observations || "").trim();
    // Granel mantém Lote; tanka / IBC / bombona / tambor (e vasilhame) → Observação.
    const temOrigemGranel = Boolean(granel) ||
        origens.some((o) => GRANEL_TIPOS.has(String(o?.tipo_origem || "").toLowerCase()));
    const operacao = resolveOperacaoRelatorio({
        destino,
        origens,
        produtoFiltrado,
        quitacaoOperacao: validacao?._quitacaoOperacao,
        quitacaoOrigemFluxo: validacao?._quitacaoOrigemFluxo,
    });
    const isIndustrializacaoOp = operacao === OPERACAO.INDUSTRIALIZACAO;
    const quantidadeGeral = (() => {
        if (granel) {
            return qtdNota && qtdNota.quantidade > 0
                ? `${formatNum(qtdNota.quantidade, 2)} ${qtdNota.unidade || ""}`.trim()
                : DASH;
        }
        // Produção (Industrialização): volume da OP em litros.
        if (isIndustrializacaoOp) {
            const qtdOp = Number(validacao?.quantidade) || 0;
            return qtdOp > 0 ? `${formatNum(qtdOp, 2)} L` : DASH;
        }
        if (resumo && resumo.quantidade > 0) {
            return `${formatNum(resumo.quantidade, 2)} ${resumo.unidade_medida || ""}`.trim();
        }
        return DASH;
    })();
    const infoItems = [
        {
            label: t("painel.operacional.ordemTransbordo.fields.date"),
            value: fmtDate(validacao.data),
        },
        {
            label: t("painel.operacional.ordemTransbordo.fields.product"),
            value: [validacao.produto_codigo, validacao.produto_nome]
                .filter(Boolean)
                .join(" - ") || DASH,
        },
        {
            label: t("painel.operacional.ordemTransbordo.fields.client"),
            value: orDash(validacao.cliente_nome),
        },
        temOrigemGranel || isIndustrializacaoOp
            ? {
                label: t("painel.operacional.ordemTransbordo.fields.lot"),
                value: lotes.length > 0 ? lotes.join(" - ") : DASH,
            }
            : {
                label: t("painel.operacional.ordemTransbordo.fields.observation"),
                value: observacoes || DASH,
            },
        {
            label: granel
                ? t("painel.operacional.ordemTransbordo.relatorio.fields.qtdNota")
                : t("painel.operacional.ordemTransbordo.fields.qty"),
            value: quantidadeGeral,
        },
        {
            label: t("painel.operacional.ordemTransbordo.fields.density"),
            value: densidadeNum > 0 ? formatDensidade(densidadeNum) : DASH,
        },
    ];
    const granelItems = granel
        ? [
            {
                label: t("transbordo.validacao.fields.notaFiscal"),
                value: orDash(granel.nota_fiscal),
            },
            {
                label: t("painel.operacional.ordemTransbordo.fields.supplier"),
                value: orDash(granel.fornecedor || granel.lotes?.[0]?.fornecedor),
            },
            {
                label: t("painel.operacional.ordemTransbordo.fields.manufacture"),
                value: fmtDate(granel.data_fabricacao || granel.lotes?.[0]?.data_fabricacao),
            },
            {
                label: t("painel.operacional.ordemTransbordo.fields.expiry"),
                value: fmtDate(granel.data_validade || granel.lotes?.[0]?.data_validade),
            },
            {
                label: t("painel.operacional.ordemTransbordo.fields.ticket"),
                value: orDash(granel.granel_ticket),
            },
            {
                label: t("painel.operacional.ordemTransbordo.fields.gross"),
                value: massaOrDash(granel.granel_peso_bruto),
            },
            {
                label: t("painel.operacional.ordemTransbordo.fields.net"),
                value: massaOrDash(granel.granel_peso_liquido),
            },
            {
                label: t("transbordo.validacao.fields.precoUnitario"),
                value: granel.preco_unitario
                    ? `R$ ${formatNum(Number(granel.preco_unitario), 4)}`
                    : DASH,
            },
            {
                label: t("transbordo.validacao.fields.margem"),
                value: granel.granel_margem ? (_jsx(ReportBadge, { variant: granel.granel_margem === "dentro" ? "success" : "danger", children: t(granel.granel_margem === "dentro"
                        ? "painel.operacional.ordemTransbordo.relatorio.margem.dentro"
                        : "painel.operacional.ordemTransbordo.relatorio.margem.fora") })) : (DASH),
            },
            ...(diferencaGranel
                ? [
                    {
                        label: t("painel.operacional.ordemTransbordo.relatorio.fields.diferenca"),
                        value: (_jsx("span", { className: diferencaGranel.difKg < 0
                                ? "a4-diff a4-diff--neg"
                                : "a4-diff a4-diff--pos", children: diferencaGranel.texto })),
                    },
                ]
                : []),
        ]
        : [];
    // Industrialização (OP): origem agregada — só "Matérias-primas" + quantidade total.
    const origemRows = isIndustrializacaoOp
        ? (() => {
            const mpOrigens = origens.filter((o) => String(o?.tipo_origem || "").toLowerCase() === "materia_prima");
            const source = mpOrigens.length > 0 ? mpOrigens : origens;
            const total = source.reduce((sum, o) => {
                const q = Number(o?.massa_retirada) ||
                    Number(o?.volume_retirado) ||
                    0;
                return sum + (Number.isFinite(q) ? q : 0);
            }, 0);
            const unidade = String(source[0]?.unidade_medida || "kg").toLowerCase();
            return [
                {
                    __key: "mp-total",
                    item: "01",
                    tipo: t("painel.operacional.ordemTransbordo.relatorio.origemTipo.materiaPrima"),
                    identificacao: t("painel.operacional.ordemTransbordo.relatorio.origemTipo.materiasPrimas"),
                    produto: DASH,
                    lote: DASH,
                    volume: total > 0
                        ? isMassaUnidade(unidade)
                            ? massaOrDash(total, unidade)
                            : volumeOrDash(total)
                        : DASH,
                },
            ];
        })()
        : origens.map((origem, index) => {
            const embalado = origem?.tipo_origem === "embalado" || Boolean(origem?.embalado);
            const unidade = origem?.unidade_medida;
            return {
                __key: origem?._uid || `origem-${index}`,
                item: String(index + 1).padStart(2, "0"),
                tipo: origemTipoLabel(origem?.tipo_origem),
                identificacao: origemIdentificacao(origem, granel),
                produto: orDash(origem?.produto_nome || validacao.produto_nome),
                lote: orDash(origem?.lote),
                volume: embalado && isMassaUnidade(unidade)
                    ? massaOrDash(origemMassaExibida(origem, densidade), String(unidade).toLowerCase())
                    : volumeOrDash(origem?.volume_retirado),
            };
        });
    const densDestinos = densidadeNum > 0 ? densidadeNum : "";
    const destinoGroups = groupDestinosByTipo(destinos, t, {
        origens,
        densidade: densDestinos,
    });
    // Volume real envasado = soma operacional (L) de todos os destinos.
    const volumeTotalDestinos = roundVolume(destinos.reduce((sum, item) => sum + destinoVolumeOperacionalL(item, origens, densDestinos), 0));
    const qtdOperacoes = countOperacoesDestino(destinos);
    const qtdOperacoesLabel = String(qtdOperacoes).padStart(2, "0");
    const hrInicia = String(transbordo?.hr_inicia || validacao?.hr_inicia || "")
        .trim()
        .slice(0, 5);
    const hrFinal = String(transbordo?.hr_final || validacao?.hr_final || "")
        .trim()
        .slice(0, 5);
    const tempoOperacao = computeOperationDuration(hrInicia, hrFinal).label || DASH;
    const operacaoLabel = t(OPERACAO_LABEL_KEY[operacao] || OPERACAO_LABEL_KEY[OPERACAO.CONVENCIONAL]);
    const rawNumero = String(validacao?.numero ?? "").trim();
    const numeroLabel = /^\d+$/.test(rawNumero)
        ? rawNumero.padStart(2, "0")
        : rawNumero;
    const reportTitleBase = numeroLabel
        ? `${t("painel.operacional.ordemTransbordo.relatorio.title")} Nº ${numeroLabel}`
        : t("painel.operacional.ordemTransbordo.relatorio.title");
    const reportTitle = `${reportTitleBase} — ${operacaoLabel}`;
    return (_jsx(A4Viewer, { toolbar: _jsxs(_Fragment, { children: [_jsxs(Button, { variant: "outline", onClick: handleBack, className: "gap-2", children: [_jsx(ArrowLeft, { className: "w-4 h-4" }), backLabel] }), _jsx("span", { className: "text-sm text-muted-foreground", children: t("painel.operacional.ordemTransbordo.relatorio.viewerHint") }), _jsxs(Button, { onClick: handlePrint, className: "gap-2 bg-primary hover:bg-primary/90", children: [_jsx(Printer, { className: "w-4 h-4" }), t("painel.operacional.ordemTransbordo.relatorio.print")] })] }), children: _jsxs(A4Sheet, { children: [_jsx(ReportHeader, { organization: t("painel.operacional.ordemTransbordo.relatorio.organization"), title: reportTitle, subtitle: _jsxs("span", { className: "a4-horarios-operacao", children: [_jsxs("span", { className: "a4-horarios-operacao__label", children: [t("painel.operacional.ordemTransbordo.relatorio.startTime"), ":"] }), " ", _jsx("span", { className: "a4-horarios-operacao__value", children: hrInicia || DASH }), _jsx("span", { className: "a4-horarios-operacao__sep", "aria-hidden": "true", children: " · " }), _jsxs("span", { className: "a4-horarios-operacao__label", children: [t("painel.operacional.ordemTransbordo.relatorio.endTime"), ":"] }), " ", _jsx("span", { className: "a4-horarios-operacao__value", children: hrFinal || DASH }), _jsx("span", { className: "a4-horarios-operacao__sep", "aria-hidden": "true", children: " · " }), _jsxs("span", { className: "a4-horarios-operacao__label", children: [t("painel.operacional.ordemTransbordo.relatorio.operationTime"), ":"] }), " ", _jsx("span", { className: "a4-horarios-operacao__value", children: tempoOperacao })] }), subtitleAside: _jsxs("span", { className: "a4-operacoes-destaque", children: [_jsx("span", { className: "a4-operacoes-destaque__label", children: t("painel.operacional.ordemTransbordo.relatorio.operacoesLabel") }), _jsx("span", { className: "a4-operacoes-destaque__count", children: qtdOperacoesLabel })] }), logoSrc: LOGO_SRC }), _jsx(ReportSection, { title: t("painel.operacional.ordemTransbordo.relatorio.sections.geral"), children: _jsx(ReportInfoGrid, { items: infoItems, columns: 3 }) }), granelItems.length > 0 && (_jsx(ReportSection, { title: t("painel.operacional.ordemTransbordo.relatorio.sections.granel"), children: _jsx(ReportInfoGrid, { items: granelItems, columns: 6, centered: true }) })), origemRows.length > 0 && (_jsx(ReportSection, { title: t("painel.operacional.ordemTransbordo.relatorio.sections.origens"), children: _jsx(ReportTable, { columns: isIndustrializacaoOp
                            ? [
                                {
                                    key: "item",
                                    label: t("painel.operacional.ordemTransbordo.relatorio.columns.item"),
                                    align: "center",
                                    width: "10%",
                                    nowrap: true,
                                },
                                {
                                    key: "identificacao",
                                    label: t("painel.operacional.ordemTransbordo.relatorio.columns.identificacao"),
                                    width: "55%",
                                },
                                {
                                    key: "volume",
                                    label: t("painel.operacional.ordemTransbordo.relatorio.columns.volume"),
                                    align: "right",
                                    width: "35%",
                                    nowrap: true,
                                },
                            ]
                            : [
                                {
                                    key: "item",
                                    label: t("painel.operacional.ordemTransbordo.relatorio.columns.item"),
                                    align: "center",
                                    width: "7%",
                                    nowrap: true,
                                },
                                {
                                    key: "tipo",
                                    label: t("painel.operacional.ordemTransbordo.relatorio.columns.tipo"),
                                    width: "12%",
                                    nowrap: true,
                                },
                                {
                                    key: "identificacao",
                                    label: t("painel.operacional.ordemTransbordo.relatorio.columns.identificacao"),
                                    width: "31%",
                                },
                                {
                                    key: "produto",
                                    label: t("painel.operacional.ordemTransbordo.fields.product"),
                                    width: "18%",
                                },
                                {
                                    key: "lote",
                                    label: t("painel.operacional.ordemTransbordo.fields.lot"),
                                    width: "16%",
                                    nowrap: true,
                                },
                                {
                                    key: "volume",
                                    label: t("painel.operacional.ordemTransbordo.relatorio.columns.volume"),
                                    align: "right",
                                    width: "16%",
                                    nowrap: true,
                                },
                            ], rows: origemRows }) })), destinoGroups.length > 0 && (_jsxs(ReportSection, { title: t("painel.operacional.ordemTransbordo.relatorio.sections.destinos"), children: [destinoGroups.map((group) => (_jsxs("div", { className: "a4-table-group", children: [destinoGroups.length > 1 ? (_jsx("h3", { className: "a4-table-caption", children: group.label })) : null, _jsx(ReportTable, { columns: group.columns, rows: group.rows })] }, group.key))), _jsxs("div", { className: "a4-table-total", children: [_jsx("span", { className: "a4-table-total__label", children: t("painel.operacional.ordemTransbordo.relatorio.fields.volumeTotalTransbordado") }), _jsx("span", { className: "a4-table-total__value", children: volumeOrDash(volumeTotalDestinos) })] })] })), observacoes && temOrigemGranel && (_jsx(ReportSection, { title: t("painel.operacional.ordemTransbordo.relatorio.sections.observacoes"), children: _jsx(ReportNote, { children: observacoes }) })), _jsx(ReportSignatures, { signatures: [
                        {
                            role: t("painel.operacional.ordemTransbordo.relatorio.signatures.emitente"),
                            name: orDash(validacao.criado_por_nome),
                        },
                    ] }), _jsx(ReportFooter, { left: t("pdf.footer"), right: t("painel.operacional.ordemTransbordo.relatorio.footerDoc", {
                        numero: documentId,
                        data: fmtDateTime(validacao.created_at),
                    }) })] }) }));
}
