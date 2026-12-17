#!/usr/bin/env node
/**
 * Carimba apps/web/out/release.json (e public/release.json) com o SHA real do build
 * e a NEXT_PUBLIC_API_URL efetivamente usada. Preview ≠ oficial github-pages.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const FULL_SHA = /^[0-9a-f]{40}$/;
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(process.env.STATIC_EXPORT_DIR ?? join(projectRoot, "out"));

export function normalizeApiOrigin(raw) {
  const value = String(raw ?? "").trim().replace(/\/+$/, "");
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return `${url.protocol}//${url.host}${url.pathname}`.replace(/\/+$/, "") || null;
  } catch {
    return null;
  }
}

export function resolveBuildSourceSha(env = process.env, { gitSha } = {}) {
  const candidates = [
    env.SOURCE_SHA,
    env.VERCEL_GIT_COMMIT_SHA,
    env.GITHUB_SHA,
    gitSha,
  ];
  for (const raw of candidates) {
    const sha = String(raw ?? "").trim().toLowerCase();
    if (FULL_SHA.test(sha)) return sha;
  }
  return null;
}

export function resolveEffectiveApiOrigin(env = process.env) {
  const candidate = normalizeApiOrigin(env.NEXT_PUBLIC_CANDIDATE_API_URL);
  if (env.VERCEL_ENV === "preview" && candidate) return candidate;
  return normalizeApiOrigin(env.NEXT_PUBLIC_API_URL);
}

export function buildReleaseDocument(env = process.env, options = {}) {
  const sha = resolveBuildSourceSha(env, options);
  const apiOrigin = resolveEffectiveApiOrigin(env);
  const official =
    env.GITHUB_EVENT_NAME === "push" &&
    env.GITHUB_REF === "refs/heads/main" &&
    FULL_SHA.test(sha ?? "");
  const production =
    env.IDBRF_STATIC_APEX === "1" || env.NEXT_PUBLIC_ADMIN_PRODUCTION === "true";

  if (production) {
    return {
      channel: "production",
      sourceSha: sha,
      phase: "EM_EXECUCAO",
      officialUrl: "https://igrejadeusrf1.com.br",
      apiOrigin,
    };
  }

  return {
    channel: official ? "github-pages" : "preview",
    sourceSha: sha,
    phase: "EM_EXECUCAO",
    officialUrl: official
      ? "https://sistemaidbriachofundo-tech.github.io/igreja-deus-riacho-fundo-1/"
      : (env.VERCEL_URL ? `https://${env.VERCEL_URL}` : "https://preview.local/"),
    apiOrigin: official ? "https://id-riacho1-api-hml.vercel.app" : apiOrigin,
  };
}

function readGitSha() {
  const git = ["/usr/bin/git", "/bin/git", "/usr/local/bin/git"].find((path) => existsSync(path));
  if (!git) return undefined;
  try {
    return execFileSync(git, ["rev-parse", "--verify", "HEAD"], {
      cwd: projectRoot,
      encoding: "utf8",
    }).trim();
  } catch {
    return undefined;
  }
}

export function writeBuildRelease(env = process.env, destinations = []) {
  const document = buildReleaseDocument(env, { gitSha: readGitSha() });
  if (!document.sourceSha) {
    throw new Error("write-build-release: SHA de 40 hex ausente (SOURCE_SHA/VERCEL_GIT_COMMIT_SHA/GITHUB_SHA/git)");
  }
  // Só o export (`out/`) é carimbado no build. `public/release.json` permanece
  // placeholder no git; o Next copia public→out e o postbuild sobrescreve out/.
  const targets = destinations.length
    ? destinations
    : [join(outDir, "release.json")];
  const payload = `${JSON.stringify(document, null, 2)}\n`;
  for (const target of targets) {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, payload);
  }
  return { document, targets };
}

function main() {
  const { document, targets } = writeBuildRelease(process.env);
  console.log(
    `release.json channel=${document.channel} sha=${document.sourceSha} apiOrigin=${document.apiOrigin ?? "null"} → ${targets.join(", ")}`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main();
}
