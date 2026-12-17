import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  buildReleaseDocument,
  normalizeApiOrigin,
  resolveEffectiveApiOrigin,
  writeBuildRelease,
} from "./write-build-release.mjs";

const sha = "34f9be837724b4b11f1a302c702f151a441e6b24";

test("normalizeApiOrigin remove barra final e rejeita lixo", () => {
  assert.equal(normalizeApiOrigin("https://api.example.test/"), "https://api.example.test");
  assert.equal(normalizeApiOrigin("not-a-url"), null);
  assert.equal(normalizeApiOrigin(""), null);
});

test("preview carimba SHA real e a origem efetivamente usada", () => {
  const document = buildReleaseDocument({
    VERCEL_ENV: "preview",
    VERCEL_GIT_COMMIT_SHA: sha,
    NEXT_PUBLIC_API_URL: "https://id-riacho1-api-qa.vercel.app/",
  });
  assert.equal(document.channel, "preview");
  assert.equal(document.sourceSha, sha);
  assert.equal(document.apiOrigin, "https://id-riacho1-api-qa.vercel.app");
  assert.equal(document.phase, "EM_EXECUCAO");
});

test("CANDIDATE_API_URL sobrescreve só em preview, sem tocar alias QA estável", () => {
  const api = resolveEffectiveApiOrigin({
    VERCEL_ENV: "preview",
    NEXT_PUBLIC_API_URL: "https://id-riacho1-api-qa.vercel.app",
    NEXT_PUBLIC_CANDIDATE_API_URL: "https://id-riacho1-api-git-candidate.vercel.app/",
  });
  assert.equal(api, "https://id-riacho1-api-git-candidate.vercel.app");

  const productionLike = resolveEffectiveApiOrigin({
    VERCEL_ENV: "production",
    NEXT_PUBLIC_API_URL: "https://id-riacho1-api-qa.vercel.app",
    NEXT_PUBLIC_CANDIDATE_API_URL: "https://id-riacho1-api-git-candidate.vercel.app/",
  });
  assert.equal(productionLike, "https://id-riacho1-api-qa.vercel.app");
});

test("writeBuildRelease grava manifesto com SHA e apiOrigin", () => {
  const dir = mkdtempSync(join(tmpdir(), "idbrf-release-"));
  try {
    const target = join(dir, "release.json");
    const { document } = writeBuildRelease(
      {
        VERCEL_ENV: "preview",
        SOURCE_SHA: sha,
        NEXT_PUBLIC_CANDIDATE_API_URL: "https://candidate-api.example.test",
      },
      [target],
    );
    assert.equal(document.sourceSha, sha);
    assert.equal(document.apiOrigin, "https://candidate-api.example.test");
    const written = JSON.parse(readFileSync(target, "utf8"));
    assert.equal(written.sourceSha, sha);
    assert.equal(written.apiOrigin, "https://candidate-api.example.test");
    assert.notEqual(written.sourceSha, null);
    assert.notEqual(written.apiOrigin, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
