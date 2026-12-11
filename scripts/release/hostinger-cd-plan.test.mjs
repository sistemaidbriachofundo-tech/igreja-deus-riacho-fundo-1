import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PRODUCTION_REF,
  REQUIRED_SECRET_NAMES,
  REQUIRED_VARIABLE_NAMES,
  buildHostingerCdPlan,
} from "./hostinger-cd-plan.mjs";

const sha = "34f9be837724b4b11f1a302c702f151a441e6b24";

function baseEnv(overrides = {}) {
  return {
    GITHUB_SHA: sha,
    PRODUCTION_API_URL: "https://api.igrejadeusrf1.com.br",
    PRODUCTION_WEB_URL: "https://igrejadeusrf1.com.br",
    HOSTINGER_TOPOLOGY: "shared-vps",
    ...overrides,
  };
}

test("dry-run é o modo padrão e não exige secrets", () => {
  const plan = buildHostingerCdPlan(baseEnv(), { artifactDir: "dist/prod" });
  assert.equal(plan.mode, "dry-run");
  assert.equal(plan.canExecute, false);
  assert.equal(plan.dnsCutover, false);
  assert.equal(plan.seedOnBoot, false);
  assert.equal(plan.pullRequestTarget, false);
  assert.equal(plan.publicPrivilegedRunner, false);
  assert.deepEqual(plan.missingSecrets, [...REQUIRED_SECRET_NAMES]);
  assert.equal(plan.blockers.length, 0);
});

test("execução exige DEPLOY, ref production, secrets, HML e MFA", () => {
  const plan = buildHostingerCdPlan(
    baseEnv({
      HOSTINGER_CD_MODE: "execute",
      HOSTINGER_CD_CONFIRM: "NO",
      GITHUB_REF: "refs/heads/main",
    }),
  );
  assert.equal(plan.canExecute, false);
  assert.equal(plan.mode, "dry-run");
  assert.ok(plan.blockers.some((item) => item.includes("HOSTINGER_CD_CONFIRM")));
  assert.ok(plan.blockers.some((item) => item.includes("GITHUB_REF")));
  assert.ok(plan.blockers.some((item) => item.includes("Faltam secrets")));
  assert.ok(plan.blockers.some((item) => item.includes("HOSTINGER_HML_EVIDENCE_SHA")));
  assert.ok(plan.blockers.some((item) => item.includes("HOSTINGER_CD_MFA_ATTESTATION")));
});

test("execução completa quando gates e secrets existem", () => {
  /** @type {Record<string, string>} */
  const env = baseEnv({
    HOSTINGER_CD_MODE: "execute",
    HOSTINGER_CD_CONFIRM: "DEPLOY",
    GITHUB_REF: PRODUCTION_REF,
    HOSTINGER_HML_EVIDENCE_SHA: sha,
    HOSTINGER_CD_MFA_ATTESTATION: "CONFIRMED",
  });
  for (const name of REQUIRED_SECRET_NAMES) env[name] = `present-${name}`;
  const plan = buildHostingerCdPlan(env);
  assert.equal(plan.canExecute, true);
  assert.equal(plan.mode, "execute");
  assert.deepEqual(plan.missingSecrets, []);
  assert.deepEqual(plan.missingVariables, []);
  assert.equal(plan.blockers.length, 0);
  assert.equal(plan.topology, "shared-vps");
});

test("split-portal exige SSH dedicado do portal", () => {
  /** @type {Record<string, string>} */
  const env = baseEnv({
    HOSTINGER_CD_MODE: "execute",
    HOSTINGER_CD_CONFIRM: "DEPLOY",
    GITHUB_REF: PRODUCTION_REF,
    HOSTINGER_HML_EVIDENCE_SHA: sha,
    HOSTINGER_CD_MFA_ATTESTATION: "CONFIRMED",
    HOSTINGER_TOPOLOGY: "split-portal",
  });
  for (const name of REQUIRED_SECRET_NAMES) env[name] = `present-${name}`;
  const blocked = buildHostingerCdPlan(env);
  assert.equal(blocked.canExecute, false);
  assert.ok(blocked.blockers.some((item) => item.includes("split-portal")));

  env.HOSTINGER_WEB_SSH_HOST = "portal.example";
  env.HOSTINGER_WEB_SSH_USER = "deploy";
  env.HOSTINGER_WEB_SSH_PRIVATE_KEY = "key";
  env.HOSTINGER_WEB_SSH_KNOWN_HOSTS = "pin";
  const ok = buildHostingerCdPlan(env);
  assert.equal(ok.canExecute, true);
});

test("recusa SHA curto ou ausente", () => {
  const plan = buildHostingerCdPlan(
    baseEnv({
      HOSTINGER_CD_MODE: "dry-run",
      GITHUB_SHA: "9f78b9542ab4",
    }),
  );
  assert.match(plan.blockers.join(" "), /40 caracteres/);
  assert.deepEqual(plan.requiredVariableNames, [...REQUIRED_VARIABLE_NAMES]);
});

test("dispatch fora de production permanece bloqueado", () => {
  /** @type {Record<string, string>} */
  const env = baseEnv({
    HOSTINGER_CD_MODE: "execute",
    HOSTINGER_CD_CONFIRM: "DEPLOY",
    GITHUB_REF: "refs/heads/cursor/cd-hostinger-protegido-d0e8",
    HOSTINGER_HML_EVIDENCE_SHA: sha,
    HOSTINGER_CD_MFA_ATTESTATION: "CONFIRMED",
  });
  for (const name of REQUIRED_SECRET_NAMES) env[name] = `present-${name}`;
  const plan = buildHostingerCdPlan(env);
  assert.equal(plan.canExecute, false);
  assert.ok(plan.blockers.some((item) => item.includes(PRODUCTION_REF)));
});
