#!/usr/bin/env node
/**
 * Planeja o CD protegido até a Hostinger existente.
 * Dry-run por padrão. Não imprime valores de segredos.
 */

import { pathToFileURL } from "node:url";

export const REQUIRED_SECRET_NAMES = Object.freeze([
  "HOSTINGER_SSH_HOST",
  "HOSTINGER_SSH_USER",
  "HOSTINGER_SSH_PRIVATE_KEY",
  "HOSTINGER_SSH_KNOWN_HOSTS",
  "HOSTINGER_WEB_REMOTE_PATH",
  "HOSTINGER_API_REMOTE_PATH",
  "HOSTINGER_API_RELEASES_ROOT",
  "HOSTINGER_WEB_RELEASES_ROOT",
  "HOSTINGER_BACKUP_MARKER_PATH",
  "HOSTINGER_COMPOSE_DIR",
  "HOSTINGER_ALLOWED_REMOTE_PREFIXES",
  "HOSTINGER_DB_BACKUP_HELPER",
  "HOSTINGER_MIGRATE_HELPER",
]);

export const OPTIONAL_SECRET_NAMES = Object.freeze([
  "HOSTINGER_SSH_PORT",
  "HOSTINGER_COMPOSE_SERVICE_API",
  "HOSTINGER_API_SHARED_DIR",
  "HOSTINGER_WEB_SHARED_DIR",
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
  "HOSTINGER_HML_EVIDENCE_SHA",
  "HOSTINGER_HML_ARTIFACT_DIGEST",
]);

export const PROTECTED_REMOTE_EXCLUDES = Object.freeze([
  ".env",
  ".env.*",
  ".htaccess",
  ".well-known/",
  "acme-challenge/",
  "docker-compose.yml",
  "docker-compose.*.yml",
  "compose.yaml",
  "compose.*.yaml",
  "*.pem",
  "*.key",
  "data/",
  "postgres/",
  "backups/",
  "shared/",
  "releases/",
  "current",
  ".cd-stage-*/",
  ".cd-bak-*/",
]);

export const PRODUCTION_REF = "refs/heads/production";

/**
 * @param {Record<string, string | undefined>} env
 * @param {{
 *   artifactDir?: string;
 *   sourceSha?: string;
 *   artifactDigest?: string;
 *   migrationsRequired?: boolean;
 * }} [options]
 */
