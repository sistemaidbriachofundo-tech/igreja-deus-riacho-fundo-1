import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { toHtml } from "./relatorio.mjs";

const reports = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../reports");
const matrizPath = path.join(reports, "matriz.json");
const externosPath = path.join(reports, "casos-externos.json");
const report = JSON.parse(fs.readFileSync(matrizPath, "utf8"));
report.externos = JSON.parse(fs.readFileSync(externosPath, "utf8"));
fs.writeFileSync(matrizPath, `${JSON.stringify(report, null, 2)}\n`);
const htmlPath = path.join(reports, "relatorio.html");
fs.writeFileSync(htmlPath, toHtml(report));
const pdfPath = path.join(reports, "relatorio.pdf");
execFileSync("google-chrome", [
  "--headless=new",
  "--disable-gpu",
  "--no-sandbox",
  "--no-pdf-header-footer",
  "--virtual-time-budget=8000",
  `--print-to-pdf=${pdfPath}`,
  `file://${htmlPath}`,
], { stdio: "ignore", timeout: 20000 });
console.log("relatorio atualizado com casos externos");
