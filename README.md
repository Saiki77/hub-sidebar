# Hub Sidebar

![Hub Sidebar in Obsidian: a framed graph card with a switcher, and a clean "On this page" outline in the right sidebar](docs/screenshots/hero.webp)

<h3 align="center">Obsidian's right sidebar, the Obsidian Publish way.</h3>

<p align="center">A framed graph card with a one-click switcher for its tabs and a clean "On this page" outline. The plugin arranges it for you, so you never drag panes into place.</p>

### Set up in one step

<p align="center"><img src="docs/screenshots/setup.webp" width="600" alt="Obsidian's default right sidebar next to the same sidebar after Hub Sidebar set it up: graph card on top, outline below"></p>

On its first start the plugin arranges the right sidebar: the graph card on top, the outline below it, your other tabs under them. Run it again any time with the "Set up the sidebar layout" command.

### Any view as a card tab

![The card showing three of its tabs: the local graph, backlinks, and the tags view added from the picker](docs/screenshots/tabs.webp)

The card is a real tab group with one switcher button per tab: graph, backlinks, outgoing links, tags, bookmarks, files, search, properties, or a view from another plugin. Drag a tab in or out of the card and the switcher follows.

### Add tabs from a picker

<p align="center"><img src="docs/screenshots/picker.webp" width="640" alt="The Add a tab picker: core views and views from other sidebars, each with where it is now"></p>

Pick a view to add to the card or below it. A view that is open in a sidebar moves into the card with its state.

### Shape and spacing

![The graph card with the shapes 1.4, 1.0 and 0.75](docs/screenshots/shapes.webp)

Choose the shape of the graph box; the card grows or shrinks with it. Set the space above and below the card and the outline.

### An outline that follows you

![A long note at the heading Diagonalization; in the sidebar the outline shows Diagonalization highlighted in its middle](docs/screenshots/follow.webp)

When the outline is longer than its space, it scrolls by itself so the heading you are at stays in the middle: the cursor's heading, or the part of the note you scroll to.

### Settings with a live preview

<p align="center"><img src="docs/screenshots/settings.webp" width="700" alt="The settings: a live preview of the sidebar, the Set up action, and the Card tabs and Below the card lists"></p>

Drag tabs to reorder them, give each tab its own label and switcher icon, and see the sidebar in the preview.

### A note finder on the new tab page

<p align="center"><img src="docs/screenshots/newtab.webp" width="560" alt="An empty new tab with a faint quote and a search box that finds notes as you type"></p>

Type on an empty "New tab" page to find a note, then press Enter to open it. An optional quote sits above it.

### Also included

- **Clean outline**: plain text, no chevrons or toolbar, 1 to 6 heading tiers (6 = all), and it follows where you are (can be turned off).
- **Borderless sidebar**: no hairlines; the divider line to the editor is optional.
- **Center note on screen**: keeps the note in the middle of the window while the sidebars are open.
- **Commands** (hotkeys welcome): set up the sidebar, next / previous card tab, toggle the right sidebar, plus an optional status-bar button.
- **Templater buttons**: icon buttons in the note header that insert a chosen Templater template.
- **What's new**: after an update with new features, a short popup shows them once (it can be turned off; the command "Show what's new" opens it again).

## Development

A TypeScript project bundled with esbuild (entry `src/main.ts` → root `main.js`).

```bash
npm install          # install dev dependencies
npm run dev          # esbuild watch build (inline sourcemap, no minify)
npm run build        # tsc --noEmit typecheck, then a minified production bundle
npm run lint         # eslint with the Obsidian plugin-guideline rules
```

`styles.css` is hand-written at the repo root and auto-loaded by Obsidian.
`main.js` and `styles.css` are committed: they are the release assets.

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
- No network use: the pictures of the "What's new" popup ship inside `main.js`.
- The pictures in this README are real captures of the plugin in Obsidian's
  light theme, with a small demo vault of linked notes.

MIT license.
