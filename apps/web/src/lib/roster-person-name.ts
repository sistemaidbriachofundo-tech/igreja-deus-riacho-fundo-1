/** Nome visível na escala. Identificador técnico não entra na tela nem na planilha. */
export function publicRosterName(value: string | null | undefined): string | null {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  if (!text || looksLikeRosterIdentifier(text)) return null;
  return text;
}

function looksLikeRosterIdentifier(text: string): boolean {
  if (/\s/.test(text)) return false;
  if (text.includes("_") || text.includes("@")) return true;
  if (/^[0-9a-f]{8}-[0-9a-f-]{8,}$/i.test(text)) return true;
  return /^(p|u|rf\d+|qa|qacomp|person|user|member)[-_][a-z0-9-]+$/i.test(text);
}

export function rosterPersonLabel(value: string | null | undefined, empty = "Integrante"): string {
  return publicRosterName(value) ?? empty;
}
