import fs from "node:fs";
import path from "node:path";

/** Remove comentários sem apagar texto dentro de aspas. */
export function stripComments(source) {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const pair = source.slice(i, i + 2);
    if (pair === "/*") {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
      out += " ";
      continue;
    }
    if (pair === "//") {
      const end = source.indexOf("\n", i);
      i = end === -1 ? source.length : end;
      continue;
    }
    const quote = source[i];
    if (quote === "\"" || quote === "'" || quote === "`") {
      out += quote;
      i += 1;
      while (i < source.length) {
        out += source[i];
        if (source[i] === "\\") {
          i += 1;
          if (i < source.length) out += source[i];
        } else if (source[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    out += source[i];
    i += 1;
  }
  return out;
}

function extractDelimited(source, openIndex, openChar, closeChar) {
  if (source[openIndex] !== openChar) return null;
  let depth = 0;
  for (let i = openIndex; i < source.length; i += 1) {
    if (source[i] === openChar) depth += 1;
    else if (source[i] === closeChar) {
      depth -= 1;
      if (depth === 0) return source.slice(openIndex + 1, i);
    }
  }
  return null;
}

export function rolesFromExpr(expr, constants = {}) {
  const roles = [];
  const unresolved = [];
  for (const spread of expr.matchAll(/\.\.\.([A-Za-z_][A-Za-z0-9_]*)/g)) {
    const name = spread[1];
    const known = constants[name];
    if (known) roles.push(...known.roles);
    else unresolved.push(name);
  }
  for (const role of expr.matchAll(/ROLE_CODES\.([A-Z][A-Z0-9_]*)/g)) roles.push(role[1]);
  for (const role of expr.matchAll(/["']([A-Z][A-Z0-9_]{2,})["']/g)) roles.push(role[1]);
  return {
    roles: [...new Set(roles)].sort(),
    unresolved: [...new Set(unresolved)],
  };
}

export function parseRoleConstants(source) {
  const raw = [];
  const re = /const\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?::[^=]+?)?=\s*\[/g;
  for (const match of source.matchAll(re)) {
    const body = extractDelimited(source, match.index + match[0].length - 1, "[", "]");
    if (body != null) raw.push({ name: match[1], body });
  }
  const constants = {};
  for (const item of raw) constants[item.name] = rolesFromExpr(item.body, constants);
  return constants;
}

function lastRoles(region, constants) {
  let found = null;
  const re = /@Roles\s*\(/g;
  for (const match of region.matchAll(re)) {
    const expr = extractDelimited(region, match.index + match[0].length - 1, "(", ")");
    if (expr != null) found = rolesFromExpr(expr, constants);
  }
  return found;
}

function controllerPrefix(head) {
  const match = head.match(/@Controller\s*\(\s*(?:["']([^"']*)["']|\{[^)]*?path\s*:\s*["']([^"']*)["'])/);
  return (match?.[1] ?? match?.[2] ?? "").replace(/^\/+|\/+$/g, "");
}

function joinRoute(prefix, methodPath) {
  const parts = [prefix, methodPath.replace(/^\/+|\/+$/g, "")].filter(Boolean);
  return `/${parts.join("/")}`;
}

function parseMethods(body, prefix, classRoles, constants, file, endpoints) {
  const re = /@(Get|Post|Patch|Put|Delete|Head)\s*\(/g;
  const marks = [...body.matchAll(re)].map(match => ({
    method: match[1].toUpperCase(),
    index: match.index,
    decoratorEnd: match.index + match[0].length,
  }));
  for (let i = 0; i < marks.length; i += 1) {
    const current = marks[i];
    const previous = i === 0 ? 0 : marks[i - 1].decoratorEnd;
    const window = body.slice(previous, current.index);
    const methodRoles = lastRoles(window, constants);
    const pathExpr = extractDelimited(body, current.decoratorEnd - 1, "(", ")");
    const pathMatch = pathExpr?.match(/["']([^"']*)["']/);
    const methodPath = pathMatch?.[1] ?? "";
    const isPublic = /@Public\s*\(/.test(window);
    const chosen = methodRoles ?? classRoles ?? { roles: [], unresolved: [] };
    endpoints.push({
      method: current.method,
      path: joinRoute(prefix, methodPath),
      roles: isPublic ? [] : chosen.roles,
      unresolved: isPublic ? [] : chosen.unresolved,
      public: isPublic,
      inherited: !isPublic && !methodRoles,
      file,
    });
  }
}

export function parseControllers(source, file = "controller.ts") {
  const clean = stripComments(source);
  const constants = parseRoleConstants(clean);
  const endpoints = [];
  const marks = [...clean.matchAll(/@Controller\s*\(/g)].map(match => match.index);
  marks.push(clean.length);
  for (let i = 0; i < marks.length - 1; i += 1) {
    const slice = clean.slice(marks[i], marks[i + 1]);
    const classMatch = slice.match(/class\s+[A-Za-z0-9_]+\s*(?:extends\s+[^{]+)?\{/);
    if (!classMatch || classMatch.index == null) continue;
    const brace = classMatch.index + classMatch[0].length - 1;
    const head = slice.slice(0, brace);
    const body = extractDelimited(slice, brace, "{", "}");
    if (body == null) continue;
    parseMethods(body, controllerPrefix(head), lastRoles(head, constants), constants, file, endpoints);
  }
  return endpoints;
}

export function scanControllers(productRoot) {
  const dir = path.join(productRoot, "apps/api/src");
  const files = [];
  const walk = current => {
    if (!fs.existsSync(current)) return;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".controller.ts")) files.push(full);
    }
  };
  walk(dir);
  return files.flatMap(file => parseControllers(fs.readFileSync(file, "utf8"), path.relative(productRoot, file)));
}

export function findEndpoints(endpoints, method, route) {
  return endpoints.filter(item => item.method === method && item.path === route);
}
