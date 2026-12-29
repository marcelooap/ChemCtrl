/**
 * Trava de quantidade: não transborda mais do que foi recebido nem sai mais do
 * que há no tanque ou no lote. As telas já conferem, mas com o saldo de quando
 * abriram; aqui a conferência usa o que está no banco na hora de gravar.
 */
import { entities } from "@transbordo/services/entities";
import {
  calcTransbordado,
  createEstoqueSaldoContext,
  estoqueOperaEmLitros,
  getEstoqueQuantidade,
  getEstoqueUnidade,
} from "@transbordo/lib/estoqueSaldo";
import { listAllAjustesManuais } from "@transbordo/lib/estoqueAjusteManual";
import { formatQuantidade, roundQuantidade, roundVolume } from "@transbordo/lib/format";
import {
  litrosRecebidosDoVasilhame,
  origemApontaVasilhame,
} from "@transbordo/lib/vasilhameOrigemTransbordo";
import { isDestinoEmbalagemUnitaria } from "@transbordo/lib/tiposEmbalagem";
import { itemFoiBaixado } from "@transbordo/lib/saidaOrigem";
import { estoqueIdsFromSaidaItem, quantidadeItemParaEstoque } from "@painel/lib/saidaEmbaladoLotes";

/** Sobra de arredondamento entre L e kg; acima disso é quantidade a mais. */
export const TOLERANCIA_TRAVA = 1;

const excede = (pedido, disponivel) =>
  roundQuantidade(pedido - disponivel) > TOLERANCIA_TRAVA;
const fmt = (n) => formatQuantidade(Math.max(0, n));
const tipoDaOrigem = (o) => String(o?.tipo_origem || "").trim().toLowerCase();
const isOrigemLote = (o) => !["tanka", "vasilhame"].includes(tipoDaOrigem(o));

export function vasilhameJaSaiu(v) {
  return (
    String(v?.status || "") === "Expedido" ||
    (v?.data_saida != null && String(v.data_saida).trim() !== "")
  );
}

/** Conteúdo do tanque na unidade do campo `volume`. */
export function conteudoDoVasilhame(v) {
  const volume = roundVolume(v?.volume || 0);
  if (!(volume > 0)) {
    return roundVolume(
      (v?.composicao || []).reduce((s, c) => s + (Number(c?.quantidade_l) || 0), 0)
    );
  }
  // Unitário em massa guarda kg de propósito. No tanque, kg gravado no campo de
  // litros é erro antigo: vale o litro real.
  if (isDestinoEmbalagemUnitaria(v?.tipo)) return volume;
  return Math.max(volume, litrosRecebidosDoVasilhame(v));
}

/** Retirado diretamente do lote pelos transbordos (tanka e tanque não contam de novo). */
function retiradoDoLote(estoqueItem, transbordos, opcoes) {
  return calcTransbordado(
    estoqueItem,
    (transbordos || []).map((t) => ({
      ...t,
      origens: (t.origens || []).filter(isOrigemLote),
    })),
    opcoes
  );
}

/** Quanto do lote ainda não foi transbordado nem saiu embalado (UOM operacional). */
export function disponivelNoLote(
  estoqueItem,
  { transbordos = [], saldoCtx = null, excludeTransbordoId = null } = {}
) {
  const id = String(estoqueItem?.id || "");
  const saida = saldoCtx?.embaladoByEstoqueId?.get(id);
  const saiu = (estoqueOperaEmLitros(estoqueItem) ? saida?.litros : saida?.massa) || 0;
  const ajuste = Number(saldoCtx?.ajustesByEstoqueId?.get(id)?.embalado) || 0;
  return roundQuantidade(
    getEstoqueQuantidade(estoqueItem) +
      ajuste -
      saiu -
      retiradoDoLote(estoqueItem, transbordos, { excludeTransbordoId })
  );
}

async function contextoEmbalado() {
  const [saidas, ajustes] = await Promise.all([
    entities.saidas.list(),
    listAllAjustesManuais(),
  ]);
  return createEstoqueSaldoContext([], saidas || [], [], ajustes || [], []);
}

/**
 * Lista da tela atualizada com o banco: o que não mudou mantém os ajustes de
 * exibição; o que mudou, entrou ou foi excluído segue o banco.
 */
export function mesclarComBanco(daTela = [], doBanco = []) {
  const porId = new Map((daTela || []).map((t) => [String(t.id), t]));
  return (doBanco || []).map((row) => {
    const tela = porId.get(String(row.id));
    return tela?.updated_at && tela.updated_at === row.updated_at ? tela : row;
  });
}

/**
 * Recusa o transbordo que retira mais do que o lote recebeu ou do que há no
 * tanque de origem. Na edição, manter ou reduzir a quantidade é sempre aceito.
 * Origem tanka tem conferência própria (tankaLoteSaldoGuard).
 *
 * @param {object} params
 * @param {object} params.operacao { densidade, origens }
 * @param {object|null} [params.anterior] transbordo gravado, quando é edição
 * @param {Array} [params.estoqueConhecido] lotes recém-criados pela operação
 */
