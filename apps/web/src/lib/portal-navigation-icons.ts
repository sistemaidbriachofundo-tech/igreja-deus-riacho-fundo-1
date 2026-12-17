import type { GlyphName } from "../components/ui/UIIcon";

export const portalNavigationIcons = {
  inicio: "home", "quem-somos": "people", agenda: "calendar", "grupos-de-amizade": "family",
} as const satisfies Record<string, GlyphName>;
