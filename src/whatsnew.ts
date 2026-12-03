import { App, Modal, setIcon } from "obsidian";
import SETUP from "./assets/whatsnew-setup.webp";
import TABS from "./assets/whatsnew-tabs.webp";
import SHAPES from "./assets/whatsnew-shapes.webp";
import SETTINGS from "./assets/whatsnew-settings.webp";
import FOLLOW from "./assets/whatsnew-follow.webp";

// --- "What's new": for people who UPDATED --------------------------------------
//
// The record is the version of the popup's CONTENT (WHATS_NEW_VERSION), not of
// the plugin: a later release that keeps this content does not show it again;
// one that brings new content raises WHATS_NEW_VERSION.
//
// An update, not a fresh install: the plugin had saved data before this start,
// or (1.2.5 saved nothing until a setting changed) the right sidebar already
// holds a local graph, which 1.2.5 needed the user to drag there.

export const WHATS_NEW_VERSION = "1.2.11";

// Numeric, part by part: "1.2.10" > "1.2.9"; missing parts count as 0.
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.split(".").map((p) => parseInt(p, 10) || 0);
  const pa = parts(a);
  const pb = parts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

export function whatsNewSeen(seen: string | undefined): boolean {
  return !!seen && compareVersions(seen, WHATS_NEW_VERSION) >= 0;
}

interface Slide {
  since: string; // the release that brought it: an update shows only slides newer than the popup last seen
  label: string; // small accent word above the title
  title: string;
  text: string;
  image: string;
  alt: string;
  action?: "settings";
}

// Newest first.
const SLIDES: Slide[] = [
  {
    since: "1.2.11",
    label: "Outline",
    title: "The outline follows you",
    text: "When the outline is longer than its space, it scrolls by itself so the heading you are at stays in the middle: the cursor's heading, or the part you scroll to.",
    image: FOLLOW,
    alt: "A long note at the heading Diagonalization; in the sidebar the outline shows Diagonalization highlighted in its middle",
    action: "settings",
  },
  {
    since: "1.2.10",
    label: "Setup",
    title: "The sidebar sets itself up",
    text: "The graph card on top, the outline below it, your other tabs under them. No more dragging panes into place. Run it again with the command \"Set up the sidebar layout\".",
    image: SETUP,
    alt: "The right sidebar before and after: Obsidian's tab group, then the graph card with the outline below",
  },
  {
    since: "1.2.10",
    label: "Tabs",
    title: "Any view as a card tab",
    text: "One switcher button per tab: graph, backlinks, tags, bookmarks, or a view from another plugin. Drag a tab into the card or out of it, and the switcher follows.",
    image: TABS,
    alt: "The card with three tabs: graph, backlinks and tags",
  },
  {
    since: "1.2.10",
    label: "Look",
    title: "Shape and spacing",
    text: "The card grows with the graph shape you pick. Set the space above and below the card and the outline, and show up to six outline tiers.",
    image: SHAPES,
    alt: "Three graph cards with the shapes 1.4, 1.0 and 0.75",
  },
  {
    since: "1.2.10",
    label: "Settings",
    title: "Settings with a live preview",
    text: "Add tabs from a picker, drag them into order, give each its own label and icon, and see the sidebar in the preview.",
    image: SETTINGS,
    alt: "The settings: a preview of the sidebar and the list of card tabs",
    action: "settings",
  },
];

// The slides to show: those newer than the popup last seen (`seen`), or all
// of them (no `seen`: the command, or an update from before any popup).
export function slidesFor(seen?: string): Slide[] {
  if (!seen) return SLIDES;
  const fresh = SLIDES.filter((s) => compareVersions(s.since, seen) > 0);
  return fresh.length ? fresh : SLIDES;
}

export interface WhatsNewOptions {
  seen?: string; // the popup version the user saw before this one
  openSettings: () => void;
  onShown?: () => void; // records the popup as seen as soon as it is on screen
}

