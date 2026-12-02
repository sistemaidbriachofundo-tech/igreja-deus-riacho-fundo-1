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
import { applyLocalResults } from "./aplicar-local.mjs";
import { runLocalJourneys } from "./jornadas-locais.mjs";
import { runLocalScreens } from "./telas-locais.mjs";
import { louvorFollowUp } from "./louvor-proximo.mjs";
import { runLouvorJanuary } from "./louvor-janeiro.mjs";
import { provisionLocalLeaders } from "./provisionar-local.mjs";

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
const sha = arg("--sha", "de6280f01953501bbd595862d92ef710beaa403c");
const ambiente = arg("--ambiente", "fonte do SHA consolidado; E2E publicado não executado");
const compareRoot = arg("--compare-root", "");
const compareLabel = arg("--compare-label", "SHA anterior 7af5200a");
const localApi = arg("--local-api", "");
const databaseUrl = arg("--database-url", process.env.DATABASE_URL ?? "");
const webUrl = arg("--web-url", "");

const scanned = await runTree(productRoot);
let localMeta = null;
let localLog = "";
let louvorResults = {};
if (localApi) {
  assertLocalDatabase(databaseUrl);
  let provision = null;
  if (databaseUrl) provision = await provisionLocalLeaders(databaseUrl, productRoot);
  const journeys = await runLocalJourneys({
    api: localApi,
    qaRoot,
    webhookSecret: process.env.EVENT_PAYMENT_WEBHOOK_SECRET ?? "",
  });
  let louvorRun = { results: {}, log: "" };
  try {
    louvorRun = await runLouvorJanuary({
      api: localApi,
      productRoot,
      databaseUrl,
      webUrl,
      sessions: journeys.sessions,
      team: provision?.louvor,
      outDir: path.join(outDir, "evidence"),
    });
  } catch (error) {
    louvorRun = { results: {}, log: `louvor local falhou: ${error instanceof Error ? error.message : String(error)}` };
  }
  louvorResults = louvorRun.results ?? {};
  let screens = { results: {}, note: "" };
  try {
    screens = await runLocalScreens({
      webUrl,
      api: localApi,
      databaseUrl,
      sessions: journeys.sessions,
      outDir: path.join(outDir, "evidence"),
      productRoot,
    });
  } catch (error) {
    screens = {
      results: {},
      note: `captura local falhou: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  const localResults = { ...journeys.results, ...screens.results };
  scanned.casos = applyLocalResults(scanned.casos, localResults);
  localLog = `${journeys.log}\n${louvorRun.log ?? ""}\n${screens.note ?? ""}`;
  localMeta = journeys.meta;
}
scanned.casos = [...scanned.casos, ...louvorFollowUp(productRoot, louvorResults)];
const fixtures = fixtureSafety(qaRoot);
if (!fixtures.safeEmails || !fixtures.noSecret || !fixtures.ofxSafe) {
  throw new Error("A massa sintética contém dado que este runner não aceita.");
}
const originais = scanned.casos.filter(item => item.classe !== "louvor-proximo");
const resumo = {
  ...summarize(originais, { sha, ambiente, localIsolado: Boolean(localApi) }),
  louvorProximo: summarize(scanned.casos.filter(item => item.classe === "louvor-proximo"), { sha, ambiente, localIsolado: Boolean(localApi) }),
};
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
  local: localMeta,
  preview: {
    build: "dpl_Fg3KnDXc6MSyo3F2hjh2qUPa3sw4",
    url: "",
    usadoComoAceite: false,
    observacao: "O preview deste build não entra na matriz dos 135. A comparação fica nos casos externos.",
  },
  externos: readExternos(path.join(outDir, "casos-externos.json")),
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
writePdf(path.join(outDir, "relatorio.html"), path.join(outDir, "relatorio.pdf"));
fs.writeFileSync(path.join(outDir, "inventario.json"), JSON.stringify({
  sha,
  rotas: scanned.routes,
  endpoints: scanned.endpoints,
}, null, 2));
const falhas = scanned.casos.filter(item => item.status === "FAIL");
fs.writeFileSync(path.join(outDir, "defeitos-integrador.md"), defeitosMarkdown(sha, falhas));
fs.writeFileSync(path.join(outDir, "coordenacao-326.json"), JSON.stringify({
  issue: "https://github.com/sistemaidbriachofundo-tech/igreja-deus-riacho-fundo-1/issues/326",
  shaAvaliado: sha,
  shaLouvorSeguinte: null,
  shaProduto: sha,
  shaAnterior: "de6280f01953501bbd595862d92ef710beaa403c",
  previewBuild: "dpl_Fg3KnDXc6MSyo3F2hjh2qUPa3sw4",
  observacao: "Reteste do SHA 671c1c9, PR #344, sobre o único FAIL da auditoria no de6280f. Aceite publicado não declarado. Preview, API QA publicada e DEV autenticado ficam fora da matriz.",
  integracaoObservada: compareSha,
  comandoLocal: "EVENT_PAYMENT_WEBHOOK_SECRET=<segredo-local> DATABASE_URL=<postgres-descartavel> npm run local -- --product-root <checkout-671c1c9> --sha 671c1c9ca1342191e4e4e86c1f2285198625c6aa --web-url http://127.0.0.1:3000",
  comandoLouvor: "npm run local -- --product-root <checkout-671c1c9> --sha 671c1c9ca1342191e4e4e86c1f2285198625c6aa --web-url http://127.0.0.1:3000",
  bloqueios: [
    "Sem credencial de DEV publicado",
    "SSO da Vercel e MFA permanecem ligados",
    "API QA publicada permanece no de6280f",
    "Nenhum pagamento, notificação, banco HML/PROD ou conta real",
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
  `local=${localApi ? "sim" : "nao"}`,
  `louvorProximoBloqueados=${resumo.louvorProximo.contagens.BLOCKED}`,
  `drift=${drift || "nenhum"}`,
  compareSha ? `compare=${compareSha} mudancas=${delta.length}` : "compare=nao",
].join("\n");
fs.writeFileSync(path.join(outDir, "run.txt"), `${log}\n${localLog}\n`);
console.log(log);

function defeitosMarkdown(shaAvaliado, items) {
  const lines = [
    `# Defeitos para o integrador`,
    ``,
    `SHA avaliado: \`${shaAvaliado}\`. Ambiente: API e Postgres locais descartáveis, MFA ligado. O preview não foi usado como aceite.`,
    ``,
  ];
  if (items.length === 0) {
    lines.push("Nenhuma falha funcional nesta rodada. Os casos BLOCKED continuam sem aceite.");
  } else {
    for (const item of items) {
      lines.push(`## ${item.id} (${item.severidade})`);
      lines.push(`- Perfil: ${item.persona}`);
      lines.push(`- Rota: ${item.rota}`);
      lines.push(`- Esperado: ${item.esperado}`);
      lines.push(`- Obtido: ${String(item.obtido).slice(0, 500)}`);
      lines.push(`- Reteste: ${item.correcaoReteste}`);
      lines.push("");
    }
  }
  lines.push("## O que não está aprovado");
  lines.push("- Aceite publicado: não. Esta rodada é local, com Postgres descartável e contas @example.test.");
  lines.push("- MFA e SSO não foram desligados. Nenhum banco de HML ou produção foi usado.");
  lines.push("- PNG, HTTP 200 e o preview da Vercel não entram como aprovação.");
  lines.push("- A API QA publicada e o DEV com SSO continuam sem sessão autorizada.");
  return `${lines.join("\n")}\n`;
}

function readExternos(file) {
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function assertLocalDatabase(url) {
  if (!url) return;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("DATABASE_URL inválida.");
  }
  if (!["localhost", "127.0.0.1", "::1"].includes(parsed.hostname)) {
    throw new Error("O runner só aceita Postgres em localhost.");
  }
  if (/neon|vercel|hostinger|amazonaws|supabase|render\.com/i.test(url)) {
    throw new Error("O runner recusou um banco que não é local.");
  }
}

function writePdf(htmlPath, pdfPath) {
  try {
    execFileSync("google-chrome", [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--no-pdf-header-footer",
      `--print-to-pdf=${pdfPath}`,
      `file://${htmlPath}`,
    ], { stdio: "ignore", timeout: 20000 });
  } catch (error) {
    if (!fs.existsSync(pdfPath)) {
      fs.writeFileSync(`${pdfPath}.erro.txt`, error instanceof Error ? error.message : String(error));
    }
  }
}
