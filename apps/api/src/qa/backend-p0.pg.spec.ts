/**
 * Prova em Postgres local e descartável.
 * Só roda com RUN_RF1_ISOLATED_DB=1 e banco local idbrf_rf1_isolated.
 * Não usa Neon, QA compartilhada, HML nem produção. Não envia e-mail, push nem cobrança.
 */
import { PILOT_CHURCH_SLUG, PILOT_ORG_SLUG, ROLE_CODES, louvorPositionRules } from "@idbrf/shared";
import type { AuthUser } from "../auth/types/auth-user";
import { PrismaService } from "../prisma/prisma.service";
import { PilotService } from "../pilot/pilot.service";
import { BirthdayNoticesService } from "../piloto/birthday-notices.service";
import { normalizeProfileDate } from "../persons/cadastral-patch";
import { PersonalRosterService } from "../rosters/personal-roster.service";
import { writeRosterAssignment } from "../rosters/roster-assignment-transaction";

function isolated(): boolean {
  if (process.env.RUN_RF1_ISOLATED_DB !== "1") return false;
  try {
    const url = new URL(process.env.DATABASE_URL ?? "");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    return ["localhost", "127.0.0.1", "::1"].includes(host) && url.pathname === "/idbrf_rf1_isolated";
  } catch {
    return false;
  }
}

const ORG = "p0_org";
const CHURCH = "p0_church";

function actor(userId: string, personId: string, role: string, ministryId?: string): AuthUser {
  return {
    userId, personId, email: `${userId}@example.test`,
    organizationId: ORG, churchId: CHURCH,
    grants: [{ roleCode: role, organizationId: ORG, churchId: CHURCH, ...(ministryId ? { ministryId } : {}) }],
  };
}

