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
  "HOSTINGER_WEB_REMOTE_PATH",
  "HOSTINGER_API_REMOTE_PATH",
]);

export const OPTIONAL_SECRET_NAMES = Object.freeze([
  "HOSTINGER_SSH_PORT",
  "HOSTINGER_SSH_KNOWN_HOSTS",
  "HOSTINGER_BACKUP_MARKER_PATH",
  "HOSTINGER_ADDITIVE_SQL_PATH",
  "HOSTINGER_COMPOSE_SERVICE_API",
]);

export const REQUIRED_VARIABLE_NAMES = Object.freeze([
  "PRODUCTION_API_URL",
  "PRODUCTION_WEB_URL",
]);

/**
 * @param {Record<string, string | undefined>} env
 * @param {{ artifactDir?: string; sourceSha?: string }} [options]
 */
export function buildHostingerCdPlan(env, options = {}) {
  const mode = (env.HOSTINGER_CD_MODE ?? "dry-run").trim().toLowerCase();
  const confirm = (env.HOSTINGER_CD_CONFIRM ?? "").trim();
  const sourceSha = (options.sourceSha ?? env.SOURCE_SHA ?? env.GITHUB_SHA ?? "").trim();
  const artifactDir = (options.artifactDir ?? env.HOSTINGER_CD_ARTIFACT_DIR ?? "dist/prod").trim();
  const missingSecrets = REQUIRED_SECRET_NAMES.filter((name) => !String(env[name] ?? "").trim());
  const presentOptional = OPTIONAL_SECRET_NAMES.filter((name) => Boolean(String(env[name] ?? "").trim()));
  const missingVariables = REQUIRED_VARIABLE_NAMES.filter((name) => !String(env[name] ?? "").trim());
  const executeRequested = mode === "execute";
  const confirmOk = confirm === "DEPLOY";
  const canExecute =
    executeRequested &&
    confirmOk &&
    missingSecrets.length === 0 &&
    missingVariables.length === 0 &&
    /^[a-f0-9]{40}$/.test(sourceSha);

  /** @type {string[]} */
  const blockers = [];
  if (!/^[a-f0-9]{40}$/.test(sourceSha)) {
    blockers.push("Informe SOURCE_SHA ou GITHUB_SHA com 40 caracteres hex.");
  }
  if (missingVariables.length) {
    blockers.push(`Faltam variables: ${missingVariables.join(", ")}.`);
  }
  if (executeRequested && !confirmOk) {
    blockers.push("HOSTINGER_CD_CONFIRM deve ser exatamente DEPLOY para executar.");
  }
  if (executeRequested && missingSecrets.length) {
    blockers.push(`Faltam secrets do Environment production: ${missingSecrets.join(", ")}.`);
  }
  if (executeRequested && !canExecute) {
    blockers.push("Execução recusada até gates, secrets e confirmação estarem completos.");
  }

  const steps = [
    "Conferir artefato production-candidate com release.json.sourceSha imutável",
    "Exigir aprovação do Environment production (já aplicada no job precedente)",
    "Verificar marcador de backup recente na VPS (sem abrir Postgres à internet)",
    "Publicar web-out no caminho estático Hostinger existente",
    "Publicar dist da API no caminho da VPS existente e reiniciar o serviço idbrf-prod",
    "Aplicar SQL aditivo em transação na VPS, se HOSTINGER_ADDITIVE_SQL_PATH estiver definido",
    "Verificar /health, /ready, /meta e /release.json com igualdade de SHA",
    "Em falha: restaurar web-out anterior e reiniciar a imagem/API anterior (sem perda de dados)",
  ];

  return {
    channel: "hostinger-cd",
    mode: canExecute ? "execute" : "dry-run",
    executeRequested,
    canExecute,
    sourceSha: sourceSha || null,
    artifactDir,
    dnsCutover: false,
    seedOnBoot: false,
    pullRequestTarget: false,
    publicPrivilegedRunner: false,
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
        "Restringir a chave SSH a um usuário de deploy sem root e sem Postgres exposto",
        "Garantir que o runner deste job só rode após promote-ready e nunca em pull_request",
      ],
      reusableExecutorHint:
        "A issue #216 registrou publicação pelo worker local Marques. Esse executor autorizado pode concluir o primeiro provisionamento se os secrets ainda não existirem no Environment.",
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
