import { safeGroupId } from "@idbrf/shared";
import type { LoginResult } from "./api";
import { landingForRoles, type AppDestination } from "./persona-navigation";
import { eventRegistrationHref, validEventSlug } from "./public-event-registration";

/**
 * Roteamento após autenticação. Permissões de leitura/escrita continuam
 * determinadas pelo backend; esta função apenas escolhe a área inicial.
 */
export function authenticatedLanding(
  user: LoginResult["user"], eventSlug?: string | null, groupId?: string | null,
): AppDestination | ReturnType<typeof eventRegistrationHref> | `/app/#grupo-${string}` | `/app/convidado/#grupo-${string}` {
  if (eventSlug && validEventSlug(eventSlug)) return eventRegistrationHref(eventSlug);
  const landing = landingForRoles(user.grants.map(grant => grant.roleCode));
  const id = safeGroupId(groupId);
  if (!id) return landing;
  const home = landing === "/app/convidado/" ? "/app/convidado/" : "/app/";
  return `${home}#grupo-${id}`;
}

export function authenticatedLandingFromSearch(user: LoginResult["user"], search: string) {
  const params = new URLSearchParams(search);
  return authenticatedLanding(user, params.get("evento"), params.get("grupo"));
}
