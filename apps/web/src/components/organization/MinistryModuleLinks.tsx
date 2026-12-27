"use client";

import { useEffect, useState } from "react";
import { moduleHref, organizationRequest, type MyOrganizationAccess } from "../../lib/church-organization";
import { AppNavLink } from "../AppShell";
import ui from "../ui/ui.module.css";
import s from "./organization.module.css";

export function MinistryModuleLinks({ ministryId }: { ministryId: string }) {
  const [modules, setModules] = useState<MyOrganizationAccess["modules"]>([]);
  useEffect(() => {
    let live = true;
    void organizationRequest<MyOrganizationAccess>("/me").then(result => {
      if (live) setModules((result.modules ?? []).filter(module => module.ministryId === ministryId));
    }).catch(() => { if (live) setModules([]); });
    return () => { live = false; };
  }, [ministryId]);
  if (!modules.length) return null;
  return <section className={s.card} style={{ marginBottom: "1rem" }} aria-label="Módulos deste ministério">
    <div className={s.copy}>
      <h3>{modules.every(module => module.moduleOnly) ? "Seus módulos" : "Módulos deste ministério"}</h3>
      {modules.every(module => module.moduleOnly) && <p className={s.muted}>Seu acesso é restrito aos módulos abaixo.</p>}
    </div>
    <div className={s.actions}>{modules.map(module =>
      <AppNavLink key={module.id} className={ui.workspaceSecondary} href={moduleHref(module.id)}>Abrir {module.name}</AppNavLink>)}</div>
  </section>;
}
