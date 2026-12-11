#!/usr/bin/env node
/**
 * Empacota migrations Prisma + SQL aditivo versionado no artefato production-candidate.
 * O pacote é obrigatório: o CD recusa execute se manifest/digests estiverem ausentes.
 * Não embute segredos nem dados pessoais.
 */

import { createHash } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function sha256File(filePath) {
  return sha256(readFileSync(filePath));
}

function listFilesRecursive(dir) {
  /** @type {string[]} */
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRecursive(full));
    else out.push(full);
  }
  return out;
}

/**
 * @param {{
 *   repoRoot?: string;
 *   artifactDir?: string;
 *   sourceSha?: string;
 *   additiveGlobDir?: string;
 * }} [options]
 */
export function packProductionMigrations(options = {}) {
  const repoRoot = options.repoRoot ?? process.cwd();
  const artifactDir = options.artifactDir ?? join(repoRoot, "dist/prod");
  const sourceSha = (options.sourceSha ?? process.env.GITHUB_SHA ?? "").trim();
  if (!/^[a-f0-9]{40}$/.test(sourceSha)) {
    throw new Error("pack-production-migrations exige SOURCE_SHA/GITHUB_SHA de 40 hex");
  }

  const prismaMigrations = join(repoRoot, "packages/db/prisma/migrations");
  const schemaSource = join(repoRoot, "packages/db/prisma/schema.prisma");
  if (!existsSync(prismaMigrations)) {
    throw new Error(`Prisma migrations ausentes: ${prismaMigrations}`);
  }
  if (!existsSync(schemaSource)) {
    throw new Error(`schema.prisma ausente: ${schemaSource}`);
  }

  const outDir = join(artifactDir, "migrations");
  const prismaOut = join(outDir, "prisma");
  const additiveOut = join(outDir, "additive");
  mkdirSync(prismaOut, { recursive: true });
  mkdirSync(additiveOut, { recursive: true });
  cpSync(prismaMigrations, prismaOut, { recursive: true });
  copyFileSync(schemaSource, join(outDir, "schema.prisma"));

  const additiveDir = options.additiveGlobDir ?? join(repoRoot, "scripts/release");
  /** @type {{ name: string; sha256: string; sql: string }[]} */
  const additiveFiles = [];
  if (existsSync(additiveDir)) {
    for (const name of readdirSync(additiveDir).sort()) {
      if (!/^prod-.*\.sql$/i.test(name)) continue;
      const source = join(additiveDir, name);
      const target = join(additiveOut, name);
      copyFileSync(source, target);
      additiveFiles.push({ name, sha256: sha256File(target), sql: readFileSync(target, "utf8") });
    }
  }

  const prismaFiles = listFilesRecursive(prismaOut)
    .map((filePath) => ({
      path: relative(prismaOut, filePath).replaceAll("\\", "/"),
      sha256: sha256File(filePath),
      sql: readFileSync(filePath, "utf8"),
    }))
    .sort((a, b) => a.path.localeCompare(b.path));

  const lock = prismaFiles.find((item) => item.path === "migration_lock.toml");
  if (!lock) throw new Error("migration_lock.toml ausente no pacote");

  const applySql = [
    "-- idbrf-apply",
    `-- sourceSha: ${sourceSha}`,
    "-- Prova versionada. O helper aplica o trecho Prisma com prisma migrate deploy",
    "-- e só o SQL aditivo com psql --single-transaction, depois de conferir estes hashes.",
    "",
    ...prismaFiles
      .filter((file) => file.path.endsWith("migration.sql"))
      .flatMap((file) => [`-- >>> prisma/${file.path}`, file.sql.trimEnd(), ""]),
    ...additiveFiles.flatMap((file) => [`-- >>> additive/${file.name}`, file.sql.trimEnd(), ""]),
  ].join("\n");
  writeFileSync(join(outDir, "apply.sql"), applySql.endsWith("\n") ? applySql : `${applySql}\n`);

  const manifest = {
    channel: "production-migrations",
    sourceSha,
    migrationsRequired: true,
    packedAt: new Date().toISOString(),
    applySqlSha256: sha256File(join(outDir, "apply.sql")),
    schemaSha256: sha256File(join(outDir, "schema.prisma")),
    prisma: {
      lockSha256: lock.sha256,
      fileCount: prismaFiles.length,
      files: prismaFiles.map(({ path, sha256: fileSha }) => ({ path, sha256: fileSha })),
    },
    additive: additiveFiles.map(({ name, sha256: fileSha }) => ({ name, sha256: fileSha })),
    notes:
      "Pacote obrigatório do candidato. Apply remoto via helper idbrf-migrate-apply (Prisma + SQL aditivo). Sem credenciais no CI.",
  };

  const manifestPath = join(outDir, "manifest.json");
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const manifestSha256 = sha256File(manifestPath);

  const releasePath = join(artifactDir, "release.json");
  if (!existsSync(releasePath)) {
    throw new Error(`release.json ausente em ${artifactDir}; gere o manifesto do candidato antes`);
  }
  const release = JSON.parse(readFileSync(releasePath, "utf8"));
  release.migrationsRequired = true;
  release.migrationsManifestSha256 = manifestSha256;
  release.migrationsPrismaLockSha256 = lock.sha256;
  release.migrationsAdditive = additiveFiles.map((item) => item.name);
  writeFileSync(releasePath, `${JSON.stringify(release, null, 2)}\n`);

  return {
    outDir,
    manifestSha256,
    migrationsRequired: true,
    additiveCount: additiveFiles.length,
    prismaFileCount: prismaFiles.length,
  };
}

function main() {
  const result = packProductionMigrations({
    sourceSha: process.env.SOURCE_SHA ?? process.env.GITHUB_SHA,
    artifactDir: process.env.HOSTINGER_CD_ARTIFACT_DIR ?? join(process.cwd(), "dist/prod"),
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main();
}
