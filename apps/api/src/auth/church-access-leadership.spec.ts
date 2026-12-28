import { ConflictException } from "@nestjs/common";
import { leadershipDb } from "../ministries/ministry-leadership.fixture";
import { ChurchAccessController } from "./church-access.controller";
import type { AuthUser } from "./types/auth-user";

const scope = { organizationId: "org", churchId: "church" };
const admin: AuthUser = {
  userId: "admin", personId: "admin-person", email: "admin@example.test",
  grants: [{ roleCode: "PLATFORM_ADMIN", ...scope }],
};

function setup(leaderPersonId: string | null = null) {
  const base = leadershipDb();
  const ministry = { id: "louvor", ...scope, name: "Louvor", slug: "louvor", leaderPersonId };
  const db = {
    ...base,
    ministry: {
      findFirst: jest.fn(async () => ({ ...ministry })),
      findFirstOrThrow: jest.fn(async () => ({ ...ministry })),
      update: jest.fn(async ({ data }: { data: { leaderPersonId: string } }) => Object.assign(ministry, data)),
      count: jest.fn().mockResolvedValue(0),
    },
    grant: { ...base.grant, delete: jest.fn().mockResolvedValue({}) },
    user: { ...base.user, findFirst: jest.fn(), create: jest.fn().mockResolvedValue({ id: "u-ana", email: "ana@example.test", status: "DISABLED" }) },
    ministryRosterModule: { findFirst: jest.fn().mockResolvedValue({ id: "voz" }) },
    ministryRosterModuleLeader: { ...base.ministryRosterModuleLeader, upsert: jest.fn() },
    accessInvitation: { create: jest.fn().mockResolvedValue({ id: "invite" }) },
    $transaction: jest.fn(),
  };
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  db.user.findFirst.mockResolvedValue({ personId: "ana", grants: [], person: { rosterModuleLeaders: [] } });
  const invitations = {
    newToken: jest.fn(() => ({ token: "token", tokenHash: "hash", expiresAt: new Date() })),
    deliver: jest.fn().mockResolvedValue({ sent: true }),
  };
  const controller = new ChurchAccessController(db as never, { getPilotChurch: async () => scope } as never, invitations as never);
  return { db, ministry, controller };
}

function leaderGrant(id: string, leaderPersonId: string | null, ministryId = "louvor") {
  return { id, ...scope, ministryId, role: { code: "LIDER_MINISTERIO" }, ministry: { name: ministryId, leaderPersonId } };
}

describe("Administração de acessos e liderança", () => {
  const saved = { ...process.env };
  beforeEach(() => { process.env.EMAIL_TRANSPORT = "test"; });
  afterEach(() => { process.env = { ...saved }; });

  it("nomeia o responsável ao adicionar o perfil de liderança", async () => {
    const { db, ministry, controller } = setup();
    await expect(controller.changeProfile(admin, "u-ana", {
      profile: { role: "LIDER_MINISTERIO", ministryId: "louvor" },
    })).resolves.toEqual({ changed: true });
    expect(ministry.leaderPersonId).toBe("ana");
    expect(db.ministryMembership.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ personId: "ana", ministryId: "louvor", role: "LIDER" }),
    });
  });

  it("nomeia o responsável ao convidar uma pessoa como líder", async () => {
    const { db, ministry, controller } = setup();
    db.person.findFirst.mockResolvedValue({ id: "ana", displayName: "Ana", email: "ana@example.test" });
    await controller.create(admin, { personId: "ana", email: "ana@example.test", role: "LIDER_MINISTERIO", ministryId: "louvor" });
    expect(ministry.leaderPersonId).toBe("ana");
    expect(db.ministryMembership.create).toHaveBeenCalled();
  });

  it("preserva a liderança existente e recusa conflitos", async () => {
    const same = setup("ana");
    await same.controller.changeProfile(admin, "u-ana", { profile: { role: "LIDER_MINISTERIO", ministryId: "louvor" } });
    expect(same.db.ministry.update).not.toHaveBeenCalled();

    const legacy = setup();
    legacy.db.grant.findFirst.mockResolvedValueOnce({ id: "legacy" });
    await expect(legacy.controller.changeProfile(admin, "u-ana", {
      profile: { role: "LIDER_MINISTERIO", ministryId: "louvor" },
    })).rejects.toThrow("Este ministério já tem acessos de liderança");

    const concurrent = setup();
    concurrent.db.ministry.findFirstOrThrow.mockResolvedValue({ ...concurrent.ministry, leaderPersonId: "outra" });
    await expect(concurrent.controller.changeProfile(admin, "u-ana", {
      profile: { role: "LIDER_MINISTERIO", ministryId: "louvor" },
    })).rejects.toBeInstanceOf(ConflictException);
    expect(concurrent.db.ministry.update).not.toHaveBeenCalled();
  });

  it("remove acesso inativo ao nomear líder de módulo", async () => {
    const { db, controller } = setup("eva");
    db.user.findFirst.mockResolvedValue({
      personId: "ana", grants: [leaderGrant("stale", "eva")], person: { rosterModuleLeaders: [] },
    });
    await controller.changeProfile(admin, "u-ana", {
      profile: { role: "LIDER_MODULO", ministryId: "louvor", moduleId: "voz" },
    });
    expect(db.grant.delete).toHaveBeenCalledWith({ where: { id: "stale" } });
    expect(db.ministryRosterModuleLeader.upsert).toHaveBeenCalled();
    expect(db.ministry.update).not.toHaveBeenCalled();
  });

  it("mostra lideranças derivadas do cadastro e identifica acessos inativos", async () => {
    const { db, controller } = setup();
    const account = (id: string, grants: unknown[], status = "ACTIVE") => ({
      id, email: `${id}@example.test`, status: "ACTIVE", accessInvitations: [], grants,
      person: {
        id, displayName: id, status, organizationId: "org",
        ministryLeads: [
          { id: "louvor", ...scope, name: "Louvor" },
          { id: "jovens", ...scope, name: "Jovens" },
        ],
        rosterModuleLeaders: [],
      },
    });
    const accounts = [
      account("ana", [leaderGrant("a", "ana"), leaderGrant("stale", "eva", "midia")]),
      account("guest", [{ id: "g", ...scope, ministryId: null, role: { code: "CONVIDADO" }, ministry: null }]),
      account("inactive", [], "INACTIVE"),
    ];
    db.user.findMany.mockResolvedValue(accounts);
    const result = await controller.list(admin);
    const profiles = Object.fromEntries(result.accounts.map(item => [item.id, item.profiles]));
    expect(profiles.ana).toEqual([
      expect.objectContaining({ grantId: "a", role: "LIDER_MINISTERIO", editable: false }),
      expect.objectContaining({ grantId: "stale", inactive: true }),
      expect.objectContaining({ grantId: "ministry-leader:jovens", ministryId: "jovens", editable: false }),
    ]);
    expect(profiles.guest.map(item => item.role)).toEqual(["CONVIDADO"]);
    expect(profiles.inactive).toEqual([]);
  });
});
