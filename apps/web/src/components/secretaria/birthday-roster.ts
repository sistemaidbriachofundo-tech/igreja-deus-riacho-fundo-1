export type BirthdayContact = "PERSON" | "GUARDIAN";
export type BirthdayRow = {
  id: string;
  name: string;
  date: string;
  phone: string | null;
  contactKind: BirthdayContact;
  contactBlocked: boolean;
  daysAway?: number;
};

export type BirthdayContactFilter = "all" | "ready" | "missing" | "blocked";

export const BIRTHDAY_FIXTURE_MARK = "qa_birthday_";

/** Massa identificada. Não usa telefone real e não entra no cadastro. */
export const birthdayFixture: BirthdayRow[] = [
  { id: "qa_birthday_ana", name: "Ana Exemplo (fixture sintética)", date: "2026-12-02", phone: null, contactKind: "PERSON", contactBlocked: false, daysAway: 0 },
  { id: "qa_birthday_lucas", name: "Lucas Exemplo (fixture sintética)", date: "2026-12-04", phone: null, contactKind: "GUARDIAN", contactBlocked: false, daysAway: 2 },
  { id: "qa_birthday_rita", name: "Rita Exemplo (fixture sintética)", date: "2026-12-08", phone: null, contactKind: "PERSON", contactBlocked: true, daysAway: 6 },
];

export function isBirthdayFixture(id: string) {
  return id.startsWith(BIRTHDAY_FIXTURE_MARK);
}

export function filterBirthdays(rows: readonly BirthdayRow[], query: string, contact: BirthdayContactFilter) {
  const text = query.trim().toLocaleLowerCase("pt-BR");
  return rows.filter(row => {
    if (text && !row.name.toLocaleLowerCase("pt-BR").includes(text)) return false;
    if (contact === "ready") return !row.contactBlocked && Boolean(birthdayWhatsAppPhone(row.phone));
    if (contact === "blocked") return row.contactBlocked;
    if (contact === "missing") return !row.contactBlocked && !birthdayWhatsAppPhone(row.phone);
    return true;
  });
}

export function birthdayMessage(person: Pick<BirthdayRow, "name" | "contactKind">) {
  const firstName = person.name.split("(", 1)[0].trim().split(/\s+/)[0] || "você";
  return person.contactKind === "GUARDIAN"
    ? `Olá! Queremos parabenizar ${firstName} pelo aniversário. Que Deus abençoe sua família e este novo ano de vida! Recebam o carinho da Igreja de Deus do Riacho Fundo I.`
    : `Feliz aniversário, ${firstName}! Que Deus abençoe sua vida e sua família neste novo ano. Receba o carinho da Igreja de Deus do Riacho Fundo I!`;
}

export const BIRTHDAY_AUDIENCE = "O aviso de cuidado vai para pastor, secretaria e líder, sem avisar a pessoa sobre si. O integrante recebe a mensagem no aplicativo. A notificação no dispositivo sai só para quem ativou, e a tela bloqueada não mostra nome nem telefone. Os avisos automáticos não usam WhatsApp. A felicitação manual pode ser preparada separadamente.";

/** Telefone brasileiro válido para link assistido. Não corrige números ambíguos. */
export function birthdayWhatsAppPhone(phone: string | null | undefined) {
  const digits = (phone ?? "").replace(/\D/g, "");
  const normalized = digits.length === 10 || digits.length === 11 ? "55" + digits : digits;
  return /^55[1-9][0-9](?:[2-5][0-9]{7}|9[0-9]{8})$/.test(normalized) ? normalized : null;
}
export function birthdayWhatsAppUrl(phone: string | null, message: string) {
  const number = birthdayWhatsAppPhone(phone);
  return number && message.trim() ? "https://wa.me/" + number + "?text=" + encodeURIComponent(message.trim()) : null;
}