export async function conferirOrigensDoTransbordo({
  operacao,
  anterior = null,
  transbordos = [],
  estoqueConhecido = [],
}) {
  const origens = (operacao?.origens || []).filter(
    (o) => Number(o?.volume_retirado) > 0
  );
  const doLote = origens.filter((o) => isOrigemLote(o) && (o.entrada_id || o.estoque_id));
  const dosTanques = origens.filter((o) => tipoDaOrigem(o) === "vasilhame");

  const loteIds = [...new Set(doLote.map((o) => String(o.estoque_id || o.entrada_id)))];
  if (loteIds.length > 0) {
    const conhecidos = new Map((estoqueConhecido || []).map((e) => [String(e.id), e]));
    const [lotes, saldoCtx] = await Promise.all([
      Promise.all(loteIds.map((id) => conhecidos.get(id) || entities.estoque.get(id))),
      doLote.some((o) => tipoDaOrigem(o) === "embalado" || o.embalado)
        ? contextoEmbalado()
        : null,
    ]);
    loteIds.forEach((id, i) => {
      const origem = doLote.find((o) => String(o.estoque_id || o.entrada_id) === id);
      const lote = lotes[i];
      const nome = lote?.lote || origem?.lote || origem?.entrada_codigo || "—";
      const alvo = lote || { id };
      const pedido = retiradoDoLote(alvo, [operacao]);
      const antes = anterior ? retiradoDoLote(alvo, [anterior]) : 0;
      if (!excede(pedido, antes)) return;
      if (!lote) {
        throw new Error(
          `O lote ${nome} não foi encontrado no estoque. Atualize a página e selecione a origem novamente. Nada foi gravado.`
        );
      }
      const disponivel = disponivelNoLote(lote, {
        transbordos,
        saldoCtx,
        excludeTransbordoId: anterior?.id || null,
      });
      if (!excede(pedido, disponivel)) return;
      const um = getEstoqueUnidade(lote);
      const unidade = estoqueOperaEmLitros(lote) ? "L" : um;
      throw new Error(
        `Lote ${nome}: o transbordo retira ${fmt(pedido)} ${unidade}, mas só há ${fmt(disponivel)} ${unidade} a transbordar (recebido: ${fmt(getEstoqueQuantidade(lote))} ${unidade}). Nada foi gravado.`
      );
    });
  }

  if (dosTanques.length > 0) {
    const vasilhames = (await entities.vasilhames.list()) || [];
    const pedidoPorTanque = new Map();
    for (const o of dosTanques) {
      const v =
        vasilhames.find((row) => String(row.id) === String(o.entrada_id)) ||
        vasilhames.find((row) => !vasilhameJaSaiu(row) && origemApontaVasilhame(o, row));
      const key = v ? String(v.id) : `?${o.entrada_id || o.placa || ""}`;
      const atual = pedidoPorTanque.get(key) || { v, o, pedido: 0 };
      atual.pedido += Number(o.volume_retirado) || 0;
      pedidoPorTanque.set(key, atual);
    }
    for (const { v, o, pedido } of pedidoPorTanque.values()) {
      const antes = (anterior?.origens || [])
        .filter((a) =>
          v
            ? origemApontaVasilhame(a, v)
            : tipoDaOrigem(a) === "vasilhame" && String(a.entrada_id) === String(o.entrada_id)
        )
        .reduce((s, a) => s + (Number(a.volume_retirado) || 0), 0);
      if (!excede(pedido, antes)) continue;
      const nome = v?.placa || o.placa || o.entrada_codigo || "selecionado";
      if (!v) {
        throw new Error(
          `O tanque ${nome} não foi encontrado no pátio. Atualize a página e selecione a origem novamente. Nada foi gravado.`
        );
      }
      const disponivel = antes + (vasilhameJaSaiu(v) ? 0 : conteudoDoVasilhame(v));
      if (excede(pedido, disponivel)) {
        throw new Error(
          `Tanque ${nome}: o transbordo retira ${fmt(pedido)} L, mas só há ${fmt(disponivel)} L disponíveis. Nada foi gravado.`
        );
      }
    }
  }
}

/** Outra saída já validada levou este tanque (`campo`: vasilhame_id ou container_id)? */
function saiuEmOutraSaida(saidas, saidaId, campo, id) {
  return (saidas || []).some(
    (s) =>
      String(s.id) !== String(saidaId) &&
      (s.itens || []).some(
        (it) => String(it?.[campo] || "") === String(id) && itemFoiBaixado(it, s)
      )
  );
}

