/**
 * Composição visual do caderno RF1.
 * Só organiza o que a tela já recebeu. Não cria pessoa, saldo, região nem etapa.
 */

const CHURCH_ZONE = "America/Sao_Paulo";
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export const BOTANICAL_PALETTES = [
  { background: "#d5e1bb", color: "#284433" },
  { background: "#f0dfb0", color: "#514026" },
  { background: "#e3deed", color: "#453956" },
  { background: "#dde8dc", color: "#284433" },
] as const;

export type MonthCell = { iso: string | null; date: number | null };

export type StageBand = "front" | "side" | "back" | "other";

export type StageSeat = {
  id: string;
  label: string;
  band: StageBand;
  names: string[];
  open: boolean;
};

export type CashMovement = {
  netCents: number;
  balanceCents: number;
  sameFigure: boolean;
  reconciled: false;
};

export type CashMonthBar = { month: string; incomeCents: number; expenseCents: number };

const FRONT = /ministro|dire[cç][aã]o|\bfrente\b/i;
const SIDE = /vocal|voz|backing|coro/i;
const BACK = /guitar|viol[aã]o|baixo|bateria|teclado|piano|m[uú]sic|instrumento|cajon|percuss/i;

export function botanicalPalette(index: number) {
  const size = BOTANICAL_PALETTES.length;
  return BOTANICAL_PALETTES[((index % size) + size) % size];
}

function churchWeekday(iso: string) {
  const label = new Intl.DateTimeFormat("en-US", { timeZone: CHURCH_ZONE, weekday: "short" })
    .format(new Date(`${iso}T15:00:00Z`));
  return WEEKDAYS.indexOf(label as (typeof WEEKDAYS)[number]);
}

/** Grade do mês em 7 colunas, começando no domingo, no fuso da igreja. */
export function monthGrid(month: string): MonthCell[][] {
  const [year, value] = month.split("-").map(Number);
  if (!year || !value) return [];
  const last = new Date(Date.UTC(year, value, 0)).getUTCDate();
  const cells: MonthCell[] = [];
  const firstIso = `${month}-01`;
  const lead = churchWeekday(firstIso);
  for (let index = 0; index < lead; index += 1) cells.push({ iso: null, date: null });
  for (let date = 1; date <= last; date += 1) {
    cells.push({ iso: `${month}-${String(date).padStart(2, "0")}`, date });
  }
  while (cells.length % 7 !== 0) cells.push({ iso: null, date: null });
  const weeks: MonthCell[][] = [];
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7));
  return weeks;
}

/** No mesmo dia, o próximo clique alterna o culto (10h e 19h, por exemplo). */
export function nextCultOnDay<T extends { id: string }>(cults: readonly T[], currentId: string | undefined): T | undefined {
  if (cults.length === 0) return undefined;
  const index = cults.findIndex(cult => cult.id === currentId);
  if (index < 0) return cults[0];
  return cults[(index + 1) % cults.length];
}

/** Culto é o horário. Escala é o registro da equipe naquele horário. */
export function dayRosterMark(rosters: readonly { serviceAt: string; open?: number }[]): { cults: number; escalas: number; open: number } {
  const times = new Set(rosters.map(roster => new Date(roster.serviceAt).toISOString()));
  return {
    cults: times.size,
    escalas: rosters.length,
    open: rosters.reduce((sum, roster) => sum + (roster.open ?? 0), 0),
  };
}

export function dayRosterLabel(mark: { cults: number; escalas: number }): string {
  const cults = mark.cults === 1 ? "1 culto" : `${mark.cults} cultos`;
  const escalas = mark.escalas === 1 ? "1 escala" : `${mark.escalas} escalas`;
  return `${cults} e ${escalas}`;
}

/** O dia tocado no calendário manda no destaque e nos cartões. */
export function atmosphereCalendarDay(input: { chosenDay: string; openedDay: string | null }): { markedDay: string; closeDetail: boolean } {
  return {
    markedDay: input.chosenDay,
    closeDetail: Boolean(input.openedDay && input.openedDay !== input.chosenDay),
  };
}

