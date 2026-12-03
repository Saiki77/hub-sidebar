import { MarkdownView, View, WorkspaceLeaf } from "obsidian";

// --- the outline follows where you are --------------------------------------
//
// When the outline is longer than its space, it scrolls by itself so the
// current heading stays in the middle. "Current" is Obsidian's own highlight
// (`is-active`): in reading view the heading at the scroll position, in the
// editor the heading of the cursor. In the editor we add one rule: when the
// cursor is scrolled out of sight, the current heading is the one at the
// reading line (30 % from the top), because that is where you are.
//
// The outline's list is virtual (only rows near the visible part are in the
// page), so the position of a far row comes from its own layout code
// (infinityScroll.findElementTop), which lets one smooth scroll reach it.
// Everything here uses internals of the core Outline view: narrow types,
// optional calls, and a quiet stop when something is missing.

interface OutlineItem {
  heading?: { position?: { start?: { line?: number } } };
  selfEl?: HTMLElement;
  parent?: OutlineItem | null;
  vChildren?: { _children?: OutlineItem[] };
}

interface InfinityScroll {
  scrollEl?: HTMLElement;
  rootEl?: { info?: { computed?: boolean } };
  compute?: (force?: boolean) => void;
  findElementTop?: (item: OutlineItem, root: unknown, rootTop: number) => number | null;
  getRootTop?: () => number;
}

interface OutlineView extends View {
  tree?: { root?: OutlineItem; infinityScroll?: InfinityScroll };
  activeEl?: HTMLElement | null;
  followCursor?: boolean;
  setHighlightedItem?: (item: OutlineItem | null) => void;
  getOwner?: () => unknown;
  contentEl: HTMLElement;
}

// CodeMirror 6's EditorView, the few parts we read.
interface EditorViewLike {
  scrollDOM: HTMLElement;
  documentTop: number;
  state: { selection: { main: { head: number } }; doc: { lineAt(pos: number): { number: number } } };
  lineBlockAt(pos: number): { top: number; bottom: number; from: number };
  lineBlockAtHeight(height: number): { from: number };
}

const READING_LINE = 0.3; // where "you are" in a scrolled editor: 30 % from the top
const PAUSE_MS = 2000; // after the user scrolls the outline by hand

export class OutlineFollow {
  private patched = new Set<OutlineView>();
  private tokens = new WeakMap<OutlineView, number>(); // newest centering per outline
  private pauseUntil = 0;
  private raf: number | null = null;
  private pendingScroller: HTMLElement | null = null;

  constructor(
    private readonly leaves: () => WorkspaceLeaf[], // all outline leaves
    private readonly markdownLeaves: () => WorkspaceLeaf[],
    private readonly tiers: () => number, // outline tiers shown (1 to 6)
    private readonly enabled: () => boolean,
  ) {}

  // Hook every outline view (new ones appear when leaves change).
  attach() {
    for (const leaf of this.leaves()) {
      const view = leaf.view as OutlineView;
      if (leaf.isDeferred || this.patched.has(view) || typeof view.setHighlightedItem !== "function") continue;
      const original = view.setHighlightedItem;
      const enabled = () => this.enabled();
      const center = (v: OutlineView, item: OutlineItem) => this.center(v, item);
      view.setHighlightedItem = function (this: OutlineView, item: OutlineItem | null) {
        if (!enabled()) return original.call(this, item);
        const before = this.activeEl;
        // Obsidian's own "follow cursor" only nudges the row into view; this
        // centers it instead, so its scroll is switched off for this call.
        const follow = this.followCursor;
        this.followCursor = false;
        try {
          original.call(this, item);
        } finally {
          this.followCursor = follow;
        }
        if (item && this.activeEl !== before) center(this, item);
      };
      this.patched.add(view);
    }
    // Views that were closed: forget them.
    for (const view of this.patched) if (!view.containerEl.isConnected) this.patched.delete(view);
  }

