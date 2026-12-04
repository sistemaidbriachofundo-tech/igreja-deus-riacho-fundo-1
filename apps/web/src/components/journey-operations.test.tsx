import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DiscipleshipBoard } from "./CareBoards";
import { JourneyOperations, type ConnectionPerson } from "./JourneyOperations";
import { CareBirthdayList } from "./secretaria/CareBirthdays";
import { ConnectionGuide } from "./serving/ConnectionJourney";

const stages = [
  { id: "acolhida", title: "Acolhida", sortOrder: 1 },
  { id: "encontro", title: "Encontro", sortOrder: 2 },
  { id: "servico", title: "Serviço", sortOrder: 3 },
];

const disciplers: ConnectionPerson[] = [
  { id: "d1", displayName: "Helena Prado" },
  { id: "d2", displayName: "Caio Nogueira" },
  { id: "d3", displayName: "Livia Martins" },
  { id: "d4", displayName: "Otavio Ramos" },
  { id: "d5", displayName: "Beatriz Queiroz" },
  { id: "d6", displayName: "Diego Farias" },
];

const legacyPeople = [
  row("e1", "Rita Campos", "d1", "Helena Prado", "acolhida"),
  row("e2", "Paulo Vieira", "d2", "Caio Nogueira", "encontro"),
  row("e3", "Sofia Andrade", "d3", "Livia Martins", "acolhida"),
  row("e4", "Tiago Mendes", "d4", "Otavio Ramos", "servico"),
  row("e5", "Nina Rocha", "d5", "Beatriz Queiroz", "encontro"),
  row("e6", "Igor Santos", "d6", "Diego Farias", "acolhida"),
  row("e7", "Laura Pires", "d1", "Helena Prado", "servico"),
  row("e8", "Bruno Dias", null, null, "encontro"),
];

function row(id: string, personName: string, mentorPersonId: string | null, mentorName: string | null, currentStageId: string) {
  return { id, personId: "p-" + id, personName, mentorPersonId, mentorName, status: "ACTIVE", currentStageId, groups: [] };
}

function visibleCopy(html: string) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/\s(?:placeholder|aria-label|title|alt)="([^"]*)"/gi, " $1 ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(?:nbsp|amp);/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function renderPanel(canStructure: boolean, view: "people" | "disciplers" = "people", people = legacyPeople) {
  return renderToStaticMarkup(<JourneyOperations
    token="token-sintetico"
    trackId="trilha-conexao"
    initialPeople={people}
    initialStages={stages}
    initialMentors={disciplers}
    initialView={view}
    canStructure={canStructure}
    onPeopleChange={() => undefined}
    onStagesChange={() => undefined}
  />);
}

describe("painel de discipulado com a forma legada do DEV", () => {
  it("mostra 6 discipuladores, 7 em acompanhamento e 1 sem, sem a palavra mentor", () => {
    const html = renderPanel(true);
    const text = visibleCopy(html);
    expect(text).not.toMatch(/\bmentores?\b/i);
    expect(text).toContain("Discipuladores cadastrados");
    expect(text).toContain("Pessoas em acompanhamento");
    expect(text).toContain("Em andamento, sem discipulador");
    expect(html).toContain(">6<");
    expect(html).toContain(">7<");
    expect(html).toContain(">1<");
    for (const person of legacyPeople) expect(text).toContain(person.personName);
    expect(text).toContain("Discipulador a definir");
    expect(text).toContain("Acolhida");
    expect(text).toContain("Em andamento");
    expect(text).toContain("Matricular");
    expect(text).toContain("Cadastrar discipulador");
    expect(text).toContain("Configurar etapas");
    expect(text).toContain("Buscar pessoa ou discipulador");
    expect(text).toContain("Com discipulador");
    expect(text).toContain("Sem discipulador");
    expect(html).not.toContain("<summary");
    expect(html).not.toContain("<details");
    expect(text).not.toContain("Buscar discipulador");
  });

  it("guarda os discipuladores numa visão própria, com a contagem de acompanhados", () => {
    const html = renderPanel(true, "disciplers");
    const text = visibleCopy(html);
    expect(text).not.toMatch(/\bmentores?\b/i);
    expect(text).toContain("Discipuladores da trilha");
    expect(text).toContain("Helena Prado");
    expect(text).toContain("2 pessoas acompanhadas");
    expect(text).toContain("1 pessoa acompanhada");
    expect(text).not.toContain("Rita Campos");
    expect(html.match(/pessoa acompanhada/g)?.length).toBe(5);
    expect(html).toContain("2 pessoas acompanhadas");
  });

  it("não abre a lista inteira quando há mais gente do que uma página", () => {
    const extra = Array.from({ length: 4 }, (_, index) => row("x" + index, "Pessoa Extra " + index, "d2", "Caio Nogueira", "acolhida"));
    const html = renderPanel(true, "people", [...legacyPeople, ...extra]);
    expect(html).toContain("Página 1 de 2");
    expect(html).toContain("Pessoa Extra 0");
    expect(html).not.toContain("Pessoa Extra 3");
    expect((html.match(/Acompanhar/g) ?? []).length).toBe(8);
  });

  it("deixa matrícula e atribuição com a secretaria e a estrutura com a liderança", () => {
    const secretary = visibleCopy(renderPanel(false));
    expect(secretary).toContain("Matricular");
    expect(secretary).not.toContain("Cadastrar discipulador");
    expect(secretary).not.toContain("Configurar etapas");
    expect(secretary).toContain("Discipulador");
    const leadership = visibleCopy(renderPanel(true));
    expect(leadership).toContain("Cadastrar discipulador");
    expect(leadership).toContain("Configurar etapas");
  });

  it("mantém o contrato interno de mentorId, rota e campo enquanto a interface fala discipulador", () => {
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "JourneyOperations.tsx"), "utf8");
    expect(source).toContain('"/mentors"');
    expect(source).toContain(' + "/mentor"');
    expect(source).toContain("mentorPersonId");
    const literals = [...source.matchAll(/"([^"\\]*)"/g)].map(match => match[1]).filter(text => !text.startsWith("/"));
    for (const text of literals) expect(text).not.toMatch(/\bmentores?\b/i);
  });

  it("não usa mentor no portal, no cadastro da trilha nem no cuidado de aniversário", () => {
    const portal = visibleCopy(renderToStaticMarkup(<ConnectionGuide name="Helena Prado" />));
    const empty = visibleCopy(renderToStaticMarkup(<ConnectionGuide name={null} />));
    const board = visibleCopy(renderToStaticMarkup(<DiscipleshipBoard rows={[]} token="token-sintetico" roles={["SECRETARIA"]} refresh={() => undefined} />));
    const birthdays = visibleCopy(renderToStaticMarkup(<CareBirthdayList birthdays={[]} />));
    for (const text of [portal, empty, board, birthdays]) expect(text).not.toMatch(/\bmentores?\b/i);
    expect(portal).toContain("Discipulador");
    expect(portal).toContain("Helena Prado");
    expect(empty).toContain("Discipulador a definir");
    expect(board).toContain("Trilhas e discipulado");
    expect(board).toContain("Discipulador (opcional)");
    expect(birthdays).toContain("ministério, grupo ou discipulado");
  });
});
