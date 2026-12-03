import {
  App,
  PluginSettingTab,
  Setting,
  SettingDefinitionItem,
  SettingDefinitionList,
  getIcon,
  normalizePath,
  setIcon,
} from "obsidian";
import type HubSidebarPlugin from "./main";
import { DEFAULT_SETTINGS, TabConfig } from "./settings";
import { SectionKind } from "./layout";
import { IconPickerModal, TemplatePickerModal, ViewPickerModal } from "./pickers";
import { CORE_VIEWS, corePluginOf, isRegistered, leafType, viewChoices, viewIcon, viewLabel, viewName } from "./views";

// Declarative settings (Obsidian 1.13+): the app renders the rows, the lists
// (drag to reorder, delete, +), and indexes everything for the settings search.
export class HubSidebarSettingTab extends PluginSettingTab {
  plugin: HubSidebarPlugin;
  private previewEl: HTMLElement | null = null;

  constructor(app: App, plugin: HubSidebarPlugin) {
    super(app, plugin);
    this.plugin = plugin;
    this.icon = "panel-right";
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const s = this.plugin.settings;
    return [
      {
        type: "group",
        heading: "Sidebar layout",
        items: [
          {
            name: "Preview",
            desc: "The right sidebar with these settings.",
            aliases: ["layout", "look"],
            render: (setting) => this.renderPreviewRow(setting),
          },
          {
            name: "Set up the sidebar",
            desc: "Put the card and the section below it at the top of the right sidebar, with all their tabs. Other sidebar tabs stay below them.",
            aliases: ["arrange", "build", "layout", "reset", "repair"],
            action: () => void this.plugin.setUpLayout(true),
          },
        ],
      },
      this.tabList("card"),
      this.tabList("below"),
      {
        type: "group",
        heading: "Card",
        items: [
          {
            name: "Show switcher",
            desc: "Show one button for each tab of a section.",
            aliases: ["graph switcher", "buttons", "incoming", "outgoing"],
            control: { type: "toggle", key: "showSwitcher", defaultValue: DEFAULT_SETTINGS.showSwitcher },
          },
          {
            name: "Switcher position",
            desc: "On the card: in its top-right corner. Next to the label: above the card, so it never covers a list.",
            visible: () => this.plugin.settings.showSwitcher,
            control: {
              type: "dropdown",
              key: "switcherPlace",
              options: { card: "On the card", label: "Next to the label" },
              defaultValue: DEFAULT_SETTINGS.switcherPlace,
            },
          },
          {
            name: "Show section labels",
            desc: 'The "Interactive graph" and "On this page" headers above each section.',
            aliases: ["headers", "titles"],
            control: { type: "toggle", key: "showLabels", defaultValue: DEFAULT_SETTINGS.showLabels },
          },
          {
            name: "Hide sidebar tab bar",
            desc: "Hide the row of tab icons above the sections. The switcher shows every tab of a section.",
            aliases: ["tab header", "icons"],
            control: { type: "toggle", key: "hideTabBar", defaultValue: DEFAULT_SETTINGS.hideTabBar },
          },
          {
            name: "Graph box shape",
            desc: "Width ÷ height of the framed graph box. 1 = square, lower = taller, higher = wider.",
            aliases: ["aspect ratio", "height"],
            control: {
              type: "slider",
              key: "graphAspect",
              min: 0.6,
              max: 2,
              step: 0.05,
              defaultValue: DEFAULT_SETTINGS.graphAspect,
              displayFormat: (v) => v.toFixed(2),
            },
          },
          {
            name: "Space above the card",
            desc: "How far down the card sits, in pixels.",
            aliases: ["top padding", "offset"],
            control: {
              type: "slider",
              key: "graphTopPad",
              min: 0,
              max: 48,
              step: 2,
              defaultValue: DEFAULT_SETTINGS.graphTopPad,
              displayFormat: (v) => v + " px",
            },
          },
          {
            name: "Space below the card",
            desc: "Space between the card and the section below it, in pixels.",
            aliases: ["bottom padding", "gap", "margin"],
            control: {
              type: "slider",
              key: "cardBottomPad",
              min: 0,
              max: 64,
              step: 2,
              defaultValue: DEFAULT_SETTINGS.cardBottomPad,
              displayFormat: (v) => v + " px",
            },
          },
        ],
      },
      {
        type: "group",
        heading: "Outline",
        items: [
          {
            name: "Keep the current heading in the middle",
            desc: "When the outline is longer than its space, it scrolls by itself so the heading you are at stays in the middle. In the editor that is the cursor's heading, or the part you scrolled to.",
            aliases: ["follow", "scroll", "current heading", "auto scroll", "on this page"],
            control: { type: "toggle", key: "outlineFollow", defaultValue: DEFAULT_SETTINGS.outlineFollow },
          },
          {
            name: "Space above the outline",
            desc: "Space above the section below the card (the outline), in pixels.",
            aliases: ["top padding", "gap", "margin", "on this page"],
            control: {
              type: "slider",
              key: "belowTopPad",
              min: 0,
              max: 64,
              step: 2,
              defaultValue: DEFAULT_SETTINGS.belowTopPad,
              displayFormat: (v) => v + " px",
            },
          },
          {
            name: "Space below the outline",
            desc: "Space under the section below the card (the outline), in pixels.",
            aliases: ["bottom padding", "gap", "margin", "on this page"],
            control: {
              type: "slider",
              key: "belowBottomPad",
              min: 0,
              max: 64,
              step: 2,
              defaultValue: DEFAULT_SETTINGS.belowBottomPad,
              displayFormat: (v) => v + " px",
            },
          },
          {
            name: "Outline heading tiers",
            desc: 'How many heading levels the outline ("On this page") shows, up to all six. Counts nesting depth, not literal H1/H2.',
            aliases: ["depth", "levels", "on this page"],
            control: {
              type: "dropdown",
              key: "outlineTiers",
              options: {
                "1": "1 tier",
                "2": "2 tiers",
                "3": "3 tiers",
                "4": "4 tiers",
                "5": "5 tiers",
                "6": "6 tiers (all)",
              },
              defaultValue: String(DEFAULT_SETTINGS.outlineTiers),
            },
          },
        ],
      },
      {
        type: "group",
        heading: "Window",
        items: [
          {
            name: "Show sidebar divider line",
            desc: "Show the line between the editor and the right sidebar. Off = the borderless Publish look.",
            aliases: ["border", "vertical line"],
            control: {
              type: "toggle",
              key: "showVerticalDivider",
              defaultValue: DEFAULT_SETTINGS.showVerticalDivider,
            },
          },
          {
            name: "Center note on screen",
            desc: "Shift the editor column so it stays centered in the window when the sidebars are open. Best for one editor pane.",
            aliases: ["centre", "middle"],
            control: { type: "toggle", key: "centerOnScreen", defaultValue: DEFAULT_SETTINGS.centerOnScreen },
          },
          {
            name: "Right sidebar toggle button",
            desc: 'Add a status-bar button that opens and closes the right sidebar. The "Toggle the right sidebar" command works without it.',
            aliases: ["status bar", "ribbon", "hotkey"],
            control: { type: "toggle", key: "sidebarRibbon", defaultValue: DEFAULT_SETTINGS.sidebarRibbon },
          },
        ],
      },
      {
        type: "group",
        heading: "New tab page",
        items: [
          {
            name: "Note finder",
            desc: 'A search box on the empty "New tab" page. Type to find a note, then press Enter to open it.',
            aliases: ["search field", "quick switcher", "new tab search"],
            control: { type: "toggle", key: "newTabSearch", defaultValue: DEFAULT_SETTINGS.newTabSearch },
          },
          {
            name: "Search box strength",
            desc: "How visible the edge of the search box is.",
            visible: () => this.plugin.settings.newTabSearch,
            control: {
              type: "slider",
              key: "newTabSearchStrength",
              min: 2,
              max: 30,
              step: 1,
              defaultValue: DEFAULT_SETTINGS.newTabSearchStrength,
            },
          },
          {
            name: "Quote",
            desc: "A line shown large and faint above the finder. Leave empty for none.",
            control: { type: "text", key: "newTabQuote", placeholder: "Don't delegate understanding" },
          },
          {
            name: "Quote size",
            desc: "Largest font size of the quote. It gets smaller to stay on one line in narrow windows.",
            visible: () => !!this.plugin.settings.newTabQuote.trim(),
            control: {
              type: "slider",
              key: "newTabQuoteSize",
              min: 1.4,
              max: 4,
              step: 0.1,
              defaultValue: DEFAULT_SETTINGS.newTabQuoteSize,
              displayFormat: (v) => v.toFixed(1) + " rem",
            },
          },
          {
            name: "Quote strength",
            desc: "How far the quote's colour moves from the background. Higher is more visible.",
            visible: () => !!this.plugin.settings.newTabQuote.trim(),
            control: {
              type: "slider",
              key: "newTabQuoteStrength",
              min: 4,
              max: 50,
              step: 1,
              defaultValue: DEFAULT_SETTINGS.newTabQuoteStrength,
            },
          },
        ],
      },
      this.templateList(s.templateButtons.length),
      {
        type: "group",
        heading: "Updates",
        items: [
          {
            name: "Show what's new after updates",
            desc: "After an update with new features, show a short popup about them once.",
            aliases: ["whats new", "changelog", "release notes", "popup"],
            control: { type: "toggle", key: "showWhatsNew", defaultValue: DEFAULT_SETTINGS.showWhatsNew },
          },
          {
            name: "Show what's new",
            desc: "Open the popup about the newest features now.",
            aliases: ["whats new", "changelog", "release notes"],
            action: () => this.plugin.showWhatsNew(),
          },
        ],
      },
    ];
  }

