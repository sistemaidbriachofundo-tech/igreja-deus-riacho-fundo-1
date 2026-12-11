#!/usr/bin/env node
/**
 * Planeja o CD protegido até a Hostinger existente.
 * Dry-run por padrão. Não imprime valores de segredos.
 * Não altera DNS, não cria provedores e não abre Postgres/SSH root à internet.
 */

import { pathToFileURL } from "node:url";

export const REQUIRED_SECRET_NAMES = Object.freeze([
  "HOSTINGER_SSH_HOST",
  "HOSTINGER_SSH_USER",
  "HOSTINGER_SSH_PRIVATE_KEY",
  "HOSTINGER_SSH_KNOWN_HOSTS",
  "HOSTINGER_WEB_REMOTE_PATH",
  "HOSTINGER_API_REMOTE_PATH",
  "HOSTINGER_BACKUP_MARKER_PATH",
  "HOSTINGER_COMPOSE_DIR",
  "HOSTINGER_ALLOWED_REMOTE_PREFIXES",
]);

export const OPTIONAL_SECRET_NAMES = Object.freeze([
  "HOSTINGER_SSH_PORT",
  "HOSTINGER_COMPOSE_SERVICE_API",
  "HOSTINGER_WEB_SSH_HOST",
  "HOSTINGER_WEB_SSH_USER",
  "HOSTINGER_WEB_SSH_PRIVATE_KEY",
  "HOSTINGER_WEB_SSH_KNOWN_HOSTS",
  "HOSTINGER_WEB_SSH_PORT",
]);

export const REQUIRED_VARIABLE_NAMES = Object.freeze([
  "PRODUCTION_API_URL",
  "PRODUCTION_WEB_URL",
  "HOSTINGER_TOPOLOGY",
]);

export const PROTECTED_REMOTE_EXCLUDES = Object.freeze([
  ".env",
  ".env.*",
  "docker-compose.yml",
  "docker-compose.*.yml",
  "compose.yaml",
  "compose.*.yaml",
  "*.pem",
  "*.key",
  "data/",
  "postgres/",
  "backups/",
  ".cd-stage-*/",
  ".cd-bak-*/",
]);

export const PRODUCTION_REF = "refs/heads/production";

/**
 * @param {Record<string, string | undefined>} env
 * @param {{ artifactDir?: string; sourceSha?: string; migrationsRequired?: boolean }} [options]
 */
