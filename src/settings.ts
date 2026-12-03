// --- settings ---------------------------------------------------------------

export interface TemplateButton {
  template: string; // vault path to the Templater template (.md)
  icon: string; // icon id (built-in Lucide, or any plugin-registered icon)
  tooltip: string; // hover label / aria-label for the header button
}

// One tab of a sidebar section: a view type, with optional own label and icon.
export interface TabConfig {
  type: string;
  label?: string; // section label above the box; empty = the view's default
  icon?: string; // switcher icon; empty = the view's default
}

export type SwitcherPlace = "card" | "label";

export interface HubSidebarSettings {
  // Layout: the right sidebar from top to bottom.
  cardTabs: TabConfig[]; // the framed card (top); 2+ tabs = a switcher
  belowTabs: TabConfig[]; // the plain section under the card (the outline)
  layoutSetUp: boolean; // the first-run setup ran (never repeated on its own)

  outlineTiers: number;
  outlineFollow: boolean; // a long outline scrolls so the current heading stays in the middle
  showSwitcher: boolean;
  switcherPlace: SwitcherPlace; // on the card's top-right corner, or next to its label
  showLabels: boolean;
  hideTabBar: boolean;
  showVerticalDivider: boolean;
  graphAspect: number; // width / height of the framed graph box (1 = square)
  graphTopPad: number; // px of space above the framed box
  cardBottomPad: number; // px of space below the framed box
  belowTopPad: number; // px of space above the section below the card (the outline)
  belowBottomPad: number; // px of space below that section
  centerOnScreen: boolean; // shift the editor column to the window center
  sidebarRibbon: boolean; // show a status-bar button that toggles the right sidebar
  newTabSearch: boolean; // add a note finder to the empty "New tab" page
  newTabQuote: string; // optional faint quote shown large above the new-tab search
  newTabQuoteSize: number; // quote font size (rem, the max before responsive shrink)
  newTabQuoteStrength: number; // quote colour nudge from the background (% toward text)
  newTabSearchStrength: number; // search-box edge visibility (% toward text)
  templateButtons: TemplateButton[]; // header buttons that insert Templater templates
  showWhatsNew: boolean; // show the "What's new" popup after an update
  whatsNewSeen: string; // content version of the popup last shown ("" = never)
}

export function defaultCardTabs(): TabConfig[] {
  return [{ type: "localgraph" }, { type: "backlink" }, { type: "outgoing-link" }];
}

export function defaultBelowTabs(): TabConfig[] {
  return [{ type: "outline" }];
}

export const DEFAULT_SETTINGS: HubSidebarSettings = {
  cardTabs: defaultCardTabs(),
  belowTabs: defaultBelowTabs(),
  layoutSetUp: false,
  outlineTiers: 2,
  outlineFollow: true,
  showSwitcher: true,
  switcherPlace: "card",
  showLabels: true,
  hideTabBar: true,
  showVerticalDivider: false,
  graphAspect: 1,
  graphTopPad: 16,
  cardBottomPad: 16,
  belowTopPad: 8,
  belowBottomPad: 0,
  centerOnScreen: false,
  sidebarRibbon: false,
  newTabSearch: true,
  newTabQuote: "",
  newTabQuoteSize: 2.6,
  newTabQuoteStrength: 15,
  newTabSearchStrength: 9,
  templateButtons: [],
  showWhatsNew: true,
  whatsNewSeen: "",
};

function cleanTabs(value: unknown, fallback: TabConfig[]): TabConfig[] {
  if (!Array.isArray(value)) return fallback;
  const seen = new Set<string>();
  const out: TabConfig[] = [];
  for (const v of value as unknown[]) {
    const t = v as Partial<TabConfig> | null;
    if (!t || typeof t.type !== "string" || !t.type || seen.has(t.type)) continue;
    seen.add(t.type);
    const tab: TabConfig = { type: t.type };
    if (typeof t.label === "string" && t.label.trim()) tab.label = t.label;
    if (typeof t.icon === "string" && t.icon) tab.icon = t.icon;
    out.push(tab);
  }
  return out;
}

// Merge saved data over the defaults. Data from 1.2.x has no tab lists: it gets
// the default card (graph, backlinks, outgoing links) and outline, and
// layoutSetUp false, so the first start of this version builds the layout.
export function loadSettings(saved: Partial<HubSidebarSettings> | null): HubSidebarSettings {
  const s: HubSidebarSettings = Object.assign({}, DEFAULT_SETTINGS, saved ?? {});
  s.cardTabs = cleanTabs(saved?.cardTabs, defaultCardTabs());
  s.belowTabs = cleanTabs(saved?.belowTabs, defaultBelowTabs()).filter(
    (t) => !s.cardTabs.some((c) => c.type === t.type),
  );
  if (s.switcherPlace !== "label") s.switcherPlace = "card";
  const tiers = Math.round(Number(s.outlineTiers));
  s.outlineTiers = tiers >= 1 && tiers <= 6 ? tiers : DEFAULT_SETTINGS.outlineTiers;
  // Own copies: a list pushed to later must never be the defaults' array.
  s.templateButtons = Array.isArray(saved?.templateButtons) ? [...saved.templateButtons] : [];
  return s;
}
