/**
 * Volume ocupado no envase deve refletir containers Ind (não só OPs TB).
 * Executar: npx --yes vite-node@3.2.4 src/modules/transbordo/lib/tankaUnificada.ocupado.test.mjs
 * (vite-node 3.2.4 não tem flag --test; node:test roda ao importar o arquivo)
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeTankaVolumeOcupado } from "./tankaUnificada.js";

describe("computeTankaVolumeOcupado", () => {
  it("usa volume do container Ind No Pátio quando não há OP de transbordo", () => {
    const ocupado = computeTankaVolumeOcupado({
      isotanqueId: "tanka-40",
      tankaCodigo: "TANKA 40",
      transbordos: [],
      indContainers: [
        {
          type: "Tankagem",
          status: "No Pátio",
          container_number: "TANKA 40",
          volume: 18500,
          product: "SISBRAX ACE 75",
        },
      ],
      indStock: [],
    });
    assert.equal(ocupado, 18500);
  });

  it("preferência do container Ind sobre saldo TB quando container tem volume", () => {
    const ocupado = computeTankaVolumeOcupado({
      isotanqueId: "tanka-40",
      tankaCodigo: "TANKA 40",
      transbordos: [
        {
          id: "op1",
          destinos: [
            {
              tipo_embalagem: "Tankagem",
              tanka_id: "tanka-40",
              tanka_codigo: "TANKA 40",
              volume_total: 1000,
            },
          ],
        },
      ],
      indContainers: [
        {
          type: "tank",
          status: "No Pátio",
          container_number: "TANKA 40",
          volume: 12000,
        },
      ],
    });
    assert.equal(ocupado, 12000);
  });

  it("cai no estoque MP quando não há container nem OP", () => {
    const ocupado = computeTankaVolumeOcupado({
      isotanqueId: "tanka-55",
      tankaCodigo: "TANKA 55",
      transbordos: [],
      indContainers: [],
      indStock: [
        {
          tank_storage: true,
          tank_name: "TANKA 55",
          tank_volume: 4200,
          mp_name: "ÁCIDO ACÉTICO GLACIAL",
        },
      ],
    });
    assert.equal(ocupado, 4200);
  });

  it("estoque MP prevalece sobre residual TB (não sombra Ind)", () => {
    const ocupado = computeTankaVolumeOcupado({
      isotanqueId: "tanka-35",
      tankaCodigo: "TANKA 35",
      transbordos: [
        {
          id: "op-old",
          destinos: [
            {
              tipo_embalagem: "Tankagem",
              tanka_id: "tanka-35",
              tanka_codigo: "TANKA 35",
              volume_total: 19422,
            },
          ],
        },
      ],
      indContainers: [],
      indStock: [
        {
          tank_storage: true,
          tank_name: "TANKA 35",
          tank_volume: 1611,
          current_stock: 1611,
          mp_name: "ÁCIDO ACÉTICO GLACIAL",
        },
      ],
    });
    assert.equal(ocupado, 1611);
  });

  it("Ind vazia após Expedido ignora residual TB (TANKA 36)", () => {
    const ocupado = computeTankaVolumeOcupado({
      isotanqueId: "tanka-36",
      tankaCodigo: "TANKA 36",
      transbordos: [
        {
          id: "op-residual",
          destinos: [
            {
              tipo_embalagem: "Tankagem",
              tanka_id: "tanka-36",
              tanka_codigo: "TANKA 36",
              volume_total: 19422,
            },
          ],
        },
      ],
      indContainers: [
        {
          type: "Tankagem",
          status: "Expedido",
          container_number: "TANKA 36",
          volume: 0,
          product: "SISBRAX ACE 75",
        },
      ],
      indStock: [],
    });
    assert.equal(ocupado, 0);
  });

  it("No Pátio com volume 0 também ignora residual TB", () => {
    const ocupado = computeTankaVolumeOcupado({
      isotanqueId: "tanka-36",
      tankaCodigo: "TANKA 36",
      transbordos: [
        {
          id: "op-residual",
          destinos: [
            {
              tipo_embalagem: "Tankagem",
              tanka_id: "tanka-36",
              tanka_codigo: "TANKA 36",
              volume_total: 8000,
            },
          ],
        },
      ],
      indContainers: [
        {
          type: "Tankagem",
          status: "No Pátio",
          container_number: "TANKA 36",
          volume: 0,
        },
      ],
    });
    assert.equal(ocupado, 0);
  });

  it("sem footprint Ind: usa saldo TB (tankas só-TB / REPCLEAN)", () => {
    const ocupado = computeTankaVolumeOcupado({
      isotanqueId: "tanka-repclean",
      tankaCodigo: "TANKA 32",
      transbordos: [
        {
          id: "op-tb",
          destinos: [
            {
              tipo_embalagem: "Tankagem",
              tanka_id: "tanka-repclean",
              tanka_codigo: "TANKA 32",
              volume_total: 19422,
            },
          ],
        },
      ],
      indContainers: [],
      indStock: [],
    });
    assert.equal(ocupado, 19422);
  });

  it("sem footprint Ind: saldo TB líquido (entrada − saída)", () => {
    const ocupado = computeTankaVolumeOcupado({
      isotanqueId: "tanka-99",
      tankaCodigo: "TANKA 99",
      transbordos: [
        {
          id: "op-in",
          destinos: [
            {
              tipo_embalagem: "Tankagem",
              tanka_id: "tanka-99",
              tanka_codigo: "TANKA 99",
              volume_total: 5000,
            },
          ],
        },
        {
          id: "op-out",
          origens: [
            {
              tipo_origem: "tanka",
              tanka_id: "tanka-99",
              tanka_codigo: "TANKA 99",
              volume_retirado: 1200,
            },
          ],
        },
      ],
      indContainers: [],
      indStock: [],
    });
    assert.equal(ocupado, 3800);
  });

  it("abate volume de destino Tankagem em validação pendente", () => {
    const ocupado = computeTankaVolumeOcupado({
      isotanqueId: "tanka-40",
      tankaCodigo: "TANKA 40",
      transbordos: [],
      indContainers: [
        {
          type: "Tankagem",
          status: "No Pátio",
          container_number: "TANKA 40",
          volume: 10000,
        },
      ],
      validacoesPendentes: [
        {
          id: "val-1",
          status: "pendente",
          transbordo_payload: {
            destinos: [
              {
                tipo_embalagem: "Tankagem",
                tanka_id: "tanka-40",
                tanka_codigo: "TANKA 40",
                volume_total: 2500,
              },
            ],
          },
        },
      ],
    });
    assert.equal(ocupado, 12500);
  });

  it("ignora a própria validação em edição (excludeValidacaoId)", () => {
    const ocupado = computeTankaVolumeOcupado({
      isotanqueId: "tanka-40",
      tankaCodigo: "TANKA 40",
      indContainers: [
        {
          type: "tank",
          status: "No Pátio",
          container_number: "TANKA 40",
          volume: 10000,
        },
      ],
      validacoesPendentes: [
        {
          id: "val-edit",
          status: "pendente",
          transbordo_payload: {
            destinos: [
              {
                tipo_embalagem: "Tankagem",
                tanka_id: "tanka-40",
                volume_total: 2500,
              },
            ],
          },
        },
      ],
      excludeValidacaoId: "val-edit",
    });
    assert.equal(ocupado, 10000);
  });
});
