/**
 * Guarda de saldo por lote (origem tanka).
 * Executar: npx vite-node --test src/modules/transbordo/lib/tankaLoteSaldoGuard.test.mjs
 *    ou:    node --test --import ./scripts/vite-node-register... (preferir vite-node)
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  validateTankaOrigensLoteSaldo,
  reconcileTankaOrigensLotesFifo,
  expandOrigemLoteVolumes,
  sumPendenciasTankaLotes,
} from "./tankaLoteSaldoGuard.js";

const TANKA_ID = "tanka-31";
const TANKA = "TANKA 31";
const LOTE = "OF-1512-26";

function fillOp({ id, codigo, volume, lote = LOTE, created_at }) {
  return {
    id,
    codigo_transbordo: codigo,
    created_at,
    data: created_at?.slice(0, 10),
    origens: [
      {
        tipo_origem: "entrada",
        lote,
        volume_retirado: volume,
      },
    ],
    destinos: [
      {
        tipo_embalagem: "Tankagem",
        tanka_id: TANKA_ID,
        tanka_codigo: TANKA,
        volume_total: volume,
        composicao: [{ lote, quantidade_l: volume }],
      },
    ],
  };
}

function outOp({ id, codigo, volume, lote = LOTE, created_at, lotes_retirados }) {
  return {
    id,
    codigo_transbordo: codigo,
    created_at,
    data: created_at?.slice(0, 10),
    origens: [
      {
        tipo_origem: "tanka",
        tanka_id: TANKA_ID,
        tanka_codigo: TANKA,
        entrada_id: TANKA_ID,
        lote,
        volume_retirado: volume,
        ...(lotes_retirados ? { lotes_retirados } : {}),
      },
    ],
    destinos: [
      {
        tipo_embalagem: "Vasilhame",
        placa: "X-1",
        volume_total: volume,
        lote,
      },
    ],
  };
}

describe("expandOrigemLoteVolumes", () => {
  it("usa lotes_retirados quando presentes", () => {
    const slices = expandOrigemLoteVolumes({
      lote: "A",
      volume_retirado: 100,
      lotes_retirados: [
        { lote: "A", volume_retirado: 40 },
        { lote: "B", volume_retirado: 60 },
      ],
    });
    assert.deepEqual(slices, [
      { lote: "A", volume: 40 },
      { lote: "B", volume: 60 },
    ]);
  });

  it("cai no lote único", () => {
    const slices = expandOrigemLoteVolumes({
      lote: LOTE,
      volume_retirado: 5000,
    });
    assert.deepEqual(slices, [{ lote: LOTE, volume: 5000 }]);
  });
});

describe("validateTankaOrigensLoteSaldo", () => {
  it("rejeita overdraw após 20k+15k de um lote de 35k", () => {
    const transbordos = [
      fillOp({
        id: "in",
        codigo: "T494",
        volume: 35000,
        created_at: "2026-11-26T10:00:00Z",
      }),
      outOp({
        id: "o1",
        codigo: "T497",
        volume: 20000,
        created_at: "2026-11-26T12:00:00Z",
      }),
      outOp({
        id: "o2",
        codigo: "T524",
        volume: 15000,
        created_at: "2026-11-30T10:00:00Z",
      }),
    ];

    // Após 20k+15k, saldo do lote = 0; nova retirada de 10k deve falhar
    const result = validateTankaOrigensLoteSaldo({
      origens: [
        {
          tipo_origem: "tanka",
          tanka_id: TANKA_ID,
          tanka_codigo: TANKA,
          entrada_id: TANKA_ID,
          lote: LOTE,
          volume_retirado: 10000,
        },
      ],
      transbordos,
    });

    assert.equal(result.ok, false);
    assert.ok(result.violations.some((v) => v.lote === LOTE));
    assert.ok(result.violations.some((v) => v.solicitado === 10000));
  });

  it("aceita retirada dentro do saldo do lote", () => {
    const transbordos = [
      fillOp({
        id: "in",
        codigo: "T494",
        volume: 35000,
        created_at: "2026-11-26T10:00:00Z",
      }),
      outOp({
        id: "o1",
        codigo: "T497",
        volume: 20000,
        created_at: "2026-11-26T12:00:00Z",
      }),
    ];

    const result = validateTankaOrigensLoteSaldo({
      origens: [
        {
          tipo_origem: "tanka",
          tanka_id: TANKA_ID,
          tanka_codigo: TANKA,
          entrada_id: TANKA_ID,
          lote: LOTE,
          volume_retirado: 15000,
        },
      ],
      transbordos,
    });

    assert.equal(result.ok, true);
    assert.equal(result.violations.length, 0);
  });

  it("pendência reduz saldo por lote", () => {
    const transbordos = [
      fillOp({
        id: "in",
        codigo: "T494",
        volume: 35000,
        created_at: "2026-11-26T10:00:00Z",
      }),
    ];
    const validacoesPendentes = [
      {
        id: "pend-1",
        status: "pendente",
        transbordo_payload: {
          origens: [
            {
              tipo_origem: "tanka",
              tanka_id: TANKA_ID,
              tanka_codigo: TANKA,
              lote: LOTE,
              volume_retirado: 30000,
            },
          ],
        },
      },
    ];

    const result = validateTankaOrigensLoteSaldo({
      origens: [
        {
          tipo_origem: "tanka",
          tanka_id: TANKA_ID,
          tanka_codigo: TANKA,
          lote: LOTE,
          volume_retirado: 10000,
        },
      ],
      transbordos,
      validacoesPendentes,
    });

    assert.equal(result.ok, false);
    assert.ok(
      result.violations.some(
        (v) => v.lote === LOTE && v.disponivel === 5000
      )
    );
  });

  it("valida tanka com um único lote", () => {
    const transbordos = [
      fillOp({
        id: "in",
        codigo: "T1",
        volume: 10000,
        created_at: "2026-11-01T10:00:00Z",
      }),
    ];
    const result = validateTankaOrigensLoteSaldo({
      origens: [
        {
          tipo_origem: "tanka",
          tanka_id: TANKA_ID,
          tanka_codigo: TANKA,
          lote: LOTE,
          volume_retirado: 12000,
        },
      ],
      transbordos,
    });
    assert.equal(result.ok, false);
    assert.ok(result.violations.some((v) => v.solicitado === 12000));
  });

  it("acumula duas origens do mesmo payload no mesmo lote", () => {
    const transbordos = [
      fillOp({
        id: "in",
        codigo: "T1",
        volume: 10000,
        created_at: "2026-11-01T10:00:00Z",
      }),
    ];
    const result = validateTankaOrigensLoteSaldo({
      origens: [
        {
          tipo_origem: "tanka",
          tanka_id: TANKA_ID,
          tanka_codigo: TANKA,
          lote: LOTE,
          volume_retirado: 6000,
        },
        {
          tipo_origem: "tanka",
          tanka_id: TANKA_ID,
          tanka_codigo: TANKA,
          lote: LOTE,
          volume_retirado: 5000,
        },
      ],
      transbordos,
    });
    assert.equal(result.ok, false);
  });
});

describe("sumPendenciasTankaLotes", () => {
  it("agrega por tanka e lote", () => {
    const map = sumPendenciasTankaLotes({
      validacoesPendentes: [
        {
          id: "1",
          status: "pendente",
          transbordo_payload: {
            origens: [
              {
                tipo_origem: "tanka",
                tanka_id: TANKA_ID,
                tanka_codigo: TANKA,
                lote: LOTE,
                volume_retirado: 1000,
              },
            ],
          },
        },
      ],
    });
    const byLote = map.get(`id:${TANKA_ID}`);
    assert.ok(byLote);
    assert.equal(byLote.get(LOTE), 1000);
  });
});

describe("reconcileTankaOrigensLotesFifo", () => {
  it("expande lote declarado quando falta saldo mas a tanka tem mistura", () => {
    const transbordos = [
      {
        id: "in-a",
        codigo_transbordo: "T1",
        created_at: "2026-11-01T10:00:00Z",
        origens: [{ tipo_origem: "entrada", lote: "OF-A", volume_retirado: 5000 }],
        destinos: [
          {
            tipo_embalagem: "Tankagem",
            tanka_id: TANKA_ID,
            tanka_codigo: TANKA,
            volume_total: 5000,
            composicao: [{ lote: "OF-A", quantidade_l: 5000 }],
          },
        ],
      },
      {
        id: "in-b",
        codigo_transbordo: "T2",
        created_at: "2026-11-01T11:00:00Z",
        origens: [{ tipo_origem: "entrada", lote: "OF-B", volume_retirado: 20000 }],
        destinos: [
          {
            tipo_embalagem: "Tankagem",
            tanka_id: TANKA_ID,
            tanka_codigo: TANKA,
            volume_total: 20000,
            composicao: [{ lote: "OF-B", quantidade_l: 20000 }],
          },
        ],
      },
    ];

    const { origens, adjusted, adjustments } = reconcileTankaOrigensLotesFifo({
      origens: [
        {
          tipo_origem: "tanka",
          tanka_id: TANKA_ID,
          tanka_codigo: TANKA,
          lote: "OF-A",
          volume_retirado: 25000,
        },
      ],
      transbordos,
    });

    assert.equal(adjusted, true);
    assert.equal(adjustments.length, 1);
    const slices = origens[0].lotes_retirados;
    assert.deepEqual(
      slices.map((s) => ({ lote: s.lote, volume_retirado: s.volume_retirado })),
      [
        { lote: "OF-A", volume_retirado: 5000 },
        { lote: "OF-B", volume_retirado: 20000 },
      ]
    );

    const validated = validateTankaOrigensLoteSaldo({
      origens,
      transbordos,
    });
    assert.equal(validated.ok, true);
  });
});
