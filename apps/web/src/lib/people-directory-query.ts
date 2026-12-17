const MEMBERSHIP_STATUSES = ["ACTIVE", "INACTIVE", "PENDING_ADMISSION", "TRANSFERRED"] as const;

export type PeopleMembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export type PeopleDirectoryQuery = {
  q: string;
  situacao: "" | PeopleMembershipStatus;
  familia: string;
  funcao: string;
};

const EMPTY: PeopleDirectoryQuery = { q: "", situacao: "", familia: "", funcao: "" };

function clip(value: string | null, max: number) {
  return (value ?? "").trim().slice(0, max);
}

export function readPeopleDirectoryQuery(params: URLSearchParams): PeopleDirectoryQuery {
  const status = clip(params.get("situacao"), 40);
  return {
    q: clip(params.get("q"), 120),
    situacao: MEMBERSHIP_STATUSES.includes(status as PeopleMembershipStatus) ? status as PeopleMembershipStatus : "",
    familia: clip(params.get("familia"), 80),
    funcao: clip(params.get("funcao"), 40),
  };
}

/** Atualiza só os campos informados e remove os vazios, para o reload reabrir a mesma busca. */
export function writePeopleDirectoryQuery(current: URLSearchParams, next: Partial<PeopleDirectoryQuery>): URLSearchParams {
  const merged: PeopleDirectoryQuery = { ...readPeopleDirectoryQuery(current), ...next };
  const params = new URLSearchParams(current);
  const apply = (key: keyof PeopleDirectoryQuery) => {
    const value = merged[key].trim();
    if (value) params.set(key, value);
    else params.delete(key);
  };
  (Object.keys(EMPTY) as Array<keyof PeopleDirectoryQuery>).forEach(apply);
  return params;
}

export function peopleDirectorySearch(pathname: string, params: URLSearchParams): string {
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/** A busca da secretaria olha nome, e-mail e situação. Consulta vazia não esconde a lista. */
export function directoryTextIncludes(parts: readonly string[], query: string): boolean {
  const needle = query.trim().toLocaleLowerCase("pt-BR");
  if (!needle) return true;
  return parts.join(" ").toLocaleLowerCase("pt-BR").includes(needle);
}
