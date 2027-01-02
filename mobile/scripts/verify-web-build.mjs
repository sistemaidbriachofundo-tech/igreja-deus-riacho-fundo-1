import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const exportDir = new URL("../../apps/web/out/", import.meta.url);
const index = new URL("index.html", exportDir);
const privacy = new URL("privacidade/index.html", exportDir);
const deletion = new URL("excluir-conta/index.html", exportDir);

async function requireFile(url, message) {
  try {
    const info = await stat(url);
    if (!info.isFile()) throw new Error(message);
  } catch {
    console.error(message);
    process.exit(1);
  }
}

await requireFile(index, "Export Next.js não encontrado. Compile o site com IDBRF_STATIC_APEX=1 antes de sincronizar o app.");
await requireFile(privacy, "A página /privacidade/ precisa entrar no pacote do aplicativo.");
await requireFile(deletion, "A página /excluir-conta/ precisa entrar no pacote do aplicativo.");

const html = await readFile(index, "utf8");
if (html.includes("/igreja-deus-riacho-fundo-1/_next/")) {
  console.error("Export com prefixo do GitHub Pages detectado. O app requer assets na raiz.");
  process.exit(1);
}
if (!html.includes("/_next/")) {
  console.error("Nenhum asset Next.js /_next/ encontrado no HTML.");
  process.exit(1);
}
const { readdir } = await import("node:fs/promises");
async function exportMentionsApi(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const next = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
    if (entry.isDirectory()) {
      if (await exportMentionsApi(next)) return true;
    } else if (entry.name.endsWith(".js") || entry.name.endsWith(".html")) {
      const text = await readFile(next, "utf8");
      if (text.includes("https://api.igrejadeusrf1.com.br")) return true;
    }
  }
  return false;
}
if (!(await exportMentionsApi(exportDir))) {
  console.error("O pacote das lojas precisa apontar para a API de produção.");
  process.exit(1);
}
console.log(`Export web encontrado: ${fileURLToPath(index)}`);
