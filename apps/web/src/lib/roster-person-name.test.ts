import { describe, expect, it } from "vitest";
import { publicRosterName, rosterPersonLabel } from "./roster-person-name";

describe("nome público na escala", () => {
  it("prefere o nome e substitui identificador", () => {
    expect(publicRosterName("Marina Costa")).toBe("Marina Costa");
    expect(publicRosterName("rf1iso_p_recepcao_01")).toBeNull();
    expect(rosterPersonLabel("qacomp_p_louvor", "Pessoa escalada")).toBe("Pessoa escalada");
    expect(rosterPersonLabel("Edu")).toBe("Edu");
  });
});
