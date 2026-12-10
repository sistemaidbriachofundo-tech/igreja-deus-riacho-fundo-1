/**
 * Anonimiza um Postgres local já restaurado e gera uma exportação lógica nova.
 * Produção não é conectada aqui. O dump cru não entra no repositório.
 *
 *   APPLY=1 SANITIZED_DUMP_PATH=/tmp/hml.sql DATABASE_URL=postgresql://...@127.0.0.1/idbrf_hml_refresh \
 *     node scripts/hml/anonymize-refresh.mjs
 */
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { assertInventory, buildPolicy } from "./anonymize-policy.mjs";

const IDENT = /^[a-z_][a-z0-9_]*$/;
const EXPR = {
  email: `'hml-' || gen_random_uuid()::text || '@example.test'`,
  phone: `'+550000' || lpad((floor(random() * 1000000))::int::text, 6, '0')`,
  text: `'Registro ' || left(gen_random_uuid()::text, 8)`,
  secret: `'revogado-' || gen_random_uuid()::text`,
  code: `'hml-' || left(gen_random_uuid()::text, 12)`,
  url: `'https://example.invalid/hml/' || gen_random_uuid()::text`,
  date: `DATE '1990-01-01'`,
  json: `'{"synthetic":true}'::jsonb`,
  bytes: `decode('ffd8ffe000104a46494600010100000100010000ffd9','hex')`,
};

