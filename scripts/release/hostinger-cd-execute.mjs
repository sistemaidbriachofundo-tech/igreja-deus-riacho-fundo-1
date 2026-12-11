#!/usr/bin/env node
/**
 * Executa o CD Hostinger somente após o plano autorizar.
 * Dry-run por padrão: imprime o plano e encerra sem SSH.
 * Nunca registra o conteúdo de chaves, dumps ou SQL com dados pessoais.
 */

import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { buildHostingerCdPlan } from "./hostinger-cd-plan.mjs";

function readReleaseSha(artifactDir) {
  const releasePath = join(artifactDir, "release.json");
  if (!existsSync(releasePath)) throw new Error(`Artefato ausente: ${releasePath}`);
  const release = JSON.parse(readFileSync(releasePath, "utf8"));
  const sourceSha = String(release.sourceSha ?? "");
  if (!/^[a-f0-9]{40}$/.test(sourceSha)) throw new Error("release.json.sourceSha inválido");
  return { release, sourceSha };
}

function writeKeyMaterial(env) {
  const dir = mkdtempSync(join(tmpdir(), "idbrf-hostinger-cd-"));
  const keyPath = join(dir, "deploy_key");
  const knownHostsPath = join(dir, "known_hosts");
  writeFileSync(keyPath, `${String(env.HOSTINGER_SSH_PRIVATE_KEY).trim()}\n`, { mode: 0o600 });
  if (String(env.HOSTINGER_SSH_KNOWN_HOSTS ?? "").trim()) {
    writeFileSync(knownHostsPath, `${String(env.HOSTINGER_SSH_KNOWN_HOSTS).trim()}\n`, { mode: 0o600 });
  }
  return { dir, keyPath, knownHostsPath };
}

function sshBase(env, keyPath, knownHostsPath) {
  const port = String(env.HOSTINGER_SSH_PORT ?? "22").trim() || "22";
  const args = [
    "-i", keyPath,
    "-p", port,
    "-o", "BatchMode=yes",
    "-o", "IdentitiesOnly=yes",
    "-o", "StrictHostKeyChecking=yes",
  ];
  if (existsSync(knownHostsPath)) {
    args.push("-o", `UserKnownHostsFile=${knownHostsPath}`);
  }
  return args;
}

function run(command, args, options = {}) {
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
}

function remoteShell(env, keyPath, knownHostsPath, remoteCommand) {
  const target = `${env.HOSTINGER_SSH_USER}@${env.HOSTINGER_SSH_HOST}`;
  return run("ssh", [...sshBase(env, keyPath, knownHostsPath), target, remoteCommand]);
}

function publishTree(env, keyPath, knownHostsPath, localDir, remotePath) {
  const target = `${env.HOSTINGER_SSH_USER}@${env.HOSTINGER_SSH_HOST}:${remotePath}/`;
  run("rsync", [
    "-az",
    "--delete",
    "-e", `ssh ${sshBase(env, keyPath, knownHostsPath).join(" ")}`,
    `${localDir}/`,
    target,
  ]);
}

async function verifyPublished(env, sourceSha) {
  const api = String(env.PRODUCTION_API_URL).replace(/\/$/, "");
  const web = String(env.PRODUCTION_WEB_URL).replace(/\/$/, "");
  const options = { redirect: "error", signal: AbortSignal.timeout(20_000) };
  const [health, ready, meta, release] = await Promise.all([
    fetch(`${api}/health`, options),
    fetch(`${api}/ready`, options),
    fetch(`${api}/meta`, options),
    fetch(`${web}/release.json`, options),
  ]);
  if (!health.ok) throw new Error("GET /health não respondeu 200");
  const readyBody = ready.ok ? await ready.json() : null;
  const metaBody = meta.ok ? await meta.json() : null;
  const releaseBody = release.ok ? await release.json() : null;
  if (readyBody?.status !== "ready" || readyBody?.database !== "ok") {
    throw new Error("GET /ready não confirmou banco pronto");
  }
  if (readyBody?.commit !== sourceSha.slice(0, 12)) {
    throw new Error("GET /ready.commit diverge do SHA candidato");
  }
  if (metaBody?.stage !== "production" || metaBody?.sourceSha !== sourceSha) {
    throw new Error("GET /meta diverge do SHA ou do stage production");
  }
  if (releaseBody?.channel !== "production" || releaseBody?.sourceSha !== sourceSha) {
    throw new Error("GET /release.json diverge do SHA candidato");
  }
}

