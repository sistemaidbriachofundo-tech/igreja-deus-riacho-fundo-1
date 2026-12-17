/**
 * Catálogo único das funções de Louvor.
 * A quantidade de cada culto é configurável. O modelo inicial não habilita pessoas:
 * vaga sem habilitado permanece aberta. A geração do mês troca só vaga genérica vazia.
 * Escala publicada, histórico e pessoa já escalada ficam como estão.
 * Nada aqui infere função de pessoa real.
 */
export type LouvorFunctionTemplate = {
  qualification: string;
  label: string;
  count: number;
};

export const LOUVOR_FUNCTION_TEMPLATE: readonly LouvorFunctionTemplate[] = [
  { qualification: "ministro", label: "Ministro de louvor", count: 1 },
  { qualification: "bateria", label: "Bateria", count: 1 },
  { qualification: "guitarra", label: "Guitarra", count: 1 },
  { qualification: "baixo", label: "Baixo", count: 1 },
  { qualification: "teclado", label: "Teclado", count: 1 },
  { qualification: "violao", label: "Violão", count: 1 },
  { qualification: "back_vocal", label: "Back vocal", count: 1 },
];

export const LOUVOR_QUALIFICATION_LABELS: Record<string, string> = {
  lider: "Líder",
  bateria: "Bateria",
  guitarra: "Guitarra",
  violao: "Violão",
  teclado: "Teclado",
  baixo: "Baixo",
  ministro: "Ministro de louvor",
  back_vocal: "Back vocal",
  ministro_contralto: "Ministro · Contralto",
  ministro_mezzo_soprano: "Ministro · Mezzo-soprano",
  ministro_soprano: "Ministro · Soprano",
  back_vocal_contralto: "Back vocal · Contralto",
  back_vocal_mezzo_soprano: "Back vocal · Mezzo-soprano",
  back_vocal_soprano: "Back vocal · Soprano",
};

export type LouvorPositionDraft = {
  label: string;
  count: number;
  couple: boolean;
  qualification: string;
};

export function louvorMinistrySlug(slug: string | null | undefined): boolean {
  return /^louvor(?:-|$)/i.test(slug ?? "");
}

export function louvorPositionRules(): LouvorPositionDraft[] {
  return LOUVOR_FUNCTION_TEMPLATE.map(item => ({
    label: item.label,
    count: item.count,
    couple: false,
    qualification: item.qualification,
  }));
}

export function isUnqualifiedLouvorVacancy(position: { qualification?: string | null }): boolean {
  return !position.qualification?.trim();
}

export const CULT_SERVICE_LABELS: Record<string, string> = {
  wednesday_afternoon: "quarta-feira à tarde",
  wednesday_evening: "quarta-feira à noite",
  thursday_evening: "quinta-feira à noite",
  sunday_morning: "domingo de manhã",
  sunday_evening: "domingo à noite",
  special_event: "evento especial",
};

export function cultServiceLabel(serviceType: string | null | undefined): string {
  const key = (serviceType ?? "").trim();
  return CULT_SERVICE_LABELS[key] ?? key;
}

/** Troca a chave técnica do culto pela etiqueta em português. Título sem chave permanece. */
export function displayRosterTitle(title: string | null | undefined): string {
  return (title ?? "").replace(
    /\b(wednesday_afternoon|wednesday_evening|thursday_evening|sunday_morning|sunday_evening|special_event)\b/g,
    (match) => CULT_SERVICE_LABELS[match] ?? match,
  );
}

export function rosterDraftTitle(moduleName: string, serviceType: string): string {
  const name = moduleName.trim() || "Escala";
  return `${name} · ${cultServiceLabel(serviceType)}`;
}

/**
 * Troca só vagas sem função. Mantém quantidade e habilitação já gravadas.
 * Funções extras já habilitadas no módulo entram com quantidade 1.
 * Não escolhe quem toca o quê.
 */
export function replaceGenericLouvorPositions<T extends { label: string; count: number; couple: boolean; qualification?: string | null }>(
  positions: readonly T[],
  options?: { enabledQualifications?: readonly string[] },
): T[] {
  if (!positions.some(isUnqualifiedLouvorVacancy)) return positions.map(position => ({ ...position }));
  const kept = positions.filter(position => !isUnqualifiedLouvorVacancy(position)).map(position => ({ ...position }));
  const present = new Set(kept.map(position => position.qualification).filter((tag): tag is string => Boolean(tag)));
  const additions = louvorPositionRules().filter(position => !present.has(position.qualification));
  for (const position of additions) present.add(position.qualification);
  const extras = (options?.enabledQualifications ?? [])
    .filter(tag => LOUVOR_QUALIFICATION_LABELS[tag] && !present.has(tag))
    .map(tag => ({ label: LOUVOR_QUALIFICATION_LABELS[tag], count: 1, couple: false, qualification: tag }));
  return [...kept, ...additions.map(position => ({ ...position }) as T), ...extras.map(position => ({ ...position }) as T)];
}
