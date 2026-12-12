import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { BirthdayNoticesService, birthdayMonthDay } from "./birthday-notices.service";
import type { AuthUser } from "../auth/types/auth-user";

const pilot = { organizationId: "org", churchId: "riacho", organizationSlug: "igreja", churchSlug: "riacho", churchName: "Riacho" };
const pastor: AuthUser = { userId: "u-pastor", personId: "pastor", email: "pastor@example.test", grants: [{ roleCode: "PASTOR", organizationId: "org", churchId: "riacho" }] };
const mentor: AuthUser = { userId: "u-mentor", personId: "mentor", email: "mentor@example.test", grants: [{ roleCode: "MEMBRO", organizationId: "org", churchId: "riacho" }] };

describe("avisos de aniversário", () => {
  it("no dia 4 de dezembro avisa a secretaria dos dois e o pastor só do outro", async () => {
    const notices: Array<{ id: string; recipientPersonId: string; occasionDate: Date }> = [];
    const subjects: Array<{ noticeId: string; subjectPersonId: string }> = [];
    const birth = new Date("1990-12-04T12:00:00.000Z");
    const now = new Date("2026-12-04T07:35:00.000Z");
    expect(birthdayMonthDay(birth)).toBe("12-04");
    expect(birthdayMonthDay(new Date("1990-12-03T12:00:00.000Z"))).toBe("12-03");
    const prisma = {
      person: { findMany: async () => [
        { id: "pastor", displayName: "Daniel Demo Pastor", birthDate: birth, isMinor: false, discipleshipEnrollments: [] },
        { id: "membro", displayName: "Bruno Demo Membro", birthDate: birth, isMinor: false, discipleshipEnrollments: [] },
        { id: "sec", displayName: "Ana Demo Secretária", birthDate: new Date("1991-06-15T12:00:00.000Z"), isMinor: false, discipleshipEnrollments: [] },
      ] },
      user: { findMany: async () => [{ personId: "pastor" }, { personId: "sec" }] },
      ministryMembership: { findMany: async () => [] },
      smallGroupMember: { findMany: async () => [] },
      birthdayNotice: {
        findMany: async () => notices,
        createMany: async ({ data }: { data: Array<{ recipientPersonId: string; occasionDate: Date }> }) => {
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
    const clock = { getBirthdayHour: async () => "00:00", getBirthdayTimeZone: async () => "America/Sao_Paulo" };
    const service = new BirthdayNoticesService(prisma as never, { getPilotChurch: async () => pilot } as never, clock as never);
    const pastor: AuthUser = { userId: "u-pastor", personId: "pastor", email: "pastor@example.test", grants: [{ roleCode: "PASTOR", organizationId: "org", churchId: "riacho" }] };
    const first = await service.run(pastor, now);
    expect(first.date).toBe("2026-12-04");
    expect(first.created).toBe(2);
    expect(notices.map(item => item.recipientPersonId).sort()).toEqual(["pastor", "sec"]);
    expect(notices.every(item => item.occasionDate.toISOString() === "2026-12-04T12:00:00.000Z")).toBe(true);
    expect(subjects.filter(item => item.noticeId === "n-sec").map(item => item.subjectPersonId).sort()).toEqual(["membro", "pastor"]);
    expect(subjects.filter(item => item.noticeId === "n-pastor").map(item => item.subjectPersonId)).toEqual(["membro"]);
    expect(subjects).toHaveLength(3);
    const second = await service.run(pastor, now);
    expect(second.created).toBe(0);
    expect(notices).toHaveLength(2);
    const yesterday = new BirthdayNoticesService({
      ...prisma,
      person: { findMany: async () => [
        { id: "pastor", displayName: "Daniel Demo Pastor", birthDate: new Date("1990-12-03T12:00:00.000Z"), discipleshipEnrollments: [] },
        { id: "membro", displayName: "Bruno Demo Membro", birthDate: new Date("1990-12-03T12:00:00.000Z"), discipleshipEnrollments: [] },
      ] },
      birthdayNotice: { findMany: async () => [], createMany: async () => ({ count: 99 }) },
    } as never, { getPilotChurch: async () => pilot } as never, clock as never);
    const otherDay = await yesterday.run(pastor, now);
    expect(otherDay.created).toBe(0);
    expect(otherDay.date).toBe("2026-12-04");
  });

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
    expect(subjects.filter(item => item.noticeId === "n-pastor").some(item => item.subjectPersonId === "pastor")).toBe(false);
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

  it("grava o aviso no aplicativo, sem rede e sem telefone", async () => {
    const audits: Array<{ action: string; metadata: { externalDelivery: boolean; recipientName: string; channel: string } }> = [];
    const stored: Array<{ id: string; recipientPersonId: string; body: string }> = [];
    const prisma = {
      person: { findFirst: async () => ({ displayName: "Ana Exemplo", isMinor: false, legalGuardianPersonId: null, communicationConsents: [] }) },
      user: { findFirst: async () => ({ personId: "ana" }) },
      appNotice: {
        createMany: async ({ data }: { data: Array<{ id: string; recipientPersonId: string; body: string }> }) => {
          stored.push(...data);
          return { count: data.length };
        },
      },
      auditLog: {
        create: async ({ data }: { data: { action: string; metadata: { externalDelivery: boolean; recipientName: string; channel: string } } }) => {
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
    const sent = await service.dispatchAppNotice(secretary, {
      personId: "ana", message: "Feliz aniversário, Ana!", recipientName: "ana exemplo",
    });
    expect(sent.externalDelivery).toBe(false);
    expect(sent.channel).toBe("app");
    expect(sent.recorded).toBe(true);
    expect(sent.delivered).toBe(0);
    expect(sent.notice).toMatch(/aplicativo/);
    expect(JSON.stringify(sent)).not.toMatch(/wa\.me|whatsapp|sandbox|\+55/i);
    expect(stored[0]?.recipientPersonId).toBe("ana");
    expect(audits[0]?.metadata.externalDelivery).toBe(false);
    expect(audits[0]?.metadata.channel).toBe("app");
    const again = await service.latestAppReceipt(secretary, "ana");
    expect(again.receipt?.recipient.name).toBe("Ana Exemplo");
    expect(again.receipt?.externalDelivery).toBe(false);

    const held = await service.dispatchAppNotice(secretary, {
      personId: "qa_birthday_ana", message: "Mensagem de exemplo", recipientName: "Ana Exemplo (fixture sintética)",
    }, { APP_NOTICE_DELIVERY: "noop" });
    expect(held.recorded).toBe(false);
    expect(held.externalDelivery).toBe(false);
    expect(held.notice).toMatch(/não gravou|não ficou gravado|Exemplo conferido/);

    await expect(service.dispatchAppNotice(secretary, {
      personId: "ana", message: "Feliz aniversário", recipientName: "Outra pessoa",
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.dispatchAppNotice(mentor, {
      personId: "ana", message: "Feliz aniversário", recipientName: "Ana Exemplo",
    })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.dispatchAppNotice({ ...secretary, churchId: "outra" }, {
      personId: "ana", message: "Feliz aniversário", recipientName: "Ana Exemplo",
    })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.dispatchAppNotice(secretary, {
      personId: "qa_birthday_invasor", message: "Mensagem de exemplo", recipientName: "Ana Exemplo (fixture sintética)",
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.dispatchAppNotice(secretary, {
      personId: "qa_birthday_ana", message: "Mensagem de exemplo", recipientName: "Ana Exemplo (fixture sintética)",
    }, { WHATSAPP_FIXTURE_RUNTIME: "off", NODE_ENV: "production" })).rejects.toBeInstanceOf(BadRequestException);
    expect(audits).toHaveLength(2);
    expect(JSON.stringify(audits)).not.toMatch(/whatsapp|wa\.me|\+55/i);
  });

  it("entrega cuidado e cumprimento por papel, com idempotência e sem nome no cuidado", async () => {
    const notices: Array<{ id: string; recipientPersonId: string }> = [];
    const official: Array<{ id: string; kind: string; recipientPersonId: string; body: string; path: string }> = [];
    const prisma = {
      person: { findMany: async () => [{
        id: "ana", displayName: "Ana Exemplo", birthDate: new Date("1990-11-23T00:00:00.000Z"), isMinor: false,
        discipleshipEnrollments: [],
      }] },
      user: {
        findMany: async ({ where }: { where: { personId?: { in: string[] }; grants?: { some?: { role?: { code?: { in?: string[] } } } } } }) => {
          if (where.grants?.some?.role?.code?.in) return [{ personId: "pastor" }, { personId: "sec" }];
          return (where.personId?.in ?? []).filter(id => id === "ana" || id === "pastor" || id === "sec").map(personId => ({
            personId,
            grants: [{ role: { code: personId === "pastor" ? "PASTOR" : personId === "sec" ? "SECRETARIA" : "MEMBRO" } }],
          }));
        },
      },
      ministryMembership: { findMany: async () => [{ personId: "ana", ministry: { leaderPersonId: "lider", ministryMemberships: [] } }] },
      smallGroupMember: { findMany: async () => [] },
      birthdayNotice: {
        findMany: async () => notices,
        createMany: async ({ data }: { data: Array<{ recipientPersonId: string }> }) => {
          notices.push(...data.map(item => ({ id: `n-${item.recipientPersonId}`, ...item })));
          return { count: data.length };
        },
      },
      birthdayNoticeSubject: { createMany: async () => ({ count: 1 }) },
      appNotice: {
        createMany: async ({ data, skipDuplicates }: { data: typeof official; skipDuplicates?: boolean }) => {
          let count = 0;
          for (const row of data) {
            if (skipDuplicates && official.some(item => item.id === row.id)) continue;
            official.push(row);
            count += 1;
          }
          return { count };
        },
      },
    };
    const service = new BirthdayNoticesService(prisma as never, { getPilotChurch: async () => pilot } as never, settings as never);
    const first = await service.run(pastor, new Date("2026-11-23T12:00:00.000Z"));
    expect(first.deviceDeliveries).toBe(0);
    expect(JSON.stringify(first)).not.toMatch(/wa\.me|whatsapp|smtp|push/i);
    expect(notices.some(item => item.recipientPersonId === "ana")).toBe(false);
    expect(official.filter(item => item.kind === "birthday").map(item => item.recipientPersonId)).toEqual(["ana"]);
    expect(official.filter(item => item.kind === "birthday-care").map(item => item.recipientPersonId).sort()).toEqual(["pastor", "sec"]);
    expect(notices.map(item => item.recipientPersonId)).toContain("lider");
    expect(official.find(item => item.recipientPersonId === "pastor")?.path).toBe("/app/pastoral/aniversariantes/");
    expect(official.find(item => item.recipientPersonId === "sec")?.path).toBe("/app/secretaria/aniversariantes/");
    expect(official.filter(item => item.kind === "birthday-care").every(item => !item.body.includes("Ana"))).toBe(true);
    const second = await service.run(pastor, new Date("2026-11-23T18:00:00.000Z"));
    expect(second.created).toBe(0);
    expect(official.filter(item => item.kind === "birthday")).toHaveLength(1);
  });
});
