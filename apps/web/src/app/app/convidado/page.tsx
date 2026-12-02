import type { Metadata } from "next";
import { AppShell } from "../../../components/AppShell";
import { GuestHome } from "../../../components/GuestHome";

export const metadata: Metadata = {
  title: "Convidado",
  description: "Acesso do convidado, sem dados administrativos.",
  robots: { index: false, follow: false },
};

export default function ConvidadoPage() {
  return (
    <AppShell meta="Convidado" guestHome>
      <GuestHome />
    </AppShell>
  );
}
