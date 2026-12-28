import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import type { AuthUser } from "../auth/types/auth-user";
import { defaultChurchLifeConfig } from "./church-life-config";
import { ChurchLifeService } from "./church-life.service";

const scope = { organizationId: "org", churchId: "church" };

function actor(role: string, personId = "person-1"): AuthUser {
  return {
    userId: "user-1",
    personId,
    email: `${role.toLowerCase()}@example.test`,
    organizationId: scope.organizationId,
    churchId: scope.churchId,
    grants: [{ roleCode: role, organizationId: scope.organizationId, churchId: scope.churchId }],
  };
}

function dbMock() {
  const posts: Array<Record<string, unknown>> = [];
  const contributions: Array<Record<string, unknown>> = [];
  const pulses: Array<Record<string, unknown>> = [];
  const rooms: Array<Record<string, unknown>> = [];
  const checkIns: Array<Record<string, unknown>> = [];
  const requests: Array<Record<string, unknown>> = [];
  return {
    posts, contributions, pulses, rooms, checkIns, requests,
    systemSettingRevision: { findFirst: jest.fn().mockResolvedValue(null) },
    churchLifePost: {
      findMany: jest.fn(async ({ where }: { where: { published?: boolean } }) =>
        posts.filter(item => where.published ? item.published : true)),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `post-${posts.length + 1}`, ...data };
        posts.push(row);
        return row;
      }),
      findFirst: jest.fn(async ({ where }: { where: { id: string } }) => posts.find(item => item.id === where.id) ?? null),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = posts.find(item => item.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
    },
    memberContribution: {
      findMany: jest.fn(async () => contributions),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `contrib-${contributions.length + 1}`, ...data };
        contributions.push(row);
        return row;
      }),
      findFirst: jest.fn(async ({ where }: { where: { id: string } }) => contributions.find(item => item.id === where.id) ?? null),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = contributions.find(item => item.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
    },
    memberPulseCheck: {
      findMany: jest.fn(async ({ where, include }: { where: { shareWithPastoral?: boolean; personId?: string }; include?: unknown }) => {
        const rows = pulses.filter(item => where.shareWithPastoral ? item.shareWithPastoral : item.personId ? item.personId === where.personId : true);
        return include ? rows.map(item => ({ ...item, person: { displayName: "Ana" } })) : rows;
      }),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `pulse-${pulses.length + 1}`, createdAt: new Date(), ...data };
        pulses.push(row);
        return row;
      }),
    },
    person: {
      findMany: jest.fn().mockResolvedValue([{ id: "child-1", displayName: "Lia" }]),
      findUnique: jest.fn().mockResolvedValue({ displayName: "Ana" }),
      findFirst: jest.fn().mockResolvedValue({ id: "child-1", legalGuardianPersonId: "person-1" }),
    },
    kidsCheckIn: {
      findMany: jest.fn(async () => checkIns.map(item => ({
        ...item,
        child: { displayName: "Lia" },
        room: { name: "Berçário" },
      }))),
      findFirst: jest.fn(async ({ where }: { where: { id?: string; childPersonId?: string; checkedOutAt?: null } }) => {
        if (where.id) return checkIns.find(item => item.id === where.id) ?? null;
        return checkIns.find(item => item.childPersonId === where.childPersonId && item.checkedOutAt == null) ?? null;
      }),
      count: jest.fn(async () => checkIns.filter(item => item.checkedOutAt == null).length),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `kid-${checkIns.length + 1}`, checkedOutAt: null, checkedInAt: new Date(), ...data };
        checkIns.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = checkIns.find(item => item.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
    },
    kidsRoom: {
      findMany: jest.fn(async () => rooms),
      findFirst: jest.fn(async ({ where }: { where: { id: string } }) => rooms.find(item => item.id === where.id) ?? null),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `room-${rooms.length + 1}`, active: true, ...data };
        rooms.push(row);
        return row;
      }),
    },
    supportRequest: {
      findMany: jest.fn(async () => requests),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `support-${requests.length + 1}`, ...data };
        requests.push(row);
        return row;
      }),
      findFirst: jest.fn(async ({ where }: { where: { id: string } }) => requests.find(item => item.id === where.id) ?? null),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = requests.find(item => item.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
    },
    churchReceivingAccount: {
      findMany: jest.fn().mockResolvedValue([{ id: "pix-1", displayName: "Igreja", pixKey: "igreja@example.test" }]),
      findFirst: jest.fn().mockResolvedValue({ id: "pix-1" }),
    },
    $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({
      systemSettingCatalog: { upsert: jest.fn() },
      systemSettingRevision: { updateMany: jest.fn(), create: jest.fn().mockResolvedValue({ id: "rev-1" }) },
      auditLog: { create: jest.fn() },
    })),
  };
}

