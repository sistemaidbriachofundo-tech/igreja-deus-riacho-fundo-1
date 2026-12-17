import type { AuthUser } from "../auth/types/auth-user";
import { KAIROS_SIMULATION, planLouvorDraftRepair, planPresentationLouvorRepair, summarizeLouvorVacancies } from "./louvor-draft-repair";
import { PersonalRosterService } from "./personal-roster.service";

const FUNCTIONS = ["ministro", "bateria", "guitarra", "baixo", "teclado", "violao", "back_vocal"];

function genericRoster(id: string, status: string, assigned = false) {
  return {
    id,
    status,
    slots: Array.from({ length: 7 }, (_, index) => ({
      id: `${id}-${index}`,
      roleLabel: "Equipe de Louvor",
      requiredQualification: null,
      assigned: assigned && index === 0,
    })),
  };
}

describe("reparo das vagas genéricas de Louvor", () => {
  it("troca 91 vagas vazias de 13 rascunhos e preserva ocupada e publicada", () => {
    const drafts = Array.from({ length: 13 }, (_, index) => genericRoster(`draft-${index}`, "DRAFT"));
    const occupied = genericRoster("ocupada", "DRAFT", true);
    const published = genericRoster("publicada", "PUBLISHED");
    const plan = planLouvorDraftRepair([...drafts, occupied, published]);
    expect(plan.emptyGeneric).toBe(91 + 6);
    expect(plan.occupiedKept).toBe(1);
    expect(plan.publishedGeneric).toBe(7);
    expect(plan.writes).toHaveLength(14);
    const empty = plan.writes.find(write => write.rosterId === "draft-0");
    expect(empty?.removeIds).toHaveLength(7);
    expect(empty?.create.map(slot => slot.qualification)).toEqual(FUNCTIONS);
    const kept = plan.writes.find(write => write.rosterId === "ocupada");
    expect(kept?.removeIds).toHaveLength(6);
    expect(kept?.removeIds).not.toContain("ocupada-0");
    expect(plan.writes.some(write => write.rosterId === "publicada")).toBe(false);
    const again = planLouvorDraftRepair(drafts.map(roster => ({
      ...roster,
      slots: FUNCTIONS.map(qualification => ({
        id: `${roster.id}-${qualification}`, roleLabel: qualification, requiredQualification: qualification, assigned: false,
      })),
    })));
    expect(again.writes).toEqual([]);
    expect(again.emptyGeneric).toBe(0);
  });

  it("a apresentação só abre rascunho de demoMinistry01 em dez/jan sem histórico", () => {
    const empty = (id: string, serviceAt: string, status = "DRAFT") => ({
      ministryId: "demoMinistry01",
      id,
      status,
      serviceAt,
      slots: Array.from({ length: 7 }, (_, index) => ({
        id: `${id}-${index}`, roleLabel: "Equipe de Louvor", requiredQualification: null, assigned: false,
      })),
    });
    const declined = empty("recusada", "2026-12-10T23:00:00.000Z");
    declined.slots[0] = { ...declined.slots[0], assigned: true };
    const plan = planPresentationLouvorRepair([
      ...Array.from({ length: 13 }, (_, index) => empty(`dez-${index}`, `2026-12-${String(index + 1).padStart(2, "0")}T23:00:00.000Z`)),
      declined,
      empty("publicada", "2026-12-25T13:00:00.000Z", "PUBLISHED"),
      empty("fevereiro", "2027-02-04T23:00:00.000Z"),
      { ...empty("outro", "2026-12-03T23:00:00.000Z"), ministryId: "outro-ministerio" },
    ]);
    expect(plan.writes).toHaveLength(13);
    expect(plan.emptyGeneric).toBe(91);
    expect(plan.skippedWithHistory).toBe(1);
    expect(plan.skippedPublished).toBe(1);
    expect(plan.rulesValid).toBe(true);
    expect(plan.writes.some(write => write.rosterId === "recusada" || write.rosterId === "publicada")).toBe(false);
    const open = Array.from({ length: 189 }, (_, index) => ({
      id: `fn-${index}`, roleLabel: "Guitarra", requiredQualification: "guitarra", assigned: false,
    }));
    const kept = Array.from({ length: 6 }, (_, index) => ({
      id: `hist-${index}`, roleLabel: "Equipe de Louvor", requiredQualification: null, assigned: true,
    }));
    expect(summarizeLouvorVacancies([...open, ...kept])).toEqual({
      specificOpen: 189, genericWithHistory: 6, genericOpen: 0,
    });
    expect(KAIROS_SIMULATION).toMatchObject({ persists: false, publishes: false, notifies: false });
  });

  it("não regrava 189 vagas específicas vazias e preserva seis genéricas com histórico", () => {
    const functions = ["ministro", "bateria", "guitarra", "baixo", "teclado", "violao", "back_vocal"];
    const specific = Array.from({ length: 27 }, (_, index) => ({
      ministryId: "demoMinistry01",
      id: `culto-${index}`,
      status: "DRAFT",
      serviceAt: index < 13 ? `2026-12-${String(index + 1).padStart(2, "0")}T23:00:00.000Z` : `2027-01-${String(index - 12).padStart(2, "0")}T23:00:00.000Z`,
      slots: functions.map((qualification) => ({
        id: `culto-${index}-${qualification}`,
        roleLabel: qualification,
        requiredQualification: qualification,
        assigned: false,
      })),
    }));
    const historic = {
      ministryId: "demoMinistry01",
      id: "com-historico",
      status: "DRAFT",
      serviceAt: "2026-12-24T23:00:00.000Z",
      slots: Array.from({ length: 6 }, (_, index) => ({
        id: `historico-${index}`,
        roleLabel: "Equipe de Louvor",
        requiredQualification: null,
        assigned: true,
      })),
    };
    expect(specific.reduce((sum, roster) => sum + roster.slots.length, 0)).toBe(189);
    const plan = planPresentationLouvorRepair([...specific, historic]);
    expect(plan.writes).toEqual([]);
    expect(plan.skippedWithHistory).toBe(1);
    expect(plan.emptyGeneric).toBe(0);
  });
});

