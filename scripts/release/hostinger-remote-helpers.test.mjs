import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const backupHelper = join(root, "deploy/prod/remote/idbrf-pg-backup-verify.sh");
const migrateHelper = join(root, "deploy/prod/remote/idbrf-migrate-apply.sh");
const sha = "34f9be837724b4b11f1a302c702f151a441e6b24";

function writeBin(dir, name, body) {
  writeFileSync(join(dir, name), `#!/usr/bin/env node\n${body}`, { mode: 0o755 });
}

function run(script, args, env) {
  return spawnSync("bash", [script, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

test("helper de backup restaura em banco isolado e não vaza a senha", () => {
  const dir = mkdtempSync(join(tmpdir(), "idbrf-pg-"));
  try {
    const bin = join(dir, "bin");
    const dumpDir = join(dir, "dumps");
    mkdirSync(bin, { recursive: true });
    const log = join(dir, "tools.log");
    writeFileSync(join(dir, "db.env"), "PRODUCTION_DATABASE_URL=postgresql://idbrf:SENTINEL_DB_PASSWORD@127.0.0.1:5432/idbrf_prod\n");
    const common = `
const { appendFileSync, writeFileSync } = require("node:fs");
const args = process.argv.slice(2);
const note = (line) => appendFileSync(process.env.SIM_LOG, line + "\\n");
`;
    writeBin(bin, "pg_dump", `${common}
note("pg_dump db=" + (process.env.PGDATABASE || "") + " argv=" + args.join(" "));
if (!process.env.PGPASSWORD) process.exit(4);
writeFileSync(args[args.indexOf("--file") + 1], "PGDMP-TEST");
`);
    writeBin(bin, "pg_restore", `${common}
const db = args[args.indexOf("--dbname") + 1];
note("pg_restore db=" + db);
if (db === "idbrf_prod") process.exit(3);
`);
    writeBin(bin, "psql", `${common}
const sql = args.includes("-c") ? args[args.indexOf("-c") + 1] : "";
const db = args.includes("-d") ? args[args.indexOf("-d") + 1] : "";
note("psql db=" + db + " sql=" + sql);
if (sql.includes("SELECT count")) process.stdout.write((process.env.SIM_TABLES || "3") + "\\n");
`);
    const receipt = join(dir, "receipt.json");
    const result = run(backupHelper, [
      "--source-sha", sha,
      "--stamp", "2026-12-11T21-00-00Z",
      "--receipt", receipt,
    ], {
      PATH: `${bin}:${process.env.PATH}`,
      IDBRF_DB_ENV_FILE: join(dir, "db.env"),
      IDBRF_BACKUP_DIR: dumpDir,
      SIM_LOG: log,
      SIM_TABLES: "3",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(`${result.stdout}${result.stderr}`.includes("SENTINEL_DB_PASSWORD"), false);
    const body = JSON.parse(readFileSync(receipt, "utf8"));
    assert.equal(body.sourceSha, sha);
    assert.equal(body.stamp, "2026-12-11T21-00-00Z");
    assert.equal(body.window, body.stamp);
    assert.equal(body.isolatedRestoreOk, true);
    assert.equal(body.restoredOntoProduction, false);
    assert.equal(body.isolatedDb.startsWith("idbrf_cd_restore_"), true);
    assert.equal(body.dumpSha256, createHash("sha256").update("PGDMP-TEST").digest("hex"));
    const trace = readFileSync(log, "utf8");
    assert.match(trace, /pg_dump db=idbrf_prod/);
    assert.match(trace, /pg_restore db=idbrf_cd_restore_/);
    assert.equal(trace.includes("pg_restore db=idbrf_prod"), false);
    assert.equal(trace.includes("SENTINEL_DB_PASSWORD"), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("helper de backup falha se o restore isolado não tem tabelas e não grava recibo", () => {
  const dir = mkdtempSync(join(tmpdir(), "idbrf-pg-empty-"));
  try {
    const bin = join(dir, "bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(dir, "db.env"), "PRODUCTION_DATABASE_URL=postgresql://idbrf:SENTINEL_DB_PASSWORD@127.0.0.1:5432/idbrf_prod\n");
    writeBin(bin, "pg_dump", `const { writeFileSync } = require("node:fs");
const args = process.argv.slice(2);
writeFileSync(args[args.indexOf("--file") + 1], "PGDMP-TEST");
`);
    writeBin(bin, "pg_restore", "process.exit(0);\n");
    writeBin(bin, "psql", `const args = process.argv.slice(2);
const sql = args.includes("-c") ? args[args.indexOf("-c") + 1] : "";
if (sql.includes("SELECT count")) process.stdout.write("0\\n");
`);
    const receipt = join(dir, "receipt.json");
    const result = run(backupHelper, [
      "--source-sha", sha,
      "--stamp", "stamp-1",
      "--receipt", receipt,
    ], {
      PATH: `${bin}:${process.env.PATH}`,
      IDBRF_DB_ENV_FILE: join(dir, "db.env"),
      IDBRF_BACKUP_DIR: join(dir, "dumps"),
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /sem tabelas/);
    assert.throws(() => readFileSync(receipt, "utf8"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("helper de migrate recusa SQL aditivo com hash divergente antes do psql", () => {
  const dir = mkdtempSync(join(tmpdir(), "idbrf-mig-"));
  try {
    const bundle = join(dir, "bundle");
    const bin = join(dir, "bin");
    mkdirSync(join(bundle, "prisma"), { recursive: true });
    mkdirSync(join(bundle, "additive"), { recursive: true });
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(dir, "db.env"), "PRODUCTION_DATABASE_URL=postgresql://idbrf:SENTINEL_DB_PASSWORD@127.0.0.1/idbrf_prod\n");
    writeFileSync(join(bundle, "schema.prisma"), "model Person { id Int @id }\n");
    writeFileSync(join(bundle, "prisma/migration_lock.toml"), 'provider = "postgresql"\n');
    writeFileSync(join(bundle, "apply.sql"), "-- idbrf-apply\nSELECT 1;\n");
    writeFileSync(join(bundle, "additive/prod-demo.sql"), "SELECT 1;\n");
    const fileSha = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
    const manifest = {
      sourceSha: sha,
      migrationsRequired: true,
      applySqlSha256: fileSha(join(bundle, "apply.sql")),
      schemaSha256: fileSha(join(bundle, "schema.prisma")),
      prisma: {
        files: [{ path: "migration_lock.toml", sha256: fileSha(join(bundle, "prisma/migration_lock.toml")) }],
      },
      additive: [{ name: "prod-demo.sql", sha256: "a".repeat(64) }],
    };
    writeFileSync(join(bundle, "manifest.json"), `${JSON.stringify(manifest)}\n`);
    const manifestSha = fileSha(join(bundle, "manifest.json"));
    const npxLog = join(dir, "npx.log");
    const psqlLog = join(dir, "psql.log");
    writeBin(bin, "npx", `const { appendFileSync } = require("node:fs");
appendFileSync(process.env.SIM_NPX_LOG, process.argv.slice(2).join(" ") + "\\n");
`);
    writeBin(bin, "psql", `const { appendFileSync } = require("node:fs");
appendFileSync(process.env.SIM_PSQL_LOG, process.argv.slice(2).join(" ") + "\\n");
`);
    const result = run(migrateHelper, [
      "--bundle-dir", bundle,
      "--source-sha", sha,
      "--manifest-sha", manifestSha,
    ], {
      PATH: `${bin}:${process.env.PATH}`,
      IDBRF_DB_ENV_FILE: join(dir, "db.env"),
      SIM_NPX_LOG: npxLog,
      SIM_PSQL_LOG: psqlLog,
    });
    assert.notEqual(result.status, 0);
    assert.throws(() => readFileSync(npxLog, "utf8"));
    assert.throws(() => readFileSync(psqlLog, "utf8"));
    assert.equal(`${result.stdout}${result.stderr}`.includes("SENTINEL_DB_PASSWORD"), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
