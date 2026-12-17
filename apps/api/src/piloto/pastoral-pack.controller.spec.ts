import { PastoralPackController } from "./pastoral-pack.controller";
import type { AuthUser } from "../auth/types/auth-user";

describe("PastoralPackController", () => {
  it("repassa painel, oração, dossiê e cor da credencial", async () => {
    const actor = { userId: "u", personId: "p", email: "p@example.test", grants: [] } as AuthUser;
    const pack = {
      dashboard: jest.fn(async () => "painel"),
      searchPeople: jest.fn(async () => "pessoas"),
      createPrayer: jest.fn(async () => "criada"),
      listPrayers: jest.fn(async () => "lista"),
      bells: jest.fn(async () => "sinos"),
      readBell: jest.fn(async () => "lido"),
      closePrayer: jest.fn(async () => "fechada"),
      readPrayer: jest.fn(async () => "oracao"),
      associations: jest.fn(async () => "vinculos"),
      saveDossierFile: jest.fn(async () => "arquivo"),
      credentialColor: jest.fn(async () => "cor"),
    };
    const controller = new PastoralPackController(pack as never);
    const prayer = { body: "Pedido" };
    const file = { fileName: "doc.pdf", contentType: "application/pdf", contentBase64: "AAAAAAAA" };
    expect(await controller.dashboard(actor)).toBe("painel");
    expect(await controller.people(actor, "ana")).toBe("pessoas");
    expect(await controller.people(actor)).toBe("pessoas");
    expect(pack.searchPeople).toHaveBeenLastCalledWith(actor, "");
    expect(await controller.createPrayer(actor, prayer as never)).toBe("criada");
    expect(await controller.listPrayers(actor)).toBe("lista");
    expect(await controller.bells(actor)).toBe("sinos");
    expect(await controller.readBell(actor, "bell")).toBe("lido");
    expect(await controller.close(actor, "req")).toBe("fechada");
    expect(await controller.readPrayer(actor, "req")).toBe("oracao");
    expect(await controller.associations(actor, "p1")).toBe("vinculos");
    expect(await controller.dossier(actor, "p1", file as never)).toBe("arquivo");
    expect(await controller.color(actor, "mem")).toBe("cor");
  });
});