  // Plain values go straight into the settings; numbers stay numbers.
  async setControlValue(key: string, value: unknown): Promise<void> {
    if (!(key in DEFAULT_SETTINGS)) return;
    const defaults = DEFAULT_SETTINGS as unknown as Record<string, unknown>;
    const settings = this.plugin.settings as unknown as Record<string, unknown>;
    const kind = typeof defaults[key];
    settings[key] = kind === "number" ? Number(value) : kind === "boolean" ? Boolean(value) : value;
    await this.plugin.saveSettings();
    this.refreshPreview();
    this.refreshDomState();
  }

  getControlValue(key: string): unknown {
    const v = (this.plugin.settings as unknown as Record<string, unknown>)[key];
    return key === "outlineTiers" ? String(v) : v;
  }

  // --- the two section lists ---------------------------------------------------

  private tabList(kind: SectionKind): SettingDefinitionList {
    const s = this.plugin.settings;
    const tabs = kind === "card" ? s.cardTabs : s.belowTabs;
    const live = this.plugin.layout.resolve().find((x) => x.kind === kind);
    return {
      type: "list",
      heading: kind === "card" ? "Card tabs" : "Below the card",
      emptyState:
        kind === "card"
          ? "No card. Add a tab to show the framed card."
          : "Nothing below the card. Add a tab to show a section here.",
      items: tabs.map((tab) => {
        const leaf = live?.leaves.find((l) => leafType(l) === tab.type) ?? null;
        return {
          name: viewName(this.app, tab.type, leaf),
          desc: this.tabStatus(tab, !!leaf),
          aliases: [tab.type],
          render: (setting: Setting) => this.renderTabRow(setting, tab, leaf ? viewLabel(this.app, tab.type, leaf) : viewLabel(this.app, tab.type), viewIcon(tab.type, leaf)),
        };
      }),
      onReorder: (from, to) => {
        const [moved] = tabs.splice(from, 1);
        tabs.splice(to, 0, moved);
        void this.plugin.saveSettings().then(() => this.refreshAll());
      },
      onDelete: (index) => {
        void this.plugin.removeTab(kind, index).then(() => this.refreshAll());
      },
      addItem: {
        name: "Add a tab",
        action: () => {
          const own = new Set(tabs.map((t) => t.type));
          const other = kind === "card" ? s.belowTabs : s.cardTabs;
          const where = kind === "card" ? "Below the card: moves here" : "In the card: moves here";
          new ViewPickerModal(
            this.app,
            viewChoices(this.app, own, new Map(other.map((t) => [t.type, where]))),
            kind === "card" ? "Add a tab to the card…" : "Add a tab below the card…",
            async (choice) => {
              await this.plugin.addTab(kind, choice.type);
              this.refreshAll();
            },
          ).open();
        },
      },
    };
  }

