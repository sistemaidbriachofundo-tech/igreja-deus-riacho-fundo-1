import { describe, expect, it } from "vitest";
import { LOUVOR_STARTER_POSITIONS } from "./RosterModuleRulesEditor";

describe("modelo editável de escala automática do Louvor", () => {
  it("disponibiliza cada função do culto sem atribuir pessoas e sem gerar escala", () => {
    expect(LOUVOR_STARTER_POSITIONS.map(item => item.qualification)).toEqual([
      "ministro", "bateria", "guitarra", "baixo", "teclado", "violao", "back_vocal",
    ]);
    expect(LOUVOR_STARTER_POSITIONS.every(item => item.count === 1 && item.couple === false)).toBe(true);
  });
});
