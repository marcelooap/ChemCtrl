/** Fechamento origem × destinos com sobra de arredondamento (L488275-10 / E-31). */
import assert from "node:assert/strict";
import test from "node:test";
import { alinharDestinosAsOrigens, qtdEmbalagensFromVolume } from "./format.js";

const bombonas = (volume_total, extra = {}) => ({
  origem_uid: "o1", tipo_embalagem: "Bombona de 200 L", volume: volume_total,
  volume_total, volume_por_embalagem: 208.197, quantidade_embalagens: 8, ...extra,
});
const origem = (volume_retirado, _uid = "o1") => ({ _uid, volume_retirado });

test("8 × 208,197 L fecha com 1.665,58 L e continua 8 bombonas", () => {
  const [d] = alinharDestinosAsOrigens([origem(1665.58)], [bombonas(1665.576, { peso_liquido: 1665.576 })]);
  assert.equal(d.volume_total, 1665.58);
  assert.equal(d.volume, 1665.58);
  assert.equal(d.peso_liquido, 1665.58);
  assert.equal(qtdEmbalagensFromVolume(d.volume_total, d.volume_por_embalagem), 8);
});

test("destinado a mais por arredondamento também fecha", () => {
  const [d] = alinharDestinosAsOrigens([origem(1665.58)], [bombonas(1665.584)]);
  assert.equal(d.volume_total, 1665.58);
});

test("0,01 L ou mais segue como divergência", () => {
  for (const v of [1665.57, 1665.59, 1457.379]) {
    assert.equal(alinharDestinosAsOrigens([origem(1665.58)], [bombonas(v)])[0].volume_total, v);
  }
});

test("cada origem fecha só com os próprios destinos; o último absorve", () => {
  const destinos = [bombonas(832.788), bombonas(832.788), bombonas(500, { origem_uid: "o2" }), bombonas(3, { origem_uid: undefined })];
  const r = alinharDestinosAsOrigens([origem(1665.58), origem(600, "o2")], destinos);
  assert.deepEqual(r.map((d) => d.volume_total), [832.788, 832.792, 500, 3]);
  assert.equal(destinos[1].volume_total, 832.788, "não altera o formulário");
});

test("contagem de embalagens: só a sobra de arredondamento é ignorada", () => {
  assert.equal(qtdEmbalagensFromVolume(1665.576, 208.197), 8);
  assert.equal(qtdEmbalagensFromVolume(1666, 208.197), 9);
  assert.equal(qtdEmbalagensFromVolume(411, 1000), 1);
  assert.equal(qtdEmbalagensFromVolume(2100, 1000), 3);
  assert.equal(qtdEmbalagensFromVolume(0.005, 200), 1);
});
