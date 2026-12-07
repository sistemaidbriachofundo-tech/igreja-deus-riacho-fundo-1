import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { louvorSourceReady } from "../src/louvor-proximo.mjs";
import { equipeCompleta, resumirMes, semDuplicata, soHabilitados, vagaAberta } from "../src/louvor-janeiro.mjs";

test("reconhece o catálogo real das funções de Louvor", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "louvor-"));
  const file = path.join(root, "packages/shared/src");
  fs.mkdirSync(file, { recursive: true });
  fs.writeFileSync(path.join(file, "louvor-functions.ts"), "ministro bateria guitarra baixo teclado Violão Back vocal");
  assert.equal(louvorSourceReady(root), true);
});

test("a equipe de janeiro exige habilitação, vaga aberta e uma função por pessoa", () => {
  const qualifications = {
    ministro: ["a", "m"],
    bateria: ["b"],
    guitarra: ["g", "m"],
    baixo: ["bx"],
    teclado: ["t"],
    violao: ["v"],
    back_vocal: ["k"],
  };
  const cheio = resumirMes([{
    serviceAt: "2027-01-03T21:00:00.000Z",
    positions: [
      ["ministro", "a"], ["bateria", "b"], ["guitarra", "g"], ["baixo", "bx"],
      ["teclado", "t"], ["violao", "v"], ["back_vocal", "k"],
    ].map(([funcao, pessoa]) => ({ requiredQualification: funcao, personId: pessoa })),
  }]);
  assert.equal(equipeCompleta(cheio, qualifications), true);
  assert.equal(soHabilitados(cheio, qualifications, "z"), true);
  assert.equal(semDuplicata(cheio, "m"), true);
  const aberto = resumirMes([{
    serviceAt: "2027-01-03T21:00:00.000Z",
    positions: [
      { requiredQualification: "bateria", personId: null },
      { requiredQualification: "guitarra", personId: "g" },
    ],
  }]);
  assert.equal(vagaAberta(aberto, "bateria"), true);
  const duplicado = resumirMes([{
    serviceAt: "2027-01-07T21:00:00.000Z",
    slots: [
      { requiredQualification: "ministro", assignments: [{ status: "PENDING", personId: "m" }] },
      { requiredQualification: "guitarra", assignments: [{ status: "CONFIRMED", personId: "m" }] },
    ],
  }]);
  assert.equal(semDuplicata(duplicado, "m"), false);
});
