/**
 * Regressão: tanque com 2 lotes não duplica linha; ao completar fracionado
 * o ID (numero_op) permanece o do último registro fracionado.
 *
 * Executar: npx vite-node src/modules/transbordo/lib/vasilhameComposicao.duplicataNumeroOp.test.mjs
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
  resolveVasilhameNumeroOp,
  healMissingNumeroOpPatch,
  unifyDuplicateVasilhames,
  expectedVolumeFromDestinos,
  repairVolumeFromDestinosPatch,
} = await import("./vasilhameComposicao.js");

// --- resolveVasilhameNumeroOp ---
assert(
  resolveVasilhameNumeroOp({ numero_op: "T648" }) === "T648",
  "header numero_op"
);
assert(
  resolveVasilhameNumeroOp({
    numero_op: null,
    composicao: [
      { lote: "A", quantidade_l: 2000, transbordo_codigo: "T640" },
      { lote: "B", quantidade_l: 3000, transbordo_codigo: "T648" },
    ],
  }) === "T648",
  "recupera último código da composição quando header vazio"
);
assert(
  healMissingNumeroOpPatch({
    id: "1",
    numero_op: null,
    composicao: [{ lote: "A", quantidade_l: 100, transbordo_codigo: "T640" }],
  })?.numero_op === "T640",
  "heal preenche numero_op ausente"
);
assert(
  healMissingNumeroOpPatch({ id: "1", numero_op: "T640", composicao: [] }) ===
    null,
  "heal não altera quando já tem ID"
);

// Sem composição: recupera o último OP em que a placa ficou fracionada
const ops13045 = [
  {
    id: "op-a",
    codigo_transbordo: "T620",
    data: "2026-12-10",
    destinos: [
      {
        tipo_embalagem: "Vasilhame",
        placa: "13045-3",
        volume: 2000,
        fracionado: true,
      },
    ],
  },
  {
    id: "op-b",
    codigo_transbordo: "T630",
    data: "2026-12-11",
    destinos: [
      {
        tipo_embalagem: "Vasilhame",
        placa: "13045-3",
        volume: 3000,
        fracionado: false,
      },
    ],
  },
];
assert(
  resolveVasilhameNumeroOp(
    {
      id: "tank-13045",
      placa: "13045-3",
      numero_op: null,
      composicao: [],
    },
    ops13045
  ) === "T620",
  "sem composição: ID = último OP em que ficou fracionado"
);
assert(
  healMissingNumeroOpPatch(
    {
      id: "tank-13045",
      placa: "13045-3",
      numero_op: null,
      composicao: [],
    },
    ops13045
  )?.numero_op === "T620",
  "heal recupera ID via histórico de fracionado nos OPs"
);

// --- orphan sem vínculo não herda volume do OP da mesma placa ---
const op = {
  id: "op-t648",
  codigo_transbordo: "T648",
  densidade: 1,
  destinos: [
    {
      tipo_embalagem: "Vasilhame",
      placa: "31362-8",
      volume: 5000,
      volume_total: 5000,
      peso_liquido: 5000,
    },
  ],
};
const orphan = {
  id: "orphan",
  placa: "31362-8",
  tipo: "Vasilhame",
  status: "No Pátio",
  numero_op: null,
  volume: 0,
  composicao: [],
};
assert(
  expectedVolumeFromDestinos(orphan, [op]) == null,
  "órfão sem vínculo não herda 5000 L do OP da placa"
);
assert(
  repairVolumeFromDestinosPatch(orphan, [op]) == null,
  "heal de volume não grava 5000 L em órfão sem vínculo"
);

// --- unify: duas linhas 5000 L (uma com T648, uma sem ID) → uma linha com T648 ---
const updates = [];
const deletes = [];
const api = {
  vasilhames: {
    async update(id, patch) {
      updates.push({ id, patch });
      return { id, ...patch };
    },
    async delete(id) {
      deletes.push(id);
    },
  },
};

const withId = {
  id: "a",
  origem: "transbordo",
  tipo: "Vasilhame",
  status: "No Pátio",
  placa: "31362-8",
  barril: "",
  numero_op: "T648",
  codigo: "T648",
  volume: 5000,
  densidade: "1",
  fracionado: false,
  created_at: "2026-12-11T10:00:00Z",
  composicao: [
    { lote: "6102633454", quantidade_l: 3000, transbordo_codigo: "T648" },
    { lote: "6102633455", quantidade_l: 2000, transbordo_codigo: "T648" },
  ],
};
const withoutId = {
  id: "b",
  origem: "transbordo",
  tipo: "Vasilhame",
  status: "No Pátio",
  placa: "31362-8",
  barril: "",
  numero_op: null,
  codigo: null,
  volume: 5000,
  densidade: "1",
  fracionado: false,
  created_at: "2026-12-11T11:00:00Z",
  composicao: [
    { lote: "6102633454", quantidade_l: 3000, transbordo_codigo: "T648" },
    { lote: "6102633455", quantidade_l: 2000, transbordo_codigo: "T648" },
  ],
};

const header = {
  id: "header",
  origem: "transbordo",
  tipo: "Vasilhame",
  status: "No Pátio",
  placa: "31362-8",
  barril: "",
  numero_op: null,
  volume: 2841,
  fracionado: false,
  created_at: "2026-12-11T08:00:00Z",
  validacao_meta: {
    tipo: "granel_transbordo",
    transbordo_payload: { destinos: [{ placa: "31362-8" }] },
  },
};
const unifiedHeader = await unifyDuplicateVasilhames([header, withId], api);
assert(
  !unifiedHeader.deletedIds.includes("header"),
  "cabeçalho de validação não pode ser apagado ao unificar a placa"
);
assert(
  unifiedHeader.kept.some((row) => row.id === "header"),
  "cabeçalho de validação permanece na lista"
);
assert(
  unifiedHeader.kept.some((row) => row.id === "a"),
  "tanque operacional da mesma placa permanece"
);

const unified = await unifyDuplicateVasilhames([withId, withoutId], api);
assert(unified.deletedIds.length === 1, "remove a duplicata");
assert(unified.deletedIds[0] === "b", "remove o órfão sem ID");
assert(unified.kept.length === 1, "fica uma linha só");
assert(
  Math.abs((unified.kept[0].volume || 0) - 5000) < 0.01,
  `volume unificado deve ser 5000, veio ${unified.kept[0].volume}`
);
assert(
  resolveVasilhameNumeroOp(unified.kept[0]) === "T648",
  "ID preservado T648 após unificar"
);

// Ordem invertida: órfão mais antigo não pode “ganhar” e apagar o T648
updates.length = 0;
deletes.length = 0;
const orphanOlder = {
  ...withoutId,
  id: "old",
  created_at: "2026-12-11T09:00:00Z",
};
const withIdNewer = {
  ...withId,
  id: "new",
  created_at: "2026-12-11T12:00:00Z",
};
const unified2 = await unifyDuplicateVasilhames(
  [orphanOlder, withIdNewer],
  api
);
assert(unified2.deletedIds.length === 1, "remove uma duplicata (ordem invertida)");
assert(
  resolveVasilhameNumeroOp(unified2.kept[0]) === "T648",
  "primary com ID prevalece sobre órfão mais antigo"
);
assert(
  Math.abs((unified2.kept[0].volume || 0) - 5000) < 0.01,
  "não soma 5000+5000 na unificação"
);

// Fracionado T639 + completado T649 (2ª linha) → 1 linha, 5000 L, ID T639
updates.length = 0;
deletes.length = 0;
const fracT639 = {
  id: "t639",
  origem: "transbordo",
  tipo: "Vasilhame",
  status: "No Pátio",
  placa: "13045-3",
  barril: "",
  numero_op: "T639",
  codigo: "T639",
  volume: 3124,
  capacidade: 5000,
  densidade: "1.23",
  fracionado: true,
  created_at: "2026-12-10T10:00:00Z",
  composicao: [
    { lote: "6102630713", quantidade_l: 3124, transbordo_codigo: "T639" },
  ],
};
const completeT649 = {
  id: "t649",
  origem: "transbordo",
  tipo: "Vasilhame",
  status: "No Pátio",
  placa: "13045-3",
  barril: "",
  numero_op: "T649",
  codigo: "T649",
  volume: 5000,
  capacidade: 5000,
  densidade: "1.23",
  fracionado: false,
  created_at: "2026-12-11T10:00:00Z",
  composicao: [
    { lote: "6102630713", quantidade_l: 3000, transbordo_codigo: "T649" },
    { lote: "6102630714", quantidade_l: 2000, transbordo_codigo: "T649" },
  ],
};
const unifiedFrac = await unifyDuplicateVasilhames(
  [fracT639, completeT649],
  api
);
assert(unifiedFrac.deletedIds.includes("t649"), "remove 2ª linha da completação");
assert(unifiedFrac.kept.length === 1, "uma linha só após completar");
assert(
  Math.abs((unifiedFrac.kept[0].volume || 0) - 5000) < 0.01,
  `volume final 5000 L, veio ${unifiedFrac.kept[0].volume}`
);
assert(
  resolveVasilhameNumeroOp(unifiedFrac.kept[0]) === "T639",
  "mantém ID T639 do fracionado"
);
assert(
  unifiedFrac.kept[0].fracionado !== true,
  "não permanece fracionado após completar"
);

console.log("ok: vasilhameComposicao.duplicataNumeroOp.test.mjs");
