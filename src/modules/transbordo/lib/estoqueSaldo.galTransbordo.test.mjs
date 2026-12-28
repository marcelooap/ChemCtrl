/**
 * Regressão: embalado em gal na Ordem de Transbordo e nas embalagens envasadas.
 * O saldo gravado em galões deve aparecer em gal e ser convertido para litros.
 *
 * Executar: npx vite-node src/modules/transbordo/lib/estoqueSaldo.galTransbordo.test.mjs
 */
const fakeStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};
globalThis.document = globalThis.document || { title: "" };
globalThis.window = globalThis.window || {
  location: { href: "http://localhost/", pathname: "/", search: "", hash: "" },
  localStorage: fakeStorage,
  history: { replaceState: () => {} },
  document: globalThis.document,
  addEventListener: () => {},
  removeEventListener: () => {},
};
globalThis.localStorage = globalThis.localStorage || fakeStorage;

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const {
  computeEstoqueLocaisPersistidos,
  embaladoSaldoToLitros,
  getEstoqueQuantidade,
  getEstoqueSaldoOperacionalPersistido,
  saldoPatioGalEmLitros,
  syncEstoqueSaldos,
} = await import("./estoqueSaldo.js");
const { galToLitros, litrosToGal } = await import("./conversao.js");
const { buildEnvaseEditModelFromValidacao } = await import("./validacaoTransbordo.js");
const { converterFonteParaUnidade, normalizarGruposComMisturaUom } = await import(
  "./estoqueEnvioProdutos.js"
);
const { entities } = await import("@transbordo/services/entities");

const id = "efadbf09-689d-4694-aec0-314cdf6b95ea";
const stored = {
  id,
  codigo_estoque: 1134,
  cliente_nome: "BAKER HUGHES PP",
  produto_codigo: "L488275-10",
  produto_nome: "E-31",
  lote: "L488275-10",
  densidade: "0,9470",
  embalado: true,
  tipo_recebimento: "embalado",
  saldo_inicial: 440,
  quantidade: 440,
  saldo_final: 440,
  saldo_atual: 440,
  saldo_embalado: 440,
  saldo_tanque: 0,
  saldo_tanka: 0,
  unidade_medida: "gal",
  lotes: [
    {
      lote: "L488275-10",
      quantidade: 440,
      unidade_medida: "gal",
      densidade: "0,9470",
      embalado: true,
      tipo_recebimento: "embalado",
    },
  ],
};

const litrosTotais = getEstoqueQuantidade(stored);
assert(litrosTotais === 1665.58, `440 gal devem ser 1665,58 L, veio ${litrosTotais}`);
assert(galToLitros(440) === litrosTotais, "galToLitros diverge do saldo operacional");
assert(litrosToGal(litrosTotais) === 440, "litrosToGal deve voltar a 440 gal");

const locais = computeEstoqueLocaisPersistidos(stored);
assert(locais.patio === 440, `lote deve mostrar 440 gal, veio ${locais.patio}`);
const volumeL = embaladoSaldoToLitros(
  locais.patio,
  "gal",
  0.947,
  saldoPatioGalEmLitros(locais, locais.patio)
);
assert(volumeL === litrosTotais, `quantidade deve ser ${litrosTotais} L, veio ${volumeL}`);

const viewItem = {
  ...stored,
  saldo_inicial: litrosTotais,
  quantidade: litrosTotais,
  saldo_atual: litrosTotais,
  saldo_final: litrosTotais,
};
assert(
  getEstoqueSaldoOperacionalPersistido(viewItem) === litrosTotais,
  "visão já em litros não pode ser convertida de novo"
);

const litros = {
  id: "litros",
  embalado: true,
  tipo_recebimento: "embalado",
  saldo_inicial: 1000,
  quantidade: 1000,
  saldo_atual: 600,
  unidade_medida: "L",
  lotes: [{ quantidade: 1000, unidade_medida: "L", embalado: true }],
};
assert(getEstoqueSaldoOperacionalPersistido(litros) === 600, "saldo em L permanece igual");

