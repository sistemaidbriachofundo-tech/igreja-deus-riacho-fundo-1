import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { createHmac } from "crypto";
import { EventRegistrationsService } from "./event-registrations.service";
import type { AuthUser } from "../auth/types/auth-user";

describe("EventRegistrationsService", () => {
  const mockSecret = "fixture-only-payment-key-with-more-than-32-characters";

  beforeEach(() => {
    jest.replaceProperty(process, "env", { ...process.env, EVENT_PAYMENT_WEBHOOK_SECRET: mockSecret });
  });

  afterEach(() => jest.restoreAllMocks());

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
        roleCode: "SECRETARIA",
        organizationId: "org1",
        churchId: "church-rf1",
      },
    ],
  };

  it("busca ingresso e Pix somente para a pessoa da sessão e a congregação", async () => {
    const actor: AuthUser = {
      userId: "u-membro", personId: "p-membro", email: "membro@example.test",
      grants: [{ roleCode: "MEMBRO", organizationId: pilot.organizationId, churchId: pilot.churchId }],
    };
    const db = {
      person: { findFirst: jest.fn(async ({ where }: { where: { id: string } }) => ({ id: where.id })) },
      eventRegistration: { findFirst: jest.fn().mockResolvedValue({
        id: "r1", status: "PENDING_PAYMENT", checkInCode: "a".repeat(32),
        event: { status: "PUBLISHED", name: "Encontro" },
        paymentIntents: [{ amountCents: 1000, pixCopiaECola: "pix-da-inscricao", pixTxid: "ref" }],
      }) },
    };
    const service = new EventRegistrationsService(db as never, { getPilotChurch: async () => pilot } as never);
    await expect(service.getMyRegistration(actor, "r1")).resolves.toMatchObject({
      eventName: "Encontro", paymentIntent: { mode: "CHURCH_PIX", pixCopiaECola: "pix-da-inscricao" },
    });
    expect(db.eventRegistration.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "r1", registrantPersonId: actor.personId, organizationId: pilot.organizationId, churchId: pilot.churchId },
    }));
    db.eventRegistration.findFirst.mockResolvedValueOnce(null);
    await expect(service.getMyRegistration({ ...actor, personId: "outra-pessoa" }, "r1")).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.getMyRegistration({ ...actor, churchId: "outra-igreja" }, "r1")).rejects.toMatchObject({ status: 403 });
  });

  it.each(["PLATFORM_ADMIN", "PASTOR", "SECRETARIA"] as const)(
    "permite inscrição da própria pessoa quando o papel é %s",
    async (roleCode) => {
      const actor: AuthUser = {
        userId: "u-staff", personId: "p-staff", email: "staff@example.test",
        grants: [{ roleCode, organizationId: pilot.organizationId, churchId: pilot.churchId }],
      };
      const db = {
        person: { findFirst: jest.fn().mockResolvedValue({ id: actor.personId, displayName: "Equipe", isMinor: false }) },
        eventRegistration: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const service = new EventRegistrationsService(db as never, { getPilotChurch: async () => pilot } as never);
      await expect(service.listMyRegistrations(actor)).resolves.toMatchObject({
        profile: { name: "Equipe", email: actor.email },
        registrations: [],
      });
      expect(db.person.findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ id: actor.personId, status: "ACTIVE" }),
      }));
    },
  );

  it("recusa inscrição de papel sem vínculo de participante", async () => {
    const actor: AuthUser = {
      userId: "u-edit", personId: "p-edit", email: "editor@example.test",
      grants: [{ roleCode: "EDITOR_SITE", organizationId: pilot.organizationId, churchId: pilot.churchId }],
    };
    const service = new EventRegistrationsService({} as never, { getPilotChurch: async () => pilot } as never);
    await expect(service.listMyRegistrations(actor)).rejects.toMatchObject({
      status: 403,
      message: "É preciso estar vinculado a esta congregação.",
    });
  });

  const guest: AuthUser = {
    userId: "u-convidado", personId: "p-convidado", email: "convidado@example.test",
    grants: [{ roleCode: "CONVIDADO", organizationId: pilot.organizationId, churchId: pilot.churchId }],
  };

  function guestService(...[prisma, pilotService, mail]: ConstructorParameters<typeof EventRegistrationsService>) {
    return new EventRegistrationsService({
      person: { findFirst: jest.fn().mockResolvedValue({ id: guest.personId, isMinor: false }) },
      ...(prisma as object),
    } as never, pilotService, mail);
  }

  const now = new Date("2026-11-07T12:00:00Z");
  const event = {
    id: "e1",
    organizationId: pilot.organizationId,
    churchId: pilot.churchId,
    ministryId: "m-jovens" as string | null,
    name: "Retiro",
    slug: "retiro-demo",
    status: "PUBLISHED",
  };

  const modality = {
    id: "mod1",
    eventId: "e1",
    code: "individual",
    name: "Individual",
    kind: "INDIVIDUAL",
    capacity: 10,
    minPartySize: 1,
    maxPartySize: 1,
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
  };

  const lot = {
    id: "lot1",
    eventId: "e1",
    modalityId: "mod1",
    code: "lote1",
    name: "1º lote",
    capacity: 5,
    priceCents: 5000,
    currency: "BRL",
    opensAt: new Date("2026-01-01T00:00:00Z"),
    closesAt: new Date("2026-12-31T00:00:00Z"),
    status: "OPEN",
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
  };

  const registration = {
    id: "reg1",
    organizationId: pilot.organizationId,
    churchId: pilot.churchId,
    eventId: "e1",
    modalityId: "mod1",
    lotId: "lot1",
    lodgingOptionId: null as string | null,
    mealOptionId: null as string | null,
    transportOptionId: null as string | null,
    displayName: "Demo Participante",
    partySize: 1,
    isMinor: false,
    guardianDisplayName: null as string | null,
    guardianAuthStatus: "NOT_REQUIRED",
    guardianAuthorizedAt: null as Date | null,
    status: "PENDING_PAYMENT",
    paymentStatus: "PENDING",
    checkInCode: "abc123def4567890",
    checkedInAt: null as Date | null,
    cancelledAt: null as Date | null,
    createdAt: now,
    updatedAt: now,
  };

  function emptyResourceCatalog() {
    return {
      eventLodgingOption: { findMany: jest.fn().mockResolvedValue([]) },
      eventMealOption: { findMany: jest.fn().mockResolvedValue([]) },
      eventTransportOption: { findMany: jest.fn().mockResolvedValue([]) },
    };
  }

  function withTx(tx: object) {
    return {
      $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) =>
        fn(tx),
      ),
    };
  }

  it("creates modality and lot for staff", async () => {
    const tx = {
      eventModality: { create: jest.fn().mockResolvedValue(modality) },
      eventLot: { create: jest.fn().mockResolvedValue(lot) },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
      eventModality: { findFirst: jest.fn().mockResolvedValue(modality) },
      ...withTx(tx),
    };
    const service = new EventRegistrationsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );

    const mod = await service.createModality(secretaria, "e1", {
      code: "individual",
      name: "Individual",
      kind: "INDIVIDUAL",
      capacity: 10,
    });
    expect(mod.code).toBe("individual");
    expect(mod.remaining).toBe(10);

    const createdLot = await service.createLot(secretaria, "e1", {
      code: "lote1",
      name: "1º lote",
      modalityId: "mod1",
      capacity: 5,
      priceCents: 5000,
      status: "OPEN",
    });
    expect(createdLot.paymentMode).toBe("CHURCH_PIX");
    expect(createdLot.priceCents).toBe(5000);
  });

  it("rejects extra personal data on a guest registration", async () => {
    const service = guestService(
      {
        portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
      } as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.createMemberRegistration(guest, "retiro-demo", {
        displayName: "Demo",
        modalityId: "mod1",
        lotId: "lot1",
        email: "real@example.com",
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("requires guardianDisplayName when isMinor", async () => {
    const prisma = {
      portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
      eventModality: { findFirst: jest.fn().mockResolvedValue(modality) },
      eventLot: { findFirst: jest.fn().mockResolvedValue(lot) },
      ...emptyResourceCatalog(),
      eventRegistration: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { partySize: 0 } }),
      },
    };
    const service = guestService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.createMemberRegistration(guest, "retiro-demo", {
        displayName: "Menor Demo",
        modalityId: "mod1",
        lotId: "lot1",
        isMinor: true,
      }),
    ).rejects.toThrow(/guardianDisplayName/);
  });

  it("creates paid registration as PENDING_PAYMENT with mock intent", async () => {
    const intent = {
      id: "pi1",
      status: "PENDING",
      amountCents: 5000,
    };
    const tx = {
      eventRegistration: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { partySize: 0 } }),
        create: jest.fn().mockResolvedValue(registration),
      },
      eventPaymentIntent: { create: jest.fn().mockResolvedValue(intent) },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
      eventModality: { findFirst: jest.fn().mockResolvedValue(modality) },
      eventLot: { findFirst: jest.fn().mockResolvedValue(lot) },
      ...emptyResourceCatalog(),
      eventRegistration: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { partySize: 0 } }),
      },
      ...withTx(tx),
    };
    const mail = { deliverOnce: jest.fn() };
    const service = guestService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
      mail as never,
    );
    const result = await service.createMemberRegistration(guest, "retiro-demo", {
      displayName: "Demo Participante",
      modalityId: "mod1",
      lotId: "lot1",
      isMinor: false,
      notificationEmail: "inscrito@example.test",
    });
    expect(result.status).toBe("PENDING_PAYMENT");
    expect(mail.deliverOnce).not.toHaveBeenCalled();
    expect(result.paymentIntent?.mode).toBe("MOCK_ONLY");
    expect(result.paymentIntent?.id).toBe("pi1");
    expect(tx.eventRegistration.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ registrantPersonId: guest.personId }),
    }));
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ actorUserId: guest.userId, action: "event_registration.create_member" }),
    }));
  });

  it("confirms mock webhook and replays idempotently", async () => {
    const intentRow = {
      id: "pi1",
      organizationId: pilot.organizationId,
      churchId: pilot.churchId,
      eventId: "e1",
      registrationId: "reg1",
      status: "PENDING",
      providerRef: "mock_x",
      registration: { ...registration },
    };
    const confirmedReg = {
      ...registration,
      status: "CONFIRMED",
      paymentStatus: "CONFIRMED_MOCK",
    };
    const tx = {
      eventPaymentWebhookReceipt: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
      },
      eventPaymentIntent: {
        update: jest.fn().mockResolvedValue({
          ...intentRow,
          status: "CONFIRMED_MOCK",
        }),
      },
      eventRegistration: {
        update: jest.fn().mockResolvedValue(confirmedReg),
      },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      eventPaymentWebhookReceipt: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({
            paymentIntentId: "pi1",
            resultStatus: "CONFIRMED_MOCK",
          }),
      },
      eventPaymentIntent: {
        findFirst: jest.fn().mockResolvedValue(intentRow),
        findUnique: jest.fn().mockResolvedValue({
          ...intentRow,
          registration: confirmedReg,
        }),
      },
      ...withTx(tx),
    };
    const service = new EventRegistrationsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );

    const idem = "idem-key-001";
    const status = "CONFIRMED_MOCK" as const;
    const canonical = `${idem}:pi1:${status}`;
    const signature = createHmac("sha256", mockSecret)
      .update(canonical)
      .digest("hex");

    const first = await service.handleMockPaymentWebhook({
      signatureHeader: signature,
      idempotencyKey: idem,
      paymentIntentId: "pi1",
      status,
    });
    expect(first.idempotentReplay).toBe(false);
    expect(first.resultStatus).toBe("CONFIRMED_MOCK");
    expect(first.registration?.status).toBe("CONFIRMED");

    const replay = await service.handleMockPaymentWebhook({
      signatureHeader: signature,
      idempotencyKey: idem,
      paymentIntentId: "pi1",
      status,
    });
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.resultStatus).toBe("CONFIRMED_MOCK");
  });

  it.each(["production", "missing-secret"])("blocks the mock payment endpoint before database access: %s", async mode => {
    if (mode === "production") process.env.IDBRF_RUNTIME_STAGE = "production";
    else delete process.env.EVENT_PAYMENT_WEBHOOK_SECRET;

    const service = new EventRegistrationsService({} as never, {} as never);
    await expect(service.handleMockPaymentWebhook({
      idempotencyKey: "payment-fixture-001",
      paymentIntentId: "fixture",
      status: "CONFIRMED_MOCK",
      signatureHeader: undefined,
    })).rejects.toBeInstanceOf(NotFoundException);
  });

  it("manually confirms a payment in production with the staff audit in the same transaction", async () => {
    process.env.IDBRF_RUNTIME_STAGE = "production";
    delete process.env.EVENT_PAYMENT_WEBHOOK_SECRET;
    const pendingRegistration = { ...registration, id: "reg1", eventId: event.id, status: "PENDING_PAYMENT" };
    const intent = { id: "pi-manual", status: "PENDING", registration: pendingRegistration, ...pilot, eventId: event.id };
    const tx = {
      eventPaymentWebhookReceipt: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn() },
      eventPaymentIntent: { update: jest.fn() },
      eventRegistration: { update: jest.fn().mockResolvedValue({ ...pendingRegistration, status: "CONFIRMED", paymentStatus: "CONFIRMED_MOCK" }) },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
      eventRegistration: { findFirst: jest.fn().mockResolvedValue(pendingRegistration) },
      eventPaymentIntent: { findFirst: jest.fn().mockResolvedValue(intent) },
      eventPaymentWebhookReceipt: { findUnique: jest.fn().mockResolvedValue(null) },
      ...withTx(tx),
    };
    const service = new EventRegistrationsService(prisma as never, { getPilotChurch: async () => pilot } as never);
    await expect(service.confirmManualPayment(secretaria, "reg1")).resolves.toMatchObject({ resultStatus: "CONFIRMED_MOCK" });
    expect(tx.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      actorUserId: secretaria.userId, action: "event_payment.manual_confirm",
    }) });
  });

  it("rejects webhook with bad signature", async () => {
    const service = new EventRegistrationsService(
      {} as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.handleMockPaymentWebhook({
        signatureHeader: "deadbeef",
        idempotencyKey: "idem-key-002",
        paymentIntentId: "pi1",
        status: "CONFIRMED_MOCK",
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("checks in confirmed registration and blocks pending payment", async () => {
    const confirmed = {
      ...registration,
      status: "CONFIRMED",
      paymentStatus: "CONFIRMED_MOCK",
    };
    const checked = {
      ...confirmed,
      status: "CHECKED_IN",
      checkedInAt: now,
    };
    const tx = {
      eventRegistration: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(checked),
      },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      eventRegistration: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(confirmed)
          .mockResolvedValueOnce(registration),
      },
      portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
      ...withTx(tx),
    };
    const service = new EventRegistrationsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const ok = await service.checkIn(secretaria, "reg1");
    expect(ok.status).toBe("CHECKED_IN");

    await expect(service.checkIn(secretaria, "reg1")).rejects.toThrow(
      /Pagamento pendente/,
    );
  });

  it("cancels registration and pending payment intents", async () => {
    const cancelled = {
      ...registration,
      status: "CANCELLED",
      paymentStatus: "CANCELLED",
      cancelledAt: now,
    };
    const tx = {
      $queryRaw: jest.fn(),
      eventRegistration: {
        findUniqueOrThrow: jest.fn().mockResolvedValue(registration),
        update: jest.fn().mockResolvedValue(cancelled),
      },
      eventPaymentIntent: { updateMany: jest.fn() },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      eventRegistration: { findFirst: jest.fn().mockResolvedValue(registration) },
      portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
      ...withTx(tx),
    };
    const service = new EventRegistrationsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const result = await service.cancel(secretaria, "reg1");
    expect(result.status).toBe("CANCELLED");
    expect(tx.eventPaymentIntent.updateMany).toHaveBeenCalled();
  });

  it("returns 404 for unknown public event slug", async () => {
    const service = guestService(
      {
        portalEvent: { findFirst: jest.fn().mockResolvedValue(null) },
      } as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.createMemberRegistration(guest, "inexistente", {
        displayName: "X",
        modalityId: "mod1",
        lotId: "lot1",
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("enforces modality capacity", async () => {
    const prisma = {
      portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
      eventModality: {
        findFirst: jest.fn().mockResolvedValue({ ...modality, capacity: 1 }),
      },
      eventLot: { findFirst: jest.fn().mockResolvedValue(lot) },
      ...emptyResourceCatalog(),
      eventRegistration: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { partySize: 1 } }),
      },
    };
    const service = guestService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.createMemberRegistration(guest, "retiro-demo", {
        displayName: "Demo",
        modalityId: "mod1",
        lotId: "lot1",
      }),
    ).rejects.toThrow(/capacidade da modalidade/);
  });

  function basePrisma(overrides: Record<string, unknown> = {}) {
    return {
      portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
      eventModality: { findFirst: jest.fn().mockResolvedValue(modality) },
      eventLot: { findFirst: jest.fn().mockResolvedValue(lot) },
      ...emptyResourceCatalog(),
      eventRegistration: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { partySize: 0 } }),
        findMany: jest.fn().mockResolvedValue([registration]),
        findFirst: jest.fn().mockResolvedValue(registration),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      ...overrides,
    };
  }

  it("rejects createModality validation errors", async () => {
    const prisma = basePrisma();
    const service = new EventRegistrationsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.createModality(secretaria, "e1", { code: "", name: "X" }),
    ).rejects.toThrow(/code e name/);
    await expect(
      service.createModality(secretaria, "e1", {
        code: "x",
        name: "X",
        kind: "NOPE" as never,
      }),
    ).rejects.toThrow(/kind inválido/);
    await expect(
      service.createModality(secretaria, "e1", {
        code: "x",
        name: "X",
        minPartySize: 3,
        maxPartySize: 1,
      }),
    ).rejects.toThrow(/party size/);
    await expect(
      service.createModality(secretaria, "e1", {
        code: "x",
        name: "X",
        capacity: 0,
      }),
    ).rejects.toThrow(/capacity/);
  });

  it("lists modalities and lots with remaining capacity", async () => {
    const prisma = {
      portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
      eventModality: { findMany: jest.fn().mockResolvedValue([modality]) },
      eventLot: { findMany: jest.fn().mockResolvedValue([lot]) },
      eventRegistration: {
        groupBy: jest
          .fn()
          .mockResolvedValueOnce([
            { modalityId: "mod1", _sum: { partySize: 2 } },
          ])
          .mockResolvedValueOnce([{ lotId: "lot1", _sum: { partySize: 1 } }])
          .mockResolvedValueOnce([
            { modalityId: "mod1", _sum: { partySize: 2 } },
          ])
          .mockResolvedValueOnce([{ lotId: "lot1", _sum: { partySize: 1 } }]),
      },
    };
    const service = new EventRegistrationsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const mods = await service.listModalities(secretaria, "e1");
    expect(mods.modalities[0].occupied).toBe(2);
    expect(mods.modalities[0].remaining).toBe(8);
    const lots = await service.listLots(secretaria, "e1");
    expect(lots.lots[0].occupied).toBe(1);
    expect(lots.lots[0].remaining).toBe(4);
  });

  it("rejects createLot validation errors", async () => {
    const prisma = basePrisma({
      eventModality: { findFirst: jest.fn().mockResolvedValue(null) },
    });
    const service = new EventRegistrationsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.createLot(secretaria, "e1", { code: "", name: "L" }),
    ).rejects.toThrow(/code e name/);
    await expect(
      service.createLot(secretaria, "e1", {
        code: "l",
        name: "L",
        priceCents: -1,
      }),
    ).rejects.toThrow(/priceCents/);
    await expect(
      service.createLot(secretaria, "e1", {
        code: "l",
        name: "L",
        capacity: 0,
      }),
    ).rejects.toThrow(/capacity/);
    await expect(
      service.createLot(secretaria, "e1", {
        code: "l",
        name: "L",
        modalityId: "missing",
      }),
    ).rejects.toThrow(/modalityId inválido/);
    await expect(
      service.createLot(secretaria, "e1", {
        code: "l",
        name: "L",
        status: "WEIRD" as never,
      }),
    ).rejects.toThrow(/status inválido/);
  });

  it("lists registrations for staff", async () => {
    const prisma = {
      portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
      eventRegistration: {
        findMany: jest.fn().mockResolvedValue([registration]),
      },
    };
    const service = new EventRegistrationsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const listed = await service.listRegistrations(secretaria, "e1");
    expect(listed.registrations).toHaveLength(1);
    expect(listed.registrations[0].id).toBe("reg1");
  });

  it("creates staff registration and rejects cancelled event", async () => {
    const freeLot = { ...lot, priceCents: 0 };
    const confirmed = {
      ...registration,
      status: "CONFIRMED",
      paymentStatus: "CONFIRMED_MOCK",
    };
    const tx = {
      eventRegistration: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { partySize: 0 } }),
        create: jest.fn().mockResolvedValue(confirmed),
      },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      portalEvent: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({ ...event, status: "CANCELLED" })
          .mockResolvedValueOnce(event),
      },
      eventModality: { findFirst: jest.fn().mockResolvedValue(modality) },
      eventLot: { findFirst: jest.fn().mockResolvedValue(freeLot) },
      ...emptyResourceCatalog(),
      eventRegistration: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { partySize: 0 } }),
      },
      ...withTx(tx),
    };
    const service = new EventRegistrationsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.createStaffRegistration(secretaria, "e1", {
        displayName: "Demo",
        modalityId: "mod1",
        lotId: "lot1",
      }),
    ).rejects.toThrow(/não aceita inscrição/);
    const ok = await service.createStaffRegistration(secretaria, "e1", {
      displayName: "Demo",
      modalityId: "mod1",
      lotId: "lot1",
    });
    expect(ok.status).toBe("CONFIRMED");
    expect(ok.paymentIntent).toBeNull();
  });

  it("returns public registration status and validates code", async () => {
    const prisma = {
      eventRegistration: {
        findFirst: jest.fn().mockResolvedValue({
          ...registration,
          event: { slug: "retiro-demo", name: "Retiro" },
        }),
      },
    };
    const service = new EventRegistrationsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(service.getPublicRegistrationStatus("short")).rejects.toThrow(
      /checkInCode/,
    );
    const status = await service.getPublicRegistrationStatus(
      "abc123def4567890",
    );
    expect(status.eventSlug).toBe("retiro-demo");
    expect(status).not.toHaveProperty("displayName");

    const missing = new EventRegistrationsService(
      {
        eventRegistration: { findFirst: jest.fn().mockResolvedValue(null) },
      } as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      missing.getPublicRegistrationStatus("abc123def4567890"),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("check-in edges: cancelled, already checked-in, bad code", async () => {
    const cancelled = { ...registration, status: "CANCELLED" };
    const already = {
      ...registration,
      status: "CHECKED_IN",
      paymentStatus: "CONFIRMED_MOCK",
      checkedInAt: now,
    };
    const confirmed = {
      ...registration,
      status: "CONFIRMED",
      paymentStatus: "CONFIRMED_MOCK",
    };
    const prisma = {
      eventRegistration: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(cancelled)
          .mockResolvedValueOnce(already)
          .mockResolvedValueOnce(confirmed),
      },
      portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
      ...withTx({}),
    };
    const service = new EventRegistrationsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(service.checkIn(secretaria, "reg1")).rejects.toThrow(
      /cancelada/,
    );
    const again = await service.checkIn(secretaria, "reg1");
    expect(again.status).toBe("CHECKED_IN");
    await expect(
      service.checkIn(secretaria, "reg1", "wrong-code"),
    ).rejects.toThrow(/não confere/);
  });

  it("returns the first committed check-in and skips a duplicate audit on concurrent requests", async () => {
    const confirmed = { ...registration, status: "CONFIRMED" };
    const checkedIn = { ...confirmed, status: "CHECKED_IN", checkedInAt: now };
    const tx = {
      eventRegistration: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(checkedIn),
      },
      auditLog: { create: jest.fn() },
    };
    const service = new EventRegistrationsService(
      {
        eventRegistration: { findFirst: jest.fn().mockResolvedValue(confirmed) },
        portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
        ...withTx(tx),
      } as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );

    const result = await service.checkIn(secretaria, "reg1", confirmed.checkInCode);

    expect(result.checkedInAt).toBe(now.toISOString());
    expect(tx.eventRegistration.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: "CONFIRMED" }) }),
    );
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("cancel is idempotent when already cancelled", async () => {
    const cancelled = {
      ...registration,
      status: "CANCELLED",
      paymentStatus: "CANCELLED",
      cancelledAt: now,
    };
    const prisma = {
      eventRegistration: { findFirst: jest.fn().mockResolvedValue(cancelled) },
      portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
    };
    const service = new EventRegistrationsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const result = await service.cancel(secretaria, "reg1");
    expect(result.status).toBe("CANCELLED");
  });

  it("webhook rejects missing key/signature/status and unknown intent", async () => {
    const service = new EventRegistrationsService(
      {
        eventPaymentIntent: { findFirst: jest.fn().mockResolvedValue(null) },
        eventPaymentWebhookReceipt: {
          findUnique: jest.fn().mockResolvedValue(null),
        },
      } as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.handleMockPaymentWebhook({
        signatureHeader: "x",
        idempotencyKey: "short",
        paymentIntentId: "pi1",
        status: "CONFIRMED_MOCK",
      }),
    ).rejects.toThrow(/Idempotency-Key/);
    await expect(
      service.handleMockPaymentWebhook({
        signatureHeader: undefined,
        idempotencyKey: "idem-key-003",
        paymentIntentId: "pi1",
        status: "CONFIRMED_MOCK",
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      service.handleMockPaymentWebhook({
        signatureHeader: "x",
        idempotencyKey: "idem-key-003",
        paymentIntentId: "pi1",
        status: "PENDING" as never,
      }),
    ).rejects.toThrow(/status mock/);

    const idem = "idem-key-404";
    const status = "FAILED_MOCK" as const;
    const signature = createHmac("sha256", mockSecret)
      .update(`${idem}:pi-missing:${status}`)
      .digest("hex");
    await expect(
      service.handleMockPaymentWebhook({
        signatureHeader: signature,
        idempotencyKey: idem,
        paymentIntentId: "pi-missing",
        status,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("webhook FAILED_MOCK keeps registration pending payment", async () => {
    const intentRow = {
      id: "pi1",
      organizationId: pilot.organizationId,
      churchId: pilot.churchId,
      eventId: "e1",
      registrationId: "reg1",
      status: "PENDING",
      providerRef: "mock_x",
      registration: { ...registration },
    };
    const failedReg = {
      ...registration,
      paymentStatus: "FAILED_MOCK",
      status: "PENDING_PAYMENT",
    };
    const tx = {
      eventPaymentWebhookReceipt: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
      },
      eventPaymentIntent: {
        update: jest.fn().mockResolvedValue({
          ...intentRow,
          status: "FAILED_MOCK",
        }),
      },
      eventRegistration: {
        update: jest.fn().mockResolvedValue(failedReg),
      },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      eventPaymentWebhookReceipt: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      eventPaymentIntent: {
        findFirst: jest.fn().mockResolvedValue(intentRow),
      },
      ...withTx(tx),
    };
    const service = new EventRegistrationsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const idem = "idem-fail-001";
    const status = "FAILED_MOCK" as const;
    const signature = createHmac("sha256", mockSecret)
      .update(`${idem}:pi1:${status}`)
      .digest("hex");
    const result = await service.handleMockPaymentWebhook({
      signatureHeader: signature,
      idempotencyKey: idem,
      paymentIntentId: "pi1",
      status,
      providerRef: "mock_fail",
    });
    expect(result.resultStatus).toBe("FAILED_MOCK");
    expect(result.registration?.status).toBe("PENDING_PAYMENT");
  });

  it("builds public catalog filtering closed window lots", async () => {
    const futureLot = {
      ...lot,
      id: "lot-future",
      opensAt: new Date("2099-01-01T00:00:00Z"),
      closesAt: null,
    };
    const pastLot = {
      ...lot,
      id: "lot-past",
      opensAt: new Date("2020-01-01T00:00:00Z"),
      closesAt: new Date("2020-02-01T00:00:00Z"),
    };
    const prisma = {
      eventModality: { findMany: jest.fn().mockResolvedValue([modality]) },
      eventLot: {
        findMany: jest.fn().mockResolvedValue([lot, futureLot, pastLot]),
      },
      eventLodgingOption: { findMany: jest.fn().mockResolvedValue([]) },
      eventMealOption: { findMany: jest.fn().mockResolvedValue([]) },
      eventTransportOption: { findMany: jest.fn().mockResolvedValue([]) },
      eventRegistration: {
        groupBy: jest.fn().mockResolvedValue([]),
      },
    };
    const service = new EventRegistrationsService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const catalog = await service.publicCatalogForEvent("e1");
    expect(catalog.paymentMode).toBe("MOCK_ONLY");
    expect(catalog.settlementPolicy?.kind).toBe("EXTERNAL_MANUAL");
    expect(catalog.rf022LodgingPending).toBe(false);
    expect(catalog.requiresGuardianAuthorizationForMinors).toBe(true);
    expect(catalog.lots.map((l: { id: string }) => l.id)).toEqual(["lot1"]);
    expect(catalog.modalities[0].remaining).toBe(10);
  });

  it("só indica inscrição aberta quando existe uma combinação disponível para o tamanho mínimo", async () => {
    const free = { ...lot, priceCents: 0, receivingAccount: null };
    const catalog = { modalities: [modality], lodgingOptions: [], mealOptions: [], transportOptions: [] };
    const prisma = {
      portalEvent: { findMany: jest.fn().mockResolvedValue([
        { ...catalog, id: "open", lots: [free] },
        { ...catalog, id: "no-lot", lots: [] },
        { ...catalog, id: "no-pix", lots: [{ ...lot, id: "paid", receivingAccount: { active: false } }] },
        { ...catalog, id: "full", lots: [{ ...free, id: "full-lot", capacity: 1 }] },
        { ...catalog, id: "no-resource", lots: [free], mealOptions: [{ id: "meal", capacity: 1 }] },
        { ...catalog, id: "no-pair", lots: [{ ...free, capacity: 1 }], modalities: [{ ...modality, minPartySize: 2 }] },
      ]) },
      eventRegistration: { groupBy: jest.fn().mockResolvedValue([
        { modalityId: "mod1", lotId: "full-lot", mealOptionId: "meal", _sum: { partySize: 1 } },
      ]) },
    };
    const service = new EventRegistrationsService(prisma as never, {} as never);
    expect(await service.openPublicRegistrationEvents(["open", "no-lot", "no-pix", "full", "no-resource", "no-pair"], now))
      .toEqual(new Set(["open"]));
    expect(prisma.eventRegistration.groupBy).toHaveBeenCalledTimes(1);
  });

  it("rejects guardian on adult and partySize out of range", async () => {
    const prisma = basePrisma();
    const service = guestService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.createMemberRegistration(guest, "retiro-demo", {
        displayName: "Adulto",
        modalityId: "mod1",
        lotId: "lot1",
        isMinor: false,
        guardianDisplayName: "Alguém",
      }),
    ).rejects.toThrow(/só é permitido para menores/);
    await expect(
      service.createMemberRegistration(guest, "retiro-demo", {
        displayName: "Demo",
        modalityId: "mod1",
        lotId: "lot1",
        partySize: 5,
      }),
    ).rejects.toThrow(/partySize/);
  });

  it("enforces lot capacity and closed/unavailable lots", async () => {
    const closedLot = { ...lot, status: "CLOSED" };
    const fullLot = { ...lot, capacity: 1 };
    const prismaClosed = basePrisma({
      eventLot: { findFirst: jest.fn().mockResolvedValue(closedLot) },
    });
    const serviceClosed = guestService(
      prismaClosed as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      serviceClosed.createMemberRegistration(guest, "retiro-demo", {
        displayName: "Demo",
        modalityId: "mod1",
        lotId: "lot1",
      }),
    ).rejects.toThrow(/lote fechado|indisponível/);

    const prismaFull = basePrisma({
      eventLot: { findFirst: jest.fn().mockResolvedValue(fullLot) },
      eventRegistration: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { partySize: 1 } }),
      },
    });
    const serviceFull = guestService(
      prismaFull as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      serviceFull.createMemberRegistration(guest, "retiro-demo", {
        displayName: "Demo",
        modalityId: "mod1",
        lotId: "lot1",
      }),
    ).rejects.toThrow(/capacidade do lote|capacidade da modalidade/);
  });

  it("requires lotId for public registration and rejects bad modality", async () => {
    const prisma = basePrisma({
      eventModality: { findFirst: jest.fn().mockResolvedValue(null) },
    });
    const service = guestService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.createMemberRegistration(guest, "retiro-demo", {
        displayName: "Demo",
        modalityId: "mod1",
      }),
    ).rejects.toThrow(/modalidade inválida|lotId/);

    const prismaLot = basePrisma();
    const serviceLot = guestService(
      prismaLot as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      serviceLot.createMemberRegistration(guest, "retiro-demo", {
        displayName: "Demo",
        modalityId: "mod1",
        lotId: undefined,
      }),
    ).rejects.toThrow(/lotId é obrigatório/);
  });

  it("404 when event missing for staff modality create", async () => {
    const service = new EventRegistrationsService(
      {
        portalEvent: { findFirst: jest.fn().mockResolvedValue(null) },
      } as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.createModality(secretaria, "missing", {
        code: "x",
        name: "X",
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("rejects invalid displayName/modalityId and lot window", async () => {
    const prisma = basePrisma({
      eventLot: {
        findFirst: jest.fn().mockResolvedValue({
          ...lot,
          opensAt: new Date("2099-01-01T00:00:00Z"),
        }),
      },
    });
    const service = guestService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.createMemberRegistration(guest, "retiro-demo", {
        displayName: "A",
        modalityId: "mod1",
        lotId: "lot1",
      }),
    ).rejects.toThrow(/displayName/);
    await expect(
      service.createMemberRegistration(guest, "retiro-demo", {
        displayName: "Demo",
        lotId: "lot1",
      }),
    ).rejects.toThrow(/modalityId/);
    await expect(
      service.createMemberRegistration(guest, "retiro-demo", {
        displayName: "Demo",
        modalityId: "mod1",
        lotId: "lot1",
      }),
    ).rejects.toThrow(/ainda não abriu/);
  });

  it("rejects invalid lot opensAt and mismatched modality on lot", async () => {
    const prisma = basePrisma({
      eventLot: {
        findFirst: jest.fn().mockResolvedValue({
          ...lot,
          modalityId: "other-mod",
        }),
      },
    });
    const service = guestService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      service.createMemberRegistration(guest, "retiro-demo", {
        displayName: "Demo",
        modalityId: "mod1",
        lotId: "lot1",
      }),
    ).rejects.toThrow(/não pertence à modalidade/);

    const badDate = {
      ...basePrisma(),
      ...withTx({
        eventLot: { create: jest.fn() },
        auditLog: { create: jest.fn() },
      }),
    };
    const svcDate = new EventRegistrationsService(
      badDate as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      svcDate.createLot(secretaria, "e1", {
        code: "l2",
        name: "L2",
        opensAt: "not-a-date",
      }),
    ).rejects.toThrow(/opensAt inválido/);
  });

  it("404 when registration or parent event missing on check-in", async () => {
    const missingReg = new EventRegistrationsService(
      {
        eventRegistration: { findFirst: jest.fn().mockResolvedValue(null) },
      } as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      missingReg.checkIn(secretaria, "missing"),
    ).rejects.toBeInstanceOf(NotFoundException);

    const missingEvent = new EventRegistrationsService(
      {
        eventRegistration: {
          findFirst: jest.fn().mockResolvedValue(registration),
        },
        portalEvent: { findFirst: jest.fn().mockResolvedValue(null) },
      } as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(
      missingEvent.checkIn(secretaria, "reg1"),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("creates couple modality defaults and free public registration", async () => {
    const couple = {
      ...modality,
      id: "mod-couple",
      code: "casal",
      kind: "COUPLE",
      minPartySize: 2,
      maxPartySize: 2,
      capacity: null,
    };
    const freeLot = {
      ...lot,
      modalityId: "mod-couple",
      priceCents: 0,
      capacity: null,
    };
    const confirmed = {
      ...registration,
      modalityId: "mod-couple",
      partySize: 2,
      status: "CONFIRMED",
      paymentStatus: "CONFIRMED_MOCK",
    };
    const txCreate = {
      eventModality: {
        create: jest.fn().mockResolvedValue({
          ...couple,
          minPartySize: 2,
          maxPartySize: 2,
        }),
      },
      auditLog: { create: jest.fn() },
    };
    const prismaCreate = {
      portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
      ...withTx(txCreate),
    };
    const serviceCreate = new EventRegistrationsService(
      prismaCreate as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const mod = await serviceCreate.createModality(secretaria, "e1", {
      code: "casal",
      name: "Casal",
      kind: "COUPLE",
    });
    expect(mod.minPartySize).toBe(2);
    expect(mod.maxPartySize).toBe(2);
    expect(mod.remaining).toBeNull();

    const txReg = {
      eventRegistration: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { partySize: 0 } }),
        create: jest.fn().mockResolvedValue(confirmed),
      },
      eventParticipantTicket: { createMany: jest.fn() },
      auditLog: { create: jest.fn() },
    };
    const prismaReg = {
      portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
      eventModality: { findFirst: jest.fn().mockResolvedValue(couple) },
      eventLot: { findFirst: jest.fn().mockResolvedValue(freeLot) },
      ...emptyResourceCatalog(),
      eventRegistration: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { partySize: 0 } }),
      },
      ...withTx(txReg),
    };
    const serviceReg = guestService(
      prismaReg as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const result = await serviceReg.createMemberRegistration(guest, "retiro-demo", {
      displayName: "Casal Demo",
      modalityId: "mod-couple",
      lotId: "lot1",
      partySize: 2,
    });
    expect(result.status).toBe("CONFIRMED");
    expect(result.paymentIntent).toBeNull();
    expect(result.tickets.map(ticket => ticket.position)).toEqual([1, 2]);
    expect(new Set(result.tickets.map(ticket => ticket.code)).size).toBe(2);
    expect(txReg.eventParticipantTicket.createMany).toHaveBeenCalledTimes(1);
  });

  describe("RF-022 lodging/meal/transport + guardian authorization", () => {
    const lodgingOpt = {
      id: "lod1",
      eventId: "e1",
      code: "familia",
      name: "Quarto família",
      kind: "FAMILY",
      capacity: 4,
      sortOrder: 0,
      createdAt: now,
      updatedAt: now,
    };
    const mealOpt = {
      id: "meal1",
      eventId: "e1",
      code: "full",
      name: "Pensão completa",
      kind: "FULL_BOARD",
      capacity: 10,
      sortOrder: 0,
      createdAt: now,
      updatedAt: now,
    };
    const transportOpt = {
      id: "tr1",
      eventId: "e1",
      code: "bus",
      name: "Ônibus do evento",
      kind: "EVENT_BUS",
      capacity: 2,
      sortOrder: 0,
      createdAt: now,
      updatedAt: now,
    };

    it("creates and lists lodging/meal/transport options", async () => {
      const tx = {
        eventLodgingOption: { create: jest.fn().mockResolvedValue(lodgingOpt) },
        eventMealOption: { create: jest.fn().mockResolvedValue(mealOpt) },
        eventTransportOption: {
          create: jest.fn().mockResolvedValue(transportOpt),
        },
        auditLog: { create: jest.fn() },
      };
      const prisma = {
        portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
        eventLodgingOption: {
          findMany: jest.fn().mockResolvedValue([lodgingOpt]),
        },
        eventMealOption: { findMany: jest.fn().mockResolvedValue([mealOpt]) },
        eventTransportOption: {
          findMany: jest.fn().mockResolvedValue([transportOpt]),
        },
        eventRegistration: {
          groupBy: jest
            .fn()
            .mockResolvedValue([{ lodgingOptionId: "lod1", _sum: { partySize: 1 } }]),
        },
        ...withTx(tx),
      };
      // groupBy returns different shapes per field — simplify to empty for meal/transport lists
      (prisma.eventRegistration.groupBy as jest.Mock).mockResolvedValue([]);
      const service = new EventRegistrationsService(
        prisma as never,
        { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
      );

      const lod = await service.createLodgingOption(secretaria, "e1", {
        code: "familia",
        name: "Quarto família",
        kind: "FAMILY",
        capacity: 4,
      });
      expect(lod.kind).toBe("FAMILY");
      expect(lod.remaining).toBe(4);

      const meal = await service.createMealOption(secretaria, "e1", {
        code: "full",
        name: "Pensão completa",
        kind: "FULL_BOARD",
      });
      expect(meal.code).toBe("full");

      const tr = await service.createTransportOption(secretaria, "e1", {
        code: "bus",
        name: "Ônibus do evento",
        kind: "EVENT_BUS",
        capacity: 2,
      });
      expect(tr.kind).toBe("EVENT_BUS");

      const listed = await service.listLodgingOptions(secretaria, "e1");
      expect(listed.lodgingOptions).toHaveLength(1);
      await service.listMealOptions(secretaria, "e1");
      await service.listTransportOptions(secretaria, "e1");
    });

    it("rejects invalid resource option kinds and missing code", async () => {
      const prisma = basePrisma();
      const service = new EventRegistrationsService(
        prisma as never,
        { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
      );
      await expect(
        service.createLodgingOption(secretaria, "e1", { code: "", name: "X" }),
      ).rejects.toThrow(/code e name/);
      await expect(
        service.createLodgingOption(secretaria, "e1", {
          code: "x",
          name: "X",
          kind: "NOPE" as never,
        }),
      ).rejects.toThrow(/hospedagem inválido/);
      await expect(
        service.createMealOption(secretaria, "e1", {
          code: "x",
          name: "X",
          kind: "NOPE" as never,
        }),
      ).rejects.toThrow(/alimentação inválido/);
      await expect(
        service.createTransportOption(secretaria, "e1", {
          code: "x",
          name: "X",
          kind: "NOPE" as never,
        }),
      ).rejects.toThrow(/transporte inválido/);
      await expect(
        service.createLodgingOption(secretaria, "e1", {
          code: "x",
          name: "X",
          capacity: 0,
        }),
      ).rejects.toThrow(/capacity/);
    });

    it("requires resource options when catalog configured and enforces capacity", async () => {
      const prisma = {
        portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
        eventModality: { findFirst: jest.fn().mockResolvedValue(modality) },
        eventLot: { findFirst: jest.fn().mockResolvedValue(lot) },
        eventLodgingOption: {
          findMany: jest.fn().mockResolvedValue([lodgingOpt]),
        },
        eventMealOption: { findMany: jest.fn().mockResolvedValue([mealOpt]) },
        eventTransportOption: {
          findMany: jest.fn().mockResolvedValue([transportOpt]),
        },
        eventRegistration: {
          aggregate: jest.fn().mockResolvedValue({ _sum: { partySize: 0 } }),
        },
      };
      const service = guestService(
        prisma as never,
        { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
      );
      await expect(
        service.createMemberRegistration(guest, "retiro-demo", {
          displayName: "Demo",
          modalityId: "mod1",
          lotId: "lot1",
        }),
      ).rejects.toThrow(/hospedagem é obrigatória/);

      const prismaCap = {
        ...prisma,
        eventRegistration: {
          aggregate: jest.fn().mockResolvedValue({ _sum: { partySize: 2 } }),
        },
      };
      const serviceCap = guestService(
        prismaCap as never,
        { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
      );
      await expect(
        serviceCap.createMemberRegistration(guest, "retiro-demo", {
          displayName: "Demo",
          modalityId: "mod1",
          lotId: "lot1",
          lodgingOptionId: "lod1",
          mealOptionId: "meal1",
          transportOptionId: "tr1",
        }),
      ).rejects.toThrow(/capacidade de transporte esgotada/);
    });

    it("creates minor registration with PENDING guardian auth and blocks check-in", async () => {
      const minorReg = {
        ...registration,
        isMinor: true,
        guardianDisplayName: "Responsável Demo",
        guardianAuthStatus: "PENDING",
        lodgingOptionId: "lod1",
        mealOptionId: "meal1",
        transportOptionId: "tr1",
        status: "CONFIRMED",
        paymentStatus: "CONFIRMED_MOCK",
      };
      const guardianAuth = {
        id: "ga1",
        status: "PENDING",
        acknowledgmentText:
          "Autorização sintética de responsável para participação do menor no evento (sem PII real).",
        authorizedAt: null,
        revokedAt: null,
        guardianDisplayName: "Responsável Demo",
        createdAt: now,
        updatedAt: now,
      };
      const freeLot = { ...lot, priceCents: 0 };
      const tx = {
        eventRegistration: {
          aggregate: jest.fn().mockResolvedValue({ _sum: { partySize: 0 } }),
          create: jest.fn().mockResolvedValue(minorReg),
        },
        eventGuardianAuthorization: {
          create: jest.fn().mockResolvedValue(guardianAuth),
        },
        auditLog: { create: jest.fn() },
      };
      const prisma = {
        portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
        eventModality: { findFirst: jest.fn().mockResolvedValue(modality) },
        eventLot: { findFirst: jest.fn().mockResolvedValue(freeLot) },
        eventLodgingOption: {
          findMany: jest.fn().mockResolvedValue([lodgingOpt]),
        },
        eventMealOption: { findMany: jest.fn().mockResolvedValue([mealOpt]) },
        eventTransportOption: {
          findMany: jest.fn().mockResolvedValue([transportOpt]),
        },
        eventRegistration: {
          aggregate: jest.fn().mockResolvedValue({ _sum: { partySize: 0 } }),
          findFirst: jest.fn().mockResolvedValue(minorReg),
        },
        ...withTx(tx),
      };
      const service = guestService(
        prisma as never,
        { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
      );

      await expect(
        service.createMemberRegistration(guest, "retiro-demo", {
          displayName: "Menor Demo",
          modalityId: "mod1",
          lotId: "lot1",
          lodgingOptionId: "lod1",
          mealOptionId: "meal1",
          transportOptionId: "tr1",
          isMinor: true,
          guardianDisplayName: "Responsável Demo",
        }),
      ).rejects.toThrow(/guardianAcknowledged/);

      const created = await service.createMemberRegistration(guest, "retiro-demo", {
        displayName: "Menor Demo",
        modalityId: "mod1",
        lotId: "lot1",
        lodgingOptionId: "lod1",
        mealOptionId: "meal1",
        transportOptionId: "tr1",
        isMinor: true,
        guardianDisplayName: "Responsável Demo",
        guardianAcknowledged: true,
      });
      expect(created.guardianAuthStatus).toBe("PENDING");
      expect(created.guardianAuthorization?.status).toBe("PENDING");
      expect(created.lodgingOptionId).toBe("lod1");

      await expect(service.checkIn(secretaria, "reg1")).rejects.toThrow(
        /Autorização de responsável pendente/,
      );
    });

    it("authorizes guardian and allows check-in; idempotent AUTHORIZED", async () => {
      const pendingReg = {
        ...registration,
        isMinor: true,
        guardianDisplayName: "Responsável Demo",
        guardianAuthStatus: "PENDING",
        status: "CONFIRMED",
        paymentStatus: "CONFIRMED_MOCK",
      };
      const authRow = {
        id: "ga1",
        status: "PENDING",
        acknowledgmentText: "ack",
        authorizedAt: null as Date | null,
        authorizedByUserId: null as string | null,
        revokedAt: null as Date | null,
        guardianDisplayName: "Responsável Demo",
        createdAt: now,
        updatedAt: now,
      };
      const authorizedAuth = {
        ...authRow,
        status: "AUTHORIZED",
        authorizedAt: now,
        authorizedByUserId: secretaria.userId,
      };
      const authorizedReg = {
        ...pendingReg,
        guardianAuthStatus: "AUTHORIZED",
        guardianAuthorizedAt: now,
      };
      const checkedIn = {
        ...authorizedReg,
        status: "CHECKED_IN",
        checkedInAt: now,
      };

      const txAuth = {
        eventGuardianAuthorization: {
          findUnique: jest.fn().mockResolvedValue(authRow),
          update: jest.fn().mockResolvedValue(authorizedAuth),
        },
        eventRegistration: {
          update: jest.fn().mockResolvedValue(authorizedReg),
          findUniqueOrThrow: jest.fn().mockResolvedValue(authorizedReg),
        },
        auditLog: { create: jest.fn() },
      };
      const prismaAuth = {
        eventRegistration: {
          findFirst: jest.fn().mockResolvedValue(pendingReg),
          findUnique: jest.fn().mockResolvedValue({
            ...authorizedReg,
            partySize: 1,
            displayName: "Menor Demo",
            notificationEmail: null,
            checkInCode: "b".repeat(32),
            participantRoster: null,
            event: { name: "Retiro", ticketPolicy: "REGISTRATION" },
            tickets: [],
          }),
        },
        portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
        ...withTx(txAuth),
      };
      const serviceAuth = new EventRegistrationsService(
        prismaAuth as never,
        { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
      );
      const authResult = await serviceAuth.setGuardianAuthorization(
        secretaria,
        "reg1",
        { status: "AUTHORIZED" },
      );
      expect(authResult.guardianAuthStatus).toBe("AUTHORIZED");
      expect(authResult.guardianAuthorization?.status).toBe("AUTHORIZED");

      txAuth.eventGuardianAuthorization.findUnique.mockResolvedValue(
        authorizedAuth,
      );
      const replay = await serviceAuth.setGuardianAuthorization(
        secretaria,
        "reg1",
        { status: "AUTHORIZED" },
      );
      expect(replay.guardianAuthStatus).toBe("AUTHORIZED");
      expect(txAuth.eventGuardianAuthorization.update).toHaveBeenCalledTimes(1);

      await expect(
        serviceAuth.setGuardianAuthorization(secretaria, "reg1", {
          status: "NOPE" as never,
        }),
      ).rejects.toThrow(/AUTHORIZED ou REVOKED/);

      const txCheck = {
        eventRegistration: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue(checkedIn),
        },
        auditLog: { create: jest.fn() },
      };
      const prismaCheck = {
        eventRegistration: {
          findFirst: jest.fn().mockResolvedValue(authorizedReg),
        },
        portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
        ...withTx(txCheck),
      };
      const serviceCheck = new EventRegistrationsService(
        prismaCheck as never,
        { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
      );
      const cin = await serviceCheck.checkIn(secretaria, "reg1");
      expect(cin.status).toBe("CHECKED_IN");
    });

    it("rejects guardian authorization for adults and cancelled regs", async () => {
      const adult = { ...registration, isMinor: false };
      const serviceAdult = new EventRegistrationsService(
        {
          eventRegistration: { findFirst: jest.fn().mockResolvedValue(adult) },
          portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
        } as never,
        { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
      );
      await expect(
        serviceAdult.setGuardianAuthorization(secretaria, "reg1", {
          status: "AUTHORIZED",
        }),
      ).rejects.toThrow(/só se aplica a menores/);

      const cancelled = {
        ...registration,
        isMinor: true,
        guardianDisplayName: "R",
        status: "CANCELLED",
      };
      const serviceCancelled = new EventRegistrationsService(
        {
          eventRegistration: {
            findFirst: jest.fn().mockResolvedValue(cancelled),
          },
          portalEvent: { findFirst: jest.fn().mockResolvedValue(event) },
        } as never,
        { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
      );
      await expect(
        serviceCancelled.setGuardianAuthorization(secretaria, "reg1", {
          status: "AUTHORIZED",
        }),
      ).rejects.toThrow(/cancelada/);
    });

    it("exposes RF-022 fields on public catalog and status", async () => {
      const prisma = {
        eventModality: { findMany: jest.fn().mockResolvedValue([modality]) },
        eventLot: { findMany: jest.fn().mockResolvedValue([lot]) },
        eventLodgingOption: {
          findMany: jest.fn().mockResolvedValue([lodgingOpt]),
        },
        eventMealOption: { findMany: jest.fn().mockResolvedValue([mealOpt]) },
        eventTransportOption: {
          findMany: jest.fn().mockResolvedValue([transportOpt]),
        },
        eventRegistration: {
          groupBy: jest.fn().mockResolvedValue([]),
          findFirst: jest.fn().mockResolvedValue({
            ...registration,
            lodgingOptionId: "lod1",
            mealOptionId: "meal1",
            transportOptionId: "tr1",
            isMinor: true,
            guardianAuthStatus: "PENDING",
            event: { slug: "retiro-demo", name: "Retiro" },
          }),
        },
      };
      const service = new EventRegistrationsService(
        prisma as never,
        { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
      );
      const catalog = await service.publicCatalogForEvent("e1");
      expect(catalog.rf022LodgingPending).toBe(false);
      expect(catalog.requiresLodgingOption).toBe(true);
      expect(catalog.lodgingOptions[0].id).toBe("lod1");
      expect(catalog.mealOptions[0].id).toBe("meal1");
      expect(catalog.transportOptions[0].id).toBe("tr1");

      const status = await service.getPublicRegistrationStatus(
        "abc123def4567890",
      );
      expect(status.guardianAuthStatus).toBe("PENDING");
      expect(status.lodgingOptionId).toBe("lod1");
      expect(status).not.toHaveProperty("displayName");
    });
  });
});
