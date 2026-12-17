/**
 * Executar: npx vite-node@3.2.4 src/shared/lib/bloqueiosSaldo.saldoLivre.test.mjs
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

const {
  indexBloqueiosAtivos,
  quantidadeBloqueadaEmbalado,
  saldoLivreAposBloqueioEmbalado,
} = await import("./bloqueiosSaldo.js");

const entrada = {
  id: "est-2268",
  estoque_produtos_id: 1027,
  saldo_atual: 3500,
};

test("saldo livre desconta bloqueio granular de embalado", () => {
  const index = indexBloqueiosAtivos([
    {
      id: "b1",
      legacy_estoque_id: "est-2268",
      estoque_produtos_id: 1027,
      tipo_local: "embalado",
      quantidade: 50,
    },
  ]);
  assert.equal(saldoLivreAposBloqueioEmbalado(index, entrada, 3500), 3450);
  assert.equal(quantidadeBloqueadaEmbalado(index, entrada, 3500), 50);
});

test("bloqueio total zera o saldo livre do lote", () => {
  const index = indexBloqueiosAtivos([
    {
      id: "b2",
      legacy_estoque_id: "est-2268",
      tipo_local: "total",
      quantidade: 3500,
    },
  ]);
  assert.equal(saldoLivreAposBloqueioEmbalado(index, entrada, 3500), 0);
});

test("sem índice carregado mantém o físico", () => {
  assert.equal(saldoLivreAposBloqueioEmbalado(null, entrada, 3500), 3500);
});