async function main() {
  const artifactDir = (process.env.HOSTINGER_CD_ARTIFACT_DIR ?? "dist/prod").trim();
  const { sourceSha } = readReleaseSha(artifactDir);
  const plan = buildHostingerCdPlan(process.env, { artifactDir, sourceSha });
  process.stdout.write(`${JSON.stringify({ ...plan, artifactVerified: true }, null, 2)}\n`);

  if (!plan.canExecute) {
    console.log("Dry-run concluído. Nenhuma conexão SSH foi aberta e nenhum arquivo remoto foi alterado.");
    if (plan.executeRequested) process.exitCode = 2;
    return;
  }

  if (String(process.env.SEED_ON_BOOT ?? "") === "1") {
    throw new Error("SEED_ON_BOOT=1 é proibido no CD de produção");
  }

  const webOut = join(artifactDir, "web-out");
  const apiDist = join(artifactDir, "api");
  if (!existsSync(webOut) || !existsSync(apiDist)) {
    throw new Error("Artefato incompleto: web-out/ e api/ são obrigatórios");
  }

  const material = writeKeyMaterial(process.env);
  try {
    const backupMarker = String(process.env.HOSTINGER_BACKUP_MARKER_PATH ?? "").trim();
    if (backupMarker) {
      remoteShell(
        process.env,
        material.keyPath,
        material.knownHostsPath,
        `test -s ${JSON.stringify(backupMarker)}`,
      );
    } else {
      console.log("HOSTINGER_BACKUP_MARKER_PATH ausente: a checagem de marcador de backup foi pulada.");
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const webRemote = String(process.env.HOSTINGER_WEB_REMOTE_PATH).trim();
    const apiRemote = String(process.env.HOSTINGER_API_REMOTE_PATH).trim();
    remoteShell(
      process.env,
      material.keyPath,
      material.knownHostsPath,
      `mkdir -p ${JSON.stringify(`${webRemote}.bak-${stamp}`)} ${JSON.stringify(`${apiRemote}.bak-${stamp}`)} && cp -a ${JSON.stringify(webRemote)}/. ${JSON.stringify(`${webRemote}.bak-${stamp}`)}/ && cp -a ${JSON.stringify(apiRemote)}/. ${JSON.stringify(`${apiRemote}.bak-${stamp}`)}/`,
    );

    publishTree(process.env, material.keyPath, material.knownHostsPath, webOut, webRemote);
    publishTree(process.env, material.keyPath, material.knownHostsPath, apiDist, apiRemote);

    const service = String(process.env.HOSTINGER_COMPOSE_SERVICE_API ?? "idbrf-prod").trim() || "idbrf-prod";
    remoteShell(
      process.env,
      material.keyPath,
      material.knownHostsPath,
      `docker compose restart ${JSON.stringify(service)}`,
    );

    const sqlPath = String(process.env.HOSTINGER_ADDITIVE_SQL_PATH ?? "").trim();
    if (sqlPath) {
      if (!existsSync(sqlPath)) throw new Error(`SQL aditivo ausente: ${sqlPath}`);
      remoteShell(
        process.env,
        material.keyPath,
        material.knownHostsPath,
        `set -euo pipefail; test -n "\${PRODUCTION_DATABASE_URL:-}"; psql "$PRODUCTION_DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction -f ${JSON.stringify(sqlPath)}`,
      );
    }

    await verifyPublished(process.env, sourceSha);
    console.log("CD Hostinger concluído com verificação de SHA, health, ready, meta e release.json.");
  } finally {
    spawnSync("rm", ["-rf", material.dir], { stdio: "ignore" });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
