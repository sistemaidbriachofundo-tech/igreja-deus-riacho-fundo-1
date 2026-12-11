#!/usr/bin/env node
/**
 * Aplica scripts/release/prod-ministries-and-admissions.sql em Postgres descartável.
 * Não usa HML/prod. Cria, migra, ensaiia 2x (idempotência) e apaga o banco.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const repoRoot = process.cwd();
const sqlPath = join(repoRoot, "scripts/release/prod-ministries-and-admissions.sql");
const schema = join(repoRoot, "packages/db/prisma/schema.prisma");
const dbName = `idbrf_sql_iso_${process.pid}_${Date.now().toString(36)}`;
const adminUrl =
  process.env.ISOLATED_PG_ADMIN_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/postgres";
const dbUrl = `postgresql://postgres:postgres@127.0.0.1:5432/${dbName}`;

function run(command, args, env = {}) {
  execFileSync(command, args, {
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
}

function psql(url, args) {
  run("psql", [url, "-v", "ON_ERROR_STOP=1", ...args]);
}

function main() {
  if (!existsSync(sqlPath)) throw new Error(`SQL ausente: ${sqlPath}`);
  if (!existsSync(schema)) throw new Error(`schema ausente: ${schema}`);

  console.log(`Banco isolado: ${dbName}`);
  psql(adminUrl, ["-c", `DROP DATABASE IF EXISTS ${dbName}`]);
  psql(adminUrl, ["-c", `CREATE DATABASE ${dbName}`]);

  try {
    run("npx", ["prisma", "migrate", "deploy", "--schema", schema], { DATABASE_URL: dbUrl });

    psql(dbUrl, [
      "-c",
      `
      INSERT INTO organizations (id, name, slug, created_at, updated_at)
      VALUES ('org_iso', 'Org Isolada', 'org-iso', NOW(), NOW())
      ON CONFLICT (id) DO NOTHING;
      INSERT INTO churches (id, organization_id, name, slug, created_at, updated_at)
      VALUES ('church_riacho_fundo_1', 'org_iso', 'Igreja Isolada', 'riacho-fundo-1', NOW(), NOW())
      ON CONFLICT (id) DO NOTHING;
      INSERT INTO roles (id, code, name, created_at, updated_at)
      VALUES ('role_membro', 'MEMBRO', 'Membro', NOW(), NOW())
      ON CONFLICT (code) DO NOTHING;
      INSERT INTO persons (id, organization_id, home_church_id, display_name, email, kind, status, created_at, updated_at)
      VALUES ('person_gustavo_iso', 'org_iso', 'church_riacho_fundo_1', 'Gustavo Iso', 'gustavo.marques.lopes@gmail.com', 'MEMBER', 'ACTIVE', NOW(), NOW())
      ON CONFLICT (id) DO NOTHING;
      INSERT INTO users (id, person_id, email, status, created_at, updated_at)
      VALUES ('user_gustavo_iso', 'person_gustavo_iso', 'gustavo.marques.lopes@gmail.com', 'ACTIVE', NOW(), NOW())
      ON CONFLICT (id) DO NOTHING;
      `,
    ]);

    psql(dbUrl, ["-f", sqlPath]);
    psql(dbUrl, ["-f", sqlPath]);

    const count = execFileSync(
      "psql",
      [
        dbUrl,
        "-At",
        "-c",
        `SELECT count(*) FROM ministries WHERE church_id='church_riacho_fundo_1' AND slug IN ('atmosfera','louvor','adolescentes','homens','jovens','mulheres');`,
      ],
      { encoding: "utf8" },
    ).trim();
    if (count !== "6") {
      throw new Error(`Esperava 6 ministérios base após 2 applies; veio ${count}`);
    }

    const louvorModule = execFileSync(
      "psql",
      [
        dbUrl,
        "-At",
        "-c",
        `SELECT count(*) FROM ministry_roster_modules WHERE id='mod_louvor_equipe';`,
      ],
      { encoding: "utf8" },
    ).trim();
    if (louvorModule !== "1") {
      throw new Error(`Módulo Louvor ausente/duplicado: ${louvorModule}`);
    }

    console.log(
      JSON.stringify(
        {
          ok: true,
          database: dbName,
          ministries: Number(count),
          louvorModule: Number(louvorModule),
          appliedTwice: true,
          restoredOntoSharedEnv: false,
        },
        null,
        2,
      ),
    );
  } finally {
    try {
      psql(adminUrl, ["-c", `DROP DATABASE IF EXISTS ${dbName}`]);
      console.log(`Banco isolado apagado: ${dbName}`);
    } catch (error) {
      console.error("Falha ao apagar banco isolado:", error instanceof Error ? error.message : error);
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main();
}
