export const ROSTER_PAGE_SIZE = 8;

export type RosterRow = {
  id: string;
  personName: string | null;
  status: string;
  mentorPersonId: string | null;
  mentorName?: string | null;
  currentStageId?: string | null;
};

export type RosterFilter = {
  query: string;
  status: string;
  mentor: "all" | "with" | "without";
  stageId: string;
};

export function filterRoster<T extends RosterRow>(rows: readonly T[], filter: RosterFilter): T[] {
  const query = filter.query.trim().toLocaleLowerCase("pt-BR");
  return rows.filter(row => {
    if (filter.status && row.status !== filter.status) return false;
    if (filter.mentor === "with" && !row.mentorPersonId) return false;
    if (filter.mentor === "without" && row.mentorPersonId) return false;
    if (filter.stageId && row.currentStageId !== filter.stageId) return false;
    if (!query) return true;
    const name = (row.personName ?? "").toLocaleLowerCase("pt-BR");
    const mentor = (row.mentorName ?? "").toLocaleLowerCase("pt-BR");
    return name.includes(query) || mentor.includes(query);
  });
}

export function pageOf<T>(rows: readonly T[], page: number, size = ROSTER_PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(page, 1), pages);
  const start = (current - 1) * size;
  return { page: current, pages, total: rows.length, items: rows.slice(start, start + size) };
}
