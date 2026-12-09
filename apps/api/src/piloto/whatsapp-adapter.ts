export const WHATSAPP_ADAPTERS = ["sandbox", "noop"] as const;
export type WhatsappAdapter = (typeof WHATSAPP_ADAPTERS)[number];

/** Catálogo fechado. Prefixo solto não identifica fixture. */
export const BIRTHDAY_QA_FIXTURES = [
  { id: "qa_birthday_ana", name: "Ana Exemplo (fixture sintética)" },
  { id: "qa_birthday_lucas", name: "Lucas Exemplo (fixture sintética)" },
  { id: "qa_birthday_rita", name: "Rita Exemplo (fixture sintética)", blocked: true },
] as const;

export function findBirthdayFixture(personId: string) {
  return BIRTHDAY_QA_FIXTURES.find(item => item.id === personId) ?? null;
}

/** Produção e valor explícito off recusam fixture. Dev e teste local usam o catálogo. */
export function readFixtureRuntime(env: NodeJS.ProcessEnv = process.env): "off" | "dev" | "qa" {
  const explicit = env.WHATSAPP_FIXTURE_RUNTIME?.trim();
  if (explicit === "off") return "off";
  if (explicit === "dev" || explicit === "qa") return explicit;
  const nodeEnv = env.NODE_ENV ?? process.env.NODE_ENV;
  if (nodeEnv === "test" || nodeEnv === "development") return "dev";
  return "off";
}

/** Sandbox grava o recibo local. Noop confirma e não entrega. Nenhum valor chama a rede. */
export function readWhatsappAdapter(env: NodeJS.ProcessEnv = process.env): WhatsappAdapter {
  return env.WHATSAPP_ADAPTER?.trim() === "noop" ? "noop" : "sandbox";
}

export function recipientConfirmed(expected: string, provided: string) {
  const left = expected.trim().toLocaleLowerCase("pt-BR");
  const right = provided.trim().toLocaleLowerCase("pt-BR");
  return left.length > 1 && left === right;
}
