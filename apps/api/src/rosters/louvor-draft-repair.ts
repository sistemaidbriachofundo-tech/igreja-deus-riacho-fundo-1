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

export type PresentationLouvorRoster = LouvorDraftRoster & {
  ministryId: string;
  serviceAt: string;
};

/**
 * Só rascunhos de um ministério, em dezembro ou janeiro, sem nenhuma designação.
 * Qualquer histórico na escala tira o culto inteiro da reparação.
 */
export function summarizeLouvorVacancies(slots: readonly LouvorDraftSlot[]) {
  let specificOpen = 0;
  let genericWithHistory = 0;
  let genericOpen = 0;
  for (const slot of slots) {
    const generic = isGenericLouvorLabel(slot.roleLabel) && !slot.requiredQualification;
    if (generic && slot.assigned) genericWithHistory += 1;
    else if (generic) genericOpen += 1;
    else if (slot.requiredQualification && !slot.assigned) specificOpen += 1;
  }
  return { specificOpen, genericWithHistory, genericOpen };
}

export const KAIROS_SIMULATION = {
  method: "POST" as const,
  path: "/rosters/by-ministry/:ministryId/monthly-simulation",
  persists: false,
  publishes: false,
  notifies: false,
  respects: ["habilitacao", "descanso", "bloqueio"] as const,
};

export function planPresentationLouvorRepair(
  rosters: readonly PresentationLouvorRoster[],
  ministryId = "demoMinistry01",
  months: readonly string[] = ["2026-12", "2027-01"],
) {
  const monthSet = new Set(months);
  const inScope = rosters.filter(roster => roster.ministryId === ministryId && monthSet.has(roster.serviceAt.slice(0, 7)));
  const published = inScope.filter(roster => roster.status !== "DRAFT");
  const withHistory = inScope.filter(roster => roster.status === "DRAFT" && roster.slots.some(slot => slot.assigned));
  const empty = inScope.filter(roster => roster.status === "DRAFT" && roster.slots.every(slot => !slot.assigned));
  const plan = planLouvorDraftRepair(empty);
  return {
    ...plan,
    ministryId,
    months: [...months],
    skippedPublished: published.length,
    skippedWithHistory: withHistory.length,
    rulesValid: plan.writes.every(write => write.create.every(slot =>
      ["ministro", "bateria", "guitarra", "baixo", "teclado", "violao", "back_vocal"].includes(slot.qualification),
    )),
  };
}
