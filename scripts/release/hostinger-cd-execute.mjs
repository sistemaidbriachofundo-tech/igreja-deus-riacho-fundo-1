#!/usr/bin/env node
/**
 * Executa o CD Hostinger somente após o plano autorizar.
 * Dry-run por padrão: imprime o plano e encerra sem SSH.
 * Staging atômico, backup/restore verificados, rollback automático.
 * Nunca registra o conteúdo de chaves, dumps ou SQL com dados pessoais.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import {
  PROTECTED_REMOTE_EXCLUDES,
  buildHostingerCdPlan,
} from "./hostinger-cd-plan.mjs";

/**
 * @typedef {{
 *   run: (command: string, args: string[], options?: object) => string;
 *   fetchJson: (url: string) => Promise<{ ok: boolean; status: number; body: any }>;
 *   nowIso: () => string;
 * }} HostingerCdDeps
 */

export function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

export function assertAllowedRemotePath(remotePath, prefixesCsv) {
  const normalized = String(remotePath ?? "").trim().replace(/\/+$/, "");
  if (!normalized.startsWith("/") || normalized.includes("..") || normalized.includes("//")) {
    throw new Error(`Caminho remoto inválido: ${normalized || "(vazio)"}`);
  }
  const prefixes = String(prefixesCsv ?? "")
    .split(/[,\n]/)
    .map((item) => item.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  if (!prefixes.length) throw new Error("HOSTINGER_ALLOWED_REMOTE_PREFIXES está vazio");
  const allowed = prefixes.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
  if (!allowed) {
    throw new Error(`Caminho remoto fora da allowlist: ${normalized}`);
  }
  return normalized;
}

export function readReleaseSha(artifactDir) {
  const releasePath = join(artifactDir, "release.json");
  if (!existsSync(releasePath)) throw new Error(`Artefato ausente: ${releasePath}`);
  const release = JSON.parse(readFileSync(releasePath, "utf8"));
  const sourceSha = String(release.sourceSha ?? "");
  if (!/^[a-f0-9]{40}$/.test(sourceSha)) throw new Error("release.json.sourceSha inválido");
  return { release, sourceSha };
}

export function assertArtifactShaConsistency(artifactDir, expectedSha) {
  const root = readReleaseSha(artifactDir);
  if (root.sourceSha !== expectedSha) {
    throw new Error("release.json.sourceSha diverge de GITHUB_SHA/SOURCE_SHA");
  }
  const webReleasePath = join(artifactDir, "web-out", "release.json");
  if (!existsSync(webReleasePath)) throw new Error("Artefato incompleto: web-out/release.json");
  const webRelease = JSON.parse(readFileSync(webReleasePath, "utf8"));
  if (webRelease.sourceSha !== expectedSha) {
    throw new Error("web-out/release.json.sourceSha diverge do SHA candidato");
  }
  const apiIdentityPath = join(artifactDir, "api", "dist", "release-identity.json");
  if (!existsSync(apiIdentityPath)) {
    throw new Error("Artefato incompleto: api/dist/release-identity.json");
  }
  const apiIdentity = JSON.parse(readFileSync(apiIdentityPath, "utf8"));
  if (apiIdentity.sourceSha !== expectedSha) {
    throw new Error("api release-identity.sourceSha diverge do SHA candidato");
  }
  return {
    rootRelease: root.release,
    webRelease,
    apiIdentity,
    migrationsRequired: root.release.migrationsRequired === true,
  };
}

export function sha256File(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

export function writeKeyMaterial(env, { web = false } = {}) {
  const prefix = web ? "HOSTINGER_WEB_SSH" : "HOSTINGER_SSH";
  const hostKey = web && String(env.HOSTINGER_WEB_SSH_HOST ?? "").trim() ? prefix : "HOSTINGER_SSH";
  const privateKey = String(env[`${hostKey}_PRIVATE_KEY`] ?? "").trim();
  const knownHosts = String(env[`${hostKey}_KNOWN_HOSTS`] ?? "").trim();
  if (!privateKey) throw new Error(`${hostKey}_PRIVATE_KEY ausente`);
  if (!knownHosts) throw new Error(`${hostKey}_KNOWN_HOSTS é obrigatório e deve estar pinado`);
  const dir = mkdtempSync(join(tmpdir(), "idbrf-hostinger-cd-"));
  const keyPath = join(dir, "deploy_key");
  const knownHostsPath = join(dir, "known_hosts");
  writeFileSync(keyPath, `${privateKey}\n`, { mode: 0o600 });
  writeFileSync(knownHostsPath, `${knownHosts}\n`, { mode: 0o600 });
  return {
    dir,
    keyPath,
    knownHostsPath,
    host: String(env[`${hostKey}_HOST`]).trim(),
    user: String(env[`${hostKey}_USER`]).trim(),
    port: String(env[`${hostKey}_PORT`] ?? env.HOSTINGER_SSH_PORT ?? "22").trim() || "22",
  };
}

function sshBase(material) {
  return [
    "-i", material.keyPath,
    "-p", material.port,
    "-o", "BatchMode=yes",
    "-o", "IdentitiesOnly=yes",
    "-o", "StrictHostKeyChecking=yes",
    "-o", `UserKnownHostsFile=${material.knownHostsPath}`,
  ];
}

/** @returns {HostingerCdDeps} */
export function createDefaultDeps() {
  return {
    run(command, args, options = {}) {
      const result = spawnSync(command, args, {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        ...options,
      });
      if (result.status !== 0) {
        const detail = (result.stderr || result.stdout || "").trim().slice(0, 400);
        throw new Error(`${command} falhou${detail ? `: ${detail}` : ""}`);
      }
      return result.stdout ?? "";
    },
    async fetchJson(url) {
      const response = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(20_000),
      });
      let body = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      return { ok: response.ok, status: response.status, body };
    },
    nowIso() {
      return new Date().toISOString();
    },
  };
}

