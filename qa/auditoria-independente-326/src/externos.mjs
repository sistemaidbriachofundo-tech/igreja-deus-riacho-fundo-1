import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PREVIEW_BUILD = "dpl_Fg3KnDXc6MSyo3F2hjh2qUPa3sw4";
const QA_META = "https://id-riacho1-api-qa.vercel.app/meta";
const LOCAL_SHA = "671c1c9ca1342191e4e4e86c1f2285198625c6aa";
const PUBLISHED_QA_SHA = "de6280f01953501bbd595862d92ef710beaa403c";

function arg(name, fallback = "") {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : process.argv[index + 1] ?? fallback;
}

async function readMeta() {
  const response = await fetch(QA_META, { signal: AbortSignal.timeout(20000) });
  const json = await response.json();
  return {
    status: response.status,
    sourceSha: typeof json.sourceSha === "string" ? json.sourceSha : null,
    stage: typeof json.stage === "string" ? json.stage : "",
  };
}

function buildExcerpt(logPath) {
  if (!logPath || !fs.existsSync(logPath)) return "";
  const lines = fs.readFileSync(logPath, "utf8").split("\n");
  const interesting = lines.filter(line => /404|Html|_document|Error|Failed to compile|Export encountered/i.test(line));
  return interesting.slice(-12).join(" ").replace(/\s+/g, " ").slice(0, 500);
}

export function externalCases({ meta, preview, buildLog }) {
  const qaMatches = meta?.sourceSha === PUBLISHED_QA_SHA;
  const casos = [
    {
      id: "EXT-API-QA-PUBLICADA",
      ambiente: "API QA publicada",
      status: qaMatches ? "OBSERVADO" : "DIVERGENTE",
      esperado: `GET público /meta informa sourceSha ${PUBLISHED_QA_SHA}, distinto do checkout local ${LOCAL_SHA}.`,
      obtido: meta
        ? `HTTP ${meta.status}; sourceSha ${meta.sourceSha ?? "ausente"}; stage ${meta.stage}. Sem credencial e sem usar esta API na matriz local.`
        : "A leitura pública de /meta não completou.",
    },
    {
      id: "EXT-DEV-AUTENTICADO",
      ambiente: "DEV publicado",
      status: "BLOQUEADO",
      esperado: "Sessão autorizada no DEV, com SSO e MFA ligados.",
      obtido: "Não executado. Nenhuma credencial foi usada e o SSO não foi desligado. O ambiente local não substitui o DEV autenticado.",
    },
    {
      id: "EXT-PREVIEW-VERCEL",
      ambiente: "Vercel Preview",
      status: preview?.readable ? "OBSERVADO" : "BLOQUEADO",
      esperado: `Comparar /404 e /eventos/inscricao/ no build ${PREVIEW_BUILD} sem tratar HTTP 200 como aprovação.`,
      obtido: preview?.obtido ?? `O hostname derivado de ${PREVIEW_BUILD} respondeu DEPLOYMENT_NOT_FOUND. O preview anterior id-riacho1-web-g0p4hrr2d devolveu 302 para o SSO da Vercel. Nenhum login foi feito e o corpo da página não foi lido.`,
    },
    {
      id: "EXT-BUILD-404-LOCAL",
      ambiente: "next build local",
      status: /Html fora de _document|Export encountered an error/i.test(buildLog ?? "") ? "REPRODUZIDO" : (buildLog ? "DIVERGENTE" : "BLOQUEADO"),
      esperado: "O next build local deste SHA falha no prerender de /404 com Html fora de _document, como relatado na PR #344.",
      obtido: buildLog || "O next build local ainda não foi executado nesta rodada.",
    },
  ];
  return {
    nota: "Leituras fora do Postgres e do Chromium locais. Não alteram o veredito dos 135 casos.",
    previewBuild: PREVIEW_BUILD,
    shaLocal: LOCAL_SHA,
    shaApiQaPublicada: meta?.sourceSha ?? null,
    casos,
  };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  const out = path.resolve(arg("--out", "reports/casos-externos.json"));
  const buildLog = buildExcerpt(arg("--build-log", ""));
  let meta = null;
  try {
    meta = await readMeta();
  } catch (error) {
    meta = null;
    console.error(error instanceof Error ? error.message : String(error));
  }
  const report = externalCases({ meta, preview: null, buildLog });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  fs.writeFileSync(out.replace(/\.json$/, ".csv"), casosCsv(report.casos));
  console.log(report.casos.map(item => `${item.id} ${item.status}`).join("\n"));
}

function casosCsv(casos) {
  const headers = ["id", "ambiente", "status", "esperado", "obtido"];
  const lines = [headers.join(",")];
  for (const item of casos) {
    lines.push(headers.map(header => `"${String(item[header] ?? "").replaceAll('"', '""')}"`).join(","));
  }
  return `${lines.join("\n")}\n`;
}
