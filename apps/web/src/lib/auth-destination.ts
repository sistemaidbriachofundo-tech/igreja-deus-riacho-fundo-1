import { safeGroupId } from "@idbrf/shared";
import type { LoginResult } from "./api";
import { landingForRoles, type AppDestination } from "./persona-navigation";
import { eventRegistrationHref, validEventSlug } from "./public-event-registration";

/**
 * Roteamento após autenticação. Permissões de leitura/escrita continuam
 * determinadas pelo backend; esta função apenas escolhe a área inicial.
 */
export const CHURCH_LIFE_SECTIONS = [
  "inicio", "igreja", "agenda", "videos", "avisos", "live", "celulas", "kids", "sentimento", "trilha", "contribuir", "ajuda",
] as const;

export type ChurchLifeSection = (typeof CHURCH_LIFE_SECTIONS)[number];

export function safeChurchLifeSection(value: string | null | undefined): ChurchLifeSection | null {
  return CHURCH_LIFE_SECTIONS.find(section => section === value) ?? null;
}

export function safeAccountReturn(value: string | null | undefined): "/excluir-conta/" | null {
  return value === "/excluir-conta/" ? "/excluir-conta/" : null;
}

export function authenticatedLanding(
  user: LoginResult["user"], eventSlug?: string | null, groupId?: string | null, vida?: string | null, retorno?: string | null,
): AppDestination | ReturnType<typeof eventRegistrationHref> | `/app/#grupo-${string}` | `/app/convidado/#grupo-${string}` | `/app/vida/?secao=${ChurchLifeSection}` | "/excluir-conta/" {
  const accountReturn = safeAccountReturn(retorno);
  if (accountReturn) return accountReturn;
  if (eventSlug && validEventSlug(eventSlug)) return eventRegistrationHref(eventSlug);
  const landing = landingForRoles(user.grants.map(grant => grant.roleCode));
  const id = safeGroupId(groupId);
  if (id) {
    const home = landing === "/app/convidado/" ? "/app/convidado/" : "/app/";
    return `${home}#grupo-${id}`;
  }
  const section = safeChurchLifeSection(vida);
  if (section) return `/app/vida/?secao=${section}`;
  return landing;
}

export function authenticatedLandingFromSearch(user: LoginResult["user"], search: string) {
  const params = new URLSearchParams(search);
  return authenticatedLanding(user, params.get("evento"), params.get("grupo"), params.get("vida"), params.get("retorno"));
}
