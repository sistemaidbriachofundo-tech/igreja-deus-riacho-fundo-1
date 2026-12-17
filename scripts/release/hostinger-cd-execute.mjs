#!/usr/bin/env node
/**
 * Executa o CD Hostinger somente após o plano autorizar.
 * Dry-run por padrão. Staging por releases/ + symlink atômico.
 * Backup Postgres via helper remoto (sem credencial no CI).
 * Rollback com validação de SHA/health. Sem restore automático do dump em prod.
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
  if (!allowed) throw new Error(`Caminho remoto fora da allowlist: ${normalized}`);
  return normalized;
}

export function sha256Text(text) {
  return createHash("sha256").update(String(text)).digest("hex");
}

export function sha256File(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

export function computeArtifactDigest(artifactDir) {
  const files = [
    "release.json",
    "web-out/release.json",
    "api/dist/release-identity.json",
    "migrations/manifest.json",
    "migrations/apply.sql",
    "migrations/schema.prisma",
  ];
  const hash = createHash("sha256");
  for (const rel of files) {
    hash.update(rel);
    hash.update("\0");
    hash.update(readFileSync(join(artifactDir, rel)));
    hash.update("\0");
  }
  return hash.digest("hex");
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
  const webRelease = JSON.parse(readFileSync(join(artifactDir, "web-out", "release.json"), "utf8"));
  if (webRelease.sourceSha !== expectedSha) {
    throw new Error("web-out/release.json.sourceSha diverge do SHA candidato");
  }
  const apiIdentity = JSON.parse(
    readFileSync(join(artifactDir, "api", "dist", "release-identity.json"), "utf8"),
  );
  if (apiIdentity.sourceSha !== expectedSha) {
    throw new Error("api release-identity.sourceSha diverge do SHA candidato");
  }

  const migrationsManifestPath = join(artifactDir, "migrations", "manifest.json");
  const applySqlPath = join(artifactDir, "migrations", "apply.sql");
  const schemaPath = join(artifactDir, "migrations", "schema.prisma");
  if (!existsSync(migrationsManifestPath)) {
    throw new Error("Pacote obrigatório ausente: migrations/manifest.json");
  }
  if (!existsSync(applySqlPath)) {
    throw new Error("Pacote obrigatório ausente: migrations/apply.sql");
  }
  if (!existsSync(schemaPath)) {
    throw new Error("Pacote obrigatório ausente: migrations/schema.prisma");
  }
  const manifestBytes = readFileSync(migrationsManifestPath);
  const manifestSha256 = sha256File(migrationsManifestPath);
  const migrationsManifest = JSON.parse(manifestBytes.toString("utf8"));
  if (migrationsManifest.migrationsRequired !== true) {
    throw new Error("migrations/manifest.json deve declarar migrationsRequired=true");
  }
  if (migrationsManifest.sourceSha !== expectedSha) {
    throw new Error("migrations/manifest.sourceSha diverge do SHA candidato");
  }
  if (root.release.migrationsRequired !== true) {
    throw new Error("release.json.migrationsRequired deve ser true (guard não desligável)");
  }
  if (!/^[a-f0-9]{64}$/.test(String(root.release.migrationsManifestSha256 ?? ""))) {
    throw new Error("release.json.migrationsManifestSha256 é obrigatório");
  }
  if (root.release.migrationsManifestSha256 !== manifestSha256) {
    throw new Error("release.json.migrationsManifestSha256 diverge do manifest empacotado");
  }
  const applySqlSha256 = sha256File(applySqlPath);
  if (migrationsManifest.applySqlSha256 !== applySqlSha256) {
    throw new Error("apply.sql diverge do manifesto");
  }
  if (migrationsManifest.schemaSha256 !== sha256File(schemaPath)) {
    throw new Error("schema.prisma diverge do manifesto");
  }
  if (!existsSync(join(artifactDir, "migrations", "prisma", "migration_lock.toml"))) {
    throw new Error("Pacote incompleto: migrations/prisma/migration_lock.toml");
  }

  return {
    rootRelease: root.release,
    webRelease,
    apiIdentity,
    migrationsManifest,
    manifestSha256,
    migrationsRequired: true,
    artifactDigest: computeArtifactDigest(artifactDir),
  };
}

const PINNED_KNOWN_HOST = /^(?:\|1\|[A-Za-z0-9+/]+=*\|[A-Za-z0-9+/]+=*|[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?) (?:ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp256|ecdsa-sha2-nistp384|ecdsa-sha2-nistp521) [A-Za-z0-9+/=]+$/;

/** Rejeita curinga e known_hosts vazio. Cada linha precisa de host exato ou hash |1|. */
export function assertPinnedKnownHosts(value) {
  const text = String(value ?? "");
  if (!text.trim() || /StrictHostKeyChecking\s*=\s*no|\/dev\/null|\*|\?/.test(text)) {
    throw new Error("known_hosts precisa ser pinado, sem curinga");
  }
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
  if (!lines.length || lines.some((line) => !PINNED_KNOWN_HOST.test(line))) {
    throw new Error("known_hosts precisa ter host exato ou hash |1| e uma chave pública");
  }
}

