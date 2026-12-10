"use client";

import { AppShell } from "../AppShell";
import type { AuthUser } from "../../lib/api";
import { ServiceOrderDesk } from "./ServiceOrderDesk";
import { RIACHO_LITURGY_TEMPLATE, type FloorPost } from "./service-order-liturgy";

const viewer: AuthUser = {
  userId: "fixture-pastor",
  personId: "fixture-person-pastor",
  email: "pastor.fixture@example.test",
  grants: [{ roleCode: "PASTOR", organizationId: "org-qa", churchId: "church-qa" }],
};

const items = RIACHO_LITURGY_TEMPLATE.map((item, index) => {
  if (index === 2) return { ...item, responsible: "Direção QA" };
  if (index === 6) return { ...item, responsible: "Pregador QA" };
  return { ...item };
});

const floor: FloorPost[] = [
  { team: "midia", teamLabel: "Mídia", zone: "Cabine", sector: "Técnica", position: "Mídia", location: "Templo QA", name: "Pessoa QA", status: "CONFIRMED" },
  { team: "intercessao", teamLabel: "Intercessão", zone: "Frente", sector: "Altar", position: "Intercessão", location: "Templo QA", name: "A definir", status: "VAGO" },
  { team: "recepcao", teamLabel: "Recepção", zone: "Norte", sector: "Entrada", position: "Recepção", location: "Templo QA", name: "Recepção QA", status: "CONFIRMED" },
  { team: "ofertas", teamLabel: "Ofertas", zone: "Lateral", sector: "Maquininhas", position: "Ofertas", location: "Templo QA", name: "A definir", status: "VAGO" },
  { team: "conexao", teamLabel: "Conexão", zone: "Nave", sector: "Corredor", position: "Conexão", location: "Templo QA", name: "A definir", status: "VAGO" },
  { team: "backstage", teamLabel: "Backstage", zone: "Palco", sector: "Bastidores", position: "Backstage", location: "Templo QA", name: "A definir", status: "VAGO" },
  { team: "cerimonial", teamLabel: "Cerimonial", zone: "Plataforma", sector: "Púlpito", position: "Cerimonial", location: "Templo QA", name: "A definir", status: "VAGO" },
  { team: "estacionamento", teamLabel: "Estacionamento", zone: "Externo", sector: "Portão", position: "Estacionamento", location: "Templo QA", name: "A definir", status: "VAGO" },
];

const orders = [
  {
    id: "culto_ficticio_manha",
    updatedAt: "2026-12-01T12:00:00.000Z",
    title: "Culto de Domingo — manhã",
    serviceAt: "2026-12-06T13:00:00.000Z",
    notes: "Prévia fictícia para conferência local.",
    status: "DRAFT" as const,
    items,
  },
  {
    id: "culto_ficticio_publicado",
    updatedAt: "2026-12-01T12:00:00.000Z",
    title: "Culto de Domingo — manhã publicado",
    serviceAt: "2026-12-06T13:00:00.000Z",
    notes: null,
    status: "PUBLISHED" as const,
    items,
  },
];

/** Só entra no dev local quando a variável de prévia está ligada. Não é cadastro da congregação. */
export function LiturgyFixturePage() {
  return <AppShell active="pastoral" pastoralSection="ordem-de-culto" meta="Ordem de Culto" viewer={viewer}>
    <ServiceOrderDesk fixture={{
      orders,
      floors: { culto_ficticio_manha: floor, culto_ficticio_publicado: floor },
    }} />
  </AppShell>;
}
