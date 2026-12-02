import { createRequire } from "node:module";
import path from "node:path";

const LEADERS = [
  { email: "atmosfera.sintetica@example.test", nome: "Pessoa Sintética Atmosfera", slug: "atmosfera" },
  { email: "louvor.sintetico@example.test", nome: "Pessoa Sintética Louvor", slug: "louvor-demo" },
];

const LOUVOR_TAGS = ["ministro", "bateria", "guitarra", "baixo", "teclado", "violao", "back_vocal"];

export function louvorRoster(index, tag) {
  const nn = String(index).padStart(2, "0");
  return {
    id: `sint-louvor-${nn}`,
    email: `louvor.sint.${nn}@example.test`,
    nome: `Voluntário Sintético ${nn}`,
    tag,
  };
}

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
    return { louvor: await provisionLouvorTeam(prisma, church, donor, role) };
  } finally {
    await prisma.$disconnect();
  }
}

async function provisionLouvorTeam(prisma, church, donor, leaderRole) {
  const membro = await prisma.role.findUnique({ where: { code: "MEMBRO" } });
  const ministry = await prisma.ministry.findFirst({ where: { churchId: church.id, slug: "louvor-demo" } });
  if (!membro || !ministry || !donor.passwordHash) {
    throw new Error("A massa local não tem papel de membro ou ministério de Louvor.");
  }
  const byFunction = Object.fromEntries(LOUVOR_TAGS.map(tag => [tag, []]));
  const people = [];
  let cursor = 0;
  for (const tag of LOUVOR_TAGS) {
    for (let count = 0; count < 3; count += 1) {
      const person = louvorRoster(cursor, tag);
      cursor += 1;
      byFunction[tag].push(person);
      people.push(person);
    }
  }
  const multi = louvorRoster(cursor, "multifuncao");
  cursor += 1;
  byFunction.ministro.push(multi);
  byFunction.guitarra.push(multi);
  people.push(multi);
  const unqualified = louvorRoster(cursor, "sem-funcao");
  people.push(unqualified);
  for (const person of people) {
    await prisma.person.upsert({
      where: { id: person.id },
      update: { displayName: person.nome, email: person.email, status: "ACTIVE" },
      create: {
        id: person.id,
        organizationId: church.organizationId,
        homeChurchId: church.id,
        displayName: person.nome,
        email: person.email,
        status: "ACTIVE",
        kind: "MEMBER",
      },
    });
    const user = await prisma.user.upsert({
      where: { email: person.email },
      update: { personId: person.id, passwordHash: donor.passwordHash, status: "ACTIVE", mfaRequired: false },
      create: {
        personId: person.id,
        email: person.email,
        passwordHash: donor.passwordHash,
        status: "ACTIVE",
        mfaRequired: false,
      },
    });
    const grant = await prisma.grant.findFirst({
      where: { userId: user.id, roleId: membro.id, churchId: church.id },
    });
    if (!grant) {
      await prisma.grant.create({
        data: {
          userId: user.id,
          roleId: membro.id,
          organizationId: church.organizationId,
          churchId: church.id,
        },
      });
    }
    const membership = await prisma.ministryMembership.findFirst({
      where: { ministryId: ministry.id, personId: person.id },
    });
    if (!membership) {
      await prisma.ministryMembership.create({
        data: {
          organizationId: church.organizationId,
          churchId: church.id,
          ministryId: ministry.id,
          personId: person.id,
          role: "INTEGRANTE",
          status: "ATIVO",
          source: "DIRETO",
        },
      });
    } else if (membership.status !== "ATIVO") {
      await prisma.ministryMembership.update({
        where: { id: membership.id },
        data: { status: "ATIVO", endedAt: null },
      });
    }
  }
  return {
    ministrySlug: "louvor-demo",
    byFunction,
    multiId: multi.id,
    unqualifiedId: unqualified.id,
    people,
    leaderRoleIgnored: leaderRole.code,
  };
}
