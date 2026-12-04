import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { callApi, openSession } from "./http-local.mjs";
import { runAcceptanceCriteria } from "./criterios-aceite.mjs";
import { toCsv, toHtml } from "./relatorio.mjs";
import { summarize } from "./veredito.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const qaRoot = path.resolve(here, "..");
const productRoot = path.resolve(qaRoot, "../..");
const outDir = path.join(qaRoot, "reports");
const api = process.env.AUDIT_API ?? "http://127.0.0.1:3001";
const webUrl = process.env.AUDIT_WEB ?? "http://127.0.0.1:3000";
const databaseUrl = process.env.DATABASE_URL;

const accounts = {
  PLATFORM_ADMIN: "platform.demo@example.test",
  PASTOR: "pastor.demo@example.test",
  SECRETARIA: "ana.demo@example.test",
  TESOURARIA: "tesouraria.demo@example.test",
  MEMBRO: "bruno.demo@example.test",
  LIDER_ATMOSFERA: "atmosfera.sintetica@example.test",
  LIDER_LOUVOR: "louvor.sintetico@example.test",
};

const sessions = {};
for (const [key, email] of Object.entries(accounts)) {
  sessions[key] = await openSession(api, email, "admin");
  console.log(`${key} ${sessions[key].status} ${sessions[key].token ? "sessao" : sessions[key].error}`);
}
const password = `Sintetico-${randomBytes(6).toString("hex")}`;
const email = `convidado.${randomBytes(3).toString("hex")}@example.test`;
const guest = await callApi(api, "/auth/guest-registration", {
  method: "POST",
  json: { displayName: "Pessoa Sintética Convidado", email, password },
});
sessions.CONVIDADO = { token: guest.json?.accessToken ?? null, status: guest.status, email };
if (!sessions.LIDER_LOUVOR.token || !sessions.SECRETARIA.token || !sessions.PLATFORM_ADMIN.token) {
  throw new Error("Sessão privilegiada não abriu. A matriz anterior não foi alterada.");
}

const criteria = await runAcceptanceCriteria({
  api,
  productRoot,
  databaseUrl,
  webUrl,
  sessions,
  outDir: path.join(outDir, "evidence"),
});
console.log(criteria.log);

const report = JSON.parse(fs.readFileSync(path.join(outDir, "matriz.json"), "utf8"));
const byId = new Map(criteria.results ? Object.entries(criteria.results) : []);
report.casos = report.casos.map(item => {
  const local = byId.get(item.id);
  if (!local) return item;
  return {
    ...item,
    status: local.status,
    obtido: local.obtido,
    etapaApiBanco: local.etapaApiBanco ?? item.etapaApiBanco,
    correcaoReteste: local.correcaoReteste ?? item.correcaoReteste,
    evidencia: local.evidencia ?? item.evidencia,
  };
});
const reexecucao = report.casos.filter(item => item.classe !== "louvor-proximo" && !item.id.startsWith("CRIT-"));
const criterios = report.casos.filter(item => item.id.startsWith("CRIT-"));
report.resumo = {
  ...summarize([...reexecucao, ...criterios], { sha: report.sha, ambiente: report.ambiente, localIsolado: true }),
  reexecucao: summarize(reexecucao, { sha: report.sha, ambiente: report.ambiente, localIsolado: true }),
  criterios: summarize(criterios, { sha: report.sha, ambiente: report.ambiente, localIsolado: true }),
  louvorProximo: report.resumo.louvorProximo,
};
report.geradoEm = new Date().toISOString();
fs.writeFileSync(path.join(outDir, "matriz.json"), JSON.stringify(report, null, 2));
fs.writeFileSync(path.join(outDir, "matriz.csv"), toCsv(report.casos));
fs.writeFileSync(path.join(outDir, "relatorio.html"), toHtml(report));
const fails = report.casos.filter(item => item.status === "FAIL");
const lines = ["# Defeitos para o integrador", "", `SHA avaliado: \`${report.sha}\`. Ambiente local isolado. Aceite publicado: não.`, ""];
if (!fails.length) lines.push("Nenhuma falha funcional nesta rodada.");
for (const item of fails) {
  lines.push(`## ${item.id} (${item.severidade})`, `- Perfil: ${item.persona}`, `- Rota: ${item.rota}`, `- Esperado: ${item.esperado}`, `- Obtido: ${String(item.obtido).slice(0, 500)}`, `- Reteste: ${item.correcaoReteste}`, "");
}
lines.push("## O que não está aprovado", "- Aceite publicado: não.", "- Geocódigo real, WhatsApp executado, planilha original e sessão publicada não foram aprovados.", "- MFA e SSO não foram desligados.");
fs.writeFileSync(path.join(outDir, "defeitos-integrador.md"), `${lines.join("\n")}\n`);
console.log(JSON.stringify({
  reexecucao: report.resumo.reexecucao.contagens,
  criterios: report.resumo.criterios.contagens,
  total: report.resumo.contagens,
}));
process.exit(0);