// Transbordo parcial: 100 gal envasados em um tanque.
const volumeEnvase = galToLitros(100);
const transbordo = {
  id: "11111111-1111-4111-8111-111111111111",
  codigo_transbordo: "T900",
  data: "2026-12-28",
  cliente_nome: stored.cliente_nome,
  produto_codigo: stored.produto_codigo,
  produto_nome: stored.produto_nome,
  densidade: "0,9470",
  volume_total: volumeEnvase,
  origens: [
    {
      tipo_origem: "embalado",
      embalado: true,
      entrada_id: id,
      lote: stored.lote,
      unidade_medida: "gal",
      volume_retirado: volumeEnvase,
      saldo_disponivel: volumeEnvase,
      saldo_atual: 440,
    },
  ],
  destinos: [
    {
      tipo_embalagem: "Vasilhame",
      placa: "GAL-01",
      lote: stored.lote,
      volume: volumeEnvase,
      volume_total: volumeEnvase,
      peso_liquido: 358.48,
      composicao: [
        { lote: stored.lote, quantidade_l: volumeEnvase, quantidade_kg: 358.48, estoque_id: id, entrada_id: id },
      ],
    },
  ],
};
const tanque = {
  id: "22222222-2222-4222-8222-222222222222",
  transbordo_id: transbordo.id,
  codigo: "T900",
  numero_op: "T900",
  tipo: "Vasilhame",
  placa: "GAL-01",
  status: "No Pátio",
  cliente_nome: stored.cliente_nome,
  produto_codigo: stored.produto_codigo,
  produto_nome: stored.produto_nome,
  lote: stored.lote,
  densidade: "0,9470",
  volume: volumeEnvase,
  peso_liquido: 358.48,
  composicao: transbordo.destinos[0].composicao,
};

const aposEnvase = computeEstoqueLocaisPersistidos(stored, {
  transbordos: [transbordo],
  vasilhames: [tanque],
});
assert(aposEnvase.vasilhames === 100, `tanque deve ter 100 gal, veio ${aposEnvase.vasilhames}`);
assert(aposEnvase.patio === 340, `pátio deve ter 340 gal, veio ${aposEnvase.patio}`);
const restanteL = saldoPatioGalEmLitros(aposEnvase, aposEnvase.patio);
assert(
  Math.abs(restanteL + volumeEnvase - litrosTotais) < 0.0015,
  `restante em litros deve fechar o total, veio ${restanteL}`
);

const updates = [];
const originalBulkUpdate = entities.estoque.bulkUpdate;
entities.estoque.bulkUpdate = async (rows) => {
  updates.push(...rows);
  return rows;
};
try {
  const [synced] = await syncEstoqueSaldos([id], {
    allEstoque: [stored],
    allTransbordos: [transbordo],
    allSaidas: [],
    allVasilhames: [tanque],
    ajustesManuais: [],
  });
  assert(synced.saldo_final === litrosTotais, "retorno em memória continua em litros");
} finally {
  entities.estoque.bulkUpdate = originalBulkUpdate;
}
assert(updates.length === 1, `esperava 1 atualização, veio ${updates.length}`);
const [patch] = updates;
assert(patch.saldo_final === 440, `saldo_final gravado deve ser 440 gal, veio ${patch.saldo_final}`);
assert(patch.saldo_embalado === 340, `saldo_embalado deve ser 340 gal, veio ${patch.saldo_embalado}`);
assert(patch.saldo_tanque === 100, `saldo_tanque deve ser 100 gal, veio ${patch.saldo_tanque}`);

const edit = buildEnvaseEditModelFromValidacao({
  id: "v1",
  origem_tipo: "embalado",
  transbordo_payload: transbordo,
});
const origemEdit = edit.embaladoOrigens[0];
assert(origemEdit.saldo_atual === 100, `edição deve restaurar 100 gal, veio ${origemEdit.saldo_atual}`);
assert(origemEdit.volume_l === volumeEnvase, "edição deve manter o volume em litros");

const fonte = { codigo: "L488275-10", produto: "E-31", cliente_nome: "X", unidade: "gal", saldo: 440, saldoEmbalado: 340, saldoTanque: 100, embalado: true };
const [normalizada] = normalizarGruposComMisturaUom(normalizarGruposComMisturaUom([fonte]));
assert(normalizada.unidade === "L" && normalizada.saldo === litrosTotais, "Estoque Envio deve consolidar gal em L");
assert(converterFonteParaUnidade(fonte, "L").saldoTanque === volumeEnvase, "tanque no Estoque Envio em L");

console.log("ok - gal transbordo 440 gal = 1665,58 L");
process.exit(0);
