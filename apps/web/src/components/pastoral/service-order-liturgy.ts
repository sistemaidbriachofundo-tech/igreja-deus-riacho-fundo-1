/** Relógio da liturgia de Riacho. A mesma regra está no domínio da API. */

export type LiturgyItem = {
  title: string;
  minutes?: number | null;
  responsible?: string | null;
  microphone?: string | null;
  equipment?: string | null;
  notes?: string | null;
};

export type FloorPost = {
  team: string;
  teamLabel: string;
  zone: string | null;
  sector: string | null;
  position: string;
  location: string | null;
  name: string;
  status: "CONFIRMED" | "PENDING" | "DECLINED" | "VAGO";
};

export const FLOOR_STATUS: Record<FloorPost["status"], string> = {
  CONFIRMED: "Confirmado",
  PENDING: "Pendente",
  DECLINED: "Recusado",
  VAGO: "Vago",
};

const TIME_ZONE = "America/Sao_Paulo";

export function liturgySchedule(serviceAt: string, items: readonly LiturgyItem[]) {
  const officialAt = new Date(serviceAt).toISOString();
  const first = items[0];
  const prelude = first && /prel[uú]dio/i.test(first.title) ? Math.max(0, Number(first.minutes) || 0) : 0;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(officialAt));
  const clock = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const sundayMorning = clock.weekday === "Sun" && clock.hour === "10" && clock.minute === "00";
  const liturgyStartsAt = sundayMorning && prelude > 0
    ? new Date(Date.parse(officialAt) - prelude * 60_000).toISOString()
    : officialAt;
  return { officialAt, liturgyStartsAt, preludeBeforeOfficial: liturgyStartsAt !== officialAt };
}

export function formatChurchTime(value: string) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export function liturgyCaption(serviceAt: string, items: readonly LiturgyItem[]) {
  const clock = liturgySchedule(serviceAt, items);
  return `Horário oficial: ${formatChurchTime(clock.officialAt)} · Início do roteiro: ${formatChurchTime(clock.liturgyStartsAt)}`;
}

export function momentStart(serviceAt: string, items: readonly LiturgyItem[], index: number) {
  const start = Date.parse(liturgySchedule(serviceAt, items).liturgyStartsAt);
  const before = items.slice(0, index).reduce((sum, item) => sum + (item.minutes ?? 0) * 60_000, 0);
  return start + before;
}

/** Roteiro vazio do editor. Pessoas ficam a definir até a escala ou a escolha pastoral. */
export const RIACHO_LITURGY_TEMPLATE: readonly LiturgyItem[] = [
  { title: "Vídeo Prelúdio", minutes: 10, responsible: "A definir", equipment: "Intercessão posicionada", notes: "Função prevista: Mídia. Equipe de apoio: intercessão posicionada." },
  { title: "Louvor e Adoração", minutes: 25, responsible: "A definir", microphone: "Ministro headset", equipment: "Backstage", notes: "Equipe de apoio: backstage." },
  { title: "Momento de Acolher", minutes: 5, responsible: "A definir", microphone: "Diretor handheld", equipment: "Recepção / conexão", notes: "Equipe de apoio: recepção e conexão." },
  { title: "IDB News", minutes: 5, responsible: "A definir", microphone: "Avisos/Generosidade handheld", equipment: "Mídia", notes: "Canal: Mic Diretor." },
  { title: "Generosidade", minutes: 5, responsible: "A definir", microphone: "Avisos/Generosidade handheld", equipment: "Ofertas / maquininhas / diaconia", notes: "Canal: Mic Diretor. Equipe de apoio: ofertas, maquininhas e diaconia." },
  { title: "Ministério de Louvor / Generosidade", minutes: 5, responsible: "A definir", microphone: "Ministro headset", equipment: "Coleta", notes: "Coleta durante o louvor." },
  { title: "Pregação e Ministração", minutes: 40, responsible: "A definir", microphone: "Pregador handheld", equipment: "Cerimonial", notes: "Equipe de apoio: cerimonial." },
  { title: "Oração pelas Famílias / Bênção Apostólica", minutes: 8, responsible: "A definir", microphone: "Pregador handheld", equipment: "Intercessão", notes: "Responsável definido pela liderança pastoral. Equipe de apoio: intercessão." },
  { title: "Instrumental de Despedida", minutes: 5, responsible: "A definir", equipment: "Backstage / recepção / conexão / estacionamento", notes: "Equipe de apoio: backstage, recepção, conexão e estacionamento." },
];
