import { App, FuzzyMatch, FuzzySuggestModal, TFile, getIconIds, setIcon } from "obsidian";
import { ViewChoice } from "./views";

// Searchable picker over all registered icons (built-in Lucide + plugin-added).
export class IconPickerModal extends FuzzySuggestModal<string> {
  constructor(
    app: App,
    private readonly onChoose: (id: string) => void | Promise<void>,
  ) {
    super(app);
    this.setPlaceholder("Search icons…");
  }
  getItems(): string[] {
    return getIconIds();
  }
  getItemText(id: string): string {
    return id;
  }
  renderSuggestion(match: FuzzyMatch<string>, el: HTMLElement): void {
    el.addClass("hub-icon-suggestion");
    const ic = el.createSpan({ cls: "hub-icon-suggestion-icon" });
    setIcon(ic, match.item);
    el.createSpan({ text: match.item });
  }
  onChooseItem(id: string): void {
    void this.onChoose(id);
  }
}

// Searchable picker over the candidate template files.
export class TemplatePickerModal extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private readonly files: TFile[],
    private readonly onChoose: (file: TFile) => void | Promise<void>,
  ) {
    super(app);
    this.setPlaceholder("Search templates…");
  }
  getItems(): TFile[] {
    return this.files;
  }
  getItemText(file: TFile): string {
    return file.path;
  }
  onChooseItem(file: TFile): void {
    void this.onChoose(file);
  }
}

// Picker for a new section tab: core views and views from other plugins, with
// their icon and where they are now.
export class ViewPickerModal extends FuzzySuggestModal<ViewChoice> {
  constructor(
    app: App,
    private readonly choices: ViewChoice[],
    placeholder: string,
    private readonly onChoose: (choice: ViewChoice) => void | Promise<void>,
  ) {
    super(app);
    this.setPlaceholder(placeholder);
    this.emptyStateText = "No other views to add.";
  }
  getItems(): ViewChoice[] {
    return this.choices;
  }
  getItemText(c: ViewChoice): string {
    return c.name + " " + c.type;
  }
  renderSuggestion(match: FuzzyMatch<ViewChoice>, el: HTMLElement): void {
    el.addClass("hub-icon-suggestion", "hub-view-suggestion");
    const ic = el.createSpan({ cls: "hub-icon-suggestion-icon" });
    setIcon(ic, match.item.icon);
    const text = el.createDiv({ cls: "hub-view-suggestion-text" });
    text.createDiv({ text: match.item.name });
    text.createDiv({ cls: "hub-view-suggestion-where", text: match.item.where });
  }
  onChooseItem(c: ViewChoice): void {
    void this.onChoose(c);
  }
}
