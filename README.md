# Hub Sidebar

Give Obsidian's right sidebar an **Obsidian Publish** ("Obsidian Hub") look: a
framed local-graph card and a clean "On this page" outline, plus the one thing
CSS can't do: a real, clickable switcher on the card for its tabs (Graph /
Incoming / Outgoing, or any sidebar view you add).

![Hub Sidebar](docs/screenshots/sidebar.webp)

## Features

- **Set up in one step**: on its first start the plugin arranges the right
  sidebar itself: the graph card on top, the outline below it, your other
  sidebar tabs under them. No dragging panes into place. Run it again any time
  with the "Set up the sidebar layout" command or from the settings.
- **Any view as a card tab**: the card is a real tab group. Add core views
  (local graph, backlinks, outgoing links, tags, bookmarks, files, search,
  properties) or views from other plugins (calendar, and so on) from a picker.
  A view that is open in a sidebar moves into the card with its state.
- **Dynamic switcher**: one button per tab of the card, with the view's own
  icon and name. A view you drag into the card (or that a plugin opens there)
  gets a button at once; a view you drag out loses it. The settings follow.
- **Framed card**: wraps every tab of the card in one rounded, borderless box,
  with adjustable graph shape and top offset. The switcher sits on the card or
  next to its label.
- **Section labels**: "Interactive graph" / "On this page" headers, Publish-style.
  Give any tab your own label and switcher icon.
- **Clean outline**: a plain-text "On this page" list: no chevrons, no toolbar,
  with a configurable heading depth (1 to 3 tiers).
- **Borderless sidebar**: removes the hairline borders (the editor/sidebar
  divider is an optional toggle).
- **Center note on screen**: optional: keeps the editor column centered in the
  window when the sidebar is open.
- **Commands**: set up the sidebar, show the next / previous card tab, and
  toggle the right sidebar (all assignable to hotkeys), plus an optional
  status-bar button for the toggle.
- **New-tab search**: an imprinted search box on the empty "New tab" page. Type to
  fuzzy-find notes inline; results expand in place and replace the action links;
  arrow keys + Enter to open. On by default. Optionally show a large quote above it.
- **Templater buttons**: configurable icon buttons in each note's header that insert a
  bound Templater template into the current note. Pick a template, an icon (from
  Obsidian's built-in set), and a tooltip in settings. Shown only when Templater is
  installed.

## Screenshots

![Hub Sidebar in context](docs/screenshots/in-context-1.webp)

![Graph and outline alongside a math note](docs/screenshots/in-context-2.webp)

## Settings

- **Sidebar layout**: a live preview of the sidebar, and "Set up the sidebar".
- **Card tabs** and **Below the card**: lists of the tabs of each section. Drag
  to reorder, × to remove (closes the view), + to add a view from the picker.
  Per tab: your own label and switcher icon.
- **Card**: switcher on/off and position (on the card or next to the label),
  section labels, hide the sidebar tab bar, graph box shape (the card's height
  follows it), space above and below the card.
- **Outline**: heading tiers, space above and below the outline.
- **Window**: sidebar divider line, center note on screen, right-sidebar toggle button.
- **New tab page**: note finder, search box strength, quote (size + strength).
- **Templater buttons**: a list of header buttons (drag to reorder).

## Development

A TypeScript project bundled with esbuild (entry `src/main.ts` → root `main.js`).

```bash
npm install          # install dev dependencies
npm run dev          # esbuild watch build (inline sourcemap, no minify)
npm run build        # tsc --noEmit typecheck, then a minified production bundle
npm run lint         # eslint with the Obsidian plugin-guideline rules
```

`styles.css` is hand-written at the repo root and auto-loaded by Obsidian.
`main.js` and `styles.css` are committed — they are the release assets.

## Release

```bash
npm version <x.y.z>  # bumps package.json, syncs manifest.json + versions.json, makes a bare tag
git push --follow-tags
```

Pushing the tag triggers `.github/workflows/release.yml`, which lints, builds,
verifies `manifest.json` matches the tag, attests build provenance, and publishes
a GitHub release with `main.js`, `manifest.json`, and `styles.css`.

## Notes

- Needs Obsidian **1.13+** (declared as `minAppVersion`): the settings use
  Obsidian's declarative settings (lists with drag to reorder, settings search).
- The layout setup works on desktop. On mobile the sidebar is a drawer without
  tab groups; the listed views there get the frame and label.
- Theme-agnostic (core selectors + CSS variables); tuned to sit well with the
  Minimal theme.
