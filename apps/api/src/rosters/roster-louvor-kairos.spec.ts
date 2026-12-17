import { ForbiddenException } from "@nestjs/common";
import type { AuthUser } from "../auth/types/auth-user";
import { PersonalRosterService } from "./personal-roster.service";
import { assertSlotEligibility } from "./roster-operating-rules";

const ORG = "org";
const CHURCH = "riacho";

function user(personId: string, role = "LIDER_MINISTERIO", ministryId = "louvor"): AuthUser {
  return {
    userId: personId, personId, email: `${personId}@example.test`,
    grants: [{ roleCode: role, organizationId: ORG, churchId: CHURCH, ...(role === "LIDER_MINISTERIO" ? { ministryId } : {}) }],
  };
}

function serviceFor(db: object) {
  return new PersonalRosterService(db as never, { getPilotChurch: async () => ({ organizationId: ORG, churchId: CHURCH }) } as never);
}

describe("Louvor Kairos — permissão e preparação", () => {
  const ministry = { id: "louvor", name: "Louvor", slug: "louvor", leaderPersonId: "lider-geral", organizationId: ORG, churchId: CHURCH };

  it("não deixa o ministro escalado, sem cargo de liderança, gerar o mês", async () => {
    const db = { ministry: { findFirst: async () => ministry } };
    const service = serviceFor(db);
    await expect(service.monthlySimulation(user("ministro-escalado", "MEMBRO"), "louvor", { month: "2027-01" }))
      .rejects.toMatchObject({ response: { code: "MINISTRY_SCOPE_FORBIDDEN" } });
    await expect(service.prepareLouvorMonth(user("ministro-escalado", "MEMBRO"), "louvor"))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it("não deixa outro líder do grant gerar o mês sem ser a liderança geral", async () => {
    const db = { ministry: { findFirst: async () => ministry } };
    const service = serviceFor(db);
    await expect(service.monthlySimulation(user("ministro-com-grant"), "louvor", { month: "2027-01" }))
      .rejects.toMatchObject({ response: { code: "ROSTER_MONTH_LEADERSHIP_REQUIRED" } });
  });

  it("cria as funções do culto e não habilita as pessoas", async () => {
    const created: Array<Record<string, unknown>> = [];
    const db = {
      ministry: { findFirst: async () => ministry },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
      $executeRaw: async () => 1,
      ministryRosterModule: {
        findFirst: async () => null,
        create: async ({ data }: { data: Record<string, unknown> }) => { created.push(data); return { id: "mod-louvor" }; },
      },
      ministryMembership: { findMany: async () => [{ id: "mm-ana", personId: "ana" }, { id: "mm-bruno", personId: "bruno" }] },
      ministryRosterModuleMembership: { createMany: async () => ({ count: 2 }) },
      auditLog: { create: async () => ({}) },
    };
    const result = await serviceFor(db).prepareLouvorMonth(user("lider-geral"), "louvor");
    expect(result).toMatchObject({ created: true, people: 2 });
    const rules = created[0].rules as { positions: Record<string, Array<{ qualification?: string }>>; qualifications: Record<string, string[]>; volunteerIds: string[] };
    expect(rules.positions.sunday_morning.map(position => position.qualification)).toEqual([
      "ministro", "bateria", "guitarra", "baixo", "teclado", "violao", "back_vocal",
    ]);
    expect(rules.qualifications).toEqual({});
    expect(rules.volunteerIds).toEqual(["ana", "bruno"]);
    expect(JSON.stringify(rules.qualifications)).not.toContain("ana");
  });
});

describe("Louvor Kairos — designação e substituição", () => {
  function tx(qualified: string[]) {
    return {
      ministryRosterModule: { findFirst: async () => ({ rules: { qualifications: { bateria: qualified }, volunteerIds: ["ana", "bia"], couples: [] } }) },
      ministryRosterModuleMembership: { findMany: async () => [{ personId: "ana" }, { personId: "bia" }] },
      ministryMembership: { count: async ({ where }: { where: { personId: { in: string[] } } }) => where.personId.in.filter(id => ["ana", "bia"].includes(id)).length },
    };
  }
  const roster = { moduleId: "mod-louvor", ministryId: "louvor", churchId: CHURCH, ministry: { slug: "louvor" } };

  it("recusa designar ou substituir quem não tem a função", async () => {
    await expect(assertSlotEligibility(tx(["ana"]) as never, {
      requiresCouple: false, requiredQualification: "bateria", roster,
    }, ["bia"])).rejects.toMatchObject({ response: { code: "ROSTER_QUALIFICATION_REQUIRED" } });
  });

  it("recusa preencher vaga de Louvor sem função e aceita o habilitado", async () => {
    await expect(assertSlotEligibility(tx(["ana"]) as never, {
      requiresCouple: false, requiredQualification: null, roster,
    }, ["ana"])).rejects.toMatchObject({ response: { code: "ROSTER_FUNCTION_REQUIRED" } });
    await expect(assertSlotEligibility(tx(["ana"]) as never, {
      requiresCouple: false, requiredQualification: "bateria", roster,
    }, ["ana"])).resolves.toBeUndefined();
  });

  it("não aplica a trava de função do Louvor na Atmosfera", async () => {
    await expect(assertSlotEligibility(tx(["ana"]) as never, {
      requiresCouple: false, requiredQualification: null,
      roster: { ...roster, ministry: { slug: "atmosfera" }, moduleId: null },
    }, ["ana"])).resolves.toBeUndefined();
  });
});
