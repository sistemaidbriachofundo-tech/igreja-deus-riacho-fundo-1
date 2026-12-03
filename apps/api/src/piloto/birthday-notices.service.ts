import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { isBeforeConfiguredHour, ROLE_CODES, zonedCivilParts } from "@idbrf/shared";
import type { AuthUser } from "../auth/types/auth-user";
import { PrismaService } from "../prisma/prisma.service";
import { PilotService } from "../pilot/pilot.service";
import { assertChurchRole, assertOperationalScope } from "./church";
import { SystemSettingsService } from "./system-settings.service";
import { findBirthdayFixture, readFixtureRuntime, readWhatsappAdapter, recipientConfirmed, type WhatsappAdapter } from "./whatsapp-adapter";

type CareBirthday = { id: string; name: string; date: string };

function caredRecipients(subjectId: string, ids: Array<string | null | undefined>) {
  return ids.filter((id): id is string => Boolean(id) && id !== subjectId);
}

@Injectable()
export class BirthdayNoticesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pilot: PilotService,
    private readonly settings: SystemSettingsService,
  ) {}

  async audience(actor: AuthUser, query: {
    ministryId?: string; groupId?: string; mentorPersonId?: string; trackId?: string; exclusiveTrack?: boolean;
  }, now = new Date()) {
    const pilot = await this.staff(actor);
    await this.assertFilters(actor, query);
    const zone = await this.settings.getBirthdayTimeZone(pilot, now);
    const today = zonedCivilParts(now, zone);
    const people = await this.people(pilot, query);
    const rows = people.flatMap(person => {
      if (!person.birthDate) return [];
      const monthDay = person.birthDate.toISOString().slice(5, 10);
      if (monthDay !== today.date.slice(5)) return [];
      const activeTracks = person.enrollments.filter(item => item.status === "ACTIVE");
      if (query.exclusiveTrack && activeTracks.length !== 1) return [];
      if (query.trackId && !activeTracks.some(item => item.trackId === query.trackId)) return [];
      if (query.mentorPersonId && !activeTracks.some(item => item.mentorPersonId === query.mentorPersonId)) return [];
      return [{ id: person.id, name: person.displayName, mentorPersonIds: activeTracks.map(item => item.mentorPersonId).filter((id): id is string => Boolean(id)) }];
    });
    return { date: today.date, birthdays: rows };
  }

  /** Nomes de quem faz aniversário no ministério, grupo ou mentoria de quem consulta. Sem telefone. */
  async careToday(actor: AuthUser, now = new Date()) {
    const pilot = await this.pilot.getPilotChurch();
    assertChurchRole(actor, pilot, [
      ROLE_CODES.MEMBRO, ROLE_CODES.CONVIDADO, ROLE_CODES.LIDER_MINISTERIO,
      ROLE_CODES.PASTOR, ROLE_CODES.SECRETARIA, ROLE_CODES.PLATFORM_ADMIN,
    ]);
    const zone = await this.settings.getBirthdayTimeZone(pilot, now);
    const today = zonedCivilParts(now, zone);
    if (!actor.personId) return { date: today.date, birthdays: [] as CareBirthday[] };
    const personId = actor.personId;
    const [ministries, groups, mentored] = await Promise.all([
      this.prisma.ministry.findMany({
        where: {
          churchId: pilot.churchId,
          OR: [
            { leaderPersonId: personId },
            { ministryMemberships: { some: { personId, role: "LIDER", status: "ATIVO", endedAt: null } } },
          ],
        },
        select: { ministryMemberships: { where: { status: "ATIVO", endedAt: null, personId: { not: personId } }, select: { personId: true } } },
      }),
      this.prisma.smallGroup.findMany({
        where: {
          churchId: pilot.churchId,
          OR: [
            { leaderPersonId: personId },
            { members: { some: { personId, role: "LEADER" } } },
          ],
        },
        select: { members: { where: { personId: { not: personId } }, select: { personId: true } } },
      }),
      this.prisma.discipleshipEnrollment.findMany({
        where: { mentorPersonId: personId, status: "ACTIVE", personId: { not: personId }, track: { churchId: pilot.churchId } },
        select: { personId: true },
      }),
    ]);
    const ids = [...new Set([
      ...ministries.flatMap(row => row.ministryMemberships.map(item => item.personId)),
      ...groups.flatMap(row => row.members.map(item => item.personId)),
      ...mentored.map(row => row.personId),
    ])];
    if (!ids.length) return { date: today.date, birthdays: [] as CareBirthday[] };
    const people = await this.prisma.person.findMany({
      where: { id: { in: ids }, organizationId: pilot.organizationId, status: "ACTIVE", birthDate: { not: null } },
      select: { id: true, displayName: true, birthDate: true },
    });
    const birthdays = people.flatMap(person => {
      if (!person.birthDate || person.birthDate.toISOString().slice(5, 10) !== today.date.slice(5)) return [];
      return [{ id: person.id, name: person.displayName, date: today.date }];
    });
    birthdays.sort((a, b) => a.name.localeCompare(b.name, "pt-BR") || a.id.localeCompare(b.id));
    return { date: today.date, birthdays };
  }

  async run(actor: AuthUser, now = new Date()) {
    const pilot = await this.staff(actor);
    return this.runForChurch(pilot, now);
  }

  async runScheduled(now: Date) {
    const pilot = await this.pilot.getPilotChurch();
    return this.runForChurch(pilot, now);
  }

  private async runForChurch(pilot: { organizationId: string; churchId: string }, now: Date) {
    const [hour, zone] = await Promise.all([
      this.settings.getBirthdayHour(pilot, now),
      this.settings.getBirthdayTimeZone(pilot, now),
    ]);
    if (isBeforeConfiguredHour(now, hour, zone)) {
      return { skipped: true, reason: "BEFORE_CONFIGURED_HOUR" as const, hour, created: 0 };
    }
    const today = zonedCivilParts(now, zone).date;
    const people = await this.people(pilot, {});
    const birthdays = people.filter(person => person.birthDate?.toISOString().slice(5, 10) === today.slice(5));
    const birthdayIds = birthdays.map(person => person.id);
    const officeRoles = [ROLE_CODES.PASTOR, ROLE_CODES.SECRETARIA];
    const [office, ministries, groups] = birthdayIds.length ? await Promise.all([
      this.prisma.user.findMany({
        where: { status: "ACTIVE", grants: { some: { organizationId: pilot.organizationId, churchId: pilot.churchId, role: { code: { in: officeRoles } } } } },
        select: { personId: true },
      }),
      this.prisma.ministryMembership.findMany({
        where: { churchId: pilot.churchId, personId: { in: birthdayIds }, status: "ATIVO", endedAt: null },
        select: { personId: true, ministry: { select: { leaderPersonId: true, ministryMemberships: {
          where: { status: "ATIVO", role: "LIDER", endedAt: null }, select: { personId: true },
        } } } },
      }),
      this.prisma.smallGroupMember.findMany({
        where: { personId: { in: birthdayIds }, group: { churchId: pilot.churchId } },
        select: { personId: true, group: { select: { leaderPersonId: true, members: {
          where: { role: "LEADER" }, select: { personId: true },
        } } } },
      }),
    ]) : [[], [], []] as const;
    const officeIds = office.map(row => row.personId);
    const deliveries = birthdays.flatMap(person => {
      const leaders = ministries.filter(row => row.personId === person.id).flatMap(row => [
        row.ministry.leaderPersonId, ...row.ministry.ministryMemberships.map(item => item.personId),
      ]);
      const groupLeaders = groups.filter(row => row.personId === person.id).flatMap(row => [
        row.group.leaderPersonId, ...row.group.members.map(item => item.personId),
      ]);
      const mentors = person.enrollments.filter(item => item.status === "ACTIVE").map(item => item.mentorPersonId);
      return caredRecipients(person.id, [...officeIds, ...leaders, ...groupLeaders, ...mentors])
        .map(recipientPersonId => ({ recipientPersonId, subjectPersonId: person.id }));
    });
    const subjectsByRecipient = new Map<string, Set<string>>();
    for (const delivery of deliveries) {
      const subjects = subjectsByRecipient.get(delivery.recipientPersonId) ?? new Set<string>();
      subjects.add(delivery.subjectPersonId);
      subjectsByRecipient.set(delivery.recipientPersonId, subjects);
    }
    const recipients = [...subjectsByRecipient.keys()];
    const occasionDate = new Date(`${today}T00:00:00.000Z`);
    const existing = await this.prisma.birthdayNotice.findMany({
      where: { churchId: pilot.churchId, occasionDate, recipientPersonId: { in: recipients } },
      select: { id: true, recipientPersonId: true },
    });
    const seen = new Set(existing.map(row => row.recipientPersonId));
    const fresh = recipients.filter(id => !seen.has(id));
    let created = 0;
    if (fresh.length) {
      const result = await this.prisma.birthdayNotice.createMany({
        data: fresh.map(recipientPersonId => ({
          organizationId: pilot.organizationId, churchId: pilot.churchId, recipientPersonId, occasionDate,
        })),
        skipDuplicates: true,
      });
      created = result.count;
    }
    const stored = fresh.length ? await this.prisma.birthdayNotice.findMany({
      where: { churchId: pilot.churchId, occasionDate, recipientPersonId: { in: recipients } },
      select: { id: true, recipientPersonId: true },
    }) : existing;
    const noticeByRecipient = new Map(stored.map(row => [row.recipientPersonId, row.id]));
    const subjectRows = [...subjectsByRecipient.entries()].flatMap(([recipientPersonId, subjects]) => {
      const noticeId = noticeByRecipient.get(recipientPersonId);
      return noticeId ? [...subjects].map(subjectPersonId => ({ noticeId, subjectPersonId })) : [];
    });
    if (subjectRows.length && this.prisma.birthdayNoticeSubject?.createMany) {
      await this.prisma.birthdayNoticeSubject.createMany({ data: subjectRows, skipDuplicates: true });
    }
    return {
      skipped: false, reason: null, hour, date: today, created,
      title: "Há aniversariantes hoje na congregação.",
    };
  }

  async dispatchWhatsapp(
    actor: AuthUser,
    input: { personId?: string; message?: string; recipientName?: string },
    env: NodeJS.ProcessEnv = process.env,
  ) {
    const pilot = await this.staff(actor);
    const adapter = readWhatsappAdapter(env);
    const message = input.message?.trim() ?? "";
    const personId = input.personId?.trim() ?? "";
    if (message.length < 2 || message.length > 1200) {
      throw new BadRequestException("Escreva a mensagem antes de confirmar o destinatário.");
    }
    if (/wa\.me|api\.whatsapp|web\.whatsapp|graph\.facebook/i.test(message)) {
      throw new BadRequestException("A mensagem não pode apontar para um provedor externo.");
    }
    const fixture = findBirthdayFixture(personId);
    if (personId.startsWith("qa_birthday_") && !fixture) {
      throw new BadRequestException("Fixture não identificada.");
    }
    const recipient = fixture
      ? this.syntheticRecipient(fixture, input.recipientName, env)
      : await this.congregationRecipient(pilot, personId, input.recipientName);
    await this.prisma.auditLog.create({
      data: {
        actorUserId: actor.userId,
        action: adapter === "sandbox" ? "birthday.whatsapp.sandbox" : "birthday.whatsapp.noop",
        resourceType: "person",
        resourceId: personId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        outcome: "SUCCESS",
        metadata: {
          adapter,
          externalDelivery: false,
          recipientConfirmed: true,
          recipientName: recipient.name,
          messageLength: message.length,
        },
      },
    });
    return this.whatsappReceipt(adapter, personId, recipient.name);
  }

  async latestWhatsappReceipt(actor: AuthUser, personId: string) {
    const pilot = await this.staff(actor);
    const row = await this.prisma.auditLog.findFirst({
      where: {
        churchId: pilot.churchId,
        resourceType: "person",
        resourceId: personId,
        action: { in: ["birthday.whatsapp.sandbox", "birthday.whatsapp.noop"] },
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, action: true, metadata: true, createdAt: true },
    });
    if (!row) return { receipt: null };
    const metadata = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
      ? row.metadata as { adapter?: WhatsappAdapter; recipientName?: string }
      : {};
    const adapter = metadata.adapter === "noop" ? "noop" : "sandbox";
    return {
      receipt: {
        id: row.id,
        adapter,
        externalDelivery: false,
        recipient: { id: personId, name: metadata.recipientName ?? "", confirmed: true },
        createdAt: row.createdAt.toISOString(),
        notice: this.whatsappReceipt(adapter, personId, metadata.recipientName ?? "").notice,
      },
    };
  }

  private syntheticRecipient(
    fixture: { name: string; blocked?: boolean },
    recipientName: string | undefined,
    env: NodeJS.ProcessEnv,
  ) {
    if (readFixtureRuntime(env) === "off") {
      throw new BadRequestException("Fixture disponível apenas em DEV ou QA.");
    }
    if (fixture.blocked) throw new BadRequestException("Esta fixture não recebe mensagem.");
    if (!recipientConfirmed(fixture.name, recipientName ?? "")) {
      throw new BadRequestException("Confirme o nome do destinatário.");
    }
    return { name: fixture.name };
  }

  private async congregationRecipient(
    pilot: { organizationId: string; churchId: string },
    personId: string,
    recipientName: string | undefined,
  ) {
    const person = await this.prisma.person.findFirst({
      where: {
        id: personId,
        organizationId: pilot.organizationId,
        status: "ACTIVE",
        OR: [
          { homeChurchId: pilot.churchId },
          { memberships: { some: { churchId: pilot.churchId, status: "ACTIVE" } } },
        ],
      },
      select: {
        displayName: true, phone: true, isMinor: true,
        communicationConsents: {
          where: { churchId: pilot.churchId },
          select: { whatsappOptIn: true, revokedAt: true },
        },
      },
    });
    if (!person) throw new NotFoundException("Destinatário não encontrado nesta congregação.");
    if (!recipientConfirmed(person.displayName, recipientName ?? "")) {
      throw new BadRequestException("Confirme o nome do destinatário antes de registrar.");
    }
    const preference = person.communicationConsents[0];
    const blocked = Boolean(preference && (!preference.whatsappOptIn || preference.revokedAt));
    if (person.isMinor || blocked || !person.phone) {
      throw new BadRequestException("Este destinatário não pode receber a mensagem de exemplo.");
    }
    return { name: person.displayName };
  }

  private whatsappReceipt(adapter: WhatsappAdapter, personId: string, name: string) {
    const recorded = adapter === "sandbox";
    return {
      adapter,
      externalDelivery: false as const,
      recorded,
      recipient: { id: personId, name, confirmed: true as const },
      notice: recorded
        ? "Nenhum WhatsApp externo foi enviado. O envio real não é feito. O adaptador sandbox registrou o destinatário nesta congregação."
        : "Nenhum WhatsApp externo foi enviado. O envio real não é feito. O adaptador noop confirmou o destinatário e não entregou a mensagem.",
    };
  }

  private async staff(actor: AuthUser) {
    const pilot = await this.pilot.getPilotChurch();
    assertChurchRole(actor, pilot, [ROLE_CODES.SECRETARIA, ROLE_CODES.PASTOR, ROLE_CODES.PLATFORM_ADMIN]);
    return pilot;
  }

  private async assertFilters(actor: AuthUser, query: { ministryId?: string; groupId?: string; trackId?: string }) {
    const bindings = await this.prisma.accessScopeBinding.findMany({
      where: { grantId: { in: actor.grants.flatMap(grant => "id" in grant && grant.id ? [String(grant.id)] : []) } },
      select: { kind: true, scopeId: true },
    });
    if (query.ministryId) assertOperationalScope(actor, bindings, "MINISTRY", query.ministryId);
    if (query.groupId) assertOperationalScope(actor, bindings, "GROUP", query.groupId);
    if (query.trackId) assertOperationalScope(actor, bindings, "TRACK", query.trackId);
  }

  private people(pilot: { organizationId: string; churchId: string }, query: { ministryId?: string; groupId?: string }) {
    return this.prisma.person.findMany({
      where: {
        organizationId: pilot.organizationId, status: "ACTIVE", birthDate: { not: null },
        OR: [
          { homeChurchId: pilot.churchId },
          { memberships: { some: { churchId: pilot.churchId, status: "ACTIVE" } } },
          { discipleshipEnrollments: { some: { status: "ACTIVE", track: { churchId: pilot.churchId } } } },
        ],
        ...(query.ministryId ? { ministryMemberships: { some: { ministryId: query.ministryId, churchId: pilot.churchId, status: "ATIVO", endedAt: null } } } : {}),
        ...(query.groupId ? { smallGroupMemberships: { some: { groupId: query.groupId, group: { churchId: pilot.churchId } } } } : {}),
      },
      select: {
        id: true, displayName: true, birthDate: true,
        discipleshipEnrollments: { select: { status: true, trackId: true, mentorPersonId: true, track: { select: { churchId: true } } } },
      },
    }).then(rows => rows.map(row => ({
      ...row,
      enrollments: row.discipleshipEnrollments.filter(item => item.track.churchId === pilot.churchId),
    })));
  }
}
