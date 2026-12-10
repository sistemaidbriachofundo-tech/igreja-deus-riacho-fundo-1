import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { assertInventory, buildPolicy } from "./anonymize-policy.mjs";
import { assertIsolatedTarget } from "./anonymize-refresh.mjs";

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

test("toda coluna do schema tem ação e coluna nova é recusada", () => {
  const policy = buildPolicy();
  const byKey = new Map(policy.columns.map((column) => [`${column.table}.${column.column}`, column]));
  assert.equal(byKey.get("persons.display_name").action, "text");
  assert.equal(byKey.get("persons.email").action, "email");
  assert.equal(byKey.get("persons.id").action, "remap_pk");
  assert.equal(byKey.get("pastoral_cases.summary").action, "text");
  assert.equal(byKey.get("audit_logs.metadata").action, "json");
  assert.equal(byKey.get("person_photos.jpeg").action, "bytes");
  assert.equal(byKey.get("users.password_hash").action, "secret");
  assert.equal(byKey.get("users.mfa_required").action, "keep");
  assert.equal(byKey.get("security_policies.mfa_enforcement").action, "keep");
  assert.equal(byKey.get("auth_sessions.refresh_token_hash").action, "drop");
  assert.equal(byKey.get("communication_outbox.to_address").action, "drop");
  assert.equal(byKey.get("church_receiving_accounts.pix_key").action, "secret");
  assert.equal(policy.dropTables.includes("user_mfa_factors"), true);
  assert.equal(policy.dropTables.includes("oidc_provider_configs"), true);
  const inventory = policy.columns.map((column) => ({ table: column.table, column: column.column }));
  assert.doesNotThrow(() => assertInventory(policy, inventory));
  assert.throws(() => assertInventory(policy, [...inventory, { table: "persons", column: "extra_note" }]), /Inventário/);
  assert.throws(() => assertInventory(policy, inventory.filter((column) => column.column !== "display_name")), /Inventário/);
});

test("APPLY sem exportação ou sem banco não termina com sucesso", () => {
  const base = {
    ...process.env,
    DATABASE_URL: "postgresql://u:segredo-nao-logar@127.0.0.1:9/idbrf_hml_refresh?connect_timeout=1",
    APPLY: "1",
    ANONYMIZE_READY: "1",
  };
  delete base.SANITIZED_DUMP_PATH;
  let missingDump = false;
  try {
    execFileSync(process.execPath, [script], { env: base, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    missingDump = true;
    assert.equal(error.status, 6);
    assert.equal(String(error.stderr).includes("segredo"), false);
    assert.match(String(error.stderr), /SANITIZED_DUMP_PATH/);
  }
  assert.equal(missingDump, true);

  let refused = false;
  try {
    execFileSync(process.execPath, [script], {
      env: { ...base, SANITIZED_DUMP_PATH: "/tmp/idbrf-anon-nao-usar.sql", DATABASE_URL: "postgresql://u:segredo-nao-logar@db.neon.tech/prod", APPLY: "1" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    refused = true;
    assert.equal(error.status, 2);
    assert.equal(String(error.stderr).includes("segredo"), false);
  }
  assert.equal(refused, true);
});

test("sem APPLY não conecta e não ecoa a senha", () => {
  const stdout = execFileSync(process.execPath, [script], {
    env: { ...process.env, DATABASE_URL: "postgresql://u:segredo-nao-logar@127.0.0.1/idbrf_hml_refresh", APPLY: "" },
    encoding: "utf8",
  });
  assert.equal(stdout.includes("segredo"), false);
  assert.match(stdout, /"apply":false/);
  assert.match(stdout, /"columns":\d+/);
});
