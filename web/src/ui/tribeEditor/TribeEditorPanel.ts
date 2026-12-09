import type { EditorTribe, InfernoEditorStatus, TribeEditorStatus, TribeId, WastelandEditorStatus } from "@/api/tribeEditor";
import { MONSTER_NAMES } from "@/game/combat/rules/report";
import { BUNKER_TYPE, BUNKERABLE_MONSTERS } from "@/game/monsters/bunker";
import type { TribeEdit } from "@/game/tribeEditor/tribeEditSession";
import { maxLevel, nameOf } from "@/game/yard/buildingCosts";
import { Panel } from "@/ui/Panel";
import "@/ui/styles/tribe-editor.css";

/**
 * The tribe yard editor's two pieces of screen (LOCAL game only; shown only
 * when the server says the editor is on, `api/tribeEditor.ts`):
 *
 * - {@link TribePicker}: pick a Map Room 2 tribe and a camp level, or (Inferno
 *   mode, owner 5 Dec 2026) an Inferno yard to start from, and open it on the
 *   yard screen.
 * - {@link TribeEditBar}: while one is open, "Save as <Tribe> level <N>", the
 *   selected building's level (1 to the type's top, whatever the Town Hall)
 *   and Delete, a bunker's defenders, the yard's housed monsters, and the
 *   ways out. Moving buildings is the Yard Planner's (Layout) job.
 */

