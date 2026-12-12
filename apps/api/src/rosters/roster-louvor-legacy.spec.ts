import { ConflictException, ForbiddenException } from "@nestjs/common";
import { louvorPositionRules } from "@idbrf/shared";
import type { AuthUser } from "../auth/types/auth-user";
import { MinistriesService } from "../ministries/ministries.service";
import { PersonalRosterService } from "./personal-roster.service";
import { cultsInMonth } from "./roster-module-policy";

const ORG = "org";
const CHURCH = "riacho";
const FUNCTIONS = louvorPositionRules().map(item => item.qualification);

function user(personId: string, role = "LIDER_MINISTERIO"): AuthUser {
  return {
    userId: personId, personId, email: `${personId}@example.test`,
    grants: [{ roleCode: role, organizationId: ORG, churchId: CHURCH, ministryId: "louvor" }],
  };
}

function legacyDatabase() {
  const cults = [...cultsInMonth("2026-12"), ...cultsInMonth("2027-01")];
  const names = ["Helena Souza", "Bruno Luz", "Caio Mendes", "Diana Rocha", "Eva Nunes", "Fabio Lima", "Gabi Torres", "Heitor Dias", "Iris Campos", "Joao Pires", "Kaio Nunes", "Lia Prado", "Marina Costa", "Nelson Reis"];
  const people = FUNCTIONS.flatMap((qualification, index) => [0, 1].map(copy => ({
    personId: `fx-${qualification}-${copy + 1}`,
    name: names[index * 2 + copy],
    qualification,
  })));
  const qualifications: Record<string, string[]> = {};
  for (const person of people) qualifications[person.qualification] = [...(qualifications[person.qualification] ?? []), person.personId];
  const generic = [{ label: "Equipe de Louvor", count: 7, couple: false }];
  const store = {
    rules: {
      positions: { thursday_evening: generic, sunday_morning: generic, sunday_evening: generic },
      qualifications, couples: [], minIntervalDays: 0, maxMonthlyAssignments: 8,
      substituteInviteLimit: 0, volunteerIds: people.map(person => person.personId),
    } as Record<string, unknown>,
  };
  let seq = 0;
  const rosters: Array<{
    id: string; organizationId: string; churchId: string; ministryId: string; moduleId: string;
    title: string; serviceAt: Date; serviceType: string; status: string;
    slots: Array<{ id: string; roleLabel: string; requiresCouple: boolean; requiredQualification: string | null; sortOrder: number; assignments: Array<{ id: string; personId: string; partnerPersonId: string | null; status: string }> }>;
  }> = cults.map((cult, index) => ({
    id: `draft-${String(index).padStart(2, "0")}`,
    organizationId: ORG, churchId: CHURCH, ministryId: "louvor", moduleId: "modulo-louvor",
    title: `Louvor · ${cult.serviceType}`, serviceAt: cult.serviceAt, serviceType: cult.serviceType, status: "DRAFT",
    slots: Array.from({ length: 7 }, (_, slot) => ({
      id: `legacy-${index}-${slot}`, roleLabel: "Equipe de Louvor", requiresCouple: false,
      requiredQualification: null as string | null, sortOrder: slot, assignments: [] as Array<{ id: string; personId: string; partnerPersonId: string | null; status: string }>,
    })),
  }));
  rosters.push({
    id: "publicado-legado", organizationId: ORG, churchId: CHURCH, ministryId: "louvor", moduleId: "modulo-louvor",
    title: "Louvor · thursday_evening", serviceAt: new Date("2026-12-25T22:00:00.000Z"), serviceType: "special_event", status: "PUBLISHED",
    slots: [{
      id: "pub-slot", roleLabel: "Bateria", requiresCouple: false, requiredQualification: null, sortOrder: 0,
      assignments: [{ id: "pub-asg", personId: people[2].personId, partnerPersonId: null, status: "CONFIRMED" }],
    }],
  });
  rosters.push({
    id: "revisao-ocupada", organizationId: ORG, churchId: CHURCH, ministryId: "louvor", moduleId: "modulo-louvor",
    title: "Louvor · legado", serviceAt: new Date("2026-12-25T23:00:00.000Z"), serviceType: "special_event", status: "DRAFT",
    slots: [{
      id: "ocupada", roleLabel: "Equipe de Louvor", requiresCouple: false, requiredQualification: null, sortOrder: 0,
      assignments: [{ id: "asg-ocupada", personId: people[0].personId, partnerPersonId: null, status: "PENDING" }],
    }],
  });
  const writes: string[] = [];
  const match = (roster: typeof rosters[number], where: Record<string, unknown> | undefined) => {
    if (!where) return true;
    if (where.organizationId && roster.organizationId !== where.organizationId) return false;
    if (where.churchId && roster.churchId !== where.churchId) return false;
    if (where.ministryId && roster.ministryId !== where.ministryId) return false;
    if (where.status && roster.status !== where.status) return false;
    const id = where.id as { in?: string[] } | string | undefined;
    if (typeof id === "string" && roster.id !== id) return false;
    if (id && typeof id === "object" && id.in && !id.in.includes(roster.id)) return false;
    const serviceAt = where.serviceAt as { gte?: Date; lt?: Date } | undefined;
    if (serviceAt?.gte && roster.serviceAt < serviceAt.gte) return false;
    if (serviceAt?.lt && roster.serviceAt >= serviceAt.lt) return false;
    const slots = where.slots as { some?: unknown } | undefined;
    if (slots?.some && roster.slots.length === 0) return false;
    return true;
  };
  const db = {
    ministry: { findFirst: async () => ({ id: "louvor", name: "Louvor", slug: "louvor", leaderPersonId: "lider-geral", organizationId: ORG, churchId: CHURCH }) },
    ministryRosterModule: {
      findMany: async () => [{ id: "modulo-louvor", name: "Louvor", rules: store.rules }],
      findFirst: async () => ({ id: "modulo-louvor", name: "Louvor", rules: store.rules }),
      update: async ({ data }: { data: { rules: Record<string, unknown> } }) => {
        store.rules = data.rules;
        writes.push("rules");
        return { id: "modulo-louvor" };
      },
    },
    ministryMembership: { findMany: async () => people.map(person => ({ personId: person.personId, person: { displayName: person.name, householdId: null, status: "ACTIVE" } })) },
    roster: {
      findMany: async ({ where }: { where?: Record<string, unknown> }) => rosters.filter(roster => match(roster, where)),
      findFirst: async ({ where }: { where?: Record<string, unknown> }) => rosters.find(roster => match(roster, where)) ?? null,
      create: async ({ data }: { data: { moduleId: string; serviceAt: Date; title: string; serviceType: string; slots?: { create?: Array<Record<string, unknown>> } } }) => {
        const created = {
          id: `novo-${rosters.length}`, organizationId: ORG, churchId: CHURCH, ministryId: "louvor", moduleId: data.moduleId,
          title: data.title, serviceAt: new Date(data.serviceAt), serviceType: data.serviceType, status: "DRAFT",
          slots: (data.slots?.create ?? []).map((slot, index) => ({
            id: `novo-slot-${seq += 1}`, roleLabel: String(slot.roleLabel), requiresCouple: Boolean(slot.requiresCouple),
            requiredQualification: (slot.requiredQualification as string | null) ?? null, sortOrder: Number(slot.sortOrder ?? index), assignments: [],
          })),
        };
        rosters.push(created);
        writes.push(`roster-create:${created.serviceType}`);
        return created;
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const rows = rosters.filter(roster => match(roster, where));
        for (const row of rows) Object.assign(row, data);
        writes.push(`roster-update:${rows.map(row => row.id).join(",")}`);
        return { count: rows.length };
      },
    },
    rosterSlot: {
      create: async ({ data }: { data: { rosterId: string; roleLabel: string; requiresCouple: boolean; requiredQualification: string | null; sortOrder: number } }) => {
        const roster = rosters.find(item => item.id === data.rosterId);
        const slot = { id: `slot-${seq += 1}`, roleLabel: data.roleLabel, requiresCouple: data.requiresCouple, requiredQualification: data.requiredQualification, sortOrder: data.sortOrder, assignments: [] };
        roster?.slots.push(slot);
        writes.push(`slot-create:${data.requiredQualification ?? ""}`);
        return slot;
      },
      deleteMany: async ({ where }: { where: { id: { in: string[] }; rosterId: string } }) => {
        const roster = rosters.find(item => item.id === where.rosterId);
        const ids = new Set(where.id.in);
        const before = roster?.slots.length ?? 0;
        if (roster) roster.slots = roster.slots.filter(slot => !ids.has(slot.id) || slot.assignments.some(item => item.status === "PENDING" || item.status === "CONFIRMED"));
        const removed = before - (roster?.slots.length ?? 0);
        if (removed) writes.push(`slot-delete:${removed}`);
        return { count: removed };
      },
      updateMany: async ({ where, data }: { where: { id: string; rosterId: string }; data: { roleLabel?: string; requiredQualification?: string | null } }) => {
        const roster = rosters.find(item => item.id === where.rosterId && item.status === "DRAFT");
        const slot = roster?.slots.find(item => item.id === where.id);
        if (!slot) return { count: 0 };
        if (data.roleLabel) slot.roleLabel = data.roleLabel;
        if ("requiredQualification" in data) slot.requiredQualification = data.requiredQualification ?? null;
        writes.push(`slot-review:${slot.id}`);
        return { count: 1 };
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
        const slot = rosters.flatMap(roster => roster.slots.map(item => ({ ...item, rosterId: roster.id }))).find(item => item.id === where.id);
        if (!slot) throw new Error("slot");
        return slot;
      },
    },
    rosterAssignment: {
      findFirst: async ({ where }: { where: { slotId: string; status: { in: string[] } } }) => {
        for (const roster of rosters) {
          const slot = roster.slots.find(item => item.id === where.slotId);
          const found = slot?.assignments.find(item => where.status.in.includes(item.status));
          if (found) return found;
        }
        return null;
      },
      findMany: async () => [],
      create: async ({ data }: { data: { slotId: string; personId: string; partnerPersonId: string | null; status: string } }) => {
        const slot = rosters.flatMap(roster => roster.slots).find(item => item.id === data.slotId);
        const row = { id: `asg-${seq += 1}`, personId: data.personId, partnerPersonId: data.partnerPersonId, status: data.status };
        slot?.assignments.push(row);
        writes.push(`assignment:${data.personId}`);
        return row;
      },
    },
    rosterAvailabilityResponse: { findMany: async () => [] },
    volunteerAvailability: { findMany: async () => [] },
    volunteerImpediment: { findMany: async () => [] },
    churchServiceOccurrence: { findMany: async () => [] },
    auditLog: { create: async () => ({ id: "audit" }), createMany: async () => ({ count: 1 }) },
    rosterNotice: { createMany: async ({ data }: { data: unknown[] }) => ({ count: data.length }) },
    $executeRaw: async () => 1,
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
  };
  return { db, writes, rosters, store, people, qualifications, cults };
}

