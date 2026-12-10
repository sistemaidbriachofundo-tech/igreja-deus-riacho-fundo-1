import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { PastoralPackService } from "./pastoral-pack.service";
import type { AuthUser } from "../auth/types/auth-user";

const pilot = { organizationId: "org", churchId: "church", organizationSlug: "org", churchSlug: "sede", churchName: "Sede" };
const pastor: AuthUser = {
  userId: "u-pastor", personId: "p-pastor", email: "pastor@example.test",
  grants: [{ roleCode: "PASTOR", organizationId: "org", churchId: "church" }],
};
const member: AuthUser = {
  userId: "u-membro", personId: "p-membro", email: "membro@example.test",
  grants: [{ roleCode: "MEMBRO", organizationId: "org", churchId: "church" }],
};
const leader: AuthUser = {
  userId: "u-lider", personId: "p-lider", email: "lider@example.test",
  grants: [{ id: "grant-lider", roleCode: "LIDER_MINISTERIO", organizationId: "org", churchId: "church", ministryId: "min" } as never],
};

describe("PastoralPackService", () => {
  function service() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const prisma: any = {
      churchMembership: { count: jest.fn(async () => 12), findFirst: jest.fn(async () => ({ status: "ACTIVE", ecclesiasticalRoles: ["PASTOR"], personId: "p-pastor" })) },
      admissionProtocol: { count: jest.fn(async () => 2) },
      prayerRequest: {
        count: jest.fn(async () => 1),
        findMany: jest.fn(async () => [{ id: "req-1", status: "OPEN", createdAt: new Date("2026-12-09T12:00:00.000Z"), responsibleUserId: "u-pastor", substituteUserId: null }]),
        findFirst: jest.fn(async () => ({ id: "req-1", status: "OPEN", body: "Pedido", createdAt: new Date("2026-12-09T12:00:00.000Z"), responsibleUserId: "u-pastor", substituteUserId: "u-sub" })),
        update: jest.fn(async () => ({})),
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "req-novo", status: "OPEN", ...data })),
      },
      person: {
        findMany: jest.fn(async () => [{ birthDate: new Date("1990-12-09T12:00:00.000Z") }, { birthDate: new Date("1990-01-01T12:00:00.000Z") }]),
        findFirst: jest.fn(async () => ({ id: "p-pessoa" })),
      },
      serviceOrder: { count: jest.fn(async () => 3) },
      user: {
        findMany: jest.fn(async () => [{ id: "u-pastor" }, { id: "u-sub" }]),
        findFirst: jest.fn(async ({ where }: { where: { id: string } }) => ({ id: where.id })),
      },
      prayerBell: {
        createMany: jest.fn(async () => ({})),
        findMany: jest.fn(async () => [{ id: "bell-1", createdAt: new Date("2026-12-09T12:00:00.000Z"), readAt: null }]),
        findFirst: jest.fn(async () => ({ id: "bell-1", readAt: null })),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      auditLog: { create: jest.fn(async () => ({})) },
      discipleshipEnrollment: { findMany: jest.fn(async () => [{ trackId: "trk-1", mentorPersonId: "p-mentor", track: { name: "Trilha" } }]) },
      smallGroupMember: { findMany: jest.fn(async () => [{ role: "MEMBRO", groupId: "grp-1", group: { name: "Grupo" } }]) },
      accessScopeBinding: { findMany: jest.fn(async () => []) },
      personDossierFile: { create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "file-1", ...data })) },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      $transaction: jest.fn(async (run: (tx: any) => Promise<unknown>) => run(prisma)),
    };
    const settings = { pastoralRouting: jest.fn(async () => ({ titular: "u-pastor", substitute: "u-sub" })) };
    const storage = { put: jest.fn(async () => undefined) };
    const pilotService = { getPilotChurch: jest.fn(async () => pilot) };
    return { prisma, settings, storage, svc: new PastoralPackService(prisma, pilotService as never, storage as never, settings as never) };
  }

  it("resume a congregação e conta o aniversário do dia civil", async () => {
    const { svc } = service();
    const board = await svc.dashboard(pastor, new Date("2026-12-09T15:00:00.000Z"));
    expect(board.members).toBe(12);
    expect(board.birthdaysToday).toBe(1);
    expect(board.upcomingServices).toBe(3);
  });

  it("abre, lista, lê e conclui pedido de oração", async () => {
    const { svc, prisma } = service();
    const created = await svc.createPrayer(pastor, { body: "  Pedido da congregação  ", responsibleUserId: "u-pastor", substituteUserId: "u-sub" });
    expect(created.notified).toBe(2);
    await expect(svc.createPrayer(member, { body: "x" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.createPrayer(member, { body: "Pedido", responsibleUserId: "u-pastor" })).rejects.toBeInstanceOf(ForbiddenException);
    prisma.user.findMany.mockResolvedValueOnce([]);
    prisma.settings = undefined;
    await expect(svc.createPrayer(member, { body: "Pedido do membro" })).rejects.toBeInstanceOf(BadRequestException);
    const listed = await svc.listPrayers(pastor);
    expect(listed.requests[0].canReadText).toBe(true);
    expect((await svc.readPrayer(pastor, "req-1")).body).toBe("Pedido");
    prisma.prayerRequest.findFirst.mockResolvedValueOnce({ id: "req-1", status: "OPEN", body: "Pedido", createdAt: new Date(), responsibleUserId: "outro", substituteUserId: null });
    await expect(svc.readPrayer(pastor, "req-1")).rejects.toBeInstanceOf(ForbiddenException);
    prisma.prayerRequest.findFirst.mockResolvedValueOnce(null);
    await expect(svc.readPrayer(pastor, "ausente")).rejects.toBeInstanceOf(NotFoundException);
    expect(await svc.closePrayer(pastor, "req-1")).toEqual({ id: "req-1", status: "CLOSED" });
    prisma.prayerRequest.findFirst.mockResolvedValueOnce({ id: "req-1", status: "CLOSED", responsibleUserId: "u-pastor", substituteUserId: null });
    expect(await svc.closePrayer(pastor, "req-1")).toMatchObject({ status: "CLOSED" });
    prisma.prayerRequest.findFirst.mockResolvedValueOnce({ id: "req-1", status: "OPEN", responsibleUserId: "outro", substituteUserId: null });
    await expect(svc.closePrayer(pastor, "req-1")).rejects.toBeInstanceOf(ForbiddenException);
    prisma.prayerRequest.findFirst.mockResolvedValueOnce(null);
    await expect(svc.closePrayer(pastor, "ausente")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("busca pessoas, marca o sino e monta associações", async () => {
    const { svc, prisma } = service();
    expect((await svc.searchPeople(pastor, " Ana ")).people).toHaveLength(2);
    expect((await svc.searchPeople(pastor, "")).churchId).toBe("church");
    const bells = await svc.bells(pastor);
    expect(bells.notices[0].readAt).toBeNull();
    expect(await svc.readBell(pastor, "bell-1")).toEqual({ id: "bell-1", read: true });
    prisma.prayerBell.findFirst.mockResolvedValueOnce({ id: "bell-1", readAt: new Date("2026-12-09T12:00:00.000Z") });
    expect(await svc.readBell(pastor, "bell-1")).toEqual({ id: "bell-1", read: true });
    prisma.prayerBell.findFirst.mockResolvedValueOnce(null);
    await expect(svc.readBell(pastor, "ausente")).rejects.toBeInstanceOf(NotFoundException);
    const links = await svc.associations(pastor, "p-pessoa");
    expect(links.exclusiveTrack).toBe(true);
    prisma.person.findFirst.mockResolvedValueOnce(null);
    await expect(svc.associations(pastor, "ausente")).rejects.toBeInstanceOf(NotFoundException);
    prisma.accessScopeBinding.findMany.mockResolvedValue([{ kind: "GROUP", scopeId: "outro" }]);
    await expect(svc.associations(leader, "p-pessoa")).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("guarda um docx válido e recusa arquivo que não é documento", async () => {
    const { svc, storage } = service();
    const docx = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]).toString("base64");
    const saved = await svc.saveDossierFile(pastor, "p-pessoa", {
      fileName: " ficha.docx ",
      contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      contentBase64: docx,
    });
    expect(saved.byteSize).toBe(8);
    expect(storage.put).toHaveBeenCalled();
    await expect(svc.saveDossierFile(pastor, "p-pessoa", { fileName: "x", contentType: "text/plain", contentBase64: docx })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("devolve a cor da carteira só para a pessoa ou para a secretaria", async () => {
    const { svc, prisma } = service();
    expect(await svc.credentialColor(pastor, "mem-1")).toBeTruthy();
    prisma.churchMembership.findFirst.mockResolvedValueOnce({ status: "ACTIVE", ecclesiasticalRoles: [], personId: "p-membro" });
    expect(await svc.credentialColor(member, "mem-1")).toBeTruthy();
    prisma.churchMembership.findFirst.mockResolvedValueOnce({ status: "ACTIVE", ecclesiasticalRoles: [], personId: "p-outra" });
    await expect(svc.credentialColor(member, "mem-1")).rejects.toBeInstanceOf(ForbiddenException);
    prisma.churchMembership.findFirst.mockResolvedValueOnce(null);
    await expect(svc.credentialColor(pastor, "ausente")).rejects.toBeInstanceOf(NotFoundException);
  });
});
