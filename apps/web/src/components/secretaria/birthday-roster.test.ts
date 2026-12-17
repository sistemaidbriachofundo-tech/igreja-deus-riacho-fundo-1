import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BIRTHDAY_AUDIENCE, birthdayFixture, birthdayMessage, birthdayWhatsAppPhone, birthdayWhatsAppUrl, filterBirthdays } from "./birthday-roster";

describe("aniversariantes demonstráveis", () => {
  it("filtra a fixture identificada e não carrega telefone real", () => {
    expect(birthdayFixture.every(row => row.id.startsWith("qa_birthday_") && row.phone === null)).toBe(true);
    expect(filterBirthdays(birthdayFixture, "lucas", "all").map(row => row.id)).toEqual(["qa_birthday_lucas"]);
    expect(filterBirthdays(birthdayFixture, "", "blocked").map(row => row.id)).toEqual(["qa_birthday_rita"]);
    expect(filterBirthdays(birthdayFixture, "", "ready").map(row => row.id)).toEqual([]);
    expect(filterBirthdays(birthdayFixture, "", "missing").map(row => row.id)).toEqual(["qa_birthday_ana", "qa_birthday_lucas"]);
  });

  it("prepara a mensagem sem abrir WhatsApp", () => {
    const text = birthdayMessage(birthdayFixture[1]);
    expect(text).toContain("Lucas");
    expect(text).not.toMatch(/wa\.me|\+55/);
    expect(BIRTHDAY_AUDIENCE).toMatch(/pastor, secretaria e líder/);
    expect(BIRTHDAY_AUDIENCE).toMatch(/sem avisar a pessoa sobre si/);
    expect(BIRTHDAY_AUDIENCE).toMatch(/avisos automáticos não usam WhatsApp/);
    expect(BIRTHDAY_AUDIENCE).toMatch(/tela bloqueada/);
  });

  it("normaliza telefone e codifica mensagem sem enviar automaticamente", () => {
    expect(birthdayWhatsAppPhone("(61) 99999-0000")).toBe("5561999990000");
    expect(birthdayWhatsAppPhone("123")).toBeNull();
    expect(birthdayWhatsAppUrl(null, "Olá")).toBeNull();
    expect(birthdayWhatsAppUrl("5561999990000", "Olá!")).toBe("https://wa.me/5561999990000?text=Ol%C3%A1!");
  });

  it("separa a felicitação manual dos avisos do aplicativo", () => {
    const desk = readFileSync(new URL("./BirthdaysDesk.tsx", import.meta.url), "utf8");
    expect(desk).toContain("Abrir WhatsApp");
    expect(desk).toContain("window.open");
    expect(desk).toContain("Nenhuma conversa externa");
    expect(desk).toContain("Avisar no aplicativo");
    expect(desk).toContain("Registrar no aplicativo");
    expect(desk).toContain('data-app-notice={greeting.channel');
  });
});
