import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { findEndpoints, parseControllers, rolesFromExpr } from "../src/papel.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

test("resolve espalhamento de papéis e literais", () => {
  const constants = { LEAD_ROLES: { roles: ["PASTOR", "SECRETARIA"] } };
  const parsed = rolesFromExpr("...LEAD_ROLES, ROLE_CODES.MEMBRO, \"CONVIDADO\"", constants);
  assert.deepEqual(parsed.roles, ["CONVIDADO", "MEMBRO", "PASTOR", "SECRETARIA"]);
  assert.deepEqual(parsed.unresolved, []);
});

test("não trata espalhamento desconhecido como autorização", () => {
  const parsed = rolesFromExpr("...NAO_EXISTE", {});
  assert.deepEqual(parsed.roles, []);
  assert.deepEqual(parsed.unresolved, ["NAO_EXISTE"]);
});

test("método substitui o papel da classe e herda quando não declara", () => {
  const source = `
    const LEAD_ROLES = [ROLE_CODES.SECRETARIA, ROLE_CODES.LIDER_MINISTERIO] as const;
    @Controller("ledger")
    @Roles(ROLE_CODES.TESOURARIA)
    export class FinanceController {
      @Get("accounts")
      list() {}

      @Roles(ROLE_CODES.TESOURARIA, ROLE_CODES.PLATFORM_ADMIN)
      @Post("imports/ofx")
      upload() {}

      @Roles(...LEAD_ROLES)
      @Post("month/:month")
      month() {}
    }
  `;
  const endpoints = parseControllers(source, "finance.controller.ts");
  assert.deepEqual(findEndpoints(endpoints, "GET", "/ledger/accounts")[0].roles, ["TESOURARIA"]);
  assert.equal(findEndpoints(endpoints, "GET", "/ledger/accounts")[0].inherited, true);
  assert.deepEqual(findEndpoints(endpoints, "POST", "/ledger/imports/ofx")[0].roles, ["PLATFORM_ADMIN", "TESOURARIA"]);
  assert.deepEqual(findEndpoints(endpoints, "POST", "/ledger/month/:month")[0].roles, ["LIDER_MINISTERIO", "SECRETARIA"]);
});

test("lê o OFX real sem promover pastor ou membro", () => {
  const source = fs.readFileSync(path.join(repoRoot, "apps/api/src/finance/finance.controller.ts"), "utf8");
  const endpoints = parseControllers(source, "apps/api/src/finance/finance.controller.ts");
  const ofx = findEndpoints(endpoints, "POST", "/ledger/imports/ofx")[0];
  assert.ok(ofx, "endpoint OFX");
  assert.deepEqual(ofx.roles, ["PLATFORM_ADMIN", "TESOURARIA"]);
  assert.equal(ofx.unresolved.length, 0);
  const approve = findEndpoints(endpoints, "POST", "/ledger/entries/:entryId/approve")[0];
  assert.ok(approve.roles.includes("PASTOR"));
  assert.equal(approve.roles.includes("MEMBRO"), false);
});
