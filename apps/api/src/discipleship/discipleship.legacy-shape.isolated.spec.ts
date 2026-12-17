/**
 * Forma legada do DEV publicado: 6 discipuladores, 7 em acompanhamento e 1 sem.
 * Os contratos continuam mentorPersonId, a tabela discipleship_mentor_registrations e a coluna mentor_person_id.
 * Só roda com RUN_DISCIPLESHIP_ISOLATED_DB=1 e o banco local idbrf_discipleship_isolated.
 * Não usa Neon, QA, HML nem produção.
 */
import { PrismaClient } from "@prisma/client";
import { PILOT_CHURCH_SLUG, PILOT_ORG_SLUG } from "@idbrf/shared";
import type { AuthUser } from "../auth/types/auth-user";
import { DiscipleshipService } from "./discipleship.service";
import { PilotService } from "../pilot/pilot.service";

const DISCIPLERS = [
  ["legacy-d1", "Helena Prado"],
  ["legacy-d2", "Caio Nogueira"],
  ["legacy-d3", "Livia Martins"],
  ["legacy-d4", "Otavio Ramos"],
  ["legacy-d5", "Beatriz Queiroz"],
  ["legacy-d6", "Diego Farias"],
] as const;

const FOLLOWED = [
  ["legacy-e1", "legacy-p1", "Rita Campos", "legacy-d1"],
  ["legacy-e2", "legacy-p2", "Paulo Vieira", "legacy-d2"],
  ["legacy-e3", "legacy-p3", "Sofia Andrade", "legacy-d3"],
  ["legacy-e4", "legacy-p4", "Tiago Mendes", "legacy-d4"],
  ["legacy-e5", "legacy-p5", "Nina Rocha", "legacy-d5"],
  ["legacy-e6", "legacy-p6", "Igor Santos", "legacy-d6"],
  ["legacy-e7", "legacy-p7", "Laura Pires", "legacy-d1"],
] as const;