  private tabStatus(tab: TabConfig, open: boolean): string {
    if (open) return "In the sidebar.";
    if (isRegistered(this.app, tab.type)) return "Not in the sidebar. Set up the sidebar to add it.";
    if (corePluginOf(tab.type)) return "Its core plugin is off. Set up the sidebar to turn it on.";
    return "Not available. Turn on the plugin that provides it.";
  }

  private renderTabRow(setting: Setting, tab: TabConfig, defaultLabel: string, defaultIcon: string) {
    const icon = tab.icon && getIcon(tab.icon) ? tab.icon : defaultIcon;
    const ic = createSpan({ cls: "hub-setting-tab-icon" });
    setIcon(ic, getIcon(icon) ? icon : "layout-panel-top");
    setting.nameEl.prepend(ic);
    setting.addText((t) =>
      t
        .setPlaceholder(defaultLabel)
        .setValue(tab.label ?? "")
        .onChange(async (v) => {
          if (v.trim()) tab.label = v;
          else delete tab.label;
          await this.plugin.saveSettings();
          this.refreshPreview();
        }),
    );
    setting.addExtraButton((b) =>
      b
        .setIcon("shapes")
        .setTooltip("Choose the switcher icon")
        .onClick(() =>
          new IconPickerModal(this.app, async (id) => {
            tab.icon = id;
            await this.plugin.saveSettings();
            this.refreshAll();
          }).open(),
        ),
    );
    if (tab.icon || tab.label) {
      setting.addExtraButton((b) =>
        b
          .setIcon("rotate-ccw")
          .setTooltip("Use the default label and icon")
          .onClick(async () => {
            delete tab.icon;
            delete tab.label;
            await this.plugin.saveSettings();
            this.refreshAll();
          }),
      );
    }
  }

