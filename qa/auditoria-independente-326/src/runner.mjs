import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { scanControllers } from "./papel.mjs";
import { scanRoutes } from "./rotas.mjs";
import { loadNavigation } from "./nav.mjs";
import { evaluateProduct, fixtureSafety } from "./casos.mjs";
import { compareCases, summarize } from "./veredito.mjs";
import { toCsv, toHtml } from "./relatorio.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const qaRoot = path.resolve(here, "..");
const repoRoot = path.resolve(qaRoot, "../..");

function arg(name, fallback = undefined) {
  const index = process.argv.indexOf(name);
  if (index === -1) return fallback;
  return process.argv[index + 1];
}

function git(cwd, args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

async function runTree(root) {
  const [endpoints, routes, nav] = await Promise.all([
    Promise.resolve(scanControllers(root)),
    Promise.resolve(scanRoutes(root)),
    loadNavigation(root),
  ]);
  const casos = evaluateProduct({ root, endpoints, routes, nav });
  return { endpoints, routes, navOk: nav.ok, navError: nav.ok ? null : nav.error, casos };
}

function productDrift(root, sha) {
  if (!sha || !fs.existsSync(path.join(root, ".git")) && !fs.existsSync(path.join(root, ".git"))) {
    try {
      return git(root, ["diff", "--name-only", sha, "--", "apps", "packages"]);
    } catch {
      return "";
    }
  }
  try {
    return git(root, ["diff", "--name-only", sha, "--", "apps", "packages"]);
  } catch {
    return "";
  }
}

const productRoot = path.resolve(arg("--product-root", repoRoot));
const outDir = path.resolve(arg("--out", path.join(qaRoot, "reports")));
const sha = arg("--sha", "4fac7266a1d987a7d812050dc52b5898b56726cb");
const ambiente = arg("--ambiente", "fonte do SHA provisório DEV; E2E publicado não executado");
const compareRoot = arg("--compare-root", "");
const compareLabel = arg("--compare-label", "PR #332 ainda não consolidada");

const scanned = await runTree(productRoot);
const fixtures = fixtureSafety(qaRoot);
if (!fixtures.safeEmails || !fixtures.noSecret || !fixtures.ofxSafe) {
  throw new Error("A massa sintética contém dado que este runner não aceita.");
}
const resumo = summarize(scanned.casos, { sha, ambiente });
let delta = null;
let compareSha = null;
if (compareRoot) {
  const compared = await runTree(path.resolve(compareRoot));
  compareSha = git(path.resolve(compareRoot), ["rev-parse", "HEAD"]);
  delta = compareCases(scanned.casos, compared.casos);
}

const drift = productDrift(productRoot, sha);
const report = {
  geradoEm: new Date().toISOString(),
  issue: 326,
  sha,
  ambiente,
  produtoDiferenteDoSha: drift,
  e2ePublicado: false,
  credenciaisUsadas: false,
  servicosReaisChamados: false,
  resumo,
  fixtures,
  inventario: {
    rotas: scanned.routes,
    endpoints: scanned.endpoints.length,
    menuCarregado: scanned.navOk,
    menuErro: scanned.navError,
  },
  compareSha,
  compareLabel: compareRoot ? compareLabel : null,
  delta,
  casos: scanned.casos,
};

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "matriz.json"), JSON.stringify(report, null, 2));
fs.writeFileSync(path.join(outDir, "matriz.csv"), toCsv(scanned.casos));
fs.writeFileSync(path.join(outDir, "relatorio.html"), toHtml(report));
fs.writeFileSync(path.join(outDir, "inventario.json"), JSON.stringify({
  sha,
  rotas: scanned.routes,
  endpoints: scanned.endpoints,
}, null, 2));
fs.writeFileSync(path.join(outDir, "coordenacao-326.json"), JSON.stringify({
  issue: "https://github.com/sistemaidbriachofundo-tech/igreja-deus-riacho-fundo-1/issues/326",
  shaProvisorio: sha,
  shaFinalIntegrado: null,
  observacao: "Repetir este runner quando o integrador publicar o SHA único de #332 com #333, #334, #335, #336 e #337. Não usar a PR #332 isolada como aceite.",
  integracaoObservada: compareSha,
  agenteIntegrador: "bc-eba8f579-1caa-4a6b-a8f3-f312aae77550",
  comando: "node --experimental-strip-types --import ./src/register-ts.mjs src/runner.mjs --product-root <checkout-do-sha-final> --sha <sha-final> --ambiente dev-publicado --compare-root <esta-arvore>",
  bloqueios: [
    "Sem credencial autorizada",
    "SSO da Vercel e MFA permanecem ligados",
    "SHA web/API consolidado ainda não publicado",
    "Nenhum pagamento, notificação, banco real ou conta nova",
  ],
}, null, 2));

const log = [
  `sha=${sha}`,
  `rotas=${scanned.routes.length}`,
  `endpoints=${scanned.endpoints.length}`,
  `PASS=${resumo.contagens.PASS}`,
  `FAIL=${resumo.contagens.FAIL}`,
  `BLOCKED=${resumo.contagens.BLOCKED}`,
  `NOT_RUN=${resumo.contagens.NOT_RUN}`,
  `cobertura=${resumo.cobertura}`,
  `aprovacao=${resumo.aprovacaoDosExecutados}`,
  `aceite=false`,
  `drift=${drift || "nenhum"}`,
  compareSha ? `compare=${compareSha} mudancas=${delta.length}` : "compare=nao",
].join("\n");
fs.writeFileSync(path.join(outDir, "run.txt"), `${log}\n`);
console.log(log);
