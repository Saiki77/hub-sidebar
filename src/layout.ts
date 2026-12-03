import {
  App,
  FileView,
  Platform,
  SplitDirection,
  WorkspaceItem,
  WorkspaceLeaf,
  WorkspaceTabs,
} from "obsidian";
import { HubSidebarSettings, TabConfig } from "./settings";
import { corePluginOf, enableCorePlugin, isRegistered, leafType } from "./views";

// --- the right sidebar as sections ------------------------------------------
//
// A section is one tab group of the right sidebar. The card is the group that
// holds most of the card's view types; the section below it is the next best
// group for its own types. Every leaf in a section's group is one of its tabs:
// views from other plugins that land there (dragged in, or opened with
// getRightLeaf) become switcher tabs too, and the settings follow.

export type SectionKind = "card" | "below";

export interface LiveSection {
  kind: SectionKind;
  tabs: TabConfig[]; // the settings list (live reference)
  group: WorkspaceTabs | null;
  leaves: WorkspaceLeaf[]; // switcher order: the settings order, then the rest
}

// --- narrow types for undocumented-but-stable Obsidian internals ------------

interface ParentInternals {
  children?: WorkspaceItem[];
  direction?: string;
  currentTab?: number;
  selectTab?: (leaf: WorkspaceLeaf) => void;
  containerEl?: HTMLElement;
  setDimension?: (percent: number | null) => void;
  recomputeChildrenDimensions?: () => void;
}

function children(item: WorkspaceItem | null | undefined): WorkspaceItem[] {
  return (item as unknown as ParentInternals | null)?.children ?? [];
}

// Leaf types that are never tabs of a section: a blank "New tab" leaf (also what
// the setup's placeholder is until it gets its view).
const NOT_A_TAB = new Set(["empty", ""]);

// Views that show one note and take it in their state.
const FILE_VIEWS = new Set(["localgraph", "backlink", "outgoing-link"]);

export interface SetUpResult {
  missing: string[]; // view types that are not available (plugin off or removed)
}

export class SidebarLayout {
  // True while setUp() moves leaves around: the many layout-change events it
  // fires must not be read as the user dragging tabs.
  building = false;

  constructor(
    private readonly app: App,
    private readonly settings: () => HubSidebarSettings,
  ) {}

  // --- reading the workspace -------------------------------------------------

  // Tab groups of the right sidebar, top to bottom.
  groups(): WorkspaceTabs[] {
    const out: WorkspaceTabs[] = [];
    const walk = (item: WorkspaceItem) => {
      if (item instanceof WorkspaceTabs) out.push(item);
      else for (const c of children(item)) walk(c);
    };
    walk(this.app.workspace.rightSplit);
    return out;
  }

  leavesOf(group: WorkspaceTabs | null): WorkspaceLeaf[] {
    return children(group).filter((c): c is WorkspaceLeaf => c instanceof WorkspaceLeaf);
  }

  specs(): { kind: SectionKind; tabs: TabConfig[] }[] {
    const s = this.settings();
    return [
      { kind: "card", tabs: s.cardTabs },
      { kind: "below", tabs: s.belowTabs },
    ];
  }

  resolve(): LiveSection[] {
    const groups = Platform.isMobile ? [] : this.groups();
    const taken = new Set<WorkspaceTabs>();
    return this.specs().map(({ kind, tabs }) => {
      const types = new Set(tabs.map((t) => t.type));
      let best: WorkspaceTabs | null = null;
      let bestScore = 0;
      for (const g of groups) {
        if (taken.has(g)) continue;
        const score = this.leavesOf(g).filter((l) => types.has(leafType(l))).length;
        if (score > bestScore) {
          best = g;
          bestScore = score;
        }
      }
      if (best) taken.add(best);
      return { kind, tabs, group: best, leaves: best ? this.ordered(best, tabs) : [] };
    });
  }

  private ordered(group: WorkspaceTabs, tabs: TabConfig[]): WorkspaceLeaf[] {
    const rest = this.leavesOf(group).filter((l) => !NOT_A_TAB.has(leafType(l)));
    const out: WorkspaceLeaf[] = [];
    for (const t of tabs) {
      const i = rest.findIndex((l) => leafType(l) === t.type);
      if (i !== -1) out.push(...rest.splice(i, 1));
    }
    return out.concat(rest);
  }

  // The tab currently shown in a section's group.
  currentLeaf(section: LiveSection): WorkspaceLeaf | null {
    const g = section.group as unknown as ParentInternals | null;
    const all = this.leavesOf(section.group);
    const leaf = g && typeof g.currentTab === "number" ? all[g.currentTab] : null;
    return leaf ?? null;
  }

