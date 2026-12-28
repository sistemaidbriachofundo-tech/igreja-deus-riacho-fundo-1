import { defaultOrganizationConfig } from "./organization-config";
import { representedByModule, representedMinistries, representedModuleIdsForLeader } from "./module-representation";

const ministries = [
  { id: "artes", name: "Artes", slug: "artes", leaderPersonId: null },
  { id: "louvor", name: "Louvor", slug: "louvor", leaderPersonId: "ana" },
  { id: "midia", name: "Mídia", slug: "midia", leaderPersonId: "bruno" },
  { id: "jovens", name: "Jovens", slug: "jovens", leaderPersonId: "ana" },
];
const modules = [
  { id: "mod-midia", name: "Mídia", ministryId: "artes" },
  { id: "mod-danca", name: "Dança", ministryId: "artes" },
  { id: "mod-orquestra", name: "Orquestra", ministryId: "louvor" },
];

describe("Cadastro anterior representado por um módulo", () => {
  it("reconhece Mídia como módulo de Artes e mantém Jovens como ministério", () => {
    const config = defaultOrganizationConfig();
    expect(representedByModule(ministries[2], ministries, modules, config)).toEqual({
      moduleId: "mod-midia", moduleName: "Mídia", ministryId: "artes", ministryName: "Artes",
    });
    expect(representedByModule(ministries[3], ministries, modules, config)).toBeNull();
    expect(representedByModule(ministries[0], ministries, modules, config)).toBeNull();
    expect([...representedMinistries(ministries, modules, config).keys()]).toEqual(["midia"]);
  });

  it("respeita a decisão da administração de manter o cadastro independente", () => {
    const config = defaultOrganizationConfig();
    config.ministries.midia = { kind: "MINISTRY", pattern: "GERAL", systemFunction: null, keepIndependent: true };
    expect(representedByModule(ministries[2], ministries, modules, config)).toBeNull();
  });

  it("entrega o módulo ao líder do cadastro anterior enquanto o módulo não tem líder", () => {
    const config = defaultOrganizationConfig();
    const represented = representedMinistries(ministries, modules, config);
    expect(representedModuleIdsForLeader("bruno", "artes", ministries, modules, represented, new Set())).toEqual(["mod-midia"]);
    expect(representedModuleIdsForLeader("bruno", "artes", ministries, modules, represented, new Set(["mod-midia"]))).toEqual([]);
    expect(representedModuleIdsForLeader("ana", "artes", ministries, modules, represented, new Set())).toEqual([]);
  });
});
