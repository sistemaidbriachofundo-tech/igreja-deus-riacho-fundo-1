import { BadRequestException, ConflictException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { AuthUser } from "../auth/types/auth-user";

type Scope = { organizationId: string; churchId: string };

export function leadershipPersonWhere(scope: Scope): Prisma.PersonWhereInput {
  return {
    organizationId: scope.organizationId,
    status: "ACTIVE",
    OR: [
      { homeChurchId: scope.churchId },
      { memberships: { some: { organizationId: scope.organizationId, churchId: scope.churchId, status: "ACTIVE" } } },
    ],
    AND: [{ OR: [{ user: null }, { user: { grants: { none: { role: { code: "CONVIDADO" } } } } }] }],
  };
}

export async function lockMinistryLeadership(tx: Prisma.TransactionClient, ministryId: string, scope: Scope) {
  await tx.$queryRaw`SELECT id FROM ministries WHERE id = ${ministryId} AND organization_id = ${scope.organizationId} AND church_id = ${scope.churchId} FOR UPDATE`;
  return tx.ministry.findFirstOrThrow({
    where: { id: ministryId, organizationId: scope.organizationId, churchId: scope.churchId },
  });
}

/** Sincroniza responsável, equipe e acessos dentro da mesma transação. */
export async function syncMinistryLeadership(
  tx: Prisma.TransactionClient,
  actor: AuthUser,
  ministry: { id: string; organizationId: string; churchId: string },
  previousPersonId: string | null,
  nextPersonId: string | null,
) {
  const scope = { organizationId: ministry.organizationId, churchId: ministry.churchId };
  const ministryId = ministry.id;

  if (nextPersonId) {
    const person = await tx.person.findFirst({
      where: { id: nextPersonId, ...leadershipPersonWhere(scope) },
      select: { id: true },
    });
    if (!person) {
      throw new BadRequestException("Selecione uma pessoa ativa desta congregação para liderar o ministério.");
    }
  }

  const grants = await tx.grant.findMany({
    where: { ministryId, role: { code: "LIDER_MINISTERIO" } },
    select: { id: true, userId: true, user: { select: { personId: true } } },
  });
  const moduleLinks = await tx.ministryRosterModuleLeader.findMany({
    where: { ...scope, ministryId },
    select: { personId: true },
  });
  const modulePeople = new Set(moduleLinks.map(link => link.personId));
  const revoked = grants.filter(grant =>
    grant.user.personId !== nextPersonId &&
    (grant.user.personId === previousPersonId || !modulePeople.has(grant.user.personId)),
  );
  if (revoked.length) {
    await tx.grant.deleteMany({ where: { id: { in: revoked.map(grant => grant.id) } } });
  }

  if (previousPersonId && previousPersonId !== nextPersonId) {
    await tx.ministryRosterModuleLeader.deleteMany({
      where: { ...scope, ministryId, personId: previousPersonId },
    });
  }
  if (nextPersonId) {
    await tx.ministryRosterModuleLeader.deleteMany({
      where: { ...scope, ministryId, personId: nextPersonId },
    });
  }

  await tx.ministryMembership.updateMany({
    where: {
      ...scope,
      ministryId,
      role: "LIDER",
      status: "ATIVO",
      endedAt: null,
      ...(nextPersonId ? { personId: { not: nextPersonId } } : {}),
    },
    data: { role: "INTEGRANTE" },
  });

  if (nextPersonId) {
    const membership = await tx.ministryMembership.findUnique({
      where: { ministryId_personId: { ministryId, personId: nextPersonId } },
    });
    if (membership && (membership.organizationId !== scope.organizationId || membership.churchId !== scope.churchId)) {
      throw new ConflictException("O vínculo desta pessoa pertence a outra congregação.");
    }
    if (membership) {
      const reopen = membership.status !== "ATIVO" || membership.endedAt !== null;
      await tx.ministryMembership.update({
        where: { id: membership.id },
        data: {
          role: "LIDER",
          status: "ATIVO",
          endedAt: null,
          ...(reopen ? { startedAt: new Date() } : {}),
        },
      });
    } else {
      await tx.ministryMembership.create({
        data: { ...scope, ministryId, personId: nextPersonId, role: "LIDER", status: "ATIVO", source: "DIRETO" },
      });
    }
  }

  const affectedPeople = [...new Set([
    ...(previousPersonId ? [previousPersonId] : []),
    ...(nextPersonId ? [nextPersonId] : []),
    ...revoked.map(grant => grant.user.personId),
  ])];
  const users = affectedPeople.length ? await tx.user.findMany({
    where: { personId: { in: affectedPeople } },
    select: {
      id: true,
      personId: true,
      person: { select: { status: true, organizationId: true } },
      grants: { select: { organizationId: true, churchId: true, role: { select: { code: true } } } },
    },
  }) : [];

  for (const user of users) {
    if (user.personId === nextPersonId || user.person.status !== "ACTIVE" || user.person.organizationId !== scope.organizationId) continue;
    if (user.grants.some(grant => grant.role.code === "CONVIDADO")) continue;
    const hasAccess = user.grants.some(grant =>
      (!grant.organizationId || grant.organizationId === scope.organizationId) &&
      (!grant.churchId || grant.churchId === scope.churchId),
    );
    if (hasAccess) continue;
    const otherLeadership = await tx.ministry.count({
      where: { ...scope, leaderPersonId: user.personId },
    });
    if (otherLeadership) continue;
    const memberRole = await tx.role.findUnique({ where: { code: "MEMBRO" }, select: { id: true } });
    if (memberRole) {
      await tx.grant.create({ data: { ...scope, userId: user.id, roleId: memberRole.id, ministryId: null } });
    }
  }

  if (users.length) {
    await tx.authSession.updateMany({
      where: { userId: { in: users.map(user => user.id) }, revokedAt: null },
      data: { status: "REVOKED", revokedAt: new Date(), revokeReason: "ROLE_CHANGED" },
    });
  }

  await tx.auditLog.create({
    data: {
      ...scope,
      actorUserId: actor.userId,
      action: "ministry.leadership.change",
      resourceType: "ministry",
      resourceId: ministryId,
      metadata: {
        previousPersonId,
        nextPersonId,
        revokedAccessCount: revoked.length,
      },
    },
  });
}
