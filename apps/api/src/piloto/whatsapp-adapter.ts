export const WHATSAPP_ADAPTERS = ["sandbox", "noop"] as const;
export type WhatsappAdapter = (typeof WHATSAPP_ADAPTERS)[number];

/** Sandbox grava o recibo local. Noop confirma e não entrega. Nenhum valor chama a rede. */
export function readWhatsappAdapter(env: NodeJS.ProcessEnv = process.env): WhatsappAdapter {
  return env.WHATSAPP_ADAPTER?.trim() === "noop" ? "noop" : "sandbox";
}

export function recipientConfirmed(expected: string, provided: string) {
  const left = expected.trim().toLocaleLowerCase("pt-BR");
  const right = provided.trim().toLocaleLowerCase("pt-BR");
  return left.length > 1 && left === right;
}