describe("vida da igreja", () => {
  const pilot = { getPilotChurch: jest.fn().mockResolvedValue({ ...scope, churchName: "RF1" }) };

  it("publica no site só avisos, conteúdo e a chave PIX, sem dados de criança ou sentimento", async () => {
    const db = dbMock();
    db.posts.push({ id: "post-1", kind: "NOTICE", title: "Culto", body: "Domingo", published: true, mediaUrl: null, publishedAt: new Date() });
    const service = new ChurchLifeService(db as never, pilot as never);
    const published = await service.publicHub();
    expect(published.posts[0]?.title).toBe("Culto");
    expect(published.receivingAccounts[0]?.pixKey).toBe("igreja@example.test");
    expect(published).not.toHaveProperty("kids");
    expect(published).not.toHaveProperty("pulse");
    expect(db.person.findMany).not.toHaveBeenCalled();
  });

  it("mostra ao membro só o próprio histórico e a chave PIX ativa", async () => {
    const db = dbMock();
    const service = new ChurchLifeService(db as never, pilot as never);
    const hub = await service.hub(actor("MEMBRO"));
    expect(hub.personName).toBe("Ana");
    expect(hub.receivingAccounts[0]?.pixKey).toBe("igreja@example.test");
    expect(hub.desks.treasury).toBe(false);
    expect(hub.kids.children[0]?.displayName).toBe("Lia");
  });

  it("registra contribuição como informada e só a tesouraria confirma", async () => {
    const db = dbMock();
    const service = new ChurchLifeService(db as never, pilot as never);
    const informed = await service.informContribution(actor("MEMBRO"), {
      kind: "Dízimo", amountCents: 15000, receivingAccountId: "pix-1", note: "culto",
    });
    expect(informed.status).toBe("INFORMED");
    await expect(service.confirmContribution(actor("MEMBRO"), informed.id as string)).rejects.toBeInstanceOf(ForbiddenException);
    const confirmed = await service.confirmContribution(actor("TESOURARIA"), informed.id as string);
    expect(confirmed.status).toBe("CONFIRMED");
  });

  it("não envia à pastoral o sentimento que a pessoa não compartilhou", async () => {
    const db = dbMock();
    const service = new ChurchLifeService(db as never, pilot as never);
    await service.savePulse(actor("MEMBRO"), { mood: "cansado", note: "semana pesada", shareWithPastoral: false });
    await service.savePulse(actor("MEMBRO"), { mood: "precisa_conversar", shareWithPastoral: true });
    const desk = await service.desk(actor("PASTOR"));
    expect(desk.pulse).toHaveLength(1);
    expect(desk.pulse[0]?.mood).toBe("precisa_conversar");
    expect(desk.contributions).toHaveLength(0);
  });

  it("faz check-in da criança do responsável e exige o código na retirada", async () => {
    const db = dbMock();
    db.kidsRoom.findMany.mockResolvedValue([]);
    const service = new ChurchLifeService(db as never, pilot as never);
    const room = await service.saveRoom(actor("SECRETARIA"), { name: "Berçário", ageLabel: "0 a 2", capacity: 8 });
    const checkIn = await service.checkIn(actor("MEMBRO"), { childPersonId: "child-1", roomId: room.id });
    expect(checkIn.pickupCode).toMatch(/^\d{6}$/);
    await expect(service.checkOut(actor("MEMBRO"), checkIn.id as string, { pickupCode: "000000" }))
      .rejects.toBeInstanceOf(ForbiddenException);
    const closed = await service.checkOut(actor("MEMBRO"), checkIn.id as string, { pickupCode: checkIn.pickupCode });
    expect(closed.checkedOutAt).toBeInstanceOf(Date);
  });

  it("publica as regras da administração e recusa revisão antiga", async () => {
    const db = dbMock();
    const service = new ChurchLifeService(db as never, pilot as never);
    const saved = await service.saveConfig(actor("PLATFORM_ADMIN"), { config: defaultChurchLifeConfig(), expectedRevision: null });
    expect(saved.config.support).toBe(true);
    db.systemSettingRevision.findFirst.mockResolvedValue({ id: "rev-2", valueJson: defaultChurchLifeConfig() });
    await expect(service.saveConfig(actor("PLATFORM_ADMIN"), { config: defaultChurchLifeConfig(), expectedRevision: null }))
      .rejects.toBeInstanceOf(ConflictException);
    await expect(service.saveConfig(actor("MEMBRO"), { config: defaultChurchLifeConfig() }))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it("abre suporte e responde pela equipe", async () => {
    const db = dbMock();
    const service = new ChurchLifeService(db as never, pilot as never);
    await service.savePost(actor("PASTOR"), { kind: "NOTICE", title: "Culto", body: "Domingo às 18h.", published: true });
    const request = await service.openSupport(actor("MEMBRO"), { topic: "uso", body: "Como entro na célula?" });
    const answered = await service.replySupport(actor("SECRETARIA"), request.id as string, { reply: "Abra Vida da igreja e peça participação." });
    expect(answered.status).toBe("ANSWERED");
    await expect(service.informContribution(actor("MEMBRO"), { kind: "Outro", amountCents: 1000 }))
      .rejects.toBeInstanceOf(BadRequestException);
  });
});
