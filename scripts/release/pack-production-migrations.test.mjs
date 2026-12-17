import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { packProductionMigrations } from "./pack-production-migrations.mjs";

const sha = "34f9be837724b4b11f1a302c702f151a441e6b24";

test("empacota prisma + sql aditivo e marca migrationsRequired no release", () => {
  const repoRoot = mkdtempSync(join(tmpdir(), "idbrf-pack-"));
  try {
    mkdirSync(join(repoRoot, "packages/db/prisma/migrations/20260101000000_demo"), {
      recursive: true,
    });
    writeFileSync(
      join(repoRoot, "packages/db/prisma/schema.prisma"),
      "generator client {\n  provider = \"prisma-client-js\"\n}\n",
    );
    writeFileSync(
      join(repoRoot, "packages/db/prisma/migrations/migration_lock.toml"),
      'provider = "postgresql"\n',
    );
    writeFileSync(
      join(repoRoot, "packages/db/prisma/migrations/20260101000000_demo/migration.sql"),
      "SELECT 1;\n",
    );
    mkdirSync(join(repoRoot, "scripts/release"), { recursive: true });
    writeFileSync(
      join(repoRoot, "scripts/release/prod-demo.sql"),
      "BEGIN; SELECT 1; COMMIT;\n",
    );
    const artifactDir = join(repoRoot, "dist/prod");
    mkdirSync(artifactDir, { recursive: true });
    writeFileSync(
      join(artifactDir, "release.json"),
      JSON.stringify({ channel: "production-candidate", sourceSha: sha }),
    );

    const result = packProductionMigrations({ repoRoot, artifactDir, sourceSha: sha });
    assert.equal(result.migrationsRequired, true);
    assert.equal(result.additiveCount, 1);
    assert.match(result.manifestSha256, /^[a-f0-9]{64}$/);

    const release = JSON.parse(readFileSync(join(artifactDir, "release.json"), "utf8"));
    const manifestBytes = readFileSync(join(artifactDir, "migrations", "manifest.json"));
    const applySql = readFileSync(join(artifactDir, "migrations", "apply.sql"), "utf8");
    assert.equal(release.migrationsRequired, true);
    assert.equal(
      release.migrationsManifestSha256,
      createHash("sha256").update(manifestBytes).digest("hex"),
    );
    assert.equal(release.migrationsManifestSha256, result.manifestSha256);
    assert.match(applySql, /SELECT 1/);
    assert.match(applySql, /prod-demo\.sql/);
    assert.deepEqual(release.migrationsAdditive, ["prod-demo.sql"]);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("falha sem prisma migrations", () => {
  const repoRoot = mkdtempSync(join(tmpdir(), "idbrf-pack-miss-"));
  try {
    mkdirSync(join(repoRoot, "dist/prod"), { recursive: true });
    writeFileSync(
      join(repoRoot, "dist/prod/release.json"),
      JSON.stringify({ channel: "production-candidate", sourceSha: sha }),
    );
    assert.throws(
      () =>
        packProductionMigrations({
          repoRoot,
          artifactDir: join(repoRoot, "dist/prod"),
          sourceSha: sha,
        }),
      /Prisma migrations ausentes/,
    );
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});
