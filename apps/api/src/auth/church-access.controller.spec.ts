import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { ChurchAccessController, CHURCH_ADMINISTRATIVE_ROLE } from "./church-access.controller";
import type { AuthUser } from "./types/auth-user";

const pilot = { organizationId: "org-rf1", churchId: "church-rf1" };
const admin: AuthUser = {
  userId: "admin-test", personId: "person-admin", email: "admin@example.test",
  grants: [{ roleCode: "PLATFORM_ADMIN", ...pilot }],
};

function setup() {
  const records = {
    person: {
      findFirst: jest.fn().mockResolvedValue({ id: "person-test", displayName: "Pessoa de teste", email: "person@example.test" }),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockResolvedValue({}),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
    ministry: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      findFirstOrThrow: jest.fn().mockResolvedValue({ id: "louvor", ...pilot, leaderPersonId: "person-alvo" }),
    },
    churchMembership: { create: jest.fn().mockResolvedValue({}) },
    ministryMembership: { create: jest.fn().mockResolvedValue({}) },
    discipleshipTrack: { findFirst: jest.fn().mockResolvedValue(null) },
    discipleshipMentorRegistration: { create: jest.fn().mockResolvedValue({}) },
    ministryRosterModule: { findFirst: jest.fn().mockResolvedValue(null) },
    ministryRosterModuleLeader: { upsert: jest.fn(), deleteMany: jest.fn() },
    grant: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
      delete: jest.fn().mockResolvedValue({}),
    },
    authSession: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    role: { findUnique: jest.fn().mockResolvedValue({ id: "role-test" }) },
    user: {
      create: jest.fn().mockResolvedValue({ id: "user-test", email: "person@example.test", status: "DISABLED" }),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
      findUnique: jest.fn().mockResolvedValue(null),
    },
    accessInvitation: {
      create: jest.fn().mockResolvedValue({ id: "invite-test" }),
      findFirst: jest.fn().mockResolvedValue(null),
      updateMany: jest.fn(),
    },
    auditLog: { create: jest.fn() },
  };
  const db = { ...records, $transaction: jest.fn(async (work: (tx: typeof records) => Promise<unknown>) => work(records)) };
  const issued = {
    token: "x".repeat(43), tokenHash: "hashed-only", expiresAt: new Date("2026-11-13T12:00:00Z"),
  };
  const invitations = {
    newToken: jest.fn().mockReturnValue(issued),
    issueToken: jest.fn().mockResolvedValue(issued),
    deliver: jest.fn().mockResolvedValue({ sent: true, email: "person@example.test", expiresInHours: 24 }),
  };
  const auth = { requireRecentMfa: jest.fn().mockResolvedValue(undefined) };
  return {
    db, invitations, auth,
    controller: new ChurchAccessController(db as never, { getPilotChurch: async () => pilot } as never, invitations as never, auth as never),
  };
}

