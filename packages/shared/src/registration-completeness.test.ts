import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { registrationCompleteness, registrationCompletenessPercent } from "./registration-completeness";

describe("registrationCompleteness", () => {
  it("conta os oito campos básicos da Ficha 360", () => {
    const complete = registrationCompleteness({
      displayName: "Ana Migrada",
      email: "ana@example.test",
      address: "Quadra 1, Riacho Fundo I",
      birthDate: "1990-01-02",
      sex: "F",
      firstAttendedOn: new Date("2020-03-01T00:00:00.000Z"),
      householdLabel: "Casa Ana",
      photoUrl: "/fotos/ana.jpg",
    });
    assert.deepEqual(complete, { filled: 8, total: 8, percent: 100 });
    assert.equal(registrationCompletenessPercent({
      displayName: "Ana Migrada",
      email: "ana@example.test",
      address: "Quadra 1, Riacho Fundo I",
      birthDate: "1990-01-02",
      sex: "F",
      firstAttendedOn: "2020-03-01",
      householdId: "hh-1",
      hasPhoto: true,
    }), 100);
  });

  it("marca cadastro vazio como 0% e parcial pelo arredondamento", () => {
    assert.deepEqual(registrationCompleteness({}), { filled: 0, total: 8, percent: 0 });
    assert.equal(registrationCompletenessPercent({
      displayName: "Bruno",
      email: "bruno@example.test",
      address: "Quadra 2",
      birthDate: "1988-05-05",
      sex: "M",
    }), 63);
    assert.equal(registrationCompleteness({
      householdLabel: "",
      householdId: "hh-2",
      photoUrl: "",
      hasPhoto: true,
    }).filled, 2);
    assert.equal(registrationCompleteness({
      householdLabel: "",
      householdId: "",
      photoUrl: "",
      hasPhoto: false,
    }).filled, 0);
  });
});
