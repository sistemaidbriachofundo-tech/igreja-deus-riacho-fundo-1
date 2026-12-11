import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  assertAllowedRemotePath,
  buildBackupAndRestoreScript,
  buildPromoteScript,
  buildRollbackScript,
  executeHostingerCd,
} from "./hostinger-cd-execute.mjs";
import { PRODUCTION_REF, REQUIRED_SECRET_NAMES } from "./hostinger-cd-plan.mjs";

const sha = "34f9be837724b4b11f1a302c702f151a441e6b24";

function makeArtifact(sourceSha = sha, { migrationsRequired = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), "idbrf-cd-art-"));
  mkdirSync(join(root, "web-out"), { recursive: true });
  mkdirSync(join(root, "api", "dist"), { recursive: true });
  writeFileSync(
    join(root, "release.json"),
    JSON.stringify({
      channel: "production-candidate",
      sourceSha,
      migrationsRequired,
    }),
  );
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
  if (migrationsRequired) {
    mkdirSync(join(root, "migrations"), { recursive: true });
    writeFileSync(join(root, "migrations", "apply.sql"), "BEGIN; SELECT 1; COMMIT;\n");
  }
  return root;
}

function completeEnv(artifactDir, overrides = {}) {
  /** @type {Record<string, string>} */
  const env = {
    HOSTINGER_CD_ARTIFACT_DIR: artifactDir,
    HOSTINGER_CD_MODE: "execute",
    HOSTINGER_CD_CONFIRM: "DEPLOY",
    GITHUB_SHA: sha,
    SOURCE_SHA: sha,
    GITHUB_REF: PRODUCTION_REF,
    HOSTINGER_HML_EVIDENCE_SHA: sha,
    HOSTINGER_CD_MFA_ATTESTATION: "CONFIRMED",
    PRODUCTION_API_URL: "https://api.igrejadeusrf1.com.br",
    PRODUCTION_WEB_URL: "https://igrejadeusrf1.com.br",
    HOSTINGER_TOPOLOGY: "shared-vps",
    HOSTINGER_ALLOWED_REMOTE_PREFIXES: "/var/www,/opt/idbrf,/var/backups",
    HOSTINGER_SSH_HOST: "vps.example",
    HOSTINGER_SSH_USER: "deploy",
    HOSTINGER_SSH_PRIVATE_KEY: "-----BEGIN FAKE-----\nabc\n-----END FAKE-----",
    HOSTINGER_SSH_KNOWN_HOSTS: "vps.example ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFAKE",
    HOSTINGER_WEB_REMOTE_PATH: "/var/www/portal",
    HOSTINGER_API_REMOTE_PATH: "/opt/idbrf/api",
    HOSTINGER_BACKUP_MARKER_PATH: "/var/backups/idbrf-cd.marker",
    HOSTINGER_COMPOSE_DIR: "/opt/idbrf/compose",
    HOSTINGER_COMPOSE_SERVICE_API: "idbrf-prod",
    SEED_ON_BOOT: "0",
    ...overrides,
  };
  for (const name of REQUIRED_SECRET_NAMES) {
    if (!env[name]) env[name] = `present-${name}`;
  }
  return env;
}

function mockDeps({ failOn = null, responses = {} } = {}) {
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
          return {
            ok: true,
            status: 200,
            body: { stage: "production", sourceSha: sha },
          };
        }
        if (url.endsWith("/release.json")) {
          return {
            ok: true,
            status: 200,
            body: { channel: "production", sourceSha: sha },
          };
        }
        return { ok: false, status: 404, body: null };
      },
    },
  };
}

test("allowlist rejeita caminhos fora do prefixo ou com ..", () => {
  assert.equal(
    assertAllowedRemotePath("/opt/idbrf/api", "/opt/idbrf,/var/www"),
    "/opt/idbrf/api",
  );
  assert.throws(() => assertAllowedRemotePath("/etc/passwd", "/opt/idbrf"), /allowlist/);
  assert.throws(() => assertAllowedRemotePath("/opt/idbrf/../etc", "/opt/idbrf"), /inválido/);
});

