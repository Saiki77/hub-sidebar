import {
  Plugin,
  setIcon,
  getIcon,
  Notice,
  Platform,
  WorkspaceLeaf,
  MarkdownView,
  TFile,
  normalizePath,
  prepareFuzzySearch,
} from "obsidian";
import { HubSidebarSettings, loadSettings } from "./settings";
import { LiveSection, SectionKind, SidebarLayout } from "./layout";
import { leafType, viewIcon, viewLabel, viewName, ViewWithContent } from "./views";
import { HubSidebarSettingTab } from "./settings-tab";
import { WHATS_NEW_VERSION, WhatsNewModal, whatsNewSeen } from "./whatsnew";
import { OutlineFollow } from "./outline-follow";

// --- narrow types for undocumented-but-stable Obsidian internals ------------

// Community-plugin registry (undocumented but stable; not in the public App type).
interface CommunityPlugins {
  getPlugin?: (id: string) => unknown;
}
interface AppWithPlugins {
  plugins?: CommunityPlugins;
}
// The Templater plugin instance: only the bits we touch (its API is internal).
interface TemplaterPlugin {
  templater?: { append_template_to_active_file?: (file: TFile) => Promise<void> };
  settings?: { templates_folder?: string };
}

// A tab group's element exists at runtime but is not in the public type defs.
interface WithContainer {
  containerEl?: HTMLElement;
}

const BODY_CLASSES = [
  "hub-tiers-1",
  "hub-tiers-2",
  "hub-tiers-3",
  "hub-tiers-4",
  "hub-tiers-5",
  "hub-tiers-6",
  "hub-hide-tabbar",
  "hub-show-divider",
  "hub-center-screen",
  "hub-switcher-by-label",
];

const BODY_VARS = [
  "--hub-graph-aspect",
  "--hub-top-pad",
  "--hub-card-bottom",
  "--hub-below-top",
  "--hub-below-bottom",
  "--hub-center-offset",
  "--hub-quote-size",
  "--hub-quote-mix",
  "--hub-search-strength",
];

const GROUP_CLASSES = ["hub-tabs", "hub-tabs-card", "hub-tabs-below", "hub-tabs-single"];
const LEAF_CLASSES = ["hub-leaf", "hub-card", "hub-below"];

// ---------------------------------------------------------------------------

export default class HubSidebarPlugin extends Plugin {
  declare settings: HubSidebarSettings;
  layout!: SidebarLayout;
  outlineFollow!: OutlineFollow;
  private settingTab: HubSidebarSettingTab | null = null;

  // `injectAll` is bound and reused as a listener; keep a stable reference.
  private boundInjectAll!: () => void;

  // Re-applies the Templater header buttons; registered on several workspace events.
  private boundApplyTemplateButtons!: () => void;

  // `recompute` is registered on several workspace/window events; keep a stable
  // reference so the registrations all share one rAF-debounced implementation.
  private boundRecompute!: () => void;

  // Pending requestAnimationFrame handle for the debounced offset recompute.
  private centerRaf: number | null = null;

  // Pending save after the tab lists followed a drag in the sidebar.
  private syncSaveTimer: number | null = null;

  // The optional status-bar "toggle right sidebar" button, added/removed live as
  // the `sidebarRibbon` setting flips. Status bar, NOT ribbon, because Minimal's
  // "Hide ribbon" option hides ribbon icons entirely.
  private statusEl: HTMLElement | null = null;

  async onload() {
    // `loadData()` is typed `Promise<any>`; narrow it to a partial of our
    // settings shape so the merge is type-safe (no `any` leaking through).
    const saved = (await this.loadData()) as Partial<HubSidebarSettings> | null;
    this.settings = loadSettings(saved);
    // Saved data from an earlier start: an update (see whatsnew.ts).
    const hadData = !!saved && typeof saved === "object";
    this.layout = new SidebarLayout(this.app, () => this.settings);
    this.outlineFollow = new OutlineFollow(
      () => this.app.workspace.getLeavesOfType("outline"),
      () => this.app.workspace.getLeavesOfType("markdown"),
      () => this.settings.outlineTiers,
      () => this.settings.outlineFollow,
    );
    this.applyBodyClasses();
    this.settingTab = new HubSidebarSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);

