#!/usr/bin/env node
/**
 * Smoke do par web↔API candidato (HML preview).
 * Contas sintéticas opcionais via HML_DEMO_PASSWORD. Não imprime tokens/senhas.
 * Não dispara builds. Não toca produção.
 */
const sha = (process.env.CANDIDATE_SHA ?? "").trim().toLowerCase();
const web = (process.env.WEB_ORIGIN ?? "").trim().replace(/\/+$/, "");
const api = (process.env.API_ORIGIN ?? "").trim().replace(/\/+$/, "");
const password = process.env.HML_DEMO_PASSWORD;
const allowWrite = process.env.ALLOW_HML_WRITE_TESTS === "yes";

if (!/^[a-f0-9]{40}$/.test(sha)) {
  console.error("CANDIDATE_SHA (40 hex) obrigatório");
  process.exit(2);
}
if (!web || !api) {
  console.error("WEB_ORIGIN e API_ORIGIN obrigatórios");
  process.exit(2);
}

/** @type {string[]} */
const failures = [];
const pass = (msg) => console.log(`PASS ${msg}`);
const fail = (msg) => {
  failures.push(msg);
  console.error(`FAIL ${msg}`);
};

async function get(url) {
  const res = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
    headers: { Accept: "application/json" },
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

async function post(url, body, token) {
  const res = await fetch(url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, body: json };
}

async function main() {
  const release = await get(`${web}/release.json`);
  if (release.status === 200 && release.body?.sourceSha === sha && release.body?.apiOrigin === api) {
    pass("web/release.json SHA + apiOrigin pareados");
  } else {
    fail(`web/release.json divergente (status=${release.status})`);
  }

  const health = await get(`${api}/health`);
  if (health.status === 200 && health.body?.status === "ok") pass("API /health");
  else fail("API /health");

  const ready = await get(`${api}/ready`);
  if (
    ready.status === 200 &&
    ready.body?.database === "ok" &&
    ready.body?.mfaBlocking === true &&
    ready.body?.authState === "prisma" &&
    ready.body?.commit === sha.slice(0, 12)
  ) {
    pass("API /ready (banco + MFA + commit)");
  } else {
    fail("API /ready");
  }

  const meta = await get(`${api}/meta`);
  if (meta.status === 200 && meta.body?.sourceSha === sha) pass("API /meta sourceSha");
  else fail("API /meta sourceSha");

  const meAnon = await get(`${api}/auth/me`);
  if (meAnon.status === 401) pass("/auth/me 401 sem JWT");
  else fail("/auth/me sem JWT");

  if (!password) {
    console.log("SKIP autenticado: HML_DEMO_PASSWORD ausente (ok neste ambiente agent).");
  } else {
    const emails = {
      secretaria: process.env.HML_SECRETARY_EMAIL ?? "ana.demo@example.test",
      pastor: process.env.HML_PASTOR_EMAIL ?? "pastor.demo@example.test",
      membro: process.env.HML_MEMBER_EMAIL ?? "bruno.demo@example.test",
    };
    for (const [role, email] of Object.entries(emails)) {
      if (!email.endsWith("@example.test")) {
        fail(`e-mail ${role} não é @example.test`);
        continue;
      }
      const login = await post(`${api}/auth/login`, { email, password });
      if (login.status === 200 || login.status === 201) {
        const token = login.body?.accessToken;
        if (typeof token === "string" && token.length > 10) {
          pass(`login sintético ${role}`);
          const me = await fetch(`${api}/auth/me`, {
            headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
            signal: AbortSignal.timeout(15_000),
          });
          if (me.status === 200) pass(`auth/me ${role}`);
          else fail(`auth/me ${role}`);
        } else {
          fail(`login ${role} sem accessToken`);
        }
      } else if (login.status === 401 || login.status === 403) {
        fail(`login ${role} recusado (perfil ausente no banco do preview?)`);
      } else {
        fail(`login ${role} HTTP ${login.status}`);
      }
    }
    if (allowWrite) {
      console.log("SKIP escrita: rode ALLOW_HML_WRITE_TESTS=yes só com scripts/hml/fase1-e2e.mjs na API HML dedicada.");
    }
  }

  if (failures.length) {
    console.error(`candidate-pair-smoke: ${failures.length} falha(s)`);
    process.exit(1);
  }
  console.log(`candidate-pair-smoke OK para ${sha.slice(0, 12)} (sem efeitos externos).`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
