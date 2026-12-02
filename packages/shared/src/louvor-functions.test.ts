import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  louvorMinistrySlug,
  louvorPositionRules,
  replaceGenericLouvorPositions,
} from "./louvor-functions";

describe("funções de Louvor", () => {
  it("oferece cada função do culto com quantidade editável e sem pessoa", () => {
    const rules = louvorPositionRules();
    assert.deepEqual(rules.map(item => item.qualification), [
      "ministro", "bateria", "guitarra", "baixo", "teclado", "violao", "back_vocal",
    ]);
    assert.equal(rules.every(item => item.count === 1 && item.couple === false), true);
    assert.equal(JSON.stringify(rules).includes("person"), false);
  });

  it("reconhece o slug do ministério e não o de outro módulo", () => {
    assert.equal(louvorMinistrySlug("louvor"), true);
    assert.equal(louvorMinistrySlug("louvor-demo"), true);
    assert.equal(louvorMinistrySlug("atmosfera"), false);
  });

  it("troca a vaga genérica pelo modelo e preserva função já configurada, sem habilitar gente", () => {
    const next = replaceGenericLouvorPositions([
      { label: "Equipe de Louvor", count: 7, couple: false },
      { label: "Bateria", count: 2, couple: false, qualification: "bateria" },
    ]);
    assert.equal(next.some(item => item.label === "Equipe de Louvor"), false);
    assert.deepEqual(next[0], { label: "Bateria", count: 2, couple: false, qualification: "bateria" });
    assert.equal(next.filter(item => item.qualification === "bateria").length, 1);
    assert.equal(next.some(item => item.qualification === "guitarra"), true);
    assert.equal(JSON.stringify(next).includes("personId"), false);
  });
});
