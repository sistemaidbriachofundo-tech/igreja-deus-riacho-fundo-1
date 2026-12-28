import { ForbiddenException } from "@nestjs/common";
import { NotificationsService } from "../notifications/notifications.service";
import { PersonsService } from "../persons/persons.service";
import { ReportsService } from "../reports/reports.service";
import type { AuthUser } from "./types/auth-user";

const scope = { organizationId: "org", churchId: "church" };
const pilot = { getPilotChurch: async () => scope };
const actor: AuthUser = {
  userId: "u-ana", personId: "ana", email: "ana@example.test",
  grants: [
    { roleCode: "LIDER_MINISTERIO", ...scope, ministryId: "louvor" },
    { roleCode: "LIDER_MINISTERIO", ...scope, ministryId: "jovens" },
  ],
};
const ministries = [
  { id: "louvor", leaderPersonId: "ana" },
  { id: "jovens", leaderPersonId: "eva" },
];
const links = [
  { ministryId: "louvor", moduleId: "voz", ministry: { leaderPersonId: "ana" } },
  { ministryId: "jovens", moduleId: "som", ministry: { leaderPersonId: "eva" } },
];

describe("Escopo de quem lidera um ministério e um módulo de outro", () => {
  it("mostra avisos de todo o ministério liderado e somente do módulo autorizado", async () => {
    const now = new Date("2026-12-27T12:00:00Z");
    const decline = (id: string, ministryId: string, moduleId: string | null) => ({
      id, declinedAt: now,
      slot: {
        id: `slot-${id}`, roleLabel: "Função", assignments: [],
        roster: {
          id: `roster-${id}`, ministryId, title: "Culto", status: "PUBLISHED",
          serviceAt: new Date("2027-01-03T12:00:00Z"),
          module: moduleId ? { id: moduleId, name: moduleId } : null,
        },
      },
    });
    const db = {
      ministry: { findMany: jest.fn().mockResolvedValue(ministries) },
      ministryRosterModuleLeader: { findMany: jest.fn().mockResolvedValue(links) },
      rosterAssignment: { findMany: jest.fn().mockResolvedValue([
        decline("1", "louvor", null),
        decline("2", "louvor", "instrumentos"),
        decline("3", "jovens", "som"),
        decline("4", "jovens", "outro"),
        decline("5", "jovens", null),
      ]) },
    };
    const service = new NotificationsService(db as never, pilot as never, {} as never, {} as never);
    const notices = await (service as unknown as {
      declines: (user: AuthUser, scope: unknown, since: Date, now: Date) => Promise<Array<{ id: string }>>;
    }).declines(actor, scope, new Date(0), now);
    expect(notices.map(item => item.id)).toEqual(["decline:1", "decline:2", "decline:3"]);
  });

  it("limita o relatório financeiro ao ministério liderado integralmente", async () => {
    const db = {
      ministry: { findMany: jest.fn().mockResolvedValue([]) },
      ministryRosterModuleLeader: { findMany: jest.fn().mockResolvedValue(links) },
      costCenter: { findMany: jest.fn().mockResolvedValue([]) },
      ledgerEntry: { findMany: jest.fn().mockResolvedValue([]) },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new ReportsService(db as never, pilot as never);
    await service.ministryCost(actor);
    expect(db.ministry.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: { in: ["louvor"] } }),
    }));
    await expect(service.ministryCost(actor, { ministryId: "jovens" })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.ministryCost({ ...actor, grants: [actor.grants[1]] })).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe("Acessos exibidos na ficha da pessoa", () => {
  const secretary: AuthUser = {
    userId: "sec", personId: "sec", email: "sec@example.test",
    grants: [{ roleCode: "SECRETARIA", ...scope }],
  };
  const louvor = { id: "louvor", ...scope, leaderPersonId: "ana" };
  const old = { id: "jovens", ...scope, leaderPersonId: "eva" };
  const oldGrant = {
    ...scope, ministryId: "jovens", ministry: old,
    role: { code: "LIDER_MINISTERIO", name: "Líder de ministério" },
  };

  async function access(grants: unknown[], includePerson = true, leads: unknown[] = []) {
    const db = { person: { findFirst: jest.fn().mockResolvedValue({
      id: "ana", displayName: "Ana", status: "ACTIVE", kind: "MEMBER",
      dependents: [], memberships: [], admissions: [], ministryLeads: [],
      user: {
        status: "ACTIVE", grants,
        person: includePerson ? { organizationId: "org", status: "ACTIVE", ministryLeads: leads, rosterModuleLeaders: [] } : undefined,
      },
    }) } };
    const result = await new PersonsService(db as never, pilot as never).getDossier(secretary, "ana");
    return result.access;
  }

  it("exibe a liderança atual da congregação", async () => {
    expect(await access([], true, [
      louvor,
      { id: "externo", organizationId: "org", churchId: "outra", leaderPersonId: "ana" },
    ])).toEqual({ status: "ACTIVE", roles: ["Líder de ministério"] });
    expect(await access([{ ...oldGrant, ministryId: "louvor", ministry: louvor }], true, [louvor]))
      .toEqual({ status: "ACTIVE", roles: ["Líder de ministério"] });
  });

  it("exibe o antigo líder como membro e mantém registros sem dados adicionais", async () => {
    expect(await access([oldGrant])).toEqual({ status: "ACTIVE", roles: ["Membro"] });
    expect(await access([oldGrant], false)).toEqual({ status: "ACTIVE", roles: ["Líder de ministério"] });
  });
});
