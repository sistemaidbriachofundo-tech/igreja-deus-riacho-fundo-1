import "reflect-metadata";
import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { RoleCode } from "@idbrf/shared";
import type { AuthUser } from "../auth/types/auth-user";
import { AllowSystemFunction, Roles, type SystemFunctionAccess } from "../auth/decorators/roles.decorator";
import { RolesGuard } from "../auth/guards/roles.guard";
import { canManageConnection } from "../discipleship/connection-access";
import {
  classifyMinistry, defaultOrganizationConfig, defaultSystemFunction, parseOrganizationConfig, readOrganizationConfig,
} from "./organization-config";
import { resolveFunctionPermissions, serviceOrderPermissions, writeOrganizationConfig } from "./organization-access";

const scope = { organizationId: "org", churchId: "church" };
function actor(personId: string, roleCode: RoleCode, ministryId: string | null = null): AuthUser {
  return { userId: `u-${personId}`, personId, email: `${personId}@example.test`, ...scope,
    grants: [{ roleCode, ...scope, ministryId }] };
}

function database(config = defaultOrganizationConfig(), saved = true) {
  return {
    systemSettingRevision: {
      findFirst: jest.fn(async () => saved ? { id: "rev1", valueJson: config } : null),
      updateMany: jest.fn(),
      create: jest.fn(async () => ({ id: "rev2" })),
    },
    systemSettingCatalog: { upsert: jest.fn() },
    person: { findFirst: jest.fn(async () => ({ id: "ana" })) },
    ministry: { findFirst: jest.fn(async () => null), findMany: jest.fn(async () => []) },
    auditLog: { create: jest.fn() },
    $executeRaw: jest.fn(),
  };
}

