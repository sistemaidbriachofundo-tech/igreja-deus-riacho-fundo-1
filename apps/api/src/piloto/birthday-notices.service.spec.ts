import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { BirthdayNoticesService } from "./birthday-notices.service";
import type { AuthUser } from "../auth/types/auth-user";

const pilot = { organizationId: "org", churchId: "riacho", organizationSlug: "igreja", churchSlug: "riacho", churchName: "Riacho" };
const pastor: AuthUser = { userId: "u-pastor", personId: "pastor", email: "pastor@example.test", grants: [{ roleCode: "PASTOR", organizationId: "org", churchId: "riacho" }] };
const mentor: AuthUser = { userId: "u-mentor", personId: "mentor", email: "mentor@example.test", grants: [{ roleCode: "MEMBRO", organizationId: "org", churchId: "riacho" }] };

describe("avisos de aniversário", () => {
  const settings = { getBirthdayHour: async () => "08:00", getBirthdayTimeZone: async () => "America/Sao_Paulo" };

  it("grava um aviso por pessoa e não avisa o aniversariante sobre si mesmo", async () => {
    const notices: Array<{ id: string; recipientPersonId: string }> = [];
    const subjects: Array<{ noticeId: string; subjectPersonId: string }> = [];
    const prisma = {
      person: { findMany: async () => [{
        id: "ana", displayName: "Ana", birthDate: new Date("1990-11-23T00:00:00.000Z"),
        discipleshipEnrollments: [
          { status: "ACTIVE", trackId: "trilha", mentorPersonId: "mentor", track: { churchId: "riacho" } },
          { status: "ACTIVE", trackId: "outra", mentorPersonId: "mentor-de-fora", track: { churchId: "outra" } },
        ],
      }, {
        id: "pastor", displayName: "Pastor", birthDate: new Date("1980-11-23T00:00:00.000Z"),
        discipleshipEnrollments: [],
      }] },
      user: { findMany: async () => [{ personId: "pastor" }, { personId: "sec" }, { personId: "pastor-livre" }] },
      ministryMembership: { findMany: async () => [{ personId: "ana", ministry: { leaderPersonId: "ana", ministryMemberships: [{ personId: "lider" }] } }] },
      smallGroupMember: { findMany: async () => [{ personId: "ana", group: { leaderPersonId: "lider-grupo", members: [{ personId: "lider-grupo" }] } }] },
      birthdayNotice: {
        findMany: async () => notices,
        createMany: async ({ data }: { data: Array<{ recipientPersonId: string }> }) => {
          notices.push(...data.map(item => ({ id: `n-${item.recipientPersonId}`, ...item })));
          return { count: data.length };
        },
      },
      birthdayNoticeSubject: {
        createMany: async ({ data }: { data: Array<{ noticeId: string; subjectPersonId: string }> }) => {
          subjects.push(...data);
          return { count: data.length };
        },
      },
    };
    const service = new BirthdayNoticesService(prisma as never, { getPilotChurch: async () => pilot } as never, settings as never);
    const first = await service.run(pastor, new Date("2026-11-23T12:00:00.000Z"));
    expect(first.created).toBe(6);
    expect(notices.map(item => item.recipientPersonId).sort()).toEqual(["lider", "lider-grupo", "mentor", "pastor", "pastor-livre", "sec"]);
    expect(notices.some(item => item.recipientPersonId === "ana" || item.recipientPersonId === "mentor-de-fora")).toBe(false);
    expect(subjects.filter(item => item.noticeId === "n-pastor").map(item => item.subjectPersonId)).toEqual(["ana"]);
    expect(subjects.filter(item => item.noticeId === "n-sec").map(item => item.subjectPersonId).sort()).toEqual(["ana", "pastor"]);
    expect(JSON.stringify(first)).not.toMatch(/wa\.me|whatsapp|smtp|push/i);
    await expect(service.run(mentor, new Date("2026-11-23T12:00:00.000Z"))).rejects.toBeInstanceOf(ForbiddenException);
    const second = await service.run(pastor, new Date("2026-11-23T18:00:00.000Z"));
    expect(second.created).toBe(0);
  });

  it("não avisa o pastor quando ele é o único aniversariante e mantém a secretaria", async () => {
    const notices: Array<{ id: string; recipientPersonId: string }> = [];
    const subjects: Array<{ subjectPersonId: string }> = [];
    const prisma = {
      person: { findMany: async () => [{
        id: "pastor", displayName: "Pastor", birthDate: new Date("1980-11-23T00:00:00.000Z"), discipleshipEnrollments: [],
      }] },
      user: { findMany: async () => [{ personId: "pastor" }, { personId: "sec" }] },
      ministryMembership: { findMany: async () => [] },
      smallGroupMember: { findMany: async () => [] },
      birthdayNotice: {
        findMany: async () => notices,
        createMany: async ({ data }: { data: Array<{ recipientPersonId: string }> }) => {
          notices.push(...data.map(item => ({ id: `n-${item.recipientPersonId}`, ...item })));
          return { count: data.length };
        },
      },
      birthdayNoticeSubject: {
        createMany: async ({ data }: { data: Array<{ subjectPersonId: string }> }) => {
          subjects.push(...data);
          return { count: data.length };
        },
      },
    };
    const service = new BirthdayNoticesService(prisma as never, { getPilotChurch: async () => pilot } as never, settings as never);
    const result = await service.run(pastor, new Date("2026-11-23T12:00:00.000Z"));
    expect(result.created).toBe(1);
    expect(notices.map(item => item.recipientPersonId)).toEqual(["sec"]);
    expect(subjects.map(item => item.subjectPersonId)).toEqual(["pastor"]);
  });

  it("lista uma vez quem está no ministério e na mentoria, inclusive só na trilha, sem telefone", async () => {
    const findPeople = jest.fn().mockResolvedValue([
      { id: "ana", displayName: "Ana Exemplo", birthDate: new Date("1990-11-23T00:00:00.000Z") },
      { id: "bruno", displayName: "Bruno Exemplo", birthDate: new Date("1992-01-02T00:00:00.000Z") },
    ]);
    const prisma = {
      ministry: { findMany: async () => [{ ministryMemberships: [{ personId: "ana" }] }] },
      smallGroup: { findMany: async () => [] },
      discipleshipEnrollment: { findMany: async () => [{ personId: "ana" }, { personId: "somente-trilha" }] },
      person: { findMany: findPeople },
    };
    const service = new BirthdayNoticesService(prisma as never, { getPilotChurch: async () => pilot } as never, settings as never);
    const result = await service.careToday(mentor, new Date("2026-11-23T15:00:00.000Z"));
    expect(result.birthdays).toEqual([{ id: "ana", name: "Ana Exemplo", date: "2026-11-23" }]);
    expect(JSON.stringify(result)).not.toMatch(/telefone|phone|\+55/i);
    expect(findPeople).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: { in: ["ana", "somente-trilha"] }, status: "ACTIVE" }),
      select: { id: true, displayName: true, birthDate: true },
    }));
    await expect(service.careToday({ ...mentor, churchId: "outra" })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("registra o WhatsApp no sandbox depois da confirmação e não chama a rede", async () => {
    const audits: Array<{ action: string; metadata: { externalDelivery: boolean; recipientName: string } }> = [];
    const prisma = {
      person: { findFirst: async () => ({ displayName: "Ana Exemplo", phone: "+5561999990000", isMinor: false, communicationConsents: [] }) },
      auditLog: {
        create: async ({ data }: { data: { action: string; metadata: { externalDelivery: boolean; recipientName: string } } }) => {
          audits.push(data);
          return data;
        },
        findFirst: async () => ({
          id: "recibo-1", action: audits[0]?.action, metadata: audits[0]?.metadata, createdAt: new Date("2026-12-03T12:00:00.000Z"),
        }),
      },
    };
    const service = new BirthdayNoticesService(prisma as never, { getPilotChurch: async () => pilot } as never, settings as never);
    const secretary = { ...pastor, userId: "u-sec", personId: "sec", grants: [{ roleCode: "SECRETARIA", organizationId: "org", churchId: "riacho" }] };
    const sent = await service.dispatchWhatsapp(secretary, {
      personId: "ana", message: "Feliz aniversário, Ana!", recipientName: "ana exemplo",
    });
    expect(sent.externalDelivery).toBe(false);
    expect(sent.recorded).toBe(true);
    expect(sent.adapter).toBe("sandbox");
    expect(sent.notice).toMatch(/Nenhum WhatsApp externo/);
    expect(JSON.stringify(sent)).not.toMatch(/wa\.me|api\.whatsapp|\+55/);
    expect(audits[0]?.metadata.externalDelivery).toBe(false);
    const again = await service.latestWhatsappReceipt(secretary, "ana");
    expect(again.receipt?.recipient.name).toBe("Ana Exemplo");
    expect(again.receipt?.externalDelivery).toBe(false);

    const noop = await service.dispatchWhatsapp(secretary, {
      personId: "qa_birthday_ana", message: "Mensagem de exemplo", recipientName: "Ana Exemplo (fixture sintética)",
    }, { WHATSAPP_ADAPTER: "noop" });
    expect(noop.adapter).toBe("noop");
    expect(noop.recorded).toBe(false);
    expect(noop.externalDelivery).toBe(false);

    await expect(service.dispatchWhatsapp(secretary, {
      personId: "ana", message: "Feliz aniversário", recipientName: "Outra pessoa",
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.dispatchWhatsapp(mentor, {
      personId: "ana", message: "Feliz aniversário", recipientName: "Ana Exemplo",
    })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.dispatchWhatsapp({ ...secretary, churchId: "outra" }, {
      personId: "ana", message: "Feliz aniversário", recipientName: "Ana Exemplo",
    })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.dispatchWhatsapp(secretary, {
      personId: "qa_birthday_invasor", message: "Mensagem de exemplo", recipientName: "Ana Exemplo (fixture sintética)",
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.dispatchWhatsapp(secretary, {
      personId: "qa_birthday_ana", message: "Mensagem de exemplo", recipientName: "Ana Exemplo (fixture sintética)",
    }, { WHATSAPP_FIXTURE_RUNTIME: "off", NODE_ENV: "production" })).rejects.toBeInstanceOf(BadRequestException);
    expect(audits).toHaveLength(2);
  });
});
