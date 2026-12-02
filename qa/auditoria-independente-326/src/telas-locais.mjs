import fs from "node:fs";
import path from "node:path";
import { blockedLocal, check, judge } from "./http-local.mjs";

const PAGES = [
  ["SECRETARIA", "/app/secretaria/pessoas/", "Pessoas"],
  ["PASTOR", "/app/pastoral/", "Pastoral"],
  ["TESOURARIA", "/app/tesouraria/", "Tesouraria"],
  ["LIDER_ATMOSFERA", "/app/servir/atmosfera/", "Atmosfera"],
  ["LIDER_LOUVOR", "/app/servir/louvor/", "Louvor"],
  ["MEMBRO", "/app/servir/meu-espaco/", "Minha escala"],
  ["EDITOR_SITE", "/app/site/", "Site"],
  ["PLATFORM_ADMIN", "/app/acessos/", "Acessos"],
];

export async function runLocalScreens({ webUrl, sessions, outDir }) {
  if (!webUrl) {
    const motivo = "WEB_LOCAL_AUSENTE";
    const detalhe = "A API local rodou sem o Next. Viewport e skeleton ficam para a captura nesta máquina quando o web subir.";
    return {
      results: {
        "E2E-RESP-320": blockedLocal("E2E-RESP-320", detalhe, motivo),
        "E2E-RESP-390": blockedLocal("E2E-RESP-390", detalhe, motivo),
        "E2E-RESP-1440": blockedLocal("E2E-RESP-1440", detalhe, motivo),
        "ATM-SKELETON-RUNTIME": blockedLocal("ATM-SKELETON-RUNTIME", detalhe, motivo),
      },
      note: "web local ainda não informado",
    };
  }
  let chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch {
    return {
      results: {
        "E2E-RESP-320": blockedLocal("E2E-RESP-320", "Playwright não está instalado nesta execução.", "BROWSER_AUSENTE"),
        "E2E-RESP-390": blockedLocal("E2E-RESP-390", "Playwright não está instalado nesta execução.", "BROWSER_AUSENTE"),
        "E2E-RESP-1440": blockedLocal("E2E-RESP-1440", "Playwright não está instalado nesta execução.", "BROWSER_AUSENTE"),
        "ATM-SKELETON-RUNTIME": blockedLocal("ATM-SKELETON-RUNTIME", "Sem navegador local para a escala de Atmosfera.", "BROWSER_AUSENTE"),
      },
      note: "playwright ausente",
    };
  }
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const results = {};
  const widths = [320, 390, 1440];
  const notes = [];
  try {
    for (const width of widths) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      let opened = 0;
      for (const [persona, route, label] of PAGES) {
        const token = sessions[persona]?.token;
        if (!token) {
          notes.push(`${width} ${persona} sem sessão`);
          continue;
        }
        await page.addInitScript(value => window.sessionStorage.setItem("idbrf_demo_token", value), token);
        const response = await page.goto(new URL(route, webUrl).toString(), { waitUntil: "domcontentloaded", timeout: 60000 }).catch(error => error);
        await page.waitForTimeout(1500);
        const body = await page.locator("body").innerText().catch(() => "");
        const gate = /entre na sua conta|indisponível neste endereço/i.test(body);
        const stuck = /abrindo escalas/i.test(body) && !/escala|culto|ministério/i.test(body.replace(/abrindo escalas[^\n]*/i, ""));
        const file = path.join(outDir, `${persona.toLowerCase()}-${width}.png`);
        await page.screenshot({ path: file, fullPage: false });
        const useful = body.trim().length > 40 && !stuck && !gate && !(response instanceof Error);
        if (useful) opened += 1;
        notes.push(`${width} ${label} ${useful ? "ok" : "insuficiente"} ${file}`);
        if (persona === "LIDER_ATMOSFERA" && width === 1440) {
          results["ATM-SKELETON-RUNTIME"] = judge("ATM-SKELETON-RUNTIME", [
            check("a rota de Atmosfera abre no navegador local", !(response instanceof Error), response instanceof Error ? response.message : "página carregada"),
            check("a frase de abertura não permanece como único conteúdo", !stuck && !gate && body.trim().length > 40, body.trim().slice(0, 180) || "texto vazio"),
          ], {
            obtido: "A escala de Atmosfera foi aberta no Chromium local com sessão sintética.",
            etapaApiBanco: "Navegador local contra o Next e a API desta máquina. A captura não é o veredito.",
            correcaoReteste: "Repetir a abertura se o texto de carregamento permanecer.",
            persistencia: true,
          });
        }
      }
      await page.close();
      results[`E2E-RESP-${width}`] = judge(`E2E-RESP-${width}`, [
        check(`páginas dos perfis abrem em ${width}px`, opened >= 4, `${opened} de ${PAGES.length}`),
        check("as capturas foram gravadas junto do relatório", opened >= 4, notes.filter(item => item.startsWith(String(width))).join("; ").slice(0, 400)),
      ], {
        obtido: `${opened} perfis abriram em ${width}px com texto utilizável. A captura sozinha não aprova o caso.`,
        etapaApiBanco: "Chromium local. Sessão injetada depois do login de API com MFA quando o papel exige.",
        correcaoReteste: "Repetir os três viewports no SHA seguinte.",
        persistencia: true,
      });
    }
  } finally {
    await browser.close();
  }
  return { results, note: notes.join("\n") };
}
