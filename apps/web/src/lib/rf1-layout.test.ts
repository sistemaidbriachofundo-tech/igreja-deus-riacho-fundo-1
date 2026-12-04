import { describe, expect, it } from "vitest";
import {
  cashMonthBars,
  cashMovement,
  journeyColumns,
  monthGrid,
  nextCultOnDay,
  atmosphereCalendarDay,
  dayRosterLabel,
  dayRosterMark,
  anchoredGroupId,
  publicGroupDeck,
  stageBand,
  stageSeats,
} from "./rf1-layout";

describe("caderno RF1", () => {
  it("monta o mês em sete colunas e encontra o dia 06", () => {
    const weeks = monthGrid("2026-12");
    expect(weeks.every(week => week.length === 7)).toBe(true);
    const days = weeks.flat().filter(cell => cell.date);
    expect(days).toHaveLength(31);
    expect(days.find(cell => cell.date === 6)).toMatchObject({ iso: "2026-12-06" });
    expect(weeks[0].filter(cell => cell.date === null).length).toBeGreaterThan(0);
  });

  it("alterna 10h e 19h no mesmo dia sem criar culto", () => {
    const cults = [{ id: "manha", hour: "10:00" }, { id: "noite", hour: "19:00" }];
    expect(nextCultOnDay(cults, undefined)?.id).toBe("manha");
    expect(nextCultOnDay(cults, "manha")?.id).toBe("noite");
    expect(nextCultOnDay(cults, "noite")?.id).toBe("manha");
    expect(nextCultOnDay([], "manha")).toBeUndefined();
  });

  it("ao trocar o dia, o destaque acompanha os cartões e conta cultos pelo horário", () => {
    const opened = atmosphereCalendarDay({ chosenDay: "2026-12-06", openedDay: null });
    expect(opened).toEqual({ markedDay: "2026-12-06", closeDetail: false });
    const moved = atmosphereCalendarDay({ chosenDay: "2026-12-13", openedDay: "2026-12-06" });
    expect(moved).toEqual({ markedDay: "2026-12-13", closeDetail: true });
    const mark = dayRosterMark([
      { serviceAt: "2026-12-06T13:00:00.000Z" },
      { serviceAt: "2026-12-06T13:00:00.000Z" },
      { serviceAt: "2026-12-06T22:00:00.000Z" },
    ]);
    expect(mark).toMatchObject({ cults: 2, escalas: 3 });
    expect(dayRosterLabel(mark)).toBe("2 cultos e 3 escalas");
    const ids = ["celula-centro", "rf1qa3-group-9"];
    expect(anchoredGroupId("#grupo-rf1qa3-group-9", ids)).toBe("rf1qa3-group-9");
    expect(anchoredGroupId("", ids, "?grupo=rf1qa3-group-9")).toBe("rf1qa3-group-9");
    expect(anchoredGroupId("", ids)).toBe("");
  });

  it("coloca ministro à frente, vocais ao lado e músicos atrás, sem inventar nome", () => {
    expect(stageBand("Ministro de louvor")).toBe("front");
    expect(stageBand("Vocal")).toBe("side");
    expect(stageBand("Guitarra")).toBe("back");
    expect(stageBand("Apoio")).toBe("other");
    const seats = stageSeats([
      { id: "ministro", label: "Ministro de louvor", assignments: [{ personName: "Helena Souza", status: "CONFIRMED" }] },
      { id: "guitarra", label: "Guitarra", assignments: [] },
    ]);
    expect(seats[0]).toMatchObject({ band: "front", names: ["Helena Souza"], open: false });
    expect(seats[1]).toMatchObject({ band: "back", names: [], open: true });
  });

  it("separa o movimento líquido do saldo e não declara conciliação", () => {
    const movement = cashMovement({ balanceCents: 0, incomeCents: 562800, expenseCents: 207000 });
    expect(movement.netCents).toBe(355800);
    expect(movement.balanceCents).toBe(0);
    expect(movement.sameFigure).toBe(false);
    expect(movement.reconciled).toBe(false);
    expect(cashMonthBars([
      { entryDate: "2026-11-02", kind: "entrada", amountCents: 562800 },
      { entryDate: "2026-11-18", kind: "despesa", amountCents: 207000 },
      { entryDate: "2026-11-20", kind: "transferencia", amountCents: 900 },
    ])).toEqual([{ month: "2026-11", incomeCents: 562800, expenseCents: 207000 }]);
  });

  it("distribui a jornada nas etapas reais e mantém grupo sem região", () => {
    const board = journeyColumns(
      [{ id: "acolhida", title: "Acolhida" }, { id: "encontro", title: "Encontro" }],
      [{ id: "p1", currentStageId: "acolhida" }, { id: "p2", currentStageId: "fora" }],
    );
    expect(board.columns.map(column => column.people.length)).toEqual([1, 0]);
    expect(board.loose.map(person => person.id)).toEqual(["p2"]);
    const deck = publicGroupDeck([
      { id: "centro", name: "Grupo Centro", schedule: "domingo 10h", regionName: "Riacho Fundo I" },
      { id: "sem", name: "Grupo Sem Região", schedule: "terça", regionName: null },
    ], { query: "", region: "Riacho Fundo I", schedule: "" });
    expect(deck.map(group => group.id)).toEqual(["centro", "sem"]);
  });
});
