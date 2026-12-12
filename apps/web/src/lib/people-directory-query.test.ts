import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  directoryTextIncludes,
  peopleDirectorySearch,
  readPeopleDirectoryQuery,
  writePeopleDirectoryQuery,
} from "./people-directory-query";

describe("busca e filtros da secretaria", () => {
  it("encontra a pessoa pelo nome e não inventa resultado para outra consulta", () => {
    const row = ["Ana Lima", "ana.lima@example.test", "Ativo"];
    expect(directoryTextIncludes(row, "")).toBe(true);
    expect(directoryTextIncludes(row, "  lima ")).toBe(true);
    expect(directoryTextIncludes(row, "ANA.LIMA@EXAMPLE.TEST")).toBe(true);
    expect(directoryTextIncludes(row, "pessoa que não existe")).toBe(false);
  });

  it("grava a busca na URL e a recupera depois do reload", () => {
    const saved = writePeopleDirectoryQuery(new URLSearchParams("aba=pessoas"), {
      q: "Lima",
      situacao: "ACTIVE",
      familia: "familia-1",
      funcao: "PASTOR",
    });
    expect(peopleDirectorySearch("/app/secretaria/pessoas/", saved)).toBe(
      "/app/secretaria/pessoas/?aba=pessoas&q=Lima&situacao=ACTIVE&familia=familia-1&funcao=PASTOR",
    );
    expect(readPeopleDirectoryQuery(saved)).toEqual({
      q: "Lima",
      situacao: "ACTIVE",
      familia: "familia-1",
      funcao: "PASTOR",
    });
  });

  it("atualiza só a busca e preserva a situação já escolhida", () => {
    const current = writePeopleDirectoryQuery(new URLSearchParams(), { q: "Ana", situacao: "ACTIVE" });
    const next = writePeopleDirectoryQuery(current, { q: "Lima" });
    expect(readPeopleDirectoryQuery(next)).toMatchObject({ q: "Lima", situacao: "ACTIVE" });
  });

  it("descarta situação desconhecida e limpa o filtro sem apagar o restante do endereço", () => {
    const dirty = new URLSearchParams("aba=pessoas&situacao=QUALQUER&q=Ana&protocolo=p1");
    expect(readPeopleDirectoryQuery(dirty).situacao).toBe("");
    const cleared = writePeopleDirectoryQuery(dirty, { q: "", situacao: "", familia: "", funcao: "" });
    expect(cleared.get("q")).toBeNull();
    expect(cleared.get("situacao")).toBeNull();
    expect(cleared.get("aba")).toBe("pessoas");
    expect(cleared.get("protocolo")).toBe("p1");
  });

  it("a lista da secretaria recolhe os filtros e regrava a busca no endereço", () => {
    const source = readFileSync(join(__dirname, "../components/HmlPhaseOne.tsx"), "utf8");
    const frame = readFileSync(join(__dirname, "../components/secretaria/PeopleDirectoryFrame.tsx"), "utf8");
    expect(source).toContain("PeopleDirectoryFrame");
    expect(source).toContain('marker="pessoas"');
    expect(source).toContain("writePeopleDirectoryQuery");
    expect(source).toContain("directoryTextIncludes");
    expect(frame).toContain("Filtros avançados");
    const results = frame.indexOf("data-people-results");
    const filters = frame.indexOf("data-advanced-filters");
    expect(results).toBeGreaterThan(-1);
    expect(filters).toBeGreaterThan(results);
    expect(source.indexOf('aria-label="Pessoas encontradas"')).toBeLessThan(source.indexOf("Funções eclesiásticas"));
  });
});