export function assertIsolatedTarget(raw) {
  let url;
  try {
    url = new URL(raw ?? "");
  } catch {
    throw Object.assign(new Error("DATABASE_URL ausente ou inválida."), { code: "TARGET" });
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const name = url.pathname.replace(/^\//, "");
  if (/neon|vercel|hostinger|amazonaws|supabase|render\.com|prod/i.test(`${host} ${name}`)) {
    throw Object.assign(new Error("Alvo recusado: o nome parece produção ou um banco gerenciado."), { code: "TARGET" });
  }
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw Object.assign(new Error("O alvo precisa ser um Postgres local, sem endpoint público."), { code: "TARGET" });
  }
  if (!/hml|isolated|refresh|anon/.test(name)) {
    throw Object.assign(new Error("O banco local precisa ter hml, isolated, refresh ou anon no nome."), { code: "TARGET" });
  }
  return { host, name };
}

function ident(value) {
  if (!IDENT.test(value)) throw new Error("Identificador recusado.");
  return `"${value}"`;
}

function literal(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function assignment(column) {
  if (column.table === "persons" && column.column === "birth_date") {
    return `birth_date = CASE WHEN birth_date IS NULL THEN NULL WHEN is_minor THEN DATE '2015-06-15' ELSE DATE '1990-01-01' END`;
  }
  const expr = EXPR[column.action];
  if (!expr) return null;
  if (column.nullable) {
    return `${ident(column.column)} = CASE WHEN ${ident(column.column)} IS NULL THEN NULL ELSE ${expr} END`;
  }
  return `${ident(column.column)} = ${expr}`;
}

async function deleteSecretTables(tx, tables, links) {
  const pending = new Set(tables);
  const edges = links.filter((link) => pending.has(link.child) && pending.has(link.parent) && link.child !== link.parent);
  while (pending.size) {
    const ready = [...pending].find((table) => !edges.some((link) => link.parent === table && pending.has(link.child)));
    if (!ready) throw Object.assign(new Error("Ciclo ao apagar sessões, tokens ou filas."), { code: "APPLY" });
    await tx.$executeRawUnsafe(`DELETE FROM ${ident(ready)}`);
    pending.delete(ready);
  }
}

async function loadSurrogateIds(tx, columns) {
  await tx.$executeRawUnsafe("CREATE TEMP TABLE id_map (old_id text PRIMARY KEY, new_id text NOT NULL UNIQUE) ON COMMIT DROP");
  let remapped = 0;
  for (const column of columns) {
    const rows = await tx.$queryRawUnsafe(`SELECT ${ident(column.column)} AS id FROM ${ident(column.table)}`);
    for (let index = 0; index < rows.length; index += 200) {
      const chunk = rows.slice(index, index + 200);
      const values = chunk.map((row) => {
        let next = randomUUID();
        if (next === row.id) next = randomUUID();
        return `(${literal(row.id)},${literal(next)})`;
      }).join(",");
      await tx.$executeRawUnsafe(`INSERT INTO id_map (old_id, new_id) VALUES ${values}`);
      remapped += chunk.length;
    }
  }
  return remapped;
}

async function userTriggers(tx) {
  return tx.$queryRawUnsafe(`
    SELECT c.relname AS child, t.tgname AS name
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND NOT t.tgisinternal
  `);
}

async function setUserTriggers(tx, enabled) {
  const triggers = await userTriggers(tx);
  const verb = enabled ? "ENABLE" : "DISABLE";
  for (const trigger of triggers) {
    if (!IDENT.test(trigger.child) || !IDENT.test(trigger.name)) {
      throw Object.assign(new Error("Gatilho com nome inesperado."), { code: "APPLY" });
    }
    await tx.$executeRawUnsafe(`ALTER TABLE ${ident(trigger.child)} ${verb} TRIGGER ${ident(trigger.name)}`);
  }
  return triggers.length;
}

async function deferForeignKeys(tx) {
  const constraints = await tx.$queryRawUnsafe(`
    SELECT c.relname AS child, con.conname AS name
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE con.contype = 'f' AND n.nspname = 'public'
  `);
  for (const constraint of constraints) {
    if (!IDENT.test(constraint.child) || !IDENT.test(constraint.name)) {
      throw Object.assign(new Error("Restrição com nome inesperado."), { code: "APPLY" });
    }
    await tx.$executeRawUnsafe(`ALTER TABLE ${ident(constraint.child)} ALTER CONSTRAINT ${ident(constraint.name)} DEFERRABLE`);
  }
  await tx.$executeRawUnsafe("SET CONSTRAINTS ALL DEFERRED");
}

async function remapColumn(tx, column) {
  await tx.$executeRawUnsafe(`
    UPDATE ${ident(column.table)} AS src
    SET ${ident(column.column)} = map.new_id
    FROM id_map AS map
    WHERE src.${ident(column.column)} = map.old_id
  `);
  if (column.action === "remap_loose") {
    await tx.$executeRawUnsafe(`
      UPDATE ${ident(column.table)}
      SET ${ident(column.column)} = gen_random_uuid()::text
      WHERE ${ident(column.column)} IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM id_map AS map WHERE map.new_id = ${ident(column.column)})
    `);
  }
}

async function orphanCount(tx, column, parentKey) {
  const rows = await tx.$queryRawUnsafe(`
    SELECT count(*)::int AS n
    FROM ${ident(column.table)} AS src
    WHERE src.${ident(column.column)} IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM ${ident(column.target)} AS parent
        WHERE parent.${ident(parentKey)} = src.${ident(column.column)}
      )
  `);
  return Number(rows[0]?.n ?? 0);
}

async function tableCount(tx, table) {
  const rows = await tx.$queryRawUnsafe(`SELECT count(*)::int AS n FROM ${ident(table)}`);
  return Number(rows[0]?.n ?? 0);
}

export async function runAnonymization(tx, policy = buildPolicy()) {
  const inventory = await tx.$queryRawUnsafe(`
    SELECT c.table_name AS table, c.column_name AS column
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema AND t.table_name = c.table_name
    WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
  `);
  assertInventory(policy, inventory);
  await deferForeignKeys(tx);
  const pausedTriggers = await setUserTriggers(tx, false);
  const links = await tx.$queryRawUnsafe(`
    SELECT src.relname AS child, dst.relname AS parent
    FROM pg_constraint con
    JOIN pg_class src ON src.oid = con.conrelid
    JOIN pg_class dst ON dst.oid = con.confrelid
    JOIN pg_namespace n ON n.oid = src.relnamespace
    WHERE con.contype = 'f' AND n.nspname = 'public'
  `);
  await deleteSecretTables(tx, policy.dropTables, links);
  const kept = [...new Set(policy.columns.filter((column) => column.action !== "drop").map((column) => column.table))];
  const before = new Map();
  for (const table of kept) before.set(table, await tableCount(tx, table));
  const surrogate = policy.columns.filter((column) => column.action === "remap_pk");
  const parentKey = new Map(surrogate.map((column) => [column.table, column.column]));
  const remapped = await loadSurrogateIds(tx, surrogate);
  for (const column of policy.columns.filter((item) => item.action === "remap_pk")) await remapColumn(tx, column);
  for (const column of policy.columns.filter((item) => item.action === "remap" || item.action === "remap_loose")) {
    await remapColumn(tx, column);
  }
  for (const column of policy.columns.filter((item) => item.action === "remap_array")) {
    await tx.$executeRawUnsafe(`
      UPDATE ${ident(column.table)} AS src
      SET ${ident(column.column)} = ARRAY(
        SELECT COALESCE(map.new_id, gen_random_uuid()::text)
        FROM unnest(src.${ident(column.column)}) AS old(id)
        LEFT JOIN id_map AS map ON map.old_id = old.id
      )
    `);
  }
  for (const column of policy.columns.filter((item) => item.action === "clear_array")) {
    await tx.$executeRawUnsafe(`UPDATE ${ident(column.table)} SET ${ident(column.column)} = '{}'::text[]`);
  }
  const grouped = new Map();
  for (const column of policy.columns) {
    const set = assignment(column);
    if (!set) continue;
    if (!grouped.has(column.table)) grouped.set(column.table, []);
    grouped.get(column.table).push(set);
  }
  for (const [table, sets] of grouped) {
    await tx.$executeRawUnsafe(`UPDATE ${ident(table)} SET ${sets.join(", ")}`);
  }
  await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE");
  await setUserTriggers(tx, true);
  if (pausedTriggers < 1) {
    throw Object.assign(new Error("O gatilho append-only de auditoria não foi encontrado."), { code: "APPLY" });
  }
  for (const table of kept) {
    if (before.get(table) !== await tableCount(tx, table)) {
      throw Object.assign(new Error(`Contagem mudou em ${table}. A transação será desfeita.`), { code: "INVARIANT" });
    }
  }
  for (const column of policy.columns.filter((item) => item.action === "remap")) {
    const key = parentKey.get(column.target);
    if (!key) throw Object.assign(new Error(`FK sem chave em ${column.table}.${column.column}.`), { code: "POLICY_GAP" });
    const orphans = await orphanCount(tx, column, key);
    if (orphans > 0) {
      throw Object.assign(new Error(`FK órfã em ${column.table}.${column.column}: ${orphans}.`), { code: "INVARIANT" });
    }
  }
  return {
    ok: true,
    columns: policy.columns.length,
    droppedTables: policy.dropTables.length,
    remapped,
    keptTables: kept.length,
  };
}

export function writeSanitizedDump(databaseUrl, dest) {
  const url = new URL(databaseUrl);
  const dbName = decodeURIComponent(url.pathname.replace(/^\//, "").split("?")[0]);
  const result = spawnSync("pg_dump", [
    "--host", url.hostname,
    "--port", url.port || "5432",
    "--username", decodeURIComponent(url.username),
    "--dbname", dbName,
    "--format=plain",
    "--no-comments",
    "--no-owner",
    "--no-privileges",
    "--file", dest,
  ], {
    env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
    encoding: "utf8",
  });
  if (result.error || result.status !== 0) {
    throw Object.assign(new Error("pg_dump da exportação sanitizada falhou."), { code: "DUMP" });
  }
}

export async function applyAnonymization(databaseUrl, options = {}) {
  assertIsolatedTarget(databaseUrl);
  if (!options.dumpPath) {
    throw Object.assign(new Error("SANITIZED_DUMP_PATH é obrigatório. Sem ele o APPLY não conclui."), { code: "DUMP_REQUIRED" });
  }
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    const report = await prisma.$transaction((tx) => runAnonymization(tx, options.policy), {
      timeout: 600_000,
      maxWait: 20_000,
    });
    writeSanitizedDump(databaseUrl, options.dumpPath);
    return { ...report, dump: "written" };
  } finally {
    await prisma.$disconnect();
  }
}

function safeMessage(error) {
  return String(error?.message || "Falha na anonimização.")
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "[url]")
    .replace(/password[=:]\S+/gi, "password=[omitido]");
}

function exitCode(error) {
  if (error?.code === "TARGET") return 2;
  if (error?.code === "POLICY_GAP") return 4;
  if (error?.code === "DUMP_REQUIRED" || error?.code === "DUMP") return 6;
  if (error?.code === "INVARIANT") return 5;
  return 3;
}

async function main() {
  let target;
  try {
    target = assertIsolatedTarget(process.env.DATABASE_URL);
  } catch (error) {
    console.error(safeMessage(error));
    process.exit(exitCode(error));
  }
  if (process.env.APPLY !== "1") {
    const policy = buildPolicy();
    console.log(JSON.stringify({
      ok: true,
      apply: false,
      database: target.name,
      columns: policy.columns.length,
      dropTables: policy.dropTables.length,
    }));
    return;
  }
  try {
    const report = await applyAnonymization(process.env.DATABASE_URL, {
      dumpPath: process.env.SANITIZED_DUMP_PATH,
    });
    console.log(JSON.stringify({
      ok: true,
      apply: true,
      database: target.name,
      columns: report.columns,
      droppedTables: report.droppedTables,
      remapped: report.remapped,
      dump: report.dump,
    }));
  } catch (error) {
    console.error(safeMessage(error));
    if (error.extra?.length) console.error(`Colunas sem política: ${error.extra.length}`);
    process.exit(exitCode(error));
  }
}

if (process.argv[1] && process.argv[1].endsWith("anonymize-refresh.mjs")) {
  main().catch((error) => {
    console.error(safeMessage(error));
    process.exit(exitCode(error));
  });
}
