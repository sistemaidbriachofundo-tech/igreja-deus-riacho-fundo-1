import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cultServiceLabel,
  displayRosterTitle,
  louvorMinistrySlug,
  louvorPositionRules,
  replaceGenericLouvorPositions,
  rosterDraftTitle,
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

  it("inclui outra função já habilitada e escreve o culto em português", () => {
    const next = replaceGenericLouvorPositions<{ label: string; count: number; couple: boolean; qualification?: string }>(
      [{ label: "Equipe de Louvor", count: 7, couple: false }],
      { enabledQualifications: ["ministro_soprano", "bateria"] },
    );
    assert.equal(next.some(item => item.qualification === "ministro_soprano" && item.label === "Ministro · Soprano" && item.count === 1), true);
    assert.equal(next.filter(item => item.qualification === "bateria").length, 1);
    assert.equal(cultServiceLabel("thursday_evening"), "quinta-feira à noite");
    assert.equal(cultServiceLabel("sunday_morning"), "domingo de manhã");
    assert.equal(cultServiceLabel("sunday_evening"), "domingo à noite");
    assert.equal(displayRosterTitle("Louvor · thursday_evening"), "Louvor · quinta-feira à noite");
    assert.equal(displayRosterTitle("Louvor · quinta-feira à noite"), "Louvor · quinta-feira à noite");
    assert.equal(rosterDraftTitle("Louvor", "sunday_morning"), "Louvor · domingo de manhã");
    assert.equal(displayRosterTitle("Rascunho").includes("thursday"), false);
  });
});
