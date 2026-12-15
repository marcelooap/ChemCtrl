/**
 * Executar: npx vite-node@3.2.4 src/modules/painel/lib/saidaReservas.vasilhamePendente.test.mjs
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const storage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.document ??= { title: "" };
globalThis.window ??= {
  location: { href: "http://localhost/", pathname: "/", search: "", hash: "" },
  localStorage: storage,
  history: { replaceState() {} },
  document: globalThis.document,
  addEventListener() {},
  removeEventListener() {},
};
globalThis.localStorage ??= storage;

const setIntervalOriginal = globalThis.setInterval;
globalThis.setInterval = (...args) => setIntervalOriginal(...args).unref();
const { sumPendenteVasilhameSaida, sumPendenteContainerSaida } = await import(
  "./saidaReservas.js"
);
globalThis.setInterval = setIntervalOriginal;

test("sumPendenteVasilhameSaida soma só qtd/volume de saídas pendentes", () => {
  const saidas = [
    {
      id: "s1",
      codigo: "S100",
      status: "Aguardando",
      itens: [
        {
          tipo: "convencional",
          vasilhame_id: "v1",
          quantidade_embalagens: 21,
          volume_solicitado: 21000,
        },
      ],
    },
    {
      id: "s2",
      codigo: "S101",
      status: "cancelado",
      itens: [
        {
          tipo: "convencional",
          vasilhame_id: "v1",
          quantidade_embalagens: 4,
          volume_solicitado: 4000,
        },
      ],
    },
  ];
  const pend = sumPendenteVasilhameSaida(saidas, "v1");
  assert.equal(pend.qtd, 21);
  assert.equal(pend.volume, 21000);
  assert.equal(pend.codigo, "S100");
});

test("sumPendenteVasilhameSaida exclui a saída em edição", () => {
  const saidas = [
    {
      id: "s1",
      codigo: "S100",
      status: "Aguardando",
      itens: [
        {
          tipo: "convencional",
          vasilhame_id: "v1",
          quantidade_embalagens: 21,
          volume_solicitado: 21000,
        },
      ],
    },
  ];
  const pend = sumPendenteVasilhameSaida(saidas, "v1", { excludeSaidaId: "s1" });
  assert.equal(pend.qtd, 0);
  assert.equal(pend.volume, 0);
});

test("sumPendenteContainerSaida soma compromisso de container", () => {
  const saidas = [
    {
      id: "s1",
      codigo: "S200",
      status: "Aguardando",
      itens: [
        {
          tipo: "ind_vasilhame",
          container_id: "c1",
          quantidade_embalagens: 10,
          volume_solicitado: 10000,
        },
      ],
    },
  ];
  const pend = sumPendenteContainerSaida(saidas, "c1");
  assert.equal(pend.qtd, 10);
  assert.equal(pend.volume, 10000);
});
