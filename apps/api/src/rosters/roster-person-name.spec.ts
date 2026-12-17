import { publicRosterName } from "./roster-person-name";

describe("nome público da escala", () => {
  it("mantém o nome e esconde identificador sintético", () => {
    expect(publicRosterName("Ana Carvalho")).toBe("Ana Carvalho");
    expect(publicRosterName("Edu")).toBe("Edu");
    expect(publicRosterName("rf1iso_p_recepcao_01")).toBeNull();
    expect(publicRosterName("qacomp_p_louvor")).toBeNull();
    expect(publicRosterName("p-ana")).toBeNull();
    expect(publicRosterName("  ")).toBeNull();
  });
});
