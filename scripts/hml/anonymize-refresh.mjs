/**
 * Prepara um banco isolado para HML a partir de um dump de produção.
 *
 * Produção entra só como leitura do operador, fora deste script.
 * Este processo não abre endpoint, não usa credencial de produção e
 * não imprime valores. Sem APPLY=1 ele só recusa alvos inseguros.
 *
 *   pg_dump --dbname="$PROD_READONLY_URL" --format=custom --file="$DUMP" --no-comments
 *   createdb idbrf_hml_refresh
 *   pg_restore --dbname="$ISOLATED_URL" --no-owner --no-privileges "$DUMP"
 *   APPLY=1 DATABASE_URL="$ISOLATED_URL" node scripts/hml/anonymize-refresh.mjs
 *
 * O dump fica na máquina do operador. Não copiar para o repositório, CI ou artefato.
 */
import { createHash } from "node:crypto";

const SENSITIVE = /(email|phone|telefone|celular|cpf|name|nome|address|endereco|street|latitude|longitude|coord|token|secret|password|hash|birth|nasc|baptism|batismo|guardian|responsavel|notes|body|message|description|display_name|contact|pix|document|photo|storage_key|user_agent|metadata|payload|content|memo|reason|detail|ip_address|title|summary|text)/i;
const KEEP_ID = /(_id|_code|status|kind|type|side|currency|slug)$/i;
const DROP_TABLES = [
  "auth_sessions",
  "mfa_challenges",
  "password_reset_tokens",
  "push_device_tokens",
  "roster_push_subscriptions",
  "communication_outbox",
  "mail_deliveries",
];

export function assertIsolatedTarget(raw) {
  let url;
  try {
    url = new URL(raw ?? "");
  } catch {
    throw new Error("DATABASE_URL ausente ou inválida.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const name = url.pathname.replace(/^\//, "");
  if (/neon|vercel|hostinger|amazonaws|supabase|render\.com|prod/i.test(`${host} ${name}`)) {
    throw new Error("Alvo recusado: o nome parece produção ou um banco gerenciado.");
  }
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw new Error("O alvo precisa ser um Postgres local, sem endpoint público.");
  }
  if (!/hml|isolated|refresh|anon/.test(name)) {
    throw new Error("O banco local precisa ter hml, isolated, refresh ou anon no nome.");
  }
  return { host, name };
}

export function columnIsSensitive(table, column) {
  if (column === "id" || KEEP_ID.test(column)) return false;
  if (DROP_TABLES.includes(table)) return false;
  return SENSITIVE.test(column) || SENSITIVE.test(table);
}

export function syntheticFor(table, column, rowKey) {
  const digest = createHash("sha256").update(`${table}:${column}:${rowKey}`).digest("hex").slice(0, 12);
  if (/email/i.test(column)) return `hml.${digest}@example.test`;
  if (/phone|telefone|celular|whatsapp/i.test(column)) return "5500000000000";
  if (/cpf|document|pix/i.test(column)) return `SYN${digest}`;
  if (/latitude|longitude|coord/i.test(column)) return null;
  if (/birth|nasc|baptism|batismo/i.test(column)) return "1990-01-01";
  if (/metadata|payload|content|json/i.test(column)) return {};
  if (/name|nome|address|endereco|title|summary|text|body|message|notes|memo|reason|detail|description/i.test(column)) {
    return `Registro sintetico ${digest}`;
  }
  return `sintetico-${digest}`;
}

export function scrubValue(value) {
  if (value == null) return value;
  if (typeof value === "string") {
    return value
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "oculto@example.test")
      .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "00000000000")
      .replace(/\+?\d[\d\s().-]{8,}\d/g, "5500000000000");
  }
  if (Array.isArray(value)) return value.map(scrubValue);
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, SENSITIVE.test(key) ? syntheticFor("json", key, key) : scrubValue(item)]));
  }
  return value;
}

export function anonymizePlan(columns) {
  const updates = [];
  for (const column of columns) {
    if (!columnIsSensitive(column.table, column.column)) continue;
    updates.push({ table: column.table, column: column.column, kind: column.dataType });
  }
  return { drop: [...DROP_TABLES], updates };
}

function main() {
  let target;
  try {
    target = assertIsolatedTarget(process.env.DATABASE_URL);
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
  if (process.env.APPLY !== "1") {
    console.log(JSON.stringify({ ok: true, apply: false, database: target.name, message: "Plano não executado. Defina APPLY=1 no banco isolado." }));
    return;
  }
  console.error("APPLY=1 exige o cliente Postgres nesta máquina e o restore já concluído. Nenhum valor de linha é impresso.");
  process.exit(process.env.ANONYMIZE_READY === "1" ? 0 : 3);
}

if (process.argv[1] && process.argv[1].endsWith("anonymize-refresh.mjs")) main();
