import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { fixtureSafety } from "../src/casos.mjs";
import { routeFromPage } from "../src/rotas.mjs";

const qaRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("a massa não traz segredo nem e-mail fora de example.test", () => {
  const safety = fixtureSafety(qaRoot);
  assert.equal(safety.safeEmails, true);
  assert.equal(safety.noSecret, true);
  assert.equal(safety.ofxSafe, true);
  assert.equal(safety.pessoas, 11);
});

test("traduz page.tsx em rota com barra final", () => {
  const route = routeFromPage("/repo/apps/web/src/app", "/repo/apps/web/src/app/app/secretaria/pessoas/page.tsx");
  assert.equal(route, "/app/secretaria/pessoas/");
  assert.equal(routeFromPage("/repo/apps/web/src/app", "/repo/apps/web/src/app/page.tsx"), "/");
});
