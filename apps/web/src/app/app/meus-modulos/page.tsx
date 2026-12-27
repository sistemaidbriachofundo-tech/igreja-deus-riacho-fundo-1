import { AppShell } from "../../../components/AppShell";
import { ModuleWorkspace } from "../../../components/organization/ModuleWorkspace";

export default function MyModulesPage() {
  return <AppShell active="meus-modulos" meta="Meus módulos"><ModuleWorkspace /></AppShell>;
}
