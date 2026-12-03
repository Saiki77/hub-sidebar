import { App, Modal, setIcon } from "obsidian";
import SETUP from "./assets/whatsnew-setup.webp";
import TABS from "./assets/whatsnew-tabs.webp";
import SHAPES from "./assets/whatsnew-shapes.webp";
import SETTINGS from "./assets/whatsnew-settings.webp";

// --- "What's new": for people who UPDATED --------------------------------------
//
// The record is the version of the popup's CONTENT (WHATS_NEW_VERSION), not of
// the plugin: a later release that keeps this content does not show it again;
// one that brings new content raises WHATS_NEW_VERSION.
//
// An update, not a fresh install: the plugin had saved data before this start,
// or (1.2.5 saved nothing until a setting changed) the right sidebar already
// holds a local graph, which 1.2.5 needed the user to drag there.

export const WHATS_NEW_VERSION = "1.2.10";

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
  label: string; // small accent word above the title
  title: string;
  text: string;
  image: string;
  alt: string;
  action?: "settings";
}

const SLIDES: Slide[] = [
  {
    label: "Setup",
    title: "The sidebar sets itself up",
    text: "The graph card on top, the outline below it, your other tabs under them. No more dragging panes into place. Run it again with the command \"Set up the sidebar layout\".",
    image: SETUP,
    alt: "The right sidebar before and after: Obsidian's tab group, then the graph card with the outline below",
  },
  {
    label: "Tabs",
    title: "Any view as a card tab",
    text: "One switcher button per tab: graph, backlinks, tags, bookmarks, or a view from another plugin. Drag a tab into the card or out of it, and the switcher follows.",
    image: TABS,
    alt: "The card with three tabs: graph, backlinks and tags",
  },
  {
    label: "Look",
    title: "Shape and spacing",
    text: "The card grows with the graph shape you pick. Set the space above and below the card and the outline, and show up to six outline tiers.",
    image: SHAPES,
    alt: "Three graph cards with the shapes 1.4, 1.0 and 0.75",
  },
  {
    label: "Settings",
    title: "Settings with a live preview",
    text: "Add tabs from a picker, drag them into order, give each its own label and icon, and see the sidebar in the preview.",
    image: SETTINGS,
    alt: "The settings: a preview of the sidebar and the list of card tabs",
    action: "settings",
  },
];

export interface WhatsNewOptions {
  openSettings: () => void;
  onShown?: () => void; // records the popup as seen as soon as it is on screen
}

// One feature per slide: picture, accent label, title, one line. Dots, n / 4,
// Back and Next (Done on the last slide); the arrow keys move too.
export class WhatsNewModal extends Modal {
  private index = 0;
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

    const deck = contentEl.createDiv({ cls: "hub-whatsnew-deck" });
    SLIDES.forEach((s, i) => {
      const el = deck.createDiv({ cls: "hub-whatsnew-slide", attr: { role: "group", "aria-label": `${i + 1} of ${SLIDES.length}` } });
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

    const footer = modalEl.createDiv({ cls: "hub-whatsnew-footer" });
    const dots = footer.createDiv({ cls: "hub-whatsnew-dots" });
    SLIDES.forEach((s, i) => {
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
      if (this.index < SLIDES.length - 1) this.show(this.index + 1);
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
    this.index = Math.max(0, Math.min(SLIDES.length - 1, i));
    this.slideEls.forEach((el, n) => el.toggleClass("is-active", n === this.index));
    this.dotEls.forEach((el, n) => el.toggleClass("is-active", n === this.index));
    this.counterEl.setText(`${this.index + 1} / ${SLIDES.length}`);
    this.backBtn.toggleClass("is-hidden", this.index === 0);
    this.nextBtn.setText(this.index === SLIDES.length - 1 ? "Done" : "Next");
  }

  onClose() {
    this.contentEl.empty();
  }
}
