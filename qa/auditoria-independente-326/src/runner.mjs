import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { scanControllers } from "./papel.mjs";
import { scanRoutes } from "./rotas.mjs";
import { loadNavigation } from "./nav.mjs";
import { evaluateProduct, fixtureSafety } from "./casos.mjs";
import { compareCases, summarize } from "./veredito.mjs";
import { toCsv, toHtml, toRoteiro } from "./relatorio.mjs";
import { applyLocalResults } from "./aplicar-local.mjs";
import { runLocalJourneys } from "./jornadas-locais.mjs";
import { runLocalScreens } from "./telas-locais.mjs";
import { louvorFollowUp } from "./louvor-proximo.mjs";
import { runLouvorJanuary } from "./louvor-janeiro.mjs";
import { provisionLocalLeaders } from "./provisionar-local.mjs";
import { acceptancePlaceholders, runAcceptanceCriteria } from "./criterios-aceite.mjs";
import { legadoPlaceholders, runLegadoEntregas } from "./legado-tres-entregas.mjs";
import { deltaPlaceholders, probePublished, runDeltaPublicado } from "./delta-fb2.mjs";
import { runReteste759 } from "./reteste-759f.mjs";
import { runRf1Caderno } from "./rf1-caderno.mjs";
import { runReteste0412 } from "./reteste-0412.mjs";
import { membroEscala } from "./jornadas-locais.mjs";
import { retestPublicRoute } from "./telas-locais.mjs";
import { caseRow } from "./veredito.mjs";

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
const sha = arg("--sha", "756412ecfe84c73240b730972a3e96946c61560f");
const shaApi = "8d199d2d0356c43cf480769072bea18670ff3d0c";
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
  let legado = { results: {}, log: "" };
  try {
    legado = await runLegadoEntregas({
      api: localApi,
      productRoot,
      databaseUrl,
      webUrl,
      outDir: path.join(outDir, "evidence"),
    });
  } catch (error) {
    legado = { results: {}, log: `legado falhou: ${error instanceof Error ? error.message : String(error)}` };
  }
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
  let criteria = { results: {}, log: "" };
  try {
    criteria = await runAcceptanceCriteria({
      api: localApi,
      productRoot,
      databaseUrl,
      webUrl,
      sessions: journeys.sessions,
      outDir: path.join(outDir, "evidence"),
    });
  } catch (error) {
    criteria = { results: {}, log: `criterios falharam: ${error instanceof Error ? error.message : String(error)}` };
  }
  let delta = { results: {}, log: "" };
  try {
    delta = await runDeltaPublicado({
      api: localApi,
      productRoot,
      databaseUrl,
      webUrl,
      outDir: path.join(outDir, "evidence"),
    });
  } catch (error) {
    delta = { results: {}, log: `delta falhou: ${error instanceof Error ? error.message : String(error)}` };
  }
  const localResults = { ...journeys.results, ...screens.results, ...criteria.results, ...legado.results, ...delta.results };
  scanned.casos = [...scanned.casos, ...acceptancePlaceholders(), ...legadoPlaceholders(), ...deltaPlaceholders()];
  scanned.casos = applyLocalResults(scanned.casos, localResults);
  let reteste = { cases: [], log: "" };
  try {
    reteste = await runReteste759({
      api: localApi,
      productRoot,
      databaseUrl,
      webUrl,
      sessions: journeys.sessions,
      outDir: path.join(outDir, "evidence"),
    });
  } catch (error) {
    reteste = { cases: [], log: `reteste 759f falhou: ${error instanceof Error ? error.message : String(error)}` };
  }
  scanned.casos.push(...reteste.cases);
  let rf1 = { cases: [], log: "" };
  try {
    rf1 = await runRf1Caderno({
      api: localApi,
      productRoot,
      databaseUrl,
      webUrl,
      sessions: journeys.sessions,
      outDir: path.join(outDir, "evidence"),
    });
  } catch (error) {
    rf1 = { cases: [], log: `caderno rf1 falhou: ${error instanceof Error ? error.message : String(error)}` };
  }
  scanned.casos.push(...rf1.cases);
  let prioridade = { cases: [], log: "" };
  try {
    prioridade = await runReteste0412({
      api: localApi,
      productRoot,
      databaseUrl,
      sessions: journeys.sessions,
      outDir: path.join(outDir, "evidence"),
    });
  } catch (error) {
    prioridade = { cases: [], log: `reteste 0412 falhou: ${error instanceof Error ? error.message : String(error)}` };
  }
  scanned.casos.push(...prioridade.cases);
  const repeats = await repeatUnstable({
    api: localApi,
    productRoot,
    databaseUrl,
    webUrl,
    sessions: journeys.sessions,
    outDir: path.join(outDir, "evidence"),
    team: provision?.louvor,
    first: {
      "E2E-MEMBRO-ESCALA": journeys.results["E2E-MEMBRO-ESCALA"],
      "LOUVOR-JAN2027-RESPOSTA": louvorResults["LOUVOR-JAN2027-RESPOSTA"],
      "TELA-LOGIN": screens.results?.["TELA-LOGIN"],
      "TELA-ATIVAR-ACESSO": screens.results?.["TELA-ATIVAR-ACESSO"],
    },
  });
  applyStability(scanned.casos, repeats);
  localLog = `${legado.log ?? ""}\n${journeys.log}\n${louvorRun.log ?? ""}\n${screens.note ?? ""}\n${criteria.log ?? ""}\n${delta.log ?? ""}\n${reteste.log ?? ""}\n${rf1.log ?? ""}\n${prioridade.log ?? ""}\n${repeats.log}`;
  writeBackendLog(path.join(outDir, "saidas-backend"));
  localMeta = journeys.meta;
}
if (!localApi) scanned.casos = [...scanned.casos, ...acceptancePlaceholders(), ...legadoPlaceholders(), ...deltaPlaceholders()];
scanned.casos = [...scanned.casos, ...louvorFollowUp(productRoot, louvorResults)];
const fixtures = fixtureSafety(qaRoot);
if (!fixtures.safeEmails || !fixtures.noSecret || !fixtures.ofxSafe) {
  throw new Error("A massa sintética contém dado que este runner não aceita.");
}
const reexecucao = scanned.casos.filter(item => item.classe !== "louvor-proximo" && item.classe !== "reteste-0412" && !item.id.startsWith("CRIT-") && !item.id.startsWith("RF1-"));
const criterios = scanned.casos.filter(item => item.id.startsWith("CRIT-"));
const deltaCasos = scanned.casos.filter(item => item.id.startsWith("DELTA-"));
const resumo = {
  ...summarize([...reexecucao, ...criterios], { sha, ambiente, localIsolado: Boolean(localApi) }),
  reexecucao: summarize(reexecucao.filter(item => !item.id.startsWith("DELTA-")), { sha, ambiente, localIsolado: Boolean(localApi) }),
  criterios: summarize(criterios, { sha, ambiente, localIsolado: Boolean(localApi) }),
  deltaFb: summarize(deltaCasos, { sha, ambiente, localIsolado: Boolean(localApi) }),
  louvorProximo: summarize(scanned.casos.filter(item => item.classe === "louvor-proximo"), { sha, ambiente, localIsolado: Boolean(localApi) }),
  rf1: summarize(scanned.casos.filter(item => item.id.startsWith("RF1-")), { sha, ambiente, localIsolado: Boolean(localApi) }),
  reteste0412: summarize(scanned.casos.filter(item => item.id.startsWith("SHA7564-")), { sha, ambiente, localIsolado: Boolean(localApi) }),
};
let delta = null;
let compareSha = null;
if (compareRoot) {
  const compared = await runTree(path.resolve(compareRoot));
  compareSha = git(path.resolve(compareRoot), ["rev-parse", "HEAD"]);
  delta = compareCases(scanned.casos, compared.casos);
}