describe("Configuração da estrutura da congregação", () => {
  it("separa ministérios, padrões de escala e funções do sistema", () => {
    const config = defaultOrganizationConfig();
    expect(classifyMinistry(config, { id: "1", slug: "louvor" })).toMatchObject({ kind: "MINISTRY", pattern: "LOUVOR" });
    expect(classifyMinistry(config, { id: "2", slug: "artes" })).toMatchObject({ kind: "MINISTRY", pattern: "ARTES" });
    expect(classifyMinistry(config, { id: "3", slug: "atmosfera" })).toMatchObject({ kind: "MINISTRY", pattern: "ATMOSFERA" });
    expect(classifyMinistry(config, { id: "4", slug: "jovens" })).toMatchObject({ kind: "MINISTRY", pattern: "GERAL" });
    expect(defaultSystemFunction({ name: "Equipe Conexão" })).toBe("connection");
    expect(defaultSystemFunction({ slug: "eventos-logistica" })).toBe("events");
    expect(defaultSystemFunction({ name: "Ordem do Culto" })).toBe("service_order");
    expect(defaultSystemFunction({ name: "Teatro" })).toBeNull();
    expect(config.patterns.LOUVOR.requiresQualification).toBe(true);
    expect(config.patterns.ATMOSFERA.requiresQualification).toBe(false);
    expect(config.patterns.ARTES.moduleLeadersPublish).toBe(false);
  });

  it("usa a classificação salva pela administração", () => {
    const config = parseOrganizationConfig({
      ministries: {
        a: { kind: "MINISTRY", pattern: "ARTES", systemFunction: null, weekBlock: false },
        b: { kind: "SYSTEM_FUNCTION", pattern: "GERAL", systemFunction: "events" },
      },
      modules: { m: { pattern: "LOUVOR", manual: true } },
      calendar: { thursday_evening: "19:30" },
    });
    expect(classifyMinistry(config, { id: "a", slug: "conexao" })).toEqual({
      kind: "MINISTRY", pattern: "ARTES", systemFunction: null, weekBlock: false,
    });
    expect(classifyMinistry(config, { id: "b", slug: "jovens" }).systemFunction).toBe("events");
    expect(parseOrganizationConfig({
      ministries: { midia: { kind: "MINISTRY", pattern: "GERAL", systemFunction: null, keepIndependent: true } },
    }).ministries.midia.keepIndependent).toBe(true);
    expect(config.modules.m).toEqual({ pattern: "LOUVOR", manual: true });
    expect(config.calendar.thursday_evening).toBe("19:30");
  });

  it.each([
    null,
    [],
    { desconhecido: true },
    { patterns: { LOUVOR: { minIntervalDays: -1 } } },
    { patterns: { LOUVOR: { maxMonthlyAssignments: 1.5 } } },
    { patterns: { LOUVOR: { manual: "sim" } } },
    { patterns: { LOUVOR: { survey: "OUTRA" } } },
    { patterns: { LOUVOR: { cultTypes: ["segunda"] } } },
    { patterns: { LOUVOR: { label: " " } } },
    { functions: { events: { roles: ["CONVIDADO"] } } },
    { functions: { events: { personIds: ["a", "a"] } } },
    { functions: { events: { personIds: "a" } } },
    { functions: { events: { defaultTicketPolicy: "OUTRA" } } },
    { functions: { connection: { stages: [] } } },
    { calendar: { sunday_morning: "25:00" } },
    { calendar: { sunday_morning: "13:00" } },
    { ministries: { a: { kind: "OUTRO", pattern: "GERAL", systemFunction: null } } },
    { ministries: { a: { kind: "SYSTEM_FUNCTION", pattern: "GERAL", systemFunction: null } } },
    { ministries: { a: { kind: "MINISTRY", pattern: "GERAL", systemFunction: null, weekBlock: "x" } } },
    { ministries: { a: { kind: "MINISTRY", pattern: "GERAL", systemFunction: null, keepIndependent: "sim" } } },
    { ministries: { "__proto__/": {} } },
    { modules: { m: { pattern: "OUTRO", manual: null } } },
    { modules: { m: { pattern: null, manual: "x" } } },
  ])("rejeita configuração inválida %#", input => {
    expect(() => parseOrganizationConfig(input)).toThrow(BadRequestException);
  });

  it("lê somente a revisão publicada da congregação", async () => {
    const config = defaultOrganizationConfig();
    config.patterns.ARTES.maxMonthlyAssignments = 5;
    const db = database(config);
    await expect(readOrganizationConfig(db, scope)).resolves.toMatchObject({
      revision: "rev1", config: { patterns: { ARTES: { maxMonthlyAssignments: 5 } } },
    });
    expect(db.systemSettingRevision.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ ...scope, lifecycle: "PUBLISHED" }),
    }));
    await expect(readOrganizationConfig(database(config, false), scope)).resolves.toEqual({
      config: defaultOrganizationConfig(), revision: null,
    });
  });

  it("publica uma nova revisão, registra auditoria e impede sobrescrita concorrente", async () => {
    const db = database();
    const admin = actor("admin", "PLATFORM_ADMIN");
    await expect(writeOrganizationConfig(db as never, admin, scope, defaultOrganizationConfig(), "antiga"))
      .rejects.toBeInstanceOf(ConflictException);
    expect(db.systemSettingRevision.create).not.toHaveBeenCalled();
    await expect(writeOrganizationConfig(db as never, admin, scope, defaultOrganizationConfig(), "rev1")).resolves.toBe("rev2");
    expect(db.systemSettingRevision.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ lifecycle: "RETIRED" }),
    }));
    expect(db.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: "organization.config.publish", actorUserId: admin.userId }),
    }));
  });
});

