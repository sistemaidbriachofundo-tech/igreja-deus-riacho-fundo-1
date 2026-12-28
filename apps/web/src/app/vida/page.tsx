import type { Metadata } from "next";
import { PublicPage } from "../../components/PublicPortal";
import { PublicChurchLife } from "../../components/church-life/PublicChurchLife";

export const metadata: Metadata = {
  title: "Vida da igreja",
  description: "Comunicação, live, grupos, contribuição e o caminho para o aplicativo da Igreja de Deus no Riacho Fundo I.",
};

export default function PublicChurchLifePage() {
  return <PublicPage><main id="conteudo" tabIndex={-1}><PublicChurchLife /></main></PublicPage>;
}