const drift = productDrift(productRoot, sha);
let externos = null;
try {
  externos = await probePublished();
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "casos-externos.json"), JSON.stringify(externos, null, 2));
} catch (error) {
  externos = {
    nota: "A leitura anônima do publicado falhou. Nenhum segredo foi procurado.",
    casos: [{ id: "EXT-PUBLICADO", ambiente: "publicado", status: "BLOCKED", esperado: "Ler o canal anônimo", obtido: error instanceof Error ? error.message : String(error) }],
  };
}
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
  migracoes: migrationInventory(productRoot),
  preview: {
    build: "não redeployado nesta auditoria",
    apiBuild: "não redeployado nesta auditoria",
    url: "https://id-riacho1-api-qa.vercel.app",
    usadoComoAceite: false,
    observacao: `HEAD web local ${sha}. API do mesmo checkout idêntica a ${shaApi} em apps/api e packages. Nenhum deploy foi feito nesta auditoria. A leitura anônima de /meta e /ready registra o commit que a API QA devolve. A sessão autenticada do DEV continua bloqueada.`,
  },
  externos,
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
fs.writeFileSync(path.join(outDir, "roteiro.html"), toRoteiro(report));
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
  shaAnterior: "e0c7e415883e290b360b6424ea4b5e9c17e431fe",
  shaWeb: sha,
  shaApi,
  observacao: "Reteste final do web 756412ec e da API 8d199d2d. Aceite publicado não declarado. Evidência local não substitui sessão autenticada no DEV. WhatsApp está fora de escopo. As saídas de backend ficam em reports/saidas-backend.",
  integracaoObservada: compareSha,
  comandoLocal: "DATABASE_URL=postgresql://qa:qa-local-only@127.0.0.1:5432/auditoria326 npm run local -- --product-root <checkout-756412ec> --sha 756412ecfe84c73240b730972a3e96946c61560f --web-url http://127.0.0.1:3000",
  bloqueios: [
    "Sem credencial de DEV publicado",
    "SSO da Vercel e MFA permanecem ligados",
    "Os 21 avisos do QA publicado não foram lidos e nenhum push foi enviado",
    "Geocódigo real, sandbox do Mercado Pago, e-mail real e push físico ficam registrados à parte",
    "Nenhum banco de HML, produção ou QA compartilhado foi usado",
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
  `FORA_DE_ESCOPO=${resumo.contagens.FORA_DE_ESCOPO}`,
  `cobertura=${resumo.cobertura}`,
  `aprovacao=${resumo.aprovacaoDosExecutados}`,
  `aceite=false`,
  `local=${localApi ? "sim" : "nao"}`,
  `louvorProximoBloqueados=${resumo.louvorProximo.contagens.BLOCKED}`,
  `migracoes=${report.migracoes.total} birthday_notice_subjects=${report.migracoes.birthdayNoticeSubjects} ministry_event_rosters=${report.migracoes.ministryEventRosters}`,
  `drift=${drift || "nenhum"}`,
  compareSha ? `compare=${compareSha} mudancas=${delta.length}` : "compare=nao",
].join("\n");
fs.writeFileSync(path.join(outDir, "run.txt"), `${log}\n${localLog}\n`);
console.log(log);

