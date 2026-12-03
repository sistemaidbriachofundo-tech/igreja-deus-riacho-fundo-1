import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BIRTHDAY_AUDIENCE, birthdayFixture, birthdayMessage, filterBirthdays } from "./birthday-roster";

describe("aniversariantes demonstráveis", () => {
  it("filtra a fixture identificada e não carrega telefone real", () => {
    expect(birthdayFixture.every(row => row.id.startsWith("qa_birthday_") && row.phone === null)).toBe(true);
    expect(filterBirthdays(birthdayFixture, "lucas", "all").map(row => row.id)).toEqual(["qa_birthday_lucas"]);
    expect(filterBirthdays(birthdayFixture, "", "blocked").map(row => row.id)).toEqual(["qa_birthday_rita"]);
    expect(filterBirthdays(birthdayFixture, "", "ready").map(row => row.id)).toEqual(["qa_birthday_ana", "qa_birthday_lucas"]);
  });

  it("prepara a mensagem sem abrir WhatsApp", () => {
    const text = birthdayMessage(birthdayFixture[1]);
    expect(text).toContain("Lucas");
    expect(text).not.toMatch(/wa\.me|\+55/);
    expect(BIRTHDAY_AUDIENCE).toMatch(/pastor, secretaria e líder/);
    expect(BIRTHDAY_AUDIENCE).toMatch(/sem avisar a pessoa sobre si/);
    expect(BIRTHDAY_AUDIENCE).toMatch(/Nenhum WhatsApp/);
    expect(BIRTHDAY_AUDIENCE).toMatch(/tela bloqueada/);
  });

  it("a mesa registra no aplicativo e não oferece WhatsApp nem sandbox", () => {
    const desk = readFileSync(new URL("./BirthdaysDesk.tsx", import.meta.url), "utf8");
    expect(desk).not.toMatch(/whatsapp|sandbox|wa\.me/i);
    expect(desk).toContain("Avisar no aplicativo");
    expect(desk).toContain("Registrar no aplicativo");
    expect(desk).toContain('data-app-notice="official"');
  });
});
