import { BLUEPRINT_NAME_MAX, RECEIVED_MAX, type Blueprint } from "@/api/blueprints";
import { FADE_MAX, FADE_MIN } from "@/game/yard/planner/blueprintRef";
import { Panel } from "@/ui/Panel";

/**
 * Shared blueprints in the Yard Planner (beta 12, owner 18 Dec 2026).
 *
 * Two tabs of one junkyard-kit window:
 *
 * - **Received**: a "Paste code" box, the last 5 pasted blueprints (name and
 *   the sharer's player name; the one shown wears the kit's orange rim,
 *   "Shown" said to a screen reader only; each can be removed), and, while
 *   one is shown, the layer's On/Off switch, its fade slider and, for a
 *   blueprint made on a bigger plot, the "Made for a bigger yard" note.
 * - **Share**: a short name, "Include traps" and Share, which freezes what
 *   the planner shows right now into a code (`BP-7KQ2X`) with Copy.
 *
 * The panel holds no rules: it shows what it is handed and reports presses.
 * The Yard Planner gate is the bar's (a padlocked button that says "Build a
 * Yard Planner"), so this window only ever opens in a yard that has one.
 */

export type BlueprintsTab = "received" | "share";

export interface BlueprintsPanelActions {
  onPaste: (code: string) => void;
  /** Show this blueprint (or, pressed again while shown, keep it). */
  onPick: (code: string) => void;
  onRemove: (code: string) => void;
  onLayerVisible: (visible: boolean) => void;
  /** The fade slider moved: strength in percent. */
  onFade: (fade: number) => void;
  onShare: (name: string, traps: boolean) => void;
  onCopy: (code: string) => void;
  onClose: () => void;
}

export class BlueprintsPanel {
  readonly element: HTMLElement;

  private readonly panel: Panel;
  private readonly actions: BlueprintsPanelActions;
  private readonly tabButtons = new Map<BlueprintsTab, HTMLButtonElement>();
  private readonly pages = new Map<BlueprintsTab, HTMLElement>();

  private readonly codeInput: HTMLInputElement;
  private readonly openButton: HTMLButtonElement;
  private readonly pasteNote: HTMLElement;
  private readonly status: HTMLElement;
  private readonly list: HTMLElement;
  private readonly layer: HTMLElement;
  private readonly layerOn: HTMLButtonElement;
  private readonly layerOff: HTMLButtonElement;
  private readonly fade: HTMLInputElement;
  private readonly fadeValue: HTMLElement;
  private readonly bigger: HTMLElement;

  private readonly nameInput: HTMLInputElement;
  private readonly traps: HTMLInputElement;
  private readonly shareButton: HTMLButtonElement;
  private readonly shareNote: HTMLElement;
  private readonly codeRow: HTMLElement;
  private readonly codeText: HTMLElement;
  private readonly copyButton: HTMLButtonElement;
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;

  private received: readonly Blueprint[] = [];
  private active: string | null = null;
  private busy = false;
  private sharedCode: string | null = null;