/** A ficha pedida no endereço, se ela existir na lista carregada. */
export function anchoredGroupId(hash: string, ids: readonly string[], search = ""): string {
  const anchor = hash.replace(/^#/, "");
  const fromHash = anchor.startsWith("grupo-") ? anchor.slice("grupo-".length) : "";
  const fromQuery = new URLSearchParams(search).get("grupo") ?? "";
  return [fromHash, fromQuery].find(id => id && ids.includes(id)) ?? "";
}

export function stageBand(label: string): StageBand {
  if (FRONT.test(label)) return "front";
  if (SIDE.test(label)) return "side";
  if (BACK.test(label)) return "back";
  return "other";
}

export function stageSeats(positions: readonly {
  id: string;
  label: string;
  assignments: readonly { personName: string; status: string }[];
}[]): StageSeat[] {
  return positions.map(position => {
    const active = position.assignments.filter(item => item.status === "PENDING" || item.status === "CONFIRMED");
    return {
      id: position.id,
      label: position.label,
      band: stageBand(position.label),
      names: active.map(item => item.personName).filter(Boolean),
      open: active.length === 0,
    };
  });
}

export function seatsByBand(seats: readonly StageSeat[]) {
  return {
    front: seats.filter(seat => seat.band === "front"),
    side: seats.filter(seat => seat.band === "side"),
    back: seats.filter(seat => seat.band === "back"),
    other: seats.filter(seat => seat.band === "other"),
  };
}

/**
 * Movimento líquido é entradas menos despesas.
 * Saldo em caixa continua o valor das contas 1.1. Os dois números não se reconciliam aqui.
 */
export function cashMovement(input: { balanceCents: number; incomeCents: number; expenseCents: number }): CashMovement {
  const netCents = input.incomeCents - input.expenseCents;
  return {
    netCents,
    balanceCents: input.balanceCents,
    sameFigure: netCents === input.balanceCents,
    reconciled: false,
  };
}

export function cashMonthBars(entries: readonly { entryDate: string; kind: string; amountCents: number }[]): CashMonthBar[] {
  const months = new Map<string, CashMonthBar>();
  for (const entry of entries) {
    const month = entry.entryDate.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    const current = months.get(month) ?? { month, incomeCents: 0, expenseCents: 0 };
    if (entry.kind === "entrada") current.incomeCents += entry.amountCents;
    if (entry.kind === "despesa") current.expenseCents += entry.amountCents;
    months.set(month, current);
  }
  return [...months.values()].sort((left, right) => left.month.localeCompare(right.month));
}

export function journeyColumns<S extends { id: string }, P extends { currentStageId?: string | null }>(
  stages: readonly S[],
  people: readonly P[],
) {
  const known = new Set(stages.map(stage => stage.id));
  return {
    columns: stages.map(stage => ({
      stage,
      people: people.filter(person => person.currentStageId === stage.id),
    })),
    loose: people.filter(person => !person.currentStageId || !known.has(person.currentStageId)),
  };
}

export function publicGroupDeck<T extends { id: string; name: string; schedule: string; regionName: string | null }>(
  groups: readonly T[],
  filters: { query: string; region: string; schedule: string },
): T[] {
  const query = filters.query.trim().toLocaleLowerCase("pt-BR");
  const matched = groups.filter(group => {
    if (filters.schedule && group.schedule !== filters.schedule) return false;
    if (!query) return true;
    return [group.name, group.schedule, group.regionName ?? ""].join(" ")
      .toLocaleLowerCase("pt-BR")
      .includes(query);
  });
  if (!filters.region) return matched;
  const inRegion = matched.filter(group => group.regionName === filters.region);
  const withoutRegion = matched.filter(group => !group.regionName);
  return [...inRegion, ...withoutRegion];
}
