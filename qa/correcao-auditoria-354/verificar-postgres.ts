import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { sanitizeAuditCreateData, summarizeAddressGeocoding } from "@idbrf/shared";
import { BirthdayNoticesService } from "../../apps/api/src/piloto/birthday-notices.service";
import { DiscipleshipService } from "../../apps/api/src/discipleship/discipleship.service";
import { MembershipInsightsService } from "../../apps/api/src/reports/membership-insights.service";
import { canManageConnection } from "../../apps/api/src/discipleship/connection-access";
import type { AuthUser } from "../../apps/api/src/auth/types/auth-user";

const prisma = new PrismaClient();
const birth = new Date("1990-12-03T00:00:00.000Z");
const now = new Date("2026-12-03T15:00:00.000Z");

function actor(userId: string, personId: string, role: string, churchId: string): AuthUser {
  return {
    userId, personId, email: `${role.toLowerCase()}@example.test`,
    organizationId: "pending", churchId,
    grants: [{ roleCode: role, organizationId: "pending", churchId }],
  };
}

async function main() {
  const org = await prisma.organization.create({ data: { name: "Igreja QA", slug: "qa354-org" } });
  const church = await prisma.church.create({ data: { organizationId: org.id, name: "Riacho QA", slug: "riacho" } });
  const other = await prisma.church.create({ data: { organizationId: org.id, name: "Outra QA", slug: "outra" } });
  const pilot = {
    organizationId: org.id, churchId: church.id,
    organizationSlug: org.slug, churchSlug: church.slug, churchName: church.name,
  };
  const fill = (user: AuthUser, churchId = church.id): AuthUser => ({
    ...user, organizationId: org.id, churchId,
    grants: user.grants.map(grant => ({ ...grant, organizationId: org.id, churchId })),
  });

  const people = await Promise.all([
    ["Pastor Aniversariante", "pastor.qa354@example.test", birth, "Rua Sintética abcd, Riacho Fundo I, Brasília DF", "+5561999990001"],
    ["Secretaria Legítima", "sec.qa354@example.test", null, "Guará II, DF", null],
    ["Pastor Livre", "livre.qa354@example.test", null, "Rua Sem Bairro Sintetica", null],
    ["Ana Exemplo", "ana.qa354@example.test", birth, "Quadra de Exemplo, Gama, GO", "+5561999990002"],
    ["Membro QA", "membro.qa354@example.test", null, null, null],
    ["Tesoureiro QA", "tesouraria.qa354@example.test", null, null, null],
  ].map(([displayName, email, birthDate, address, phone]) => prisma.person.create({
    data: {
      organizationId: org.id, homeChurchId: church.id, displayName: String(displayName),
      email: String(email), birthDate: birthDate as Date | null, address: address as string | null,
      phone: phone as string | null, status: "ACTIVE", kind: "MEMBER",
    },
  })));
  const [pastorPerson, secretaryPerson, freePastor, ana, memberPerson, treasurerPerson] = people;
  for (const person of people) {
    await prisma.churchMembership.create({
      data: { personId: person.id, churchId: church.id, organizationId: org.id, status: "ACTIVE" },
    });
  }
  const roles = Object.fromEntries(await Promise.all(["PASTOR", "SECRETARIA", "MEMBRO", "TESOURARIA"].map(async code => {
    const role = await prisma.role.create({ data: { code, name: code } });
    return [code, role];
  })));
  const users = await Promise.all(people.map(person => prisma.user.create({
    data: { personId: person.id, email: person.email ?? `${person.id}@example.test`, status: "ACTIVE" },
  })));
  const [pastorUser, secretaryUser, freeUser, , memberUser, treasurerUser] = users;
  const grant = (userId: string, code: string, churchId = church.id) => prisma.grant.create({
    data: { userId, roleId: roles[code].id, organizationId: org.id, churchId },
  });
  await grant(pastorUser.id, "PASTOR");
  await grant(freeUser.id, "PASTOR");
  await grant(secretaryUser.id, "SECRETARIA");
  await grant(memberUser.id, "MEMBRO");
  await grant(treasurerUser.id, "TESOURARIA");
  await prisma.discipleshipTrack.create({
    data: { organizationId: org.id, churchId: church.id, name: "Trilha da Conexão", code: "conexao" },
  });

  const notices = new BirthdayNoticesService(prisma as never, { getPilotChurch: async () => pilot } as never, {
    getBirthdayHour: async () => "00:00", getBirthdayTimeZone: async () => "America/Sao_Paulo",
  } as never);
  const tracks = new DiscipleshipService(prisma as never, { getPilotChurch: async () => pilot } as never);
  const map = new MembershipInsightsService(prisma as never, { getPilotChurch: async () => pilot } as never);

  const secretary = fill(actor(secretaryUser.id, secretaryPerson.id, "SECRETARIA", church.id));
  const pastor = fill(actor(pastorUser.id, pastorPerson.id, "PASTOR", church.id));
  const member = fill(actor(memberUser.id, memberPerson.id, "MEMBRO", church.id));
  const treasurer = fill(actor(treasurerUser.id, treasurerPerson.id, "TESOURARIA", church.id));
  const otherSecretary = fill(actor(secretaryUser.id, secretaryPerson.id, "SECRETARIA", other.id), other.id);

  const listed = await tracks.listTracks(secretary);
  const found = await tracks.searchPeople(secretary, "Ana");
  assert.equal(listed.tracks.length, 1);
  assert.equal(found.people.some(person => person.id === ana.id), true);
  await assert.rejects(() => tracks.listTracks(member));
  await assert.rejects(() => tracks.searchPeople(treasurer, "Ana"));
  await assert.rejects(() => tracks.listTracks(otherSecretary));
  assert.equal(await canManageConnection(prisma as never, otherSecretary, pilot), false);
  assert.equal(await canManageConnection(prisma as never, member, pilot), false);

  const first = await notices.run(secretary, now);
  assert.equal(first.skipped, false);
  const stored = await prisma.birthdayNotice.findMany({ where: { churchId: church.id } });
  const ids = stored.map(row => row.recipientPersonId).sort();
  assert.equal(ids.includes(pastorPerson.id), true);
  assert.equal(ids.includes(ana.id), false);
  assert.equal(ids.includes(secretaryPerson.id), true);
  assert.equal(ids.includes(freePastor.id), true);
  const pastorNotice = stored.find(row => row.recipientPersonId === pastorPerson.id);
  const pastorSubjects = await prisma.birthdayNoticeSubject.findMany({ where: { noticeId: pastorNotice?.id } });
  assert.deepEqual(pastorSubjects.map(row => row.subjectPersonId), [ana.id]);
  const second = await notices.run(secretary, now);
  assert.equal(second.created, 0);
  assert.equal((await prisma.birthdayNotice.findMany({ where: { churchId: church.id } })).length, stored.length);

  const sent = await notices.dispatchAppNotice(secretary, {
    personId: ana.id, message: "Feliz aniversário, Ana!", recipientName: "Ana Exemplo",
  });
  assert.equal(sent.externalDelivery, false);
  assert.equal(sent.channel, "app");
  assert.equal(sent.recorded, true);
  const receipt = await notices.latestAppReceipt(secretary, ana.id);
  assert.equal(receipt.receipt?.recipient.name, "Ana Exemplo");
  assert.equal(receipt.receipt?.externalDelivery, false);
  const audit = await prisma.auditLog.findFirst({ where: { churchId: church.id, action: "birthday.app.notice" } });
  const sanitized = sanitizeAuditCreateData({
    actorUserId: secretary.userId, action: "birthday.app.notice", resourceType: "person",
    resourceId: ana.id, organizationId: org.id, churchId: church.id, outcome: "SUCCESS",
    metadata: { channel: "app", externalDelivery: false, recipientConfirmed: true, recipientName: "Ana Exemplo", messageLength: 24 },
  });
  assert.equal(sanitized.metadata?.externalDelivery, false);
  assert.equal(sanitized.metadata?.recipientName, "Ana Exemplo");
  const metadata = audit?.metadata as { externalDelivery?: boolean; recipientName?: string; messageLength?: number };
  assert.equal(metadata.externalDelivery, false);
  assert.equal(metadata.recipientName, "Ana Exemplo");
  assert.equal(typeof metadata.messageLength, "number");
  await assert.rejects(() => notices.dispatchAppNotice(member, {
    personId: ana.id, message: "Feliz aniversário", recipientName: "Ana Exemplo",
  }));
  await assert.rejects(() => notices.dispatchAppNotice(secretary, {
    personId: "qa_birthday_invasor", message: "Mensagem de exemplo", recipientName: "Ana Exemplo (fixture sintética)",
  }, { WHATSAPP_FIXTURE_RUNTIME: "qa" }));
  await assert.rejects(() => notices.dispatchAppNotice(secretary, {
    personId: "qa_birthday_ana", message: "Mensagem de exemplo", recipientName: "Ana Exemplo (fixture sintética)",
  }, { NODE_ENV: "production" }));

  const classified = summarizeAddressGeocoding([
    { address: "Rua do Exemplo Real, Guará II, DF", provenance: "registry" },
    { address: "Rua da fixture, Riacho Fundo I, Brasília DF", provenance: "fixture" },
  ], "local-synthetic", "qa");
  assert.equal(classified.provider, "absent");
  assert.equal(classified.realGeocoded, 0);
  assert.equal(classified.registryHeld, 1);
  assert.equal(classified.fixtureRecognized, 1);
  const report = await map.map(secretary);
  assert.equal(report.geocoding.provider, "absent");
  assert.equal(report.geocoding.realGeocoded, 0);
  assert.equal(report.geocoding.fixtureRecognized, 0);
  assert.equal(report.geocoding.registryHeld >= 1, true);
  assert.doesNotMatch(JSON.stringify(report), /Sintética|Exemplo|Guará|latitude/);
  await assert.rejects(() => map.map(member));
  const reread = await prisma.person.findUnique({ where: { id: pastorPerson.id }, select: { address: true } });
  assert.match(reread?.address ?? "", /Sintética/);

  console.log(JSON.stringify({
    tracks: listed.tracks.length,
    people: found.people.length,
    notices: ids.length,
    pastorKeptForOther: ids.includes(pastorPerson.id),
    pastorSubjects: pastorSubjects.map(row => row.subjectPersonId).length,
    appExternal: sent.externalDelivery,
    realGeocoded: report.geocoding.realGeocoded,
    registryHeld: report.geocoding.registryHeld,
    fixtures: classified.fixtureRecognized,
  }));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  await prisma.$disconnect();
});
