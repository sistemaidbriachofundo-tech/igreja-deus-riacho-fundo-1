import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { BusinessException } from "./common/business.exception";
import { hashPassword } from "./auth/auth.service";
import sharp from "sharp";
import { AccessActivationController, ChurchAccessController } from "./auth/church-access.controller";
import { AccessInvitationService, inviteEmailConfig } from "./auth/access-invitation.service";
import type { AuthUser } from "./auth/types/auth-user";
import { AccountController } from "./account/account.controller";
import { AccountService } from "./account/account.service";
import { InMemorySessionStore } from "./auth/session/session-store";
import { AuthClock } from "./auth/session/auth-clock";
import { detectProfileImage, normalizeProfilePhoto } from "./account/account-photo";
import { AdmissionDocumentsService } from "./admissions/admission-documents.service";
import { DiscipleshipService } from "./discipleship/discipleship.service";
import { CONNECTION_STAGES } from "./discipleship/connection-rules";
import { EventChurchPaymentService } from "./events/event-church-payment.service";
import { BirthdayNoticesService } from "./piloto/birthday-notices.service";
import { AccessScopesController } from "./piloto/access-scopes.controller";
import { MinistriesService } from "./ministries/ministries.service";
import { RosterNoticesService } from "./rosters/roster-notices.service";

const pilot = {
  organizationId: "org1",
  churchId: "church-rf1",
  organizationSlug: "igreja-de-deus",
  churchSlug: "riacho-fundo-1",
  churchName: "Riacho Fundo I (demo)",
};

const pastor: AuthUser = {
  userId: "u-pastor",
  personId: "p-pastor",
  email: "pastor.demo@example.test",
  organizationId: pilot.organizationId,
  churchId: pilot.churchId,
  grants: [{ roleCode: "PASTOR", organizationId: pilot.organizationId, churchId: pilot.churchId }],
};

const membro: AuthUser = {
  userId: "u-mem",
  personId: "p-mem",
  email: "bruno.demo@example.test",
  organizationId: pilot.organizationId,
  churchId: pilot.churchId,
  grants: [{ roleCode: "MEMBRO", organizationId: pilot.organizationId, churchId: pilot.churchId }],
};

const admin: AuthUser = {
  userId: "u-admin",
  personId: "p-admin",
  email: "platform.demo@example.test",
  organizationId: pilot.organizationId,
  churchId: pilot.churchId,
  grants: [{ roleCode: "PLATFORM_ADMIN", organizationId: pilot.organizationId, churchId: pilot.churchId }],
};

const secretaria: AuthUser = {
  userId: "u-sec",
  personId: "p-sec",
  email: "ana.demo@example.test",
  organizationId: pilot.organizationId,
  churchId: pilot.churchId,
  grants: [{ roleCode: "SECRETARIA", organizationId: pilot.organizationId, churchId: pilot.churchId }],
};

