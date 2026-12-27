import type { ExistingAssignment } from "./preview-domain/types";
import { utcWeeklyWindowsToRiachoLocal } from "./preview-domain/timezone-availability";
import { churchDayKey } from "./church-day";
import type { MonthCalendarItem, MonthModule, MonthPerson, MonthRosterState, MonthState } from "./roster-month-plan";
import { moduleIsManual } from "./roster-month-plan";
import { publicRosterName } from "./roster-person-name";
import { positionsForModule, rulesWithTeam, volunteerIdsByModule } from "./roster-module-runtime";
import { CULT_TYPES, type CultType } from "./roster-operating-rules";
import { classifyMinistry, readOrganizationConfig, type OrganizationConfig } from "../church-organization/organization-config";

type Db = Record<string, unknown> & {
  ministryRosterModule?: { findMany: (args: unknown) => Promise<Array<Record<string, unknown>>> };
  ministryMembership?: { findMany: (args: unknown) => Promise<Array<Record<string, unknown>>> };
  roster?: { findMany: (args: unknown) => Promise<Array<Record<string, unknown>>> };
  rosterAssignment?: { findMany: (args: unknown) => Promise<Array<Record<string, unknown>>> };
  rosterAvailabilityResponse?: { findMany: (args: unknown) => Promise<Array<{ personId: string; rosterIds: string[] }>> };
  volunteerAvailability?: { findMany: (args: unknown) => Promise<Array<{ personId: string; weekday: number; startMinute: number; endMinute: number }>> };
  volunteerImpediment?: { findMany: (args: unknown) => Promise<Array<{ personId: string; startsAt: Date; endsAt: Date }>> };
  churchServiceOccurrence?: { findMany: (args: unknown) => Promise<Array<{ serviceAt: Date; serviceType: string; status: string; title: string | null }>> };
  volunteerServingPreference?: { findMany: (args: unknown) => Promise<Array<Record<string, unknown>>> };
};

const ACTIVE = ["PENDING", "CONFIRMED"] as const;