  // The layout is "arranged" when every section with tabs has its own group,
  // those groups are the top groups of the sidebar in order, and no section's
  // group holds a view the settings put in the other section.
  isArranged(live: LiveSection[]): boolean {
    const used = live.filter((s) => s.tabs.length);
    if (used.some((s) => !s.group)) return false;
    const groups = this.groups();
    for (let i = 0; i < used.length; i++) if (groups[i] !== used[i].group) return false;
    for (const s of used) {
      for (const leaf of this.leavesOf(s.group)) {
        const type = leafType(leaf);
        const owner = used.find((x) => x.tabs.some((t) => t.type === type));
        if (owner && owner !== s) return false;
      }
    }
    return true;
  }

  // --- the settings follow the workspace (dynamic tabs) ----------------------

  // A view dragged into a section (or opened there by its plugin) joins that
  // section's list; a view dragged out of it into another sidebar group leaves
  // it. Returns true when a list changed. Never runs during setUp().
  syncFromWorkspace(live: LiveSection[]): boolean {
    // Only a layout the plugin built is followed: before the first setUp() the
    // sidebar is still the user's own (or Obsidian's default) arrangement.
    if (this.building || Platform.isMobile || !this.settings().layoutSetUp) return false;
    let changed = false;
    for (const s of live) {
      if (!s.group) continue;
      for (const leaf of this.leavesOf(s.group)) {
        const type = leafType(leaf);
        if (NOT_A_TAB.has(type) || s.tabs.some((t) => t.type === type)) continue;
        // Keep a label/icon the user gave it in the other section.
        let config: TabConfig = { type };
        for (const other of live) {
          const i = other.tabs.findIndex((t) => t.type === type);
          if (i !== -1) config = other.tabs.splice(i, 1)[0];
        }
        s.tabs.push(config);
        changed = true;
      }
      for (let i = s.tabs.length - 1; i >= 0; i--) {
        const type = s.tabs[i].type;
        if (this.leavesOf(s.group).some((l) => leafType(l) === type)) continue;
        if (this.findInSidebars(type, s.group)) {
          s.tabs.splice(i, 1);
          changed = true;
        }
      }
    }
    return changed;
  }

  // --- changing the workspace ------------------------------------------------

