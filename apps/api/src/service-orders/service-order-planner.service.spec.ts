import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { RF1_SERVICE_ORDER_DEFAULTS } from "./service-order-planning.domain";
import { ServiceOrderPlannerService } from "./service-order-planner.service";
import type { AuthUser } from "../auth/types/auth-user";

const pilot = { organizationId: "org", churchId: "church", organizationSlug: "org", churchSlug: "sede", churchName: "Sede" };
const pastor: AuthUser = {
  userId: "u-pastor", personId: "p-pastor", email: "pastor@example.test",
  grants: [{ roleCode: "PASTOR", organizationId: "org", churchId: "church" }],
};
const admin: AuthUser = {
  userId: "u-admin", personId: "p-admin", email: "admin@example.test",
  grants: [{ roleCode: "PLATFORM_ADMIN", organizationId: "org" }],
};
const outsider: AuthUser = {
  userId: "u-fora", personId: "p-fora", email: "fora@example.test",
  grants: [{ roleCode: "PASTOR", organizationId: "org", churchId: "outra" }],
};

function model() {
  return {
    findMany: jest.fn(async () => []),
    findFirst: jest.fn(async () => null),
    findUnique: jest.fn(async () => null),
    count: jest.fn(async () => 0),
    create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "criado", updatedAt: new Date("2026-12-01T12:00:00.000Z"), ...data })),
    upsert: jest.fn(async ({ create }: { create: Record<string, unknown> }) => ({ updatedAt: new Date("2026-12-02T12:00:00.000Z"), ...create })),
    delete: jest.fn(async () => ({})),
  };
}

