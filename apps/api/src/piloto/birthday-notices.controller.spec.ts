import { BirthdayNoticesController } from "./birthday-notices.controller";
import type { AuthUser } from "../auth/types/auth-user";

describe("BirthdayNoticesController", () => {
  it("repassa audiência, execução, aviso e cuidado", async () => {
    const actor = { userId: "u", personId: "p", email: "p@example.test", grants: [] } as AuthUser;
    const notices = {
      audience: jest.fn(async () => "audiencia"),
      run: jest.fn(async () => "executado"),
      dispatchAppNotice: jest.fn(async () => "enviado"),
      latestAppReceipt: jest.fn(async () => "recibo"),
      careToday: jest.fn(async () => "cuidado"),
    };
    const controller = new BirthdayNoticesController(notices as never);
    const body = { personId: "p1", message: "Parabéns", recipientName: "Ana" };
    expect(await controller.audience(actor, "min", "grp", "mentor", "trk", "1")).toBe("audiencia");
    expect(notices.audience).toHaveBeenCalledWith(actor, {
      ministryId: "min", groupId: "grp", mentorPersonId: "mentor", trackId: "trk", exclusiveTrack: true,
    });
    expect(await controller.audience(actor)).toBe("audiencia");
    expect(notices.audience).toHaveBeenLastCalledWith(actor, {
      ministryId: undefined, groupId: undefined, mentorPersonId: undefined, trackId: undefined, exclusiveTrack: false,
    });
    expect(await controller.run(actor)).toBe("executado");
    expect(await controller.dispatch(actor, body as never)).toBe("enviado");
    expect(await controller.receipt(actor, "p1")).toBe("recibo");
    expect(await controller.receipt(actor)).toBe("recibo");
    expect(notices.latestAppReceipt).toHaveBeenLastCalledWith(actor, "");
    expect(await controller.care(actor)).toBe("cuidado");
  });
});