/** O stage com --delete não pode ser o current vivo nem ficar dentro dele. */
export function assertStagingTarget(stagePath, livePath) {
  const stage = String(stagePath ?? "");
  const live = String(livePath ?? "");
  if (!stage || !live || stage === live || live.startsWith(`${stage}/`) || stage.startsWith(`${live}/`)) {
    throw new Error("o stage não pode coincidir com o destino vivo");
  }
}

export function writeKeyMaterial(env, { web = false } = {}) {
  const hostKey = web && String(env.HOSTINGER_WEB_SSH_HOST ?? "").trim() ? "HOSTINGER_WEB_SSH" : "HOSTINGER_SSH";
  const privateKey = String(env[`${hostKey}_PRIVATE_KEY`] ?? "").trim();
  const knownHosts = String(env[`${hostKey}_KNOWN_HOSTS`] ?? "").trim();
  if (!privateKey) throw new Error(`${hostKey}_PRIVATE_KEY ausente`);
  assertPinnedKnownHosts(knownHosts);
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

function scpRecursiveToRemote(deps, material, localDir, remoteDir) {
  remoteShell(deps, material, `mkdir -p ${shellQuote(remoteDir)}`);
  return deps.run("scp", [
    ...sshBase(material),
    "-r",
    `${localDir}/.`,
    `${material.user}@${material.host}:${remoteDir}/`,
  ]);
}

/** Tree backup still used for release trees; Postgres uses the remote helper. */
export function buildTreeBackupScript({ livePath, backupPath, stamp, sourceSha }) {
  return [
    "set -euo pipefail",
    `LIVE=${shellQuote(livePath)}`,
    `BAK=${shellQuote(backupPath)}`,
    "mkdir -p \"$BAK\"",
    "if [ -L \"$LIVE\" ]; then cp -P \"$LIVE\" \"$BAK/current.link\"; TARGET=$(readlink -f \"$LIVE\" || true); if [ -n \"$TARGET\" ] && [ -d \"$TARGET\" ]; then cp -a \"$TARGET\"/. \"$BAK/tree\"/; fi; elif [ -d \"$LIVE\" ]; then cp -a \"$LIVE\"/. \"$BAK/tree\"/; else mkdir -p \"$LIVE\"; fi",
    `printf '%s\\n' ${shellQuote(`${stamp}:${sourceSha}`)} > \"$BAK/.cd-restore-sentinel\"`,
    "test -s \"$BAK/.cd-restore-sentinel\"",
  ].join(" && ");
}

export function buildDbBackupHelperScript({
  helperPath,
  sourceSha,
  stamp,
  receiptPath,
}) {
  return [
    "set -euo pipefail",
    `HELPER=${shellQuote(helperPath)}`,
    "test -x \"$HELPER\"",
    `RECEIPT=${shellQuote(receiptPath)}`,
    "mkdir -p \"$(dirname \"$RECEIPT\")\"",
    `"$HELPER" --source-sha ${shellQuote(sourceSha)} --stamp ${shellQuote(stamp)} --receipt "$RECEIPT"`,
    "test -s \"$RECEIPT\"",
    `python3 - <<'PY'\nimport json\nr=json.load(open(${JSON.stringify(receiptPath)}))\nassert r.get("sourceSha")==${JSON.stringify(sourceSha)}\nassert r.get("stamp")==${JSON.stringify(stamp)}\nassert r.get("window")==${JSON.stringify(stamp)}\nassert r.get("isolatedRestoreOk") is True\nassert r.get("restoredOntoProduction") is False\nassert isinstance(r.get("dumpSha256"), str) and len(r["dumpSha256"])==64\nassert str(r.get("isolatedDb","")).startswith("idbrf_cd_restore_")\nPY`,
  ].join(" && ");
}

/**
 * Atomic symlink promote: releases/<sha> prepared, then ln -sfn + mv -Tf on current.
 * Shared config stays outside the release tree.
 */
export function buildPromoteScript({
  currentLinkPath,
  releasesRoot,
  stagePath,
  sourceSha,
  sharedDir,
}) {
  const releasePath = `${releasesRoot}/${sourceSha}`;
  return [
    "set -euo pipefail",
    `CURRENT=${shellQuote(currentLinkPath)}`,
    `RELEASES=${shellQuote(releasesRoot)}`,
    `STAGE=${shellQuote(stagePath)}`,
    `RELEASE=${shellQuote(releasePath)}`,
    `SHARED=${shellQuote(sharedDir || "")}`,
    "test -d \"$STAGE\"",
    "mkdir -p \"$RELEASES\"",
    "rm -rf \"$RELEASE\"",
    "mkdir -p \"$RELEASE\"",
    "cp -a \"$STAGE\"/. \"$RELEASE\"/",
    "if [ -n \"$SHARED\" ] && [ -d \"$SHARED\" ]; then",
    "  for path in \"$SHARED\"/.env \"$SHARED\"/.env.* \"$SHARED\"/.htaccess; do",
    "    if [ -e \"$path\" ]; then cp -a \"$path\" \"$RELEASE/$(basename \"$path\")\"; fi",
    "  done",
    "  if [ -d \"$SHARED/.well-known\" ]; then rm -rf \"$RELEASE/.well-known\"; cp -a \"$SHARED/.well-known\" \"$RELEASE/.well-known\"; fi",
    "fi",
    "TMP_LINK=\"${CURRENT}.new\"",
    "ln -sfn \"$RELEASE\" \"$TMP_LINK\"",
    "mv -Tf \"$TMP_LINK\" \"$CURRENT\"",
    "test -L \"$CURRENT\"",
    "test \"$(readlink -f \"$CURRENT\")\" = \"$(readlink -f \"$RELEASE\")\"",
    "rm -rf \"$STAGE\"",
  ].join("\n");
}

export function buildRollbackScript({
  currentLinkPath,
  backupPath,
  previousReleasePath,
}) {
  return [
    "set -euo pipefail",
    `CURRENT=${shellQuote(currentLinkPath)}`,
    `BAK=${shellQuote(backupPath)}`,
    `PREV=${shellQuote(previousReleasePath || "")}`,
    "if [ -n \"$PREV\" ] && [ -d \"$PREV\" ]; then",
    "  TMP_LINK=\"${CURRENT}.rollback\"",
    "  ln -sfn \"$PREV\" \"$TMP_LINK\"",
    "  mv -Tf \"$TMP_LINK\" \"$CURRENT\"",
    "elif [ -f \"$BAK/current.link\" ]; then",
    "  TARGET=$(readlink -f \"$BAK/current.link\" || true)",
    "  if [ -n \"$TARGET\" ] && [ -d \"$TARGET\" ]; then ln -sfn \"$TARGET\" \"${CURRENT}.rollback\"; mv -Tf \"${CURRENT}.rollback\" \"$CURRENT\"; fi",
    "elif [ -d \"$BAK/tree\" ]; then",
    "  rm -rf \"${CURRENT}.cd-failed\"",
    "  if [ -e \"$CURRENT\" ]; then mv \"$CURRENT\" \"${CURRENT}.cd-failed\"; fi",
    "  mkdir -p \"$CURRENT\"",
    "  cp -a \"$BAK/tree\"/. \"$CURRENT\"/",
    "  rm -rf \"${CURRENT}.cd-failed\"",
    "else",
    "  echo \"backup insuficiente para rollback\" >&2",
    "  exit 1",
    "fi",
    "test -e \"$CURRENT\"",
  ].join("\n");
}

export function buildComposeRecreateScript({
  composeDir,
  service,
  sourceSha,
  currentLinkPath,
  containerIdentityPath = "/app/apps/api/dist/release-identity.json",
}) {
  const readIdentity = "const fs=require('fs'); const body=JSON.parse(fs.readFileSync(process.argv[1],'utf8')); process.stdout.write(String(body.sourceSha||''));";
  return [
    "set -euo pipefail",
    `COMPOSE_DIR=${shellQuote(composeDir)}`,
    `SERVICE=${shellQuote(service)}`,
    `HOST_IDENTITY=${shellQuote(`${currentLinkPath}/dist/release-identity.json`)}`,
    `CONTAINER_IDENTITY=${shellQuote(containerIdentityPath)}`,
    `EXPECTED=${shellQuote(sourceSha)}`,
    "test -f \"$HOST_IDENTITY\"",
    "docker compose --project-directory \"$COMPOSE_DIR\" up -d --force-recreate --no-deps \"$SERVICE\"",
    "docker compose --project-directory \"$COMPOSE_DIR\" ps --status running --services | grep -Fx \"$SERVICE\"",
    `shown=$(docker compose --project-directory "$COMPOSE_DIR" exec -T "$SERVICE" node -e ${shellQuote(readIdentity)} "$CONTAINER_IDENTITY")`,
    "test \"$shown\" = \"$EXPECTED\"",
  ].join("\n");
}

export function buildMigrateHelperScript({
  helperPath,
  bundleDir,
  sourceSha,
  manifestSha,
}) {
  return [
    "set -euo pipefail",
    `HELPER=${shellQuote(helperPath)}`,
    "test -x \"$HELPER\"",
    `"$HELPER" --bundle-dir ${shellQuote(bundleDir)} --source-sha ${shellQuote(sourceSha)} --manifest-sha ${shellQuote(manifestSha)}`,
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
  const plan = buildHostingerCdPlan(
    { ...env, HOSTINGER_LOCAL_ARTIFACT_DIGEST: consistency.artifactDigest },
    {
      artifactDir,
      sourceSha: expectedSha,
      artifactDigest: consistency.artifactDigest,
      migrationsRequired: true,
    },
  );

  const summary = {
    ...plan,
    artifactVerified: true,
    manifestsAligned: true,
    artifactDigest: consistency.artifactDigest,
    rollbackPerformed: false,
    dbBackupVerified: false,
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
  const migrationsDir = join(artifactDir, "migrations");
  if (!existsSync(webOut) || !existsSync(apiDist)) {
    throw new Error("Artefato incompleto: web-out/ e api/ são obrigatórios");
  }

  const prefixes = String(env.HOSTINGER_ALLOWED_REMOTE_PREFIXES);
  const webCurrent = assertAllowedRemotePath(env.HOSTINGER_WEB_REMOTE_PATH, prefixes);
  const apiCurrent = assertAllowedRemotePath(env.HOSTINGER_API_REMOTE_PATH, prefixes);
  const apiReleases = assertAllowedRemotePath(env.HOSTINGER_API_RELEASES_ROOT, prefixes);
  const webReleases = assertAllowedRemotePath(env.HOSTINGER_WEB_RELEASES_ROOT, prefixes);
  const backupMarker = assertAllowedRemotePath(env.HOSTINGER_BACKUP_MARKER_PATH, prefixes);
  const composeDir = assertAllowedRemotePath(env.HOSTINGER_COMPOSE_DIR, prefixes);
  const dbHelper = assertAllowedRemotePath(env.HOSTINGER_DB_BACKUP_HELPER, prefixes);
  const migrateHelper = assertAllowedRemotePath(env.HOSTINGER_MIGRATE_HELPER, prefixes);
  const apiShared = String(env.HOSTINGER_API_SHARED_DIR ?? "").trim()
    ? assertAllowedRemotePath(env.HOSTINGER_API_SHARED_DIR, prefixes)
    : "";
  const webShared = String(env.HOSTINGER_WEB_SHARED_DIR ?? "").trim()
    ? assertAllowedRemotePath(env.HOSTINGER_WEB_SHARED_DIR, prefixes)
    : "";
  const service = String(env.HOSTINGER_COMPOSE_SERVICE_API ?? "idbrf-prod").trim() || "idbrf-prod";
  const stamp = deps.nowIso().replace(/[:.]/g, "-");
  const apiBackup = `${apiReleases}/.cd-bak-${stamp}`;
  const webBackup = `${webReleases}/.cd-bak-${stamp}`;
  const apiStage = `${apiReleases}/.cd-stage-${expectedSha}`;
  const webStage = `${webReleases}/.cd-stage-${expectedSha}`;
  const remoteMigrationBundle = `/tmp/idbrf-migrations-${expectedSha}`;
  const dbReceipt = `${backupMarker}.pg.json`;

  const apiMaterial = writeKeyMaterial(env, { web: false });
  const webMaterial =
    plan.topology === "split-portal" ? writeKeyMaterial(env, { web: true }) : apiMaterial;

  /** @type {{ previousApiRelease: string; previousWebRelease: string; apiBackup: boolean; webBackup: boolean; dbBackup: boolean; apiPromoted: boolean; webPromoted: boolean; composeRecreated: boolean }} */
  const progress = {
    previousApiRelease: "",
    previousWebRelease: "",
    apiBackup: false,
    webBackup: false,
    dbBackup: false,
    apiPromoted: false,
    webPromoted: false,
    composeRecreated: false,
  };

  const rollback = async () => {
    const errors = [];
    try {
      if (progress.webBackup || progress.webPromoted) {
        remoteShell(
          deps,
          webMaterial,
          buildRollbackScript({
            currentLinkPath: webCurrent,
            backupPath: webBackup,
            previousReleasePath: progress.previousWebRelease,
          }),
        );
      }
    } catch (error) {
      errors.push(`web:${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      if (progress.apiBackup || progress.apiPromoted) {
        remoteShell(
          deps,
          apiMaterial,
          buildRollbackScript({
            currentLinkPath: apiCurrent,
            backupPath: apiBackup,
            previousReleasePath: progress.previousApiRelease,
          }),
        );
        if (progress.composeRecreated || progress.apiPromoted) {
          const rollbackSha = progress.previousApiRelease
            ? progress.previousApiRelease.split("/").pop()
            : "rollback";
          remoteShell(
            deps,
            apiMaterial,
            buildComposeRecreateScript({
              composeDir,
              service,
              sourceSha: rollbackSha && /^[a-f0-9]{40}$/.test(rollbackSha) ? rollbackSha : expectedSha,
              currentLinkPath: apiCurrent,
              containerIdentityPath: String(env.HOSTINGER_CONTAINER_RELEASE_IDENTITY ?? "").trim()
                || "/app/apps/api/dist/release-identity.json",
            }),
          );
          if (progress.previousApiRelease && /^[a-f0-9]{40}$/.test(String(rollbackSha))) {
            await verifyApiPublished(env, String(rollbackSha), deps);
          }
        }
      }
    } catch (error) {
      errors.push(`api:${error instanceof Error ? error.message : String(error)}`);
    }
    summary.rollbackPerformed = true;
    if (errors.length) throw new Error(`Rollback parcial com erros: ${errors.join(" | ")}`);
  };

  try {
    progress.previousApiRelease = remoteShell(
      deps,
      apiMaterial,
      `readlink -f ${shellQuote(apiCurrent)} 2>/dev/null || true`,
    ).trim();
    progress.previousWebRelease = remoteShell(
      deps,
      webMaterial,
      `readlink -f ${shellQuote(webCurrent)} 2>/dev/null || true`,
    ).trim();

    // 1) Postgres backup + isolated restore via operator helper (no DB secret in CI).
    remoteShell(
      deps,
      apiMaterial,
      buildDbBackupHelperScript({
        helperPath: dbHelper,
        sourceSha: expectedSha,
        stamp,
        receiptPath: dbReceipt,
      }),
    );
    progress.dbBackup = true;
    summary.dbBackupVerified = true;

    // 2) Tree backups of current releases (for symlink rollback).
    remoteShell(
      deps,
      apiMaterial,
      buildTreeBackupScript({
        livePath: apiCurrent,
        backupPath: apiBackup,
        stamp,
        sourceSha: expectedSha,
      }),
    );
    progress.apiBackup = true;
    remoteShell(
      deps,
      webMaterial,
      buildTreeBackupScript({
        livePath: webCurrent,
        backupPath: webBackup,
        stamp,
        sourceSha: expectedSha,
      }),
    );
    progress.webBackup = true;
    remoteShell(
      deps,
      apiMaterial,
      `printf '%s\\n' ${shellQuote(
        JSON.stringify({
          stamp,
          sourceSha: expectedSha,
          dbReceipt,
          apiBackup,
          webBackup,
          previousApiRelease: progress.previousApiRelease,
          previousWebRelease: progress.previousWebRelease,
        }),
      )} > ${shellQuote(backupMarker)}`,
    );

    // 3) Stage API into releases staging dir (never rsync --delete into live/current).
    assertStagingTarget(apiStage, apiCurrent);
    assertStagingTarget(webStage, webCurrent);
    remoteShell(deps, apiMaterial, `mkdir -p ${shellQuote(apiStage)}`);
    rsyncToRemote(deps, apiMaterial, apiDist, apiStage, { deleteExtra: true });

    // 4) Transport migrations bundle and apply via remote helper (Prisma + additive).
    scpRecursiveToRemote(deps, apiMaterial, migrationsDir, remoteMigrationBundle);
    remoteShell(
      deps,
      apiMaterial,
      buildMigrateHelperScript({
        helperPath: migrateHelper,
        bundleDir: remoteMigrationBundle,
        sourceSha: expectedSha,
        manifestSha: consistency.manifestSha256,
      }),
    );
    remoteShell(deps, apiMaterial, `rm -rf ${shellQuote(remoteMigrationBundle)}`);

    // 5) Atomic symlink promote for API, then compose recreate proving SHA.
    remoteShell(
      deps,
      apiMaterial,
      buildPromoteScript({
        currentLinkPath: apiCurrent,
        releasesRoot: apiReleases,
        stagePath: apiStage,
        sourceSha: expectedSha,
        sharedDir: apiShared,
      }),
    );
    progress.apiPromoted = true;
    remoteShell(
      deps,
      apiMaterial,
      buildComposeRecreateScript({
        composeDir,
        service,
        sourceSha: expectedSha,
        currentLinkPath: apiCurrent,
        containerIdentityPath: String(env.HOSTINGER_CONTAINER_RELEASE_IDENTITY ?? "").trim()
          || "/app/apps/api/dist/release-identity.json",
      }),
    );
    progress.composeRecreated = true;
    await verifyApiPublished(env, expectedSha, deps);

    // 6) Portal only after API is healthy.
    remoteShell(deps, webMaterial, `mkdir -p ${shellQuote(webStage)}`);
    rsyncToRemote(deps, webMaterial, webOut, webStage, { deleteExtra: true });
    remoteShell(
      deps,
      webMaterial,
      buildPromoteScript({
        currentLinkPath: webCurrent,
        releasesRoot: webReleases,
        stagePath: webStage,
        sourceSha: expectedSha,
        sharedDir: webShared,
      }),
    );
    progress.webPromoted = true;

    await verifyPublished(env, expectedSha, deps);
    summary.published = true;
    console.log(
      "CD Hostinger concluído: backup Postgres isolado, migrations versionadas, promote por symlink e checagem SHA/MFA.",
    );
    return summary;
  } catch (error) {
    console.error("Falha no CD Hostinger; iniciando rollback automático (sem restore do dump em produção).");
    try {
      await rollback();
      console.error("Rollback automático concluído e validado quando possível.");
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
