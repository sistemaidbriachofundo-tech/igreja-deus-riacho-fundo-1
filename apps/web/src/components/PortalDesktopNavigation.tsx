"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { UIIcon } from "./ui/UIIcon";
import { portalNavigationIcons } from "../lib/portal-navigation-icons";
import d from "./portal-design-system.module.css";
import { PUBLIC_SECTIONS, PortalSectionLink, useActivePublicSection, type PublicSectionId } from "./PublicSectionLink";

/** Site institucional: uma página. Ministérios ficam na área autenticada. */
export function PortalDesktopNavigation({ section }: { section?: PublicSectionId }) {
  const pathname = usePathname() ?? "";
  const onHome = pathname === "/" || pathname === "";
  const active = useActivePublicSection();
  return <nav className={d.desktopNav} aria-label="Navegação do site público">
    {PUBLIC_SECTIONS.map(item =>
      <PortalSectionLink key={item.id} sectionId={item.id} current={(section ?? (onHome ? active : null)) === item.id}>
        {!section && <UIIcon name={portalNavigationIcons[item.id]} size={16} />}{item.label}
      </PortalSectionLink>
    )}
    <Link href="/vida/" aria-current={pathname.startsWith("/vida") ? "page" : undefined}>
      {!section && <UIIcon name="church" size={16} />}Vida da igreja
    </Link>
  </nav>;
}