describe("Acesso às funções do sistema", () => {
  it("mantém a Ordem do Culto com o pastor e limita quem o ajuda", async () => {
    const config = defaultOrganizationConfig();
    config.functions.service_order.personIds = ["ana"];
    const db = database(config);
    await expect(serviceOrderPermissions(db, actor("pastor", "PASTOR"), scope)).resolves.toMatchObject({
      read: true, write: true, approve: true, publish: true, revise: true, configure: true, delegate: true,
    });
    await expect(serviceOrderPermissions(db, actor("admin", "PLATFORM_ADMIN"), scope)).resolves.toMatchObject({
      read: true, write: false, configure: false, delegate: true,
    });
    await expect(serviceOrderPermissions(db, actor("ana", "MEMBRO"), scope)).resolves.toEqual({
      read: true, write: true, approve: false, publish: false, revise: false, configure: false, delegate: false,
    });
    await expect(serviceOrderPermissions(db, actor("bruno", "MEMBRO"), scope)).resolves.toMatchObject({ read: false, write: false });

    config.functions.service_order.delegatesCanPublish = true;
    config.functions.service_order.pastorCanDelegate = false;
    await expect(serviceOrderPermissions(db, actor("ana", "MEMBRO"), scope)).resolves.toMatchObject({ publish: true });
    await expect(serviceOrderPermissions(db, actor("pastor", "PASTOR"), scope)).resolves.toMatchObject({ delegate: false });

    config.functions.service_order.enabled = false;
    await expect(serviceOrderPermissions(db, actor("ana", "MEMBRO"), scope)).resolves.toMatchObject({ read: false });
    await expect(serviceOrderPermissions(db, actor("pastor", "PASTOR"), scope)).resolves.toMatchObject({ write: true });
  });

  it("concede funções a pessoas ativas sem ampliar o acesso de líderes de módulo", async () => {
    const config = defaultOrganizationConfig();
    config.functions.events.personIds = ["ana"];
    config.functions.connection.personIds = ["ana"];
    config.functions.connection.roles.push("LIDER_MINISTERIO");
    const db = database(config);
    await expect(resolveFunctionPermissions(db, actor("ana", "MEMBRO"), scope)).resolves.toMatchObject({ events: true, connection: true });
    await expect(resolveFunctionPermissions(db, actor("carla", "LIDER_MINISTERIO", "artes"), scope))
      .resolves.toMatchObject({ events: false, connection: false });
    await expect(resolveFunctionPermissions(db, actor("ana", "CONVIDADO"), scope)).resolves.toMatchObject({ events: false });
    const other = { ...actor("ana", "MEMBRO"), churchId: "outra" };
    await expect(resolveFunctionPermissions(db, other, scope)).resolves.toMatchObject({ events: false, connection: false });
    db.person.findFirst.mockResolvedValue(null as never);
    await expect(resolveFunctionPermissions(db, actor("ana", "MEMBRO"), scope)).resolves.toMatchObject({ events: false, connection: false });
  });

  it("aplica a configuração ao acesso da equipe Conexão", async () => {
    const config = defaultOrganizationConfig();
    config.functions.connection.personIds = ["ana"];
    const db = database(config);
    await expect(canManageConnection(db as never, actor("ana", "MEMBRO"), scope)).resolves.toBe(true);
    config.functions.connection.roles = ["PASTOR"];
    config.functions.connection.preserveLegacyAccess = false;
    await expect(canManageConnection(db as never, actor("sec", "SECRETARIA"), scope)).resolves.toBe(false);
    config.functions.connection.enabled = false;
    await expect(canManageConnection(db as never, actor("ana", "MEMBRO"), scope)).resolves.toBe(false);
  });

  function guard(user: AuthUser, access: SystemFunctionAccess, roles: RoleCode[]) {
    class TestController {
      @Roles(...roles)
      @AllowSystemFunction(access)
      handle() {}
    }
    return new RolesGuard(new Reflector()).canActivate({
      getHandler: () => TestController.prototype.handle,
      getClass: () => TestController,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as never);
  }

  it("abre no controlador somente a função concedida", async () => {
    const config = defaultOrganizationConfig();
    config.functions.service_order.personIds = ["ana"];
    config.functions.events.roles = ["PASTOR"];
    const db = database(config);
    const ana = actor("ana", "MEMBRO");
    ana.systemFunctions = { ...scope, ...await resolveFunctionPermissions(db, ana, scope) };
    expect(guard(ana, "service_order.write", ["PASTOR"])).toBe(true);
    expect(() => guard(ana, "service_order.publish", ["PASTOR"])).toThrow(ForbiddenException);
    expect(() => guard(ana, "connection", ["PASTOR"])).toThrow(ForbiddenException);

    const secretary = actor("sec", "SECRETARIA");
    secretary.systemFunctions = { ...scope, ...await resolveFunctionPermissions(db, secretary, scope) };
    expect(() => guard(secretary, "events", ["SECRETARIA"])).toThrow(ForbiddenException);
    const treasury = actor("tes", "TESOURARIA");
    treasury.systemFunctions = { ...scope, ...await resolveFunctionPermissions(db, treasury, scope) };
    expect(guard(treasury, "events", ["SECRETARIA", "TESOURARIA"])).toBe(true);
  });
});
