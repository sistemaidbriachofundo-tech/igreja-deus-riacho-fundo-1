import { ConflictException } from "@nestjs/common";
import {
  hashPassword,
  hashPasswordLegacySha256,
  verifyPassword,
  resolveJwtSecret,
  AuthService,
} from "./auth.service";
import {
  JWT_DEV_FALLBACK_SECRET,
  JWT_SECRET_MIN_LENGTH,
} from "./auth.constants";
import { createHmac } from "node:crypto";

describe("AuthService password helpers", () => {
  it("hashes and verifies Argon2id passwords", async () => {
    const hash = await hashPassword("admin");
    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword("admin", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });

  it("still verifies legacy sha256 demo hashes", async () => {
    const hash = hashPasswordLegacySha256("admin");
    expect(hash.startsWith("sha256:")).toBe(true);
    expect(await verifyPassword("admin", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });

  it("rejects missing or unknown hash schemes", async () => {
    expect(await verifyPassword("admin", null)).toBe(false);
    expect(await verifyPassword("admin", "bcrypt:xyz")).toBe(false);
  });

  it("rejects malformed argon2 and truncated sha256 hashes", async () => {
    expect(await verifyPassword("admin", "$argon2id$not-a-valid-phc")).toBe(
      false,
    );
    expect(await verifyPassword("admin", "sha256:abcd")).toBe(false);
  });
});

describe("AuthService registro de convidado", () => {
  const password = "Visitante-Forte-19";
  const created = {
    id: "userguest01", personId: "guestperson01", email: "novo.visitante@example.test",
    status: "ACTIVE", mfaRequired: false, passwordHash: "hash",
    grants: [{ organizationId: "org", churchId: "church", ministryId: null, role: { code: "CONVIDADO" } }],
    mfaFactors: [],
  };

  function service(person: { id: string } | null = null, fail?: unknown) {
    const tx = {
      person: { findFirst: jest.fn(async () => person) },
      role: { upsert: jest.fn(async () => ({ id: "role-convidado" })) },
      user: { create: jest.fn(async () => { if (fail) throw fail; return created; }) },
      auditLog: { create: jest.fn(async () => ({})) },
    };
    const prisma = { $transaction: jest.fn(async (run: (db: typeof tx) => Promise<unknown>) => run(tx)) };
    const pilot = { getPilotChurch: jest.fn(async () => ({ organizationId: "org", churchId: "church" })) };
    return new AuthService(prisma as never, pilot as never);
  }

  beforeAll(() => {
    process.env.JWT_SECRET = "unit-test-jwt-secret-32chars-ok!!";
    process.env.NODE_ENV = "test";
  });

  it("abre sessão sem MFA e recusa nome, senha, conta existente e chave repetida", async () => {
    const ok = service();
    const session = await ok.registerGuest({
      displayName: "  Ana  Visitante ", email: "Novo.Visitante@example.test", password, clientIp: "203.0.113.10",
    });
    expect(session.accessToken).toEqual(expect.any(String));
    expect(session.mfa.required).toBe(false);
    await expect(service().registerGuest({ displayName: " A ", email: "novo.visitante@example.test", password, clientIp: "203.0.113.10" })).rejects.toThrow(/nome/);
    await expect(service().registerGuest({ displayName: "Ana Visitante", email: "novo.visitante@example.test", password: "curta", clientIp: "203.0.113.10" })).rejects.toThrow(/política/);
    await expect(service({ id: "pessoa" }).registerGuest({
      displayName: "Ana Visitante", email: "novo.visitante@example.test", password, clientIp: "203.0.113.11",
    })).rejects.toBeInstanceOf(ConflictException);
    await expect(service(null, { code: "P2002" }).registerGuest({
      displayName: "Ana Visitante", email: "novo.visitante@example.test", password, clientIp: "203.0.113.12",
    })).rejects.toBeInstanceOf(ConflictException);
    await expect(service(null, new Error("banco")).registerGuest({
      displayName: "Ana Visitante", email: "novo.visitante@example.test", password, clientIp: "203.0.113.13",
    })).rejects.toThrow("banco");
  });
});

describe("resolveJwtSecret", () => {
  it("accepts strong secrets in any env", () => {
    const secret = "a".repeat(JWT_SECRET_MIN_LENGTH);
    expect(resolveJwtSecret(secret, "production")).toBe(secret);
    expect(resolveJwtSecret(secret, "development")).toBe(secret);
  });

  it("falls back in non-production when secret is missing or short", () => {
    expect(resolveJwtSecret(undefined, "development")).toBe(
      JWT_DEV_FALLBACK_SECRET,
    );
    expect(resolveJwtSecret("short", "test")).toBe(JWT_DEV_FALLBACK_SECRET);
  });

  it("rejects weak or missing secrets in production", () => {
    expect(() => resolveJwtSecret(undefined, "production")).toThrow(
      /JWT_SECRET/,
    );
    expect(() => resolveJwtSecret("short", "production")).toThrow(/JWT_SECRET/);
    expect(() =>
      resolveJwtSecret(JWT_DEV_FALLBACK_SECRET, "production"),
    ).toThrow(/desenvolvimento/);
  });
});

describe("AuthService JWT helpers", () => {
  const prismaStub = {} as ConstructorParameters<typeof AuthService>[0];
  const pilotStub = { getPilotChurch: jest.fn() } as never;
  const service = new AuthService(prismaStub, pilotStub);

  beforeAll(() => {
    process.env.JWT_SECRET = "unit-test-jwt-secret-32chars-ok!!";
    process.env.NODE_ENV = "test";
  });

  it("rejects a signed token that is not bound to a live session", async () => {
    const token = service.signAccessToken({
      sub: "user01",
      personId: "demoPersonRiacho01",
      email: "ana.demo@example.test",
      grants: [
        {
          roleCode: "SECRETARIA",
          organizationId: "org1",
          churchId: "ch1",
        },
      ],
    });

    await expect(service.verifyAccessToken(token)).rejects.toThrow(/Token JWT/);
  });

  it("rejects expired and non-expiring JWTs even with a valid HMAC signature", async () => {
    const valid = service.signAccessToken({
      sub: "user01", personId: "demoPersonRiacho01",
      email: "ana.demo@example.test", grants: [],
    });
    const [head, rawBody] = valid.split(".");
    const original = JSON.parse(Buffer.from(rawBody, "base64url").toString("utf8")) as Record<string, unknown>;
    const forge = (claims: Record<string, unknown>, encodedHead = head) => {
      const encodedBody = Buffer.from(JSON.stringify(claims)).toString("base64url");
      const value = encodedHead + "." + encodedBody;
      const signature = createHmac("sha256", process.env.JWT_SECRET!).update(value).digest("base64url");
      return value + "." + signature;
    };
    const noExpiration = { ...original };
    delete noExpiration.exp;
    await expect(service.verifyAccessToken(forge(noExpiration))).rejects.toThrow(/expiração/);
    await expect(service.verifyAccessToken(forge({ ...original, exp: 1 }))).rejects.toThrow(/expiração/);
    const noneHeader = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    await expect(service.verifyAccessToken(forge(original, noneHeader))).rejects.toThrow(/Algoritmo/);
  });

  it("rejects tampered token", async () => {
    const token = service.signAccessToken({
      sub: "user01",
      personId: "demoPersonRiacho01",
      email: "ana.demo@example.test",
      grants: [],
    });
    await expect(service.verifyAccessToken(`${token}x`)).rejects.toThrow();
  });
});

describe("AuthService login MFA hint", () => {
  const pilot = {
    organizationId: "org1",
    churchId: "ch1",
    organizationSlug: "igreja-de-deus",
    churchSlug: "riacho-fundo-1",
    churchName: "RF1",
  };

  beforeAll(() => {
    process.env.JWT_SECRET = "unit-test-jwt-secret-32chars-ok!!";
    process.env.NODE_ENV = "test";
  });

  it("withholds the JWT when MFA is required and enabled", async () => {
    const hash = await hashPassword("admin");
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: "u1",
          email: "ana.demo@example.test",
          personId: "demoPersonRiacho01",
          passwordHash: hash,
          status: "ACTIVE",
          mfaRequired: true,
          mfaFactors: [{ id: "f1", status: "ENABLED", secretCiphertext: "cipher" }],
          person: { id: "demoPersonRiacho01" },
          grants: [
            {
              organizationId: "org1",
              churchId: "ch1",
              ministryId: null,
              role: { code: "SECRETARIA" },
            },
          ],
        }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new AuthService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const result = await service.login({
      email: "ana.demo@example.test",
      password: "admin",
    });
    expect(result).not.toHaveProperty("accessToken");
    expect(result.mfa).toEqual({
      enabled: true,
      required: true,
      challengeRequired: true,
      enrollmentRequired: false,
      challengeId: expect.any(String),
      expiresInSeconds: 300,
      oidcLive: false,
    });
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "auth.mfa_challenge_issued",
          actorUserId: "u1",
          resourceType: "auth",
          metadata: expect.objectContaining({
            emailFingerprint: expect.any(String),
            mfaEnabled: true,
            mfaRequired: true,
          }),
        }),
      }),
    );
    const meta = (prisma.auditLog.create as jest.Mock).mock.calls[0][0].data
      .metadata as Record<string, unknown>;
    expect(meta).not.toHaveProperty("email");
    expect(meta).not.toHaveProperty("password");
  });

  it("returns challengeRequired false when MFA not required", async () => {
    const hash = await hashPassword("admin");
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: "u1",
          email: "bruno.demo@example.test",
          personId: "demoPersonBruno01",
          passwordHash: hash,
          status: "ACTIVE",
          mfaRequired: false,
          mfaFactors: [],
          person: { id: "demoPersonBruno01" },
          grants: [
            {
              organizationId: "org1",
              churchId: "ch1",
              ministryId: null,
              role: { code: "MEMBRO" },
            },
          ],
        }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new AuthService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const result = await service.login({
      email: "bruno.demo@example.test",
      password: "admin",
    });
    expect(result.mfa).toBeDefined();
    expect(result.mfa!.challengeRequired).toBe(false);
    expect(result.mfa!.enrollmentRequired).toBe(false);
    expect(result.mfa!.enabled).toBe(false);
    expect("accessToken" in result && result.accessToken).toBeTruthy();
  });

  it("audits failed login without leaking email plaintext", async () => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(null) },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new AuthService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.login({ email: "ghost@example.test", password: "x" }),
    ).rejects.toThrow(/Credenciais/);
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "auth.login_failed",
          actorUserId: null,
          metadata: expect.objectContaining({
            reason: "invalid_user",
            emailFingerprint: expect.any(String),
          }),
        }),
      }),
    );
  });
});

