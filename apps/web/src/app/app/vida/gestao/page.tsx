import type { Metadata } from "next";
import { AppShell } from "../../../../components/AppShell";
import { ChurchLifeDesk } from "../../../../components/church-life/ChurchLifeDesk";

export const metadata: Metadata = {
  title: "Gestão da vida da igreja",
  description: "Regras, publicações, contribuições, Kids, sentimento e suporte.",
  robots: { index: false, follow: false },
};

export default function VidaGestaoPage() {
  return <AppShell active="vida-gestao" meta="Gestão da vida da igreja"><ChurchLifeDesk /></AppShell>;
}
