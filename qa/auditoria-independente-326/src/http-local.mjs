import { currentTotpCode } from "./totp.mjs";

const secrets = new Map();

export function rememberLocalTotp(email, secret) {
  if (email && secret) secrets.set(email, secret);
}

export function localSeedPassword() {
  return process.env.QA_DEMO_PASSWORD?.trim() || "admin";
}

export function sanitize(value, extra = []) {
  let text = String(value ?? "");
  for (const secret of [localSeedPassword(), ...extra]) {
    if (secret && secret.length >= 4) text = text.split(secret).join("[redigido]");
  }
  return text
    .replace(/bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "bearer [redigido]")
    .replace(/otpauth:\/\/\S+/gi, "otpauth:[redigido]")
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, "[jwt]")
    .slice(0, 600);
}

export function messageOf(response) {
  const message = response?.json?.message ?? response?.json?.error ?? response?.text ?? "";
  const text = Array.isArray(message) ? message.join("; ") : message;
  return sanitize(text);
}

export async function callApi(base, path, options = {}) {
  const headers = { ...(options.headers ?? {}) };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  let body;
  if (options.form) {
    body = options.form;
  } else if (options.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.json);
  }
  const response = await fetch(new URL(path, base), {
    method: options.method ?? "GET",
    headers,
    body,
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, json, text: sanitize(text) };
}

export async function openSession(base, email, password) {
  const login = await callApi(base, "/auth/login", { method: "POST", json: { email, password } });
  if (login.json?.accessToken) {
    return { token: login.json.accessToken, mfa: "isento", status: login.status, email };
  }
  const challengeId = login.json?.mfa?.challengeId;
  if (!challengeId) {
    return { token: null, mfa: "falhou", status: login.status, email, error: messageOf(login) };
  }
  if (login.json.mfa.enrollmentRequired) {
    const enroll = await callApi(base, "/auth/mfa/enroll", {
      method: "POST",
      json: { challengeId, label: "Auditoria local" },
    });
    const secret = enroll.json?.secret;
    if (!secret) {
      return { token: null, mfa: "enroll", status: enroll.status, email, error: messageOf(enroll) };
    }
    secrets.set(email, secret);
    const confirmed = await callApi(base, "/auth/mfa/enroll/confirm", {
      method: "POST",
      json: { challengeId, code: currentTotpCode(secret) },
    });
    return {
      token: confirmed.json?.accessToken ?? null,
      mfa: "cadastrado",
      status: confirmed.status,
      email,
      error: confirmed.json?.accessToken ? null : messageOf(confirmed),
    };
  }
  const known = secrets.get(email);
  if (!known) {
    return {
      token: null,
      mfa: "desafio",
      status: login.status,
      email,
      error: "O segundo fator já estava ativo e o segredo desta execução não está na memória.",
    };
  }
  const confirmed = await callApi(base, "/auth/mfa/challenge", {
    method: "POST",
    json: { challengeId, code: currentTotpCode(known) },
  });
  return {
    token: confirmed.json?.accessToken ?? null,
    mfa: "desafio",
    status: confirmed.status,
    email,
    error: confirmed.json?.accessToken ? null : messageOf(confirmed),
  };
}

export function check(nome, ok, detalhe) {
  return { nome, ok: Boolean(ok), detalhe: sanitize(detalhe) };
}

export function judge(id, checks, fields) {
  const failed = checks.filter(item => !item.ok);
  const status = failed.length ? "FAIL" : "PASS";
  return {
    id,
    status,
    obtido: failed.length
      ? failed.map(item => `${item.nome}: ${item.detalhe}`).join(" | ")
      : fields.obtido,
    etapaApiBanco: fields.etapaApiBanco,
    correcaoReteste: fields.correcaoReteste,
    classe: "local-isolado",
    evidencia: {
      tipo: "local-isolado",
      e2ePublicado: false,
      detalhe: fields.obtido,
      afirmacoes: checks,
      persistencia: status === "PASS" && fields.persistencia === true,
    },
  };
}

export function blockedLocal(id, obtido, motivo) {
  return {
    id,
    status: "BLOCKED",
    obtido,
    etapaApiBanco: "não executada",
    correcaoReteste: "Repetir quando a dependência local existir, sem desligar MFA.",
    evidencia: {
      tipo: "bloqueio",
      motivo,
      e2ePublicado: false,
      detalhe: obtido,
    },
  };
}