  // --- Templater buttons ---------------------------------------------------------

  private templateList(count: number): SettingDefinitionList {
    const available = this.plugin.templaterAvailable();
    const buttons = this.plugin.settings.templateButtons;
    return {
      type: "list",
      heading: "Templater buttons",
      emptyState: available
        ? "No buttons. Each button shows in a note's header and inserts its template at the cursor."
        : "Install and turn on the Templater plugin to use these buttons.",
      items: buttons.map((btn, i) => {
        const file = btn.template
          ? this.app.vault.getAbstractFileByPath(normalizePath(btn.template))
          : null;
        return {
          name: btn.tooltip || (file ? file.name.replace(/\.md$/, "") : "Button " + (i + 1)),
          desc: file ? file.path : "No template chosen.",
          render: (setting: Setting) => {
            setting.addExtraButton((b) =>
              b
                .setIcon(getIcon(btn.icon) ? btn.icon : "file-plus")
                .setTooltip("Choose icon")
                .onClick(() =>
                  new IconPickerModal(this.app, async (id) => {
                    btn.icon = id;
                    await this.plugin.saveSettings();
                    this.update();
                  }).open(),
                ),
            );
            setting.addButton((b) =>
              b
                .setButtonText(file ? file.name : "Choose template…")
                .setTooltip("Choose template")
                .onClick(() =>
                  new TemplatePickerModal(this.app, this.plugin.templateFiles(), async (f) => {
                    btn.template = f.path;
                    await this.plugin.saveSettings();
                    this.update();
                  }).open(),
                ),
            );
            setting.addText((t) =>
              t
                .setPlaceholder("Tooltip")
                .setValue(btn.tooltip)
                .onChange(async (v) => {
                  btn.tooltip = v;
                  await this.plugin.saveSettings();
                }),
            );
          },
        };
      }),
      onReorder: (from, to) => {
        const [moved] = buttons.splice(from, 1);
        buttons.splice(to, 0, moved);
        void this.plugin.saveSettings().then(() => this.update());
      },
      onDelete: (index) => {
        buttons.splice(index, 1);
        void this.plugin.saveSettings().then(() => this.update());
      },
      ...(available || count
        ? {
            addItem: {
              name: "Add a button",
              action: () => {
                buttons.push({ template: "", icon: "file-plus", tooltip: "" });
                void this.plugin.saveSettings().then(() => this.update());
              },
            },
          }
        : {}),
    };
  }