  // Undo the hooks (plugin unload).
  detach() {
    for (const view of this.patched) delete (view as { setHighlightedItem?: unknown }).setHighlightedItem;
    this.patched.clear();
    if (this.raf !== null) window.cancelAnimationFrame(this.raf);
  }

  // Center the current heading of every outline now (a note opened, the
  // setting turned on, the outline resized).
  centerAll() {
    if (!this.enabled()) return;
    for (const view of this.patched) {
      const item = this.activeItem(view);
      if (item) this.center(view, item, false);
    }
  }

  // The user scrolled an outline by hand: wait before following again.
  onUserScroll(target: EventTarget | null) {
    if (target instanceof Node && [...this.patched].some((v) => v.contentEl.contains(target))) {
      this.pauseUntil = Date.now() + PAUSE_MS;
    }
  }

  // An editor scrolled: in source mode, the current heading follows the
  // reading line while the cursor is out of sight (once per frame).
  onScroll(target: EventTarget | null) {
    if (!(target instanceof HTMLElement) || !target.classList.contains("cm-scroller")) return;
    if (!this.enabled()) return;
    this.pendingScroller = target;
    if (this.raf !== null) return;
    this.raf = window.requestAnimationFrame(() => {
      this.raf = null;
      const scroller = this.pendingScroller;
      this.pendingScroller = null;
      if (scroller) this.followEditor(scroller);
    });
  }

  private followEditor(scroller: HTMLElement) {
    const leaf = this.markdownLeaves().find((l) => {
      const v = l.view;
      return v instanceof MarkdownView && v.getMode() === "source" && editorView(v)?.scrollDOM === scroller;
    });
    const md = leaf?.view as MarkdownView | undefined;
    const cm = md ? editorView(md) : null;
    if (!md || !cm) return;
    const box = scroller.getBoundingClientRect();
    const head = cm.lineBlockAt(cm.state.selection.main.head);
    const cursorTop = cm.documentTop + head.top;
    const cursorBottom = cm.documentTop + head.bottom;
    const cursorSeen = cursorBottom > box.top && cursorTop < box.bottom;
    const pos = cursorSeen
      ? cm.state.selection.main.head
      : cm.lineBlockAtHeight(box.top + box.height * READING_LINE - cm.documentTop).from;
    const line = cm.state.doc.lineAt(pos).number - 1;
    for (const view of this.patched) {
      if (view.getOwner && view.getOwner() !== md) continue;
      const item = this.itemAtLine(view, line);
      if (item && item.selfEl !== view.activeEl) view.setHighlightedItem?.(item);
    }
  }

  // The last heading that starts at or above `line`.
  private itemAtLine(view: OutlineView, line: number): OutlineItem | null {
    let found: OutlineItem | null = null;
    const walk = (item: OutlineItem) => {
      for (const child of item.vChildren?._children ?? []) {
        const start = child.heading?.position?.start?.line;
        if (typeof start === "number" && start <= line) found = child;
        walk(child);
      }
    };
    if (view.tree?.root) walk(view.tree.root);
    return found;
  }

  private activeItem(view: OutlineView): OutlineItem | null {
    if (!view.activeEl || !view.tree?.root) return null;
    let found: OutlineItem | null = null;
    const walk = (item: OutlineItem) => {
      for (const child of item.vChildren?._children ?? []) {
        if (child.selfEl === view.activeEl) found = child;
        else walk(child);
      }
    };
    walk(view.tree.root);
    return found;
  }

  // The row to center: the item, or its parent at the deepest shown tier
  // when the tier setting hides the item.
  private shownItem(item: OutlineItem): OutlineItem {
    const chain: OutlineItem[] = [];
    for (let i: OutlineItem | null | undefined = item; i && i.heading; i = i.parent) chain.unshift(i);
    const tiers = Math.max(1, this.tiers());
    return chain.length > tiers ? chain[tiers - 1] : item;
  }