/** Soma por tanque o volume pedido nos itens informados. */
function somarPorTanque(itens, campo) {
  const total = new Map();
  for (const item of itens) {
    const id = String(item?.[campo] || "");
    if (id) total.set(id, (total.get(id) || 0) + (Number(item.volume_solicitado) || 0));
  }
  return total;
}

/**
 * Recusa a validação da saída que leva mais do que há no tanque, no vasilhame
 * da Industrialização ou no lote embalado. `itens`: só os que ainda vão baixar.
 */
export async function conferirItensDaSaida({
  saidaId,
  itens = [],
  vasilhameById = new Map(),
  containerById = new Map(),
  transbordos = [],
}) {
  const tanques = [
    ...[...somarPorTanque(itens.filter((i) => i.tipo === "convencional" && !i.tanque_vazio), "vasilhame_id")].map(
      ([id, pedido]) => ({ id, pedido, campo: "vasilhame_id", row: vasilhameById.get(id) })
    ),
    ...[...somarPorTanque(itens.filter((i) => i.tipo === "ind_vasilhame"), "container_id")].map(
      ([id, pedido]) => ({ id, pedido, campo: "container_id", row: containerById.get(id) })
    ),
  ].filter((t) => t.row);
  const embalados = itens.filter((i) => estoqueIdsFromSaidaItem(i).length > 0);

  const jaSaiu = (t) =>
    vasilhameJaSaiu(t.row) || Boolean(t.campo === "container_id" && t.row.departure_date);
  // t_saidas é a maior lista: só é lida quando algum item depende dela.
  const saidas =
    embalados.length > 0 || tanques.some(jaSaiu) ? (await entities.saidas.list()) || [] : [];

  for (const t of tanques) {
    const nome = t.row.placa || t.row.container_number || "selecionado";
    // Baixa manual no pátio não impede validar a saída do próprio tanque.
    const levadoPorOutro =
      jaSaiu(t) &&
      (saiuEmOutraSaida(saidas, saidaId, t.campo, t.id) ||
        (t.campo === "vasilhame_id" &&
          (transbordos || []).some((op) =>
            (op.origens || []).some(
              (o) => tipoDaOrigem(o) === "vasilhame" && String(o.entrada_id) === t.id
            )
          )));
    if (levadoPorOutro) {
      throw new Error(
        `O tanque ${nome} já saiu em outra operação. Confira o tanque desta saída. Nada foi gravado.`
      );
    }
    const disponivel =
      t.campo === "vasilhame_id" ? conteudoDoVasilhame(t.row) : Number(t.row.volume) || 0;
    if (excede(t.pedido, disponivel)) {
      throw new Error(
        `Tanque ${nome}: a saída leva ${fmt(t.pedido)}, mas só há ${fmt(disponivel)} disponíveis. Corrija a quantidade da saída. Nada foi gravado.`
      );
    }
  }

  if (embalados.length === 0) return;
  const ids = [...new Set(embalados.flatMap(estoqueIdsFromSaidaItem).map(String))];
  const [lotes, transbordosAtuais, ajustes] = await Promise.all([
    Promise.all(ids.map((id) => entities.estoque.get(id))),
    entities.transbordos.list(),
    listAllAjustesManuais(),
  ]);
  const saldoCtx = createEstoqueSaldoContext([], saidas, [], ajustes || [], []);
  ids.forEach((id, i) => {
    const lote = lotes[i];
    const nome = lote?.lote || embalados.find((e) => estoqueIdsFromSaidaItem(e).map(String).includes(id))?.lote || "—";
    if (!lote) {
      throw new Error(
        `O lote ${nome} não foi encontrado no estoque. Edite a saída e selecione o lote novamente. Nada foi gravado.`
      );
    }
    const pedido = embalados.reduce((s, item) => s + quantidadeItemParaEstoque(item, id), 0);
    const disponivel = disponivelNoLote(lote, { transbordos: transbordosAtuais, saldoCtx });
    if (excede(pedido, disponivel)) {
      const um = getEstoqueUnidade(lote);
      throw new Error(
        `Lote ${nome}: a saída leva ${fmt(pedido)} ${um}, mas só há ${fmt(disponivel)} ${um} embalados disponíveis. Corrija a quantidade da saída. Nada foi gravado.`
      );
    }
  });
}

/** Edição de saída validada: o aumento precisa caber no que restou no tanque. */
export function conferirAumentoNaSaida({ nome, antes = 0, depois = 0, volume = 0, jaSaiu = false }) {
  if (!excede(depois, antes)) return;
  // Saída total preserva o volume no cadastro: ele já inclui o que saiu.
  const disponivel = jaSaiu && volume > 0 ? Math.max(volume, antes) : antes + volume;
  if (excede(depois, disponivel)) {
    throw new Error(
      `Tanque ${nome || "selecionado"}: a saída leva ${fmt(depois)}, mas só há ${fmt(disponivel)} disponíveis.`
    );
  }
}