  // --- the live preview -------------------------------------------------------

  private refreshAll() {
    this.update();
  }

  private renderPreviewRow(setting: Setting) {
    setting.settingEl.addClass("hub-preview-setting");
    this.previewEl = setting.controlEl.createDiv({ cls: "hub-preview" });
    this.refreshPreview();
  }

  // A small drawing of the right sidebar: the card (label, switcher, box in the
  // chosen shape) and the section below it.
  refreshPreview() {
    const el = this.previewEl;
    if (!el || !el.isConnected) return;
    const s = this.plugin.settings;
    el.empty();
    el.toggleClass("hub-preview-by-label", s.switcherPlace === "label");
    const section = (kind: SectionKind, tabs: TabConfig[]) => {
      if (!tabs.length) return;
      const sec = el.createDiv({ cls: "hub-preview-section hub-preview-" + kind });
      // the spacing settings at half scale
      const top = kind === "card" ? s.graphTopPad : s.belowTopPad;
      const bottom = kind === "card" ? s.cardBottomPad : s.belowBottomPad;
      sec.style.setProperty("padding-top", Math.round(top / 2) + "px");
      sec.style.setProperty("padding-bottom", Math.round(bottom / 2) + "px");
      const first = tabs[0];
      const label = first.label?.trim() || CORE_VIEWS[first.type]?.label || viewName(this.app, first.type);
      const switcher = s.showSwitcher && tabs.length > 1;
      const head = sec.createDiv({ cls: "hub-preview-head" });
      if (s.showLabels) head.createDiv({ cls: "hub-preview-label", text: label });
      const bar = switcher ? head.createDiv({ cls: "hub-preview-switcher" }) : null;
      tabs.forEach((t, i) => {
        if (!bar) return;
        const b = bar.createDiv({ cls: "hub-preview-btn" + (i === 0 ? " is-active" : "") });
        const icon = t.icon && getIcon(t.icon) ? t.icon : viewIcon(t.type);
        setIcon(b, getIcon(icon) ? icon : "layout-panel-top");
      });
      if (kind === "card") {
        const box = sec.createDiv({ cls: "hub-preview-box" });
        if (first.type === "localgraph") box.style.setProperty("aspect-ratio", String(s.graphAspect));
        else box.addClass("hub-preview-box-list");
        if (first.type === "localgraph") {
          box.createDiv({ cls: "hub-preview-dot is-main" });
          for (let i = 0; i < 4; i++) box.createDiv({ cls: "hub-preview-dot hub-preview-dot-" + i });
        } else {
          for (let i = 0; i < 4; i++) box.createDiv({ cls: "hub-preview-line" });
        }
      } else {
        for (let i = 0; i < 4; i++) sec.createDiv({ cls: "hub-preview-line" + (i % 2 ? " is-indented" : "") });
      }
    };
    section("card", s.cardTabs);
    section("below", s.belowTabs);
    if (!s.cardTabs.length && !s.belowTabs.length) {
      el.createDiv({ cls: "hub-preview-empty", text: "No sections" });
    }
  }
}
