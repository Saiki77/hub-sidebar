import { App, View, WorkspaceLeaf } from "obsidian";

// --- the views a sidebar section can show ------------------------------------
//
// A tab is just a view type ("localgraph", "outline", "calendar", ...). Names and
// icons come from three places, best first: the user's own choice in settings,
// the catalog below (core views, with the Publish-style labels), and the open
// leaf itself (`getDisplayText()` / `getIcon()`), which is how views from other
// plugins get their real name and icon without the plugin knowing them.

export interface CoreView {
  name: string; // name in the "Add a tab" picker and the settings list
  label: string; // section label above the box ("Interactive graph")
  icon: string; // switcher icon
  core?: string; // id of the core plugin that provides the view
}

export const CORE_VIEWS: Record<string, CoreView> = {
  localgraph: { name: "Local graph", label: "Interactive graph", icon: "git-fork", core: "graph" },
  backlink: { name: "Backlinks", label: "Incoming links", icon: "arrow-down-left", core: "backlink" },
  "outgoing-link": {
    name: "Outgoing links",
    label: "Outgoing links",
    icon: "arrow-up-right",
    core: "outgoing-link",
  },
  outline: { name: "Outline", label: "On this page", icon: "list", core: "outline" },
  tag: { name: "Tags", label: "Tags", icon: "tags", core: "tag-pane" },
  "all-properties": {
    name: "All properties",
    label: "Properties",
    icon: "archive",
    core: "properties",
  },
  "file-properties": {
    name: "File properties",
    label: "Properties",
    icon: "info",
    core: "properties",
  },
  bookmarks: { name: "Bookmarks", label: "Bookmarks", icon: "bookmark", core: "bookmarks" },
  "file-explorer": { name: "Files", label: "Files", icon: "folder-closed", core: "file-explorer" },
  search: { name: "Search", label: "Search", icon: "search", core: "global-search" },
};

// View types that belong in the main editor area, never in a sidebar section:
// file views (found through the extension registry) plus these.
const MAIN_AREA_TYPES = new Set([
  "empty",
  "graph",
  "release-notes",
  "webviewer",
  "canvas",
  "bases",
  "markdown",
]);

// --- narrow types for undocumented-but-stable Obsidian internals ------------

interface ViewRegistry {
  viewByType?: Record<string, unknown>;
  typeByExtension?: Record<string, string>;
}

interface InternalPlugin {
  enabled?: boolean;
  // The flag means "the user turned it on": true also runs the plugin's own
  // first-run action (the Outline plugin opens a pane), so we pass false.
  enable?: (byUser: boolean) => unknown;
}

interface InternalPlugins {
  getPluginById?: (id: string) => InternalPlugin | undefined;
  plugins?: Record<string, InternalPlugin | undefined>;
}

interface AppInternals extends App {
  viewRegistry?: ViewRegistry;
  internalPlugins?: InternalPlugins;
}

// A leaf in a background tab is "deferred" (since 1.7.2): its view is a
// placeholder until it is shown. The view state still names the real type.
export function leafType(leaf: WorkspaceLeaf): string {
  try {
    if (!leaf.isDeferred && typeof leaf.view?.getViewType === "function") {
      return leaf.view.getViewType();
    }
    return leaf.getViewState().type;
  } catch {
    return "";
  }
}

export function isRegistered(app: App, type: string): boolean {
  return !!(app as AppInternals).viewRegistry?.viewByType?.[type];
}

function prettify(type: string): string {
  const words = type.replace(/[-_]+/g, " ").replace(/\bview\b/gi, "").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : type;
}

// Turns on a core plugin (Backlinks, Outline, ...) so its view can be opened.
// Best effort: internalPlugins is undocumented; failure is non-fatal.
export async function enableCorePlugin(app: App, id: string): Promise<void> {
  try {
    const ip = (app as AppInternals).internalPlugins;
    const p = ip?.getPluginById ? ip.getPluginById(id) : ip?.plugins?.[id];
    if (p && !p.enabled && typeof p.enable === "function") await p.enable(false);
  } catch {
    /* non-fatal */
  }
}

export function corePluginOf(type: string): string | undefined {
  return CORE_VIEWS[type]?.core;
}

// --- the catalog the "Add a tab" picker shows --------------------------------

export interface ViewChoice {
  type: string;
  name: string;
  icon: string;
  where: string; // one short line: where the view is now, or what adding it does
  sort: number; // picker order: open views first, then core, then others
}

function whereLeafIs(app: App, leaf: WorkspaceLeaf): string {
  const root = leaf.getRoot();
  if (root === app.workspace.rightSplit) return "Open in the right sidebar";
  if (root === app.workspace.leftSplit) return "Open in the left sidebar: moves here";
  return "Open in a tab";
}

// Every view that can sit in a sidebar section: open sidebar views (any plugin),
// the core sidebar views, and every other registered view type.
// `elsewhere` names views that sit in the other section ("Below the card").
export function viewChoices(
  app: App,
  exclude: Set<string>,
  elsewhere: Map<string, string> = new Map(),
): ViewChoice[] {
  const out = new Map<string, ViewChoice>();
  const fileTypes = new Set(Object.values((app as AppInternals).viewRegistry?.typeByExtension ?? {}));
  const usable = (type: string) =>
    !!type && !exclude.has(type) && !MAIN_AREA_TYPES.has(type) && !fileTypes.has(type);

  // 1. Views that are open now: their own name and icon.
  app.workspace.iterateAllLeaves((leaf) => {
    const type = leafType(leaf);
    if (!usable(type) || out.has(type)) return;
    const core = CORE_VIEWS[type];
    out.set(type, {
      type,
      name: core?.name ?? (leaf.getDisplayText() || prettify(type)),
      icon: core?.icon ?? (leaf.getIcon() || "layout-panel-top"),
      where: whereLeafIs(app, leaf),
      sort: 0,
    });
  });

  // 2. Core sidebar views (their core plugin is turned on when you add one).
  for (const [type, v] of Object.entries(CORE_VIEWS)) {
    if (!usable(type) || out.has(type)) continue;
    out.set(type, {
      type,
      name: v.name,
      icon: v.icon,
      where: isRegistered(app, type) ? "Core view" : "Core view: turns on its core plugin",
      sort: 1,
    });
  }

  // 3. Every other registered view (from community plugins).
  for (const type of Object.keys((app as AppInternals).viewRegistry?.viewByType ?? {})) {
    if (!usable(type) || out.has(type)) continue;
    out.set(type, { type, name: prettify(type), icon: "puzzle", where: "Plugin view", sort: 2 });
  }

  for (const [type, where] of elsewhere) {
    const c = out.get(type);
    if (c) c.where = where;
  }
  return [...out.values()].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
}

// Name of a view type for settings and tooltips, best source first.
export function viewName(app: App, type: string, leaf?: WorkspaceLeaf | null): string {
  const core = CORE_VIEWS[type];
  if (core) return core.name;
  if (leaf) {
    const t = leaf.getDisplayText();
    if (t) return t;
  }
  return prettify(type);
}

export function viewIcon(type: string, leaf?: WorkspaceLeaf | null): string {
  return CORE_VIEWS[type]?.icon ?? (leaf?.getIcon() || "layout-panel-top");
}

export function viewLabel(app: App, type: string, leaf?: WorkspaceLeaf | null): string {
  return CORE_VIEWS[type]?.label ?? viewName(app, type, leaf);
}

// `View` exposes contentEl at runtime; type it narrowly here.
export interface ViewWithContent extends View {
  contentEl?: HTMLElement;
}