    this.addCommand({
      id: "show-whats-new",
      name: "Show what's new",
      callback: () => this.showWhatsNew(),
    });
    this.addCommand({
      id: "set-up-sidebar",
      name: "Set up the sidebar layout",
      callback: () => void this.setUpLayout(true),
    });
    this.addCommand({
      id: "next-card-tab",
      name: "Show the next card tab",
      checkCallback: (checking) => {
        if (checking) return this.layout.resolve().some((s) => s.kind === "card" && s.leaves.length > 1);
        this.layout.cycle(1);
        return true;
      },
    });
    this.addCommand({
      id: "previous-card-tab",
      name: "Show the previous card tab",
      checkCallback: (checking) => {
        if (checking) return this.layout.resolve().some((s) => s.kind === "card" && s.leaves.length > 1);
        this.layout.cycle(-1);
        return true;
      },
    });
    // A command (palette + assignable hotkey) that toggles the right sidebar.
    // Always registered; the optional status-bar button is gated by a setting.
    this.addCommand({
      id: "toggle-right-sidebar",
      name: "Toggle the right sidebar",
      callback: () => this.toggleRightSidebar(),
    });
    this.syncToggleButton();

    this.boundInjectAll = () => this.injectAll();
    this.boundRecompute = () => this.scheduleCenterOffset();
    this.registerEvent(this.app.workspace.on("layout-change", this.boundInjectAll));
    this.registerEvent(this.app.workspace.on("active-leaf-change", this.boundInjectAll));
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => this.focusNewTabSearch(leaf)),
    );
    // Templater header buttons: (re)apply as views open / change / reload.
    this.boundApplyTemplateButtons = () => this.applyTemplateButtons();
    this.registerEvent(this.app.workspace.on("layout-change", this.boundApplyTemplateButtons));
    this.registerEvent(this.app.workspace.on("active-leaf-change", this.boundApplyTemplateButtons));
    this.registerEvent(this.app.workspace.on("file-open", this.boundApplyTemplateButtons));

    // Keep --hub-center-offset fresh. updateCenterOffset() early-returns when the
    // feature is off, so these listeners cost nothing extra in the default state.
    this.registerEvent(this.app.workspace.on("resize", this.boundRecompute));
    this.registerEvent(this.app.workspace.on("layout-change", this.boundRecompute));
    this.registerDomEvent(window, "resize", this.boundRecompute);

    // The outline follows where you are (outline-follow.ts): editor scrolls
    // (scroll events do not bubble, so listen in the capture phase), and the
    // user's own scrolling of the outline, which pauses the following.
    const doc = this.doc;
    this.registerDomEvent(doc, "scroll", (e) => this.outlineFollow.onScroll(e.target), { capture: true, passive: true });
    for (const type of ["wheel", "touchmove", "pointerdown"] as const) {
      this.registerDomEvent(doc, type, (e) => this.outlineFollow.onUserScroll(e.target), { capture: true, passive: true });
    }
    // A note opened: center its current heading once the outline has updated.
    this.registerEvent(
      this.app.workspace.on("file-open", () => window.setTimeout(() => this.outlineFollow.centerAll(), 400)),
    );

    this.app.workspace.onLayoutReady(() => void this.onReady(hadData));
  }

  private async onReady(hadData: boolean) {
    this.injectAll();
    this.applyTemplateButtons();
    this.updateCenterOffset();
    // An update, read before the first setup changes the sidebar: saved data,
    // or a local graph in the right sidebar (1.2.5 saved no data by default).
    const updated = hadData || this.app.workspace.getLeavesOfType("localgraph").some((l) => l.getRoot() === this.app.workspace.rightSplit);
    const popup = updated && this.settings.showWhatsNew && !whatsNewSeen(this.settings.whatsNewSeen);
    // First start (a new install, or an update from 1.2.x): build the layout
    // once, so nobody has to drag panes into place by hand. The popup says it,
    // so its notice stays away then.
    if (!this.settings.layoutSetUp && !Platform.isMobile) await this.setUpLayout(false, popup);
    if (popup) this.showWhatsNew(this.settings.whatsNewSeen || undefined);
    else if (!whatsNewSeen(this.settings.whatsNewSeen)) {
      // A fresh install (or the popup is off): nothing new to tell.
      this.settings.whatsNewSeen = WHATS_NEW_VERSION;
      await this.saveData(this.settings).catch(() => {});
    }
  }

  // `seen`: the popup version seen before (an update shows only newer slides);
  // none: all slides (the command and the settings action).
  showWhatsNew(seen?: string) {
    new WhatsNewModal(this.app, {
      seen,
      openSettings: () => this.openSettings(),
      // Seen as soon as it is on screen, so a quick close never shows it twice.
      onShown: () => {
        if (whatsNewSeen(this.settings.whatsNewSeen)) return;
        this.settings.whatsNewSeen = WHATS_NEW_VERSION;
        void this.saveData(this.settings).catch(() => {});
      },
    }).open();
  }

  // Opens Settings → Hub Sidebar. `app.setting` is undocumented; best effort.
  openSettings() {
    const setting = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
    try {
      setting?.open();
      setting?.openTabById(this.manifest.id);
    } catch {
      /* the user opens it by hand */
    }
  }

  onunload() {
    if (this.centerRaf !== null) {
      window.cancelAnimationFrame(this.centerRaf);
      this.centerRaf = null;
    }
    if (this.syncSaveTimer !== null) window.clearTimeout(this.syncSaveTimer);
    this.outlineFollow?.detach();
    this.doc.body.classList.remove(...BODY_CLASSES);
    for (const v of BODY_VARS) this.doc.body.style.removeProperty(v);
    if (this.statusEl) {
      this.statusEl.remove();
      this.statusEl = null;
    }
    this.doc.querySelectorAll<HTMLElement>(".hub-leaf").forEach((el) => this.undecorate(el));
    this.clearGroupMarkers();
    for (const doc of this.allDocs()) {
      doc.querySelectorAll(".hub-newtab-quote, .hub-newtab-search").forEach((el) => el.remove());
      doc
        .querySelectorAll(".hub-newtab-active")
        .forEach((el) => el.classList.remove("hub-newtab-active"));
    }
    this.app.workspace.getLeavesOfType("markdown").forEach((leaf) => {
      leaf.view.containerEl.querySelectorAll("[data-hub-tpl-btn]").forEach((el) => el.remove());
    });
  }

  // The main window's document: the sidebars, the body classes and the CSS
  // variables live there. Not `activeDocument`: since Obsidian 1.15 the
  // settings open in a window of their own, which is the active document while
  // a setting changes.
  get doc(): Document {
    return this.app.workspace.rootSplit?.doc ?? activeDocument;
  }

  // Every open window's document (new-tab pages can sit in a popout window).
  allDocs(): Set<Document> {
    const docs = new Set<Document>([this.doc]);
    this.app.workspace.iterateAllLeaves((leaf) => docs.add(leaf.view.containerEl.ownerDocument));
    return docs;
  }

  // --- the layout ------------------------------------------------------------

  // Builds the sidebar from the settings (see SidebarLayout.setUp). `fromUser`:
  // the command or the settings action, as opposed to the automatic first run.
  async setUpLayout(fromUser: boolean, quiet = false) {
    if (Platform.isMobile) {
      new Notice("Hub Sidebar: the layout setup works on desktop only. On mobile, the listed views get the card look.");
      return;
    }
    let missing: string[] = [];
    try {
      ({ missing } = await this.layout.setUp());
    } catch (e) {
      console.warn("[hub-sidebar] sidebar setup failed", e);
      new Notice("Hub Sidebar: could not set up the sidebar (see console).");
      return;
    }
    // Save the new layout now (not after Obsidian's usual delay), then the
    // "set up" mark: a restart in between must not find the mark with the old
    // layout, because the sections would then follow the old arrangement.
    window.requestAnimationFrame(() => this.fitCard());
    await this.saveLayoutNow();
    const first = !this.settings.layoutSetUp;
    this.settings.layoutSetUp = true;
    await this.saveSettings();
    this.settingTab?.update();
    if (missing.length) {
      new Notice(
        "Hub Sidebar: these views are not available, so they are not in the sidebar: " +
          missing.map((t) => viewName(this.app, t)).join(", ") +
          ". Turn on the plugin that provides them.",
      );
    } else if (first && !fromUser && !quiet) {
      new Notice(
        "Hub Sidebar set up the right sidebar: the graph card on top, the outline below. Change the tabs in its settings.",
        10000,
      );
    }
  }

  // The card's height follows its graph box (see SidebarLayout.fitCard).
  fitCard() {
    if (!this.layout || !this.app.workspace.layoutReady || this.layout.building) return;
    this.layout.fitCard();
  }

  async addTab(kind: SectionKind, type: string) {
    const { missing } = await this.layout.addTab(kind, type);
    await this.saveLayoutNow();
    this.settings.layoutSetUp = true;
    await this.saveSettings();
    if (missing.length) {
      new Notice(`Hub Sidebar: ${viewName(this.app, type)} is not available. Turn on its plugin.`);
    }
  }

  async removeTab(kind: SectionKind, index: number) {
    this.layout.removeTab(kind, index);
    await this.saveSettings();
  }

  private async saveLayoutNow() {
    try {
      const save = this.app.workspace.requestSaveLayout;
      save();
      await save.run();
    } catch (e) {
      console.warn("[hub-sidebar] could not save the workspace layout", e);
    }
  }

  // Shows one tab of a section. Looked up by type at click time, because setUp
  // may have replaced the leaf a switcher button was made for.
  async showTab(kind: SectionKind, type: string) {
    const section = this.layout.resolve().find((s) => s.kind === kind);
    const leaf = section?.leaves.find((l) => leafType(l) === type);
    if (!leaf) return;
    await this.app.workspace.revealLeaf(leaf); // also loads a deferred view
    this.injectAll();
  }

  // --- body classes + CSS vars that drive the stylesheet ----------------------
  applyBodyClasses() {
    const body = this.doc.body;
    body.classList.remove(...BODY_CLASSES);
    body.classList.add("hub-tiers-" + this.settings.outlineTiers);
    if (this.settings.hideTabBar) body.classList.add("hub-hide-tabbar");
    if (this.settings.showVerticalDivider) body.classList.add("hub-show-divider");
    if (this.settings.centerOnScreen) body.classList.add("hub-center-screen");
    if (this.settings.switcherPlace === "label") body.classList.add("hub-switcher-by-label");
    body.style.setProperty("--hub-graph-aspect", String(this.settings.graphAspect));
    body.style.setProperty("--hub-top-pad", this.settings.graphTopPad + "px");
    body.style.setProperty("--hub-card-bottom", this.settings.cardBottomPad + "px");
    body.style.setProperty("--hub-below-top", this.settings.belowTopPad + "px");
    body.style.setProperty("--hub-below-bottom", this.settings.belowBottomPad + "px");
    body.style.setProperty("--hub-quote-size", this.settings.newTabQuoteSize + "rem");
    body.style.setProperty("--hub-quote-mix", this.settings.newTabQuoteStrength + "%");
    body.style.setProperty("--hub-search-strength", this.settings.newTabSearchStrength + "%");
    // The class just turned on/off; make sure the offset + box size are current.
    this.applyGraphSizeAll();
    this.updateCenterOffset();
    this.fitCard();
    if (this.outlineFollow && this.app.workspace.layoutReady) {
      window.requestAnimationFrame(() => this.outlineFollow.centerAll());
    }
  }

  // --- center-on-screen offset -------------------------------------------------
  // Debounce bursts of resize events (e.g. dragging the sidebar handle) into a
  // single layout read + var write per animation frame.
  scheduleCenterOffset() {
    if (this.centerRaf !== null) return;
    this.centerRaf = window.requestAnimationFrame(() => {
      this.centerRaf = null;
      this.applyGraphSizeAll();
      this.updateCenterOffset();
      this.fitCard();
    });
  }

  // offset = (rightSidebarWidth - leftSidebarWidth) / 2, clamped to the pane's
  // free half-width so the column can never be pushed out of its pane. Written
  // to --hub-center-offset on <body>; only the transformed layer repaints, so
  // CM6 is never asked to remeasure (caret/click geometry stays correct).
  updateCenterOffset() {
    // When the feature is off (the default) the CSS ignores the var, so the
    // per-event layout reads below would be pure waste. Clear any stale offset
    // once, then bail before forcing a reflow.
    if (!this.settings.centerOnScreen) {
      this.writeCenterOffset(0);
      return;
    }

    const ws = this.app.workspace;
    const leftCollapsed = ws.leftSplit?.collapsed ?? true;
    const rightCollapsed = ws.rightSplit?.collapsed ?? true;

    const leftEl = this.doc.querySelector<HTMLElement>(".workspace-split.mod-left-split");
    const rightEl = this.doc.querySelector<HTMLElement>(".workspace-split.mod-right-split");
    const leftW = !leftCollapsed && leftEl ? leftEl.clientWidth : 0;
    const rightW = !rightCollapsed && rightEl ? rightEl.clientWidth : 0;

    let offset = (rightW - leftW) / 2;

    // Clamp to the root pane's free half-width using the live readable column.
    const root = this.doc.querySelector<HTMLElement>(".workspace-split.mod-root");
    const paneW = root ? root.clientWidth : 0;
    const sizer = root?.querySelector<HTMLElement>(".cm-sizer, .markdown-preview-sizer");
    const colW = sizer ? sizer.getBoundingClientRect().width : 0;
    const freeHalf = Math.max(0, (paneW - colW) / 2);
    offset = Math.max(-freeHalf, Math.min(freeHalf, offset));

    this.writeCenterOffset(offset);
  }

  // Single writer for --hub-center-offset; rounds to a whole px and skips the
  // DOM write when unchanged.
  writeCenterOffset(offset: number) {
    const px = Math.round(offset) + "px";
    const body = this.doc.body;
    if (body.style.getPropertyValue("--hub-center-offset") !== px) {
      body.style.setProperty("--hub-center-offset", px);
    }
  }

  // --- right-sidebar toggle + optional status-bar button ----------------------
  toggleRightSidebar() {
    const right = this.app.workspace.rightSplit;
    if (!right) return;
    right.toggle();
    // The pane width just changed; re-center immediately if that feature is on.
    this.updateCenterOffset();
  }

  // Adds or removes a status-bar toggle button to match the `sidebarRibbon`
  // setting. Uses the status bar (not addRibbonIcon) so it stays visible even
  // when Minimal's "Hide ribbon" option is on.
  syncToggleButton() {
    if (this.settings.sidebarRibbon && !this.statusEl) {
      const el = this.addStatusBarItem();
      el.addClass("hub-sidebar-toggle", "mod-clickable");
      setIcon(el, "panel-right");
      el.setAttribute("aria-label", "Toggle right sidebar");
      el.addEventListener("click", () => this.toggleRightSidebar());
      this.statusEl = el;
    } else if (!this.settings.sidebarRibbon && this.statusEl) {
      this.statusEl.remove();
      this.statusEl = null;
    }
  }

  // --- section decoration: labels, switchers, frames -------------------------
  injectAll() {
    // setUp() moves many leaves; it decorates once when it is done.
    if (this.layout.building) return;
    this.outlineFollow.attach();
    this.clearGroupMarkers();
    const ws = this.app.workspace;

    // New-tab ("empty") views in the main area get the optional finder + quote.
    ws.iterateAllLeaves((leaf) => {
      if (leafType(leaf) !== "empty") return;
      const root = leaf.getRoot();
      if (root === ws.leftSplit || root === ws.rightSplit) return;
      const container = (leaf.view as ViewWithContent).contentEl;
      if (!container) return;
      if (this.settings.newTabSearch || this.settings.newTabQuote.trim()) {
        this.ensureNewTabContent(container, leaf);
      } else {
        this.removeNewTabContent(container);
      }
    });

    const live = this.sections();
    if (this.layout.syncFromWorkspace(live)) this.scheduleSyncSave();

    const decorated = new Set<HTMLElement>();
    for (const s of live) {
      const groupEl = (s.group as WithContainer | null)?.containerEl;
      if (groupEl) {
        groupEl.classList.add("hub-tabs", s.kind === "card" ? "hub-tabs-card" : "hub-tabs-below");
        if (s.leaves.length <= 1) groupEl.classList.add("hub-tabs-single");
      }
      for (const leaf of s.leaves) {
        const el = this.decorateLeaf(leaf, s);
        if (el) decorated.add(el);
      }
    }
    // Leaves that left a section lose the frame, label and switcher.
    this.doc.querySelectorAll<HTMLElement>(".hub-leaf").forEach((el) => {
      if (!decorated.has(el)) this.undecorate(el);
    });
  }

  // The live sections. On mobile the sidebar is a drawer without tab groups:
  // each listed view in it is shown framed and labelled on its own.
  sections(): LiveSection[] {
    if (!Platform.isMobile) return this.layout.resolve();
    const out: LiveSection[] = [];
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.getRoot() !== this.app.workspace.rightSplit) return;
      const type = leafType(leaf);
      for (const spec of this.layout.specs()) {
        if (spec.tabs.some((t) => t.type === type)) {
          out.push({ kind: spec.kind, tabs: spec.tabs, group: null, leaves: [leaf] });
        }
      }
    });
    return out;
  }

  private scheduleSyncSave() {
    if (this.syncSaveTimer !== null) window.clearTimeout(this.syncSaveTimer);
    this.syncSaveTimer = window.setTimeout(() => {
      this.syncSaveTimer = null;
      void this.saveData(this.settings).catch((e) => console.warn("[hub-sidebar] save failed", e));
      this.settingTab?.update();
    }, 500);
  }

  // Marks a leaf of a section. The leaf element (.workspace-leaf, a flex column)
  // gets the head row (label + switcher) and the card's inset; the view's own
  // element under it (.workspace-leaf-content) is the framed box. Views differ
  // inside (a .view-content, or a toolbar and a list of their own), so the frame
  // goes around the whole view, never around one of its parts.
  decorateLeaf(leaf: WorkspaceLeaf, section: LiveSection): HTMLElement | null {
    const box = leaf.view?.containerEl; // .workspace-leaf-content
    const leafEl = (leaf as unknown as WithContainer).containerEl; // .workspace-leaf
    if (!box || !leafEl || box.parentElement !== leafEl || leaf.isDeferred) return null;
    leafEl.classList.remove(section.kind === "card" ? "hub-below" : "hub-card");
    leafEl.classList.add("hub-leaf", section.kind === "card" ? "hub-card" : "hub-below");

    const type = leafType(leaf);
    const tab = section.tabs.find((t) => t.type === type);
    const label = this.settings.showLabels
      ? tab?.label?.trim() || viewLabel(this.app, type, leaf)
      : "";
    const tabs = this.settings.showSwitcher && section.leaves.length > 1 ? section.leaves : [];
    this.ensureHead(leafEl, box, label, tabs, leaf, section);

    // explicit height for the graph box (the local graph in the card only)
    const content = (leaf.view as ViewWithContent).contentEl;
    if (content) {
      if (type === "localgraph" && section.kind === "card") this.applyGraphSize(content);
      else this.clearGraphSize(content);
    }
    return leafEl;
  }

  undecorate(leafEl: HTMLElement) {
    leafEl.classList.remove(...LEAF_CLASSES);
    leafEl.querySelector(":scope > .hub-head")?.remove();
    leafEl.style.removeProperty("--hub-switcher-w");
    leafEl
      .querySelectorAll<HTMLElement>(":scope > .workspace-leaf-content > .view-content")
      .forEach((c) => this.clearGraphSize(c));
  }

  clearGroupMarkers() {
    this.doc
      .querySelectorAll(".workspace-tabs.hub-tabs")
      .forEach((el) => el.classList.remove(...GROUP_CLASSES));
  }

  // The row above the box: the label and the switcher (one button per tab).
  // Rebuilt only when what it shows changes; each leaf of a section has its own
  // row, and only the shown tab's row is visible.
  ensureHead(
    host: HTMLElement,
    content: HTMLElement,
    label: string,
    tabs: WorkspaceLeaf[],
    self: WorkspaceLeaf,
    section: LiveSection,
  ) {
    let head = host.querySelector<HTMLElement>(":scope > .hub-head");
    if (!label && !tabs.length) {
      head?.remove();
      host.style.removeProperty("--hub-switcher-w");
      return;
    }
    const buttons = tabs.map((l) => {
      const type = leafType(l);
      const tab = section.tabs.find((t) => t.type === type);
      const icon = tab?.icon && getIcon(tab.icon) ? tab.icon : viewIcon(type, l);
      return {
        type,
        icon: getIcon(icon) ? icon : "layout-panel-top",
        name: tab?.label?.trim() || viewName(this.app, type, l),
        active: l === self,
      };
    });
    const sig = JSON.stringify([section.kind, label, buttons]);
    if (!head) head = createDiv({ cls: "hub-head" });
    if (head.nextElementSibling !== content) host.insertBefore(head, content);
    if (head.dataset.hubSig === sig) return;
    head.dataset.hubSig = sig;
    head.empty();
    if (label) head.createDiv({ cls: "hub-label", text: label });
    if (buttons.length) {
      const bar = head.createDiv({ cls: "hub-switcher" });
      for (const b of buttons) {
        const btn = bar.createDiv({
          cls: "hub-switcher-btn" + (b.active ? " is-active" : ""),
          attr: { "aria-label": b.name, "data-tooltip-position": "bottom", "data-hub-type": b.type },
        });
        setIcon(btn, b.icon);
        // plain listener: the node is removed with the view, so it cleans
        // itself up without accumulating in the plugin's registry.
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          void this.showTab(section.kind, b.type);
        });
      }
      // Lets the stylesheet keep list views' own header buttons clear of the
      // switcher when it sits on the card.
      host.style.setProperty("--hub-switcher-w", buttons.length * 26 + 16 + "px");
    } else {
      host.style.removeProperty("--hub-switcher-w");
    }
  }

  // --- new-tab search field ---------------------------------------------------
  // Injects a note finder (and an optional quote) into the empty "New tab" page.
  ensureNewTabContent(container: HTMLElement, leaf: WorkspaceLeaf) {
    // Idempotent across re-injection: check the whole view, since the content may
    // sit in .empty-state-container, .empty-state, or (fallback) the container.
    if (container.querySelector(".hub-newtab-quote, .hub-newtab-search")) return;
    const host =
      container.querySelector<HTMLElement>(".empty-state-container") ??
      container.querySelector<HTMLElement>(".empty-state") ??
      container;

    if (this.settings.newTabSearch) this.buildNewTabSearch(host, leaf);

    // The quote sits above the search box, prepended last so it lands first. The
    // text goes in a span so a flex parent can centre it even when it overflows.
    const quoteText = this.settings.newTabQuote.trim();
    if (quoteText) {
      const quoteEl = createDiv({ cls: "hub-newtab-quote" });
      quoteEl.createSpan({ text: quoteText });
      host.prepend(quoteEl);
    }
  }

  // An embedded fuzzy finder: an always-present input that shows note results only
  // once you type. While results are shown, the page's action links are hidden
  // (host gets .hub-newtab-active) so the expanding box replaces them.
  buildNewTabSearch(host: HTMLElement, leaf: WorkspaceLeaf) {
    host.removeClass("hub-newtab-active"); // fresh build = not searching yet
    // Built with Obsidian's own quick-switcher DOM + classes (prompt / prompt-input /
    // prompt-results / suggestion-item / prompt-instructions) so the theme styles it
    // 1:1 with the switcher; CSS only overrides placement and the stamped frame.
    const box = createDiv({ cls: "hub-newtab-search prompt" });
    const inputWrap = box.createDiv({ cls: "prompt-input-container" });
    const input = inputWrap.createEl("input", {
      cls: "prompt-input",
      attr: {
        type: "text",
        placeholder: "Search your notes…",
        "aria-label": "Search your notes",
        spellcheck: "false",
      },
    });
    const list = box.createDiv({ cls: "prompt-results" });
    const instructions = box.createDiv({ cls: "prompt-instructions" });
    const addInstruction = (command: string, label: string) => {
      const r = instructions.createDiv({ cls: "prompt-instruction" });
      r.createSpan({ cls: "prompt-instruction-command", text: command });
      r.createSpan({ text: label });
    };
    addInstruction("↑↓", "to navigate");
    addInstruction("↵", "to open");
    addInstruction("esc", "to clear");

    let matches: TFile[] = [];
    let selected = 0;

    const open = (file: TFile) => void leaf.openFile(file);

    const updateSelection = () => {
      const items = list.querySelectorAll(".suggestion-item");
      items.forEach((el, i) => el.classList.toggle("is-selected", i === selected));
      items[selected]?.scrollIntoView({ block: "nearest" });
    };

    const render = () => {
      list.empty();
      if (!input.value.trim()) {
        host.removeClass("hub-newtab-active");
        return;
      }
      host.addClass("hub-newtab-active");
      if (!matches.length) {
        list.createDiv({ cls: "suggestion-empty", text: "No notes found" });
        return;
      }
      matches.forEach((file, i) => {
        const item = list.createDiv({
          cls: "suggestion-item" + (i === selected ? " is-selected" : ""),
          text: file.path.replace(/\.md$/, ""),
          attr: { role: "option" },
        });
        // mousedown (not click) so the input keeps focus until we open the file.
        item.addEventListener("mousedown", (e) => {
          e.preventDefault();
          open(file);
        });
        item.addEventListener("mouseenter", () => {
          selected = i;
          updateSelection();
        });
      });
    };

    const search = () => {
      const q = input.value.trim();
      selected = 0;
      if (!q) {
        matches = [];
        render();
        return;
      }
      const fuzzy = prepareFuzzySearch(q);
      const scored: { file: TFile; score: number }[] = [];
      for (const f of this.app.vault.getMarkdownFiles()) {
        const r = fuzzy(f.path);
        if (r) scored.push({ file: f, score: r.score });
      }
      scored.sort((a, b) => b.score - a.score);
      matches = scored.slice(0, 12).map((s) => s.file);
      render();
    };

    input.addEventListener("input", search);
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (matches.length) {
          selected = (selected + 1) % matches.length;
          updateSelection();
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (matches.length) {
          selected = (selected - 1 + matches.length) % matches.length;
          updateSelection();
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (matches[selected]) open(matches[selected]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        if (input.value) {
          input.value = "";
          search();
        } else {
          input.blur();
        }
      }
    });

    host.prepend(box);
  }

  removeNewTabContent(container: HTMLElement) {
    container.querySelectorAll(".hub-newtab-quote, .hub-newtab-search").forEach((el) => el.remove());
    container
      .querySelectorAll(".hub-newtab-active")
      .forEach((el) => el.classList.remove("hub-newtab-active"));
  }

  // Focus the embedded search input when an empty tab becomes active, so opening a
  // new tab lets you type immediately. Best-effort; no-op if absent.
  focusNewTabSearch(leaf: WorkspaceLeaf | null) {
    if (!leaf || !this.settings.newTabSearch || leafType(leaf) !== "empty") return;
    const contentEl = (leaf.view as ViewWithContent).contentEl;
    const input = contentEl?.querySelector<HTMLInputElement>(".hub-newtab-search .prompt-input");
    if (input) window.setTimeout(() => input.focus(), 0);
  }

  // --- Templater template buttons ---------------------------------------------
  // Templater's API is internal/undocumented, so resolve + guard defensively.
  private templater(): TemplaterPlugin | undefined {
    const tp = (this.app as unknown as AppWithPlugins).plugins?.getPlugin?.("templater-obsidian");
    return tp as TemplaterPlugin | undefined;
  }

  templaterAvailable(): boolean {
    return typeof this.templater()?.templater?.append_template_to_active_file === "function";
  }

  // Markdown files usable as templates: Templater's configured folder, else the
  // whole vault (mirrors Templater's own enumeration).
  templateFiles(): TFile[] {
    const folder = (this.templater()?.settings?.templates_folder ?? "").trim();
    const all = this.app.vault.getMarkdownFiles();
    if (!folder) return all;
    const root = normalizePath(folder);
    return all.filter((f) => f.path === root || f.path.startsWith(root + "/"));
  }

  // (Re)apply the configured buttons to every open markdown view's header.
  applyTemplateButtons() {
    this.app.workspace.getLeavesOfType("markdown").forEach((leaf) => {
      if (leaf.view instanceof MarkdownView) this.addButtonsToView(leaf.view);
    });
  }

  addButtonsToView(view: MarkdownView) {
    // addAction does not dedupe, so purge our previous buttons before re-adding.
    view.containerEl.querySelectorAll("[data-hub-tpl-btn]").forEach((el) => el.remove());
    if (!this.templaterAvailable()) return; // Templater absent: show no buttons
    for (const b of this.settings.templateButtons) {
      const path = b.template.trim();
      if (!path) continue;
      const icon = getIcon(b.icon) ? b.icon : "file-plus";
      const el = view.addAction(icon, b.tooltip || "Insert template", () => {
        void this.insertTemplate(path, view);
      });
      el.setAttribute("data-hub-tpl-btn", "1");
    }
  }

  async insertTemplate(path: string, view: MarkdownView) {
    const engine = this.templater()?.templater;
    const append = engine?.append_template_to_active_file;
    if (typeof append !== "function") {
      new Notice("Templater is not installed or enabled.");
      return;
    }
    const file = this.app.vault.getAbstractFileByPath(normalizePath(path));
    if (!(file instanceof TFile)) {
      new Notice("Template not found: " + path);
      return;
    }
    // Templater targets the workspace-active file, so make the note whose button
    // was clicked active first, otherwise it could write to a different pane.
    this.app.workspace.setActiveLeaf(view.leaf, { focus: true });
    try {
      await append.call(engine, file);
    } catch (e) {
      console.warn("[hub-sidebar] template insert failed", e);
      new Notice("Hub Sidebar: template insert failed (see console).");
    }
  }

  // --- graph box sizing -------------------------------------------------------
  // Some themes (Minimal) force the graph view to fill the pane height, which
  // beats CSS aspect-ratio. So set an explicit pixel height (= box width / chosen
  // ratio) inline, which the theme can't override and which updates live.
  applyGraphSize(container: HTMLElement) {
    const w = container.clientWidth;
    if (w <= 0) return; // hidden/collapsed pane — re-sized when it becomes visible
    const aspect = this.settings.graphAspect || 1;
    const h = Math.round(w / aspect) + "px";
    if (container.style.height !== h) container.style.height = h;
    container.dataset.hubSized = "1";
  }

  // Undo applyGraphSize (only a height this plugin set).
  clearGraphSize(container: HTMLElement) {
    if (!container.dataset.hubSized) return;
    container.style.removeProperty("height");
    delete container.dataset.hubSized;
  }

  applyGraphSizeAll() {
    if (!this.layout) return;
    for (const s of this.sections()) {
      if (s.kind !== "card") continue;
      for (const leaf of s.leaves) {
        const content = (leaf.view as ViewWithContent).contentEl;
        if (leafType(leaf) === "localgraph" && content) this.applyGraphSize(content);
      }
    }
  }

  async saveSettings() {
    try {
      await this.saveData(this.settings);
    } catch (e) {
      console.warn("[hub-sidebar] failed to save settings", e);
      new Notice("Hub Sidebar: could not save settings (see console).");
    }
    this.applyBodyClasses();
    this.syncToggleButton();
    // clear the new-tab content, then re-inject per current settings
    for (const doc of this.allDocs()) {
      doc.querySelectorAll(".hub-newtab-quote, .hub-newtab-search").forEach((el) => el.remove());
    }
    this.injectAll();
    this.applyTemplateButtons();
  }
}
