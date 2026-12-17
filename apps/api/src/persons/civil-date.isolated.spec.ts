/**
 * Prova em Postgres local: 1990-12-04 permanece 1990-12-04 com fuso America/Sao_Paulo.
 * Só roda com RUN_CIVIL_DATE_DB=1 e banco local idbrf_civil_isolated.
 */
import { PrismaClient } from "@prisma/client";
import { birthdayMonthDay } from "../piloto/birthday-notices.service";
import { normalizeProfileDate } from "./cadastral-patch";

function enabled(): boolean {
  if (process.env.RUN_CIVIL_DATE_DB !== "1") return false;
  const raw = process.env.DATABASE_URL ?? "";
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/^\[|\]$/g, "");
    return ["localhost", "127.0.0.1", "::1"].includes(host) && url.pathname === "/idbrf_civil_isolated";
  } catch {
    return false;
  }
}

(enabled() ? describe : describe.skip)("data civil no Postgres descartável", () => {
  const prisma = new PrismaClient();

  beforeAll(async () => {
    await prisma.$executeRawUnsafe(`ALTER DATABASE idbrf_civil_isolated SET timezone TO 'America/Sao_Paulo'`);
    await prisma.$executeRawUnsafe(`
      INSERT INTO organizations (id, name, slug, created_at, updated_at)
      VALUES ('org-civil-proof', 'Prova', 'org-civil-proof', NOW(), NOW())
      ON CONFLICT (id) DO NOTHING
    `);
  });

  afterAll(async () => {
    await prisma.person.deleteMany({ where: { id: { in: ["p-civil-04", "p-civil-03"] } } });
    await prisma.$disconnect();
  });

  it("grava 1990-12-04 e não desloca para o dia 3", async () => {
    const birthDate = normalizeProfileDate("1990-12-04");
    expect(birthDate?.toISOString()).toBe("1990-12-04T12:00:00.000Z");
    expect(birthdayMonthDay(birthDate!)).toBe("12-04");
    await prisma.person.upsert({
      where: { id: "p-civil-04" },
      create: { id: "p-civil-04", organizationId: "org-civil-proof", displayName: "Quatro de dezembro", birthDate: birthDate! },
      update: { birthDate: birthDate! },
    });
    const rows = await prisma.$queryRawUnsafe<Array<{ day: string }>>(
      `SELECT birth_date::text AS day FROM persons WHERE id = 'p-civil-04'`,
    );
    expect(rows[0]?.day).toBe("1990-12-04");
    const read = await prisma.person.findUnique({ where: { id: "p-civil-04" }, select: { birthDate: true } });
    expect(birthdayMonthDay(read!.birthDate!)).toBe("12-04");
  });

  it("a segunda gravação do mesmo aviso do dia não duplica", async () => {
    await prisma.person.upsert({
      where: { id: "p-civil-03" },
      create: { id: "p-civil-03", organizationId: "org-civil-proof", displayName: "Secretaria prova" },
      update: {},
    });
    const church = await prisma.church.upsert({
      where: { id: "church-civil-proof" },
      create: { id: "church-civil-proof", organizationId: "org-civil-proof", name: "Prova", slug: "church-civil-proof" },
      update: {},
    });
    const occasionDate = normalizeProfileDate("1990-12-04")!;
    const data = {
      organizationId: "org-civil-proof",
      churchId: church.id,
      recipientPersonId: "p-civil-03",
      occasionDate,
    };
    await prisma.birthdayNotice.create({ data });
    const second = await prisma.birthdayNotice.createMany({ data: [data], skipDuplicates: true });
    expect(second.count).toBe(0);
    const stored = await prisma.birthdayNotice.findMany({
      where: { churchId: church.id, recipientPersonId: "p-civil-03" },
    });
    expect(stored).toHaveLength(1);
    const day = await prisma.$queryRawUnsafe<Array<{ day: string }>>(
      `SELECT occasion_date::text AS day FROM birthday_notices WHERE church_id = 'church-civil-proof'`,
    );
    expect(day[0]?.day).toBe("1990-12-04");
    await prisma.birthdayNotice.deleteMany({ where: { churchId: church.id } });
  });
});
