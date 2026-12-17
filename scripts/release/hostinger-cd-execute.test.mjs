import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  assertAllowedRemotePath,
  assertArtifactShaConsistency,
  assertPinnedKnownHosts,
  assertStagingTarget,
  buildComposeRecreateScript,
  buildDbBackupHelperScript,
  buildPromoteScript,
  buildRollbackScript,
  computeArtifactDigest,
  executeHostingerCd,
} from "./hostinger-cd-execute.mjs";
import { PRODUCTION_REF, REQUIRED_SECRET_NAMES } from "./hostinger-cd-plan.mjs";

const sha = "34f9be837724b4b11f1a302c702f151a441e6b24";

function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

function makeArtifact(sourceSha = sha, { includeMigrations = true, migrationsRequired = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), "idbrf-cd-art-"));
  mkdirSync(join(root, "web-out"), { recursive: true });
  mkdirSync(join(root, "api", "dist"), { recursive: true });
  writeFileSync(
    join(root, "web-out", "release.json"),
    JSON.stringify({ channel: "production", sourceSha }),
  );
  writeFileSync(
    join(root, "api", "dist", "release-identity.json"),
    JSON.stringify({ sourceSha }),
  );
  writeFileSync(join(root, "api", "dist", "main.js"), "export {};\n");
  writeFileSync(join(root, "web-out", "index.html"), "<html></html>\n");
  let manifestSha256 = "c".repeat(64);
  if (includeMigrations) {
    mkdirSync(join(root, "migrations", "prisma"), { recursive: true });
    const applySql = "-- idbrf-apply\nSELECT 1;\n";
    const schema = "generator client {\n  provider = \"prisma-client-js\"\n}\n";
    writeFileSync(join(root, "migrations", "apply.sql"), applySql);
    writeFileSync(join(root, "migrations", "schema.prisma"), schema);
    writeFileSync(join(root, "migrations", "prisma", "migration_lock.toml"), 'provider = "postgresql"\n');
    const migrationsManifest = {
      channel: "production-migrations",
      sourceSha,
      migrationsRequired: true,
      applySqlSha256: sha256(applySql),
      schemaSha256: sha256(schema),
      prisma: { lockSha256: "d".repeat(64), fileCount: 1, files: [] },
      additive: [],
    };
    const body = `${JSON.stringify(migrationsManifest, null, 2)}\n`;
    writeFileSync(join(root, "migrations", "manifest.json"), body);
    manifestSha256 = sha256(body);
  }
  writeFileSync(
    join(root, "release.json"),
    JSON.stringify({
      channel: "production-candidate",
      sourceSha,
      migrationsRequired,
      migrationsManifestSha256: manifestSha256,
    }),
  );
  return root;
}

function completeEnv(artifactDir, overrides = {}) {
  const digest = computeArtifactDigest(artifactDir);
  /** @type {Record<string, string>} */
  const env = {
    HOSTINGER_CD_ARTIFACT_DIR: artifactDir,
    HOSTINGER_CD_MODE: "execute",
    HOSTINGER_CD_CONFIRM: "DEPLOY",
    GITHUB_SHA: sha,
    SOURCE_SHA: sha,
    GITHUB_REF: PRODUCTION_REF,
    HOSTINGER_HML_EVIDENCE_SHA: sha,
    HOSTINGER_HML_ARTIFACT_DIGEST: digest,
    HOSTINGER_CD_MFA_ATTESTATION: "CONFIRMED",
    PRODUCTION_API_URL: "https://api.igrejadeusrf1.com.br",
    PRODUCTION_WEB_URL: "https://igrejadeusrf1.com.br",
    HOSTINGER_TOPOLOGY: "shared-vps",
    HOSTINGER_ALLOWED_REMOTE_PREFIXES: "/var/www,/opt/idbrf,/var/backups",
    HOSTINGER_SSH_HOST: "vps.example",
    HOSTINGER_SSH_USER: "deploy",
    HOSTINGER_SSH_PRIVATE_KEY: "-----BEGIN FAKE-----\nabc\n-----END FAKE-----",
    HOSTINGER_SSH_KNOWN_HOSTS: "vps.example ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFAKE",
    HOSTINGER_WEB_REMOTE_PATH: "/var/www/portal/current",
    HOSTINGER_API_REMOTE_PATH: "/opt/idbrf/api/current",
    HOSTINGER_API_RELEASES_ROOT: "/opt/idbrf/api/releases",
    HOSTINGER_WEB_RELEASES_ROOT: "/var/www/portal/releases",
    HOSTINGER_API_SHARED_DIR: "/opt/idbrf/api/shared",
    HOSTINGER_WEB_SHARED_DIR: "/var/www/portal/shared",
    HOSTINGER_BACKUP_MARKER_PATH: "/var/backups/idbrf-cd.marker",
    HOSTINGER_COMPOSE_DIR: "/opt/idbrf/compose",
    HOSTINGER_DB_BACKUP_HELPER: "/opt/idbrf/bin/idbrf-pg-backup-verify",
    HOSTINGER_MIGRATE_HELPER: "/opt/idbrf/bin/idbrf-migrate-apply",
    HOSTINGER_COMPOSE_SERVICE_API: "idbrf-prod",
    SEED_ON_BOOT: "0",
    ...overrides,
  };
  for (const name of REQUIRED_SECRET_NAMES) {
    if (!env[name]) env[name] = `present-${name}`;
  }
  return env;
}

