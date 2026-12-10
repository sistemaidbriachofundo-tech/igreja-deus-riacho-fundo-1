import { WorshipController } from "./worship.controller";
import type { AuthUser } from "../auth/types/auth-user";

describe("WorshipController", () => {
  const actor = { userId: "u", personId: "p", email: "p@example.test", grants: [] } as AuthUser;
  const worship = {
    saveVocalProfile: jest.fn(async () => "vocal"),
    vocalProfile: jest.fn(async () => "perfil"),
    exportRoster: jest.fn(async () => "export"),
    createRepertoire: jest.fn(async () => "criado"),
    repertoireForRoster: jest.fn(async () => "escala"),
    repertoireForAssignment: jest.fn(async () => "vaga"),
    updateDraft: jest.fn(async () => "rascunho"),
    authorize: jest.fn(async () => "autorizado"),
    schedule: jest.fn(async () => "agenda"),
  };
  const controller = new WorshipController(worship as never);

  it("encaminha cada rota ao serviço sem alterar o corpo", async () => {
    const body = { classification: "SOPRANO", functions: ["Vocal"] };
    const items = { items: [{ title: "Canto", musicalKey: "G" }] };
    const repertoire = { rosterId: "ros", serviceAt: "2026-12-13T13:00:00.000Z", idempotencyKey: "idem-12345678", items: items.items };
    expect(await controller.vocal(actor, "p1", body as never)).toBe("vocal");
    expect(await controller.readVocal(actor, "p1")).toBe("perfil");
    expect(await controller.exportRoster(actor, "ros")).toBe("export");
    expect(await controller.create(actor, repertoire as never)).toBe("criado");
    expect(await controller.rosterRepertoire(actor, "ros")).toBe("escala");
    expect(await controller.assignmentRepertoire(actor, "asg")).toBe("vaga");
    expect(await controller.update(actor, "rep", items as never)).toBe("rascunho");
    expect(await controller.authorize(actor, "rep")).toBe("autorizado");
    expect(await controller.schedule(actor, "rep", { scheduledAt: null })).toBe("agenda");
    expect(worship.saveVocalProfile).toHaveBeenCalledWith(actor, "p1", body);
    expect(worship.schedule).toHaveBeenCalledWith(actor, "rep", { scheduledAt: null });
  });
});