describe("preparação do Louvor com módulo legado", () => {
  it("grava as funções no rascunho vazio e não cria designação", async () => {
    const slots = Array.from({ length: 7 }, (_, index) => ({
      id: `vaga-${index}`, roleLabel: "Equipe de Louvor", requiredQualification: null, sortOrder: index, assignments: [],
    }));
    const published = [{
      id: "pub-0", roleLabel: "Equipe de Louvor", requiredQualification: null, sortOrder: 0,
      assignments: [{ id: "asg" }],
    }];
    const removed: string[] = [];
    const created: Array<{ rosterId: string; requiredQualification: string }> = [];
    const audits: string[] = [];
    const rules = { positions: { sunday_morning: [{ label: "Equipe de Louvor", count: 7, couple: false }] }, qualifications: { ministro: ["ana"] } };
    const db = {
      ministry: { findFirst: async () => ({ id: "louvor", name: "Louvor", slug: "louvor-demo", leaderPersonId: "lider", organizationId: "org", churchId: "riacho" }) },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
      $executeRaw: async () => 1,
      ministryRosterModule: {
        findFirst: async () => ({ id: "mod", name: "Louvor", rules }),
        update: async ({ data }: { data: { rules: typeof rules } }) => { Object.assign(rules, data.rules); return { id: "mod" }; },
      },
      roster: { findMany: async () => [
        { id: "dez", status: "DRAFT", slots },
        { id: "publicado", status: "PUBLISHED", slots: published },
      ] },
      rosterSlot: {
        deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => {
          removed.push(...where.id.in);
          return { count: where.id.in.length };
        },
        create: async ({ data }: { data: { rosterId: string; requiredQualification: string } }) => {
          created.push({ rosterId: data.rosterId, requiredQualification: data.requiredQualification });
          return { id: "novo" };
        },
      },
      auditLog: { create: async ({ data }: { data: { action: string } }) => { audits.push(data.action); return {}; } },
    };
    const leader: AuthUser = {
      userId: "lider", personId: "lider", email: "lider@example.test",
      grants: [{ roleCode: "LIDER_MINISTERIO", organizationId: "org", churchId: "riacho", ministryId: "louvor" }],
    };
    const service = new PersonalRosterService(db as never, { getPilotChurch: async () => ({ organizationId: "org", churchId: "riacho" }) } as never);
    const result = await service.prepareLouvorMonth(leader, "louvor");
    expect(result).toMatchObject({
      created: false, people: 0, emptyGeneric: 7, slotsRemoved: 7, slotsCreated: 7,
      occupiedKept: 0, publishedGeneric: 1,
    });
    expect(removed).toEqual(slots.map(slot => slot.id));
    expect(created.map(slot => slot.requiredQualification)).toEqual(FUNCTIONS);
    expect(created.every(slot => slot.rosterId === "dez")).toBe(true);
    expect(audits).toEqual(["roster.louvor.draft_functions"]);
    expect(JSON.stringify(rules.qualifications)).toContain("ana");
  });

  it("demoMinistry01 só regrava rascunho vazio de dezembro ou janeiro", async () => {
    const removed: string[] = [];
    const created: string[] = [];
    const blank = (prefix: string) => Array.from({ length: 7 }, (_, index) => ({
      id: `${prefix}-${index}`, roleLabel: "Equipe de Louvor", requiredQualification: null, sortOrder: index,
      assignments: [], slotInvitations: [],
    }));
    const db = {
      ministry: { findFirst: async () => ({ id: "demoMinistry01", name: "Louvor", slug: "louvor", leaderPersonId: "lider", organizationId: "org", churchId: "riacho" }) },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
      $executeRaw: async () => 1,
      ministryRosterModule: {
        findFirst: async () => ({ id: "mod", rules: { positions: { sunday_morning: [{ label: "Equipe de Louvor", count: 7, couple: false }] }, qualifications: { ministro: ["ana"] } } }),
        update: async () => ({ id: "mod" }),
      },
      roster: { findMany: async () => [
        { id: "nov", status: "DRAFT", serviceAt: new Date("2026-11-12T23:00:00.000Z"), slots: blank("nov") },
        { id: "dez", status: "DRAFT", serviceAt: new Date("2026-12-10T23:00:00.000Z"), slots: [
          { id: "dez-hist", roleLabel: "Equipe de Louvor", requiredQualification: null, sortOrder: 0, assignments: [{ id: "declined" }], slotInvitations: [] },
          ...blank("dez").slice(1),
        ] },
        { id: "vazio", status: "DRAFT", serviceAt: new Date("2027-01-07T23:00:00.000Z"), slots: blank("vazio") },
      ] },
      rosterSlot: {
        deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => {
          removed.push(...where.id.in);
          return { count: where.id.in.length };
        },
        create: async ({ data }: { data: { rosterId: string } }) => {
          created.push(data.rosterId);
          return { id: "novo" };
        },
      },
      auditLog: { create: async () => ({}) },
    };
    const leader: AuthUser = {
      userId: "lider", personId: "lider", email: "lider@example.test",
      grants: [{ roleCode: "LIDER_MINISTERIO", organizationId: "org", churchId: "riacho", ministryId: "demoMinistry01" }],
    };
    const service = new PersonalRosterService(db as never, { getPilotChurch: async () => ({ organizationId: "org", churchId: "riacho" }) } as never);
    const result = await service.prepareLouvorMonth(leader, "demoMinistry01");
    expect(removed.every(id => id.startsWith("vazio-"))).toBe(true);
    expect(removed).toHaveLength(7);
    expect(new Set(created)).toEqual(new Set(["vazio"]));
    expect(result).toMatchObject({ slotsRemoved: 7, slotsCreated: 7 });
  });
});