function isolatedDatabase(): boolean {
  if (process.env.RUN_DISCIPLESHIP_ISOLATED_DB !== "1") return false;
  let url: URL;
  try {
    url = new URL(process.env.DATABASE_URL ?? "");
  } catch {
    return false;
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) return false;
  if (/neon\.tech|vercel|hostinger|amazonaws|supabase|render\.com/i.test(process.env.DATABASE_URL ?? "")) return false;
  return url.pathname.replace(/^\//, "") === "idbrf_discipleship_isolated";
}

const enabled = isolatedDatabase();

(enabled ? describe : describe.skip)("trilha legada em Postgres descartável", () => {
  let prisma: PrismaClient;
  let service: DiscipleshipService;
  let pastor: AuthUser;
  let secretaria: AuthUser;
  let trackId = "";
  let brunoEnrollmentId = "";

  beforeAll(async () => {
    prisma = new PrismaClient();
    service = new DiscipleshipService(prisma as never, new PilotService(prisma as never));
    await prisma.$connect();
    await prisma.$executeRawUnsafe("ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_append_only");
    await prisma.auditLog.deleteMany({ where: { church: { slug: PILOT_CHURCH_SLUG } } });
    await prisma.$executeRawUnsafe("ALTER TABLE audit_logs ENABLE TRIGGER audit_logs_append_only");
    await prisma.discipleshipProgressEvent.deleteMany({ where: { enrollment: { track: { church: { slug: PILOT_CHURCH_SLUG } } } } });
    await prisma.discipleshipEnrollment.deleteMany({ where: { track: { church: { slug: PILOT_CHURCH_SLUG } } } });
    await prisma.discipleshipMentorRegistration.deleteMany({ where: { track: { church: { slug: PILOT_CHURCH_SLUG } } } });
    await prisma.discipleshipTrackStage.deleteMany({ where: { track: { church: { slug: PILOT_CHURCH_SLUG } } } });
    await prisma.discipleshipTrack.deleteMany({ where: { church: { slug: PILOT_CHURCH_SLUG } } });
    await prisma.user.deleteMany({ where: { person: { organization: { slug: PILOT_ORG_SLUG } } } });
    await prisma.person.deleteMany({ where: { organization: { slug: PILOT_ORG_SLUG } } });
    await prisma.church.deleteMany({ where: { slug: PILOT_CHURCH_SLUG } });
    await prisma.organization.deleteMany({ where: { slug: PILOT_ORG_SLUG } });

    const organization = await prisma.organization.create({ data: { name: "Igreja de Deus", slug: PILOT_ORG_SLUG } });
    const church = await prisma.church.create({
      data: { organizationId: organization.id, name: "Riacho Fundo I", slug: PILOT_CHURCH_SLUG },
    });
    const person = (id: string, displayName: string) => prisma.person.create({
      data: { id, organizationId: organization.id, homeChurchId: church.id, displayName, status: "ACTIVE", isMinor: false },
    });
    for (const [id, name] of DISCIPLERS) await person(id, name);
    for (const [, id, name] of FOLLOWED) await person(id, name);
    await person("legacy-p8", "Bruno Dias");
    await person("legacy-pastor", "Paula Neri");
    await person("legacy-sec", "Sergio Lima");
    const pastorUser = await prisma.user.create({
      data: { personId: "legacy-pastor", email: "pastor.legado@example.test", status: "ACTIVE" },
    });
    const secretaryUser = await prisma.user.create({
      data: { personId: "legacy-sec", email: "secretaria.legado@example.test", status: "ACTIVE" },
    });
    const track = await prisma.discipleshipTrack.create({
      data: {
        organizationId: organization.id,
        churchId: church.id,
        code: "conexao",
        name: "Trilha da Conexão",
        description: "Massa sintética no formato publicado: seis discipuladores e oito matrículas.",
      },
    });
    trackId = track.id;
    await prisma.discipleshipTrackStage.create({
      data: { trackId: track.id, sortOrder: 1, code: "acolhida", title: "Acolhida" },
    });
    await prisma.discipleshipMentorRegistration.createMany({
      data: DISCIPLERS.map(([personId]) => ({ trackId: track.id, personId })),
    });
    await prisma.discipleshipEnrollment.createMany({
      data: [
        ...FOLLOWED.map(([id, personId, , mentorPersonId]) => ({
          id, trackId: track.id, personId, mentorPersonId, status: "ACTIVE" as const,
        })),
        { id: "legacy-e8", trackId: track.id, personId: "legacy-p8", mentorPersonId: null, status: "ACTIVE" as const },
      ],
    });
    brunoEnrollmentId = "legacy-e8";
    const grant = (roleCode: string) => [{ roleCode, organizationId: organization.id, churchId: church.id }];
    pastor = { userId: pastorUser.id, personId: "legacy-pastor", email: pastorUser.email, organizationId: organization.id, churchId: church.id, grants: grant("PASTOR") };
    secretaria = { userId: secretaryUser.id, personId: "legacy-sec", email: secretaryUser.email, organizationId: organization.id, churchId: church.id, grants: grant("SECRETARIA") };
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("lê a forma legada pelos campos mentorPersonId e mentorName", async () => {
    const guides = await service.listMentors(pastor, trackId);
    expect(guides.mentors).toHaveLength(6);
    expect(guides.mentors.map(item => item.displayName).sort()).toEqual(DISCIPLERS.map(([, name]) => name).sort());

    const listed = await service.listEnrollments(secretaria, { trackId, status: "ACTIVE" });
    const withGuide = listed.enrollments.filter(item => item.mentorPersonId);
    const withoutGuide = listed.enrollments.filter(item => !item.mentorPersonId);
    expect(withGuide).toHaveLength(7);
    expect(withoutGuide).toHaveLength(1);
    expect(listed.enrollments.find(item => item.personName === "Rita Campos")).toMatchObject({
      mentorPersonId: "legacy-d1",
      mentorName: "Helena Prado",
    });
    expect(listed.enrollments.find(item => item.personName === "Bruno Dias")).toMatchObject({
      mentorPersonId: null,
      mentorName: null,
    });

    const column = await prisma.$queryRaw<Array<{ column_name: string }>>`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'discipleship_enrollments' AND column_name = 'mentor_person_id'`;
    expect(column).toHaveLength(1);
  });

  it("recusa a própria pessoa com a mensagem de discipulador e grava a atribuição no contrato antigo", async () => {
    await expect(service.updateMentor(pastor, brunoEnrollmentId, "legacy-p8"))
      .rejects.toThrow("Selecione um discipulador diferente do participante.");
    const updated = await service.updateMentor(secretaria, brunoEnrollmentId, "legacy-d1");
    expect(updated.mentorPersonId).toBe("legacy-d1");
    const stored = await prisma.discipleshipEnrollment.findUniqueOrThrow({ where: { id: brunoEnrollmentId } });
    expect(stored.mentorPersonId).toBe("legacy-d1");
    const again = await service.listEnrollments(pastor, { trackId, status: "ACTIVE" });
    expect(again.enrollments.find(item => item.id === brunoEnrollmentId)?.mentorName).toBe("Helena Prado");
    expect(again.enrollments.filter(item => item.mentorPersonId)).toHaveLength(8);
  });
});