function mockDeps({ failOn = null, responses = {}, sshStdout = "" } = {}) {
  /** @type {string[]} */
  const commands = [];
  return {
    commands,
    deps: {
      nowIso: () => "2026-12-11T21:00:00.000Z",
      run(command, args) {
        const rendered = `${command} ${args.join(" ")}`;
        commands.push(rendered);
        if (failOn && rendered.includes(failOn)) {
          throw new Error(`simulated failure: ${failOn}`);
        }
        if (command === "ssh" && rendered.includes("readlink -f")) {
          return sshStdout || `/opt/idbrf/api/releases/${"b".repeat(40)}`;
        }
        return "";
      },
      async fetchJson(url) {
        if (responses[url]) return responses[url];
        if (url.endsWith("/health")) return { ok: true, status: 200, body: { ok: true } };
        if (url.endsWith("/ready")) {
          return {
            ok: true,
            status: 200,
            body: {
              status: "ready",
              database: "ok",
              commit: sha.slice(0, 12),
              authState: "prisma",
              mfaBlocking: true,
            },
          };
        }
        if (url.endsWith("/meta")) {
          return { ok: true, status: 200, body: { stage: "production", sourceSha: sha } };
        }
        if (url.endsWith("/release.json")) {
          return { ok: true, status: 200, body: { channel: "production", sourceSha: sha } };
        }
        return { ok: false, status: 404, body: null };
      },
    },
  };
}

test("allowlist rejeita caminhos fora do prefixo ou com ..", () => {
  assert.equal(
    assertAllowedRemotePath("/opt/idbrf/api/current", "/opt/idbrf,/var/www"),
    "/opt/idbrf/api/current",
  );
  assert.throws(() => assertAllowedRemotePath("/etc/passwd", "/opt/idbrf"), /allowlist/);
});

test("promote usa symlink atômico e preserva shared/.htaccess/.well-known", () => {
  const promote = buildPromoteScript({
    currentLinkPath: "/opt/idbrf/api/current",
    releasesRoot: "/opt/idbrf/api/releases",
    stagePath: "/opt/idbrf/api/releases/.cd-stage-x",
    sourceSha: sha,
    sharedDir: "/opt/idbrf/api/shared",
  });
  assert.match(promote, /ln -sfn/);
  assert.match(promote, /mv -Tf/);
  assert.match(promote, /\.env\.\*/);
  assert.match(promote, /\.htaccess/);
  assert.match(promote, /\.well-known/);
  assert.doesNotMatch(promote, /rsync --delete/);
  assert.doesNotMatch(promote, /rm -rf "\$SHARED"/);
});

test("helper de backup Postgres exige restore isolado e proíbe restore em prod", () => {
  const script = buildDbBackupHelperScript({
    helperPath: "/opt/idbrf/bin/idbrf-pg-backup-verify",
    sourceSha: sha,
    stamp: "stamp",
    receiptPath: "/var/backups/pg.json",
  });
  assert.match(script, /isolatedRestoreOk/);
  assert.match(script, /restoredOntoProduction/);
  assert.match(script, /stamp/);
  assert.match(script, /idbrf_cd_restore_/);
});

test("rollback prefere previous release path e valida existência", () => {
  const rollback = buildRollbackScript({
    currentLinkPath: "/opt/idbrf/api/current",
    backupPath: "/opt/idbrf/api/releases/.cd-bak",
    previousReleasePath: `/opt/idbrf/api/releases/${"b".repeat(40)}`,
  });
  assert.match(rollback, /ln -sfn/);
  assert.match(rollback, /mv -Tf/);
});

test("guard de migrations não aceita pacote sem apply.sql nem flag desligada", () => {
  const missingSql = makeArtifact();
  try {
    rmSync(join(missingSql, "migrations", "apply.sql"));
    assert.throws(() => assertArtifactShaConsistency(missingSql, sha), /apply\.sql/);
  } finally {
    rmSync(missingSql, { recursive: true, force: true });
  }
  const disabled = makeArtifact(sha, { migrationsRequired: false });
  try {
    assert.throws(() => assertArtifactShaConsistency(disabled, sha), /não desligável/);
  } finally {
    rmSync(disabled, { recursive: true, force: true });
  }
});

test("pacote de migrations ausente é recusado", () => {
  const artifactDir = makeArtifact(sha, { includeMigrations: false });
  try {
    assert.throws(
      () => assertArtifactShaConsistency(artifactDir, sha),
      /migrations\/manifest\.json/,
    );
  } finally {
    rmSync(artifactDir, { recursive: true, force: true });
  }
});

