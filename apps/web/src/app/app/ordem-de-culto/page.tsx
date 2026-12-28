import { AppShell } from "../../../components/AppShell";
import { ServiceOrderDesk } from "../../../components/pastoral/ServiceOrderDesk";

export default function DelegatedServiceOrderPage() {
  return <AppShell active="ordem-de-culto" meta="Ordem de Culto"><ServiceOrderDesk /></AppShell>;
}
