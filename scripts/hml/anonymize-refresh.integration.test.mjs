import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { applyAnonymization } from "./anonymize-refresh.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const enabled = process.env.RUN_ANON_INTEGRATION === "1";
const MARKER = "ZZZSENTINELA";

function adminUrl() {
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = "/idbrf";
  return url;
}

function anonUrl() {
  const url = adminUrl();
  url.pathname = "/idbrf_hml_refresh";
  return url.toString();
}

function psql(statements) {
  const url = adminUrl();
  const args = [
    "--host", url.hostname,
    "--port", url.port || "5432",
    "--username", decodeURIComponent(url.username),
    "--dbname", "idbrf",
    "--set", "ON_ERROR_STOP=1",
  ];
  for (const sql of statements) args.push("--command", sql);
  const result = spawnSync("psql", args, {
    env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error("Não foi possível preparar o banco descartável local.");
  }
}

async function markerCount(prisma) {
  const columns = await prisma.$queryRawUnsafe(`
    SELECT c.table_name AS table, c.column_name AS column, c.data_type AS type
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema AND t.table_name = c.table_name
    WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
      AND c.table_name <> '_prisma_migrations'
  `);
  let found = 0;
  for (const column of columns) {
    let expression;
    if (["text", "character varying", "character"].includes(column.type)) expression = `"${column.column}"`;
    else if (column.type === "json" || column.type === "jsonb" || column.type === "ARRAY") expression = `"${column.column}"::text`;
    else if (column.type === "bytea") expression = `encode("${column.column}", 'escape')`;
    else continue;
    const rows = await prisma.$queryRawUnsafe(
      `SELECT count(*)::int AS n FROM "${column.table}" WHERE ${expression} ILIKE '%${MARKER}%'`,
    );
    found += Number(rows[0]?.n ?? 0);
  }
  return found;
}

async function seed(prisma) {
  const statements = [
    `INSERT INTO organizations (id, name, slug, created_at, updated_at)
     VALUES ('org-sentinel', 'Igreja de Deus', 'riacho', now(), now())`,
    `INSERT INTO churches (id, organization_id, name, slug, created_at, updated_at)
     VALUES ('church-sentinel', 'org-sentinel', 'Riacho Fundo', 'sede', now(), now())`,
    `INSERT INTO persons (
       id, organization_id, home_church_id, display_name, email, phone, address, birth_date,
       is_minor, status, kind, photo_storage_key, created_at, updated_at
     ) VALUES (
       'person-sentinel', 'org-sentinel', 'church-sentinel', '${MARKER} NOME',
       '${MARKER}@pessoal.invalid', '+5561999990000', 'QS 1 ${MARKER}', DATE '1990-12-04',
       false, 'ACTIVE', 'MEMBER', '${MARKER}-FOTO', now(), now()
     )`,
    `INSERT INTO users (id, person_id, email, password_hash, status, mfa_required, authz_version, created_at, updated_at)
     VALUES (
       'user-sentinel', 'person-sentinel', '${MARKER}-user@pessoal.invalid', '${MARKER}-HASH',
       'ACTIVE', true, 1, now(), now()
     )`,
    `INSERT INTO person_photos (person_id, jpeg)
     VALUES ('person-sentinel', convert_to('${MARKER}-JPEG', 'UTF8'))`,
    `INSERT INTO pastoral_cases (
       id, organization_id, church_id, person_id, kind, status, title, summary, created_by_user_id, created_at, updated_at
     ) VALUES (
       'case-sentinel', 'org-sentinel', 'church-sentinel', 'person-sentinel', 'ACOLHIMENTO', 'OPEN',
       '${MARKER} PASTORAL', '${MARKER} cuidado', 'user-sentinel', now(), now()
     )`,
    `INSERT INTO audit_logs (id, actor_user_id, action, resource_type, resource_id, organization_id, metadata, created_at)
     VALUES (
       'audit-sentinel', 'user-sentinel', 'UPDATE', 'Person', 'person-sentinel', 'org-sentinel',
       '{"email":"${MARKER}@pessoal.invalid","cpf":"${MARKER}-CPF"}'::jsonb, now()
     )`,
    `INSERT INTO auth_sessions (
       id, user_id, family_id, status, authz_version, policy_version, refresh_token_hash,
       issued_at, expires_at, created_at, updated_at
     ) VALUES (
       'session-sentinel', 'user-sentinel', '${MARKER}-FAMILY', 'ACTIVE', 1, 1, '${MARKER}-SESSION',
       now(), now() + interval '1 day', now(), now()
     )`,
    `INSERT INTO user_mfa_factors (id, user_id, factor_type, status, secret_ciphertext, created_at, updated_at)
     VALUES ('factor-sentinel', 'user-sentinel', 'TOTP', 'ENABLED', '${MARKER}-TOTP', now(), now())`,
    `INSERT INTO communication_outbox (
       id, organization_id, church_id, channel, status, to_address, body_rendered, payload, created_at, updated_at
     ) VALUES (
       'outbox-sentinel', 'org-sentinel', 'church-sentinel', 'EMAIL', 'PENDING',
       '${MARKER}@pessoal.invalid', '${MARKER} corpo', '{"pix":"${MARKER}-PIX"}'::jsonb, now(), now()
     )`,
    `INSERT INTO ledger_entries (
       id, organization_id, church_id, entry_date, description, status, amount_cents, created_by_user_id, created_at, updated_at
     ) VALUES (
       'entry-sentinel', 'org-sentinel', 'church-sentinel', DATE '2026-12-01', '${MARKER} lancamento',
       'DRAFT', 355800, 'user-sentinel', now(), now()
     )`,
  ];
  for (const statement of statements) await prisma.$executeRawUnsafe(statement);
}

test("anonimização efetiva, segunda execução e falha sem alteração", { skip: !enabled }, async () => {
  psql([
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'idbrf_hml_refresh' AND pid <> pg_backend_pid()",
    "DROP DATABASE IF EXISTS idbrf_hml_refresh",
    "CREATE DATABASE idbrf_hml_refresh",
  ]);
  const url = anonUrl();
  const migrated = spawnSync("npx", ["prisma", "migrate", "deploy", "--schema", "packages/db/prisma/schema.prisma"], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url },
    encoding: "utf8",
  });
  assert.equal(migrated.status, 0, "migrate deploy no banco descartável");
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  const dumpDir = mkdtempSync(join(tmpdir(), "idbrf-anon-"));
  const dumpPath = join(dumpDir, "sanitized.sql");
  try {
    await seed(prisma);
    await prisma.$executeRawUnsafe("ALTER TABLE persons ADD COLUMN extra_note text");
    await assert.rejects(() => applyAnonymization(url, { dumpPath }), /Inventário|sem política/i);
    const still = await prisma.$queryRawUnsafe("SELECT display_name, birth_date::text AS birth FROM persons");
    assert.equal(still[0].display_name, `${MARKER} NOME`);
    assert.equal(String(still[0].birth).startsWith("1990-12-04"), true);
    await prisma.$executeRawUnsafe("ALTER TABLE persons DROP COLUMN extra_note");

    const first = await applyAnonymization(url, { dumpPath });
    assert.equal(first.ok, true);
    assert.equal(first.dump, "written");
    assert.equal(await markerCount(prisma), 0);
    const people = await prisma.$queryRawUnsafe(`
      SELECT p.id, p.display_name, p.email, p.birth_date::text AS birth, p.is_minor, u.mfa_required, u.password_hash,
             c.person_id, e.amount_cents, e.description
      FROM persons p
      JOIN users u ON u.person_id = p.id
      JOIN pastoral_cases c ON c.person_id = p.id
      JOIN ledger_entries e ON e.created_by_user_id = u.id
    `);
    assert.equal(people.length, 1);
    assert.equal(people[0].id === "person-sentinel", false);
    assert.equal(people[0].display_name.includes(MARKER), false);
    assert.match(people[0].email, /^hml-.+@example\.test$/);
    assert.equal(people[0].birth.startsWith("1990-01-01"), true);
    assert.equal(people[0].is_minor, false);
    assert.equal(people[0].mfa_required, true);
    assert.equal(String(people[0].password_hash).includes(MARKER), false);
    assert.equal(people[0].amount_cents, 355800);
    assert.equal(String(people[0].description).includes(MARKER), false);
    const emptied = await prisma.$queryRawUnsafe(`
      SELECT
        (SELECT count(*)::int FROM auth_sessions) AS sessions,
        (SELECT count(*)::int FROM user_mfa_factors) AS factors,
        (SELECT count(*)::int FROM communication_outbox) AS outbox,
        (SELECT count(*)::int FROM persons) AS persons
    `);
    assert.equal(emptied[0].sessions, 0);
    assert.equal(emptied[0].factors, 0);
    assert.equal(emptied[0].outbox, 0);
    assert.equal(emptied[0].persons, 1);
    const dump = readFileSync(dumpPath, "utf8");
    assert.equal(dump.includes(MARKER), false);
    assert.equal(dump.includes("person-sentinel"), false);

    const second = await applyAnonymization(url, { dumpPath });
    assert.equal(second.ok, true);
    assert.equal(await markerCount(prisma), 0);
    const again = await prisma.$queryRawUnsafe(`
      SELECT
        (SELECT count(*)::int FROM persons) AS persons,
        (SELECT count(*)::int FROM pastoral_cases p JOIN persons s ON s.id = p.person_id) AS linked,
        (SELECT amount_cents FROM ledger_entries) AS amount,
        (SELECT mfa_required FROM users) AS mfa
    `);
    assert.equal(again[0].persons, 1);
    assert.equal(again[0].linked, 1);
    assert.equal(again[0].amount, 355800);
    assert.equal(again[0].mfa, true);
    assert.equal(readFileSync(dumpPath, "utf8").includes(MARKER), false);
  } finally {
    await prisma.$disconnect();
    rmSync(dumpDir, { recursive: true, force: true });
  }
});