// One feature per slide: picture, accent label, title, one line. Dots, n / 4,
// Back and Next (Done on the last slide); the arrow keys move too.
export class WhatsNewModal extends Modal {
  private index = 0;
  private slides: Slide[] = [];
  private slideEls: HTMLElement[] = [];
  private dotEls: HTMLElement[] = [];
  private counterEl!: HTMLElement;
  private backBtn!: HTMLButtonElement;
  private nextBtn!: HTMLButtonElement;

  constructor(
    app: App,
    private readonly opts: WhatsNewOptions,
  ) {
    super(app);
  }

  onOpen() {
    const { modalEl, contentEl, titleEl } = this;
    modalEl.addClass("hub-whatsnew");
    titleEl.setText("What's new in Hub Sidebar");

    this.slides = slidesFor(this.opts.seen);
    const deck = contentEl.createDiv({ cls: "hub-whatsnew-deck" });
    this.slides.forEach((s, i) => {
      const el = deck.createDiv({ cls: "hub-whatsnew-slide", attr: { role: "group", "aria-label": `${i + 1} of ${this.slides.length}` } });
      const stage = el.createDiv({ cls: "hub-whatsnew-stage" });
      stage.createEl("img", { attr: { src: s.image, alt: s.alt, draggable: "false" } });
      el.createDiv({ cls: "hub-whatsnew-label", text: s.label });
      el.createEl("h3", { cls: "hub-whatsnew-title", text: s.title });
      el.createEl("p", { cls: "hub-whatsnew-text", text: s.text });
      if (s.action === "settings") {
        const b = el.createEl("button", { cls: "hub-whatsnew-try", text: "Open the settings" });
        b.addEventListener("click", () => {
          this.close();
          this.opts.openSettings();
        });
      }
      this.slideEls.push(el);
    });

    // One slide: no dots and no "1 / 1".
    const footer = modalEl.createDiv({ cls: "hub-whatsnew-footer" + (this.slides.length === 1 ? " is-single" : "") });
    const dots = footer.createDiv({ cls: "hub-whatsnew-dots" });
    this.slides.forEach((s, i) => {
      const d = dots.createEl("button", { cls: "hub-whatsnew-dot", attr: { "aria-label": `Slide ${i + 1}: ${s.title}` } });
      d.addEventListener("click", () => this.show(i));
      this.dotEls.push(d);
    });
    this.counterEl = footer.createDiv({ cls: "hub-whatsnew-counter" });
    footer.createDiv({ cls: "hub-whatsnew-spacer" });
    this.backBtn = footer.createEl("button", { cls: "hub-whatsnew-back" });
    setIcon(this.backBtn.createSpan(), "chevron-left");
    this.backBtn.createSpan({ text: "Back" });
    this.backBtn.addEventListener("click", () => this.show(this.index - 1));
    this.nextBtn = footer.createEl("button", { cls: "mod-cta hub-whatsnew-next" });
    this.nextBtn.addEventListener("click", () => {
      if (this.index < this.slides.length - 1) this.show(this.index + 1);
      else this.close();
    });

    this.scope.register([], "ArrowRight", () => {
      this.show(this.index + 1);
      return false;
    });
    this.scope.register([], "ArrowLeft", () => {
      this.show(this.index - 1);
      return false;
    });

    this.show(0);
    this.opts.onShown?.();
  }

  private show(i: number) {
    this.index = Math.max(0, Math.min(this.slides.length - 1, i));
    this.slideEls.forEach((el, n) => el.toggleClass("is-active", n === this.index));
    this.dotEls.forEach((el, n) => el.toggleClass("is-active", n === this.index));
    this.counterEl.setText(`${this.index + 1} / ${this.slides.length}`);
    this.backBtn.toggleClass("is-hidden", this.index === 0);
    this.nextBtn.setText(this.index === this.slides.length - 1 ? "Done" : "Next");
  }

  onClose() {
    this.contentEl.empty();
  }
}
