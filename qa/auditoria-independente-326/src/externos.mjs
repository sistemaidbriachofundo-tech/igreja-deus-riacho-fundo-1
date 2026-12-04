import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PREVIEW_BUILD = "dpl_nuCFi7xdtmBfgZ3VKLULBJqNzTNT";
const API_BUILD = "dpl_6aitXZMA7PWopeHHNvazt4yqU8B2";
const QA_META = "https://id-riacho1-api-qa.vercel.app/meta";
const LOCAL_SHA = "a3a11f60b336020449a62db738600ea31c7d172b";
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
  const casos = [
    {
      id: "EXT-API-QA-PUBLICADA",
      ambiente: "API QA publicada",
      status: meta ? "OBSERVADO" : "DIVERGENTE",
      esperado: `GET público /meta é só leitura. O coordenador iniciou o build ${API_BUILD}. O alias não é redeployado por esta auditoria. O SHA local é ${LOCAL_SHA}.`,
      obtido: meta
        ? `HTTP ${meta.status}; sourceSha ${meta.sourceSha ?? "ausente"}; stage ${meta.stage}. Build nomeado ${API_BUILD}. Leitura anterior conhecida: ${PUBLISHED_QA_SHA}. Sem credencial e sem usar esta API na matriz local. ${meta.sourceSha === LOCAL_SHA ? "O alias público informa o SHA auditado." : `O alias público não informa ${LOCAL_SHA}.`}`
        : `A leitura pública de /meta não completou. O build ${API_BUILD} não foi redeployado.`,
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
      esperado: `O coordenador iniciou o web ${PREVIEW_BUILD}. Esta auditoria não redeploya, não troca alias e não lê corpo autenticado.`,
      obtido: preview?.obtido ?? `O build ${PREVIEW_BUILD} não teve hostname público resolvido nesta sessão. HTTP 200 não aprova. Nenhum corpo autenticado foi lido. A evidência local não substitui o DEV publicado.`,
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
    apiBuild: API_BUILD,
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