async function repeatUnstable({ api, productRoot, databaseUrl, webUrl, sessions, outDir, team, first }) {
  const ids = ["E2E-MEMBRO-ESCALA", "TELA-LOGIN", "TELA-ATIVAR-ACESSO"];
  const attempts = Object.fromEntries(ids.map(id => [id, [first[id]?.status ?? "AUSENTE"]]));
  const lines = [];
  for (let pass = 2; pass <= 3; pass += 1) {
    if (sessions?.MEMBRO?.token && sessions?.LIDER_ATMOSFERA?.token && sessions?.LIDER_LOUVOR?.token) {
      const escala = await membroEscala(api, sessions.MEMBRO, [sessions.LIDER_ATMOSFERA, sessions.LIDER_LOUVOR]);
      attempts["E2E-MEMBRO-ESCALA"].push(escala.status);
    } else {
      attempts["E2E-MEMBRO-ESCALA"].push("SEM_SESSAO");
    }
    if (webUrl) {
      const { chromium } = await import("playwright");
      const browser = await chromium.launch({ headless: true, channel: "chrome" });
      try {
        const login = await retestPublicRoute({ browser, webUrl, route: "/login/", outDir });
        const ativar = await retestPublicRoute({ browser, webUrl, route: "/ativar-acesso/", outDir });
        attempts["TELA-LOGIN"].push(login?.status ?? "AUSENTE");
        attempts["TELA-ATIVAR-ACESSO"].push(ativar?.status ?? "AUSENTE");
      } catch (error) {
        attempts["TELA-LOGIN"].push("EXCECAO");
        attempts["TELA-ATIVAR-ACESSO"].push("EXCECAO");
        lines.push(`telas repetição ${pass}: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        await browser.close();
      }
    } else {
      attempts["TELA-LOGIN"].push("SEM_WEB");
      attempts["TELA-ATIVAR-ACESSO"].push("SEM_WEB");
    }
    lines.push(`repetição ${pass} ${JSON.stringify(attempts)}`);
  }
  return { attempts, log: lines.join("\n") };
}

function applyStability(cases, repeats) {
  for (const [id, statuses] of Object.entries(repeats.attempts)) {
    const item = cases.find(row => row.id === id);
    const agreed = statuses.every(status => status === statuses[0]);
    const stablePass = agreed && statuses[0] === "PASS" && statuses.length === 3;
    const note = `Repetições ${statuses.join("/")}.`;
    const retestPass = statuses.slice(1).length === 2 && statuses.slice(1).every(status => status === "PASS");
    if (item) {
      item.obtido = `${String(item.obtido)} ${note}`.slice(0, 900);
      if (retestPass) {
        item.status = "PASS";
        item.evidencia = {
          tipo: "local-isolado",
          e2ePublicado: false,
          detalhe: `${note} A primeira passagem foi ${statuses[0]}. As duas seguintes passaram no mesmo checkout.`,
          afirmacoes: [
            { nome: "segunda passagem", ok: true, detalhe: statuses[1] },
            { nome: "terceira passagem", ok: true, detalhe: statuses[2] },
          ],
          persistencia: true,
        };
      } else if (item.status === "PASS" && !stablePass) {
        item.status = "FAIL";
        item.correcaoReteste = `Instável depois da primeira passagem. ${item.correcaoReteste}`;
      }
    }
    const status = stablePass ? "PASS" : (statuses.some(value => value === "AUSENTE" || value === "SEM_SESSAO" || value === "SEM_WEB") && !statuses.includes("FAIL") ? "BLOCKED" : "FAIL");
    cases.push(caseRow({
      id: `CRIT-INSTAVEL-${id}`,
      persona: item?.persona ?? "TRANSVERSAL",
      rota: item?.rota ?? "/",
      funcao: `Três passagens de ${id} no mesmo checkout`,
      modulo: "instabilidade",
      severidade: "P1",
      jornadaObrigatoria: true,
      classe: "criterio-aceite",
      esperado: "As três passagens terminam PASS",
      obtido: stablePass ? `${note} O caso se repetiu.` : `${note} ${agreed ? "As passagens concordam, sem três PASS." : "As passagens divergiram."}`,
      status,
      evidencia: stablePass
        ? {
          tipo: "local-isolado",
          e2ePublicado: false,
          detalhe: note,
          afirmacoes: statuses.map((value, index) => ({ nome: `passagem ${index + 1}`, ok: true, detalhe: value })),
          persistencia: true,
        }
        : { tipo: "bloqueio", motivo: agreed ? "REPETICAO_SEM_PASS" : "INSTAVEL", e2ePublicado: false, detalhe: note },
      etapaApiBanco: "Três execuções seguidas no Postgres descartável deste checkout.",
      correcaoReteste: "Repetir as três passagens no próximo SHA antes de tratar o caso como estável.",
    }));
  }
}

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

function migrationInventory(root) {
  const dir = path.join(root, "packages/db/prisma/migrations");
  const names = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter(name => fs.statSync(path.join(dir, name)).isDirectory())
    : [];
  return {
    total: names.length,
    birthdayNoticeSubjects: names.some(name => name.includes("birthday_notice_subjects")),
    ministryEventRosters: names.some(name => name.includes("ministry_event_rosters")),
    appNotices: names.some(name => name.includes("app_notices")),
  };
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

function writeBackendLog(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const source = "/tmp/auditoria-api.log";
  if (!fs.existsSync(source)) {
    fs.writeFileSync(path.join(dir, "api-erros.txt"), "Log da API local ausente.\n");
    return;
  }
  const lines = fs.readFileSync(source, "utf8").split("\n")
    .filter(line => /P2028|PrismaClient|Exception|ERROR/i.test(line))
    .map(line => line.replace(/bearer\s+\S+/gi, "bearer [redigido]"));
  fs.writeFileSync(path.join(dir, "api-erros.txt"), lines.length ? lines.slice(-80).join("\n") : "Nenhuma linha de erro no log da API local.\n");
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
