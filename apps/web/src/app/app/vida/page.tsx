import type { Metadata } from "next";
import { AppShell } from "../../../components/AppShell";
import { ChurchLifeHub } from "../../../components/church-life/ChurchLifeHub";

export const metadata: Metadata = {
  title: "Vida da igreja",
  description: "Comunicação, culto, células, Kids, trilha, contribuição e suporte da Igreja de Deus no Riacho Fundo I.",
  robots: { index: false, follow: false },
};

export default function VidaPage() {
  return <AppShell active="vida" meta="Vida da igreja"><ChurchLifeHub /></AppShell>;
}
