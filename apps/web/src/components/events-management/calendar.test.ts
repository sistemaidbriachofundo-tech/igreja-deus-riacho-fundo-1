import { describe, expect, it } from "vitest";
import { agendaSearch, buildMonthGrid, eventDayKey, filterAgenda, initialMonth, readAgendaMonth, resolveAgendaMonth } from "./calendar";

const sample = [
  { id: "a", name: "Culto de gratidão", status: "PUBLISHED", startsAt: "2026-12-06T19:00:00.000Z" },
  { id: "b", name: "Ensaio interno", status: "DRAFT", startsAt: "2026-12-20T18:00:00.000Z" },
  { id: "c", name: "Retiro", status: "PUBLISHED", startsAt: "2027-01-10T09:00:00.000Z" },
  { id: "d", name: "Sem data", status: "DRAFT", startsAt: "" },
];

describe("agenda de eventos", () => {
  it("coloca o encontro no dia local e ignora data inválida", () => {
    const day = eventDayKey(sample[0].startsAt);
    expect(day).toMatch(/^2026-12-0[67]$/);
    const grid = buildMonthGrid("2026-12", sample);
    expect(grid).toHaveLength(42);
    const hosted = grid.find((cell) => cell.events.some((event) => event.id === "a"));
    expect(hosted?.date).toBe(day);
    expect(grid.some((cell) => cell.events.some((event) => event.id === "d"))).toBe(false);
    expect(grid.some((cell) => cell.events.some((event) => event.id === "c"))).toBe(false);
  });

  it("filtra por nome, situação e mês sem inventar encontro", () => {
    expect(filterAgenda(sample, { query: "ensaio", status: "DRAFT", month: "2026-12" }).map((event) => event.id)).toEqual(["b"]);
    expect(filterAgenda(sample, { query: "culto", status: "DRAFT" })).toEqual([]);
    expect(filterAgenda(sample, { month: "2027-01" }).map((event) => event.id)).toEqual(["c"]);
    const today = new Date("2026-12-02T15:00:00.000Z");
    expect(initialMonth(sample, today)).toBe("2026-12");
    expect(initialMonth([], today)).toBe("2026-12");
  });

  it("abre dezembro quando também existe histórico de setembro e preserva o mês escolhido", () => {
    const today = new Date("2026-12-02T15:00:00.000Z");
    const events = [
      { id: "set", name: "Conferência de setembro", status: "PUBLISHED", startsAt: "2026-09-12T15:00:00.000Z" },
      { id: "dez", name: "Culto de dezembro", status: "PUBLISHED", startsAt: "2026-12-06T19:00:00.000Z" },
    ];
    expect(initialMonth(events, today)).toBe("2026-12");
    expect(filterAgenda(events, { month: initialMonth(events, today) }).map(event => event.id)).toEqual(["dez"]);
    expect(initialMonth(events.slice(0, 1), today)).toBe("2026-09");
    expect(initialMonth([{ id: "jan", name: "Retiro", status: "PUBLISHED", startsAt: "2027-01-10T12:00:00.000Z" }], today)).toBe("2027-01");
    expect(readAgendaMonth("?mes=2026-09")).toBe("2026-09");
    expect(readAgendaMonth("?mes=todos")).toBe("all");
    expect(readAgendaMonth("?mes=javascript:alert(1)")).toBeNull();
    expect(resolveAgendaMonth(events, "2026-09", today)).toEqual({ month: "2026-09", allMonths: false });
    expect(resolveAgendaMonth(events, "all", today)).toEqual({ month: "2026-12", allMonths: true });
    expect(agendaSearch("?evento=culto", "2026-09")).toBe("?evento=culto&mes=2026-09");
    expect(agendaSearch("", "all")).toBe("?mes=todos");
  });
});