describe("AuthService refresh and switchChurch", () => {
  const pilot = {
    organizationId: "org1",
    churchId: "ch1",
    organizationSlug: "igreja-de-deus",
    churchSlug: "riacho-fundo-1",
    churchName: "Riacho Fundo I",
  };

  beforeAll(() => {
    process.env.JWT_SECRET = "unit-test-jwt-secret-32chars-ok!!";
    process.env.NODE_ENV = "test";
  });

  async function memberSession(
    grants: Array<{
      organizationId: string;
      churchId: string | null;
      ministryId: null;
      role: { code: string };
    }>,
    churches?: Record<string, { id: string; organizationId: string }>,
  ) {
    const passwordHash = await hashPassword("admin");
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: "user01",
          personId: "demoPersonRiacho01",
          email: "ana.demo@example.test",
          passwordHash,
          status: "ACTIVE",
          mfaRequired: false,
          mfaFactors: [],
          grants,
        }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
      church: {
        findUnique: jest.fn().mockImplementation(async ({ where }: { where: { id: string } }) =>
          churches?.[where.id] ?? null,
        ),
      },
    };
    const service = new AuthService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const login = await service.login({
      email: "ana.demo@example.test",
      password: "admin",
    });
    if (!("accessToken" in login)) {
      throw new Error("papel comum deveria receber sessão");
    }
    return { service, login };
  }

  it("refresh reloads grants and keeps active church when covered", async () => {
    const { service, login } = await memberSession([
      { organizationId: "org1", churchId: "ch1", ministryId: null, role: { code: "MEMBRO" } },
      { organizationId: "org1", churchId: "ch2", ministryId: null, role: { code: "MEMBRO" } },
    ], { ch2: { id: "ch2", organizationId: "org1" } });
    const moved = await service.switchChurch(login.user, "ch2");
    const pair = await service.refresh(moved.user);
    expect(pair.user.churchId).toBe("ch2");
    expect(pair.user.grants).toHaveLength(2);
    expect(pair.accessToken).toBeTruthy();
    await expect(service.verifyAccessToken(moved.accessToken)).rejects.toThrow(/Token JWT/);
  });

  it("switchChurch denies church without grant", async () => {
    const { service, login } = await memberSession(
      [{ organizationId: "org1", churchId: "ch1", ministryId: null, role: { code: "MEMBRO" } }],
      { ch2: { id: "ch2", organizationId: "org1" } },
    );
    await expect(service.switchChurch(login.user, "ch2")).rejects.toThrow(/grant/);
  });

  it("switchChurch issues new claims when an org-wide grant covers the target", async () => {
    const { service, login } = await memberSession(
      [{ organizationId: "org1", churchId: null, ministryId: null, role: { code: "MEMBRO" } }],
      { ch2: { id: "ch2", organizationId: "org1" } },
    );
    const pair = await service.switchChurch(login.user, "ch2");
    expect(pair.user.churchId).toBe("ch2");
    expect(pair.user.organizationId).toBe("org1");
  });

  it("refuses refresh when there is no live session", async () => {
    const service = new AuthService(
      { user: { findUnique: jest.fn() }, auditLog: { create: jest.fn() } } as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.refresh({
        userId: "user01",
        personId: "demoPersonRiacho01",
        email: "ana.demo@example.test",
        grants: [{ roleCode: "SECRETARIA", organizationId: "org1", churchId: "ch1" }],
      }),
    ).rejects.toThrow(/Token JWT/);
  });
});

