import type { FormalMember } from "./ministry-desk";
import { ROSTER_LOCATION_LABELS, type EscalaAssignment, type EscalaModule, type EscalaPosition, type MinistryEscala, rosterModuleContains } from "./ministry-presentation";
import { publicRosterName } from "./roster-person-name";

export function normalizeRosterSearch(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();
}

export function activeRosterAssignments(position: EscalaPosition): EscalaAssignment[] {
  return position.assignments.filter(item => item.status === "PENDING" || item.status === "CONFIRMED");
}

export function rosterMemberNames(members: readonly FormalMember[] = []) {
  return new Map(members.flatMap(member => {
    const name = publicRosterName(member.displayName);
    return name ? [[member.personId, name] as const] : [];
  }));
}

export function assignmentPeople(assignment: EscalaAssignment, names: ReadonlyMap<string, string>) {
  const people = [{
    id: assignment.personId,
    name: publicRosterName(assignment.personName) ?? names.get(assignment.personId) ?? "Integrante escalado",
    status: assignment.personResponseStatus ?? assignment.status,
  }];
  if (assignment.partnerPersonId) {
    people.push({
      id: assignment.partnerPersonId,
      name: publicRosterName(assignment.partnerName) ?? names.get(assignment.partnerPersonId) ?? "Parceiro escalado",
      status: assignment.partnerResponseStatus ?? assignment.status,
    });
  }
  return people;
}

export function rosterLocation(position: EscalaPosition) {
  return Object.entries(ROSTER_LOCATION_LABELS).flatMap(([field, label]) => {
    const value = position[field as keyof typeof ROSTER_LOCATION_LABELS];
    return value ? [`${label}: ${value}`] : [];
  }).join(" · ");
}

export function rosterMatchesSearch(roster: MinistryEscala, query: string, moduleNames: ReadonlyMap<string, string>, names: ReadonlyMap<string, string>) {
  const terms = normalizeRosterSearch(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const values = [roster.title, moduleNames.get(roster.moduleId ?? "") ?? "", ...roster.functions];
  for (const position of roster.positions ?? []) {
    values.push(position.label, rosterLocation(position));
    for (const assignment of activeRosterAssignments(position)) {
      values.push(...assignmentPeople(assignment, names).map(person => person.name));
    }
  }
  const haystack = normalizeRosterSearch(values.join(" "));
  return terms.every(term => haystack.includes(term));
}

export function rosterFunctionColumns(rosters: readonly MinistryEscala[]) {
  const columns = new Map<string, string>();
  for (const roster of rosters) {
    for (const position of roster.positions ?? []) {
      const key = normalizeRosterSearch(position.label);
      if (!columns.has(key)) columns.set(key, position.label);
    }
  }
  return [...columns].map(([key, label]) => ({ key, label }));
}

export type RosterDistributionEntry = {
  rosterId: string;
  serviceAt: string;
  title: string;
  team: string;
  role: string;
  status: string;
  rosterStatus: string;
};

export function rosterDistribution(
  rosters: readonly MinistryEscala[],
  moduleNames: ReadonlyMap<string, string>,
  names: ReadonlyMap<string, string>,
  members: readonly FormalMember[] = [],
  modules: readonly EscalaModule[] = [],
  moduleFilter = "",
  moduleOnly = false,
) {
  const people = new Map<string, { id: string; name: string; entries: RosterDistributionEntry[] }>();
  const scopedModules = moduleFilter ? modules.filter(module => module.id === moduleFilter) : modules;
  for (const member of members) {
    if (member.status !== "ATIVO") continue;
    if ((moduleFilter || moduleOnly) && !scopedModules.some(module => rosterModuleContains(module, member.personId))) continue;
    people.set(member.personId, {
      id: member.personId,
      name: names.get(member.personId) ?? "Integrante",
      entries: [],
    });
  }
  for (const roster of rosters) {
    for (const position of roster.positions ?? []) {
      for (const assignment of activeRosterAssignments(position)) {
        for (const person of assignmentPeople(assignment, names)) {
          const row = people.get(person.id) ?? { id: person.id, name: person.name, entries: [] };
          row.entries.push({
            rosterId: roster.id,
            serviceAt: roster.serviceAt,
            title: roster.title,
            team: moduleNames.get(roster.moduleId ?? "") ?? "Geral",
            role: position.label,
            status: person.status,
            rosterStatus: roster.status,
          });
          people.set(person.id, row);
        }
      }
    }
  }
  return [...people.values()].sort((a, b) => b.entries.length - a.entries.length || a.name.localeCompare(b.name, "pt-BR"));
}
