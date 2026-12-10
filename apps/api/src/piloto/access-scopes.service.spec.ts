import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { AccessScopesService } from "./access-scopes.service";
import type { AuthUser } from "../auth/types/auth-user";

const pilot = { organizationId: "org", churchId: "church", organizationSlug: "org", churchSlug: "sede", churchName: "Sede" };
const admin: AuthUser = {
  userId: "u-admin", personId: "p-admin", email: "admin@example.test",
  grants: [{ roleCode: "PLATFORM_ADMIN", organizationId: "org", churchId: "church" }],
};
const member: AuthUser = {
  userId: "u-membro", personId: "p-membro", email: "membro@example.test",
  grants: [{ roleCode: "MEMBRO", organizationId: "org", churchId: "church" }],
};

describe("AccessScopesService", () => {
  function service() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const prisma: any = {
      grant: {
        findMany: jest.fn(async () => [{ id: "grant-1", role: { code: "LIDER_MINISTERIO" } }]),
        findFirst: jest.fn(async () => ({ id: "grant-1" })),
      },
      accessScopeBinding: {
        findMany: jest.fn(async () => [{ id: "bind-1", grantId: "grant-1", kind: "MINISTRY", scopeId: "min-1" }]),
        findUnique: jest.fn(async () => ({ id: "bind-1", grantId: "grant-1" })),
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "bind-2", ...data })),
        delete: jest.fn(async () => ({})),
      },
      auditLog: { create: jest.fn(async () => ({})) },
      ministry: { count: jest.fn(async () => 1) },
      ministryRosterModule: { count: jest.fn(async () => 1) },
      smallGroup: { count: jest.fn(async () => 1) },
      discipleshipTrack: { count: jest.fn(async () => 1) },
    };
    const pilotService = { getPilotChurch: jest.fn(async () => pilot) };
    return { prisma, svc: new AccessScopesService(prisma as never, pilotService as never) };
  }

  it("lista vínculos e recusa quem não administra", async () => {
    const { svc } = service();
    const listed = await svc.list(admin, "u-alvo");
    expect(listed.bindings[0]).toMatchObject({ roleCode: "LIDER_MINISTERIO", kind: "MINISTRY" });
    await expect(svc.list(member, "u-alvo")).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("vincula ministério, módulo, grupo e trilha, e recusa escopo inválido ou duplicado", async () => {
    const { svc, prisma } = service();
    expect(await svc.bind(admin, { grantId: "grant-1", kind: "MINISTRY", scopeId: "min-1" })).toMatchObject({ id: "bind-2" });
    expect(await svc.bind(admin, { grantId: "grant-1", kind: "MODULE", scopeId: "mod-1" })).toMatchObject({ scopeId: "mod-1" });
    expect(await svc.bind(admin, { grantId: "grant-1", kind: "GROUP", scopeId: "grp-1" })).toMatchObject({ scopeId: "grp-1" });
    expect(await svc.bind(admin, { grantId: "grant-1", kind: "TRACK", scopeId: "trk-1" })).toMatchObject({ scopeId: "trk-1" });
    await expect(svc.bind(admin, { grantId: "grant-1", kind: "OUTRO", scopeId: "x" })).rejects.toBeInstanceOf(BadRequestException);
    prisma.grant.findFirst.mockResolvedValueOnce(null);
    await expect(svc.bind(admin, { grantId: "ausente", kind: "MINISTRY", scopeId: "min-1" })).rejects.toBeInstanceOf(NotFoundException);
    prisma.ministry.count.mockResolvedValueOnce(0);
    await expect(svc.bind(admin, { grantId: "grant-1", kind: "MINISTRY", scopeId: "fora" })).rejects.toBeInstanceOf(NotFoundException);
    prisma.accessScopeBinding.create.mockRejectedValueOnce({ code: "P2002" });
    await expect(svc.bind(admin, { grantId: "grant-1", kind: "MINISTRY", scopeId: "min-1" })).rejects.toBeInstanceOf(ConflictException);
    prisma.accessScopeBinding.create.mockRejectedValueOnce(new Error("falha"));
    await expect(svc.bind(admin, { grantId: "grant-1", kind: "MINISTRY", scopeId: "min-1" })).rejects.toThrow("falha");
  });

  it("remove o vínculo da própria congregação", async () => {
    const { svc, prisma } = service();
    expect(await svc.remove(admin, "bind-1")).toEqual({ removed: true });
    prisma.accessScopeBinding.findUnique.mockResolvedValueOnce(null);
    await expect(svc.remove(admin, "ausente")).rejects.toBeInstanceOf(NotFoundException);
    prisma.grant.findFirst.mockResolvedValueOnce(null);
    await expect(svc.remove(admin, "bind-1")).rejects.toBeInstanceOf(NotFoundException);
  });
});