  // A leaf of `type` in either sidebar, outside `group`.
  private findInSidebars(type: string, group: WorkspaceTabs | null): WorkspaceLeaf | null {
    const { leftSplit, rightSplit } = this.app.workspace;
    let found: WorkspaceLeaf | null = null;
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (found || leaf.parent === group || leafType(leaf) !== type) return;
      const root = leaf.getRoot();
      if (root === leftSplit || root === rightSplit) found = leaf;
    });
    return found;
  }

  private direction(): SplitDirection {
    const d = (this.app.workspace.rightSplit as unknown as ParentInternals).direction;
    return d === "vertical" ? "vertical" : "horizontal";
  }

  // A new tab group in the right sidebar, right after `after`, or at the very
  // top when `after` is null. Returns its first (blank) leaf.
  private newGroup(after: WorkspaceLeaf | null): WorkspaceLeaf | null {
    const ws = this.app.workspace;
    if (after) return ws.createLeafBySplit(after, this.direction(), false);
    const top = this.leavesOf(this.groups()[0] ?? null)[0];
    if (top) return ws.createLeafBySplit(top, this.direction(), true);
    return ws.getRightLeaf(true);
  }

  // Puts every listed tab of the section into its group: moves the view from
  // wherever it sits in a sidebar (keeping its state), or opens a new one.
  private async fill(
    section: LiveSection,
    blank: WorkspaceLeaf | null,
    missing: string[],
  ): Promise<WorkspaceLeaf[]> {
    const group = section.group;
    const added: WorkspaceLeaf[] = [];
    if (!group) return added;
    for (const tab of section.tabs) {
      if (this.leavesOf(group).some((l) => leafType(l) === tab.type)) continue;
      const core = corePluginOf(tab.type);
      if (core && !isRegistered(this.app, tab.type)) await enableCorePlugin(this.app, core);
      if (!isRegistered(this.app, tab.type)) {
        missing.push(tab.type);
        continue;
      }
      const source = this.findInSidebars(tab.type, group);
      // A new graph / links view starts on the open note; without it, it stays
      // empty until the next note opens.
      const file = this.currentNote();
      const state = source
        ? source.getViewState()
        : { type: tab.type, state: file && FILE_VIEWS.has(tab.type) ? { file } : {} };
      source?.detach();
      const leaf =
        blank ??
        this.app.workspace.createLeafInParent(
          group,
          this.leavesOf(group).length,
        );
      blank = null;
      await leaf.setViewState({ ...state, active: false });
      if (!source && tab.type === "localgraph") await this.closeGraphControls(leaf, file);
      added.push(leaf);
    }
    blank?.detach(); // nothing could be placed in a new group
    return added;
  }

  // The note in the editor. Not getActiveFile(): while the setup runs, the
  // active pane can be a sidebar pane, and then that returns nothing.
  private currentNote(): string | undefined {
    const ws = this.app.workspace;
    const view = ws.getMostRecentLeaf()?.view;
    if (view instanceof FileView && view.file) return view.file.path;
    return ws.getActiveFile()?.path;
  }

  // A new local graph opens with its settings panel unfolded over the graph;
  // the card shows it folded (the cog in the corner), as after a first click.
  // `file`: the note it opened on; the state read back right after opening
  // may not hold it yet, and writing that state back would empty the graph.
  private async closeGraphControls(leaf: WorkspaceLeaf, file: string | undefined) {
    const vs = leaf.getViewState();
    const state = (vs.state ?? {}) as { options?: Record<string, unknown>; file?: string };
    if (!state.options || state.options.close !== false) return;
    state.options.close = true;
    if (file && !state.file) state.file = file;
    await leaf.setViewState({ ...vs, state, active: false });
  }

  // New groups share the sidebar height equally, which cuts off a square graph
  // box. Give the card the height its box needs, the section below most of the
  // rest, and other tab groups what is left. Internal API; best effort.
  private sizeGroups(live: LiveSection[]) {
    try {
      const split = this.app.workspace.rightSplit as unknown as ParentInternals & { size?: number };
      const main = this.app.workspace.rootSplit as unknown as ParentInternals;
      // A sidebar that just opened has no size yet: the main area is as tall,
      // and the sidebar keeps its width in `size`.
      const height = split.containerEl?.clientHeight || main.containerEl?.clientHeight || 0;
      const width = split.size || split.containerEl?.clientWidth || 0;
      if (height < 200 || width < 100) return; // collapsed or not laid out yet
      const s = this.settings();
      const card = live.find((x) => x.kind === "card" && x.group);
      const below = live.find((x) => x.kind === "below" && x.group);
      const others = this.groups().filter((g) => g !== card?.group && g !== below?.group);
      const graph = card?.leaves[0] && leafType(card.leaves[0]) === "localgraph";
      // inset top + label row + box + inset bottom (+ a little air)
      const need = s.graphTopPad + 28 + (width - 32) / (s.graphAspect || 1) + s.cardBottomPad + 8;
      const cardPct = card ? Math.min(75, Math.max(25, graph ? (need / height) * 100 : 45)) : 0;
      const rest = 100 - cardPct;
      const belowPct = below ? (others.length ? rest * 0.65 : rest) : 0;
      const otherPct = others.length ? (rest - belowPct) / others.length : 0;
      const dim = (g: WorkspaceTabs | null | undefined, pct: number) =>
        (g as unknown as ParentInternals | null)?.setDimension?.(pct);
      dim(card?.group, cardPct);
      dim(below?.group, belowPct);
      for (const g of others) dim(g, otherPct);
      split.recomputeChildrenDimensions?.();
    } catch {
      /* the default sizes stay */
    }
  }

  // Makes the card's tab group exactly as tall as its graph box needs (inset
  // above, label row, box, inset below), so "Graph box shape" and the spacing
  // settings show in full and nothing is cut off. The other groups of the
  // sidebar share the rest in their current proportions. Runs when a setting
  // or the sidebar width changes. Internal API; best effort.
  fitCard(): boolean {
    try {
      if (Platform.isMobile || this.app.workspace.rightSplit.collapsed) return false;
      const card = this.resolve().find((x) => x.kind === "card");
      const group = card?.group as unknown as ParentInternals | null;
      const graph = card?.leaves.find((l) => leafType(l) === "localgraph");
      const split = this.app.workspace.rightSplit as unknown as ParentInternals;
      const siblings = children(this.app.workspace.rightSplit) as unknown as ParentInternals[];
      if (!card || !group?.containerEl || !graph || siblings.length < 2) return false;
      if (!siblings.includes(group)) return false; // nested split: leave it alone
      const groupEl = group.containerEl;
      const width = groupEl.clientWidth;
      if (width < 80) return false;
      const s = this.settings();
      const header = groupEl.querySelector<HTMLElement>(":scope > .workspace-tab-header-container");
      let head = 0;
      groupEl.querySelectorAll<HTMLElement>(".workspace-leaf.hub-card > .hub-head").forEach((h) => {
        head = Math.max(head, h.offsetHeight);
      });
      if (!head && s.showLabels) head = 22;
      // box: inner width (16 px inset each side, 1 px border each side) / shape
      const box = Math.min(Math.round((width - 34) / (s.graphAspect || 1)), window.innerHeight * 0.7) + 2;
      const need = (header?.offsetHeight ?? 0) + s.graphTopPad + head + box + s.cardBottomPad;
      const heights = siblings.map((c) => c.containerEl?.offsetHeight ?? 0);
      const total = heights.reduce((a, b) => a + b, 0);
      const mine = heights[siblings.indexOf(group)];
      if (total < 100 || Math.abs(mine - need) <= 2) return false;
      const cardPct = Math.min(90, Math.max(10, (need / total) * 100));
      const rest = total - mine;
      siblings.forEach((c, i) => {
        const pct = c === group ? cardPct : rest > 0 ? (heights[i] / rest) * (100 - cardPct) : (100 - cardPct) / (siblings.length - 1);
        c.setDimension?.(pct);
      });
      split.recomputeChildrenDimensions?.();
      this.app.workspace.requestSaveLayout();
      return true;
    } catch {
      return false;
    }
  }

  private select(section: LiveSection, leaf: WorkspaceLeaf | undefined, reveal: boolean) {
    if (!leaf || !section.group) return;
    const g = section.group as unknown as ParentInternals;
    if (reveal || typeof g.selectTab !== "function") void this.app.workspace.revealLeaf(leaf);
    else g.selectTab(leaf);
  }

  // Builds the layout from the settings: the card on top, the section below it
  // under the card, every listed tab in its section. Other sidebar tabs stay,
  // below the sections. Safe to run again: an arranged sidebar only gets the
  // tabs it misses.
  async setUp(): Promise<SetUpResult> {
    const missing: string[] = [];
    if (Platform.isMobile) return { missing };
    const ws = this.app.workspace;
    const editor = ws.getMostRecentLeaf();
    this.building = true;
    try {
      let live = this.resolve();
      const blanks = new Map<SectionKind, WorkspaceLeaf>();
      if (!this.isArranged(live)) {
        let after: WorkspaceLeaf | null = null;
        for (const s of live) {
          if (!s.tabs.length) continue;
          const blank = this.newGroup(after);
          if (!blank) continue;
          blanks.set(s.kind, blank);
          after = blank;
        }
        // The sections now point at their new groups.
        live = live.map((s) => {
          const blank = blanks.get(s.kind);
          return blank ? { ...s, group: blank.parent, leaves: [] } : s;
        });
      }
      for (const s of live) {
        if (!s.tabs.length || !s.group) continue;
        await this.fill(s, blanks.get(s.kind) ?? null, missing);
      }
      // Show each section's first tab.
      const built = this.resolve();
      for (const s of built) {
        this.select(s, s.leaves[0], s.kind === "card");
      }
      if (blanks.size) this.sizeGroups(built);
    } finally {
      this.building = false;
      if (editor && editor.getRoot() === ws.rootSplit) ws.setActiveLeaf(editor, { focus: true });
    }
    return { missing };
  }

  // Adds one tab to a section in the settings and in the sidebar, and shows it.
  async addTab(kind: SectionKind, type: string): Promise<SetUpResult> {
    const s = this.settings();
    s.cardTabs = s.cardTabs.filter((t) => t.type !== type);
    s.belowTabs = s.belowTabs.filter((t) => t.type !== type);
    (kind === "card" ? s.cardTabs : s.belowTabs).push({ type });
    // No group for this section yet: build the layout (this also adds the tab).
    const section = this.resolve().find((x) => x.kind === kind);
    if (!section?.group) return this.setUp();
    const missing: string[] = [];
    const ws = this.app.workspace;
    const editor = ws.getMostRecentLeaf();
    this.building = true;
    try {
      const added = await this.fill(section, null, missing);
      this.select(section, added[0] ?? section.leaves.find((l) => leafType(l) === type), false);
    } finally {
      this.building = false;
      if (editor && editor.getRoot() === ws.rootSplit) ws.setActiveLeaf(editor, { focus: true });
    }
    return { missing };
  }

  // Removes a tab from a section's list and closes its view in that section.
  removeTab(kind: SectionKind, index: number) {
    const live = this.resolve();
    const section = live.find((x) => x.kind === kind);
    const tab = section?.tabs[index];
    if (!section || !tab) return;
    const leaf = section.leaves.find((l) => leafType(l) === tab.type);
    section.tabs.splice(index, 1);
    leaf?.detach();
  }

  // Shows the next (+1) or previous (-1) tab of the card.
  cycle(step: number): boolean {
    const card = this.resolve().find((x) => x.kind === "card");
    if (!card || card.leaves.length < 2) return false;
    const current = this.currentLeaf(card);
    const i = current ? card.leaves.indexOf(current) : -1;
    const next = card.leaves[(i + step + card.leaves.length) % card.leaves.length];
    void this.app.workspace.revealLeaf(next);
    return true;
  }
}