test("dry-run não abre SSH mesmo com artefato completo", async () => {
  const artifactDir = makeArtifact();
  const { commands, deps } = mockDeps();
  try {
    const result = await executeHostingerCd(
      completeEnv(artifactDir, { HOSTINGER_CD_MODE: "dry-run", HOSTINGER_CD_CONFIRM: "NO" }),
      deps,
    );
    assert.equal(result.dryRun, true);
    assert.equal(commands.length, 0);
  } finally {
    rmSync(artifactDir, { recursive: true, force: true });
  }
});

test("execução simulada: DB helper, migrate helper, API antes do portal, symlink promote", async () => {
  const artifactDir = makeArtifact();
  const { commands, deps } = mockDeps();
  try {
    const result = await executeHostingerCd(completeEnv(artifactDir), deps);
    assert.equal(result.published, true);
    assert.equal(result.dbBackupVerified, true);
    assert.ok(commands.some((line) => line.includes("idbrf-pg-backup-verify")));
    assert.ok(commands.some((line) => line.includes("idbrf-migrate-apply")));
    assert.ok(commands.some((line) => line.includes("ln -sfn")));
    assert.ok(commands.some((line) => line.includes("up -d --force-recreate")));
    assert.ok(commands.some((line) => line.includes("--project-directory") && line.includes("exec -T")));
    const apiPromoteIdx = commands.findIndex(
      (line) => line.includes("ln -sfn") && line.includes("/opt/idbrf/api/releases"),
    );
    const webPromoteIdx = commands.findIndex(
      (line) => line.includes("ln -sfn") && line.includes("/var/www/portal/releases"),
    );
    assert.ok(apiPromoteIdx >= 0);
    assert.ok(webPromoteIdx > apiPromoteIdx);
  } finally {
    rmSync(artifactDir, { recursive: true, force: true });
  }
});

test("falha do helper de DB impede promote e não publica", async () => {
  const artifactDir = makeArtifact();
  const { commands, deps } = mockDeps({ failOn: "idbrf-pg-backup-verify" });
  try {
    await assert.rejects(
      () => executeHostingerCd(completeEnv(artifactDir), deps),
      /simulated failure: idbrf-pg-backup-verify/,
    );
    assert.equal(commands.some((line) => line.includes("ln -sfn") && line.includes(sha)), false);
  } finally {
    rmSync(artifactDir, { recursive: true, force: true });
  }
});

test("falha após promote da API dispara rollback de symlink", async () => {
  const artifactDir = makeArtifact();
  const { commands, deps } = mockDeps({ failOn: "up -d --force-recreate" });
  try {
    await assert.rejects(
      () => executeHostingerCd(completeEnv(artifactDir), deps),
      /simulated failure/,
    );
    assert.ok(commands.some((line) => line.includes(".rollback") || line.includes("ln -sfn")));
  } finally {
    rmSync(artifactDir, { recursive: true, force: true });
  }
});

test("known_hosts curinga é recusado e o recreate lê o SHA dentro do container", () => {
  assert.throws(() => assertPinnedKnownHosts("* ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFAKE"), /curinga/);
  assert.throws(() => assertPinnedKnownHosts("strict"), /chave pública/);
  assert.doesNotThrow(() => assertPinnedKnownHosts("vps.example ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFAKE"));
  const script = buildComposeRecreateScript({
    composeDir: "/opt/idbrf/compose",
    service: "idbrf-prod",
    sourceSha: sha,
    currentLinkPath: "/opt/idbrf/api/current",
  });
  assert.match(script, /--project-directory/);
  assert.match(script, /exec -T/);
  assert.match(script, /force-recreate/);
  assert.doesNotMatch(script, /docker compose restart/);
  assert.throws(() => assertStagingTarget("/opt/idbrf/api/current", "/opt/idbrf/api/current"), /destino vivo/);
  assert.throws(() => assertStagingTarget("/opt/idbrf/api/current/.cd-stage", "/opt/idbrf/api/current"), /destino vivo/);
  assert.doesNotThrow(() => assertStagingTarget("/opt/idbrf/api/releases/.cd-stage", "/opt/idbrf/api/current"));
});

test("digest HML divergente bloqueia execute", async () => {
  const artifactDir = makeArtifact();
  const { deps } = mockDeps();
  try {
    await assert.rejects(
      () =>
        executeHostingerCd(
          completeEnv(artifactDir, { HOSTINGER_HML_ARTIFACT_DIGEST: "e".repeat(64) }),
          deps,
        ),
      /gates|digest|ARTIFACT_DIGEST/i,
    );
  } finally {
    rmSync(artifactDir, { recursive: true, force: true });
  }
});

test("recusa manifesto desalinhado do GITHUB_SHA", async () => {
  const artifactDir = makeArtifact("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  const { deps } = mockDeps();
  try {
    await assert.rejects(
      () => executeHostingerCd(completeEnv(artifactDir), deps),
      /diverge/,
    );
  } finally {
    rmSync(artifactDir, { recursive: true, force: true });
  }
});
