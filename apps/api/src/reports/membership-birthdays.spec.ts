import { ForbiddenException } from "@nestjs/common";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MembershipInsightsService } from "./membership-insights.service";
import type { AuthUser } from "../auth/types/auth-user";

describe("Consulta de aniversariantes", () => {
  const actor = { grants: [{ roleCode: "PASTOR", organizationId: "org", churchId: "church" }] } as AuthUser;
  const date = (value: string) => new Date(value + "T00:00:00Z");
  const adult = { id: "p1", displayName: "Pessoa adulta", birthDate: date("1990-11-14"), isMinor: false,
    phone: "(61) 99999-0000", legalGuardian: null, communicationConsents: [] };
  const guardian = { organizationId: "org", homeChurchId: "church", status: "ACTIVE", phone: "(61) 99999-0001",
    isMinor: false, birthDate: date("1990-05-14"), memberships: [], communicationConsents: [] };
  const findMany = jest.fn();
  const service = new MembershipInsightsService({ person: { findMany } } as never,
    { getPilotChurch: async () => ({ organizationId: "org", churchId: "church" }) } as never);

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date("2026-11-15T01:00:00Z"));
    findMany.mockReset();
  });
  afterEach(() => jest.useRealTimers());

  it("restringe a lista e o contato à congregação e respeita a preferência do destinatário", async () => {
    findMany.mockResolvedValue([
      adult,
      { ...adult, id: "p2", birthDate: date("2014-11-14"), displayName: "Pessoa menor", legalGuardian: guardian },
      { ...adult, id: "p3", legalGuardian: null, communicationConsents: [{ whatsappOptIn: false, revokedAt: null }] },
      { ...adult, id: "p4", birthDate: date("2014-11-14"), legalGuardian: { ...guardian, homeChurchId: "outra" } },
      { ...adult, id: "p5", phone: "inválido" },
    ]);
    const { birthdays } = await service.birthdays(actor);
    expect(resultById(birthdays)).toMatchObject({
      p1: { date: "2026-11-14", phone: "+5561999990000", contactKind: "PERSON" },
      p2: { phone: "+5561999990001", contactKind: "GUARDIAN" },
      p3: { phone: null, contactBlocked: true },
      p4: { phone: null },
      p5: { phone: null },
    });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        organizationId: "org", status: "ACTIVE",
        OR: expect.arrayContaining([
          { discipleshipEnrollments: { some: { status: "ACTIVE", track: { churchId: "church" } } } },
        ]),
      }),
    }));
    await expect(service.birthdays({ ...actor, grants: [{ ...actor.grants[0], churchId: "outra" }] })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("usa o mês civil completo e mantém a semana limitada aos sete dias a partir de hoje", async () => {
    findMany.mockResolvedValue([adult, { ...adult, id: "anterior", birthDate: date("1990-11-02") },
      { ...adult, id: "fim", birthDate: date("1990-11-30") }]);
    expect((await service.birthdays(actor, "month")).birthdays.map(row => row.id)).toEqual(["anterior", "p1", "fim"]);
    expect((await service.birthdays(actor, "week")).birthdays.map(row => row.id)).toEqual(["p1"]);
  });

  it("libera secretaria e admin, nega membro e líder, e não entrega telefone de fixture", async () => {
    findMany.mockResolvedValue([adult, { ...adult, id: "qa_birthday_ana", phone: "+5561999990000" }]);
    const secretary = { ...actor, grants: [{ roleCode: "SECRETARIA", organizationId: "org", churchId: "church" }] } as AuthUser;
    const admin = { ...actor, grants: [{ roleCode: "PLATFORM_ADMIN", organizationId: "org", churchId: "church" }] } as AuthUser;
    const member = { ...actor, grants: [{ roleCode: "MEMBRO", organizationId: "org", churchId: "church" }] } as AuthUser;
    const leader = { ...actor, grants: [{ roleCode: "LIDER_MINISTERIO", organizationId: "org", churchId: "church", ministryId: "louvor" }] } as AuthUser;
    const listed = await service.birthdays(secretary, "today");
    expect(listed.birthdays.find(row => row.id === "p1")).toMatchObject({
      phone: "+5561999990000", contactKind: "PERSON", contactBlocked: false,
    });
    expect(listed.birthdays.find(row => row.id === "qa_birthday_ana")?.phone).toBeNull();
    expect(JSON.stringify(listed)).not.toMatch(/wa\.me|api\.whatsapp/);
    expect((await service.birthdays(admin)).birthdays.find(row => row.id === "p1")?.phone).toBe("+5561999990000");
    await expect(service.birthdays(member)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.birthdays(leader)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("esconde o telefone quando o consentimento foi revogado e não guarda a lista em cache", async () => {
    findMany.mockResolvedValue([
      { ...adult, communicationConsents: [{ whatsappOptIn: true, revokedAt: new Date("2026-11-01T00:00:00Z") }] },
    ]);
    const row = (await service.birthdays(actor)).birthdays[0];
    expect(row).toMatchObject({ phone: null, contactKind: "PERSON", contactBlocked: true });
    await expect(service.birthdays({
      grants: [{ roleCode: "CONVIDADO", organizationId: "org", churchId: "church" }],
    } as AuthUser)).rejects.toBeInstanceOf(ForbiddenException);
    const controller = readFileSync(join(__dirname, "membership-insights.controller.ts"), "utf8");
    expect(controller).toContain('@Header("Cache-Control", "private, no-store")');
    expect(controller).toContain('@Get("birthdays")');
  });
});

function resultById<T extends { id: string }>(rows: T[]) {
  return Object.fromEntries(rows.map(row => [row.id, row]));
}
