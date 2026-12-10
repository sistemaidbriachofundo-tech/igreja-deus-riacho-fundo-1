import { SystemSettingsController } from "./system-settings.controller";
import type { AuthUser } from "../auth/types/auth-user";

describe("SystemSettingsController", () => {
  const actor = { userId: "u", personId: "p", email: "p@example.test", grants: [] } as AuthUser;

  it("repassa catálogo, vigência, histórico e publicação", async () => {
    const settings = {
      catalog: jest.fn(async () => "catalogo"),
      pastors: jest.fn(async () => "pastores"),
      effective: jest.fn(async () => "vigente"),
      history: jest.fn(async () => "historico"),
      draft: jest.fn(async () => "rascunho"),
      editDraft: jest.fn(async () => "editado"),
      review: jest.fn(async () => "revisado"),
      publish: jest.fn(async () => "publicado"),
    };
    const controller = new SystemSettingsController(settings as never);
    const at = "2026-12-09T12:00:00.000Z";
    expect(await controller.catalog(actor)).toBe("catalogo");
    expect(await controller.pastors(actor)).toBe("pastores");
    expect(await controller.effective(actor, "chave", "CHURCH", "sede", at)).toBe("vigente");
    expect(settings.effective).toHaveBeenCalledWith(actor, "chave", "CHURCH", "sede", new Date(at));
    expect(await controller.effective(actor)).toBe("vigente");
    expect(await controller.history(actor, "chave")).toBe("historico");
    const draft = { key: "chave", value: 1 };
    expect(await controller.draft(actor, draft as never)).toBe("rascunho");
    expect(await controller.editDraft(actor, "rev", { value: 2, expectedUpdatedAt: at } as never)).toBe("editado");
    expect(settings.editDraft).toHaveBeenCalledWith(actor, "rev", 2, at);
    expect(await controller.review(actor, "rev", { expectedUpdatedAt: at } as never)).toBe("revisado");
    const publish = { effectiveFrom: at, replaceRevisionId: "antiga" };
    expect(await controller.publish(actor, "rev", publish as never)).toBe("publicado");
    expect(settings.publish).toHaveBeenCalledWith(actor, "rev", publish);
  });
});
