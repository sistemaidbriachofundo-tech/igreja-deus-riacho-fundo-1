/** Nome visível na escala. Identificador técnico não entra na tela, no PDF nem no Excel. */
export function publicRosterName(value: string | null | undefined): string | null {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  if (!text || looksLikeRosterIdentifier(text)) return null;
  return text;
}

export function looksLikeRosterIdentifier(text: string): boolean {
  if (/\s/.test(text)) return false;
  if (text.includes("_") || text.includes("@")) return true;
  if (/^[0-9a-f]{8}-[0-9a-f-]{8,}$/i.test(text)) return true;
  return /^(p|u|rf\d+|qa|qacomp|person|user|member)[-_][a-z0-9-]+$/i.test(text);
}
