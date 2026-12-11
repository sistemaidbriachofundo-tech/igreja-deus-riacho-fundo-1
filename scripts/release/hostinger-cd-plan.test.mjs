import assert from "node:assert/strict";
import { test } from "node:test";
import {
  REQUIRED_SECRET_NAMES,
  REQUIRED_VARIABLE_NAMES,
  buildHostingerCdPlan,
} from "./hostinger-cd-plan.mjs";

const sha = "34f9be837724b4b11f1a302c702f151a441e6b24";

test("dry-run é o modo padrão e não exige secrets", () => {
  const plan = buildHostingerCdPlan(
    {
      GITHUB_SHA: sha,
      PRODUCTION_API_URL: "https://api.igrejadeusrf1.com.br",
      PRODUCTION_WEB_URL: "https://igrejadeusrf1.com.br",
    },
    { artifactDir: "dist/prod" },
  );
  assert.equal(plan.mode, "dry-run");
  assert.equal(plan.canExecute, false);
  assert.equal(plan.dnsCutover, false);
  assert.equal(plan.seedOnBoot, false);
  assert.equal(plan.pullRequestTarget, false);
  assert.equal(plan.publicPrivilegedRunner, false);
  assert.deepEqual(plan.missingSecrets, [...REQUIRED_SECRET_NAMES]);
  assert.equal(plan.blockers.length, 0);
});

test("execução exige DEPLOY, secrets e variables", () => {
  const plan = buildHostingerCdPlan({
    HOSTINGER_CD_MODE: "execute",
    HOSTINGER_CD_CONFIRM: "NO",
    GITHUB_SHA: sha,
    PRODUCTION_API_URL: "https://api.igrejadeusrf1.com.br",
    PRODUCTION_WEB_URL: "https://igrejadeusrf1.com.br",
  });
  assert.equal(plan.canExecute, false);
  assert.equal(plan.mode, "dry-run");
  assert.ok(plan.blockers.some((item) => item.includes("HOSTINGER_CD_CONFIRM")));
  assert.ok(plan.blockers.some((item) => item.includes("Faltam secrets")));
});

test("execução completa quando gates e secrets existem", () => {
  /** @type {Record<string, string>} */
  const env = {
    HOSTINGER_CD_MODE: "execute",
    HOSTINGER_CD_CONFIRM: "DEPLOY",
    GITHUB_SHA: sha,
    PRODUCTION_API_URL: "https://api.igrejadeusrf1.com.br",
    PRODUCTION_WEB_URL: "https://igrejadeusrf1.com.br",
  };
  for (const name of REQUIRED_SECRET_NAMES) env[name] = `present-${name}`;
  const plan = buildHostingerCdPlan(env);
  assert.equal(plan.canExecute, true);
  assert.equal(plan.mode, "execute");
  assert.deepEqual(plan.missingSecrets, []);
  assert.deepEqual(plan.missingVariables, []);
  assert.equal(plan.blockers.length, 0);
});

test("recusa SHA curto ou ausente", () => {
  const plan = buildHostingerCdPlan({
    HOSTINGER_CD_MODE: "dry-run",
    GITHUB_SHA: "9f78b9542ab4",
    PRODUCTION_API_URL: "https://api.igrejadeusrf1.com.br",
    PRODUCTION_WEB_URL: "https://igrejadeusrf1.com.br",
  });
  assert.match(plan.blockers.join(" "), /40 caracteres/);
  assert.deepEqual(plan.requiredVariableNames, [...REQUIRED_VARIABLE_NAMES]);
});
