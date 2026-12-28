import { AppShell } from "../../../../components/AppShell";
import { OrganizationAdmin } from "../../../../components/organization/OrganizationAdmin";

export default function OrganizationPage() {
  return <AppShell active="gestao-sistema" meta="Ministérios, módulos e funções"><OrganizationAdmin /></AppShell>;
}