test("scripts de backup/promote/rollback são atômicos e verificam restore", () => {
  const backup = buildBackupAndRestoreScript({
    livePath: "/opt/idbrf/api",
    backupPath: "/opt/idbrf/api.cd-bak-1",
    markerPath: "/var/backups/marker",
    stamp: "stamp",
    sourceSha: sha,
  });
  assert.match(backup, /RESTORE_PROBE/);
  assert.match(backup, /cmp -s/);
  assert.doesNotMatch(backup, /--delete/);

  const promote = buildPromoteScript({
    livePath: "/opt/idbrf/api",
    stagePath: "/opt/idbrf/api.cd-stage",
    backupPath: "/opt/idbrf/api.cd-bak-1",
  });
  assert.match(promote, /cd-promote-tmp/);
  assert.match(promote, /docker-compose\.yml/);

  const rollback = buildRollbackScript({
    livePath: "/opt/idbrf/api",
    backupPath: "/opt/idbrf/api.cd-bak-1",
  });
  assert.match(rollback, /cd-failed/);
  assert.match(rollback, /cp -a "\$BAK"\/\. "\$LIVE"\//);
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

test("execucao simulada promove API antes do portal e não usa rsync --delete no live", async () => {
  const artifactDir = makeArtifact();
  const { commands, deps } = mockDeps();
  try {
    const result = await executeHostingerCd(completeEnv(artifactDir), deps);
    assert.equal(result.published, true);
    assert.equal(result.rollbackPerformed, false);
    const rsyncLive = commands.filter(
      (line) => line.startsWith("rsync ") && line.includes("/opt/idbrf/api/"),
    );
    assert.equal(rsyncLive.length, 0);
    assert.ok(commands.some((line) => line.includes(".cd-stage-")));
    assert.ok(commands.some((line) => line.includes("docker compose up -d --force-recreate")));
    const apiPromoteIdx = commands.findIndex(
      (line) => line.includes("cd-promote-tmp") && line.includes("/opt/idbrf/api"),
    );
    const webPromoteIdx = commands.findIndex(
      (line) => line.includes("cd-promote-tmp") && line.includes("/var/www/portal"),
    );
    assert.ok(apiPromoteIdx >= 0);
    assert.ok(webPromoteIdx > apiPromoteIdx);
  } finally {
    rmSync(artifactDir, { recursive: true, force: true });
  }
});

test("falha após promote da API dispara rollback automático", async () => {
  const artifactDir = makeArtifact();
  const { commands, deps } = mockDeps({ failOn: "docker compose up -d --force-recreate" });
  try {
    await assert.rejects(
      () => executeHostingerCd(completeEnv(artifactDir), deps),
      /simulated failure/,
    );
    assert.ok(commands.some((line) => line.includes(".cd-bak-")));
    assert.ok(commands.some((line) => line.includes("cd-failed")));
  } finally {
    rmSync(artifactDir, { recursive: true, force: true });
  }
});

test("falha na verificação pública após portal também faz rollback", async () => {
  const artifactDir = makeArtifact();
  const { commands, deps } = mockDeps({
    responses: {
      "https://igrejadeusrf1.com.br/release.json": {
        ok: true,
        status: 200,
        body: { channel: "production", sourceSha: "0000000000000000000000000000000000000000" },
      },
    },
  });
  try {
    await assert.rejects(
      () => executeHostingerCd(completeEnv(artifactDir), deps),
      /release\.json diverge/,
    );
    assert.ok(commands.some((line) => line.includes("cd-failed")));
  } finally {
    rmSync(artifactDir, { recursive: true, force: true });
  }
});

test("migrations exigidas transportam SQL com verificação de hash", async () => {
  const artifactDir = makeArtifact(sha, { migrationsRequired: true });
  const { commands, deps } = mockDeps();
  try {
    const result = await executeHostingerCd(
      completeEnv(artifactDir, { HOSTINGER_RELEASE_REQUIRES_MIGRATION: "1" }),
      deps,
    );
    assert.equal(result.published, true);
    assert.ok(commands.some((line) => line.startsWith("scp ")));
    assert.ok(commands.some((line) => line.includes("sha256sum -c")));
    assert.ok(commands.some((line) => line.includes("--single-transaction")));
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

test("known_hosts pinado é obrigatório no material SSH", async () => {
  const artifactDir = makeArtifact();
  const { deps } = mockDeps();
  try {
    await assert.rejects(
      () =>
        executeHostingerCd(
          completeEnv(artifactDir, { HOSTINGER_SSH_KNOWN_HOSTS: "   " }),
          deps,
        ),
      /KNOWN_HOSTS|Faltam secrets|gates/,
    );
  } finally {
    rmSync(artifactDir, { recursive: true, force: true });
  }
});
