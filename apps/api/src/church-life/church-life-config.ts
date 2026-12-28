import { BadRequestException } from "@nestjs/common";

export const CHURCH_LIFE_CONFIG_KEY = "church.life";

export type UsageStep = { title: string; body: string };

export interface ChurchLifeConfig {
  communication: boolean;
  content: boolean;
  live: boolean;
  contribution: boolean;
  cells: boolean;
  kids: boolean;
  pulse: boolean;
  tracks: boolean;
  support: boolean;
  welcomeTitle: string;
  welcomeBody: string;
  liveFallbackUrl: string;
  contributionKinds: string[];
  pulsePrompt: string;
  kidsRequireGuardian: boolean;
  usageSteps: UsageStep[];
}

export const POST_KINDS = ["NOTICE", "CONTENT", "GUIDE"] as const;
export const PULSE_MOODS = ["bem", "grato", "cansado", "triste", "precisa_conversar"] as const;
export const SUPPORT_TOPICS = ["implantacao", "uso", "acesso", "celula", "kids", "contribuicao", "outro"] as const;

const FLAGS = [
  "communication", "content", "live", "contribution", "cells", "kids", "pulse", "tracks", "support", "kidsRequireGuardian",
] as const;

export function defaultChurchLifeConfig(): ChurchLifeConfig {
  return {
    communication: true,
    content: true,
    live: true,
    contribution: true,
    cells: true,
    kids: true,
    pulse: true,
    tracks: true,
    support: true,
    welcomeTitle: "A igreja cabe no seu dia",
    welcomeBody: "Avisos, culto, célula, Kids, trilha e contribuição no mesmo lugar, com a identidade da Igreja de Deus no Riacho Fundo I.",
    liveFallbackUrl: "https://www.youtube.com/@IDBRiachoFundo1/live",
    contributionKinds: ["Dízimo", "Oferta", "Missões"],
    pulsePrompt: "Como você está chegando nesta semana?",
    kidsRequireGuardian: true,
    usageSteps: [
      { title: "Entre com o seu acesso", body: "Use a conta da igreja. O que aparece depende do seu perfil e das regras publicadas pela administração." },
      { title: "Leia o aviso da semana", body: "A comunicação da congregação chega aqui, com o conteúdo e o guia de uso." },
      { title: "Acompanhe o culto", body: "Quando houver transmissão, a live abre nesta tela. Fora do horário, o canal da igreja continua disponível." },
      { title: "Informe a contribuição", body: "Copie a chave PIX, faça a transferência e registre o valor. A tesouraria confirma o recebimento." },
      { title: "Viva a célula e a trilha", body: "Peça participação no grupo e acompanhe a trilha de conexão no seu ritmo." },
      { title: "Peça ajuda quando precisar", body: "Suporte, implantação e dúvidas de uso ficam registrados para a equipe responder." },
    ],
  };
}

function text(value: unknown, fallback: string, max: number): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return fallback;
  return trimmed;
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function httpsUrl(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!/^https:\/\/\S+$/i.test(trimmed) || trimmed.length > 300) return fallback;
  return trimmed;
}

export function parseChurchLifeConfig(value: unknown): ChurchLifeConfig {
  const base = defaultChurchLifeConfig();
  if (!value || typeof value !== "object" || Array.isArray(value)) return base;
  const row = value as Record<string, unknown>;
  const kinds = Array.isArray(row.contributionKinds)
    ? row.contributionKinds.filter((item): item is string => typeof item === "string").map(item => item.trim()).filter(item => item.length > 0 && item.length <= 40).slice(0, 8)
    : base.contributionKinds;
  const steps = Array.isArray(row.usageSteps)
    ? row.usageSteps.flatMap(item => {
      if (!item || typeof item !== "object") return [];
      const step = item as Record<string, unknown>;
      const title = text(step.title, "", 80);
      const body = text(step.body, "", 280);
      return title && body ? [{ title, body }] : [];
    }).slice(0, 8)
    : base.usageSteps;
  return {
    communication: flag(row.communication, base.communication),
    content: flag(row.content, base.content),
    live: flag(row.live, base.live),
    contribution: flag(row.contribution, base.contribution),
    cells: flag(row.cells, base.cells),
    kids: flag(row.kids, base.kids),
    pulse: flag(row.pulse, base.pulse),
    tracks: flag(row.tracks, base.tracks),
    support: flag(row.support, base.support),
    welcomeTitle: text(row.welcomeTitle, base.welcomeTitle, 80),
    welcomeBody: text(row.welcomeBody, base.welcomeBody, 280),
    liveFallbackUrl: httpsUrl(row.liveFallbackUrl, base.liveFallbackUrl),
    contributionKinds: kinds.length ? kinds : base.contributionKinds,
    pulsePrompt: text(row.pulsePrompt, base.pulsePrompt, 140),
    kidsRequireGuardian: flag(row.kidsRequireGuardian, base.kidsRequireGuardian),
    usageSteps: steps.length ? steps : base.usageSteps,
  };
}

export function assertChurchLifeConfig(value: unknown): ChurchLifeConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new BadRequestException("Envie as regras da vida da igreja.");
  }
  const row = value as Record<string, unknown>;
  for (const key of FLAGS) {
    if (typeof row[key] !== "boolean") throw new BadRequestException("Cada frente precisa estar ligada ou desligada.");
  }
  const parsed = parseChurchLifeConfig(value);
  if (typeof row.welcomeTitle !== "string" || !row.welcomeTitle.trim() || row.welcomeTitle.trim().length > 80) {
    throw new BadRequestException("Informe o título de boas-vindas.");
  }
  if (typeof row.welcomeBody !== "string" || !row.welcomeBody.trim() || row.welcomeBody.trim().length > 280) {
    throw new BadRequestException("Informe o texto de boas-vindas.");
  }
  if (typeof row.liveFallbackUrl !== "string" || !/^https:\/\/\S+$/i.test(row.liveFallbackUrl.trim())) {
    throw new BadRequestException("A live precisa de um endereço HTTPS.");
  }
  if (!Array.isArray(row.contributionKinds) || parsed.contributionKinds.length === 0) {
    throw new BadRequestException("Informe ao menos um tipo de contribuição.");
  }
  if (typeof row.pulsePrompt !== "string" || !row.pulsePrompt.trim()) {
    throw new BadRequestException("Informe a pergunta do sentimento do membro.");
  }
  if (!Array.isArray(row.usageSteps) || parsed.usageSteps.length === 0) {
    throw new BadRequestException("Informe o método de uso com ao menos um passo.");
  }
  return {
    ...parsed,
    welcomeTitle: row.welcomeTitle.trim(),
    welcomeBody: row.welcomeBody.trim(),
    liveFallbackUrl: row.liveFallbackUrl.trim(),
    pulsePrompt: row.pulsePrompt.trim(),
  };
}

type ReadDb = {
  systemSettingRevision?: {
    findFirst: (args: unknown) => Promise<{ id: string; valueJson: unknown } | null>;
  };
};

export async function readChurchLifeConfig(db: unknown, scope: { organizationId: string; churchId: string }) {
  const table = (db as ReadDb | null)?.systemSettingRevision;
  if (!table?.findFirst) return { config: defaultChurchLifeConfig(), revision: null as string | null };
  const row = await table.findFirst({
    where: {
      catalogKey: CHURCH_LIFE_CONFIG_KEY,
      organizationId: scope.organizationId,
      churchId: scope.churchId,
      lifecycle: "PUBLISHED",
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return row
    ? { config: parseChurchLifeConfig(row.valueJson), revision: row.id }
    : { config: defaultChurchLifeConfig(), revision: null };
}
