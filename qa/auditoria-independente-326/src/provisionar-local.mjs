import { createRequire } from "node:module";
import path from "node:path";

const LEADERS = [
  { email: "atmosfera.sintetica@example.test", nome: "Pessoa Sintética Atmosfera", slug: "atmosfera" },
  { email: "louvor.sintetico@example.test", nome: "Pessoa Sintética Louvor", slug: "louvor-demo" },
];

export async function provisionLocalLeaders(databaseUrl, productRoot) {
  const require = createRequire(path.join(productRoot, "package.json"));
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    await prisma.mfaChallenge.deleteMany({});
    await prisma.userMfaFactor.deleteMany({});
    const church = await prisma.church.findFirst({ where: { slug: "riacho-fundo-1" } });
    const role = await prisma.role.findUnique({ where: { code: "LIDER_MINISTERIO" } });
    const donor = await prisma.user.findUnique({ where: { email: "platform.demo@example.test" } });
    const member = await prisma.person.findUnique({ where: { id: "demoPersonMembro01" } });
    if (!church || !role || !donor?.passwordHash || !member) {
      throw new Error("A massa local não tem igreja, papel de liderança ou usuário sintético de origem.");
    }
    for (const leader of LEADERS) {
      const ministry = await prisma.ministry.findFirst({
        where: { churchId: church.id, slug: leader.slug },
      });
      if (!ministry) throw new Error(`Ministério ${leader.slug} ausente na massa local.`);
      const person = await prisma.person.upsert({
        where: { id: `sint-${leader.slug}` },
        update: { displayName: leader.nome, email: leader.email, status: "ACTIVE" },
        create: {
          id: `sint-${leader.slug}`,
          organizationId: church.organizationId,
          homeChurchId: church.id,
          displayName: leader.nome,
          email: leader.email,
          status: "ACTIVE",
          kind: "MEMBER",
        },
      });
      const user = await prisma.user.upsert({
        where: { email: leader.email },
        update: { personId: person.id, passwordHash: donor.passwordHash, status: "ACTIVE", mfaRequired: false },
        create: {
          personId: person.id,
          email: leader.email,
          passwordHash: donor.passwordHash,
          status: "ACTIVE",
          mfaRequired: false,
        },
      });
      const grant = await prisma.grant.findFirst({
        where: { userId: user.id, roleId: role.id, churchId: church.id, ministryId: ministry.id },
      });
      if (!grant) {
        await prisma.grant.create({
          data: {
            userId: user.id,
            roleId: role.id,
            organizationId: church.organizationId,
            churchId: church.id,
            ministryId: ministry.id,
          },
        });
      }
      await prisma.ministry.update({
        where: { id: ministry.id },
        data: { leaderPersonId: person.id },
      });
      const membership = await prisma.ministryMembership.findFirst({
        where: { ministryId: ministry.id, personId: member.id },
      });
      const ensured = membership ?? await prisma.ministryMembership.create({
        data: {
          organizationId: church.organizationId,
          churchId: church.id,
          ministryId: ministry.id,
          personId: member.id,
          role: "INTEGRANTE",
          status: "ATIVO",
          source: "DIRETO",
        },
      });
      if (leader.slug === "atmosfera") {
        const modules = await prisma.ministryRosterModule.findMany({ where: { ministryId: ministry.id } });
        for (const module of modules) {
          const link = await prisma.ministryRosterModuleMembership.findFirst({
            where: { moduleId: module.id, personId: member.id },
          });
          if (link) continue;
          await prisma.ministryRosterModuleMembership.create({
            data: {
              organizationId: church.organizationId,
              churchId: church.id,
              ministryId: ministry.id,
              membershipId: ensured.id,
              moduleId: module.id,
              personId: member.id,
              status: "ATIVO",
            },
          });
        }
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}
