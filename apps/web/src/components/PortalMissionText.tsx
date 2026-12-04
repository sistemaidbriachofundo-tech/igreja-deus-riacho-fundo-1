import { defaultSiteLayout, portalMissionLines } from "../lib/site-layout";
import { withBasePath } from "../lib/paths";
import s from "./portal-mission-text.module.css";

export function PortalMissionText({ text }: { text: string }) {
  if (text !== defaultSiteLayout.hero.description) return text;
  return (
    <span className={s.statement}>
      <span className={s.accessible}>{portalMissionLines.join(" ")}</span>
      {/* Arte vetorial aprovada em 04/12: posições individuais, inclusive I e Í. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className={s.artwork} src={withBasePath("/images/rf1-missao-vetorial.svg")} alt="" width={12060} height={3740} decoding="async" fetchPriority="high" />
    </span>
  );
}