describe("ServiceOrderPlannerService", () => {
  function service() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const prisma: any = {
      $executeRaw: jest.fn(async () => 1),
      serviceOrderPolicy: model(),
      churchMembership: model(),
      ministryMembership: model(),
      grant: model(),
      roster: model(),
      serviceOrder: model(),
      serviceOrderItem: model(),
      volunteerServingPreference: model(),
      volunteerImpediment: model(),
      volunteerAvailability: model(),
      rosterAvailabilityResponse: model(),
      auditLog: model(),
    };
    prisma.$transaction = jest.fn(async (run: (tx: typeof prisma) => Promise<unknown>) => run(prisma));
    const pilotService = { getPilotChurch: jest.fn(async () => pilot) };
    return { prisma, svc: new ServiceOrderPlannerService(prisma as never, pilotService as never) };
  }

  it("lê as regras padrão e recusa outra congregação ou escrita de admin", async () => {
    const { svc } = service();
    const rules = await svc.getRules(pastor);
    expect(rules.churchId).toBe("church");
    expect(rules.updatedAt).toBeNull();
    await expect(svc.getRules(outsider)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.getRules({ ...pastor, churchId: "outra" })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.saveRules(admin, RF1_SERVICE_ORDER_DEFAULTS)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("salva regras preservando a equipe e recusa revisão vencida", async () => {
    const { svc, prisma } = service();
    prisma.serviceOrderPolicy.findUnique.mockResolvedValue({
      churchId: "church", updatedAt: new Date("2026-12-01T12:00:00.000Z"),
      rules: { ...RF1_SERVICE_ORDER_DEFAULTS, teamMembers: [{ personId: "p-equipe", roles: ["welcome"] }] },
    });
    const saved = await svc.saveRules(pastor, { ...RF1_SERVICE_ORDER_DEFAULTS, minIntervalDays: 7 }, "2026-12-01T12:00:00.000Z");
    expect(saved.rules.teamMembers).toEqual([{ personId: "p-equipe", roles: ["welcome"] }]);
    expect(saved.rules.minIntervalDays).toBe(7);
    await expect(svc.saveRules(pastor, RF1_SERVICE_ORDER_DEFAULTS, "2020-01-01T00:00:00.000Z")).rejects.toBeInstanceOf(ConflictException);
  });

  it("designa e remove integrante, e exige membro ativo e função pastoral", async () => {
    const { svc, prisma } = service();
    await expect(svc.saveTeamMember(pastor, "../x", ["welcome"])).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.saveTeamMember(pastor, "p-1", ["welcome"])).rejects.toBeInstanceOf(BadRequestException);
    prisma.churchMembership.findFirst.mockResolvedValue({ ecclesiasticalRoles: [] });
    await expect(svc.saveTeamMember(pastor, "p-1", ["pastor"])).rejects.toBeInstanceOf(BadRequestException);
    prisma.grant.findFirst.mockResolvedValue({ id: "grant-pastor" });
    prisma.serviceOrderPolicy.findUnique.mockResolvedValue({
      churchId: "church", updatedAt: new Date("2026-12-01T12:00:00.000Z"),
      rules: { ...RF1_SERVICE_ORDER_DEFAULTS, teamMembers: [{ personId: "p-1", roles: ["welcome"] }, { personId: "p-2", roles: ["media"] }] },
    });
    const added = await svc.saveTeamMember(pastor, "p-1", ["pastor"], "2026-12-01T12:00:00.000Z");
    expect(added.roles).toEqual(["pastor"]);
    const removed = await svc.saveTeamMember(pastor, "p-1", []);
    expect(removed.roles).toEqual([]);
    await expect(svc.saveTeamMember(pastor, "p-1", ["welcome"], "2000-01-01T00:00:00.000Z")).rejects.toBeInstanceOf(ConflictException);
  });

  it("monta pessoas a partir da função, do acesso pastoral e dos ministérios", async () => {
    const { svc, prisma } = service();
    prisma.churchMembership.findMany.mockResolvedValue([
      { ecclesiasticalRoles: ["PASTOR"], person: { id: "p-pastor", displayName: "Pastor", isMinor: false } },
      { ecclesiasticalRoles: ["EVANGELIST"], person: { id: "p-evangelista", displayName: "Eva", isMinor: false } },
      { ecclesiasticalRoles: [], person: { id: "p-menor", displayName: "Menor", isMinor: true } },
      { ecclesiasticalRoles: [], person: { id: "p-louvor", displayName: "Louvor", isMinor: false } },
    ]);
    prisma.grant.findMany.mockResolvedValue([{ user: { personId: "p-menor" } }, { user: { personId: "p-evangelista" } }]);
    prisma.ministryMembership.findMany.mockResolvedValue([
      { personId: "p-louvor", role: "LIDER", ministry: { name: "Louvor", slug: "louvor" } },
      { personId: "p-louvor", role: "VOLUNTARIO", ministry: { name: "Atmosfera", slug: "atmosfera" } },
      { personId: "ausente", role: "LIDER", ministry: { name: "Outro", slug: "outro" } },
    ]);
    prisma.serviceOrderPolicy.findUnique.mockResolvedValue({
      updatedAt: new Date("2026-12-01T12:00:00.000Z"),
      rules: { ...RF1_SERVICE_ORDER_DEFAULTS, teamMembers: [{ personId: "p-louvor", roles: ["media"] }, { personId: "ausente", roles: ["prayer"] }] },
    });
    const listed = await svc.people(pastor);
    const louvor = listed.people.find(person => person.id === "p-louvor");
    expect(louvor?.roles).toEqual(expect.arrayContaining(["praise", "media"]));
    expect(listed.people.find(person => person.id === "p-menor")?.roles).not.toContain("pastor");
    expect(listed.qualified).toBeGreaterThan(0);
  });

  it("pré-visualiza o mês com escala, exceção e disponibilidade, e gera só o que falta", async () => {
    const { svc, prisma } = service();
    const rules = {
      ...RF1_SERVICE_ORDER_DEFAULTS,
      requireConfirmedRoster: false,
      respectAvailability: true,
      blessing: "PREACHER",
      exceptions: [{ serviceAt: "2026-12-06T13:00:00.000Z", kind: "SKIP", note: "Sem culto", title: "Pausa" }],
      teamMembers: [{ personId: "p-louvor", roles: ["praise"] }],
    };
    prisma.serviceOrderPolicy.findUnique.mockResolvedValue({ updatedAt: new Date("2026-12-01T12:00:00.000Z"), rules });
    prisma.churchMembership.findMany.mockResolvedValue([
      { ecclesiasticalRoles: ["PASTOR"], person: { id: "p-pastor", displayName: "Pastor Local", isMinor: false } },
    ]);
    prisma.ministryMembership.findMany.mockResolvedValue([
      { personId: "p-pastor", role: "LIDER", ministry: { name: "Louvor", slug: "louvor" } },
    ]);
    const serviceAt = new Date("2026-12-06T13:00:00.000Z");
    prisma.roster.findMany.mockResolvedValue([{
      id: "ros-1", serviceAt, title: "Domingo", locationName: "Templo",
      ministry: { name: "Louvor" }, module: { name: "Culto" },
      slots: [{ roleLabel: "Dirigente", sector: null, zone: null, side: null, assignments: [
        { status: "CONFIRMED", personId: "p-pastor", person: { id: "p-pastor", displayName: "Pastor Local" } },
      ] }],
    }]);
    prisma.serviceOrder.findMany.mockResolvedValue([{ id: "oc-existente", serviceAt }]);
    prisma.serviceOrderItem.findMany.mockResolvedValue([
      { orderId: "oc-antiga", responsiblePersonId: "p-pastor", title: "Oração", order: { serviceAt: new Date("2026-01-04T13:00:00.000Z") } },
      { orderId: "oc-antiga", responsiblePersonId: null, title: "Vazio", order: { serviceAt } },
    ]);
    prisma.volunteerServingPreference.findMany.mockResolvedValue([
      { personId: "p-pastor", onlyMorning: true, onlyEvening: false, onlyFirstSunday: false, onlySecondSunday: false },
    ]);
    prisma.volunteerImpediment.findMany.mockResolvedValue([
      { personId: "p-pastor", startsAt: new Date("2026-12-01T00:00:00.000Z"), endsAt: new Date("2026-12-02T00:00:00.000Z") },
    ]);
    prisma.volunteerAvailability.findMany.mockResolvedValue([
      { personId: "p-pastor", weekday: 0, startMinute: 0, endMinute: 24 * 60, active: true },
    ]);
    prisma.rosterAvailabilityResponse.findMany.mockResolvedValue([{ personId: "p-pastor", rosterIds: ["ros-1"] }]);
    const preview = await svc.previewMonth(pastor, { year: 2026, month: 12 });
    expect(preview.rows.length).toBeGreaterThan(0);
    expect(preview.summary.total).toBe(preview.rows.length);

    prisma.serviceOrder.findFirst.mockResolvedValueOnce(null);
    const generated = await svc.generateMonth(pastor, { year: 2026, month: 12, expectedPolicyUpdatedAt: "2026-12-01T12:00:00.000Z" });
    expect(generated.created + generated.skipped).toBeGreaterThan(0);
    await expect(svc.generateMonth(pastor, { year: 2026, month: 12, expectedPolicyUpdatedAt: "2000-01-01T00:00:00.000Z" })).rejects.toBeInstanceOf(ConflictException);
    prisma.serviceOrderPolicy.findUnique.mockImplementation(async () => ({ updatedAt: new Date(), rules }));
    await expect(svc.generateMonth(pastor, { year: 2026, month: 12 })).rejects.toBeInstanceOf(ConflictException);
  });
});
