/**
 * Self-contained smoke (no Vite aliases): verifies TANKA 36 residual TB → 0.
 * Run: node scripts/smoke-tanka-ocupado.mjs
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { register } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const loaderPath = path.join(__dirname, "smoke-tanka-ocupado-loader.mjs");
register(pathToFileURL(loaderPath).href);

const { computeTankaVolumeOcupado } = await import(
  pathToFileURL(path.join(root, "src/modules/transbordo/lib/tankaUnificada.js")).href
);

const cases = [
  {
    name: "Ind vazia após Expedido ignora residual TB (TANKA 36)",
    expected: 0,
    input: {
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
    },
  },
  {
    name: "sem footprint Ind: usa saldo TB (REPCLEAN)",
    expected: 19422,
    input: {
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
    },
  },
  {
    name: "container Ind No Pátio",
    expected: 18500,
    input: {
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
    },
  },
];

let pass = 0;
let fail = 0;
for (const c of cases) {
  try {
    const got = computeTankaVolumeOcupado(c.input);
    assert.equal(got, c.expected);
    console.log(`✔ ${c.name} → ${got}`);
    pass += 1;
  } catch (err) {
    console.error(`✖ ${c.name}: ${err.message}`);
    fail += 1;
  }
}
console.log(`pass ${pass} fail ${fail}`);
process.exit(fail ? 1 : 0);