(isolated() ? describe : describe.skip)("P0 backend no Postgres descartável", () => {
  jest.setTimeout(120_000);
  const prisma = new PrismaService();
  const pilot = new PilotService(prisma);

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.$executeRawUnsafe(`
      DO $$ DECLARE r RECORD;
      BEGIN
        FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations') LOOP
          EXECUTE 'TRUNCATE TABLE public.' || quote_ident(r.tablename) || ' CASCADE';
        END LOOP;
      END $$;
    `);
    await prisma.organization.create({ data: { id: ORG, name: "Organização sintética", slug: PILOT_ORG_SLUG } });
    await prisma.church.create({ data: { id: CHURCH, organizationId: ORG, name: "Congregação sintética", slug: PILOT_CHURCH_SLUG } });
    await prisma.role.createMany({ data: [
      { id: "p0_role_pastor", code: ROLE_CODES.PASTOR, name: "Pastor" },
      { id: "p0_role_sec", code: ROLE_CODES.SECRETARIA, name: "Secretaria" },
      { id: "p0_role_lider", code: ROLE_CODES.LIDER_MINISTERIO, name: "Líder" },
      { id: "p0_role_membro", code: ROLE_CODES.MEMBRO, name: "Membro" },
    ] });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("grava 1990-12-04 e gera um único aviso no dia 4, sem duplicar", async () => {
    const shifted = await prisma.$queryRaw<Array<{ midnight: Date; noon: Date }>>`
      SELECT (('1990-12-04T00:00:00.000Z'::timestamptz) AT TIME ZONE 'America/Sao_Paulo')::date AS midnight,
             (('1990-12-04T12:00:00.000Z'::timestamptz) AT TIME ZONE 'America/Sao_Paulo')::date AS noon
    `;
    expect(shifted[0].midnight.toISOString().slice(0, 10)).toBe("1990-12-03");
    expect(shifted[0].noon.toISOString().slice(0, 10)).toBe("1990-12-04");

    const people = [
      ["p0_pastor", "Pastor sintético", null],
      ["p0_sec", "Secretaria sintética", null],
      ["p0_hoje", "Aniversariante 4 de dezembro", normalizeProfileDate("1990-12-04")],
      ["p0_ontem", "Aniversariante 3 de dezembro", normalizeProfileDate("1990-12-03")],
    ] as const;
    await prisma.person.createMany({ data: people.map(([id, displayName, birthDate]) => ({
      id, organizationId: ORG, homeChurchId: CHURCH, displayName, birthDate, kind: "MEMBER", status: "ACTIVE",
    })) });
    await prisma.user.createMany({ data: ["p0_pastor", "p0_sec"].map(id => ({
      id: `u_${id}`, personId: id, email: `${id}@example.test`, status: "ACTIVE" as const,
    })) });
    await prisma.grant.createMany({ data: [
      { id: "p0_g_pastor", userId: "u_p0_pastor", roleId: "p0_role_pastor", organizationId: ORG, churchId: CHURCH },
      { id: "p0_g_sec", userId: "u_p0_sec", roleId: "p0_role_sec", organizationId: ORG, churchId: CHURCH },
    ] });
    const stored = await prisma.$queryRaw<Array<{ id: string; birth: string }>>`
      SELECT id, birth_date::text AS birth FROM persons WHERE id IN ('p0_hoje', 'p0_ontem') ORDER BY id
    `;
    expect(stored).toEqual([
      { id: "p0_hoje", birth: "1990-12-04" },
      { id: "p0_ontem", birth: "1990-12-03" },
    ]);

    const notices = new BirthdayNoticesService(prisma, pilot, {
      getBirthdayHour: async () => "00:00",
      getBirthdayTimeZone: async () => "America/Sao_Paulo",
    } as never);
    const secretary = actor("u_p0_sec", "p0_sec", ROLE_CODES.SECRETARIA);
    const now = new Date("2026-12-04T15:00:00.000Z");
    const first = await notices.run(secretary, now);
    expect(first.skipped).toBe(false);
    expect(first.date).toBe("2026-12-04");
    expect(first.created).toBe(2);
    const rows = await prisma.$queryRaw<Array<{ occasion: string; recipient: string }>>`
      SELECT occasion_date::text AS occasion, recipient_person_id AS recipient
      FROM birthday_notices WHERE church_id = ${CHURCH} ORDER BY recipient_person_id
    `;
    expect(rows.every(row => row.occasion === "2026-12-04")).toBe(true);
    const subjects = await prisma.birthdayNoticeSubject.findMany({ select: { subjectPersonId: true } });
    const subjectIds = subjects.map(row => row.subjectPersonId);
    expect(subjectIds).toContain("p0_hoje");
    expect(subjectIds).not.toContain("p0_ontem");
    const before = subjects.length;
    const second = await notices.run(secretary, now);
    expect(second.created).toBe(0);
    expect(await prisma.birthdayNotice.count({ where: { churchId: CHURCH } })).toBe(2);
    expect(await prisma.birthdayNoticeSubject.count()).toBe(before);
  });

  it("o sorteio de janeiro não devolve P2028 quando a transação passa de 5 segundos", async () => {
    await expect(prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_sleep(6)::text`;
    }, { isolationLevel: "Serializable" })).rejects.toMatchObject({ code: "P2028" });

    const done = await writeRosterAssignment(prisma, async tx => {
      await tx.$queryRaw`SELECT pg_sleep(6)::text`;
      return "ok";
    }, { timeoutMs: 20_000 });
    expect(done).toBe("ok");
  });

  it("simula dez/2026 e jan/2027 com 36 integrantes e 7 funções, sem gravar", async () => {
    const ids = Array.from({ length: 36 }, (_, index) => `p0_l${String(index + 1).padStart(2, "0")}`);
    const tags = ["ministro", "bateria", "guitarra", "baixo", "teclado", "violao", "back_vocal"];
    const qualifications = Object.fromEntries(tags.map(tag => [tag, [] as string[]])) as Record<string, string[]>;
    qualifications.bateria = [ids[0]];
    ids.slice(1).forEach((id, index) => {
      qualifications[tags.filter(tag => tag !== "bateria")[index % 6]].push(id);
    });
    await prisma.person.createMany({ data: [
      { id: "p0_lider", organizationId: ORG, homeChurchId: CHURCH, displayName: "Líder Louvor sintético", kind: "MEMBER", status: "ACTIVE" },
      ...ids.map((id, index) => ({
        id, organizationId: ORG, homeChurchId: CHURCH, displayName: `Integrante sintético ${index + 1}`, kind: "MEMBER" as const, status: "ACTIVE" as const,
      })),
    ] });
    await prisma.user.create({ data: { id: "u_p0_lider", personId: "p0_lider", email: "p0_lider@example.test", status: "ACTIVE" } });
    await prisma.ministry.create({ data: {
      id: "p0_louvor", organizationId: ORG, churchId: CHURCH, name: "Louvor sintético", slug: "louvor", leaderPersonId: "p0_lider",
    } });
    await prisma.grant.create({ data: {
      id: "p0_g_lider", userId: "u_p0_lider", roleId: "p0_role_lider", organizationId: ORG, churchId: CHURCH, ministryId: "p0_louvor",
    } });
    await prisma.ministryMembership.createMany({ data: ids.map(personId => ({
      id: `p0_mm_${personId}`, organizationId: ORG, churchId: CHURCH, ministryId: "p0_louvor", personId, role: "APOIO", status: "ATIVO",
    })) });
    const functions = louvorPositionRules();
    await prisma.ministryRosterModule.create({ data: {
      id: "p0_mod_louvor", ministryId: "p0_louvor", name: "Louvor", nameKey: "louvor",
      rules: {
        positions: { thursday_evening: functions, sunday_morning: functions, sunday_evening: functions },
        qualifications, couples: [], minIntervalDays: 7, maxMonthlyAssignments: 4, substituteInviteLimit: 0,
        volunteerIds: ids,
      },
    } });
    await prisma.ministryRosterModuleMembership.createMany({ data: ids.map(personId => ({
      id: `p0_link_${personId}`, organizationId: ORG, churchId: CHURCH, ministryId: "p0_louvor",
      moduleId: "p0_mod_louvor", membershipId: `p0_mm_${personId}`, personId, status: "ATIVO",
      startedAt: new Date("2026-01-01T12:00:00.000Z"),
    })) });
    await prisma.volunteerImpediment.create({ data: {
      id: "p0_block", organizationId: ORG, churchId: CHURCH, personId: qualifications.bateria[0],
      startsAt: new Date("2027-01-01T00:00:00.000Z"), endsAt: new Date("2027-02-01T00:00:00.000Z"),
      reason: "Bloqueio sintético de janeiro",
    } });

    const rosters = new PersonalRosterService(prisma, pilot);
    const leader = actor("u_p0_lider", "p0_lider", ROLE_CODES.LIDER_MINISTERIO, "p0_louvor");
    const before = await prisma.roster.count();
    const noticesBefore = await prisma.appNotice.count();
    const summary: Record<string, { cultos: number; porFuncao: Record<string, { preenchidas: number; abertas: number }>; motivos: Record<string, number> }> = {};
    for (const month of ["2026-12", "2027-01"]) {
      const preview = await rosters.monthlySimulation(leader, "p0_louvor", { month }) as {
        rosters: Array<{ positions: Array<{ roleLabel: string; personId: string | null; reasons: string[] }> }>;
      };
      const porFuncao: Record<string, { preenchidas: number; abertas: number }> = {};
      const motivos: Record<string, number> = {};
      for (const roster of preview.rosters) {
        for (const position of roster.positions) {
          const row = porFuncao[position.roleLabel] ?? { preenchidas: 0, abertas: 0 };
          if (position.personId) row.preenchidas += 1;
          else {
            row.abertas += 1;
            for (const reason of position.reasons) motivos[reason] = (motivos[reason] ?? 0) + 1;
          }
          porFuncao[position.roleLabel] = row;
        }
      }
      summary[month] = { cultos: preview.rosters.length, porFuncao, motivos };
      expect(preview.rosters.length).toBeGreaterThan(0);
      expect(Object.keys(porFuncao)).toEqual(expect.arrayContaining(["Ministro de louvor", "Bateria", "Guitarra", "Baixo", "Teclado", "Violão", "Back vocal"]));
    }
    console.log(JSON.stringify(summary));
    expect(await prisma.roster.count()).toBe(before);
    expect(await prisma.rosterAssignment.count()).toBe(0);
    expect(await prisma.appNotice.count()).toBe(noticesBefore);
    expect(summary["2026-12"].porFuncao["Ministro de louvor"].preenchidas).toBeGreaterThan(0);
    expect(summary["2027-01"].porFuncao.Bateria.preenchidas).toBe(0);
    expect(summary["2027-01"].motivos.IMPEDIMENT).toBeGreaterThan(0);
  });
});
