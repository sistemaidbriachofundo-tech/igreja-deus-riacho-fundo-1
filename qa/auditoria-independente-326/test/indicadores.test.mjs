import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { pendingCountIsScoped } from "../src/casos.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

test("este SHA recorta a pendência de escala ao ministério do líder", () => {
  const source = fs.readFileSync(path.join(repoRoot, "apps/api/src/indicators/indicators.service.ts"), "utf8");
  assert.equal(pendingCountIsScoped(source), true);
});

test("reconhece o recorte quando o filtro da escala chama o helper do líder", () => {
  const source = `
    const rosterWhere = {
      organizationId,
      ...(await this.leaderRosterMinistry(actor, organizationId, churchId)),
    };
    this.prisma.rosterAssignment.count({
      where: { status: "PENDING", slot: { roster: rosterWhere } },
    });
    private async leaderRosterMinistry() {
      if (grant.roleCode === ROLE_CODES.LIDER_MINISTERIO) return { ministryId: { in: ids } };
    }
  `;
  assert.equal(pendingCountIsScoped(source), true);
});
