#!/usr/bin/env node
/**
 * Plano e, só com --apply no ramo QA confirmado, gravação das funções
 * nos rascunhos vazios de Louvor. Não cria designação, não publica e não avisa.
 *
 *   node --experimental-strip-types scripts/qa/repair-louvor-drafts.mjs
 *   node --experimental-strip-types scripts/qa/repair-louvor-drafts.mjs --apply
 */
import { PrismaClient } from "@prisma/client";
import { planLouvorDraftRepair } from "../../apps/api/src/rosters/louvor-draft-repair.ts";
import { assertSeedTarget } from "./guard.mjs";

const apply = process.argv.includes("--apply");
const mode = apply ? "apply" : "dry-run";

function sample() {
  const drafts = Array.from({ length: 13 }, (_, index) => ({
    id: `qa-draft-${index}`,
    status: "DRAFT",
    slots: Array.from({ length: 7 }, (_, slot) => ({
      id: `qa-draft-${index}-${slot}`,
      roleLabel: "Equipe de Louvor",
      requiredQualification: null,
      assigned: false,
    })),
  }));
  return planLouvorDraftRepair(drafts);
}

const decision = assertSeedTarget({ mode, databaseUrl: process.env.DATABASE_URL, env: process.env });
if (!decision.persisted) {
  const plan = sample();
  console.log(JSON.stringify({
    persisted: false,
    place: decision.place,
    sampleEmptyGeneric: plan.emptyGeneric,
    sampleDrafts: plan.writes.length,
    functions: plan.writes[0]?.create.map((slot) => slot.qualification) ?? [],
    assignmentsWritten: 0,
    published: false,
  }, null, 2));
  process.exit(0);
}

const prisma = new PrismaClient();
try {
  const report = await prisma.$transaction(async (tx) => {
    const rosters = await tx.roster.findMany({
      where: { ministry: { slug: { startsWith: "louvor" } } },
      select: {
        id: true, status: true,
        slots: {
          select: {
            id: true, roleLabel: true, requiredQualification: true, sortOrder: true,
            assignments: { where: { status: { in: ["PENDING", "CONFIRMED"] } }, select: { id: true } },
          },
        },
      },
    });
    const plan = planLouvorDraftRepair(rosters.map((roster) => ({
      id: roster.id,
      status: roster.status,
      slots: roster.slots.map((slot) => ({
        id: slot.id,
        roleLabel: slot.roleLabel,
        requiredQualification: slot.requiredQualification,
        assigned: slot.assignments.length > 0,
      })),
    })));
    let removed = 0;
    let created = 0;
    for (const write of plan.writes) {
      if (write.removeIds.length) {
        const deleted = await tx.rosterSlot.deleteMany({
          where: {
            id: { in: write.removeIds },
            rosterId: write.rosterId,
            assignments: { none: { status: { in: ["PENDING", "CONFIRMED"] } } },
          },
        });
        removed += deleted.count;
      }
      const roster = rosters.find((item) => item.id === write.rosterId);
      let sortOrder = roster?.slots.reduce((max, slot) => Math.max(max, slot.sortOrder), -1) ?? -1;
      for (const position of write.create) {
        sortOrder += 1;
        await tx.rosterSlot.create({
          data: {
            rosterId: write.rosterId,
            roleLabel: position.label,
            requiresCouple: false,
            requiredQualification: position.qualification,
            sortOrder,
          },
        });
        created += 1;
      }
    }
    return {
      persisted: true,
      place: decision.place,
      emptyGeneric: plan.emptyGeneric,
      occupiedKept: plan.occupiedKept,
      publishedGeneric: plan.publishedGeneric,
      removed,
      created,
      assignmentsWritten: 0,
      notified: false,
    };
  });
  console.log(JSON.stringify(report, null, 2));
} finally {
  await prisma.$disconnect();
}