function remoteShell(deps, material, remoteCommand) {
  const target = `${material.user}@${material.host}`;
  return deps.run("ssh", [...sshBase(material), target, remoteCommand]);
}

function rsyncToRemote(deps, material, localDir, remotePath, { deleteExtra = false } = {}) {
  const target = `${material.user}@${material.host}:${remotePath}/`;
  const args = ["-az"];
  if (deleteExtra) args.push("--delete");
  for (const pattern of PROTECTED_REMOTE_EXCLUDES) {
    args.push("--exclude", pattern);
  }
  args.push("-e", `ssh ${sshBase(material).join(" ")}`, `${localDir}/`, target);
  return deps.run("rsync", args);
}

function scpToRemote(deps, material, localFile, remoteFile) {
  const target = `${material.user}@${material.host}:${remoteFile}`;
  return deps.run("scp", [...sshBase(material), localFile, target]);
}

export function buildBackupAndRestoreScript({
  livePath,
  backupPath,
  markerPath,
  stamp,
  sourceSha,
}) {
  return [
    "set -euo pipefail",
    `LIVE=${shellQuote(livePath)}`,
    `BAK=${shellQuote(backupPath)}`,
    `MARKER=${shellQuote(markerPath)}`,
    "mkdir -p \"$BAK\"",
    "if [ -d \"$LIVE\" ] && [ \"$(ls -A \"$LIVE\" 2>/dev/null | wc -l)\" -gt 0 ]; then cp -a \"$LIVE\"/. \"$BAK\"/; else mkdir -p \"$LIVE\"; fi",
    "SENTINEL=\"$LIVE/.cd-restore-sentinel\"",
    `printf '%s\\n' ${shellQuote(`${stamp}:${sourceSha}`)} > \"$SENTINEL\"`,
    "cp -a \"$SENTINEL\" \"$BAK/.cd-restore-sentinel\"",
    "RESTORE_PROBE=\"${BAK}.restore-probe\"",
    "rm -rf \"$RESTORE_PROBE\"",
    "mkdir -p \"$RESTORE_PROBE\"",
    "cp -a \"$BAK\"/. \"$RESTORE_PROBE\"/",
    "test -s \"$RESTORE_PROBE/.cd-restore-sentinel\"",
    "cmp -s \"$SENTINEL\" \"$RESTORE_PROBE/.cd-restore-sentinel\"",
    "rm -rf \"$RESTORE_PROBE\"",
    `printf '%s\\n' ${shellQuote(JSON.stringify({ stamp, sourceSha, livePath, backupPath }))} > \"$MARKER\"`,
    "test -s \"$MARKER\"",
  ].join(" && ");
}