export async function loadMonthState(
  db: Db,
  pilot: { organizationId: string; churchId: string },
  ministryId: string,
  month: string,
  ministrySlug = "",
): Promise<MonthState | null> {
  if (!db.ministryRosterModule?.findMany || !db.ministryMembership?.findMany || !db.roster?.findMany || !db.rosterAssignment?.findMany || !db.rosterAvailabilityResponse?.findMany || !db.volunteerAvailability?.findMany || !db.volunteerImpediment?.findMany) {
    return null;
  }
  const saved = await readOrganizationConfig(db, pilot);
  let configured: OrganizationConfig | null = null;
  if (saved.revision) {
    const ministries = (db as unknown as { ministry?: { findFirst?: (args: unknown) => Promise<{ id: string; name: string; slug: string } | null> } }).ministry;
    const ministry = await ministries?.findFirst?.({
      where: { id: ministryId, organizationId: pilot.organizationId, churchId: pilot.churchId },
      select: { id: true, name: true, slug: true },
    });
    if (ministry) {
      configured = saved.config;
      ministrySlug = ministry.slug;
    }
  }
  const ministryPattern = configured ? classifyMinistry(configured, { id: ministryId, slug: ministrySlug }).pattern : null;
  const [year, monthNumber] = month.split("-").map(Number);
  const from = new Date(Date.UTC(year, monthNumber - 1, 1, 3));
  const to = new Date(Date.UTC(year, monthNumber, 1, 3));
  const wide = { gte: new Date(+from - 60 * 86400000), lt: new Date(+to + 60 * 86400000) };
  const scope = { organizationId: pilot.organizationId, churchId: pilot.churchId };
  const [moduleRows, members, rosters, responses, occurrences] = await Promise.all([
    db.ministryRosterModule.findMany({ where: { ministryId }, select: { id: true, name: true, rules: true } }),
    db.ministryMembership.findMany({
      where: { ...scope, ministryId, status: "ATIVO", endedAt: null, person: { status: "ACTIVE" } },
      select: { personId: true, person: { select: { displayName: true, householdId: true } } },
    }),
    db.roster.findMany({
      where: { ...scope, serviceAt: wide },
      select: {
        id: true, ministryId: true, moduleId: true, title: true, serviceAt: true, serviceType: true, status: true,
        slots: { select: { id: true, roleLabel: true, requiresCouple: true, requiredQualification: true, assignments: { where: { status: { in: [...ACTIVE] } }, select: { personId: true, partnerPersonId: true, status: true } } } },
      },
    }),
    db.rosterAvailabilityResponse.findMany({ where: { churchId: pilot.churchId, month } }),
    db.churchServiceOccurrence?.findMany({ where: { ...scope, serviceAt: { gte: from, lt: to } } }) ?? Promise.resolve([]),
  ]);
  const teams = await volunteerIdsByModule(db as never, moduleRows.map(module => String(module.id)));
  const isLouvor = configured && ministryPattern
    ? configured.patterns[ministryPattern].requiresQualification
    : /louvor/i.test(ministrySlug);
  const modules = moduleRows.map(module => {
    const result = toModule(module, teams, isLouvor);
    if (!configured || !ministryPattern) return result;
    const override = configured.modules[String(module.id)];
    const pattern = configured.patterns[override?.pattern ?? ministryPattern];
    const raw = module.rules && typeof module.rules === "object" && !Array.isArray(module.rules)
      ? module.rules as Record<string, unknown> : {};
    const qualified = pattern.requiresQualification;
    const resolved = {
      ...result,
      positions: Object.fromEntries(CULT_TYPES.map(cult => [
        cult, positionsForModule(String(module.name ?? ""), cult, module.rules, { louvor: qualified, explicit: true }),
      ])),
    };
    return {
      ...resolved,
      louvor: qualified,
      louvorWeekBlock: !override?.pattern && typeof configured.ministries[ministryId]?.weekBlock === "boolean"
        ? configured.ministries[ministryId].weekBlock as boolean
        : pattern.weekBlock,
      configuredPattern: { ...pattern },
      manual: override?.manual ?? (pattern.manual || moduleIsManual(String(module.name ?? ""))),
      minIntervalDays: pattern.overrideModuleLimits || raw.minIntervalDays === undefined ? pattern.minIntervalDays : resolved.minIntervalDays,
      maxMonthlyAssignments: pattern.overrideModuleLimits || raw.maxMonthlyAssignments === undefined ? pattern.maxMonthlyAssignments : resolved.maxMonthlyAssignments,
    };
  });
  const volunteerIds = [...new Set(modules.flatMap(module => module.volunteerIds))];
  const peopleIds = members.map(member => String(member.personId)).filter(id => !volunteerIds.length || volunteerIds.includes(id));
  const [windows, impediments, preferences] = await Promise.all([
    db.volunteerAvailability.findMany({ where: { ...scope, personId: { in: peopleIds }, active: true } }),
    db.volunteerImpediment.findMany({ where: { ...scope, personId: { in: peopleIds }, startsAt: { lt: to }, endsAt: { gt: from } } }),
    db.volunteerServingPreference?.findMany({ where: { churchId: pilot.churchId, personId: { in: peopleIds } } }) ?? Promise.resolve([]),
  ]);
  // No Louvor, respostas para escalas de outros ministérios não são confirmação
  // de disponibilidade. Uma resposta vazia continua sendo "nenhum dia disponível".
  const datesByRoster = new Map(rosters.filter(roster =>
    !isLouvor || roster.ministryId === ministryId,
  ).map(roster => [String(roster.id), churchDayKey(new Date(String(roster.serviceAt)))]));
  const appliesToMonth = (response: { rosterIds: string[] }) =>
    !isLouvor || response.rosterIds.length === 0 ||
    response.rosterIds.some(rosterId => datesByRoster.has(rosterId));
  const preferenceByPerson = new Map(preferences.map(item => [String(item.personId), item]));
  const people: MonthPerson[] = members.filter(member => peopleIds.includes(String(member.personId))).map(member => {
    const person = member.person as { displayName?: string; householdId?: string | null };
    const preference = preferenceByPerson.get(String(member.personId));
    const answer = responses.find(item => item.personId === member.personId && appliesToMonth(item));
    return {
      personId: String(member.personId), name: publicRosterName(person?.displayName) ?? "", ministryIds: [ministryId],
      householdId: person?.householdId ?? null,
      availability: utcWeeklyWindowsToRiachoLocal(windows.filter(window => window.personId === member.personId)),
      impediments: impediments.filter(item => item.personId === member.personId).map(item => ({ startsAt: new Date(item.startsAt).toISOString(), endsAt: new Date(item.endsAt).toISOString() })),
      ...(answer ? { availableDates: [...new Set(answer.rosterIds.map(id => datesByRoster.get(id)).filter((date): date is string => Boolean(date)))] } : {}),
      onlyMorning: preference?.onlyMorning === true, onlyEvening: preference?.onlyEvening === true,
      onlyFirstSunday: preference?.onlyFirstSunday === true, onlySecondSunday: preference?.onlySecondSunday === true,
    };
  });
  const history: ExistingAssignment[] = rosters.flatMap(roster => (roster.slots as Array<Record<string, unknown>>).flatMap(slot => {
    const assignment = Array.isArray(slot.assignments) ? slot.assignments[0] as { personId?: string; partnerPersonId?: string | null; status?: string } : undefined;
    if (!assignment?.personId) return [];
    return [{
      assignmentId: String(slot.id), churchId: pilot.churchId, ministryId: String(roster.ministryId ?? ministryId), positionId: String(slot.roleLabel),
      rosterId: String(roster.id), slotId: String(slot.id), serviceAt: new Date(String(roster.serviceAt)).toISOString(),
      status: assignment.status === "CONFIRMED" ? "CONFIRMED" as const : "PENDING" as const,
      personId: assignment.personId, partnerPersonId: assignment.partnerPersonId ?? null,
    }];
  }));
  const monthRosters: MonthRosterState[] = rosters.filter(roster => roster.ministryId === ministryId && churchDayKey(new Date(String(roster.serviceAt))).startsWith(month)).map(roster => ({
    id: String(roster.id), moduleId: String(roster.moduleId ?? ""), serviceAt: new Date(String(roster.serviceAt)).toISOString(),
    status: roster.status === "PUBLISHED" || roster.status === "CLOSED" ? roster.status : "DRAFT", title: String(roster.title),
    ...(configured && typeof roster.serviceType === "string" ? { serviceType: roster.serviceType } : {}),
    slots: (roster.slots as Array<Record<string, unknown>>).map(slot => {
      const assignment = Array.isArray(slot.assignments) ? slot.assignments[0] as { personId?: string; partnerPersonId?: string | null } : undefined;
      return {
        id: String(slot.id), roleLabel: String(slot.roleLabel), requiresCouple: Boolean(slot.requiresCouple),
        requiredQualification: slot.requiredQualification ? String(slot.requiredQualification) : null,
        personId: assignment?.personId ?? null, partnerPersonId: assignment?.partnerPersonId ?? null,
      };
    }),
  }));
  const calendar: MonthCalendarItem[] = occurrences.map(item => ({
    serviceAt: new Date(item.serviceAt).toISOString(),
    serviceType: item.serviceType as CultType,
    status: item.status === "CANCELLED" ? "CANCELLED" : "SCHEDULED",
    title: item.title ?? undefined,
  }));
  // Na primeira geração de Louvor ainda não existem escalas para responder à pesquisa.
  // Respostas existentes são sempre respeitadas, inclusive respostas vazias.
  const hasResponses = responses.some(response => peopleIds.includes(String(response.personId)) && appliesToMonth(response));
  if (configured) {
    // Cada módulo pode usar um padrão próprio; a opção condicional depende das respostas recebidas.
    for (const module of modules) {
      if (module.configuredPattern?.survey === "IF_RESPONSES") {
        module.configuredPattern = { ...module.configuredPattern, survey: hasResponses ? "ALWAYS" : "NEVER" };
      }
    }
  }
  return { month, churchId: pilot.churchId, ministryId, calendar, modules, people, rosters: monthRosters, history,
    monthlySurveyRequired: !isLouvor || hasResponses,
    ...(configured ? { calendarTimes: configured.calendar } : {}) };
}

function toModule(module: Record<string, unknown>, teams: Map<string, string[]> | null, isLouvor: boolean): MonthModule {
  const rules = rulesWithTeam(module.rules, String(module.id), teams);
  const cults = ["thursday_evening", "sunday_morning", "sunday_evening", "special_event"] as const;
  return {
    id: String(module.id), name: String(module.name ?? ""), manual: moduleIsManual(String(module.name ?? "")), louvor: isLouvor,
    minIntervalDays: rules.minIntervalDays, maxMonthlyAssignments: rules.maxMonthlyAssignments,
    positions: Object.fromEntries(cults.map(cult => [cult, positionsForModule(String(module.name ?? ""), cult, module.rules, { louvor: isLouvor })])),
    volunteerIds: rules.volunteerIds ?? [], couples: rules.couples, qualifications: rules.qualifications,
  };
}