  // Center the current heading's row. Step 1 scrolls to the position the
  // outline's layout gives (far rows that were never drawn have estimated
  // heights there, so it can be off); step 2, when that scroll has stopped,
  // measures the now drawn row and corrects. A newer call cancels older ones.
  private center(view: OutlineView, item: OutlineItem, smooth = true) {
    if (Date.now() < this.pauseUntil) return;
    const target = this.shownItem(item);
    const is = view.tree?.infinityScroll;
    const scroller = is?.scrollEl ?? view.contentEl;
    if (!scroller || scroller.scrollHeight <= scroller.clientHeight + 2) return; // it fits
    const token = (this.tokens.get(view) ?? 0) + 1;
    this.tokens.set(view, token);
    const goal = this.measuredGoal(scroller, target) ?? this.layoutGoal(is, scroller, target);
    if (goal !== null && Math.abs(goal - scroller.scrollTop) >= 3) {
      scroller.scrollTo({ top: goal, behavior: smooth ? "smooth" : "auto" });
    }
    this.afterScroll(scroller, () => this.correct(view, is, scroller, target, token, 3));
  }

  private correct(view: OutlineView, is: InfinityScroll | undefined, scroller: HTMLElement, target: OutlineItem, token: number, tries: number) {
    if (tries <= 0 || this.tokens.get(view) !== token || Date.now() < this.pauseUntil) return;
    const goal = this.measuredGoal(scroller, target);
    if (goal === null) {
      // Not drawn yet: let the outline draw it (this jumps it into view), then measure.
      try {
        (is as { scrollIntoView?: (item: OutlineItem, margin: number) => void } | undefined)?.scrollIntoView?.(target, 0);
      } catch {
        return;
      }
      window.requestAnimationFrame(() => this.correct(view, is, scroller, target, token, tries - 1));
      return;
    }
    if (Math.abs(goal - scroller.scrollTop) < 3) return;
    scroller.scrollTo({ top: goal, behavior: "smooth" });
    this.afterScroll(scroller, () => this.correct(view, is, scroller, target, token, tries - 1));
  }

  // The scrollTop that puts the drawn row in the middle, or null when the row
  // is not drawn (virtual list) or hidden.
  private measuredGoal(scroller: HTMLElement, target: OutlineItem): number | null {
    const row = target.selfEl;
    if (!row || !row.isConnected || !row.offsetParent || !scroller.contains(row)) return null;
    const r = row.getBoundingClientRect();
    const box = scroller.getBoundingClientRect();
    return this.clamp(scroller, scroller.scrollTop + (r.top + r.height / 2) - (box.top + box.height / 2));
  }

  // The scrollTop from the outline's own layout (works for rows not drawn yet).
  private layoutGoal(is: InfinityScroll | undefined, scroller: HTMLElement, target: OutlineItem): number | null {
    try {
      if (!is?.compute || !is.findElementTop || !is.getRootTop || !is.rootEl) return null;
      is.compute(true);
      for (let n = 0; n < 9 && !is.rootEl.info?.computed; n++) is.compute(true);
      const top = is.findElementTop(target, is.rootEl, is.getRootTop());
      if (top === null) return null;
      return this.clamp(scroller, top + 12 - scroller.clientHeight / 2);
    } catch {
      return null;
    }
  }

  private clamp(scroller: HTMLElement, top: number): number {
    return Math.round(Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, top)));
  }

  // Runs `fn` once the scroller stops moving (scrollend, or a timeout when it did not move).
  private afterScroll(scroller: HTMLElement, fn: () => void) {
    let done = false;
    const run = () => {
      if (done) return;
      done = true;
      scroller.removeEventListener("scrollend", run);
      window.requestAnimationFrame(fn);
    };
    scroller.addEventListener("scrollend", run);
    window.setTimeout(run, 700);
  }
}

function editorView(view: MarkdownView): EditorViewLike | null {
  const cm = (view.editor as unknown as { cm?: EditorViewLike }).cm;
  return cm && cm.scrollDOM ? cm : null;
}
