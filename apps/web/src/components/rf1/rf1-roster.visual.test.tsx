import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Rf1MonthCalendar, Rf1Stage } from "./Rf1RosterVisuals";

describe("formação e calendário do caderno", () => {
  it("marca o dia 06 e não desenha pessoa que a escala não tem", () => {
    const marks = new Map([["2026-12-06", { cults: 2, open: 1 }]]);
    const calendar = renderToStaticMarkup(<Rf1MonthCalendar month="2026-12" marks={marks} selectedDay="2026-12-06" onSelectDay={() => {}} />);
    expect(calendar).toContain('data-month-calendar="2026-12"');
    expect(calendar).toContain(">6<");
    expect(calendar.match(/<button/g)?.length).toBe(31);

    const stage = renderToStaticMarkup(<Rf1Stage positions={[
      { id: "ministro", label: "Ministro de louvor", assignments: [{ personName: "Helena Souza", status: "CONFIRMED" }] },
      { id: "guitarra", label: "Guitarra", assignments: [] },
    ]} onOpen={() => {}} />);
    expect(stage).toContain('data-stage-formation="louvor"');
    expect(stage).toContain("Helena Souza");
    expect(stage).toContain("Vaga em aberto");
    expect(stage).not.toContain("Integrante ilustrativo");
  });
});
