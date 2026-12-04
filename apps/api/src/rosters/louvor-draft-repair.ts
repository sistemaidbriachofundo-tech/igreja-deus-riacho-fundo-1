import { louvorPositionRules } from "@idbrf/shared";

export type LouvorDraftSlot = {
  id: string;
  roleLabel: string;
  requiredQualification: string | null;
  assigned: boolean;
};

export type LouvorDraftRoster = {
  id: string;
  status: string;
  slots: readonly LouvorDraftSlot[];
};

export type LouvorFunctionWrite = {
  label: string;
  qualification: string;
  requiresCouple: false;
};

export type LouvorDraftWrite = {
  rosterId: string;
  removeIds: string[];
  create: LouvorFunctionWrite[];
};

const GENERIC_LABEL = "equipe de louvor";

export function isGenericLouvorLabel(label: string): boolean {
  return label.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim() === GENERIC_LABEL;
}

/**
 * Troca só vaga genérica vazia de rascunho pelas sete funções.
 * Pessoa já escalada e escala que não é rascunho ficam como estão.
 */
export function planLouvorDraftRepair(rosters: readonly LouvorDraftRoster[]): {
  writes: LouvorDraftWrite[];
  emptyGeneric: number;
  occupiedKept: number;
  publishedGeneric: number;
} {
  const template = louvorPositionRules();
  const writes: LouvorDraftWrite[] = [];
  let emptyGeneric = 0;
  let occupiedKept = 0;
  let publishedGeneric = 0;
  for (const roster of rosters) {
    const generic = roster.slots.filter(slot => isGenericLouvorLabel(slot.roleLabel) && !slot.requiredQualification);
    if (roster.status !== "DRAFT") {
      publishedGeneric += generic.length;
      continue;
    }
    occupiedKept += generic.filter(slot => slot.assigned).length;
    const empty = generic.filter(slot => !slot.assigned);
    emptyGeneric += empty.length;
    if (!empty.length) continue;
    const present = new Set(roster.slots.flatMap(slot => slot.requiredQualification ? [slot.requiredQualification] : []));
    const create = template
      .filter(position => !present.has(position.qualification))
      .flatMap(position => Array.from({ length: position.count }, () => ({
        label: position.label,
        qualification: position.qualification,
        requiresCouple: false as const,
      })));
    writes.push({ rosterId: roster.id, removeIds: empty.map(slot => slot.id), create });
  }
  return { writes, emptyGeneric, occupiedKept, publishedGeneric };
}
