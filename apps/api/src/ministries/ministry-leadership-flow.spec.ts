import "reflect-metadata";
import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import type { RoleCode } from "@idbrf/shared";
import type { AuthUser } from "../auth/types/auth-user";
import { MinistriesController } from "./ministries.controller";
import { MinistriesService } from "./ministries.service";
import { leadershipDb } from "./ministry-leadership.fixture";
import { syncMinistryLeadership } from "./ministry-leadership";

const scope = { organizationId: "org", churchId: "church" };
function user(personId: string, roleCode: RoleCode, ministryId: string | null = null): AuthUser {
  return {
    userId: `u-${personId}`, personId, email: `${personId}@example.test`,
    grants: [{ roleCode, ...scope, ministryId }],
  };
}
const admin = user("admin", "PLATFORM_ADMIN");
const leader = user("ana", "LIDER_MINISTERIO", "jovens");
const moduleLeader = user("carla", "LIDER_MINISTERIO", "jovens");
const outsider = user("bruno", "LIDER_MINISTERIO", "midia");

function setup(initialLeader: string | null = "ana") {
  const base = leadershipDb();
  const ministry = {
    id: "jovens", ...scope, name: "Jovens", slug: "jovens",
    leaderPersonId: initialLeader, visibility: "INTERNAL", publishStatus: "DRAFT",
    createdAt: new Date(), updatedAt: new Date(),
  };
  const modules = [
    { personId: "ana", moduleId: "m1", person: { displayName: "Ana" }, module: { name: "Voz" } },
    { personId: "carla", moduleId: "m1", person: { displayName: "Carla" }, module: { name: "Voz" } },
    { personId: "davi", moduleId: "m2", person: { displayName: "Davi" }, module: { name: "Som" } },
  ];
  base.ministryRosterModuleLeader.findMany.mockImplementation(async ({ where }: { where: { personId?: string } }) =>
    modules.filter(item => !where.personId || item.personId === where.personId));
  const db = {
    ...base,
    ministry: {
      findFirst: jest.fn(async () => ({ ...ministry })),
      findFirstOrThrow: jest.fn(async () => ({ ...ministry })),
      findMany: jest.fn(async () => [{ ...ministry }, { ...ministry, id: "midia", slug: "midia", leaderPersonId: null }]),
      create: jest.fn(async ({ data }: { data: Partial<typeof ministry> }) => ({ ...ministry, ...data })),
      update: jest.fn(async ({ data }: { data: Partial<typeof ministry> }) => Object.assign(ministry, data)),
      count: jest.fn().mockResolvedValue(0),
    },
    roster: { findFirst: jest.fn() },
    $transaction: jest.fn(),
  };
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  const service = new MinistriesService(db as never, { getPilotChurch: async () => scope } as never);
  return { db, ministry, service };
}