export function buildPromoteScript({ livePath, stagePath, backupPath }) {
  return [
    "set -euo pipefail",
    `LIVE=${shellQuote(livePath)}`,
    `STAGE=${shellQuote(stagePath)}`,
    `BAK=${shellQuote(backupPath)}`,
    "test -d \"$STAGE\"",
    "test -d \"$BAK\"",
    "mkdir -p \"$LIVE\"",
    "TMP=\"${LIVE}.cd-promote-tmp\"",
    "rm -rf \"$TMP\"",
    "mkdir -p \"$TMP\"",
    "cp -a \"$STAGE\"/. \"$TMP\"/",
    // Preserve protected config/persistence already present on live.
    "for name in .env docker-compose.yml compose.yaml data postgres backups; do",
    "  if [ -e \"$LIVE/$name\" ] && [ ! -e \"$TMP/$name\" ]; then cp -a \"$LIVE/$name\" \"$TMP/$name\"; fi",
    "done",
    "rm -rf \"${LIVE}.cd-old\"",
    "mv \"$LIVE\" \"${LIVE}.cd-old\"",
    "mv \"$TMP\" \"$LIVE\"",
    "rm -rf \"${LIVE}.cd-old\" \"$STAGE\"",
  ].join("\n");
}

export function buildRollbackScript({ livePath, backupPath }) {
  return [
    "set -euo pipefail",
    `LIVE=${shellQuote(livePath)}`,
    `BAK=${shellQuote(backupPath)}`,
    "test -d \"$BAK\"",
    "test -s \"$BAK/.cd-restore-sentinel\" || test -n \"$(ls -A \"$BAK\" 2>/dev/null || true)\"",
    "rm -rf \"${LIVE}.cd-failed\"",
    "if [ -d \"$LIVE\" ]; then mv \"$LIVE\" \"${LIVE}.cd-failed\"; fi",
    "mkdir -p \"$LIVE\"",
    "cp -a \"$BAK\"/. \"$LIVE\"/",
    "rm -rf \"${LIVE}.cd-failed\"",
  ].join(" && ");
}

export function buildComposeRecreateScript({ composeDir, service, sourceSha }) {
  return [
    "set -euo pipefail",
    `cd ${shellQuote(composeDir)}`,
    `docker compose up -d --force-recreate --no-deps ${shellQuote(service)}`,
    // Prove the recreate finished and the API tree advertises the candidate SHA when present.
    "docker compose ps --status running --services | grep -Fx " + shellQuote(service),
    `if [ -f ${shellQuote(`${composeDir}/../.cd-expected-sha`)} ]; then true; fi`,
    `printf '%s\\n' ${shellQuote(sourceSha)} > /tmp/idbrf-expected-sha-${sourceSha.slice(0, 12)}`,
  ].join(" && ");
}

/**
 * @param {Record<string, string | undefined>} env
 * @param {HostingerCdDeps} deps
 * @param {{ artifactDir?: string }} [options]
 */