describe("Acessos da congregação — convite ao titular", () => {
  beforeEach(() => {
    delete process.env.EMAIL_TRANSPORT;
    process.env.ACCESS_INVITE_RESEND_API_KEY = "qa-mock-api-key";
    process.env.ACCESS_INVITE_FROM_EMAIL = "convites@example.test";
    process.env.ACCESS_INVITE_WEB_ORIGIN = "https://hml.example.test";
  });
  afterEach(() => {
    delete process.env.ACCESS_INVITE_RESEND_API_KEY;
    delete process.env.ACCESS_INVITE_FROM_EMAIL;
    delete process.env.ACCESS_INVITE_WEB_ORIGIN;
  });

  it("nega a secretaria e a administração em outra congregação", async () => {
    const { db, controller } = setup();
    await expect(controller.list({ ...admin, grants: [{ roleCode: "SECRETARIA", ...pilot }] })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.list({ ...admin, churchId: "other" })).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.user.findMany).not.toHaveBeenCalled();
  });

  it("ordena nomes acentuados antes de dividir a lista de acessos em páginas", async () => {
    const { db, controller } = setup();
    const filler = Array.from({ length: 24 }, (_, index) => ({ id: `b-${index}`, displayName: `Bruno ${String(index).padStart(2, "0")}` }));
    const accounts = [
      ...filler,
      { id: "zelia", displayName: "Zélia" },
      { id: "erica", displayName: "Érica" },
      { id: "alvaro", displayName: "  álvaro  " },
    ].map(person => ({
      id: person.id, person, email: "qa@example.test", status: "ACTIVE", accessInvitations: [], grants: [],
    }));
    db.user.findMany.mockImplementation(async ({ where }) => accounts.filter(account => !where.id || where.id.in.includes(account.id)));

    const first = await controller.list(admin);
    expect(first.accounts.map(account => account.id)).toEqual(["alvaro", ...filler.map(person => person.id)]);
    expect(first.hasMore).toBe(true);
    const second = await controller.list(admin, "", "2");
    expect(second.accounts.map(account => account.id)).toEqual(["erica", "zelia"]);
    expect(second.hasMore).toBe(false);
  });

  it("cria somente conta desativada e hash de convite na mesma transação, nunca senha do administrador", async () => {
    const { db, controller, invitations } = setup();
    const result = await controller.create(admin, { personId: "person-test", email: "PERSON@example.test", role: "MEMBRO" });
    const created = db.user.create.mock.calls[0][0].data;
    expect(created.grants.create).toMatchObject({ ...pilot, roleId: "role-test" });
    expect(created.status).toBe("DISABLED");
    expect(created.passwordHash).toBeNull();
    expect(db.accessInvitation.create.mock.calls[0][0].data).toMatchObject({
      userId: "user-test", tokenHash: "hashed-only", email: "person@example.test",
    });
    expect(db.auditLog.create.mock.calls[0][0].data).toMatchObject({ ...pilot, action: "access.invite.create" });
    expect(invitations.deliver).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(result)).not.toContain("hashed-only");
    expect(JSON.stringify(result)).not.toContain("x".repeat(43));
  });

  it("recusa e-mail diferente do cadastro e liderança de outra congregação", async () => {
    const { db, controller } = setup();
    await expect(controller.create(admin, {
      personId: "person-test", email: "outro@example.test", role: "MEMBRO",
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.create(admin, {
      personId: "person-test", email: "person@example.test", role: "LIDER_MINISTERIO",
      ministryId: "other-ministry",
    })).rejects.toBeInstanceOf(NotFoundException);
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it("cria liderança de módulo com o grant do Atmosfera e rejeita módulos fora dele", async () => {
    const { db, controller } = setup();
    const profile = {
      personId: "person-test", email: "person@example.test", role: "LIDER_MODULO" as const,
      ministryId: "atmosfera", moduleId: "recepcao",
    };
    db.ministry.findFirst.mockResolvedValue({ slug: "atmosfera", leaderPersonId: "responsavel" });
    await expect(controller.create(admin, profile)).rejects.toBeInstanceOf(NotFoundException);
    expect(db.user.create).not.toHaveBeenCalled();

    db.ministryRosterModule.findFirst.mockResolvedValue({ id: "recepcao" });
    await controller.create(admin, profile);
    expect(db.ministryRosterModule.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "recepcao", ministryId: "atmosfera" },
    }));
    expect(db.role.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { code: "LIDER_MINISTERIO" } }));
    expect(db.ministryRosterModuleLeader.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: { ...pilot, ministryId: "atmosfera", moduleId: "recepcao", personId: "person-test" },
    }));
  });

  it("falha fechado sem provedor de e-mail, sem tocar na base", async () => {
    delete process.env.ACCESS_INVITE_RESEND_API_KEY;
    const { db, controller } = setup();
    await expect(controller.create(admin, {
      personId: "person-test", email: "person@example.test", role: "MEMBRO",
    })).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("convida a pessoa já cadastrada para o perfil administrativo e registra autor e escopo", async () => {
    const { db, controller, auth } = setup();
    const organizationAdmin = { ...admin, grants: [{ roleCode: "PLATFORM_ADMIN", organizationId: pilot.organizationId }] };
    await controller.create(organizationAdmin, {
      personId: "person-test",
      email: "person@example.test",
      role: CHURCH_ADMINISTRATIVE_ROLE,
    });
    expect(CHURCH_ADMINISTRATIVE_ROLE).toBe("PLATFORM_ADMIN");
    expect(auth.requireRecentMfa).toHaveBeenCalledWith(organizationAdmin);
    expect(db.user.create.mock.calls.at(-1)[0].data.grants.create).toMatchObject(pilot);
    expect(await controller.list(admin)).toMatchObject({ canInviteAdministrator: false });
    expect(await controller.list(organizationAdmin)).toMatchObject({ canInviteAdministrator: true });
    expect(db.auditLog.create.mock.calls.at(-1)[0].data).toMatchObject({
      actorUserId: admin.userId,
      action: "access.invite.create",
      organizationId: pilot.organizationId,
      churchId: pilot.churchId,
      metadata: expect.objectContaining({ role: "PLATFORM_ADMIN" }),
    });
    await expect(controller.create(admin, {
      personId: "person-test",
      email: "person@example.test",
      role: "PLATFORM_ADMIN",
    })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("lista pessoas, opções de perfil e personas sintéticas só na QA isolada", async () => {
    const { db, controller, invitations } = setup();
    await expect(controller.people(admin, "a")).resolves.toEqual({ people: [] });
    await expect(controller.people(admin, "x".repeat(101))).rejects.toBeInstanceOf(BadRequestException);
    db.person.findMany = jest.fn().mockResolvedValue([{ id: "p-ana", displayName: "Ana", email: "ana@example.test" }]);
    expect((await controller.people(admin, "An")).people).toHaveLength(1);
    db.ministry.findMany = jest.fn().mockResolvedValue([
      { id: "m-atm", name: "Atmosfera", slug: "atmosfera", rosterModules: [{ id: "mod", name: "Culto" }] },
      { id: "m-louvor", name: "Louvor", slug: "louvor", rosterModules: [{ id: "voz", name: "Voz" }] },
    ]);
    const options = await controller.profileOptions(admin);
    expect(options.ministries[0].modules).toHaveLength(1);
    expect(options.ministries[1].modules).toEqual([{ id: "voz", name: "Voz" }]);

    await expect(controller.createQaTesters(admin)).rejects.toBeInstanceOf(ForbiddenException);
    process.env.IDBRF_RUNTIME_STAGE = "qa";
    process.env.F11_QA_TESTER_PASSWORD_ONLY = "true";
    process.env.ACCESS_INVITE_DELIVERY = "preview";
    db.discipleshipTrack.findFirst.mockResolvedValue({ id: "trk" });
    db.ministry.findFirst.mockImplementation(async ({ where }: { where: { slug?: string } }) => ({ id: "min-" + where.slug, name: where.slug }));
    invitations.deliver.mockResolvedValue({ previewUrl: "https://hml.example.test/ativar" });
    const created = await controller.createQaTesters(admin);
    expect(created.testOnly).toBe(true);
    expect(created.accounts).toHaveLength(8);
    expect(created.accounts.every(account => account.status === "ACTIVATION_REQUIRED")).toBe(true);

    db.user.findUnique.mockResolvedValue({
      id: "outra-conta", personId: "outra", status: "ACTIVE", passwordHash: "hash",
      grants: [],
    });
    const blocked = await controller.createQaTesters(admin);
    expect(blocked.accounts.every(account => account.status === "UNAVAILABLE")).toBe(true);

    db.user.findUnique.mockImplementation(async ({ where }: { where: { email: string } }) => {
      const slug = where.email.split(".")[3]?.split("@")[0];
      return {
        id: "qa_rf1_tester_user_" + slug, personId: "qa_rf1_tester_person_" + slug,
        status: "DISABLED", passwordHash: null,
        grants: [{ roleId: "role-test", organizationId: pilot.organizationId, churchId: pilot.churchId, ministryId: slug && ["louvor", "atmosfera", "homens"].includes(slug) ? "min-" + (slug === "louvor" ? "louvor-demo" : slug) : null }],
      };
    });
    db.accessInvitation.updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const resent = await controller.createQaTesters(admin);
    expect(resent.accounts.some(account => account.status === "ACTIVATION_REQUIRED")).toBe(true);
    delete process.env.IDBRF_RUNTIME_STAGE;
    delete process.env.F11_QA_TESTER_PASSWORD_ONLY;
    delete process.env.ACCESS_INVITE_DELIVERY;
  });

  it("recusa reenvio repetido dentro de um minuto e permite o seguinte", async () => {
    const { db, controller, invitations } = setup();
    db.user.findFirst = jest.fn().mockResolvedValue({
      id: "user-test",
      email: "person@example.test",
      status: "DISABLED",
      passwordHash: null,
      person: { displayName: "Pessoa de teste", email: "person@example.test" },
    });
    db.accessInvitation.findFirst = jest.fn()
      .mockResolvedValueOnce({ id: "recente" })
      .mockResolvedValueOnce(null);
    await expect(controller.resend(admin, "user-test")).rejects.toThrow(/minuto/);
    await expect(controller.resend(admin, "user-test")).resolves.toMatchObject({ sent: true });
    expect(invitations.deliver).toHaveBeenCalledTimes(1);
    expect(db.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        actorUserId: admin.userId,
        action: "access.invite.resend",
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      }),
    }));
  });

  it("troca o perfil de membro, recusa o próprio acesso e o convidado", async () => {
    const { db, controller, auth } = setup();
    const organizationAdmin = { ...admin, grants: [{ roleCode: "PLATFORM_ADMIN", organizationId: pilot.organizationId }] };
    const member = {
      personId: "person-alvo",
      grants: [{
        id: "grant-1", churchId: pilot.churchId, organizationId: pilot.organizationId, ministryId: null,
        role: { code: "MEMBRO" }, ministry: null,
      }],
      person: { rosterModuleLeaders: [] },
    };
    db.user.findFirst.mockResolvedValue(member);
    await expect(controller.changeProfile(admin, admin.userId, { grantId: "grant-1", profile: { role: "SECRETARIA" } }))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.changeProfile(admin, "user-alvo", {})).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.changeProfile(admin, "user-alvo", { profile: { role: "SECRETARIA" } })).resolves.toEqual({ changed: true });
    expect(db.grant.create).toHaveBeenCalled();
    expect(db.authSession.updateMany).toHaveBeenCalled();
    expect(db.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: "access.profile.change" }),
    }));

    db.user.findFirst.mockResolvedValueOnce(null);
    await expect(controller.changeProfile(admin, "sumiu", { profile: { role: "MEMBRO" } })).rejects.toBeInstanceOf(NotFoundException);
    db.user.findFirst.mockResolvedValue({
      ...member,
      grants: [{ ...member.grants[0], role: { code: "CONVIDADO" } }],
    });
    await expect(controller.changeProfile(admin, "user-alvo", { profile: { role: "MEMBRO" } })).rejects.toBeInstanceOf(ForbiddenException);

    db.user.findFirst.mockResolvedValue(member);
    await expect(controller.changeProfile(admin, "user-alvo", {
      grantId: "grant-1", profile: { role: "MEMBRO" },
    })).resolves.toEqual({ changed: false });
    await expect(controller.changeProfile(admin, "user-alvo", { grantId: "outro" })).rejects.toBeInstanceOf(ConflictException);

    db.user.findFirst.mockResolvedValue({
      personId: "person-alvo",
      grants: [{
        id: "grant-titular", churchId: pilot.churchId, organizationId: pilot.organizationId, ministryId: "min-1",
        role: { code: "LIDER_MINISTERIO" }, ministry: { name: "Louvor", leaderPersonId: "person-alvo" },
      }],
      person: { rosterModuleLeaders: [] },
    });
    await expect(controller.changeProfile(admin, "user-alvo", {
      grantId: "grant-titular", profile: { role: "MEMBRO" },
    })).rejects.toBeInstanceOf(ForbiddenException);

    db.user.findFirst.mockResolvedValue({
      ...member,
      grants: [{ ...member.grants[0], id: "grant-admin", role: { code: "PLATFORM_ADMIN" } }],
    });
    await expect(controller.changeProfile(admin, "user-alvo", { grantId: "grant-admin", profile: { role: "MEMBRO" } }))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.changeProfile(organizationAdmin, "user-alvo", { profile: { role: "PLATFORM_ADMIN" } }))
      .resolves.toEqual({ changed: true });
    expect(auth.requireRecentMfa).toHaveBeenCalledWith(organizationAdmin);

    db.ministry.findFirst.mockResolvedValue({ slug: "atmosfera", leaderPersonId: "responsavel" });
    db.ministryRosterModule.findFirst.mockResolvedValue({ id: "recepcao" });
    db.user.findFirst.mockResolvedValue(member);
    await expect(controller.changeProfile(admin, "user-alvo", {
      profile: { role: "LIDER_MODULO", ministryId: "atmosfera", moduleId: "recepcao" },
    })).resolves.toEqual({ changed: true });
    expect(db.ministryRosterModuleLeader.upsert).toHaveBeenCalled();

    db.ministry.findFirst.mockResolvedValue({ slug: "louvor", leaderPersonId: "person-alvo" });
    db.grant.findFirst.mockClear();
    await expect(controller.changeProfile(admin, "user-alvo", {
      profile: { role: "LIDER_MINISTERIO", ministryId: "louvor" },
    })).resolves.toEqual({ changed: true });
    expect(db.grant.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ userId: "user-alvo", ministryId: "louvor" }),
    }));

    await expect(controller.changeProfile(admin, "user-alvo", {
      profile: { role: "LIDER_MODULO", ministryId: "louvor", moduleId: "voz" },
    })).rejects.toBeInstanceOf(ConflictException);

    db.ministry.findFirst.mockResolvedValue({ slug: "louvor", leaderPersonId: "responsavel" });
    await expect(controller.changeProfile(admin, "user-alvo", {
      profile: { role: "LIDER_MODULO", ministryId: "louvor", moduleId: "voz" },
    })).resolves.toEqual({ changed: true });

    await expect(controller.changeProfile(admin, "user-alvo", {
      profile: { role: "LIDER_MINISTERIO", ministryId: "louvor" },
    })).rejects.toBeInstanceOf(ConflictException);

    db.$transaction.mockRejectedValueOnce({ code: "P2034" });
    await expect(controller.changeProfile(admin, "user-alvo", { profile: { role: "TESOURARIA" } }))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it("concede o administrador, recusa duplicata e repete a transação serializável", async () => {
    const { db, controller, auth } = setup();
    const organizationAdmin = { ...admin, grants: [{ roleCode: "PLATFORM_ADMIN", organizationId: pilot.organizationId }] };
    await expect(controller.grantAdministrator(admin, "outra")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.grantAdministrator(organizationAdmin, organizationAdmin.userId)).rejects.toBeInstanceOf(ForbiddenException);
    db.user.findFirst.mockResolvedValueOnce(null);
    await expect(controller.grantAdministrator(organizationAdmin, "sumiu")).rejects.toBeInstanceOf(NotFoundException);
    db.role.findUnique.mockResolvedValueOnce(null);
    db.user.findFirst.mockResolvedValue({ id: "user-alvo" });
    await expect(controller.grantAdministrator(organizationAdmin, "user-alvo")).rejects.toBeInstanceOf(ServiceUnavailableException);

    db.role.findUnique.mockResolvedValue({ id: "role-admin" });
    db.grant.findFirst.mockResolvedValueOnce({ id: "ja-tem" });
    await expect(controller.grantAdministrator(organizationAdmin, "user-alvo")).resolves.toEqual({ granted: false });
    db.grant.findFirst.mockResolvedValue(null);
    await expect(controller.grantAdministrator(organizationAdmin, "user-alvo")).resolves.toEqual({ granted: true });
    expect(auth.requireRecentMfa).toHaveBeenCalled();
    expect(db.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: "access.administrator.grant" }),
    }));

    const conflict = new Prisma.PrismaClientKnownRequestError("serialização", { code: "P2034", clientVersion: "test" });
    db.$transaction.mockRejectedValueOnce(conflict).mockImplementationOnce(async (work: (tx: typeof db) => Promise<unknown>) => work(db));
    await expect(controller.grantAdministrator(organizationAdmin, "user-alvo")).resolves.toEqual({ granted: true });
  });

  it("envia a recuperação só para conta ativa com o mesmo e-mail da ficha", async () => {
    const { db, controller } = setup();
    db.user.findFirst.mockResolvedValue({
      id: "user-test", email: "person@example.test", status: "DISABLED", passwordHash: null,
      person: { displayName: "Pessoa de teste", email: "person@example.test" },
    });
    await expect(controller.resetPassword(admin, "user-test")).rejects.toBeInstanceOf(ConflictException);
    db.user.findFirst.mockResolvedValue({
      id: "user-test", email: "person@example.test", status: "ACTIVE", passwordHash: "hash",
      person: { displayName: "Pessoa de teste", email: "outro@example.test" },
    });
    await expect(controller.resetPassword(admin, "user-test")).rejects.toBeInstanceOf(BadRequestException);
    db.user.findFirst.mockResolvedValue({
      id: "user-test", email: "person@example.test", status: "ACTIVE", passwordHash: "hash",
      person: { displayName: "Pessoa de teste", email: "person@example.test" },
    });
    db.accessInvitation.findFirst.mockResolvedValue(null);
    await expect(controller.resetPassword(admin, "user-test")).resolves.toMatchObject({ sent: true });
    expect(db.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: "access.password.reset.request" }),
    }));
  });
});