describe("Gestão da liderança dos ministérios", () => {
  it("sincroniza o líder ao criar um ministério e mostra seu nome na lista", async () => {
    const { db, service } = setup();
    await service.createMinistry(admin, { name: "Jovens", slug: "jovens", leaderPersonId: "ana" });
    expect(db.ministryMembership.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ ministryId: "jovens", personId: "ana", role: "LIDER" }),
    });
    db.person.findMany.mockResolvedValue([{ id: "ana", displayName: "Ana" }]);
    const result = await service.listMinistries(admin);
    expect(result.ministries[0]).toMatchObject({ id: "jovens", leaderName: "Ana" });
    expect(result.ministries[1]).not.toHaveProperty("leaderName");
  });

  it("troca e remove o líder preservando os líderes de módulo", async () => {
    const { db, ministry, service } = setup();
    db.grant.findMany.mockResolvedValue([
      { id: "g1", userId: "u-ana", user: { personId: "ana", person: { displayName: "Ana" } } },
      { id: "g2", userId: "u-carla", user: { personId: "carla", person: { displayName: "Carla" } } },
    ]);
    const changed = await service.changeMinistryLeadership(admin, "jovens", "eva", "ana");
    expect(ministry.leaderPersonId).toBe("eva");
    expect(db.grant.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["g1"] } } });
    expect(db.$queryRaw).toHaveBeenCalled();
    expect(changed.canEdit).toBe(true);

    const removed = await service.changeMinistryLeadership(admin, "jovens", null, "eva");
    expect(ministry.leaderPersonId).toBeNull();
    expect(removed.leader).toBeNull();
  });

  it("impede alterações concorrentes e alterações por quem não administra", async () => {
    const { db, service } = setup();
    await expect(service.changeMinistryLeadership(admin, "jovens", "eva", null)).rejects.toBeInstanceOf(ConflictException);
    await expect(service.patchMinistry(admin, "jovens", { leaderPersonId: "eva" }, true, null))
      .rejects.toBeInstanceOf(ConflictException);
    await expect(service.changeMinistryLeadership(leader, "jovens", "eva", "ana")).rejects.toBeInstanceOf(ForbiddenException);
    db.ministry.findFirstOrThrow.mockResolvedValue({
      id: "jovens", ...scope, name: "Jovens", slug: "jovens", leaderPersonId: "outra",
      visibility: "INTERNAL", publishStatus: "DRAFT", createdAt: new Date(), updatedAt: new Date(),
    });
    await expect(service.changeMinistryLeadership(admin, "jovens", "eva", "ana")).rejects.toBeInstanceOf(ConflictException);
    expect(db.ministry.update).not.toHaveBeenCalled();
  });

  it("permite à administração buscar pessoas e identificar acessos antigos", async () => {
    const { db, ministry, service } = setup();
    db.person.findFirst.mockResolvedValue({
      id: "ana", displayName: "Ana", status: "ACTIVE", user: { status: "ACTIVE", grants: [] },
    });
    db.grant.findMany.mockResolvedValue([
      { user: { personId: "ana", person: { displayName: "Ana" } } },
      { user: { personId: "carla", person: { displayName: "Carla" } } },
      { user: { personId: "antigo", person: { displayName: "Antigo" } } },
    ]);
    db.person.findMany.mockResolvedValue([
      { id: "eva", displayName: "Eva", user: { status: "ACTIVE" } },
      { id: "edu", displayName: "Edu", user: null },
    ]);
    const result = await service.getMinistryLeadership(admin, "jovens", " E ");
    expect(result.people).toEqual([]);
    const found = await service.getMinistryLeadership(admin, "jovens", " Ev ");
    expect(found.leader).toEqual({ id: "ana", displayName: "Ana", access: "ACTIVE" });
    expect(found.people).toEqual([
      { id: "eva", displayName: "Eva", hasAccount: true },
      { id: "edu", displayName: "Edu", hasAccount: false },
    ]);
    expect(found.blockedLeaders).toEqual([{ id: "antigo", displayName: "Antigo" }]);
    expect(found.moduleLeaders.map(item => item.personId)).toEqual(["carla", "davi"]);

    ministry.leaderPersonId = null;
    const legacy = await service.getMinistryLeadership(admin, "jovens");
    expect(legacy.legacyLeaders).toEqual([{ id: "antigo", displayName: "Antigo" }]);
    expect(legacy.blockedLeaders).toEqual([]);
  });

  it.each([
    ["INACTIVE", { status: "ACTIVE", grants: [] }, "BLOCKED"],
    ["ACTIVE", { status: "ACTIVE", grants: [{ role: { code: "CONVIDADO" } }] }, "BLOCKED"],
    ["ACTIVE", null, "NO_ACCOUNT"],
    ["ACTIVE", { status: "DISABLED", grants: [] }, "NO_ACCOUNT"],
  ])("informa o acesso do líder com cadastro %s", async (status, account, expected) => {
    const { db, service } = setup();
    db.person.findFirst.mockResolvedValue({ id: "ana", displayName: "Ana", status, user: account });
    expect((await service.getMinistryLeadership(admin, "jovens")).leader?.access).toBe(expected);
  });

  it("restringe a consulta e a edição conforme o ministério e o módulo", async () => {
    const { db, service } = setup();
    db.person.findFirst.mockResolvedValue(null);
    const own = await service.getMinistryLeadership(leader, "jovens", "Eva");
    expect(own).toMatchObject({ canEdit: false, people: [] });
    const restricted = await service.getMinistryLeadership(moduleLeader, "jovens", "Eva");
    expect(restricted.moduleLeaders.map(item => item.personId)).toEqual(["carla"]);
    expect(db.person.findMany).not.toHaveBeenCalled();
    await expect(service.getMinistryLeadership(outsider, "jovens")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.getMinistryLeadership(admin, "jovens", "a".repeat(101))).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.getMinistryLeadership(admin, "jovens", [] as never)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.patchMinistry(moduleLeader, "jovens", { name: "Outro" })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.saveRosterModule(moduleLeader, "jovens", "Novo")).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("impede o líder de módulo de publicar a escala do ministério", async () => {
    const { db, service } = setup();
    db.roster.findFirst.mockResolvedValue({ id: "r1", ministryId: "jovens", moduleId: "m1", status: "PUBLISHED" });
    await expect(service.publishRoster(moduleLeader, "r1")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.publishRoster(leader, "r1")).rejects.toBeInstanceOf(ConflictException);
  });

  it("promove integrante existente e reabre vínculo encerrado na mesma congregação", async () => {
    const { db, ministry } = setup();
    db.ministryMembership.findUnique.mockResolvedValueOnce({ id: "mem", ...scope, status: "ATIVO", endedAt: null });
    await syncMinistryLeadership(db as never, admin, ministry, "ana", "eva");
    expect(db.ministryMembership.update).toHaveBeenLastCalledWith({
      where: { id: "mem" }, data: { role: "LIDER", status: "ATIVO", endedAt: null },
    });

    db.ministryMembership.findUnique.mockResolvedValueOnce({ id: "mem", ...scope, status: "ENCERRADO", endedAt: new Date() });
    await syncMinistryLeadership(db as never, admin, ministry, "ana", "eva");
    expect(db.ministryMembership.update).toHaveBeenLastCalledWith({
      where: { id: "mem" },
      data: { role: "LIDER", status: "ATIVO", endedAt: null, startedAt: expect.any(Date) },
    });

    db.ministryMembership.findUnique.mockResolvedValueOnce({ id: "mem", ...scope, churchId: "outra", status: "ATIVO", endedAt: null });
    await expect(syncMinistryLeadership(db as never, admin, ministry, "ana", "eva")).rejects.toBeInstanceOf(ConflictException);
  });

  it("preserva os demais acessos do líder anterior", async () => {
    const { db, ministry } = setup();
    const account = (id: string, grants: unknown[] = []) => ({
      id, personId: id, person: { status: "ACTIVE", organizationId: "org" }, grants,
    });
    db.user.findMany.mockResolvedValue([
      account("convidado", [{ ...scope, role: { code: "CONVIDADO" } }]),
      account("secretaria", [{ ...scope, role: { code: "SECRETARIA" } }]),
      account("outro-lider"),
      account("outra-igreja", [{ organizationId: "org", churchId: "outra", role: { code: "MEMBRO" } }]),
    ]);
    db.ministry.count.mockImplementation(async ({ where }: { where: { leaderPersonId: string } }) =>
      where.leaderPersonId === "outro-lider" ? 1 : 0);
    await syncMinistryLeadership(db as never, admin, ministry, "ana", null);
    expect(db.grant.create.mock.calls).toEqual([
      [{ data: { ...scope, userId: "outra-igreja", roleId: "member-role", ministryId: null } }],
    ]);
    await syncMinistryLeadership(db as never, admin, ministry, null, null);
    expect(db.auditLog.create).toHaveBeenCalledTimes(2);
  });
});

