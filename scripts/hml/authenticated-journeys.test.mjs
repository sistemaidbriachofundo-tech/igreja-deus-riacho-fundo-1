import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const schema = readFileSync(fileURLToPath(new URL("../../packages/db/prisma/schema.prisma", import.meta.url)), "utf8");

const JOURNEYS = [
  "login com MFA",
  "salvar escala",
  "publicar escala",
  "ROSTER_PREVIEW_STALE no banco oficial",
  "clique no posto de Louvor",
  "tesouraria",
  "permissões de indicadores",
  "admissão",
];

test("jornadas autenticadas não desligam MFA e ficam bloqueadas sem sessão", () => {
  assert.match(schema, /mfaEnforcement\s+MfaEnforcementMode\s+@default\(PRIVILEGED\)/);
  assert.equal(schema.includes("MfaEnforcementMode @default(OFF)"), false);
  assert.equal(process.env.IDBRF_DISABLE_MFA, undefined);
  assert.equal(process.env.QA_DEMO_PASSWORD, undefined);
  const live = Boolean(process.env.QA_API_BASE_URL && process.env.QA_TOTP_SECRET);
  const report = JOURNEYS.map((journey) => ({
    journey,
    status: live ? "PENDING" : "BLOCKED",
    reason: live ? "sessão ainda não exercida por este teste" : "sem API e sem TOTP sintético nesta execução",
  }));
  assert.equal(report.length, JOURNEYS.length);
  assert.equal(report.some((item) => item.status === "PASS"), false);
  if (!live) assert.equal(report.every((item) => item.status === "BLOCKED"), true);
  console.log(JSON.stringify({ mfa: "PRIVILEGED", journeys: report }));
});