describe("Louvor legado: 27 rascunhos e 189 vagas", () => {
  jest.setTimeout(30000);

  it("reconcilia, grava, repete sem alterar de novo, publica e revisa a vaga ocupada", async () => {
    const { db, writes, rosters, store, people, qualifications, cults } = legacyDatabase();
    expect(cults).toHaveLength(27);
    expect(rosters.filter(roster => roster.id.startsWith("draft-")).reduce((sum, roster) => sum + roster.slots.length, 0)).toBe(189);
    expect(rosters.filter(roster => roster.id.startsWith("draft-")).every(roster => roster.slots.every(slot => !slot.requiredQualification && slot.assignments.length === 0))).toBe(true);
    const service = new PersonalRosterService(db as never, { getPilotChurch: async () => ({ organizationId: ORG, churchId: CHURCH }) } as never);
    const leader = user("lider-geral");
    await expect(service.monthlySimulation(user("membro", "MEMBRO"), "louvor", { month: "2026-12" })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.monthlySimulation(user("outro-lider"), "louvor", { month: "2026-12" })).rejects.toBeInstanceOf(ForbiddenException);
    const publishedBefore = JSON.stringify(rosters.find(roster => roster.id === "publicado-legado"));
    const occupiedBefore = JSON.stringify(rosters.find(roster => roster.id === "revisao-ocupada"));

    const beforeSave = writes.length;
    await service.monthlySimulation(leader, "louvor", { month: "2026-12" });
    expect(writes.slice(beforeSave)).toEqual([]);

    async function save(month: string) {
      const simulation = await service.monthlySimulation(leader, "louvor", { month });
      expect(simulation.rosters.filter(roster => roster.id.startsWith("draft-")).every(roster =>
        roster.title.includes("à noite") || roster.title.includes("de manhã"))).toBe(true);
      expect(JSON.stringify(simulation.rosters.filter(roster => roster.id.startsWith("draft-")))).not.toContain("thursday_evening");
      expect(JSON.stringify(simulation.rosters.filter(roster => roster.id.startsWith("draft-")))).not.toContain("Equipe de Louvor");
      return service.saveMonth(leader, "louvor", month, { fingerprint: simulation.revision });
    }

    const december = await save("2026-12");
    expect(december.savedRosters).toBeGreaterThan(0);
    const january = await save("2027-01");
    expect(january.savedRosters).toBeGreaterThan(0);
    const drafts = rosters.filter(roster => roster.id.startsWith("draft-"));
    expect(drafts).toHaveLength(27);
    for (const roster of drafts) {
      expect(roster.title).not.toMatch(/thursday_evening|sunday_morning|sunday_evening/);
      expect(roster.slots.map(slot => slot.requiredQualification).sort()).toEqual([...FUNCTIONS].sort());
      expect(roster.slots.every(slot => slot.roleLabel !== "Equipe de Louvor")).toBe(true);
      const qualified = new Set(roster.slots.map(slot => slot.requiredQualification));
      expect(qualified).toEqual(new Set(FUNCTIONS));
    }
    expect(JSON.stringify(rosters.find(roster => roster.id === "publicado-legado"))).toBe(publishedBefore);
    expect(JSON.stringify(rosters.find(roster => roster.id === "revisao-ocupada"))).toBe(occupiedBefore);
    expect(store.rules.qualifications).toEqual(qualifications);
    expect(Object.values(store.rules.qualifications as Record<string, string[]>).flat().sort()).toEqual(people.map(person => person.personId).sort());

    const mark = writes.length;
    const decemberAgain = await save("2026-12");
    const januaryAgain = await save("2027-01");
    expect(decemberAgain.savedRosters).toBe(0);
    expect(januaryAgain.savedRosters).toBe(0);
    expect(writes.slice(mark).some(item => item.startsWith("slot-create") || item.startsWith("slot-delete") || item === "rules")).toBe(false);

    const ministries = new MinistriesService(db as never, { getPilotChurch: async () => ({ organizationId: ORG, churchId: CHURCH }) } as never);
    const published = await ministries.publishRosterMonth(leader, "louvor", "2027-01");
    expect(published.publishedRosters).toBe(cults.filter(cult => cult.serviceAt.toISOString().startsWith("2027-01")).length);
    expect(rosters.filter(roster => roster.serviceAt.toISOString().startsWith("2027-01") && roster.id.startsWith("draft-")).every(roster => roster.status === "PUBLISHED")).toBe(true);
    const afterPublish = writes.length;
    const replay = await save("2027-01");
    expect(replay.savedRosters).toBe(0);
    expect(writes.slice(afterPublish).some(item => item.startsWith("slot-delete") || item.startsWith("slot-create"))).toBe(false);
    const januaryDraft = rosters.find(roster => roster.id.startsWith("draft-") && roster.serviceAt.toISOString().startsWith("2027-01"));
    expect(januaryDraft?.status).toBe("PUBLISHED");
    expect(januaryDraft?.slots.every(slot => FUNCTIONS.includes(slot.requiredQualification ?? ""))).toBe(true);

    const reviewed = await ministries.editRosterSlot(leader, "revisao-ocupada", "ocupada", "Equipe de Louvor", { qualification: "ministro" });
    expect(reviewed).toMatchObject({ roleLabel: "Ministro de louvor", requiredQualification: "ministro" });
    const occupied = rosters.find(roster => roster.id === "revisao-ocupada");
    expect(occupied?.slots[0].assignments[0].personId).toBe(people[0].personId);
    expect(occupied?.status).toBe("DRAFT");
    await expect(ministries.editRosterSlot(leader, "publicado-legado", "pub-slot", "Bateria", { qualification: "bateria" })).rejects.toBeInstanceOf(ConflictException);
    expect(rosters.find(roster => roster.id === "publicado-legado")?.slots[0].requiredQualification).toBeNull();
  });
});
