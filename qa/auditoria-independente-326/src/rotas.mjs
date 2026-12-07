import fs from "node:fs";
import path from "node:path";

function walkPages(dir, found = []) {
  if (!fs.existsSync(dir)) return found;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkPages(full, found);
    else if (entry.name === "page.tsx") found.push(full);
  }
  return found;
}

export function routeFromPage(appDir, file) {
  const rel = path.relative(appDir, path.dirname(file)).split(path.sep).filter(Boolean);
  const visible = rel.filter(part => !part.startsWith("(") && !part.startsWith("@"));
  return `/${visible.join("/")}${visible.length ? "/" : ""}`;
}

function visibleText(fragment) {
  return fragment
    .replace(/<[^>]+>/g, " ")
    .replace(/\{[^}]*\}/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export function controlsIn(source, file) {
  const buttons = [];
  for (const match of source.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    const attrs = match[1] ?? "";
    const label = attrs.match(/aria-label="([^"]+)"/)?.[1] ?? visibleText(match[2] ?? "");
    if (label) buttons.push({ rotulo: label, arquivo: file });
  }
  for (const match of source.matchAll(/<button\b([^>]*)\/>/g)) {
    const label = match[1]?.match(/aria-label="([^"]+)"/)?.[1];
    if (label) buttons.push({ rotulo: label, arquivo: file });
  }
  return {
    botoes: buttons.slice(0, 40),
    formularios: (source.match(/<form\b/g) ?? []).length,
    campos: (source.match(/<(?:input|textarea|select)\b/g) ?? []).length,
  };
}

function localSources(pageFile, source) {
  const files = [pageFile];
  for (const match of source.matchAll(/from\s+["'](\.[^"']+)["']/g)) {
    const target = path.resolve(path.dirname(pageFile), match[1]);
    const candidates = [target, `${target}.tsx`, `${target}.ts`];
    const found = candidates.find(candidate => fs.existsSync(candidate) && candidate.endsWith(".tsx"));
    if (!found || found.endsWith(`${path.sep}AppShell.tsx`)) continue;
    if (files.length < 6) files.push(found);
  }
  return files;
}

export function scanRoutes(productRoot) {
  const appDir = path.join(productRoot, "apps/web/src/app");
  return walkPages(appDir).map(file => {
    const source = fs.readFileSync(file, "utf8");
    const related = localSources(file, source);
    const controls = related.flatMap(relatedFile => {
      const text = relatedFile === file ? source : fs.readFileSync(relatedFile, "utf8");
      const found = controlsIn(text, path.relative(productRoot, relatedFile));
      return [{ ...found, arquivo: path.relative(productRoot, relatedFile) }];
    });
    const botoes = controls.flatMap(item => item.botoes);
    return {
      rota: routeFromPage(appDir, file),
      arquivo: path.relative(productRoot, file),
      delega: related.slice(1).map(item => path.relative(productRoot, item)),
      formularios: controls.reduce((sum, item) => sum + item.formularios, 0),
      campos: controls.reduce((sum, item) => sum + item.campos, 0),
      botoes,
    };
  }).sort((a, b) => a.rota.localeCompare(b.rota));
}
