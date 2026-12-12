import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { WorshipService } from "./worship.service";
import type { AuthUser } from "../auth/types/auth-user";

const pilot = { organizationId: "org", churchId: "church", organizationSlug: "org", churchSlug: "sede", churchName: "Sede" };
const leader: AuthUser = {
  userId: "u-lider", personId: "p-ministro", email: "lider@example.test",
  grants: [{ roleCode: "LIDER_MINISTERIO", organizationId: "org", churchId: "church", ministryId: "min-louvor" }],
};
const member: AuthUser = {
  userId: "u-membro", personId: "p-membro", email: "membro@example.test",
  grants: [{ roleCode: "MEMBRO", organizationId: "org", churchId: "church" }],
};
const pastor: AuthUser = {
  userId: "u-pastor", personId: "p-pastor", email: "pastor@example.test",
  grants: [{ roleCode: "PASTOR", organizationId: "org", churchId: "church" }],
};

function roster(status = "PUBLISHED", role = "Ministro de louvor", personId = "p-ministro") {
  return {
    ministryId: "min-louvor", serviceAt: new Date("2026-12-13T13:00:00.000Z"), status,
    slots: [{ roleLabel: role, assignments: [{ personId, person: { displayName: "Pessoa Louvor" } }] }],
  };
}

function repertoire(status = "DRAFT", extra: Record<string, unknown> = {}) {
  return {
    id: "rep-1", churchId: "church", rosterId: "ros-1", createdByUserId: "u-lider", status,
    serviceAt: new Date("2026-12-13T13:00:00.000Z"), idempotencyKey: "idem-12345678",
    scheduledAt: null, items: [{ sortOrder: 1, title: "Canto", musicalKey: "G", materials: null }],
    ...extra,
  };
}