export function buildHostingerCdPlan(env, options = {}) {
  const mode = (env.HOSTINGER_CD_MODE ?? "dry-run").trim().toLowerCase();
  const confirm = (env.HOSTINGER_CD_CONFIRM ?? "").trim();
  const sourceSha = (options.sourceSha ?? env.SOURCE_SHA ?? env.GITHUB_SHA ?? "").trim();
  const artifactDir = (options.artifactDir ?? env.HOSTINGER_CD_ARTIFACT_DIR ?? "dist/prod").trim();
  const githubRef = (env.GITHUB_REF ?? "").trim();
  const hmlEvidenceSha = (env.HOSTINGER_HML_EVIDENCE_SHA ?? "").trim();
  const mfaAttestation = (env.HOSTINGER_CD_MFA_ATTESTATION ?? "").trim();
  const topology = (env.HOSTINGER_TOPOLOGY ?? "").trim().toLowerCase();
  const migrationsRequired =
    options.migrationsRequired === true ||
    (env.HOSTINGER_RELEASE_REQUIRES_MIGRATION ?? "").trim() === "1";

  const missingSecrets = REQUIRED_SECRET_NAMES.filter((name) => !String(env[name] ?? "").trim());
  const presentOptional = OPTIONAL_SECRET_NAMES.filter((name) => Boolean(String(env[name] ?? "").trim()));
  const missingVariables = REQUIRED_VARIABLE_NAMES.filter((name) => !String(env[name] ?? "").trim());
  const executeRequested = mode === "execute";
  const confirmOk = confirm === "DEPLOY";
  const refOk = githubRef === PRODUCTION_REF;
  const shaOk = /^[a-f0-9]{40}$/.test(sourceSha);
  const hmlOk = shaOk && hmlEvidenceSha === sourceSha;
  const mfaOk = mfaAttestation === "CONFIRMED";
  const topologyOk = topology === "shared-vps" || topology === "split-portal";
  const splitPortalNeedsWebSsh =
    topology === "split-portal" &&
    (!String(env.HOSTINGER_WEB_SSH_HOST ?? "").trim() ||
      !String(env.HOSTINGER_WEB_SSH_USER ?? "").trim() ||
      !String(env.HOSTINGER_WEB_SSH_PRIVATE_KEY ?? "").trim() ||
      !String(env.HOSTINGER_WEB_SSH_KNOWN_HOSTS ?? "").trim());

  const canExecute =
    executeRequested &&
    confirmOk &&
    refOk &&
    shaOk &&
    hmlOk &&
    mfaOk &&
    topologyOk &&
    !splitPortalNeedsWebSsh &&
    missingSecrets.length === 0 &&
    missingVariables.length === 0;

  /** @type {string[]} */
  const blockers = [];
  if (!shaOk) {
    blockers.push("Informe SOURCE_SHA ou GITHUB_SHA com 40 caracteres hex.");
  }
  if (missingVariables.length) {
    blockers.push(`Faltam variables: ${missingVariables.join(", ")}.`);
  }
  if (topology && !topologyOk) {
    blockers.push("HOSTINGER_TOPOLOGY deve ser shared-vps ou split-portal.");
  }
  if (executeRequested && !confirmOk) {
    blockers.push("HOSTINGER_CD_CONFIRM deve ser exatamente DEPLOY para executar.");
  }
  if (executeRequested && !refOk) {
    blockers.push(`GITHUB_REF deve ser ${PRODUCTION_REF} (também em workflow_dispatch).`);
  }
  if (executeRequested && missingSecrets.length) {
    blockers.push(`Faltam secrets do Environment production: ${missingSecrets.join(", ")}.`);
  }
  if (executeRequested && !hmlOk) {
    blockers.push("HOSTINGER_HML_EVIDENCE_SHA deve coincidir com o SHA candidato homologado.");
  }
  if (executeRequested && !mfaOk) {
    blockers.push("HOSTINGER_CD_MFA_ATTESTATION deve ser CONFIRMED (aprovação MFA do operador).");
  }
  if (executeRequested && splitPortalNeedsWebSsh) {
    blockers.push(
      "Topologia split-portal exige HOSTINGER_WEB_SSH_HOST/USER/PRIVATE_KEY/KNOWN_HOSTS (portal separado da VPS).",
    );
  }
  if (executeRequested && !canExecute) {
    blockers.push("Execução recusada até gates, secrets, HML, MFA e confirmação estarem completos.");
  }

  const steps = [
    "Conferir artefato production-candidate: release.json, web-out/release.json e api release-identity == GITHUB_SHA",
    "Exigir GITHUB_REF=refs/heads/production, Environment production, MFA do operador e evidência HML do mesmo SHA",
    "Validar caminhos remotos contra HOSTINGER_ALLOWED_REMOTE_PREFIXES (sem tocar fora da allowlist)",
    "Criar backup real (.cd-bak-<stamp>), gravar HOSTINGER_BACKUP_MARKER_PATH e verificar restore antes de promover",
    "Staging atômico da API (.cd-stage-<sha>) com excludes de configuração/persistência; promover só depois da checagem",
    migrationsRequired
      ? "Transportar migrations/apply.sql versionado, verificar sha256 na VPS e aplicar em transação única"
      : "Confirmar release sem migrationsRequired; recusar SQL remoto sem bundle versionado no artefato",
    "docker compose no HOSTINGER_COMPOSE_DIR com recreate; comprovar que o container carrega o SHA novo",
    "Staging/promote do portal (shared-vps no mesmo SSH ou split-portal com SSH do portal) só após API saudável",
    "Verificar /health, /ready (MFA bloqueante), /meta e /release.json com igualdade de SHA",
    "Em falha após backup: rollback automático a partir de .cd-bak-<stamp> (web e API) e recreate do compose",
  ];

  return {
    channel: "hostinger-cd",
    mode: canExecute ? "execute" : "dry-run",
    executeRequested,
    canExecute,
    sourceSha: sourceSha || null,
    artifactDir,
    githubRef: githubRef || null,
    topology: topologyOk ? topology : null,
    migrationsRequired,
    dnsCutover: false,
    seedOnBoot: false,
    pullRequestTarget: false,
    publicPrivilegedRunner: false,
    protectedRemoteExcludes: [...PROTECTED_REMOTE_EXCLUDES],
    requiredSecretNames: [...REQUIRED_SECRET_NAMES],
    optionalSecretNames: [...OPTIONAL_SECRET_NAMES],
    requiredVariableNames: [...REQUIRED_VARIABLE_NAMES],
    missingSecrets,
    missingVariables,
    presentOptionalSecretNames: presentOptional,
    steps,
    blockers,
    provisioning: {
      once: [
        "Criar Environment GitHub `production` com required reviewers",
        "Cadastrar secrets apenas com os nomes listados (valores só no Environment, nunca no git)",
        "Pin de HOSTINGER_SSH_KNOWN_HOSTS (e WEB_* em split-portal); sem StrictHostKeyChecking=accept-new",
        "Restringir a chave SSH a um usuário de deploy sem root e sem Postgres exposto",
        "Definir HOSTINGER_ALLOWED_REMOTE_PREFIXES e HOSTINGER_COMPOSE_DIR alinhados à topologia existente",
        "Garantir que o runner deste job só rode em refs/heads/production após promote-ready",
      ],
      reusableExecutorHint:
        "A issue #216 registrou publicação pelo worker local Marques. Esse executor autorizado pode concluir o primeiro provisionamento se os secrets ainda não existirem no Environment.",
      doNotExecuteUntilHardened: true,
    },
  };
}

function main() {
  const plan = buildHostingerCdPlan(process.env);
  process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
  if (plan.executeRequested && !plan.canExecute) process.exitCode = 2;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main();
}
