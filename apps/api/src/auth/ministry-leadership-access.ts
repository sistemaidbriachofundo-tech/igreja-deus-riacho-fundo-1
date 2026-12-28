import type { AuthGrant } from "@idbrf/shared";

type MinistryRef = {
  id: string;
  organizationId: string;
  churchId: string;
  leaderPersonId: string | null;
};

type StoredGrant = {
  organizationId: string | null;
  churchId: string | null;
  ministryId: string | null;
  role: { code: string };
  ministry?: MinistryRef | null;
};

export type LeadershipPerson = {
  organizationId: string;
  status: string;
  ministryLeads: MinistryRef[];
  rosterModuleLeaders: Array<{
    ministryId: string;
    organizationId: string;
    churchId: string;
    ministry?: MinistryRef | null;
  }>;
};

export const leadershipPersonSelect = {
  organizationId: true,
  status: true,
  ministryLeads: {
    select: { id: true, organizationId: true, churchId: true, leaderPersonId: true },
  },
  rosterModuleLeaders: {
    select: { ministryId: true, organizationId: true, churchId: true, ministry: { select: { id: true, organizationId: true, churchId: true, leaderPersonId: true } } },
  },
} as const;

export const leadershipMinistrySelect = {
  id: true,
  organizationId: true,
  churchId: true,
  leaderPersonId: true,
} as const;

/**
 * O responsável cadastrado no ministério define o acesso de liderança.
 * Ministérios antigos sem responsável cadastrado mantêm os acessos explícitos
 * até que a administração defina um responsável.
 */
export function effectiveMinistryGrants(
  personId: string,
  grants: StoredGrant[],
  person?: LeadershipPerson | null,
): AuthGrant[] {
  const plain = (grant: StoredGrant): AuthGrant => ({
    roleCode: grant.role.code,
    organizationId: grant.organizationId,
    churchId: grant.churchId,
    ministryId: grant.ministryId ?? null,
  });
  if (!person) return grants.map(plain);

  const guest = grants.some(grant => grant.role.code === "CONVIDADO");
  const active = person.status === "ACTIVE" && !guest;
  const result: AuthGrant[] = [];

  for (const grant of grants) {
    if (grant.role.code !== "LIDER_MINISTERIO" || !grant.ministryId || !grant.ministry) {
      result.push(plain(grant));
      continue;
    }
    const ministry = grant.ministry;
    const sameScope =
      (!grant.organizationId || grant.organizationId === ministry.organizationId) &&
      (!grant.churchId || grant.churchId === ministry.churchId);
    if (!sameScope || ministry.organizationId !== person.organizationId) continue;

    if (!ministry.leaderPersonId) {
      result.push(plain(grant));
      continue;
    }
    if (!active) continue;
    if (ministry.leaderPersonId === personId) {
      result.push(plain(grant));
      continue;
    }
    const moduleLeader = person.rosterModuleLeaders.some(link =>
      link.ministryId === ministry.id &&
      link.organizationId === ministry.organizationId &&
      link.churchId === ministry.churchId,
    );
    if (moduleLeader) result.push(plain(grant));
  }

  if (active) {
    for (const ministry of person.ministryLeads) {
      if (ministry.leaderPersonId !== personId || ministry.organizationId !== person.organizationId) continue;
      const exists = result.some(grant =>
        grant.roleCode === "LIDER_MINISTERIO" &&
        grant.ministryId === ministry.id &&
        (!grant.organizationId || grant.organizationId === ministry.organizationId) &&
        (!grant.churchId || grant.churchId === ministry.churchId),
      );
      if (!exists) {
        result.push({
          roleCode: "LIDER_MINISTERIO",
          organizationId: ministry.organizationId,
          churchId: ministry.churchId,
          ministryId: ministry.id,
        });
      }
    }
  }

  // O vínculo com o módulo concede acesso restrito, inclusive para contas criadas depois da designação.
  if (active) {
    for (const link of person.rosterModuleLeaders) {
      const ministry = link.ministry;
      if (!ministry || ministry.id !== link.ministryId ||
          ministry.organizationId !== person.organizationId ||
          link.organizationId !== ministry.organizationId ||
          link.churchId !== ministry.churchId) continue;
      const exists = result.some(grant =>
        grant.roleCode === "LIDER_MINISTERIO" &&
        grant.ministryId === ministry.id &&
        (!grant.organizationId || grant.organizationId === ministry.organizationId) &&
        (!grant.churchId || grant.churchId === ministry.churchId));
      if (!exists) {
        result.push({
          roleCode: "LIDER_MINISTERIO",
          organizationId: ministry.organizationId,
          churchId: ministry.churchId,
          ministryId: ministry.id,
        });
      }
    }
  }

  // Uma conta que perdeu a liderança continua entrando como membro da congregação.
  for (const grant of grants) {
    if (grant.role.code !== "LIDER_MINISTERIO" || !grant.ministry || guest) continue;
    const ministry = grant.ministry;
    if (person.status !== "ACTIVE" || ministry.organizationId !== person.organizationId) continue;
    const hasChurchAccess = result.some(item =>
      (!item.organizationId || item.organizationId === ministry.organizationId) &&
      (!item.churchId || item.churchId === ministry.churchId),
    );
    if (!hasChurchAccess) {
      result.push({
        roleCode: "MEMBRO",
        organizationId: ministry.organizationId,
        churchId: ministry.churchId,
        ministryId: null,
      });
    }
  }
  return result;
}
