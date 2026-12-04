import { planMonth, presentMonthlySimulation, type MonthModule, type MonthRosterState, type MonthState } from "./roster-month-plan";
import { louvorPositionRules } from "@idbrf/shared";
import { cultsInMonth } from "./roster-module-policy";

const functions = louvorPositionRules();
const people = Array.from({ length: 34 }, (_, index) => ({
  personId: `louvor-${String(index + 1).padStart(2, "0")}`,
  name: `Integrante ${index + 1}`,
  ministryIds: ["louvor-demo"],
  availability: [],
  impediments: [],
}));

function state(extra: Partial<MonthState> = {}, modulePatch: Partial<MonthModule> = {}): MonthState {
  const module: MonthModule = {
    id: "modulo-louvor", name: "Banda", louvor: true, manual: false,
    minIntervalDays: 7, maxMonthlyAssignments: 4, volunteerIds: people.map(person => person.personId),
    positions: { thursday_evening: functions, sunday_morning: functions, sunday_evening: functions },
    qualifications: {}, couples: [],
    ...modulePatch,
  };
  return {
    month: "2027-01", churchId: "riacho", ministryId: "louvor-demo",
    calendar: [], modules: [module], people, rosters: [], history: [],
    monthlySurveyRequired: false,
    ...extra,
  };
}

function team(perFunction: number) {
  const qualifications: Record<string, string[]> = {};
  let cursor = 0;
  for (const position of functions) {
    qualifications[position.qualification] = people.slice(cursor, cursor + perFunction).map(person => person.personId);
    cursor += perFunction;
  }
  const multi = people[cursor];
  qualifications.ministro = [...qualifications.ministro, multi.personId];
  qualifications.guitarra = [...qualifications.guitarra, multi.personId];
  return { qualifications, multiId: multi.personId };
}