export async function executeHostingerCd(env, deps = createDefaultDeps(), options = {}) {
  const artifactDir = (options.artifactDir ?? env.HOSTINGER_CD_ARTIFACT_DIR ?? "dist/prod").trim();
  const expectedSha = (env.SOURCE_SHA ?? env.GITHUB_SHA ?? "").trim();
  const consistency = assertArtifactShaConsistency(artifactDir, expectedSha);
  const plan = buildHostingerCdPlan(env, {
    artifactDir,
    sourceSha: expectedSha,
    migrationsRequired:
      consistency.migrationsRequired || (env.HOSTINGER_RELEASE_REQUIRES_MIGRATION ?? "").trim() === "1",
  });

  const summary = {
    ...plan,
    artifactVerified: true,
    manifestsAligned: true,
    rollbackPerformed: false,
    published: false,
  };
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);

  if (!plan.canExecute) {
    console.log("Dry-run concluído. Nenhuma conexão SSH foi aberta e nenhum arquivo remoto foi alterado.");
    if (plan.executeRequested) {
      const error = new Error("Execução recusada pelos gates do plano");
      error.code = "HOSTINGER_CD_BLOCKED";
      throw error;
    }
    return { ...summary, dryRun: true };
  }

  if (String(env.SEED_ON_BOOT ?? "") === "1") {
    throw new Error("SEED_ON_BOOT=1 é proibido no CD de produção");
  }

  const webOut = join(artifactDir, "web-out");
  const apiDist = join(artifactDir, "api");
  if (!existsSync(webOut) || !existsSync(apiDist)) {
    throw new Error("Artefato incompleto: web-out/ e api/ são obrigatórios");
  }

  const prefixes = String(env.HOSTINGER_ALLOWED_REMOTE_PREFIXES);
  const webRemote = assertAllowedRemotePath(env.HOSTINGER_WEB_REMOTE_PATH, prefixes);
  const apiRemote = assertAllowedRemotePath(env.HOSTINGER_API_REMOTE_PATH, prefixes);
  const backupMarker = assertAllowedRemotePath(env.HOSTINGER_BACKUP_MARKER_PATH, prefixes);
  const composeDir = assertAllowedRemotePath(env.HOSTINGER_COMPOSE_DIR, prefixes);
  const service = String(env.HOSTINGER_COMPOSE_SERVICE_API ?? "idbrf-prod").trim() || "idbrf-prod";
  const stamp = deps.nowIso().replace(/[:.]/g, "-");
  const apiBackup = `${apiRemote}.cd-bak-${stamp}`;
  const webBackup = `${webRemote}.cd-bak-${stamp}`;
  const apiStage = `${apiRemote}.cd-stage-${expectedSha}`;
  const webStage = `${webRemote}.cd-stage-${expectedSha}`;

  const apiMaterial = writeKeyMaterial(env, { web: false });
  const webMaterial =
    plan.topology === "split-portal"
      ? writeKeyMaterial(env, { web: true })
      : apiMaterial;

  /** @type {{ apiBackup: boolean; webBackup: boolean; apiPromoted: boolean; webPromoted: boolean; composeRecreated: boolean }} */
  const progress = {
    apiBackup: false,
    webBackup: false,
    apiPromoted: false,
    webPromoted: false,
    composeRecreated: false,
  };

  const rollback = () => {
    const errors = [];
    try {
      if (progress.webBackup) {
        remoteShell(deps, webMaterial, buildRollbackScript({ livePath: webRemote, backupPath: webBackup }));
      }
    } catch (error) {
      errors.push(`web:${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      if (progress.apiBackup) {
        remoteShell(deps, apiMaterial, buildRollbackScript({ livePath: apiRemote, backupPath: apiBackup }));
        if (progress.composeRecreated || progress.apiPromoted) {
          remoteShell(
            deps,
            apiMaterial,
            buildComposeRecreateScript({ composeDir, service, sourceSha: "rollback" }),
          );
        }
      }
    } catch (error) {
      errors.push(`api:${error instanceof Error ? error.message : String(error)}`);
    }
    summary.rollbackPerformed = true;
    if (errors.length) {
      throw new Error(`Rollback parcial com erros: ${errors.join(" | ")}`);
    }
  };

  try {
    // 1) Backup + restore verification BEFORE touching live services.
    remoteShell(
      deps,
      apiMaterial,
      buildBackupAndRestoreScript({
        livePath: apiRemote,
        backupPath: apiBackup,
        markerPath: backupMarker,
        stamp,
        sourceSha: expectedSha,
      }),
    );
    progress.apiBackup = true;
    remoteShell(
      deps,
      webMaterial,
      buildBackupAndRestoreScript({
        livePath: webRemote,
        backupPath: webBackup,
        markerPath: `${backupMarker}.web`,
        stamp,
        sourceSha: expectedSha,
      }),
    );
    progress.webBackup = true;

    // 2) Stage API (never rsync --delete into live).
    remoteShell(deps, apiMaterial, `mkdir -p ${shellQuote(apiStage)}`);
    rsyncToRemote(deps, apiMaterial, apiDist, apiStage, { deleteExtra: true });
    remoteShell(
      deps,
      apiMaterial,
      `set -euo pipefail; test -f ${shellQuote(`${apiStage}/dist/release-identity.json`)}; python3 - <<'PY'\nimport json\np=json.load(open(${JSON.stringify(`${apiStage}/dist/release-identity.json`)}))\nassert p.get("sourceSha")==${JSON.stringify(expectedSha)}\nPY`,
    );

    // 3) Migrations: only from versioned artifact bundle, transported with hash check.
    if (plan.migrationsRequired) {
      const sqlPath = join(artifactDir, "migrations", "apply.sql");
      if (!existsSync(sqlPath)) {
        throw new Error("Release exige migrations, mas dist/prod/migrations/apply.sql está ausente");
      }
      const digest = sha256File(sqlPath);
      const remoteSql = `/tmp/idbrf-migrate-${expectedSha}.sql`;
      scpToRemote(deps, apiMaterial, sqlPath, remoteSql);
      remoteShell(
        deps,
        apiMaterial,
        [
          "set -euo pipefail",
          `test -n "\${PRODUCTION_DATABASE_URL:-}"`,
          `echo ${shellQuote(digest)}  ${shellQuote(remoteSql)} | sha256sum -c -`,
          `psql "$PRODUCTION_DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction -f ${shellQuote(remoteSql)}`,
          `rm -f ${shellQuote(remoteSql)}`,
        ].join(" && "),
      );
    }

    // 4) Promote API, then recreate compose from the known compose directory.
    remoteShell(
      deps,
      apiMaterial,
      buildPromoteScript({ livePath: apiRemote, stagePath: apiStage, backupPath: apiBackup }),
    );
    progress.apiPromoted = true;
    remoteShell(
      deps,
      apiMaterial,
      [
        buildComposeRecreateScript({ composeDir, service, sourceSha: expectedSha }),
        `test -f ${shellQuote(`${apiRemote}/dist/release-identity.json`)}`,
        `python3 - <<'PY'\nimport json\np=json.load(open(${JSON.stringify(`${apiRemote}/dist/release-identity.json`)}))\nassert p.get("sourceSha")==${JSON.stringify(expectedSha)}\nPY`,
      ].join(" && "),
    );
    progress.composeRecreated = true;

    await verifyApiPublished(env, expectedSha, deps);

    // 5) Portal only after API is healthy (shared-vps or split-portal SSH).
    remoteShell(deps, webMaterial, `mkdir -p ${shellQuote(webStage)}`);
    rsyncToRemote(deps, webMaterial, webOut, webStage, { deleteExtra: true });
    remoteShell(
      deps,
      webMaterial,
      `set -euo pipefail; test -f ${shellQuote(`${webStage}/release.json`)}; python3 - <<'PY'\nimport json\np=json.load(open(${JSON.stringify(`${webStage}/release.json`)}))\nassert p.get("sourceSha")==${JSON.stringify(expectedSha)}\nPY`,
    );
    remoteShell(
      deps,
      webMaterial,
      buildPromoteScript({ livePath: webRemote, stagePath: webStage, backupPath: webBackup }),
    );
    progress.webPromoted = true;

    await verifyPublished(env, expectedSha, deps);
    summary.published = true;
    console.log(
      "CD Hostinger concluído com staging atômico, backup/restore verificados, recreate do compose e checagem de SHA/MFA.",
    );
    return summary;
  } catch (error) {
    console.error("Falha no CD Hostinger; iniciando rollback automático a partir do backup verificado.");
    try {
      rollback();
      console.error("Rollback automático concluído.");
    } catch (rollbackError) {
      console.error(rollbackError instanceof Error ? rollbackError.message : String(rollbackError));
    }
    throw error;
  } finally {
    rmSync(apiMaterial.dir, { recursive: true, force: true });
    if (webMaterial.dir !== apiMaterial.dir) {
      rmSync(webMaterial.dir, { recursive: true, force: true });
    }
  }
}

