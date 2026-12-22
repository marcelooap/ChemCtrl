/**
 * Regressão: nº do tanque no checklist de logística acompanha o cadastro vivo
 * da Industrialização (placa/barril), não o snapshot antigo da saída.
 *
 * Executar: npx vite-node@3.2.4 src/modules/painel/lib/carregamentoChecklistPlacaBarril.test.mjs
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
const {
  buildChecklistItemsFromSaidas,
  checklistItemContainerId,
  enrichChecklistItemsFromVasilhames,
  resolveChecklistPlacaBarril,
} = await import("./carregamentoChecklistConfig.js");
globalThis.setInterval = setIntervalOriginal;

{
  const item = {
    vasilhame_placa: "170020504",
    vasilhame_barril: "807867-0",
  };
  const container = {
    container_number: "170020504",
    barril_number: "807457-7",
  };
  const resolved = resolveChecklistPlacaBarril(item, container);
  assert(resolved.placa === "170020504", "placa viva do container");
  assert(resolved.barril === "807457-7", "barril vivo prevalece sobre snapshot");
}

{
  const item = {
    vasilhame_placa: "04 x IBC - 1.000 L",
    vasilhame_barril: "",
    quantidade_embalagens: 4,
  };
  const resolved = resolveChecklistPlacaBarril(item, {
    placa: "IBC - 1.000 L",
    barril: "",
  });
  assert(
    resolved.placa === "04 x IBC - 1.000 L",
    "placa agregada da saída é preservada"
  );
}

{
  const saida = {
    id: "saida-s552",
    codigo: "S552",
    cliente_id: "cli-1",
    cliente_nome: "Cliente",
    itens: [
      {
        tipo: "ind_vasilhame",
        container_id: "ctr-170020504",
        vasilhame_placa: "170020504",
        vasilhame_barril: "807867-0",
        produto_nome: "MULTITREAT DF 15918",
        lote: "BRYC013791",
        volume_solicitado: 1000,
      },
    ],
  };
  const items = buildChecklistItemsFromSaidas({
    bookings: [{ saida_id: saida.id, saida_codigo: "S552" }],
    saidas: [saida],
    containerDatasById: new Map([
      [
        "ctr-170020504",
        {
          placa: "170020504",
          barril: "807457-7",
          lote: "BRYC013791",
          lacres: "",
        },
      ],
    ]),
  });
  assert(items.length === 1, "um item de checklist");
  assert(items[0].vasilhame_barril === "807457-7", "build usa barril vivo");
  assert(
    String(items[0].label).includes("807457-7"),
    "label do tanque mostra o barril atual"
  );
  assert(items[0].container_id === "ctr-170020504", "container_id persistido");
}

{
  const stored = [
    {
      item_key: "conv:saida-s552:ctr-170020504",
      saida_id: "saida-s552",
      vasilhame_placa: "170020504",
      vasilhame_barril: "807867-0",
      label: "Tanque 04 — Nº 170020504 / 807867-0",
    },
  ];
  assert(
    checklistItemContainerId(stored[0]) === "ctr-170020504",
    "container_id extraído da chave antiga"
  );
  const enriched = enrichChecklistItemsFromVasilhames(
    stored,
    [],
    new Map([["ctr-170020504", { barril_number: "807457-7", container_number: "170020504" }]])
  );
  assert(enriched[0].vasilhame_barril === "807457-7", "enrich atualiza barril");
  assert(
    enriched[0].label === "Tanque 04 — Nº 170020504 / 807457-7",
    "enrich atualiza o rótulo"
  );
}

console.log("carregamentoChecklistPlacaBarril.test.mjs: ok");