describe("Louvor: sorteio por função", () => {
  it("troca a vaga genérica por função e não preenche quem não tem a habilitação", () => {
    const generic = [{ label: "Equipe de Louvor", count: 7, couple: false }];
    const current = state({}, {
      positions: { thursday_evening: generic, sunday_morning: generic, sunday_evening: generic },
      qualifications: { bateria: [people[0].personId] },
    });
    const simulation = planMonth(current);
    expect(simulation.services).toHaveLength(14);
    expect(simulation.services.every(service => service.slots.length === 7)).toBe(true);
    expect(simulation.services.every(service => service.slots.every(slot => slot.requiredQualification))).toBe(true);
    expect(simulation.services.every(service => service.slots.every(slot => slot.roleLabel !== "Equipe de Louvor"))).toBe(true);
    expect(simulation.services.every(service => !/thursday_evening|sunday_morning|sunday_evening/.test(service.title))).toBe(true);
    expect(simulation.services.find(service => service.serviceType === "thursday_evening")?.title).toContain("quinta-feira à noite");
    const drum = simulation.services[0].slots.find(slot => slot.roleLabel === "Bateria");
    const guitar = simulation.services[0].slots.find(slot => slot.roleLabel === "Guitarra");
    expect(drum?.personId).toBe(people[0].personId);
    expect(guitar?.personId).toBeUndefined();
    expect(guitar?.reasonCodes.some(code => code === "ROLE_NOT_APPROVED" || code === "POSITION_NOT_QUALIFIED")).toBe(true);
  });

  it("sorteia janeiro/2027 inteiro, uma pessoa por função, sem repetir no mesmo culto", () => {
    const { qualifications, multiId } = team(3);
    const current = state({}, {
      qualifications, minIntervalDays: 0, maxMonthlyAssignments: 8, louvorWeekBlock: true,
    });
    const first = planMonth(current);
    const second = planMonth(current);
    expect(first.services).toHaveLength(14);
    expect(first.services.map(service => service.slots.map(slot => slot.personId)))
      .toEqual(second.services.map(service => service.slots.map(slot => slot.personId)));
    for (const service of first.services) {
      expect(service.slots.map(slot => slot.roleLabel)).toEqual(functions.map(position => position.label));
      const filled = service.slots.flatMap(slot => slot.personId ? [slot.personId] : []);
      expect(filled).toHaveLength(functions.length);
      expect(new Set(filled).size).toBe(filled.length);
      for (const slot of service.slots) {
        const qualification = functions.find(position => position.label === slot.roleLabel)?.qualification ?? "";
        expect(qualifications[qualification]).toContain(slot.personId);
      }
      expect(filled.filter(id => id === multiId).length).toBeLessThanOrEqual(1);
    }
  });

  it("mantém a bateria aberta quando não há baterista e não usa o guitarrista", () => {
    const { qualifications } = team(2);
    qualifications.bateria = [];
    const simulation = planMonth(state({}, { qualifications, minIntervalDays: 0, maxMonthlyAssignments: 8 }));
    const morning = simulation.services.find(service => service.serviceType === "sunday_morning");
    const drum = morning?.slots.find(slot => slot.roleLabel === "Bateria");
    const guitar = morning?.slots.find(slot => slot.roleLabel === "Guitarra");
    expect(drum?.personId).toBeUndefined();
    expect(drum?.reasonCodes.some(code => code === "ROLE_NOT_APPROVED" || code === "POSITION_NOT_QUALIFIED")).toBe(true);
    expect(guitar?.personId).toBeTruthy();
    expect(qualifications.guitarra).toContain(guitar?.personId);
  });

  it("não escala o baterista impedido nem o coloca em outra função", () => {
    const drummer = people[0];
    const other = people[1];
    const current = state({
      people: [
        { ...drummer, impediments: [{ startsAt: "2027-01-03T00:00:00.000Z", endsAt: "2027-01-04T00:00:00.000Z" }] },
        other,
      ],
    }, {
      volunteerIds: [drummer.personId, other.personId],
      positions: {
        sunday_morning: [
          { label: "Bateria", count: 1, couple: false, qualification: "bateria" },
          { label: "Guitarra", count: 1, couple: false, qualification: "guitarra" },
        ],
      },
      qualifications: { bateria: [drummer.personId], guitarra: [other.personId] },
      minIntervalDays: 0,
      maxMonthlyAssignments: 8,
    });
    const morning = planMonth(current).services.find(service => service.serviceAt.startsWith("2027-01-03"));
    const drum = morning?.slots.find(slot => slot.roleLabel === "Bateria");
    expect(drum?.personId).toBeUndefined();
    expect(drum?.reasonCodes).toContain("IMPEDIMENT");
    expect(morning?.slots.find(slot => slot.roleLabel === "Guitarra")?.personId).toBe(other.personId);
  });

  it("o ministro também fica de fora quando a regra o impede", () => {
    const minister = people[0];
    const vocal = people[1];
    const current = state({
      people: [
        { ...minister, impediments: [{ startsAt: "2027-01-10T00:00:00.000Z", endsAt: "2027-01-11T00:00:00.000Z" }] },
        vocal,
      ],
    }, {
      volunteerIds: [minister.personId, vocal.personId],
      positions: { sunday_morning: functions.filter(position => position.qualification === "ministro" || position.qualification === "back_vocal") },
      qualifications: { ministro: [minister.personId], back_vocal: [vocal.personId] },
      minIntervalDays: 0,
      maxMonthlyAssignments: 8,
      louvorWeekBlock: true,
    });
    const services = planMonth(current).services.filter(service => service.serviceType === "sunday_morning");
    const blocked = services.find(service => service.serviceAt.startsWith("2027-01-10"));
    const openDay = services.find(service => service.serviceAt.startsWith("2027-01-03"));
    expect(blocked?.slots.find(slot => slot.roleLabel === "Ministro de louvor")?.personId).toBeUndefined();
    expect(blocked?.slots.find(slot => slot.roleLabel === "Ministro de louvor")?.reasonCodes).toContain("IMPEDIMENT");
    expect(blocked?.slots.find(slot => slot.roleLabel === "Back vocal")?.personId).toBe(vocal.personId);
    expect(openDay?.slots.find(slot => slot.roleLabel === "Ministro de louvor")?.personId).toBe(minister.personId);
    expect(services.every(service => service.slots.filter(slot => slot.personId === minister.personId).length <= 1)).toBe(true);
  });

  it("não oferece na outra função quem já foi sorteado no mesmo culto", () => {
    const { qualifications } = team(2);
    const preview = presentMonthlySimulation(state({}, { qualifications, minIntervalDays: 0, maxMonthlyAssignments: 8 }));
    const culto = preview.rosters[0];
    const taken = new Set(culto.positions.flatMap(position => position.personId ? [position.personId] : []));
    for (const position of culto.positions) {
      const others = (position.candidates ?? []).map(candidate => candidate.personId);
      expect(others.some(id => taken.has(id) && id !== position.personId)).toBe(false);
    }
  });

  it("não escala a mesma pessoa duas vezes no domingo nem ultrapassa o limite mensal", () => {
    const { qualifications } = team(3);
    const simulation = planMonth(state({}, { qualifications, minIntervalDays: 0, maxMonthlyAssignments: 4, louvorWeekBlock: true }));
    const assignments = simulation.services.flatMap(service =>
      service.slots.filter(slot => slot.personId).map(slot => ({ personId: slot.personId!, at: service.serviceAt })));
    const januarySundays = simulation.services.filter(service => service.serviceType.startsWith("sunday"));
    for (const day of new Set(januarySundays.map(service => service.serviceAt.slice(0, 10)))) {
      const sameDay = januarySundays.filter(service => service.serviceAt.slice(0, 10) === day)
        .flatMap(service => service.slots.flatMap(slot => slot.personId ? [slot.personId] : []));
      expect(new Set(sameDay).size).toBe(sameDay.length);
    }
    for (const id of people.map(person => person.personId)) {
      expect(assignments.filter(assignment => assignment.personId === id).length).toBeLessThanOrEqual(4);
    }
  });

  it("inclui a regra efetiva no fingerprint e altera o sorteio da mesma semana", () => {
    const minister = people[0];
    const position = [{ label: "Ministro de louvor", count: 1, couple: false, qualification: "ministro" }];
    const withBlock = state({ people: [minister] }, {
      volunteerIds: [minister.personId],
      positions: { thursday_evening: position, sunday_morning: position, sunday_evening: position },
      qualifications: { ministro: [minister.personId] },
      minIntervalDays: 0,
      maxMonthlyAssignments: 31,
      louvorWeekBlock: true,
    });
    const withoutBlock = structuredClone(withBlock);
    withoutBlock.modules[0].louvorWeekBlock = false;
    const locked = planMonth(withBlock);
    const relaxed = planMonth(withoutBlock);
    expect(locked.fingerprint).not.toBe(relaxed.fingerprint);
    const lockedCount = locked.services.flatMap(service => service.slots).filter(slot => slot.personId).length;
    const relaxedCount = relaxed.services.flatMap(service => service.slots).filter(slot => slot.personId).length;
    expect(relaxedCount).toBeGreaterThan(lockedCount);
  });

  it("reconcilia 27 rascunhos e 189 vagas vazias e preserva publicada e ocupada", () => {
    const generic = [{ label: "Equipe de Louvor", count: 7, couple: false }];
    const cults = [...cultsInMonth("2026-12"), ...cultsInMonth("2027-01")];
    expect(cults).toHaveLength(27);
    const drafts: MonthRosterState[] = cults.map((cult, index) => ({
      id: `draft-${index}`,
      moduleId: "modulo-louvor",
      serviceAt: cult.serviceAt.toISOString(),
      status: "DRAFT",
      title: `Louvor · ${cult.serviceType}`,
      slots: Array.from({ length: 7 }, (_, slot) => ({
        id: `draft-${index}-slot-${slot}`,
        roleLabel: "Equipe de Louvor",
        requiresCouple: false,
        requiredQualification: null,
      })),
    }));
    expect(drafts.reduce((sum, roster) => sum + roster.slots.length, 0)).toBe(189);
    const publishedAt = cults.find(cult => cult.serviceType === "sunday_morning")!.serviceAt.toISOString();
    const published: MonthRosterState = {
      id: "publicado", moduleId: "modulo-publicado", serviceAt: publishedAt, status: "PUBLISHED",
      title: "Louvor · sunday_morning",
      slots: [{ id: "pub-slot", roleLabel: "Bateria", requiresCouple: false, requiredQualification: null, personId: "pessoa-publicada" }],
    };
    const occupiedAt = cults.find(cult => cult.serviceType === "thursday_evening")!.serviceAt.toISOString();
    const occupied: MonthRosterState = {
      id: "ocupado", moduleId: "modulo-ocupado", serviceAt: occupiedAt, status: "DRAFT",
      title: "Louvor · thursday_evening",
      slots: [
        { id: "ocupada", roleLabel: "Equipe de Louvor", requiresCouple: false, requiredQualification: null, personId: people[3].personId },
        ...Array.from({ length: 6 }, (_, slot) => ({
          id: `ocupado-vazia-${slot}`, roleLabel: "Equipe de Louvor", requiresCouple: false, requiredQualification: null,
        })),
      ],
    };
    const { qualifications } = team(2);
    const december = planMonth(state({
      month: "2026-12",
      modules: [
        { ...state().modules[0], id: "modulo-louvor", positions: { thursday_evening: generic, sunday_morning: generic, sunday_evening: generic }, qualifications },
        { ...state().modules[0], id: "modulo-publicado", name: "Louvor publicado", positions: { sunday_morning: generic } },
        { ...state().modules[0], id: "modulo-ocupado", name: "Louvor legado", positions: { thursday_evening: generic } },
      ],
      rosters: [...drafts.filter(roster => roster.serviceAt.startsWith("2026-12") || roster.serviceAt.includes("2026-12")), published, occupied],
    }));
    const emptyDrafts = december.services.filter(service => service.moduleId === "modulo-louvor" && service.serviceAt.startsWith("2026-12"));
    expect(emptyDrafts.length).toBeGreaterThan(0);
    expect(emptyDrafts.every(service => service.slots.length === 7 && service.slots.every(slot => slot.requiredQualification && slot.roleLabel !== "Equipe de Louvor"))).toBe(true);
    expect(emptyDrafts.every(service => !service.title.includes("_"))).toBe(true);
    const keptPublished = december.services.find(service => service.rosterId === "publicado");
    expect(keptPublished?.status).toBe("PUBLISHED");
    expect(keptPublished?.slots).toEqual([expect.objectContaining({ id: "pub-slot", roleLabel: "Bateria", personId: "pessoa-publicada", requiredQualification: null })]);
    expect(keptPublished?.title).toBe("Louvor · domingo de manhã");
    const review = december.services.find(service => service.rosterId === "ocupado");
    const keptPerson = review?.slots.find(slot => slot.id === "ocupada");
    expect(keptPerson).toMatchObject({ personId: people[3].personId, requiredQualification: null, reasonCodes: ["LOUVOR_LEGACY_REVIEW"] });
    expect(review?.slots.filter(slot => slot.id !== "ocupada").every(slot => slot.requiredQualification)).toBe(true);
    const again = planMonth(state({
      month: "2026-12",
      rosters: emptyDrafts.map(service => ({
        id: service.rosterId ?? service.key,
        moduleId: service.moduleId,
        serviceAt: service.serviceAt,
        status: "DRAFT" as const,
        title: service.title,
        slots: service.slots.map(slot => ({
          id: slot.id ?? slot.key,
          roleLabel: slot.roleLabel,
          requiresCouple: slot.requiresCouple,
          requiredQualification: slot.requiredQualification,
          personId: slot.personId,
          partnerPersonId: slot.partnerPersonId,
        })),
      })),
    }, { qualifications, positions: { thursday_evening: functions, sunday_morning: functions, sunday_evening: functions } }));
    expect(again.services.map(service => service.slots.map(slot => [slot.roleLabel, slot.requiredQualification])))
      .toEqual(emptyDrafts.map(service => service.slots.map(slot => [slot.roleLabel, slot.requiredQualification])));
    for (const [index, service] of emptyDrafts.entries()) {
      service.slots.forEach((slot, slotIndex) => {
        if (slot.personId) expect(again.services[index].slots[slotIndex].personId).toBe(slot.personId);
      });
    }
  });

  it("não troca vaga genérica da Atmosfera", () => {
    const simulation = planMonth({
      month: "2026-12", churchId: "riacho", ministryId: "atmosfera", calendar: [],
      modules: [{
        id: "recepcao", name: "Recepção", manual: false, louvor: false,
        minIntervalDays: 0, maxMonthlyAssignments: 4,
        positions: { sunday_morning: [{ label: "Recepção", count: 2, couple: false }] },
        volunteerIds: [], couples: [], qualifications: {},
      }],
      people: [], history: [],
      rosters: [{
        id: "atm", moduleId: "recepcao", serviceAt: "2026-12-06T13:00:00.000Z", status: "DRAFT", title: "Recepção",
        slots: [
          { id: "a", roleLabel: "Recepção", requiresCouple: false, requiredQualification: null },
          { id: "b", roleLabel: "Recepção", requiresCouple: false, requiredQualification: null },
        ],
      }],
    });
    const roster = simulation.services.find(service => service.rosterId === "atm");
    expect(roster?.slots.map(slot => slot.roleLabel)).toEqual(["Recepção", "Recepção"]);
    expect(roster?.slots.every(slot => !slot.requiredQualification)).toBe(true);
  });

  it("respeita a pesquisa mensal quando já foi respondida", () => {
    const { qualifications } = team(2);
    const result = planMonth(state({ monthlySurveyRequired: true }, { qualifications }));
    expect(result.services.every(service => service.slots.every(slot => !slot.personId))).toBe(true);
    expect(result.services[0].slots[0].reasonCodes).toContain("MONTHLY_UNANSWERED");
  });
});