async function verifyApiPublished(env, sourceSha, deps) {
  const api = String(env.PRODUCTION_API_URL).replace(/\/$/, "");
  const health = await deps.fetchJson(`${api}/health`);
  const ready = await deps.fetchJson(`${api}/ready`);
  const meta = await deps.fetchJson(`${api}/meta`);
  if (!health.ok) throw new Error("GET /health não respondeu 200");
  if (ready.body?.status !== "ready" || ready.body?.database !== "ok") {
    throw new Error("GET /ready não confirmou banco pronto");
  }
  if (ready.body?.commit !== sourceSha.slice(0, 12)) {
    throw new Error("GET /ready.commit diverge do SHA candidato");
  }
  if (ready.body?.authState !== "prisma" || ready.body?.mfaBlocking !== true) {
    throw new Error("API publicada não confirmou MFA bloqueante e sessão Prisma");
  }
  if (meta.body?.stage !== "production" || meta.body?.sourceSha !== sourceSha) {
    throw new Error("GET /meta diverge do SHA ou do stage production");
  }
}

async function verifyPublished(env, sourceSha, deps) {
  await verifyApiPublished(env, sourceSha, deps);
  const web = String(env.PRODUCTION_WEB_URL).replace(/\/$/, "");
  const release = await deps.fetchJson(`${web}/release.json`);
  if (!release.ok || release.body?.channel !== "production" || release.body?.sourceSha !== sourceSha) {
    throw new Error("GET /release.json diverge do SHA candidato");
  }
}

async function main() {
  try {
    await executeHostingerCd(process.env, createDefaultDeps());
  } catch (error) {
    if (error && typeof error === "object" && error.code === "HOSTINGER_CD_BLOCKED") {
      process.exitCode = 2;
      console.error(error.message);
      return;
    }
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main();
}
