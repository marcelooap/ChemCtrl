/**
 * Regressão: saída Ind. com volume parcial (ex. 4.648 L) deve alinhar para
 * 5.000 L quando o container é completado após o registro.
 *
 * Executar: npx vite-node@3.2.4 src/modules/transbordo/lib/saidaIndVolumeSync.test.mjs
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

const setIntervalOriginal = globalThis.setInterval;
globalThis.setInterval = (...args) => setIntervalOriginal(...args).unref();
const { alignSaidaItemVolumeToVasilhame } = await import(
  "./vasilhameComposicao.js"
);
const { containerAsVolumeSource } = await import("./containerVolumeSource.js");
globalThis.setInterval = setIntervalOriginal;

{
  const item = {
    tipo: "ind_vasilhame",
    container_id: "c-14753",
    volume_solicitado: 4648,
    volume_disponivel: 4648,
    saldo_final: 0,
    peso_liquido: 4183.2,
    quantidade_solicitada: 4183.2,
  };
  const container = containerAsVolumeSource({
    id: "c-14753",
    container_number: "14753-8",
    volume: 5000,
    density: 0.9,
    net_weight: 4500,
  });
  const next = alignSaidaItemVolumeToVasilhame(item, container, [], {
    previousVolume: 4648,
  });
  assert(next.volume_solicitado === 5000, "volume_solicitado deve ser 5000");
  assert(next.volume_disponivel === 5000, "volume_disponivel deve ser 5000");
  assert(next.saldo_final === 0, "saldo_final deve permanecer 0");
  assert(
    Math.abs(next.peso_liquido - 4500) < 0.001,
    "peso_liquido deve seguir net_weight do container"
  );
}

{
  const item = {
    tipo: "ind_vasilhame",
    container_id: "c-1",
    volume_solicitado: 4648,
    volume_disponivel: 4648,
    saldo_final: 0,
    peso_liquido: 4000,
    quantidade_solicitada: 4000,
  };
  const container = containerAsVolumeSource({
    id: "c-1",
    volume: 5000,
    density: 0.9,
    net_weight: 4500,
  });
  const next = alignSaidaItemVolumeToVasilhame(item, container, []);
  assert(
    next.volume_solicitado === 5000,
    "pedido de tanque cheio (saldo 0) alinha sem previousVolume"
  );
}

{
  const item = {
    tipo: "convencional",
    vasilhame_id: "bombonas-t506",
    quantidade_embalagens: 14,
    volume_solicitado: 280,
    volume_disponivel: 280,
    saldo_final: 0,
  };
  const vasilhame = {
    id: item.vasilhame_id,
    tipo: "Bombona de 20 L",
    transbordo_id: "op-t506",
    destino_index: 0,
    volume: 580,
  };
  const transbordos = [{
    id: vasilhame.transbordo_id,
    destinos: [
      { tipo_embalagem: vasilhame.tipo, volume: 190 },
      { tipo_embalagem: vasilhame.tipo, volume: 390 },
    ],
  }];
  const next = alignSaidaItemVolumeToVasilhame(item, vasilhame, transbordos);
  assert(next === item, "pedido de 14 bombonas não pode virar o volume de um destino do OP");
}

console.log("saidaIndVolumeSync.test.mjs: ok");