export const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export const button = (label: string, onClick: () => void, className = "btn"): HTMLButtonElement => {
  const node = el("button", className, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
};

/** How a level reads in the picker: which have a yard of their own, and which the editor saved. */
export const levelLabel = (tribe: EditorTribe, level: number): string => {
  if (tribe.saved.includes(level)) return `Level ${level} (saved)`;
  if (tribe.originals.includes(level)) return `Level ${level} (original yard)`;
  const below = [...tribe.saved, ...tribe.originals].filter((one) => one < level).sort((a, b) => b - a)[0];
  if (below === undefined) return `Level ${level}`;
  // An original yard may stand at a level no camp has (Kozu 29), so name it, not its level.
  return tribe.saved.includes(below) ? `Level ${level} (uses ${below})` : `Level ${level} (original yard)`;
};

/** The editor's modes: Map Room 2 tribe camps, the Inferno's designed yards, the Frozen Wasteland's 43 yards. */
export type EditorMode = "tribe" | "inferno" | "wasteland";

/** How a saved designed yard reads in the picker: "Gauntlet yard 3 · spiral". */
export const designedLabel = (name: string, n: number, label: string): string =>
  label ? `${name} ${n} · ${label}` : `${name} ${n}`;

export interface TribePickerOptions {
  status: TribeEditorStatus;
  /** The tribe and level shown first. */
  initial?: { tribe: TribeId; level: number };
  /** Opens the yard; a rejection's message is shown in the picker. */
  onOpen: (tribe: TribeId, level: number) => Promise<void>;
  onClose?: () => void;
  /** The Inferno mode's status; without it the picker has the Map Room 2 mode only. */
  inferno?: InfernoEditorStatus | null;
  /** The mode shown first. */
  initialMode?: EditorMode;
  /** The Inferno start shown first (`descent:1`, `gauntlet:3`, …). */
  initialInferno?: string;
  /** Opens an Inferno yard from a start key; a rejection's message is shown in the picker. */
  onOpenInferno?: (from: string) => Promise<void>;
  /** The Wasteland mode's status; without it the picker has no Wasteland mode. */
  wasteland?: WastelandEditorStatus | null;
  /** The Wasteland yard shown first (1-43). */
  initialWasteland?: number;
  /** Opens Wasteland yard `n`; a rejection's message is shown in the picker. */
  onOpenWasteland?: (n: number) => Promise<void>;
}

export class TribePicker {
  readonly panel: Panel;
  readonly tribeSelect: HTMLSelectElement;
  readonly levelSelect: HTMLSelectElement;
  readonly openButton: HTMLButtonElement;
  /** The Inferno mode's start list (null without the Inferno mode). */
  readonly infernoSelect: HTMLSelectElement | null = null;
  /** The Wasteland mode's yard list (null without the Wasteland mode). */
  readonly wastelandSelect: HTMLSelectElement | null = null;
  readonly modeButtons: Partial<Record<EditorMode, HTMLButtonElement>> | null = null;
  private mode: EditorMode = "tribe";
  private readonly message: HTMLElement;
  private readonly status: TribeEditorStatus;
  private readonly tribeSection: HTMLElement;
  private readonly infernoSection: HTMLElement | null = null;
  private readonly wastelandSection: HTMLElement | null = null;

  constructor(private readonly options: TribePickerOptions) {
    this.status = options.status;
    this.panel = new Panel({
      title: "Yard editor",
      className: "tribe-editor tribe-picker",
      closeOnEscape: true,
      ...(options.onClose && { onClose: options.onClose }),
    });

    const intro = el(
      "p",
      "tribe-editor__note",
      "Map Room 2 wild monster camps. Pick a tribe and a camp level; its yard opens here to edit. Local game only.",
    );

    this.tribeSelect = el("select", "tribe-editor__select");
    this.tribeSelect.setAttribute("aria-label", "Tribe");
    for (const tribe of this.status.tribes) {
      const option = el("option", undefined, tribe.name);
      option.value = tribe.id;
      this.tribeSelect.append(option);
    }
    this.levelSelect = el("select", "tribe-editor__select");
    this.levelSelect.setAttribute("aria-label", "Camp level");
    this.tribeSelect.addEventListener("change", () => this.fillLevels());

    if (options.initial) this.tribeSelect.value = options.initial.tribe;
    this.fillLevels();
    if (options.initial) this.levelSelect.value = String(options.initial.level);

    const tribeRow = el("label", "tribe-editor__row");
    tribeRow.append(el("span", undefined, "Tribe"), this.tribeSelect);
    const levelRow = el("label", "tribe-editor__row");
    levelRow.append(el("span", undefined, "Level"), this.levelSelect);

    this.message = el("p", "tribe-editor__message");
    this.message.setAttribute("role", "status");
    this.openButton = button("Open yard", () => void this.open(), "btn btn--primary");

    this.tribeSection = el("div", "tribe-editor__section");
    this.tribeSection.append(intro, tribeRow, levelRow);

    const inferno = options.inferno && options.onOpenInferno ? options.inferno : null;
    const wasteland = options.wasteland && options.onOpenWasteland ? options.wasteland : null;
    if (!inferno && !wasteland) {
      this.panel.setContent(this.tribeSection, this.openButton, this.message);
      return;
    }

    // The other modes: tabs over the pickers.
    const tabs = el("div", "tribe-editor__modes");
    tabs.setAttribute("role", "group");
    tabs.setAttribute("aria-label", "Editor mode");
    const modeButtons: Partial<Record<EditorMode, HTMLButtonElement>> = {
      tribe: button("MR2 tribes", () => this.setMode("tribe"), "btn tribe-editor__mode"),
    };
    tabs.append(modeButtons.tribe!);
    const sections: HTMLElement[] = [this.tribeSection];

    if (inferno) {
      modeButtons.inferno = button("Inferno yards", () => this.setMode("inferno"), "btn tribe-editor__mode tribe-editor__mode--inferno");
      tabs.append(modeButtons.inferno);
      this.infernoSelect = el("select", "tribe-editor__select");
      this.infernoSelect.setAttribute("aria-label", "Start from");
      this.fillInferno(inferno);
      if (options.initialInferno) this.infernoSelect.value = options.initialInferno;
      const startRow = el("label", "tribe-editor__row tribe-editor__row--stack");
      startRow.append(el("span", undefined, "Yard"), this.infernoSelect);
      this.infernoSection = el("div", "tribe-editor__section");
      this.infernoSection.append(
        el("p", "tribe-editor__note", "Design Gauntlet and Moloch tier yards. Start blank, from a Descent or Moloch yard, or open a saved one."),
        startRow,
      );
      sections.push(this.infernoSection);
    }

    if (wasteland) {
      modeButtons.wasteland = button("Wasteland", () => this.setMode("wasteland"), "btn tribe-editor__mode tribe-editor__mode--wasteland");
      tabs.append(modeButtons.wasteland);
      this.wastelandSelect = el("select", "tribe-editor__select");
      this.wastelandSelect.setAttribute("aria-label", "Wasteland yard");
      this.fillWasteland(wasteland);
      if (options.initialWasteland) this.wastelandSelect.value = String(options.initialWasteland);
      const yardRow = el("label", "tribe-editor__row tribe-editor__row--stack");
      yardRow.append(el("span", undefined, "Yard"), this.wastelandSelect);
      this.wastelandSection = el("div", "tribe-editor__section");
      this.wastelandSection.append(
        el("p", "tribe-editor__note", "The Frozen Wasteland's 43 Frostmaw yards, made from live yards. Pick one to tune it."),
        yardRow,
      );
      sections.push(this.wastelandSection);
    }

    this.modeButtons = modeButtons;
    this.panel.setContent(tabs, ...sections, this.openButton, this.message);
    this.setMode(options.initialMode ?? "tribe");
  }

  /** Shows one mode's picker. */
  setMode(mode: EditorMode): void {
    this.mode = mode;
    this.tribeSection.hidden = mode !== "tribe";
    if (this.infernoSection) this.infernoSection.hidden = mode !== "inferno";
    if (this.wastelandSection) this.wastelandSection.hidden = mode !== "wasteland";
    for (const [one, node] of Object.entries(this.modeButtons ?? {})) {
      node.setAttribute("aria-pressed", String(one === mode));
      node.classList.toggle("is-active", one === mode);
    }
    this.message.textContent = "";
  }

  private fillInferno(status: InfernoEditorStatus): void {
    const select = this.infernoSelect!;
    const group = (label: string, options: { value: string; text: string }[]): HTMLOptGroupElement => {
      const node = el("optgroup");
      node.label = label;
      if (options.length === 0) {
        const none = el("option", undefined, "None saved yet");
        none.disabled = true;
        node.append(none);
      }
      for (const one of options) {
        const option = el("option", undefined, one.text);
        option.value = one.value;
        node.append(option);
      }
      return node;
    };
    const starts = status.sources.map((one) => ({ value: one.key, text: one.label }));
    for (const slot of status.slots) {
      select.append(
        group(
          `Saved ${slot.name}s`,
          slot.saved.map((one) => ({ value: `${slot.id}:${one.n}`, text: designedLabel(slot.name, one.n, one.label) })),
        ),
      );
    }
    select.append(
      group("New: blank", starts.filter((one) => one.value === "blank")),
      group("New from a Descent yard", starts.filter((one) => one.value.startsWith("descent:"))),
      group("New from a Moloch yard", starts.filter((one) => one.value.startsWith("moloch:"))),
    );
    // A saved yard first when there is one, else the blank yard.
    const firstSaved = status.slots.flatMap((slot) => slot.saved.map((one) => `${slot.id}:${one.n}`))[0];
    select.value = firstSaved ?? "blank";
  }

  /** The 43 yards, by ring. */
  private fillWasteland(status: WastelandEditorStatus): void {
    const select = this.wastelandSelect!;
    const RINGS = ["Ring 1: outer leaves", "Ring 2: outer junctions", "Ring 3: inner leaves", "Ring 4: inner junctions", "The Ice Throne"];
    RINGS.forEach((ringName, ring) => {
      const node = el("optgroup");
      node.label = `${ringName} (toughness ${status.yards.find((one) => one.ring === ring)?.toughness ?? "?"})`;
      for (const one of status.yards.filter((yard) => yard.ring === ring)) {
        const label = one.label && one.label !== one.name ? ` · ${one.label}` : "";
        const option = el("option", undefined, `${one.n}. ${one.name}${label}${one.saved ? "" : " (not saved)"}`);
        option.value = String(one.n);
        node.append(option);
      }
      select.append(node);
    });
    select.value = "1";
  }

  mount(container: HTMLElement): this {
    this.panel.mount(container);
    this.tribeSelect.focus();
    return this;
  }

  close(): void {
    this.panel.close();
  }

  private tribe(): EditorTribe | undefined {
    return this.status.tribes.find((one) => one.id === this.tribeSelect.value);
  }

  private fillLevels(): void {
    const tribe = this.tribe();
    this.levelSelect.replaceChildren();
    for (const level of tribe?.levels ?? []) {
      const option = el("option", undefined, tribe ? levelLabel(tribe, level) : String(level));
      option.value = String(level);
      this.levelSelect.append(option);
    }
  }

  private async open(): Promise<void> {
    if (this.mode === "inferno") {
      await this.openInferno();
      return;
    }
    if (this.mode === "wasteland") {
      await this.openWasteland();
      return;
    }
    const tribe = this.tribeSelect.value as TribeId;
    const level = Number(this.levelSelect.value);
    if (!tribe || !Number.isFinite(level)) return;
    this.openButton.disabled = true;
    this.message.textContent = "Opening…";
    try {
      await this.options.onOpen(tribe, level);
    } catch (caught) {
      this.message.textContent = caught instanceof Error ? caught.message : "Could not open that yard.";
      this.openButton.disabled = false;
    }
  }

  private async openWasteland(): Promise<void> {
    const n = Number(this.wastelandSelect?.value);
    if (!Number.isInteger(n) || !this.options.onOpenWasteland) return;
    this.openButton.disabled = true;
    this.message.textContent = "Opening…";
    try {
      await this.options.onOpenWasteland(n);
    } catch (caught) {
      this.message.textContent = caught instanceof Error ? caught.message : "Could not open that yard.";
      this.openButton.disabled = false;
    }
  }

  private async openInferno(): Promise<void> {
    const from = this.infernoSelect?.value;
    if (!from || !this.options.onOpenInferno) return;
    this.openButton.disabled = true;
    this.message.textContent = "Opening…";
    try {
      await this.options.onOpenInferno(from);
    } catch (caught) {
      this.message.textContent = caught instanceof Error ? caught.message : "Could not open that yard.";
      this.openButton.disabled = false;
    }
  }
}

export interface TribeEditBarOptions {
  edit: TribeEdit;
  /** The sim changed outside a yard route: the scene re-reads the yard. */
  onChanged: () => void;
  /** "Save as …"; resolves with the line to show. */
  onSave: () => Promise<string>;
  /** "Reset attacked camps" (local database); resolves with the line to show. */
  onReset: () => Promise<string>;
  /** Back to the picker. */
  onPick: () => void;
  /** Back to the player's own yard. */
  onExit: () => void;
  /** Opens the flat 2D plan (the Yard Planner's Blueprint view). */
  onPlan2d?: () => void;
}

/** The editor bars' "2D plan" button: the Yard Planner on its flat Blueprint view. */
export const plan2dButton = (onPlan2d: () => void): HTMLButtonElement => {
  const node = button("2D plan", onPlan2d, "btn tribe-editor__plan2d");
  node.title = "Move, store and remove buildings on a flat plan, then Apply. Its view button goes back to the yard.";
  return node;
};

export class TribeEditBar {
  readonly panel: Panel;
  readonly saveButton: HTMLButtonElement;
  readonly resetButton: HTMLButtonElement;
  private resetArmed = false;
  private readonly message: HTMLElement;
  private readonly selection: HTMLElement;
  private readonly housing: HTMLDetailsElement;
  private selected: number | null = null;

  constructor(private readonly options: TribeEditBarOptions) {
    const { edit } = options;
    this.panel = new Panel({
      title: `${edit.name} level ${edit.level}`,
      className: "tribe-editor tribe-edit-bar",
      closable: false,
    });

    const mode = el("p", "tribe-editor__mode-chip", "Mode: Map Room 2 tribe");
    const source = el(
      "p",
      "tribe-editor__note",
      edit.from === edit.level
        ? `Editing the ${edit.saved ? "saved" : "original"} yard of this level.`
        : `This level has no yard of its own yet: starting from level ${edit.from}'s.`,
    );
    const hint = el(
      "p",
      "tribe-editor__note",
      "Build and upgrade free and instant, no limits. Move buildings with Layout or 2D plan, then Apply.",
    );

    this.saveButton = button(`Save as ${edit.name} level ${edit.level}`, () => void this.save(), "btn btn--primary");
    this.resetButton = button(TribeEditBar.RESET_LABEL, () => void this.reset());
    this.resetButton.title =
      "Camps of this level that were already opened or attacked keep their old yard. " +
      "This drops them from the local database so they use the saved yard.";
    this.message = el("p", "tribe-editor__message");
    this.message.setAttribute("role", "status");

    this.selection = el("div", "tribe-editor__selection");
    this.housing = el("details", "tribe-editor__housing");

    const ways = el("div", "tribe-editor__ways");
    ways.append(button("Other tribe/level", () => options.onPick()), button("Exit to my yard", () => options.onExit()));
    const plan = options.onPlan2d ? [plan2dButton(options.onPlan2d)] : [];

    this.panel.setContent(mode, source, hint, ...plan, this.saveButton, this.resetButton, this.message, this.selection, this.housing, ways);
    this.renderSelection();
    this.renderHousing();
  }

  mount(container: HTMLElement): this {
    this.panel.mount(container);
    return this;
  }

  close(): void {
    this.panel.close();
  }

  /** The yard screen selected a building (or none). */
  select(id: number | null): void {
    this.selected = id;
    this.renderSelection();
  }

  /** Re-reads the selected building after the yard changed. */
  refresh(): void {
    if (this.selected !== null && !this.options.edit.sim.building(this.selected)) this.selected = null;
    this.renderSelection();
  }

  private async save(): Promise<void> {
    this.saveButton.disabled = true;
    this.message.textContent = "Saving…";
    try {
      this.message.textContent = await this.options.onSave();
    } catch (caught) {
      this.message.textContent = `Not saved: ${caught instanceof Error ? caught.message : "something went wrong."}`;
    } finally {
      this.saveButton.disabled = false;
    }
  }

  static readonly RESET_LABEL = "Reset attacked camps";

  /** The first click asks again; the second drops the stored camps. */
  private async reset(): Promise<void> {
    if (!this.resetArmed) {
      this.resetArmed = true;
      this.resetButton.textContent = "Click again to reset";
      this.message.textContent = `Drops already attacked ${this.options.edit.name} level ${this.options.edit.level} camps from the local database.`;
      return;
    }
    this.resetArmed = false;
    this.resetButton.disabled = true;
    this.resetButton.textContent = TribeEditBar.RESET_LABEL;
    this.message.textContent = "Resetting…";
    try {
      this.message.textContent = await this.options.onReset();
    } catch (caught) {
      this.message.textContent = `Not reset: ${caught instanceof Error ? caught.message : "something went wrong."}`;
    } finally {
      this.resetButton.disabled = false;
    }
  }

  private changed(): void {
    this.options.onChanged();
    this.renderSelection();
  }

  private renderSelection(): void {
    const { sim } = this.options.edit;
    const building = this.selected === null ? null : sim.building(this.selected);
    if (!building) {
      this.selection.replaceChildren(el("p", "tribe-editor__note", "Select a building to set its level."));
      return;
    }
    const id = building.id;
    const level = building.l === undefined ? 1 : Number(building.l);
    const top = Math.max(1, maxLevel(building.t));

    const heading = el("h3", "tribe-editor__heading", `${nameOf(building.t) || `Type ${building.t}`} (#${id})`);
    const levelInput = el("input", "tribe-editor__number");
    levelInput.type = "number";
    levelInput.min = "1";
    levelInput.max = String(top);
    levelInput.value = String(level);
    levelInput.setAttribute("aria-label", "Level");
    const setLevel = (next: number): void => {
      sim.setLevel(id, next);
      this.changed();
    };
    levelInput.addEventListener("change", () => setLevel(Number(levelInput.value)));

    const levelRow = el("div", "tribe-editor__row");
    const minus = button("−", () => setLevel(level - 1), "btn btn--icon");
    minus.setAttribute("aria-label", "Level down");
    minus.disabled = level <= 1;
    const plus = button("+", () => setLevel(level + 1), "btn btn--icon");
    plus.setAttribute("aria-label", "Level up");
    plus.disabled = level >= top;
    levelRow.append(el("span", undefined, `Level (1–${top})`), minus, levelInput, plus);

    const remove = button(
      "Delete",
      () => {
        sim.remove(id);
        this.selected = null;
        this.changed();
      },
      "btn btn--danger",
    );

    const nodes: Node[] = [heading, levelRow];
    if (building.t === BUNKER_TYPE) nodes.push(this.garrisonEditor(id));
    nodes.push(remove);
    this.selection.replaceChildren(...nodes);
  }

  private garrisonEditor(id: number): HTMLElement {
    const { sim } = this.options.edit;
    const garrison = sim.garrison(id);
    const box = el("div", "tribe-editor__monsters");
    box.append(el("h4", "tribe-editor__subheading", "Defenders in this bunker"));
    for (const monster of BUNKERABLE_MONSTERS) {
      box.append(
        this.countRow(monster, garrison[monster] ?? 0, (count) => {
          sim.setGarrison(id, monster, count);
          this.changed();
        }),
      );
    }
    return box;
  }

  private renderHousing(): void {
    const { sim } = this.options.edit;
    const housed = sim.housing();
    const summary = el("summary", undefined, "Housed monsters");
    const rows = BUNKERABLE_MONSTERS.map((monster) =>
      this.countRow(monster, housed[monster] ?? 0, (count) => {
        sim.setHousing(monster, count);
        this.options.onChanged();
      }),
    );
    this.housing.replaceChildren(summary, ...rows);
  }

  private countRow(monster: string, count: number, onSet: (count: number) => void): HTMLElement {
    const row = el("label", "tribe-editor__row tribe-editor__count");
    const input = el("input", "tribe-editor__number");
    input.type = "number";
    input.min = "0";
    input.value = String(count);
    input.addEventListener("change", () => onSet(Math.max(0, Number(input.value) || 0)));
    row.append(el("span", undefined, MONSTER_NAMES[monster] ?? monster), input);
    return row;
  }
}
