/**
 * Catálogo único das funções de Louvor.
 * A quantidade de cada culto é configurável. O modelo inicial não torna nenhuma função obrigatória
 * além do que a liderança salvar, e não habilita pessoas: vaga sem habilitado permanece aberta.
 * Posições genéricas antigas só são trocadas quando a liderança pede. Nada aqui infere função de pessoa real.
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

/** Troca só vagas sem função. Mantém as que já têm habilitação e não escolhe quem toca o quê. */
export function replaceGenericLouvorPositions<T extends { label: string; count: number; couple: boolean; qualification?: string | null }>(
  positions: readonly T[],
): T[] {
  if (!positions.some(isUnqualifiedLouvorVacancy)) return positions.map(position => ({ ...position }));
  const kept = positions.filter(position => !isUnqualifiedLouvorVacancy(position)).map(position => ({ ...position }));
  const present = new Set(kept.map(position => position.qualification).filter((tag): tag is string => Boolean(tag)));
  const additions = louvorPositionRules().filter(position => !present.has(position.qualification));
  return [...kept, ...additions.map(position => ({ ...position }) as T)];
}