describe("lacunas de código novo", () => {
  const envSnapshot = { ...process.env };

  afterEach(() => {
    process.env = { ...envSnapshot };
  });

  it("o controller de escopos só encaminha a operação ao serviço", async () => {
    const scopes = {
      list: jest.fn().mockResolvedValue({ bindings: [] }),
      bind: jest.fn().mockResolvedValue({ id: "b1" }),
      remove: jest.fn().mockResolvedValue({ deleted: true }),
    };
    const controller = new AccessScopesController(scopes as never);
    const body = { grantId: "g1", kind: "MINISTRY" as const, scopeId: "m1" };
    await expect(controller.list(admin, "user-1")).resolves.toEqual({ bindings: [] });
    await expect(controller.bind(admin, body)).resolves.toEqual({ id: "b1" });
    await expect(controller.remove(admin, "b1")).resolves.toEqual({ deleted: true });
    expect(scopes.list).toHaveBeenCalledWith(admin, "user-1");
    expect(scopes.bind).toHaveBeenCalledWith(admin, body);
    expect(scopes.remove).toHaveBeenCalledWith(admin, "b1");
  });

  it("a conta recusa telefone ausente, foto vazia e devolve o JPEG privado", async () => {
    const account = {
      getProfile: jest.fn().mockResolvedValue({ email: membro.email }),
      updatePhone: jest.fn().mockResolvedValue({ phone: null }),
      changePassword: jest.fn().mockResolvedValue(undefined),
      replacePhoto: jest.fn().mockResolvedValue(undefined),
      readPhoto: jest.fn().mockResolvedValue(Buffer.from([0xff, 0xd8, 0xff])),
    };
    const controller = new AccountController(account as never);
    await expect(controller.me(membro)).resolves.toEqual({ email: membro.email });
    expect(() => controller.patch(membro, { phone: undefined })).toThrow(BusinessException);
    await expect(controller.patch(membro, { phone: null })).resolves.toEqual({ phone: null });
    await expect(controller.password(membro, { currentPassword: "atual", newPassword: "nova" })).resolves.toBeUndefined();
    await expect(controller.upload(membro, undefined)).rejects.toMatchObject({ response: { code: "ACCOUNT_PHOTO_REQUIRED" } });
    await expect(controller.upload(membro, { buffer: Buffer.alloc(0), size: 0 })).rejects.toMatchObject({
      response: { code: "ACCOUNT_PHOTO_REQUIRED" },
    });
    const huge = Buffer.alloc(8);
    await expect(controller.upload(membro, { buffer: huge, size: 5 * 1024 * 1024 + 1 })).rejects.toMatchObject({
      response: { code: "ACCOUNT_PHOTO_TOO_LARGE" },
    });
    await expect(controller.upload(membro, { buffer: Buffer.from("jpeg"), size: 4 })).resolves.toBeUndefined();
    const response = { setHeader: jest.fn() };
    const file = await controller.photo(membro, response as never);
    expect(response.setHeader).toHaveBeenCalledWith("Content-Type", "image/jpeg");
    expect(file.getStream()).toBeDefined();
  });

  it("a foto falsa e o arquivo vazio não entram na ficha", async () => {
    expect(detectProfileImage(Buffer.alloc(4))).toBeNull();
    await expect(normalizeProfilePhoto(Buffer.alloc(0))).rejects.toMatchObject({ response: { code: "ACCOUNT_PHOTO_REQUIRED" } });
    const fake = Buffer.alloc(32, 7);
    fake[0] = 0xff;
    fake[1] = 0xd8;
    fake[2] = 0xff;
    await expect(normalizeProfilePhoto(fake)).rejects.toMatchObject({ response: { code: "ACCOUNT_PHOTO_INVALID" } });
  });

  it("lista mentores, registra, busca e edita etapa da conexão", async () => {
    const tx = {
      discipleshipMentorRegistration: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      discipleshipTrackStage: {
        updateMany: jest.fn().mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: "stage-1", title: "Recepção", description: null, code: "recepcao", sortOrder: 1,
          createdAt: new Date("2026-11-01T00:00:00Z"), updatedAt: new Date("2026-11-01T00:00:00Z"),
        }),
      },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      discipleshipTrack: { findFirst: jest.fn().mockResolvedValue({ id: "t1", organizationId: pilot.organizationId, churchId: pilot.churchId }) },
      discipleshipMentorRegistration: { findMany: jest.fn().mockResolvedValue([{ person: { id: "mentor", displayName: "Mentora" } }]) },
      person: {
        findFirst: jest.fn().mockResolvedValue({ id: "mentor" }),
        findMany: jest.fn().mockResolvedValue([{ id: "ana", displayName: "Ana" }]),
      },
      $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    };
    const service = new DiscipleshipService(prisma as never, { getPilotChurch: async () => pilot } as never);
    await expect(service.listMentors(pastor, "t1")).resolves.toEqual({ mentors: [{ id: "mentor", displayName: "Mentora" }] });
    await expect(service.registerMentor(pastor, "t1", "mentor")).resolves.toEqual({ personId: "mentor" });
    expect(tx.auditLog.create).toHaveBeenCalled();
    tx.discipleshipMentorRegistration.createMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.registerMentor(pastor, "t1", "mentor")).resolves.toEqual({ personId: "mentor" });
    await expect(service.searchPeople(pastor, " a ")).resolves.toEqual({ people: [] });
    await expect(service.searchPeople(pastor, " Ana ")).resolves.toEqual({ people: [{ id: "ana", displayName: "Ana" }] });
    await expect(service.editStage(pastor, "t1", "stage-1", { title: "  ", description: "" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.editStage(pastor, "t1", "missing", { title: "Recepção", description: "" })).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.editStage(pastor, "t1", "stage-1", { title: "Recepção", description: "Chegada" })).resolves.toMatchObject({ id: "stage-1" });
  });

  it("reaproveita a trilha oficial quando a criação concorrente colide", async () => {
    const established = {
      id: "t1", organizationId: pilot.organizationId, churchId: pilot.churchId,
      name: "Trilha da Conexão", code: "conexao", description: null, createdAt: new Date(), updatedAt: new Date(),
    };
    const prisma = {
      discipleshipTrack: { findUnique: jest.fn().mockResolvedValueOnce(established).mockResolvedValueOnce(null) },
      $transaction: jest.fn().mockRejectedValue({ code: "P2002" }),
    };
    const service = new DiscipleshipService(prisma as never, { getPilotChurch: async () => pilot } as never);
    await expect(service.createTrack(pastor, { name: "Trilha da Conexão" })).resolves.toMatchObject({ id: "t1", code: "conexao" });
    await expect(service.createTrack(pastor, { name: "Trilha da Conexão" })).rejects.toEqual({ code: "P2002" });
  });

  it("matricula a própria pessoa na conexão e recusa trilha cancelada ou etapa fora de ordem", async () => {
    const stages = CONNECTION_STAGES.map((stage, index) => ({ ...stage, id: stage.code, sortOrder: index + 1 }));
    const enrollment = {
      id: "e1", trackId: "t1", personId: membro.personId, status: "ACTIVE",
      track: { id: "t1", name: "Trilha da Conexão", code: "conexao", organizationId: pilot.organizationId, churchId: pilot.churchId },
    };
    const tx = {
      discipleshipTrack: {
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
        findFirstOrThrow: jest.fn()
          .mockResolvedValueOnce({ id: "t1", stages: [] })
          .mockResolvedValueOnce({ id: "t1", stages: CONNECTION_STAGES.map(stage => ({ code: stage.code })) }),
      },
      discipleshipTrackStage: {
        createMany: jest.fn(),
        findMany: jest.fn().mockResolvedValue(stages),
        findFirst: jest.fn().mockResolvedValue(stages[0]),
      },
      discipleshipEnrollment: {
        createMany: jest.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 }),
        findUniqueOrThrow: jest.fn()
          .mockResolvedValueOnce({ id: "e1" })
          .mockResolvedValueOnce({ status: "CANCELLED" })
          .mockResolvedValue({ id: "e1", status: "PAUSED", trackId: "t1", personId: membro.personId }),
        findFirst: jest.fn().mockResolvedValue(enrollment),
        findMany: jest.fn().mockResolvedValue([]),
      },
      discipleshipProgressEvent: { findMany: jest.fn().mockResolvedValue([]), create: jest.fn() },
      admissionProtocol: { findFirst: jest.fn().mockResolvedValue(null) },
      auditLog: { create: jest.fn() },
      $queryRaw: jest.fn(),
    };
    const prisma = {
      person: { findFirst: jest.fn().mockResolvedValue({ id: membro.personId }) },
      discipleshipEnrollment: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: "cancelled" })
          .mockResolvedValue(enrollment),
      },
      discipleshipTrackStage: { findFirst: jest.fn().mockResolvedValue(stages[0]) },
      $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    };
    const service = new DiscipleshipService(prisma as never, { getPilotChurch: async () => pilot } as never);
    await expect(service.enrollInConnection({ ...membro, grants: [] })).rejects.toBeInstanceOf(ForbiddenException);
    prisma.person.findFirst.mockResolvedValueOnce(null);
    await expect(service.enrollInConnection(membro)).rejects.toBeInstanceOf(ForbiddenException);
    const opened = await service.enrollInConnection(membro);
    expect(opened).toMatchObject({ journey: null, canSelfEnroll: true });
    expect(tx.discipleshipTrackStage.createMany).toHaveBeenCalled();
    await expect(service.enrollInConnection(membro)).rejects.toBeInstanceOf(ConflictException);

    await expect(service.myConnectionJourney(membro)).resolves.toMatchObject({ journey: null, canSelfEnroll: false });

    await expect(service.recordProgress(pastor, "e1", { stageId: stages[0].id, kind: "COMPLETED" })).rejects.toMatchObject({
      response: { code: "CONNECTION_NOT_ACTIVE" },
    });
  });

  it("resume a jornada oficial e o progresso com modalidade de transferência", async () => {
    const stages = CONNECTION_STAGES.map((stage, index) => ({
      ...stage, id: stage.code, sortOrder: index + 1,
      createdAt: new Date("2026-11-01T00:00:00Z"), updatedAt: new Date("2026-11-01T00:00:00Z"),
    }));
    const journey = {
      id: "e1", status: "COMPLETED", mentor: null,
      track: { name: "Trilha da Conexão", code: "conexao", stages },
    };
    const prisma = {
      discipleshipEnrollment: {
        findMany: jest.fn().mockResolvedValue([journey]),
        findFirst: jest.fn().mockResolvedValue({
          ...journey, trackId: "t1", personId: membro.personId, mentorPersonId: null,
          startedAt: new Date("2026-11-01T00:00:00Z"), completedAt: new Date("2026-11-02T00:00:00Z"),
          createdAt: new Date("2026-11-01T00:00:00Z"), updatedAt: new Date("2026-11-02T00:00:00Z"),
          track: { id: "t1", organizationId: pilot.organizationId, churchId: pilot.churchId, name: "Trilha da Conexão", code: "conexao" },
        }),
      },
      discipleshipProgressEvent: { findMany: jest.fn().mockResolvedValue(stages.map(stage => ({
        stageId: stage.id, kind: "COMPLETED", recordedAt: new Date("2026-11-02T00:00:00Z"), createdAt: new Date("2026-11-02T00:00:00Z"),
        id: stage.id, enrollmentId: "e1", note: null, recordedByUserId: pastor.userId,
      }))) },
      discipleshipTrackStage: { findMany: jest.fn().mockResolvedValue(stages) },
      admissionProtocol: { findFirst: jest.fn().mockResolvedValue({ modality: "TRANSFERENCIA" }) },
    };
    const service = new DiscipleshipService(prisma as never, { getPilotChurch: async () => pilot } as never);
    const mine = await service.myConnectionJourney(membro);
    expect(mine.journey?.currentStageId).toBeNull();
    expect(mine.journey?.stages.some((stage: { waived: boolean }) => stage.waived)).toBe(true);
    const progress = await service.getProgress(pastor, "e1");
    expect(progress.currentStageId).toBeNull();
    expect(progress).toMatchObject({ enforceOrder: true, canComplete: true });
  });

  it("filtra a audiência de aniversário e registra aviso só no aplicativo", async () => {
    const birth = new Date("1990-12-04T12:00:00.000Z");
    const now = new Date("2026-12-04T15:00:00.000Z");
    const ana = {
      id: "ana", displayName: "Ana Exemplo", birthDate: birth, isMinor: false, legalGuardianPersonId: null,
      discipleshipEnrollments: [
        { status: "ACTIVE", trackId: "trilha", mentorPersonId: "mentor", track: { churchId: pilot.churchId } },
        { status: "ACTIVE", trackId: "fora", mentorPersonId: "outro", track: { churchId: "outra" } },
      ],
    };
    const prisma = {
      accessScopeBinding: { findMany: async () => [] },
      person: {
        findMany: async () => [ana, { ...ana, id: "sem-data", birthDate: null, displayName: "Sem data" }],
        findFirst: jest.fn(),
      },
      ministry: { findMany: async () => [] },
      smallGroup: { findMany: async () => [] },
      discipleshipEnrollment: { findMany: async () => [] },
      auditLog: { create: jest.fn(), findFirst: jest.fn().mockResolvedValue(null) },
      user: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const settings = { getBirthdayTimeZone: async () => "America/Sao_Paulo", getBirthdayHour: async () => "08:00" };
    const service = new BirthdayNoticesService(prisma as never, { getPilotChurch: async () => pilot } as never, settings as never);
    const audience = await service.audience(pastor, { exclusiveTrack: true, trackId: "trilha", mentorPersonId: "mentor" }, now);
    expect(audience.birthdays).toEqual([{ id: "ana", name: "Ana Exemplo", mentorPersonIds: ["mentor"] }]);
    await expect(service.audience(pastor, { exclusiveTrack: true, trackId: "ausente" }, now)).resolves.toMatchObject({ birthdays: [] });
    await expect(service.careToday({ ...pastor, personId: "" }, now)).resolves.toMatchObject({ birthdays: [] });
    await expect(service.careToday(pastor, now)).resolves.toMatchObject({ birthdays: [] });

    await expect(service.dispatchAppNotice(pastor, { personId: "qa_birthday_ana", message: "a" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.dispatchAppNotice(pastor, { personId: "qa_birthday_ana", message: "veja whatsapp" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.dispatchAppNotice(pastor, { personId: "qa_birthday_desconhecida", message: "Parabéns pelo dia" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.dispatchAppNotice(pastor, { personId: "qa_birthday_rita", message: "Parabéns pelo dia", recipientName: "Rita Exemplo (fixture sintética)" }, { ...process.env, WHATSAPP_FIXTURE_RUNTIME: "off" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.dispatchAppNotice(pastor, { personId: "qa_birthday_rita", message: "Parabéns pelo dia", recipientName: "Rita Exemplo (fixture sintética)" })).rejects.toBeInstanceOf(BadRequestException);
    const held = await service.dispatchAppNotice(pastor, { personId: "qa_birthday_ana", message: "Parabéns pelo dia", recipientName: "Ana Exemplo (fixture sintética)" }, { ...process.env, APP_NOTICE_DELIVERY: "noop" });
    expect(held.externalDelivery).toBe(false);
    expect(prisma.auditLog.create).toHaveBeenCalled();
  });

  it("não grava cumprimento quando o destinatário não confirma ou pausou avisos", async () => {
    const prisma = {
      accessScopeBinding: { findMany: async () => [] },
      person: { findFirst: jest.fn() },
      auditLog: { create: jest.fn(), findFirst: jest.fn().mockResolvedValue(null) },
      user: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const service = new BirthdayNoticesService(prisma as never, { getPilotChurch: async () => pilot } as never, {} as never);
    prisma.person.findFirst.mockResolvedValueOnce(null);
    await expect(service.dispatchAppNotice(pastor, { personId: "pessoa-real", message: "Parabéns pelo dia", recipientName: "Ana" })).rejects.toBeInstanceOf(NotFoundException);
    prisma.person.findFirst.mockResolvedValueOnce({
      displayName: "Ana Exemplo", isMinor: false, legalGuardianPersonId: null, communicationConsents: [],
    });
    await expect(service.dispatchAppNotice(pastor, { personId: "pessoa-real", message: "Parabéns pelo dia", recipientName: "outro nome" })).rejects.toBeInstanceOf(BadRequestException);
    prisma.person.findFirst.mockResolvedValueOnce({
      displayName: "Ana Exemplo", isMinor: true, legalGuardianPersonId: null,
      communicationConsents: [{ whatsappOptIn: false, revokedAt: new Date() }],
    });
    await expect(service.dispatchAppNotice(pastor, { personId: "pessoa-real", message: "Parabéns pelo dia", recipientName: "Ana Exemplo" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.latestAppReceipt(pastor, "pessoa-real")).resolves.toEqual({ receipt: null });
  });

  it("recusa senha repetida, foto de outra congregação e arquivo que não grava", async () => {
    const passwordHash = await hashPassword("SenhaAtual-9931");
    const records = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: membro.userId, email: membro.email, personId: membro.personId, passwordHash,
          person: {
            id: membro.personId, displayName: "Bruno", phone: null, status: "ACTIVE",
            organizationId: pilot.organizationId, homeChurchId: pilot.churchId, photoStorageKey: "antiga.jpg", photo: null,
          },
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      person: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      personPhoto: { upsert: jest.fn(), findUnique: jest.fn().mockResolvedValue(null) },
      authSession: { updateMany: jest.fn() },
      mfaChallenge: { updateMany: jest.fn() },
      auditLog: { create: jest.fn() },
    };
    const db = { ...records, $transaction: jest.fn(async (work: (tx: typeof records) => Promise<unknown>) => work(records)) };
    const storage = {
      buildPersonPhotoKey: jest.fn().mockReturnValue("nova.jpg"),
      put: jest.fn(),
      get: jest.fn().mockRejectedValue(new Error("ausente")),
      remove: jest.fn(),
    };
    const service = new AccountService(db as never, { getPilotChurch: async () => pilot } as never, storage as never, new InMemorySessionStore(new AuthClock()), {
      assertAllowed: jest.fn(), recordFailure: jest.fn(), reset: jest.fn(),
    });
    await expect(service.updatePhone(membro, null)).rejects.toBeInstanceOf(BusinessException);
    await expect(service.changePassword(membro, "SenhaAtual-9931", "SenhaAtual-9931")).rejects.toMatchObject({
      response: { code: "ACCOUNT_PASSWORD_REUSE" },
    });
    await expect(service.changePassword(membro, "SenhaAtual-9931", "GardeRio-9931_Forte")).rejects.toBeInstanceOf(ConflictException);
    await expect(service.replacePersonPhoto(membro, "outra", Buffer.from("x"))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.replacePersonPhoto(secretaria, "ausente", Buffer.from("x"))).rejects.toMatchObject({ response: { code: "PERSON_NOT_FOUND" } });
    await expect(service.readPhoto(membro)).rejects.toMatchObject({ response: { code: "ACCOUNT_PHOTO_MISSING" } });
  });

  it("a tesouraria não concilia crédito divergente, conta inativa ou receita ausente", async () => {
    const base = {
      id: "pi1", status: "PENDING", amountCents: 2500, registrationId: "reg1", receivingAccountId: "acc1",
      ledgerEntryId: null, bankCreditReference: null,
      registration: { id: "reg1", status: "PENDING_PAYMENT" },
      event: { id: "evt1", name: "Encontro", ministry: { slug: "louvor" } },
      receivingAccount: { id: "acc1", active: true, ledgerAccountId: "bank", ledgerAccount: { id: "bank", active: true } },
    };
    const findFirst = jest.fn();
    const db = {
      portalEvent: { findMany: jest.fn().mockResolvedValue([{ id: "evt1" }]) },
      eventPaymentIntent: { findMany: jest.fn().mockResolvedValue([]), findFirst },
      ledgerAccount: { findFirst: jest.fn().mockResolvedValue(null) },
      costCenter: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(),
    };
    const service = new EventChurchPaymentService(db as never, { getPilotChurch: async () => ({ organizationId: pilot.organizationId, churchId: pilot.churchId }) } as never);
    const treasury: AuthUser = { ...pastor, grants: [{ roleCode: "TESOURARIA", organizationId: pilot.organizationId, churchId: pilot.churchId }] };
    await expect(service.eventsForTreasury(treasury)).resolves.toEqual({ events: [{ id: "evt1" }] });
    await expect(service.pending(treasury, "evt1")).resolves.toEqual({ payments: [] });
    expect(service.pixFor({ pixKey: "tesouraria@example.test", merchantName: "Igreja", merchantCity: "BRASILIA", amountCents: 2500 }).txid).toHaveLength(16);

    findFirst.mockResolvedValueOnce(null);
    await expect(service.reconcile(treasury, "pi1", true, "PIX-001", 2500)).rejects.toBeInstanceOf(NotFoundException);
    findFirst.mockResolvedValueOnce({ ...base, bankCreditReference: "OUTRO-01", status: "CONFIRMED_PIX", ledgerEntryId: "entry" });
    await expect(service.reconcile(treasury, "pi1", true, "PIX-001", 2500)).rejects.toMatchObject({ response: { code: "BANK_CREDIT_REFERENCE_CHANGED" } });
    findFirst.mockResolvedValueOnce(base);
    await expect(service.reconcile(treasury, "pi1", true, "  ", 2500)).rejects.toMatchObject({ response: { code: "BANK_CREDIT_REFERENCE_REQUIRED" } });
    findFirst.mockResolvedValueOnce(base);
    await expect(service.reconcile(treasury, "pi1", true, "PIX-001", 100)).rejects.toMatchObject({ response: { code: "BANK_CREDIT_AMOUNT_MISMATCH" } });
    findFirst.mockResolvedValueOnce({ ...base, status: "EXPIRED" });
    await expect(service.reconcile(treasury, "pi1", true, "PIX-001", 2500)).rejects.toMatchObject({ response: { code: "PAYMENT_NOT_PENDING" } });
    findFirst.mockResolvedValueOnce({ ...base, registration: { status: "CONFIRMED" } });
    await expect(service.reconcile(treasury, "pi1", true, "PIX-001", 2500)).rejects.toMatchObject({ response: { code: "REGISTRATION_NOT_PENDING" } });
    findFirst.mockResolvedValueOnce({ ...base, receivingAccount: { ...base.receivingAccount, active: false } });
    await expect(service.reconcile(treasury, "pi1", true, "PIX-001", 2500)).rejects.toMatchObject({ response: { code: "RECEIVING_ACCOUNT_INACTIVE" } });
    findFirst.mockResolvedValueOnce(base);
    await expect(service.reconcile(treasury, "pi1", true, "PIX-001", 2500)).rejects.toMatchObject({ response: { code: "REVENUE_ACCOUNT_MISSING" } });
    db.ledgerAccount.findFirst.mockResolvedValue({ id: "revenue", active: true, type: "REVENUE" });
    findFirst.mockResolvedValueOnce(base);
    await expect(service.reconcile(treasury, "pi1", true, "PIX-001", 2500)).rejects.toMatchObject({ response: { code: "EVENT_COST_CENTER_MISSING" } });
    db.$transaction.mockRejectedValueOnce({ code: "P2002" });
    db.costCenter.findFirst.mockResolvedValue({ id: "cc" });
    findFirst.mockResolvedValueOnce(base);
    await expect(service.reconcile(treasury, "pi1", true, "PIX-001", 2500)).rejects.toMatchObject({ response: { code: "BANK_CREDIT_ALREADY_USED" } });
  });

  it("configura requisito documental e recusa duplicidade", async () => {
    const row = {
      id: "req1", modality: "BATISMO", code: "certidao", label: "Certidão", required: true, active: true, sortOrder: 1, updatedAt: new Date(),
    };
    const prisma = {
      admissionDocumentRequirement: {
        findMany: jest.fn().mockResolvedValue([row]),
        findFirst: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(row).mockResolvedValueOnce(null),
        create: jest.fn().mockResolvedValue(row),
        update: jest.fn().mockResolvedValue({ ...row, label: "Certidão atualizada" }),
      },
      auditLog: { create: jest.fn() },
    };
    const service = new AdmissionDocumentsService(prisma as never, { getPilotChurch: async () => pilot } as never, {} as never);
    await expect(service.listRequirements(secretaria)).resolves.toMatchObject({ requirements: [{ code: "certidao" }] });
    await expect(service.listRequirements(membro)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.createRequirement(secretaria, { modality: "", code: "certidao", label: "Certidão" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.createRequirement(secretaria, { modality: "BATISMO", code: "Certidão", label: "Certidão" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.createRequirement(secretaria, { modality: "BATISMO", code: "certidao", label: "Certidão", required: true, sortOrder: 1 })).resolves.toMatchObject({ code: "certidao" });
    await expect(service.createRequirement(secretaria, { modality: "BATISMO", code: "certidao", label: "Certidão" })).rejects.toBeInstanceOf(ConflictException);
    prisma.admissionDocumentRequirement.create.mockRejectedValueOnce({ code: "P2002" });
    prisma.admissionDocumentRequirement.findFirst.mockResolvedValueOnce(null);
    await expect(service.createRequirement(secretaria, { modality: "BATISMO", code: "certidao", label: "Certidão" })).rejects.toBeInstanceOf(ConflictException);
    await expect(service.patchRequirement(secretaria, "req1", {})).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.patchRequirement(secretaria, "ausente", { label: "Novo" })).rejects.toBeInstanceOf(NotFoundException);
    prisma.admissionDocumentRequirement.findFirst.mockResolvedValueOnce(row);
    await expect(service.patchRequirement(secretaria, "req1", { label: "Certidão atualizada", required: false, active: false, sortOrder: 2 })).resolves.toMatchObject({ label: "Certidão atualizada" });
  });

  it("não promove convite de teste para e-mail real e cobre ativação pública", async () => {
    process.env.IDBRF_RUNTIME_STAGE = "qa";
    process.env.ACCESS_INVITE_DELIVERY = "preview";
    process.env.ACCESS_INVITE_WEB_ORIGIN = "https://qa.example.test";
    delete process.env.EMAIL_TRANSPORT;
    const invitations = { accept: jest.fn().mockResolvedValue({ activated: true }), newToken: jest.fn() };
    const activation = new AccessActivationController(invitations as never);
    await activation.activate({ token: "a".repeat(43), password: "b".repeat(14) });
    await activation.reset({ token: "a".repeat(43), password: "b".repeat(14) });
    expect(invitations.accept).toHaveBeenLastCalledWith(expect.anything(), "PASSWORD_RESET");

    const controller = new ChurchAccessController({} as never, { getPilotChurch: async () => pilot } as never, invitations as never, { requireRecentMfa: jest.fn() } as never);
    await expect(controller.list(admin, "busca", "0", "")).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.create(admin, {
      personId: "p1", email: "pessoa.real@example.com", role: "MEMBRO",
    } as never)).rejects.toBeInstanceOf(BadRequestException);
    expect(inviteEmailConfig().preview).toBe(true);
  });

  it("marca testador sintético indisponível sem criar senha", async () => {
    process.env.IDBRF_RUNTIME_STAGE = "qa";
    process.env.F11_QA_TESTER_PASSWORD_ONLY = "true";
    process.env.ACCESS_INVITE_DELIVERY = "preview";
    process.env.ACCESS_INVITE_WEB_ORIGIN = "https://qa.example.test";
    delete process.env.EMAIL_TRANSPORT;
    const emails = new Map<string, { id: string; personId: string; status: string; passwordHash: string | null; grants: Array<{ roleId: string; organizationId: string; churchId: string; ministryId: string | null }> }>();
    emails.set("qa.rf1.tester.pastora@example.test", {
      id: "outro", personId: "outro", status: "DISABLED", passwordHash: null,
      grants: [],
    });
    emails.set("qa.rf1.tester.secretaria1@example.test", {
      id: "qa_rf1_tester_user_secretaria1", personId: "qa_rf1_tester_person_secretaria1", status: "ACTIVE", passwordHash: "hash",
      grants: [{ roleId: "role", organizationId: pilot.organizationId, churchId: pilot.churchId, ministryId: null }],
    });
    emails.set("qa.rf1.tester.secretaria2@example.test", {
      id: "qa_rf1_tester_user_secretaria2", personId: "qa_rf1_tester_person_secretaria2", status: "INVITED", passwordHash: null,
      grants: [{ roleId: "role", organizationId: pilot.organizationId, churchId: pilot.churchId, ministryId: null }],
    });
    emails.set("qa.rf1.tester.midia@example.test", {
      id: "qa_rf1_tester_user_midia", personId: "qa_rf1_tester_person_midia", status: "ACTIVE", passwordHash: "hash",
      grants: [{ roleId: "role", organizationId: pilot.organizationId, churchId: pilot.churchId, ministryId: null }],
    });
    const prisma = {
      role: { findUnique: jest.fn().mockResolvedValue({ id: "role" }) },
      ministry: { findFirst: jest.fn().mockResolvedValue(null) },
      discipleshipTrack: { findFirst: jest.fn().mockResolvedValue(null) },
      user: { findUnique: jest.fn(async ({ where }: { where: { email: string } }) => emails.get(where.email) ?? null) },
      $transaction: jest.fn(),
    };
    const controller = new ChurchAccessController(
      prisma as never,
      { getPilotChurch: async () => pilot } as never,
      { newToken: jest.fn().mockReturnValue({ token: "t", tokenHash: "h", expiresAt: new Date() }) } as never,
      { requireRecentMfa: jest.fn() } as never,
    );
    const report = await controller.createQaTesters(admin);
    const byRole = Object.fromEntries(report.accounts.map(account => [account.email, account.status]));
    expect(byRole["qa.rf1.tester.pastora@example.test"]).toBe("UNAVAILABLE");
    expect(byRole["qa.rf1.tester.secretaria1@example.test"]).toBe("ACTIVE");
    expect(byRole["qa.rf1.tester.secretaria2@example.test"]).toBe("UNAVAILABLE");
    expect(byRole["qa.rf1.tester.louvor@example.test"]).toBe("UNAVAILABLE");
    expect(byRole["qa.rf1.tester.mentor@example.test"]).toBe("UNAVAILABLE");
    expect(prisma.$transaction).not.toHaveBeenCalled();

    const listed = {
      $transaction: jest.fn(async (fn: (tx: {
        user: { findMany: jest.Mock };
      }) => Promise<unknown>) => fn({
        user: {
          findMany: jest.fn()
            .mockResolvedValueOnce([{ id: "u2", person: { displayName: "Bruno" } }])
            .mockResolvedValueOnce([{
              id: "u2", email: "bruno.demo@example.test", status: "DISABLED",
              accessInvitations: [{ sentAt: new Date(), consumedAt: null, revokedAt: null, expiresAt: new Date() }],
              person: { id: "p2", displayName: "Bruno", status: "ACTIVE", rosterModuleLeaders: [] },
              grants: [{
                id: "g", churchId: pilot.churchId, organizationId: pilot.organizationId, ministryId: null,
                role: { code: "MEMBRO" }, ministry: null,
              }],
            }]),
        },
      })),
    };
    const directory = new ChurchAccessController(listed as never, { getPilotChurch: async () => pilot } as never);
    const page = await directory.list(admin, "bru", "1", "DISABLED");
    expect(page.accounts[0]).toMatchObject({ invitationStatus: "INVITED", email: "bruno.demo@example.test" });
    listed.$transaction.mockImplementationOnce(async (fn: (tx: { user: { findMany: jest.Mock } }) => Promise<unknown>) => fn({
      user: {
        findMany: jest.fn()
          .mockResolvedValueOnce([{ id: "u2", person: { displayName: "Bruno" } }])
          .mockResolvedValueOnce([{
            id: "u2", email: "bruno.demo@example.test", status: "DISABLED",
            accessInvitations: [{ sentAt: null, consumedAt: null, revokedAt: null, expiresAt: new Date() }],
            person: { id: "p2", displayName: "Bruno", status: "ACTIVE", rosterModuleLeaders: [] },
            grants: [{
              id: "g", churchId: pilot.churchId, organizationId: pilot.organizationId, ministryId: null,
              role: { code: "MEMBRO" }, ministry: null,
            }],
          }]),
      },
    }));
    const pending = await directory.list(admin, "", "1", "DISABLED");
    expect(pending.accounts[0].invitationStatus).toBe("PENDING_EMAIL");
    expect(page.hasMore).toBe(false);
    await expect(directory.people(admin, "x".repeat(101))).rejects.toBeInstanceOf(BadRequestException);
    expect(JSON.stringify(report)).not.toContain("password");
  });

  it("recusa SMTP desligado, origem insegura e não chama a rede ao simular o convite", async () => {
    process.env.EMAIL_TRANSPORT = "smtp";
    process.env.SMTP_HOST = "smtp.example.test";
    process.env.SMTP_PORT = "587";
    process.env.SMTP_USER = "nao-responda@example.test";
    process.env.SMTP_FROM = "nao-responda@example.test";
    process.env.SMTP_PASSWORD = "fixture-only";
    process.env.SMTP_SEND_ENABLED = "0";
    process.env.ACCESS_INVITE_WEB_ORIGIN = "https://qa.example.test";
    expect(() => inviteEmailConfig()).toThrow(/SMTP/);

    process.env.EMAIL_TRANSPORT = "";
    process.env.ACCESS_INVITE_RESEND_API_KEY = "fixture-key";
    process.env.ACCESS_INVITE_FROM_EMAIL = "nao-responda@example.test";
    process.env.ACCESS_INVITE_WEB_ORIGIN = "http://qa.example.test";
    expect(() => inviteEmailConfig()).toThrow(/HTTPS/);
    process.env.ACCESS_INVITE_WEB_ORIGIN = "https://qa.example.test";
    process.env.ACCESS_INVITE_WEB_BASE_PATH = "sem-barra";
    expect(() => inviteEmailConfig()).toThrow(/Caminho base/);
    delete process.env.ACCESS_INVITE_WEB_BASE_PATH;

    const prisma = { accessInvitation: { update: jest.fn() } };
    const service = new AccessInvitationService(prisma as never);
    const original = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({ ok: true }) as unknown as typeof fetch;
    try {
      const sent = await service.deliver({
        inviteId: "invite-1", token: "t".repeat(43), email: "ana.demo@example.test", name: "Ana<Demo>",
      });
      expect(sent.sent).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith("https://api.resend.com/emails", expect.objectContaining({ method: "POST" }));
      const body = JSON.parse(String((global.fetch as jest.Mock).mock.calls[0][1].body));
      expect(body.html).toContain("Ana&lt;Demo&gt;");
      expect(body.to).toEqual(["ana.demo@example.test"]);
      (global.fetch as jest.Mock).mockRejectedValueOnce(new Error("rede"));
      await expect(service.deliver({
        inviteId: "invite-2", token: "t".repeat(43), email: "ana.demo@example.test", name: "Ana",
      })).rejects.toThrow(/conectar/);
      (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: false });
      await expect(service.deliver({
        inviteId: "invite-3", token: "t".repeat(43), email: "ana.demo@example.test", name: "Ana",
      })).rejects.toThrow(/recusou/);
    } finally {
      global.fetch = original;
    }
  });

  it("grava a foto normalizada e apaga o arquivo se a ficha não confirmar", async () => {
    const jpeg = await sharp({
      create: { width: 8, height: 8, channels: 3, background: { r: 9, g: 8, b: 7 } },
    }).jpeg().toBuffer();
    const records = {
      user: { findUnique: jest.fn().mockResolvedValue({
        id: membro.userId, email: membro.email, personId: membro.personId,
        person: {
          id: membro.personId, displayName: "Bruno", phone: null, status: "ACTIVE",
          organizationId: pilot.organizationId, homeChurchId: pilot.churchId, photoStorageKey: "antiga.jpg", photo: null,
        },
      }) },
      person: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      personPhoto: { upsert: jest.fn() },
      auditLog: { create: jest.fn() },
    };
    let fail = false;
    const db = {
      ...records,
      $transaction: jest.fn(async (work: (tx: typeof records) => Promise<unknown>) => {
        if (fail) throw new Error("banco");
        return work(records);
      }),
    };
    const storage = {
      buildPersonPhotoKey: jest.fn().mockReturnValue("nova.jpg"),
      put: jest.fn(),
      get: jest.fn(),
      remove: jest.fn().mockResolvedValue(undefined),
    };
    const service = new AccountService(db as never, { getPilotChurch: async () => pilot } as never, storage as never, new InMemorySessionStore(new AuthClock()), {
      assertAllowed: jest.fn(), recordFailure: jest.fn(), reset: jest.fn(),
    });
    await service.replacePhoto(membro, jpeg);
    expect(storage.put).toHaveBeenCalledWith("nova.jpg", expect.any(Buffer));
    expect(records.personPhoto.upsert).toHaveBeenCalled();
    expect(storage.remove).toHaveBeenCalledWith("antiga.jpg");
    fail = true;
    await expect(service.replacePhoto(membro, jpeg)).rejects.toThrow("banco");
    expect(storage.remove).toHaveBeenCalledWith("nova.jpg");
  });

  it("não registra o crédito quando a reserva do pedido falha dentro da transação", async () => {
    const treasury: AuthUser = { ...pastor, grants: [{ roleCode: "TESOURARIA", organizationId: pilot.organizationId, churchId: pilot.churchId }] };
    const intent = {
      id: "pi1", status: "PENDING", amountCents: 2500, registrationId: "reg1", receivingAccountId: "acc1",
      ledgerEntryId: null, bankCreditReference: null,
      registration: { id: "reg1", status: "PENDING_PAYMENT" },
      event: { id: "evt1", name: "Encontro", ministry: null },
      receivingAccount: { id: "acc1", active: true, ledgerAccountId: "bank", ledgerAccount: { id: "bank", active: true } },
    };
    const tx = {
      eventPaymentIntent: {
        findUnique: jest.fn().mockResolvedValue({ ledgerEntryId: null, status: "PENDING", bankCreditReference: null }),
        updateMany: jest.fn().mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 }),
      },
      ledgerEntry: { create: jest.fn().mockResolvedValue({ id: "entry-1" }) },
      eventRegistration: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      auditLog: { create: jest.fn() },
    };
    const db = {
      eventPaymentIntent: { findFirst: jest.fn().mockResolvedValue(intent) },
      ledgerAccount: { findFirst: jest.fn().mockResolvedValue({ id: "revenue" }) },
      $transaction: jest.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
    };
    const service = new EventChurchPaymentService(db as never, { getPilotChurch: async () => pilot } as never);
    await expect(service.reconcile(treasury, "pi1", true, "PIX-001", 2500)).rejects.toMatchObject({
      response: { code: "PAYMENT_ALREADY_RECORDED" },
    });
    await expect(service.reconcile(treasury, "pi1", true, "PIX-001", 2500)).rejects.toMatchObject({
      response: { code: "PAYMENT_ALREADY_RECORDED" },
    });
    tx.eventPaymentIntent.findUnique.mockResolvedValue({
      ledgerEntryId: "entry-1", status: "CONFIRMED_PIX", bankCreditReference: "OUTRO-CREDITO",
    });
    await expect(service.reconcile(treasury, "pi1", true, "PIX-001", 2500)).rejects.toMatchObject({
      response: { code: "BANK_CREDIT_REFERENCE_CHANGED" },
    });
  });

  it("avisa pastor, secretaria e responsável quando há aniversário de criança", async () => {
    const birth = new Date("1990-12-04T12:00:00.000Z");
    const now = new Date("2026-12-04T15:00:00.000Z");
    const people = [
      { id: "ana", displayName: "Ana Exemplo", birthDate: birth, isMinor: false, legalGuardianPersonId: null, discipleshipEnrollments: [] },
      { id: "kid", displayName: "Lia (criança)", birthDate: birth, isMinor: true, legalGuardianPersonId: "guard", discipleshipEnrollments: [] },
      { id: "orphan", displayName: "Sem responsável", birthDate: birth, isMinor: true, legalGuardianPersonId: null, discipleshipEnrollments: [] },
      { id: "self", displayName: "Proprio", birthDate: birth, isMinor: true, legalGuardianPersonId: "self", discipleshipEnrollments: [] },
    ];
    const accounts = [
      { personId: "pastor", grants: [{ role: { code: "PASTOR" } }] },
      { personId: "sec", grants: [{ role: { code: "SECRETARIA" } }] },
      { personId: "ana", grants: [{ role: { code: "MEMBRO" } }] },
      { personId: "guard", grants: [{ role: { code: "MEMBRO" } }] },
    ];
    const notices: Array<{ path: string; title: string }> = [];
    const prisma = {
      person: { findMany: async () => people },
      user: { findMany: async () => accounts },
      ministryMembership: { findMany: async () => [] },
      smallGroupMember: { findMany: async () => [] },
      birthdayNotice: { findMany: async () => [], createMany: async () => ({ count: 1 }) },
      birthdayNoticeSubject: { createMany: async () => ({ count: 1 }) },
      appNotice: { createMany: async ({ data }: { data: Array<{ path: string; title: string }> }) => { notices.push(...data); return { count: data.length }; } },
    };
    const settings = { getBirthdayHour: async () => "00:00", getBirthdayTimeZone: async () => "America/Sao_Paulo" };
    const service = new BirthdayNoticesService(prisma as never, { getPilotChurch: async () => pilot } as never, settings as never);
    const result = await service.run(pastor, now);
    expect(result.skipped).toBe(false);
    expect(notices.some(item => item.path === "/app/pastoral/aniversariantes/")).toBe(true);
    expect(notices.some(item => item.path === "/app/secretaria/aniversariantes/")).toBe(true);
    expect(notices.some(item => item.title === "Aniversário na família")).toBe(true);
    expect(notices.some(item => item.title === "A igreja lembrou do seu dia")).toBe(true);
  });

  it("recusa matrícula duplicada e convite alterado durante a transação", async () => {
    const duplicate = new DiscipleshipService({
      discipleshipTrack: { findFirst: async () => ({ id: "t1", organizationId: pilot.organizationId, churchId: pilot.churchId }) },
      person: { findFirst: async () => ({ id: "p1" }) },
      $transaction: async () => { throw { code: "P2002" }; },
    } as never, { getPilotChurch: async () => pilot } as never);
    await expect(duplicate.enroll(pastor, { trackId: "t1", personId: "p1" })).rejects.toBeInstanceOf(ConflictException);

    const token = "a".repeat(43);
    const invitations = new AccessInvitationService({
      accessInvitation: {
        findUnique: async () => ({
          id: "inv", purpose: "ACTIVATION", consumedAt: null, revokedAt: null,
          expiresAt: new Date(Date.now() + 60_000), sentAt: new Date(), email: "ana.demo@example.test", userId: "u-sec",
          user: { email: "ana.demo@example.test", status: "DISABLED", passwordHash: null, id: "u-sec" },
        }),
      },
      $transaction: async () => { throw { code: "P2034" }; },
    } as never);
    await expect(invitations.accept({ token, password: "GardeRio-9931_Forte" })).rejects.toBeInstanceOf(ConflictException);
    const generic = new AccessInvitationService({
      accessInvitation: {
        findUnique: async () => ({
          id: "inv", purpose: "ACTIVATION", consumedAt: null, revokedAt: null,
          expiresAt: new Date(Date.now() + 60_000), sentAt: new Date(), email: "ana.demo@example.test", userId: "u-sec",
          user: { email: "ana.demo@example.test", status: "DISABLED", passwordHash: null, id: "u-sec" },
        }),
      },
      $transaction: async () => { throw new Error("banco"); },
    } as never);
    await expect(generic.accept({ token, password: "GardeRio-9931_Forte" })).rejects.toThrow("banco");
  });

  it("grava módulo, capacidade e regras da escala sem sair do ministério", async () => {
    const ministry = {
      id: "m1", organizationId: pilot.organizationId, churchId: pilot.churchId,
      name: "Louvor", slug: "louvor", leaderPersonId: secretaria.personId,
    };
    const created = { id: "mod-1", name: "Recepção" };
    const tx = {
      ministryRosterModule: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue({ id: "mod-1", name: "Recepção", rules: {} }),
        create: jest.fn().mockResolvedValue(created),
        update: jest.fn().mockResolvedValue({ ...created, name: "Boas-vindas" }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      ministryMembership: { count: jest.fn().mockResolvedValue(0) },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      ministry: { findFirst: jest.fn().mockResolvedValue(ministry) },
      ministryRosterModule: {
        findFirst: jest.fn().mockResolvedValue({ id: "mod-1", name: "Recepção", rules: {} }),
      },
      $transaction: jest.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
    };
    const service = new MinistriesService(prisma as never, { getPilotChurch: async () => pilot } as never);
    await expect(service.searchRosterInvitationPeople(secretaria, "m1", "mod-1", "ana", "9")).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.saveRosterModule(secretaria, "m1", "  ")).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.saveRosterModule(secretaria, "m1", "Recepção")).resolves.toEqual(created);
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: "ministry.roster_module.create" }),
    }));
    tx.ministryRosterModule.findUnique.mockResolvedValueOnce({ id: "mod-1", name: "Outro" });
    await expect(service.saveRosterModule(secretaria, "m1", "Recepção", "mod-2")).rejects.toBeInstanceOf(ConflictException);
    prisma.$transaction.mockRejectedValueOnce({ code: "P2002" });
    await expect(service.saveRosterModule(secretaria, "m1", "Recepção")).rejects.toBeInstanceOf(ConflictException);
    prisma.$transaction.mockRejectedValueOnce({ code: "P2025" });
    await expect(service.saveRosterModule(secretaria, "m1", "Recepção", "ausente")).rejects.toBeInstanceOf(NotFoundException);

    await expect(service.moduleCapacity(secretaria, "m1", "ausente")).resolves.toHaveProperty("capacities");
    prisma.ministryRosterModule.findFirst.mockResolvedValueOnce(null);
    await expect(service.moduleCapacity(secretaria, "m1", "ausente")).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.updateModuleCapacity(secretaria, "m1", "mod-1", "thursday_evening", 31)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.updateModuleCapacity(secretaria, "m1", "mod-1", "thursday_evening", 4)).resolves.toHaveProperty("capacities");
    tx.ministryRosterModule.findFirst.mockResolvedValueOnce(null);
    await expect(service.updateModuleCapacity(secretaria, "m1", "mod-1", "sunday_morning", 2)).rejects.toBeInstanceOf(NotFoundException);

    await expect(service.saveRosterModuleRules(secretaria, "m1", "mod-1", {})).resolves.toMatchObject({ id: "mod-1" });
    tx.ministryMembership.count.mockResolvedValueOnce(0);
    await expect(service.saveRosterModuleRules(secretaria, "m1", "mod-1", { volunteerIds: ["p1"] })).rejects.toBeInstanceOf(BadRequestException);
    tx.ministryRosterModule.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.saveRosterModuleRules(secretaria, "m1", "mod-1", {})).rejects.toBeInstanceOf(NotFoundException);
  });

  it("classifica convites da escala e recusa dispositivo ou prazo inválido", async () => {
    const now = new Date("2026-12-10T12:00:00Z");
    const future = new Date("2026-12-11T12:00:00Z");
    const past = new Date("2026-12-09T12:00:00Z");
    const notices = [
      { id: "slot-invite:s1", kind: "slot-invite", title: "Vaga", body: "Abra o aplicativo", path: "/app", createdAt: now, expiresAt: future, declinedAt: null },
      { id: "slot-invite:s2", kind: "slot-invite", title: "Vaga", body: "Abra o aplicativo", path: "/app", createdAt: now, expiresAt: past, declinedAt: null },
      { id: "substitute:a1", kind: "substitute", title: "Substituição", body: "Abra o aplicativo", path: "/app", createdAt: now, expiresAt: future, declinedAt: null },
      { id: "info:1", kind: "info", title: "Aviso", body: "Abra o aplicativo", path: "/app", createdAt: now, expiresAt: null, declinedAt: null },
    ];
    const slotInvites = [{
      id: "s1", status: "PENDING", expiresAt: future,
      slot: { assignments: [], roster: { status: "PUBLISHED", serviceAt: future } },
    }, {
      id: "s2", status: "DECLINED", expiresAt: past,
      slot: { assignments: [{ personId: "outra" }], roster: { status: "CLOSED", serviceAt: past } },
    }];
    const assignments = [{
      id: "a1", status: "DECLINED",
      slot: { roster: { status: "PUBLISHED", serviceAt: future }, assignments: [] },
    }];
    const db = {
      rosterNotice: { findMany: async () => notices },
      rosterAssignment: { findMany: async () => assignments },
      rosterSlotInvitation: { findMany: async () => slotInvites },
      rosterPushSubscription: { upsert: jest.fn(), deleteMany: jest.fn() },
      $transaction: jest.fn(async (work: (tx: Record<string, unknown>) => Promise<unknown>) => work({})),
    };
    const service = new RosterNoticesService(db as never, { getPilotChurch: async () => pilot } as never);
    const listed = await service.list(membro, now);
    const status = Object.fromEntries(listed.notices.map(item => [item.id, "inviteStatus" in item ? item.inviteStatus : "plain"]));
    expect(status["slot-invite:s1"]).toBe("open");
    expect(status["slot-invite:s2"]).toBe("declined");
    expect(status["substitute:a1"]).toBe("open");
    expect(status["info:1"]).toBe("plain");

    await expect(service.subscribe(membro, { endpoint: "notaurl", p256dh: "a", auth: "b" })).rejects.toBeInstanceOf(ServiceUnavailableException);
    process.env.ROSTER_PUSH_ENABLED = "true";
    process.env.ROSTER_VAPID_PUBLIC_KEY = "public-fixture";
    process.env.ROSTER_VAPID_PRIVATE_KEY = "private-fixture";
    process.env.ROSTER_VAPID_SUBJECT = "mailto:nao-responda@example.test";
    await expect(service.subscribe(membro, { endpoint: "http://fcm.googleapis.com/x", p256dh: "a".repeat(87), auth: "b".repeat(22) })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.subscribe(membro, { endpoint: "https://fcm.googleapis.com/fcm/send/device", p256dh: "curta", auth: "b".repeat(22) })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.subscribe(membro, {
      endpoint: "https://fcm.googleapis.com/fcm/send/device", p256dh: "a".repeat(87), auth: "b".repeat(22),
    })).resolves.toEqual({ subscribed: true });
    await expect(service.unsubscribe(membro, "https://fcm.googleapis.com/fcm/send/device")).resolves.toEqual({ subscribed: false });
    await expect(service.scheduled("Bearer x")).rejects.toBeInstanceOf(ServiceUnavailableException);

    const tx = {
      rosterNotice: { findFirst: jest.fn().mockResolvedValueOnce(null) },
      rosterAssignment: { findFirst: jest.fn() },
    };
    db.$transaction.mockImplementation(async (work: (client: typeof tx) => Promise<unknown>) => work(tx));
    await expect(service.acceptInvite(membro, "a1", now)).rejects.toBeInstanceOf(ForbiddenException);
    const assignment = { id: "a1", slot: { roster: { organizationId: pilot.organizationId } } };
    tx.rosterNotice.findFirst.mockResolvedValue({ declinedAt: null, expiresAt: future });
    tx.rosterAssignment.findFirst.mockResolvedValueOnce(null);
    await expect(service.acceptInvite(membro, "a1", now)).rejects.toBeInstanceOf(ConflictException);
    tx.rosterAssignment.findFirst.mockResolvedValueOnce(assignment).mockResolvedValueOnce({ id: "existente" });
    await expect(service.acceptInvite(membro, "a1", now)).resolves.toEqual({ assignmentId: "existente", confirmed: true });
    tx.rosterNotice.findFirst.mockResolvedValue({ declinedAt: now, expiresAt: future });
    tx.rosterAssignment.findFirst.mockResolvedValueOnce(assignment).mockResolvedValueOnce(null);
    await expect(service.acceptInvite(membro, "a1", now)).rejects.toBeInstanceOf(ConflictException);
    tx.rosterNotice.findFirst.mockResolvedValue({ declinedAt: null, expiresAt: past });
    tx.rosterAssignment.findFirst.mockResolvedValueOnce(assignment).mockResolvedValueOnce(null);
    await expect(service.acceptInvite(membro, "a1", now)).rejects.toBeInstanceOf(ConflictException);

    tx.rosterNotice.findFirst.mockResolvedValueOnce(null);
    await expect(service.declineInvite(membro, "a1", now)).rejects.toBeInstanceOf(ForbiddenException);
    tx.rosterNotice.findFirst.mockResolvedValueOnce({ declinedAt: now, expiresAt: future });
    await expect(service.declineInvite(membro, "a1", now)).resolves.toEqual({ declined: true });
    tx.rosterNotice.findFirst.mockResolvedValueOnce({ declinedAt: null, expiresAt: past });
    await expect(service.declineInvite(membro, "a1", now)).rejects.toBeInstanceOf(ConflictException);
  });
});