  constructor(actions: BlueprintsPanelActions) {
    this.actions = actions;
    this.panel = new Panel({
      title: "Blueprints",
      // The junkyard kit (kit.css) and the window's own root class.
      className: "map-panel kit win-blueprints planner-bp",
      onClose: () => {
        if (this.copiedTimer) clearTimeout(this.copiedTimer);
        actions.onClose();
      },
    });
    this.element = this.panel.element;

    /* ── Tabs ── */
    const strip = document.createElement("div");
    strip.className = "tabs tab-row planner-bp__tabs";
    strip.setAttribute("role", "tablist");
    strip.setAttribute("aria-label", "Blueprints");
    for (const [tab, label] of [
      ["received", "Received"],
      ["share", "Share"],
    ] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tabs__tab planner-bp__tab";
      button.setAttribute("role", "tab");
      button.dataset["tab"] = tab;
      button.textContent = label;
      button.addEventListener("click", () => this.selectTab(tab));
      strip.append(button);
      this.tabButtons.set(tab, button);
    }
    this.panel.setHead(strip);

    /* ── Received ── */
    const received = page("received");
    this.codeInput = document.createElement("input");
    this.codeInput.type = "text";
    this.codeInput.className = "field__input planner-bp__input planner-bp__code-input";
    this.codeInput.placeholder = "BP-XXXXX";
    this.codeInput.maxLength = 16;
    this.codeInput.autocomplete = "off";
    this.codeInput.spellcheck = false;
    this.codeInput.setAttribute("autocapitalize", "characters");
    this.codeInput.setAttribute("aria-label", "Blueprint code");
    this.openButton = button("Paste code", "btn btn--primary planner-bp__open", () => this.paste());
    this.codeInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") this.paste();
    });
    const pasteRow = document.createElement("div");
    pasteRow.className = "planner-bp__line";
    pasteRow.append(this.codeInput, this.openButton);
    this.pasteNote = document.createElement("p");
    this.pasteNote.className = "planner-bp__note planner-bp__note--bad";
    this.pasteNote.setAttribute("role", "alert");
    this.pasteNote.hidden = true;

    this.status = document.createElement("p");
    this.status.className = "planner-bp__empty u-muted";
    this.list = document.createElement("ul");
    this.list.className = "planner-bp__list";
    this.list.setAttribute("aria-label", `Pasted blueprints, the last ${RECEIVED_MAX}`);

    this.layer = document.createElement("div");
    this.layer.className = "planner-bp__layer";
    this.layer.hidden = true;
    const seg = document.createElement("div");
    seg.className = "planner-bp__seg";
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", "Blueprint layer");
    this.layerOn = button("On", "planner-bp__seg-btn", () => this.actions.onLayerVisible(true));
    this.layerOff = button("Off", "planner-bp__seg-btn", () => this.actions.onLayerVisible(false));
    seg.append(this.layerOn, this.layerOff);
    this.fade = document.createElement("input");
    this.fade.type = "range";
    this.fade.className = "planner-bp__fade";
    this.fade.min = String(FADE_MIN);
    this.fade.max = String(FADE_MAX);
    this.fade.step = "5";
    this.fade.setAttribute("aria-label", "Layer strength");
    this.fade.addEventListener("input", () => {
      this.fadeValue.textContent = `${this.fade.value}%`;
      this.actions.onFade(Number(this.fade.value));
    });
    this.fadeValue = document.createElement("span");
    this.fadeValue.className = "planner-bp__fade-value";
    const controls = document.createElement("div");
    controls.className = "planner-bp__layer-row";
    controls.append(seg, this.fade, this.fadeValue);
    this.bigger = document.createElement("p");
    this.bigger.className = "planner-bp__note planner-bp__note--bigger";
    this.bigger.textContent = "Made for a bigger yard";
    this.bigger.hidden = true;
    this.layer.append(controls, this.bigger);

    received.append(pasteRow, this.pasteNote, this.layer, this.status, this.list);

    /* ── Share ── */
    const share = page("share");
    this.nameInput = document.createElement("input");
    this.nameInput.type = "text";
    this.nameInput.className = "field__input planner-bp__input planner-bp__name";
    this.nameInput.maxLength = BLUEPRINT_NAME_MAX;
    this.nameInput.placeholder = "Blueprint name";
    this.nameInput.setAttribute("aria-label", "Blueprint name");
    this.nameInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") this.share();
    });
    const trapsLabel = document.createElement("label");
    trapsLabel.className = "planner-bp__check";
    this.traps = document.createElement("input");
    this.traps.type = "checkbox";
    this.traps.className = "planner-bp__traps";
    const trapsWords = document.createElement("span");
    trapsWords.textContent = "Include traps";
    trapsLabel.append(this.traps, trapsWords);
    this.shareButton = button("Share", "btn btn--primary planner-bp__share", () => this.share());
    this.shareButton.title = "Make a code of the layout on screen now";
    const shareRow = document.createElement("div");
    shareRow.className = "planner-bp__line planner-bp__line--share";
    shareRow.append(trapsLabel, this.shareButton);
    this.shareNote = document.createElement("p");
    this.shareNote.className = "planner-bp__note planner-bp__note--bad";
    this.shareNote.setAttribute("role", "alert");
    this.shareNote.hidden = true;

    this.codeRow = document.createElement("div");
    this.codeRow.className = "planner-bp__made";
    this.codeRow.hidden = true;
    this.codeText = document.createElement("output");
    this.codeText.className = "planner-bp__code";
    this.codeText.setAttribute("aria-label", "Your blueprint code");
    this.copyButton = button("Copy", "btn btn--ghost planner-bp__copy", () => {
      if (this.sharedCode) this.actions.onCopy(this.sharedCode);
    });
    this.codeRow.append(this.codeText, this.copyButton);

    share.append(this.nameInput, shareRow, this.shareNote, this.codeRow);

    this.panel.setContent(received, share);
    this.pages.set("received", received);
    this.pages.set("share", share);
    this.selectTab("received");
    this.renderList();
  }

  mount(container: HTMLElement): this {
    container.append(this.element);
    return this;
  }

  close(): void {
    this.panel.close();
  }

  /** Opens a tab. */
  selectTab(tab: BlueprintsTab): void {
    for (const [name, page] of this.pages) page.hidden = name !== tab;
    for (const [name, tabButton] of this.tabButtons) tabButton.setAttribute("aria-selected", String(name === tab));
    this.panel.body.scrollTop = 0;
  }

  /** The tab showing. */
  get tab(): BlueprintsTab {
    return this.tabButtons.get("share")?.getAttribute("aria-selected") === "true" ? "share" : "received";
  }

  /** The pasted blueprints and which one is shown. */
  setReceived(received: readonly Blueprint[], active: string | null): void {
    this.received = received;
    this.active = active;
    this.status.textContent = "";
    this.renderList();
  }

  /** Says the list could not be read (or is on its way). */
  setListStatus(words: string): void {
    this.status.textContent = words;
    this.status.hidden = false;
  }

  /** The layer's controls: shown only while a blueprint is. */
  setLayer(look: { readonly visible: boolean; readonly fade: number; readonly bigger: boolean } | null): void {
    this.layer.hidden = look === null;
    if (!look) return;
    this.layerOn.setAttribute("aria-pressed", String(look.visible));
    this.layerOff.setAttribute("aria-pressed", String(!look.visible));
    this.layerOn.classList.toggle("is-on", look.visible);
    this.layerOff.classList.toggle("is-on", !look.visible);
    this.fade.value = String(look.fade);
    this.fade.disabled = !look.visible;
    this.fadeValue.textContent = `${look.fade}%`;
    this.bigger.hidden = !look.bigger;
  }

  /** A plain short line under the code box, or null to clear it. */
  setPasteNote(words: string | null): void {
    this.pasteNote.hidden = words === null;
    this.pasteNote.textContent = words ?? "";
  }

  /** Empties the code box once its code is on the list. */
  clearCode(): void {
    this.codeInput.value = "";
  }

  /** A plain short line under Share, or null to clear it. */
  setShareNote(words: string | null): void {
    this.shareNote.hidden = words === null;
    this.shareNote.textContent = words ?? "";
  }

  /** The code just made, with Copy. */
  setShared(code: string | null): void {
    this.sharedCode = code;
    this.codeRow.hidden = code === null;
    this.codeText.textContent = code ?? "";
    this.copyButton.textContent = "Copy";
  }

  /** Copy says it worked for a moment. */
  showCopied(): void {
    this.copyButton.textContent = "Copied";
    if (this.copiedTimer) clearTimeout(this.copiedTimer);
    this.copiedTimer = setTimeout(() => {
      this.copyButton.textContent = "Copy";
      this.copiedTimer = null;
    }, 2000);
  }

  /** Greys the buttons while a request is out. */
  setBusy(busy: boolean): void {
    this.busy = busy;
    this.openButton.disabled = busy;
    this.shareButton.disabled = busy;
    this.renderList();
  }

  private paste(): void {
    if (this.busy) return;
    const code = this.codeInput.value.trim();
    if (!code) {
      this.setPasteNote("Paste a code first.");
      return;
    }
    this.actions.onPaste(code);
  }

  private share(): void {
    if (this.busy) return;
    const name = this.nameInput.value.trim();
    if (!name) {
      this.setShareNote("Give your blueprint a name.");
      this.nameInput.focus();
      return;
    }
    this.actions.onShare(name, this.traps.checked);
  }

  private renderList(): void {
    if (this.received.length === 0) {
      this.list.replaceChildren();
      this.list.hidden = true;
      if (!this.status.textContent) this.status.textContent = "No blueprints yet.";
      this.status.hidden = false;
      return;
    }
    this.list.hidden = false;
    this.status.hidden = !this.status.textContent;
    this.list.replaceChildren(...this.received.map((blueprint) => this.renderRow(blueprint)));
  }

  private renderRow(blueprint: Blueprint): HTMLElement {
    const on = blueprint.code === this.active;
    const row = document.createElement("li");
    row.className = "planner-bp__row";
    row.classList.toggle("planner-bp__row--on", on);

    const pick = document.createElement("button");
    pick.type = "button";
    pick.className = "planner-bp__pick";
    pick.setAttribute("aria-pressed", String(on));
    pick.disabled = this.busy;
    pick.title = on ? "Shown in Blueprint view" : "Show in Blueprint view";
    const words = document.createElement("span");
    words.className = "planner-bp__words";
    const name = document.createElement("span");
    name.className = "planner-bp__name-text";
    name.textContent = blueprint.name;
    const by = document.createElement("span");
    by.className = "planner-bp__by";
    by.textContent = blueprint.sharer ? `by ${blueprint.sharer}` : "";
    words.append(name, by);
    pick.append(words);
    if (on) {
      const shown = document.createElement("span");
      shown.className = "planner-bp__shown u-visually-hidden";
      shown.textContent = "Shown";
      pick.append(shown);
    }
    pick.addEventListener("click", () => this.actions.onPick(blueprint.code));

    const remove = button("✕", "btn btn--ghost planner-bp__remove", () => this.actions.onRemove(blueprint.code));
    remove.setAttribute("aria-label", `Remove ${blueprint.name}`);
    remove.title = "Take it off the list";
    remove.disabled = this.busy;

    row.append(pick, remove);
    return row;
  }
}

const page = (tab: BlueprintsTab): HTMLElement => {
  const element = document.createElement("div");
  element.className = `planner-bp__page planner-bp__page--${tab}`;
  element.setAttribute("role", "tabpanel");
  return element;
};

const button = (label: string, className: string, onClick: () => void): HTMLButtonElement => {
  const element = document.createElement("button");
  element.type = "button";
  element.className = className;
  element.textContent = label;
  element.addEventListener("click", onClick);
  return element;
};