describe("Rotas de liderança dos ministérios", () => {
  function controller() {
    const service = {
      getMinistryLeadership: jest.fn().mockResolvedValue({ leader: null }),
      changeMinistryLeadership: jest.fn().mockResolvedValue({ leader: null }),
    };
    return { service, controller: new MinistriesController(service as never) };
  }

  it("encaminha consultas e alterações, incluindo remoção", async () => {
    const { service, controller: c } = controller();
    await c.leadership(admin, "jovens");
    expect(service.getMinistryLeadership).toHaveBeenLastCalledWith(admin, "jovens", "");
    await c.leadership(admin, "jovens", "Ana");
    expect(service.getMinistryLeadership).toHaveBeenLastCalledWith(admin, "jovens", "Ana");
    await c.changeLeadership(admin, "jovens", { leaderPersonId: null, expectedLeaderPersonId: "ana" });
    expect(service.changeMinistryLeadership).toHaveBeenCalledWith(admin, "jovens", null, "ana");
    expect(() => c.changeLeadership(admin, "jovens", { expectedLeaderPersonId: "ana" } as never))
      .toThrow(BadRequestException);
    expect(() => c.changeLeadership(admin, "jovens", { leaderPersonId: "ana" } as never))
      .toThrow(BadRequestException);
  });

  it("valida os identificadores recebidos e aceita valores nulos", async () => {
    const types = Reflect.getMetadata("design:paramtypes", MinistriesController.prototype, "changeLeadership") as Array<new () => object>;
    const Body = types[2];
    expect(await validate(plainToInstance(Body, { leaderPersonId: null, expectedLeaderPersonId: "ana" }))).toEqual([]);
    const errors = await validate(plainToInstance(Body, { leaderPersonId: "", expectedLeaderPersonId: 3 }));
    expect(errors.map(error => error.property).sort()).toEqual(["expectedLeaderPersonId", "leaderPersonId"]);
  });
});