export function buildHostingerCdPlan(env, options = {}) {
  const mode = (env.HOSTINGER_CD_MODE ?? "dry-run").trim().toLowerCase();
  const confirm = (env.HOSTINGER_CD_CONFIRM ?? "").trim();
  const sourceSha = (options.sourceSha ?? env.SOURCE_SHA ?? env.GITHUB_SHA ?? "").trim();
  const artifactDir = (options.artifactDir ?? env.HOSTINGER_CD_ARTIFACT_DIR ?? "dist/prod").trim();
  const githubRef = (env.GITHUB_REF ?? "").trim();
  const hmlEvidenceSha = (env.HOSTINGER_HML_EVIDENCE_SHA ?? "").trim();
  const hmlArtifactDigest = (env.HOSTINGER_HML_ARTIFACT_DIGEST ?? "").trim();
  const localArtifactDigest = (options.artifactDigest ?? env.HOSTINGER_LOCAL_ARTIFACT_DIGEST ?? "").trim();
  const mfaAttestation = (env.HOSTINGER_CD_MFA_ATTESTATION ?? "").trim();
  const topology = (env.HOSTINGER_TOPOLOGY ?? "").trim().toLowerCase();
  // Guard fixo: nenhuma variável de ambiente desliga o pacote de migrations.
  const migrationsRequired = true;

  const missingSecrets = REQUIRED_SECRET_NAMES.filter((name) => !String(env[name] ?? "").trim());
  const presentOptional = OPTIONAL_SECRET_NAMES.filter((name) => Boolean(String(env[name] ?? "").trim()));
  const missingVariables = REQUIRED_VARIABLE_NAMES.filter((name) => !String(env[name] ?? "").trim());
  const executeRequested = mode === "execute";
  const confirmOk = confirm === "DEPLOY";
  const refOk = githubRef === PRODUCTION_REF;
  const shaOk = /^[a-f0-9]{40}$/.test(sourceSha);
  const hmlShaOk = shaOk && hmlEvidenceSha === sourceSha;
  const digestOk =
    /^[a-f0-9]{64}$/.test(hmlArtifactDigest) &&
    /^[a-f0-9]{64}$/.test(localArtifactDigest) &&
    hmlArtifactDigest === localArtifactDigest;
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
    hmlShaOk &&
    digestOk &&
    mfaOk &&
    topologyOk &&
    migrationsRequired &&
    !splitPortalNeedsWebSsh &&
    missingSecrets.length === 0 &&
    missingVariables.length === 0;

  /** @type {string[]} */
  const blockers = [];
  if (!shaOk) blockers.push("Informe SOURCE_SHA ou GITHUB_SHA com 40 caracteres hex.");
  if (missingVariables.length) blockers.push(`Faltam variables: ${missingVariables.join(", ")}.`);
  if (topology && !topologyOk) blockers.push("HOSTINGER_TOPOLOGY deve ser shared-vps ou split-portal.");
  if (executeRequested && !confirmOk) {
    blockers.push("HOSTINGER_CD_CONFIRM deve ser exatamente DEPLOY para executar.");
  }
  if (executeRequested && !refOk) {
    blockers.push(`GITHUB_REF deve ser ${PRODUCTION_REF} (também em workflow_dispatch).`);
  }
  if (executeRequested && missingSecrets.length) {
    blockers.push(`Faltam secrets do Environment production: ${missingSecrets.join(", ")}.`);
  }
  if (executeRequested && !hmlShaOk) {
    blockers.push("HOSTINGER_HML_EVIDENCE_SHA deve coincidir com o SHA candidato homologado.");
  }
  if (executeRequested && !digestOk) {
    blockers.push(
      "HOSTINGER_HML_ARTIFACT_DIGEST deve coincidir com o digest sha256 do artefato local (prova de mesma árvore).",
    );
  }
  if (executeRequested && !mfaOk) {
    blockers.push("HOSTINGER_CD_MFA_ATTESTATION deve ser CONFIRMED (aprovação MFA do operador).");
  }
  if (executeRequested && !migrationsRequired) {
    blockers.push("Pacote de migrations obrigatório ausente no artefato.");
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
    "Conferir artefato: release/web/api SHA + migrations/manifest.json obrigatório com digests",
    "Exigir GITHUB_REF=production, Environment, MFA, HML SHA e digest do mesmo tree/artefato",
    "Chamar helper remoto de pg_dump + restore isolado (sem credencial no CI); gravar recibo no marker",
    "Staging em releases/<sha>; promote atômico via ln -sfn + mv -Tf no symlink current",
    "Preservar shared/.env*, .htaccess, .well-known/ACME e volumes fora da árvore de release",
    "Aplicar Prisma + SQL aditivo via helper remoto idbrf-migrate-apply com verificação de hash",
    "docker compose no HOSTINGER_COMPOSE_DIR; comprovar SHA da release apontada por current",
    "Portal só após API saudável; rollback de symlink + health/SHA antigo se falhar",
  ];

  return {
    channel: "hostinger-cd",
    mode: canExecute ? "execute" : "dry-run",
    executeRequested,
    canExecute,
    sourceSha: sourceSha || null,
    artifactDir,
    artifactDigest: localArtifactDigest || null,
    githubRef: githubRef || null,
    topology: topologyOk ? topology : null,
    migrationsRequired: true,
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
        "Instalar helpers deploy/prod/remote/idbrf-pg-backup-verify.sh e idbrf-migrate-apply.sh na VPS",
        "Criar /opt/idbrf/shared/db.env só na VPS (URL local); o schema.prisma vai no artefato",
        "Converter API/portal para layout releases/<sha> + current (symlink) + shared/",
        "Cadastrar secrets/variables listados no Environment production (valores só no painel)",
        "Pin de known_hosts; registrar digest HML do artefato aprovado",
      ],
      minimalOperatorAction:
        "Na VPS: instalar os 2 helpers em /opt/idbrf/bin, criar /opt/idbrf/shared/db.env e o layout releases/current/shared. No Environment production, gravar os nomes de SSH/paths/helpers e o digest sha256 do artefato já aprovado em HML (computeArtifactDigest). Não liberar execute antes do review.",
      reusableExecutorHint:
        "A issue #216 registrou o worker local Marques; ele pode concluir o provisionamento único se os secrets ainda não existirem.",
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
