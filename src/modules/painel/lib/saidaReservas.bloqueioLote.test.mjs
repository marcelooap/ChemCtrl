/**
 * Executar: npx vite-node@3.2.4 src/modules/painel/lib/saidaReservas.bloqueioLote.test.mjs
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
const { validarItensEmbalado } = await import("./saidaReservas.js");
const { indexBloqueiosAtivos } = await import("../../../shared/lib/bloqueiosSaldo.js");
globalThis.setInterval = setIntervalOriginal;

const chave = "cli-1||1017963||2268||L";
const entrada = {
  id: "est-2268",
  estoque_produtos_id: 1027,
  cliente_id: "cli-1",
  cliente_nome: "VIBRA ENERGIA",
  produto_codigo: "1017963",
  produto_nome: "AMEROYAL BB 25 L",
  lote: "2268",
  unidade_medida: "L",
  tipo_recebimento: "embalado",
  embalado: true,
  saldo_atual: 3500,
};
const bloqueiosIndex = indexBloqueiosAtivos([
  {
    id: "b1",
    legacy_estoque_id: "est-2268",
    estoque_produtos_id: 1027,
    tipo_local: "embalado",
    quantidade: 50,
  },
]);

function buildChave({ clienteId, produtoCodigo, lote, unidade }) {
  return [clienteId, produtoCodigo, lote, unidade].join("||");
}

test("saída sem reserva não aceita o saldo bloqueado do lote", () => {
  assert.throws(
    () =>
      validarItensEmbalado({
        itens: [
          {
            tipo: "embalado",
            entrada_id: "est-2268",
            produto_codigo: "1017963",
            lote: "2268",
            unidade: "L",
            reserva_chave: chave,
            sem_reserva: true,
            quantidade_solicitada: 3500,
          },
        ],
        reservas: [],
        saidas: [],
        entradas: [entrada],
        clienteId: "cli-1",
        clienteNome: "VIBRA ENERGIA",
        buildChave,
        bloqueiosIndex,
      }),
    /saldo/
  );
});

test("saída sem reserva aceita apenas o saldo livre", () => {
  assert.doesNotThrow(() =>
    validarItensEmbalado({
      itens: [
        {
          tipo: "embalado",
          entrada_id: "est-2268",
          produto_codigo: "1017963",
          lote: "2268",
          unidade: "L",
          reserva_chave: chave,
          sem_reserva: true,
          quantidade_solicitada: 3450,
        },
      ],
      reservas: [],
      saidas: [],
      entradas: [entrada],
      clienteId: "cli-1",
      clienteNome: "VIBRA ENERGIA",
      buildChave,
      bloqueiosIndex,
    })
  );
});
