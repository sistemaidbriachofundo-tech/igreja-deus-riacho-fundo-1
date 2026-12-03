import { administrativeRegionPoint, locateAdministrativeRegion, type AdministrativeRegionPoint } from "./membership-map";

/**
 * Massa no formato observado no DEV publicado: 6 grupos, 5 sem publicação,
 * 1 com public_listed e nenhum WhatsApp já compatível com ^[0-9]{10,15}$.
 * Não é cadastro real e não deve ser gravado em banco compartilhado.
 */
export const LEGACY_QA_FRIENDSHIP_SNAPSHOT = [
  {
    id: "qa-legado-1", name: "Grupo Norte", publicListed: false, leaderPersonId: "ldr-1",
    meetsAtHint: "segunda 20h", meetingAddress: "QS 1 conjunto 2 casa 10, Riacho Fundo I", contactWhatsApp: null,
  },
  {
    id: "qa-legado-2", name: "Grupo Sul", publicListed: false, leaderPersonId: "ldr-2",
    meetsAtHint: "quarta 19h", meetingAddress: "Rua 3, Núcleo Bandeirante", contactWhatsApp: "(61) 98888-1111",
  },
  {
    id: "qa-legado-3", name: "Grupo Leste", publicListed: false, leaderPersonId: "ldr-3",
    meetsAtHint: null, meetingAddress: null, contactWhatsApp: "",
  },
  {
    id: "qa-legado-4", name: "Grupo Oeste", publicListed: false, leaderPersonId: "ldr-4",
    meetsAtHint: "sábado 16h", meetingAddress: "Ceilândia, DF", contactWhatsApp: "não informado",
  },
  {
    id: "qa-legado-5", name: "Grupo Sem Publicação", publicListed: false, leaderPersonId: null,
    meetsAtHint: "sexta 18h", meetingAddress: "Guará I", contactWhatsApp: "61 98888-7777",
  },
  {
    id: "qa-legado-6", name: "Grupo Centro", publicListed: true, leaderPersonId: "ldr-6",
    meetsAtHint: "terça, 19h30", meetingAddress: "QS 7 conjunto 8 casa 4, Riacho Fundo I, Brasília/DF",
    contactWhatsApp: "(61) 99999-0000",
  },
] as const;

export type LegacyFriendshipGroup = {
  id: string;
  name: string;
  publicListed: boolean;
  leaderPersonId: string | null;
  meetsAtHint: string | null;
  meetingAddress: string | null;
  contactWhatsApp: string | null;
};

export type PublicFriendshipGroup = {
  id: string;
  name: string;
  meetsAtHint: string | null;
  meetingRegion: AdministrativeRegionPoint | null;
  approximateLabel: string | null;
  contactWhatsApp: string | null;
  photoUrl: string | null;
};

const GROUP_ID = /^[A-Za-z0-9_-]{1,64}$/;
const PUBLIC_PHONE = /^\d{10,15}$/;

/** Id seguro para voltar ao grupo depois do login. Rejeita caminho e URL externa. */
export function safeGroupId(value: string | null | undefined): string | null {
  const id = (value ?? "").trim();
  return GROUP_ID.test(id) ? id : null;
}

/**
 * Só devolve dígitos quando o texto já é um telefone. Número local de 10 ou 11
 * dígitos ganha o DDI 55. Texto, vazio ou tamanho inválido não vira contato.
 */
export function authorizedWhatsAppContact(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const letters = trimmed.normalize("NFD").replace(/\p{Diacritic}/gu, "");
  if (/[a-z]/i.test(letters)) return null;
  const digits = trimmed.replace(/\D/g, "");
  const normalized = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
  return PUBLIC_PHONE.test(normalized) ? normalized : null;
}

/** Projeção pública. Grupo sem public_listed não produz registro. Endereço residencial nunca sai. */
export function projectPublicFriendshipGroup(row: {
  id: string;
  name: string;
  publicListed?: boolean;
  meetsAtHint?: string | null;
  meetingAddress?: string | null;
  contactWhatsApp?: string | null;
  photoUrl?: string | null;
}): PublicFriendshipGroup | null {
  if (row.publicListed === false) return null;
  const name = row.name.trim();
  if (!row.id || !name) return null;
  const region = administrativeRegionPoint(locateAdministrativeRegion(row.meetingAddress));
  const photo = typeof row.photoUrl === "string" && /^https:\/\//i.test(row.photoUrl) ? row.photoUrl : null;
  return {
    id: row.id,
    name,
    meetsAtHint: row.meetsAtHint?.trim() || null,
    meetingRegion: region,
    approximateLabel: region ? `Ponto aproximado · ${region.name}` : null,
    contactWhatsApp: authorizedWhatsAppContact(row.contactWhatsApp),
    photoUrl: photo,
  };
}
