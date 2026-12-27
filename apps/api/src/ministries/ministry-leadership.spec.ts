import { BadRequestException } from "@nestjs/common";
import { effectiveMinistryGrants, type LeadershipPerson } from "../auth/ministry-leadership-access";
import type { AuthUser } from "../auth/types/auth-user";
import { leadershipDb } from "./ministry-leadership.fixture";
import { syncMinistryLeadership } from "./ministry-leadership";

const scope = { organizationId: "org", churchId: "church" };
const louvor = { id: "louvor", ...scope, leaderPersonId: "new" as string | null };
const jovens = { id: "jovens", ...scope, leaderPersonId: "old" as string | null };
const grant = (ministry: typeof louvor) => ({
  ...scope, ministryId: ministry.id, role: { code: "LIDER_MINISTERIO" }, ministry,
});
const person = (overrides: Partial<LeadershipPerson> = {}): LeadershipPerson => ({
  organizationId: "org", status: "ACTIVE", ministryLeads: [], rosterModuleLeaders: [], ...overrides,
});
const actor = { userId: "admin", personId: "admin-person", email: "admin@example.test", grants: [] } as AuthUser;

describe("Acesso conforme a liderança cadastrada", () => {
  it("concede ao responsável o acesso a todos os ministérios que lidera", () => {
    const second = { ...jovens, leaderPersonId: "new" };
    const result = effectiveMinistryGrants("new", [{ ...scope, ministryId: null, role: { code: "MEMBRO" } }],
      person({ ministryLeads: [louvor, second] }));
    expect(result.filter(item => item.roleCode === "LIDER_MINISTERIO").map(item => item.ministryId))
      .toEqual(["louvor", "jovens"]);
  });

  it("retira o acesso anterior e preserva a liderança em outro ministério", () => {
    const result = effectiveMinistryGrants("old", [grant(louvor), grant(jovens)], person({ ministryLeads: [jovens] }));
    expect(result.map(item => [item.roleCode, item.ministryId])).toEqual([["LIDER_MINISTERIO", "jovens"]]);
  });

  it("mantém o antigo líder como membro quando não restam outros acessos", () => {
    expect(effectiveMinistryGrants("old", [grant(louvor)], person())).toEqual([
      { roleCode: "MEMBRO", ...scope, ministryId: null },
    ]);
  });

  it("preserva líderes de módulo e acessos antigos de ministérios sem responsável", () => {
    const modulePerson = person({ rosterModuleLeaders: [{ ministryId: "louvor", ...scope }] });
    expect(effectiveMinistryGrants("module", [grant(louvor)], modulePerson)[0])
      .toMatchObject({ roleCode: "LIDER_MINISTERIO", ministryId: "louvor" });
    const legacy = { ...louvor, leaderPersonId: null };
    expect(effectiveMinistryGrants("legacy", [grant(legacy)], person())[0])
      .toMatchObject({ roleCode: "LIDER_MINISTERIO", ministryId: "louvor" });
  });

  it("não concede liderança a convidados, pessoas inativas ou outra organização", () => {
    const guest = { ...scope, ministryId: null, role: { code: "CONVIDADO" } };
    expect(effectiveMinistryGrants("new", [guest], person({ ministryLeads: [louvor] })))
      .toEqual([{ roleCode: "CONVIDADO", ...scope, ministryId: null }]);
    expect(effectiveMinistryGrants("new", [], person({ status: "INACTIVE", ministryLeads: [louvor] }))).toEqual([]);
    expect(effectiveMinistryGrants("new", [], person({ organizationId: "other", ministryLeads: [louvor] }))).toEqual([]);
  });
});

describe("Transferência de liderança", () => {
  function setup() {
    const db = leadershipDb();
    db.grant.findMany.mockResolvedValue([
      { id: "g-old", userId: "u-old", user: { personId: "old" } },
      { id: "g-module", userId: "u-module", user: { personId: "module" } },
    ]);
    db.ministryRosterModuleLeader.findMany.mockResolvedValue([{ personId: "module" }]);
    db.user.findMany.mockResolvedValue([
      { id: "u-old", personId: "old", person: { status: "ACTIVE", organizationId: "org" }, grants: [] },
      { id: "u-new", personId: "new", person: { status: "ACTIVE", organizationId: "org" }, grants: [] },
    ]);
    return { ...db, ministry: { count: jest.fn().mockResolvedValue(0) } };
  }

  it("atualiza equipe e acessos, preservando líderes de módulo", async () => {
    const db = setup();
    await syncMinistryLeadership(db as never, actor, louvor, "old", "new");
    expect(db.grant.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["g-old"] } } });
    expect(db.ministryMembership.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ ministryId: "louvor", role: "LIDER", personId: { not: "new" } }),
      data: { role: "INTEGRANTE" },
    }));
    expect(db.ministryMembership.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ ministryId: "louvor", personId: "new", role: "LIDER", status: "ATIVO" }),
    });
    expect(db.grant.create).toHaveBeenCalledWith({
      data: { ...scope, userId: "u-old", roleId: "member-role", ministryId: null },
    });
    expect(db.authSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: { in: ["u-old", "u-new"] }, revokedAt: null },
    }));
    expect(db.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: "ministry.leadership.change" }),
    }));
  });

  it("remove a liderança sem apagar os líderes de módulo", async () => {
    const db = setup();
    await syncMinistryLeadership(db as never, actor, louvor, "old", null);
    expect(db.grant.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["g-old"] } } });
    expect(db.ministryMembership.create).not.toHaveBeenCalled();
  });

  it("recusa pessoa inativa ou de outra congregação antes de alterar dados", async () => {
    const db = setup();
    db.person.findFirst.mockResolvedValue(null);
    await expect(syncMinistryLeadership(db as never, actor, louvor, "old", "missing"))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(db.grant.deleteMany).not.toHaveBeenCalled();
  });
});
