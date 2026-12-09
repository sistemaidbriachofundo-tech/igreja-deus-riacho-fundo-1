import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  anonymizePlan,
  assertIsolatedTarget,
  columnIsSensitive,
  scrubValue,
  syntheticFor,
} from "./anonymize-refresh.mjs";

const script = fileURLToPath(new URL("./anonymize-refresh.mjs", import.meta.url));

test("recusa produção, Neon e banco sem marca de isolamento", () => {
  assert.throws(() => assertIsolatedTarget("postgresql://u:segredo-nao-logar@db.neon.tech/idriacho1_hml"), /recusado/);
  assert.throws(() => assertIsolatedTarget("postgresql://u:segredo-nao-logar@203.0.113.10/idbrf"), /local/);
  assert.throws(() => assertIsolatedTarget("postgresql://u:segredo-nao-logar@127.0.0.1/idbrf"), /nome/);
  assert.deepEqual(assertIsolatedTarget("postgresql://u:segredo-nao-logar@127.0.0.1/idbrf_hml_refresh"), {
    host: "127.0.0.1",
    name: "idbrf_hml_refresh",
  });
});

test("anonimiza nomes, contatos, JSON, endereço e identificador financeiro sem devolver o original", () => {
  const email = syntheticFor("persons", "email", "pessoa-1");
  assert.match(email, /@example\.test$/);
  assert.equal(email.includes("maria"), false);
  const scrubbed = scrubValue({
    displayName: "Maria Real",
    email: "maria.real@igreja.org",
    phone: "+55 61 99999-0000",
    notes: "CPF 123.456.789-09 mora na QS 1",
    nested: { guardian: "João Real", latitude: -15.8 },
  });
  assert.equal(JSON.stringify(scrubbed).includes("Maria"), false);
  assert.equal(JSON.stringify(scrubbed).includes("igreja.org"), false);
  assert.equal(JSON.stringify(scrubbed).includes("123.456"), false);
  assert.equal(JSON.stringify(scrubbed).includes("João"), false);
  const plan = anonymizePlan([
    { table: "persons", column: "display_name", dataType: "text" },
    { table: "persons", column: "id", dataType: "text" },
    { table: "audit_logs", column: "metadata", dataType: "jsonb" },
    { table: "auth_sessions", column: "token_hash", dataType: "text" },
  ]);
  assert.equal(columnIsSensitive("persons", "id"), false);
  assert.equal(plan.updates.some(item => item.column === "display_name"), true);
  assert.equal(plan.updates.some(item => item.column === "metadata"), true);
  assert.equal(plan.drop.includes("auth_sessions"), true);
  assert.equal(plan.drop.includes("mfa_challenges"), true);
  assert.equal(plan.drop.includes("communication_outbox"), true);
});

test("sem APPLY não conecta e não ecoa a senha", () => {
  const stdout = execFileSync(process.execPath, [script], {
    env: { ...process.env, DATABASE_URL: "postgresql://u:segredo-nao-logar@127.0.0.1/idbrf_hml_refresh", APPLY: "" },
    encoding: "utf8",
  });
  assert.equal(stdout.includes("segredo"), false);
  assert.match(stdout, /apply":false/);
  let failed = false;
  try {
    execFileSync(process.execPath, [script], {
      env: { ...process.env, DATABASE_URL: "postgresql://u:segredo-nao-logar@db.neon.tech/prod", APPLY: "1" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    failed = true;
    assert.equal(String(error.stderr).includes("segredo"), false);
    assert.equal(error.status, 2);
  }
  assert.equal(failed, true);
});
