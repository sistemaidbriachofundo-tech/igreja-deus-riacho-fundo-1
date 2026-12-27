import { ConflictException } from "@nestjs/common";
import type { AuthUser } from "../../auth/types/auth-user";
import { leadershipDb } from "../ministry-leadership.fixture";
import { MinistryMembershipGateService } from "./ministry-membership-gate.service";

const scope = { organizationId: "org", churchId: "church" };
const admin: AuthUser = {
  userId: "admin", personId: "admin-person", email: "admin@example.test",
  grants: [{ roleCode: "PLATFORM_ADMIN", ...scope }],
};

function setup(personId = "carla", role = "INTEGRANTE") {
  const base = leadershipDb();
  const ministry = { id: "louvor", ...scope, slug: "louvor", leaderPersonId: "ana" };
  const membership = { id: "mem", personId, role, status: "ATIVO", endedAt: null };
  const db = {
    ...base,
    ministry: { findFirst: jest.fn().mockResolvedValue(ministry), count: jest.fn().mockResolvedValue(0) },
    ministryMembership: { ...base.ministryMembership, findFirst: jest.fn().mockResolvedValue(membership) },
    user: { ...base.user, findUnique: jest.fn().mockResolvedValue({ id: "u-carla", grants: [] }) },
    $transaction: jest.fn(),
  };
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  db.ministryMembership.updateMany.mockResolvedValue({ count: 1 });
  const repository = {
    probe: jest.fn().mockResolvedValue("ready"),
    findById: jest.fn().mockResolvedValue(membership),
  };
  const service = new MinistryMembershipGateService(db as never, { getPilotChurch: async () => scope } as never, repository as never);
  const team = {
    admit: jest.fn().mockResolvedValue({ outcome: "created", member: membership, auditId: "audit" }),
    end: jest.fn().mockResolvedValue({ outcome: "ended", member: membership, auditId: "audit" }),
  };
  Object.assign(service, { team });
  return { db, ministry, membership, repository, service, team };
}

describe("Vínculos da equipe e liderança cadastrada", () => {
  it("admite como líder somente o responsável cadastrado", async () => {
    const { service, team } = setup();
    await expect(service.admit(admin, "louvor", "carla", "LIDER")).rejects.toBeInstanceOf(ConflictException);
    expect(team.admit).not.toHaveBeenCalled();
    await expect(service.admit(admin, "louvor", " ana ", "LIDER")).resolves.toMatchObject({ blocked: false });
  });

  it("exige a seção de liderança para promover ou retirar o responsável", async () => {
    const member = setup();
    await expect(member.service.updateMembershipRole(admin, "louvor", "mem", "LIDER")).rejects.toBeInstanceOf(ConflictException);
    const leader = setup("ana", "LIDER");
    await expect(leader.service.updateMembershipRole(admin, "louvor", "mem", "INTEGRANTE")).rejects.toBeInstanceOf(ConflictException);
    expect(leader.db.ministryMembership.updateMany).not.toHaveBeenCalled();

    await expect(leader.service.updateMembershipRole(admin, "louvor", "mem", "LIDER"))
      .resolves.toEqual({ memberId: "mem", role: "LIDER", changed: false });
    const align = setup("ana", "INTEGRANTE");
    await expect(align.service.updateMembershipRole(admin, "louvor", "mem", "LIDER"))
      .resolves.toMatchObject({ changed: true, role: "LIDER" });
    const stale = setup("carla", "LIDER");
    await expect(stale.service.updateMembershipRole(admin, "louvor", "mem", "INTEGRANTE"))
      .resolves.toMatchObject({ changed: true, role: "INTEGRANTE" });
  });

  it("impede encerrar o vínculo do responsável antes de substituí-lo", async () => {
    const { service, team } = setup("ana", "LIDER");
    await expect(service.endMembership(admin, "louvor", "mem")).rejects.toBeInstanceOf(ConflictException);
    expect(team.end).not.toHaveBeenCalled();
  });

  it("revoga liderança de módulo e sessões ao encerrar o vínculo", async () => {
    const { db, service } = setup();
    db.ministryRosterModuleLeader.findMany.mockResolvedValue([{ id: "link" }]);
    db.grant.findMany.mockResolvedValue([{ id: "grant", userId: "u-carla" }]);
    await expect(service.endMembership(admin, "louvor", "mem")).resolves.toMatchObject({ blocked: false });
    expect(db.ministryRosterModuleLeader.deleteMany).toHaveBeenCalledWith({
      where: { ...scope, ministryId: "louvor", personId: "carla" },
    });
    expect(db.grant.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["grant"] } } });
    expect(db.grant.create).toHaveBeenCalledWith({
      data: { ...scope, userId: "u-carla", roleId: "member-role" },
    });
    expect(db.authSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: "u-carla", revokedAt: null },
    }));
  });

  it.each([
    ["acesso restante", [{ ...scope }], 0, true],
    ["outro ministério", [], 1, true],
    ["outra congregação", [{ organizationId: "other", churchId: "other" }], 0, true],
    ["sem conta", [], 0, false],
  ])("encerra liderança de módulo considerando %s", async (name, grants, leads, hasUser) => {
    const { db, service } = setup();
    db.ministryRosterModuleLeader.findMany.mockResolvedValue([{ id: "link" }]);
    db.user.findUnique.mockResolvedValue(hasUser ? { id: "u-carla", grants } : null);
    db.ministry.count.mockResolvedValue(leads);
    await service.endMembership(admin, "louvor", "mem");
    expect(db.ministryRosterModuleLeader.deleteMany).toHaveBeenCalled();
    expect(db.grant.deleteMany).not.toHaveBeenCalled();
    expect(db.grant.create).toHaveBeenCalledTimes(name === "outra congregação" ? 1 : 0);
    expect(db.authSession.updateMany).toHaveBeenCalledTimes(hasUser ? 1 : 0);
  });

  it("encerra integrante comum sem alterar sessões", async () => {
    const { db, service } = setup();
    await service.endMembership(admin, "louvor", "mem");
    expect(db.ministryRosterModuleLeader.deleteMany).not.toHaveBeenCalled();
    expect(db.authSession.updateMany).not.toHaveBeenCalled();
  });
});
