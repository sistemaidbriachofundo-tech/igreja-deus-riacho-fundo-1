import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { GroupsService } from "./groups.service";
import type { AuthUser } from "../auth/types/auth-user";

describe("GroupsService", () => {
  const pilot = {
    organizationId: "org1",
    churchId: "church-rf1",
    organizationSlug: "igreja-de-deus",
    churchSlug: "riacho-fundo-1",
    churchName: "Riacho Fundo I (demo)",
  };

  const secretaria: AuthUser = {
    userId: "u-sec",
    personId: "p-sec",
    email: "ana.demo@example.test",
    grants: [
      {
        roleCode: "PASTOR",
        organizationId: "org1",
        churchId: "church-rf1",
      },
    ],
  };

  const membro: AuthUser = {
    userId: "u-mem",
    personId: "p-mem",
    email: "bruno.demo@example.test",
    grants: [
      {
        roleCode: "MEMBRO",
        organizationId: "org1",
        churchId: "church-rf1",
      },
    ],
  };

  const now = new Date("2026-11-05T12:00:00Z");

  const groupRow = {
    id: "g1",
    organizationId: pilot.organizationId,
    churchId: pilot.churchId,
    name: "Célula Norte",
    leaderPersonId: "p-leader" as string | null,
    meetsAtHint: "Quarta 20h" as string | null,
    createdAt: now,
    updatedAt: now,
  };

  function withTx(tx: object) {
    return {
      $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) =>
        fn(tx),
      ),
    };
  }

  it("forbids MEMBRO from creating small groups", async () => {
    const service = new GroupsService(
      { $transaction: jest.fn() } as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.create(membro, { name: "Célula Norte" }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("creates small group for secretaria and audits", async () => {
    const tx = {
      smallGroup: {
        create: jest.fn().mockResolvedValue({
          ...groupRow,
          leaderPersonId: null,
          meetsAtHint: null,
        }),
      },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      person: { findFirst: jest.fn().mockResolvedValue({ id: "p-leader" }) },
      ...withTx(tx),
    };
    const service = new GroupsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );

    const result = await service.create(secretaria, {
      name: " Célula Norte ",
      leaderPersonId: "p-leader",
      meetsAtHint: " Quarta 20h ",
    });
    expect(result.id).toBe("g1");
    expect(result.name).toBe("Célula Norte");
    expect(tx.auditLog.create).toHaveBeenCalled();
  });

  it("rejects empty name and missing leader person", async () => {
    const prisma = {
      person: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(),
    };
    const service = new GroupsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.create(secretaria, { name: "  " }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.create(secretaria, {
        name: "Célula",
        leaderPersonId: "missing",
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("lists groups with members", async () => {
    const prisma = {
      smallGroup: {
        findMany: jest.fn().mockResolvedValue([
          {
            ...groupRow,
            members: [
              {
                id: "gm1",
                personId: "p1",
                role: "MEMBER",
                joinedAt: now,
              },
            ],
          },
        ]),
      },
    };
    const service = new GroupsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const result = await service.list(secretaria);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].members[0].joinedAt).toBe(now.toISOString());
  });

  it("forbids MEMBRO from listing", async () => {
    const service = new GroupsService(
      { smallGroup: { findMany: jest.fn() } } as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(service.list(membro)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it("adds member with role validation", async () => {
    const tx = {
      smallGroupMember: {
        create: jest.fn().mockResolvedValue({
          id: "gm1",
          groupId: "g1",
          personId: "p1",
          role: "LEADER",
          joinedAt: now,
        }),
      },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      smallGroup: { findFirst: jest.fn().mockResolvedValue(groupRow) },
      person: { findFirst: jest.fn().mockResolvedValue({ id: "p1" }) },
      ...withTx(tx),
    };
    const service = new GroupsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );

    await expect(
      service.addMember(secretaria, "g1", { personId: "p1", role: "BOSS" }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const result = await service.addMember(secretaria, "g1", {
      personId: "p1",
      role: "LEADER",
    });
    expect(result.role).toBe("LEADER");
    expect(result.joinedAt).toBe(now.toISOString());
  });

  it("defaults member role to MEMBER and 404s missing group", async () => {
    const tx = {
      smallGroupMember: {
        create: jest.fn().mockResolvedValue({
          id: "gm2",
          groupId: "g1",
          personId: "p1",
          role: "MEMBER",
          joinedAt: now,
        }),
      },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      smallGroup: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(groupRow),
      },
      person: { findFirst: jest.fn().mockResolvedValue({ id: "p1" }) },
      ...withTx(tx),
    };
    const service = new GroupsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );

    await expect(
      service.addMember(secretaria, "missing", { personId: "p1" }),
    ).rejects.toBeInstanceOf(NotFoundException);

    const result = await service.addMember(secretaria, "g1", {
      personId: "p1",
    });
    expect(result.role).toBe("MEMBER");
    expect(prisma.person.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: "p1", organizationId: "org1", status: "ACTIVE",
        OR: expect.arrayContaining([
          expect.objectContaining({ discipleshipEnrollments: { some: { status: "ACTIVE", track: { churchId: "church-rf1" } } } }),
        ]),
      }),
    }));
  });

  it("recusa pessoa de outra congregação e avisa quando ela já está no grupo", async () => {
    const tx = {
      smallGroupMember: { create: jest.fn().mockRejectedValue({ code: "P2002" }) },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      smallGroup: { findFirst: jest.fn().mockResolvedValue(groupRow) },
      person: { findFirst: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "p1" }) },
      ...withTx(tx),
    };
    const service = new GroupsService(prisma as never, { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never);
    await expect(service.addMember(secretaria, "g1", { personId: "fora" })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.smallGroupMember.create).not.toHaveBeenCalled();
    await expect(service.addMember(secretaria, "g1", { personId: "p1" })).rejects.toBeInstanceOf(ConflictException);
  });

  it("creates meeting with attendance", async () => {
    const tx = {
      groupMeeting: {
        create: jest.fn().mockResolvedValue({
          id: "meet1",
          groupId: "g1",
          occurredAt: now,
          notes: "ok",
          createdAt: now,
          attendances: [
            { id: "att1", personId: "p1", present: true },
            { id: "att2", personId: "p2", present: false },
          ],
        }),
      },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      smallGroup: { findFirst: jest.fn().mockResolvedValue(groupRow) },
      person: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: "p1" }, { id: "p2" }]),
      },
      ...withTx(tx),
    };
    const service = new GroupsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );

    const result = await service.createMeeting(secretaria, "g1", {
      occurredAt: "2026-11-05T20:00:00Z",
      notes: " ok ",
      attendance: [
        { personId: "p1" },
        { personId: "p2", present: false },
      ],
    });
    expect(result.id).toBe("meet1");
    expect(result.attendance).toHaveLength(2);
    expect(tx.auditLog.create).toHaveBeenCalled();
  });

  it("creates meeting without attendance", async () => {
    const tx = {
      groupMeeting: {
        create: jest.fn().mockResolvedValue({
          id: "meet2",
          groupId: "g1",
          occurredAt: now,
          notes: null,
          createdAt: now,
          attendances: [],
        }),
      },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      smallGroup: { findFirst: jest.fn().mockResolvedValue(groupRow) },
      person: { findMany: jest.fn() },
      ...withTx(tx),
    };
    const service = new GroupsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const result = await service.createMeeting(secretaria, "g1", {
      occurredAt: "2026-11-05T20:00:00Z",
    });
    expect(result.attendance).toEqual([]);
    expect(prisma.person.findMany).not.toHaveBeenCalled();
  });

  it("rejects invalid occurredAt and unknown attendance persons", async () => {
    const prisma = {
      smallGroup: { findFirst: jest.fn().mockResolvedValue(groupRow) },
      person: {
        findMany: jest.fn().mockResolvedValue([{ id: "p1" }]),
      },
      $transaction: jest.fn(),
    };
    const service = new GroupsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );

    await expect(
      service.createMeeting(secretaria, "g1", { occurredAt: "bad" }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.createMeeting(secretaria, "g1", {
        occurredAt: "2026-11-05T20:00:00Z",
        attendance: [{ personId: "p1" }, { personId: "p-missing" }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("builds operational frequency report without spiritual score", async () => {
    const prisma = {
      smallGroup: {
        findFirst: jest.fn().mockResolvedValue(groupRow),
        findMany: jest.fn().mockResolvedValue([
          {
            ...groupRow,
            members: [
              {
                personId: "p1",
                role: "MEMBER",
                joinedAt: now,
              },
              {
                personId: "p2",
                role: "LEADER",
                joinedAt: now,
              },
            ],
            meetings: [
              {
                id: "m1",
                occurredAt: now,
                attendances: [
                  { personId: "p1", present: true },
                  { personId: "p2", present: false },
                ],
              },
              {
                id: "m2",
                occurredAt: new Date("2026-11-12T20:00:00Z"),
                attendances: [
                  { personId: "p1", present: true },
                  { personId: "p2", present: true },
                ],
              },
            ],
          },
        ]),
      },
    };
    const service = new GroupsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );

    const result = await service.frequencyReport(secretaria, {
      from: "2026-11-01T00:00:00Z",
      to: "2026-11-30T23:59:59Z",
      groupId: "g1",
    });

    expect(result.spiritualScoreExcluded).toBe(true);
    expect(result.metric).toBe("operational_attendance");
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].meetingCount).toBe(2);
    expect(result.groups[0].presentCount).toBe(3);
    expect(result.groups[0].absentCount).toBe(1);
    expect(result.groups[0].presentRate).toBe(0.75);
    expect(result.groups[0].members).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          personId: "p1",
          presentCount: 2,
          absentCount: 0,
          presentRate: 1,
        }),
        expect.objectContaining({
          personId: "p2",
          presentCount: 1,
          absentCount: 1,
          presentRate: 0.5,
        }),
      ]),
    );
  });

  it("rejects inverted/invalid frequency range and forbids MEMBRO", async () => {
    const prisma = {
      smallGroup: { findFirst: jest.fn(), findMany: jest.fn() },
    };
    const service = new GroupsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );

    await expect(
      service.frequencyReport(secretaria, {
        from: "2026-12-01T00:00:00Z",
        to: "2026-11-01T00:00:00Z",
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.frequencyReport(secretaria, {
        from: "not-a-date",
        to: "2026-11-01T00:00:00Z",
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.frequencyReport(membro, {
        from: "2026-11-01T00:00:00Z",
        to: "2026-11-30T00:00:00Z",
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("uses default 30-day window when from/to omitted", async () => {
    const prisma = {
      smallGroup: {
        findMany: jest.fn().mockResolvedValue([
          {
            ...groupRow,
            members: [],
            meetings: [],
          },
        ]),
      },
    };
    const service = new GroupsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );

    const result = await service.frequencyReport(secretaria);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].presentRate).toBeNull();
    expect(result.groups[0].members).toEqual([]);
    const fromMs = Date.parse(result.from);
    const toMs = Date.parse(result.to);
    expect(toMs - fromMs).toBeGreaterThanOrEqual(29 * 24 * 60 * 60 * 1000);
  });

  it("404s frequency report for unknown groupId", async () => {
    const prisma = {
      smallGroup: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const service = new GroupsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.frequencyReport(secretaria, {
        groupId: "missing",
        from: "2026-11-01T00:00:00Z",
        to: "2026-11-30T00:00:00Z",
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("publica e despublica sem WhatsApp e só grava contato que normaliza", async () => {
    const tx = {
      smallGroup: { create: jest.fn().mockResolvedValue({ ...groupRow, publicListed: true, contactWhatsApp: null, meetingAddress: null, photoUrl: null }) },
      auditLog: { create: jest.fn() },
    };
    const prisma = { person: { findFirst: jest.fn() }, ...withTx(tx) };
    const service = new GroupsService(prisma as never, { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never);
    await service.create(secretaria, { name: "Grupo Centro", publicListed: true, contactWhatsApp: "" });
    expect(tx.smallGroup.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ publicListed: true, contactWhatsApp: null }),
    }));
    await expect(service.create(secretaria, { name: "Grupo Centro", contactWhatsApp: "não informado" }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(tx.smallGroup.create).toHaveBeenCalledTimes(1);

    const stored = {
      ...groupRow, meetingAddress: "QS 7, Riacho Fundo I", contactWhatsApp: "(61) 99999-0000",
      photoUrl: null, publicListed: true,
    };
    const editTx = {
      smallGroup: { update: jest.fn().mockResolvedValue({ ...stored, publicListed: false, contactWhatsApp: "5561999990000" }) },
      auditLog: { create: jest.fn() },
    };
    const editor = new GroupsService(
      { smallGroup: { findFirst: jest.fn().mockResolvedValue(stored) }, ...withTx(editTx) } as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await editor.edit(secretaria, "g1", { name: "Célula Norte", publicListed: false, contactWhatsApp: "(61) 99999-0000" });
    expect(editTx.smallGroup.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ publicListed: false, contactWhatsApp: "5561999990000" }),
    }));
    expect(editTx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ metadata: { name: "Célula Norte" } }),
    }));
    expect(JSON.stringify(editTx.auditLog.create.mock.calls)).not.toMatch(/99999|5561999990000|\(61\)/);
    expect(JSON.stringify(tx.auditLog.create.mock.calls)).not.toMatch(/contactWhatsApp|99999|5561/);
  });
});