describe("WorshipService", () => {
  function service(overrides: Record<string, unknown> = {}) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- mock parcial do Prisma
    const prisma: any = {
      person: { findFirst: jest.fn(async () => ({ id: "p-voz" })) },
      personVocalProfile: {
        upsert: jest.fn(async ({ create }: { create: Record<string, unknown> }) => create),
        findFirst: jest.fn(async () => ({ personId: "p-voz", classification: "SOPRANO", functions: ["Vocal"] })),
        findMany: jest.fn(async () => [{ personId: "p-ministro", classification: "TENOR", functions: ["Tenor"] }]),
      },
      roster: { findFirst: jest.fn(async () => roster()) },
      rosterAssignment: {
        findFirst: jest.fn(async () => ({ slot: { rosterId: "ros-1" } })),
        findMany: jest.fn(async () => [{ personId: "p-membro" }]),
      },
      worshipRepertoire: {
        findUnique: jest.fn(async () => null),
        findFirst: jest.fn(async () => repertoire()),
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...repertoire(), ...data, items: data.items && typeof data.items === "object" && "create" in (data.items as object) ? (data.items as { create: unknown[] }).create : [] })),
        update: jest.fn(async () => repertoire("AUTHORIZED")),
      },
      worshipRepertoireNotice: {
        count: jest.fn(async () => 2),
        createMany: jest.fn(async () => ({ count: 1 })),
      },
      ...overrides,
    };
    const pilotService = { getPilotChurch: jest.fn(async () => pilot) };
    return { prisma, svc: new WorshipService(prisma as never, pilotService as never) };
  }

  const song = { title: " Canto ", musicalKey: " G ", materials: " cifra " };

  it("grava e lê o perfil vocal, e recusa classificação, função vazia e pessoa de outra igreja", async () => {
    const { svc, prisma } = service();
    await expect(svc.saveVocalProfile(leader, "p-voz", { classification: "OUTRO", functions: ["Vocal"] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.saveVocalProfile(leader, "p-voz", { classification: "SOPRANO", functions: [" ", ""] })).rejects.toBeInstanceOf(BadRequestException);
    prisma.person.findFirst.mockResolvedValueOnce(null);
    await expect(svc.saveVocalProfile(leader, "ausente", { classification: "SOPRANO", functions: ["Vocal"] })).rejects.toBeInstanceOf(NotFoundException);
    const saved = await svc.saveVocalProfile(leader, "p-voz", { classification: "SOPRANO", functions: [" Vocal ", "Vocal"] });
    expect(saved.functions).toEqual(["Vocal"]);
    expect(await svc.vocalProfile(leader, "p-voz")).toMatchObject({ classification: "SOPRANO" });
    prisma.personVocalProfile.findFirst.mockResolvedValueOnce(null);
    await expect(svc.vocalProfile(leader, "ausente")).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.saveVocalProfile(member, "p-voz", { classification: "SOPRANO", functions: ["Vocal"] })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("exporta a escala com classificação e lista vazia quando não há perfil", async () => {
    const { svc, prisma } = service();
    const exported = await svc.exportRoster(leader, "ros-1");
    expect(exported.slots[0].people[0]).toMatchObject({ classification: "TENOR", functions: ["Tenor"] });
    prisma.personVocalProfile.findMany.mockResolvedValueOnce([]);
    const plain = await svc.exportRoster(pastor, "ros-1");
    expect(plain.slots[0].people[0].classification).toBeNull();
    prisma.roster.findFirst.mockResolvedValueOnce(null);
    await expect(svc.exportRoster(leader, "ausente")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("cria, reaproveita e recusa repertório conforme a escala e a chave", async () => {
    const { svc, prisma } = service();
    const created = await svc.createRepertoire(leader, { rosterId: "ros-1", serviceAt: "2026-12-13T13:00:00.000Z", idempotencyKey: "idem-12345678", items: [song] });
    expect(created.status).toBe("DRAFT");
    expect(created.items[0]).toMatchObject({ title: "Canto", musicalKey: "G", materials: "cifra" });
    prisma.worshipRepertoire.findUnique.mockResolvedValueOnce(repertoire());
    expect((await svc.createRepertoire(leader, { rosterId: "ros-1", serviceAt: "x", idempotencyKey: "idem-12345678", items: [song] })).id).toBe("rep-1");
    prisma.worshipRepertoire.findUnique.mockResolvedValueOnce(repertoire("DRAFT", { churchId: "outra" }));
    await expect(svc.createRepertoire(leader, { rosterId: "ros-1", serviceAt: "x", idempotencyKey: "idem-12345678", items: [song] })).rejects.toBeInstanceOf(ConflictException);
    await expect(svc.createRepertoire(leader, { rosterId: null, serviceAt: "x", idempotencyKey: "idem-12345678", items: [song] })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.createRepertoire(leader, { rosterId: "ros-1", serviceAt: "x", idempotencyKey: "x".repeat(81), items: [song] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.createRepertoire(leader, { rosterId: "ros-1", serviceAt: "x", idempotencyKey: "idem-12345678", items: [{ title: " ", musicalKey: "G" }] })).rejects.toBeInstanceOf(BadRequestException);
    prisma.roster.findFirst.mockResolvedValueOnce(roster("DRAFT"));
    await expect(svc.createRepertoire(leader, { rosterId: "ros-1", serviceAt: "x", idempotencyKey: "idem-12345678", items: [song] })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("edita só o rascunho de quem está escalado como ministro", async () => {
    const { svc, prisma } = service();
    const updated = await svc.updateDraft(leader, "rep-1", { items: [song] });
    expect(updated.id).toBe("rep-1");
    prisma.worshipRepertoire.findFirst.mockResolvedValueOnce(repertoire("AUTHORIZED"));
    await expect(svc.updateDraft(leader, "rep-1", { items: [song] })).rejects.toBeInstanceOf(ConflictException);
    prisma.worshipRepertoire.findFirst.mockResolvedValueOnce(null);
    await expect(svc.updateDraft(leader, "ausente", { items: [song] })).rejects.toBeInstanceOf(NotFoundException);
    prisma.roster.findFirst.mockResolvedValueOnce(roster("PUBLISHED", "Violão"));
    await expect(svc.updateDraft(leader, "rep-1", { items: [song] })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.updateDraft(leader, "rep-1", { items: [] })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("mostra o repertório à equipe publicada e esconde o rascunho de quem não edita", async () => {
    const { svc, prisma } = service();
    prisma.roster.findFirst.mockResolvedValue({
      ...roster(),
      slots: [
        { roleLabel: "Ministro de louvor", assignments: [{ personId: "p-ministro", person: { displayName: "Ministro" } }] },
        { roleLabel: "Vocal", assignments: [{ personId: "p-membro", person: { displayName: "Membro" } }] },
      ],
    });
    prisma.worshipRepertoire.findFirst.mockResolvedValue(repertoire("SCHEDULED", { scheduledAt: new Date("2020-01-01T00:00:00.000Z") }));
    const visible = await svc.repertoireForRoster(member, "ros-1");
    expect(visible.canEdit).toBe(false);
    expect(visible.items).toHaveLength(1);
    prisma.worshipRepertoire.findFirst.mockResolvedValue(repertoire("DRAFT"));
    const hidden = await svc.repertoireForRoster(member, "ros-1");
    expect(hidden.items).toEqual([]);
    expect(hidden.status).toBeNull();
    const staff = await svc.repertoireForRoster(pastor, "ros-1");
    expect(staff.canEdit).toBe(false);
    expect(staff.status).toBeNull();
    const editor = await svc.repertoireForRoster(leader, "ros-1");
    expect(editor.canEdit).toBe(true);
    expect(editor.status).toBe("DRAFT");
    prisma.rosterAssignment.findFirst.mockResolvedValueOnce(null);
    await expect(svc.repertoireForAssignment(member, "ausente")).rejects.toBeInstanceOf(NotFoundException);
    prisma.worshipRepertoire.findFirst.mockResolvedValue(null);
    const empty = await svc.repertoireForAssignment(member, "asg-1");
    expect(empty.id).toBeNull();
    prisma.roster.findFirst.mockResolvedValueOnce(null);
    await expect(svc.repertoireForRoster(leader, "ausente")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("autoriza e agenda, inclusive a repetição e as recusas", async () => {
    const { svc, prisma } = service();
    prisma.worshipRepertoire.findFirst.mockResolvedValueOnce(repertoire("DRAFT"));
    expect((await svc.authorize(leader, "rep-1")).status).toBe("AUTHORIZED");
    prisma.worshipRepertoire.findFirst.mockResolvedValueOnce(repertoire("SCHEDULED"));
    expect((await svc.authorize(leader, "rep-1")).status).toBe("SCHEDULED");
    prisma.worshipRepertoire.findFirst.mockResolvedValueOnce(repertoire("DRAFT", { rosterId: null }));
    await expect(svc.authorize(leader, "rep-1")).rejects.toBeInstanceOf(ConflictException);
    prisma.worshipRepertoire.update.mockResolvedValueOnce(repertoire("SCHEDULED", { scheduledAt: new Date("2026-12-13T12:00:00.000Z") }));
    prisma.worshipRepertoire.findFirst.mockResolvedValueOnce(repertoire("AUTHORIZED"));
    const scheduled = await svc.schedule(leader, "rep-1", { scheduledAt: "2026-12-13T12:00:00.000Z" });
    expect(scheduled).toMatchObject({ notices: 1, replay: false });
    prisma.worshipRepertoire.findFirst.mockResolvedValueOnce(repertoire("SCHEDULED"));
    expect(await svc.schedule(leader, "rep-1", {})).toMatchObject({ replay: true, notices: 2 });
    prisma.worshipRepertoire.findFirst.mockResolvedValueOnce(repertoire("DRAFT"));
    await expect(svc.schedule(leader, "rep-1", { scheduledAt: "nao-e-data" })).rejects.toBeInstanceOf(BadRequestException);
    prisma.worshipRepertoire.findFirst.mockResolvedValueOnce(repertoire("DRAFT"));
    await expect(svc.schedule(leader, "rep-1", {})).rejects.toBeInstanceOf(ConflictException);
    prisma.worshipRepertoire.findFirst.mockResolvedValueOnce(repertoire("AUTHORIZED", { rosterId: null }));
    await expect(svc.schedule(leader, "rep-1", {})).rejects.toBeInstanceOf(ForbiddenException);
    prisma.rosterAssignment.findMany.mockResolvedValueOnce([]);
    prisma.worshipRepertoire.findFirst.mockResolvedValueOnce(repertoire("AUTHORIZED"));
    await expect(svc.schedule(leader, "rep-1", {})).rejects.toBeInstanceOf(ConflictException);
    prisma.roster.findFirst.mockResolvedValueOnce(roster("DRAFT"));
    await expect(svc.schedule(leader, "rep-1", {})).rejects.toBeInstanceOf(ForbiddenException);
  });
});
