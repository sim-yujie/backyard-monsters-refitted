import type { DesignedSlot, InfernoEditorStatus } from "@/api/tribeEditor";
import { MONSTER_PROPS } from "@/game/combat/rules/combatStatsData";
import { MONSTER_NAMES } from "@/game/combat/rules/report";
import type { DesignedSlotRef, InfernoEdit } from "@/game/tribeEditor/tribeEditSession";
import { maxLevel, nameOf } from "@/game/yard/buildingCosts";
import { Panel } from "@/ui/Panel";
import { button, designedLabel, el, plan2dButton } from "./TribeEditorPanel";
import "@/ui/styles/tribe-editor.css";

/**
 * The tribe yard editor's Inferno mode bar (LOCAL game only; owner, 5 Dec
 * 2026): while an Inferno yard is open, which mode and which save slot it is,
 * "Save as Gauntlet yard N" / "Save as Moloch tier yard N" with a label (a
 * number already saved asks again before it is overwritten), the selected
 * building's level (1 to the Inferno table's top) and Delete, the Compound's
 * defenders (IC1-IC8, count and academy level), and the ways out.
 */

/** The Inferno's own monsters, the ones a Compound houses. */
export const INFERNO_DEFENDERS: readonly string[] = ["IC1", "IC2", "IC3", "IC4", "IC5", "IC6", "IC7", "IC8"];

/** A monster's top academy level, read off its stats table (6 for every Inferno monster today). */
export const topAcademyLevel = (monster: string): number => Math.max(1, MONSTER_PROPS[monster]?.props.health?.length ?? 1);

/** What the mode line says for a save kind. */
const MODE_TEXT: Record<DesignedSlot, string> = {
  gauntlet: "Mode: Inferno · Gauntlet",
  molochTier: "Mode: Inferno · Moloch tier",
};

export interface InfernoSaveRequest {
  slot: DesignedSlot;
  n: number;
  label: string;
  overwrite: boolean;
}

export interface InfernoEditBarOptions {
  edit: InfernoEdit;
  /** The sim changed outside a yard route: the scene re-reads the yard. */
  onChanged: () => void;
  /** Saves; resolves with the new status and the line to show. */
  onSave: (request: InfernoSaveRequest) => Promise<{ status: InfernoEditorStatus; message: string }>;
  /** Back to the picker. */
  onPick: () => void;
  /** Back to the player's own yard. */
  onExit: () => void;
  /** Opens the flat 2D plan (the Yard Planner's Blueprint view). */
  onPlan2d?: () => void;
}

export class InfernoEditBar {
  readonly panel: Panel;
  readonly slotSelect: HTMLSelectElement;
  readonly numberInput: HTMLInputElement;
  readonly labelInput: HTMLInputElement;
  readonly saveButton: HTMLButtonElement;
  private readonly modeLine: HTMLElement;
  private readonly openLine: HTMLElement;
  private readonly slotNote: HTMLElement;
  private readonly message: HTMLElement;
  private readonly selection: HTMLElement;
  private readonly defenders: HTMLDetailsElement;
  private selected: number | null = null;
  /** The slot a first click on an already-saved number armed for overwrite. */
  private armed: string | null = null;

  constructor(private readonly options: InfernoEditBarOptions) {
    const { edit } = options;
    this.panel = new Panel({
      title: "Inferno yard editor",
      className: "tribe-editor tribe-edit-bar tribe-edit-bar--inferno",
      closable: false,
    });

    this.modeLine = el("p", "tribe-editor__mode-chip tribe-editor__mode-chip--inferno");
    this.openLine = el("p", "tribe-editor__open");

    // Save as: kind, number, label.
    this.slotSelect = el("select", "tribe-editor__select");
    this.slotSelect.setAttribute("aria-label", "Save as");
    for (const slot of edit.status.slots) {
      const option = el("option", undefined, slot.name);
      option.value = slot.id;
      this.slotSelect.append(option);
    }
    this.numberInput = el("input", "tribe-editor__number");
    this.numberInput.type = "number";
    this.numberInput.min = "1";
    this.numberInput.setAttribute("aria-label", "Yard number");
    this.labelInput = el("input", "tribe-editor__text");
    this.labelInput.type = "text";
    this.labelInput.maxLength = 40;
    this.labelInput.placeholder = "Short label";
    this.labelInput.setAttribute("aria-label", "Label");

    const start = edit.slot ?? { slot: "gauntlet" as DesignedSlot, n: this.firstFree("gauntlet"), label: "" };
    this.slotSelect.value = start.slot;
    this.numberInput.value = String(start.n);
    this.labelInput.value = start.label;

    const slotRow = el("div", "tribe-editor__row");
    slotRow.append(el("span", undefined, "Save as"), this.slotSelect, this.numberInput);
    const labelRow = el("label", "tribe-editor__row");
    labelRow.append(el("span", undefined, "Label"), this.labelInput);
    this.slotNote = el("p", "tribe-editor__note");

    this.saveButton = button("", () => void this.save(), "btn btn--primary");
    this.message = el("p", "tribe-editor__message");
    this.message.setAttribute("role", "status");

    for (const input of [this.slotSelect, this.numberInput]) {
      input.addEventListener("change", () => this.renderSlot());
      input.addEventListener("input", () => this.renderSlot());
    }

    const hint = el(
      "p",
      "tribe-editor__note",
      "Build and upgrade free and instant, no limits. Move buildings with Layout or 2D plan, then Apply.",
    );
    this.selection = el("div", "tribe-editor__selection");
    this.defenders = el("details", "tribe-editor__housing");
    this.defenders.open = true;

    const ways = el("div", "tribe-editor__ways");
    ways.append(button("Other yard", () => options.onPick()), button("Exit to my yard", () => options.onExit()));

    this.panel.setContent(
      this.modeLine,
      this.openLine,
      slotRow,
      labelRow,
      this.slotNote,
      this.saveButton,
      this.message,
      hint,
      ...(options.onPlan2d ? [plan2dButton(options.onPlan2d)] : []),
      this.selection,
      this.defenders,
      ways,
    );
    this.renderSlot();
    this.renderSelection();
    this.renderDefenders();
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

  /* ── Save slot ───────────────────────────────────────────────────────── */

  private slotStatus(slot: DesignedSlot) {
    return this.options.edit.status.slots.find((one) => one.id === slot);
  }

  private firstFree(slot: DesignedSlot): number {
    const status = this.slotStatus(slot);
    const taken = new Set(status?.saved.map((one) => one.n) ?? []);
    for (let n = 1; n <= (status?.max ?? 1); n++) if (!taken.has(n)) return n;
    return 1;
  }

  /** The kind and number the save would write, or null for a number out of range. */
  target(): { slot: DesignedSlot; n: number; name: string; max: number } | null {
    const slot = this.slotSelect.value as DesignedSlot;
    const status = this.slotStatus(slot);
    const n = Number(this.numberInput.value);
    if (!status || !Number.isInteger(n) || n < 1 || n > status.max) return null;
    return { slot, n, name: status.name, max: status.max };
  }

  /** The saved yard at that kind and number, if any. */
  private savedAt(slot: DesignedSlot, n: number) {
    return this.slotStatus(slot)?.saved.find((one) => one.n === n);
  }

  private renderSlot(): void {
    const { edit } = this.options;
    const slot = this.slotSelect.value as DesignedSlot;
    const status = this.slotStatus(slot);
    this.numberInput.max = String(status?.max ?? 1);
    this.modeLine.textContent = MODE_TEXT[slot] ?? "Mode: Inferno";
    this.openLine.textContent = edit.slot
      ? `Open: ${designedLabel(this.slotStatus(edit.slot.slot)?.name ?? "", edit.slot.n, edit.slot.label)}`
      : `Open: new yard from ${edit.name} (not saved yet)`;
    this.armed = null;
    const target = this.target();
    this.saveButton.classList.remove("btn--danger");
    this.saveButton.classList.add("btn--primary");
    if (!target) {
      this.saveButton.textContent = "Save";
      this.saveButton.disabled = true;
      this.slotNote.textContent = `Pick a number from 1 to ${status?.max ?? 1}.`;
      return;
    }
    this.saveButton.disabled = false;
    this.saveButton.textContent = `Save as ${target.name} ${target.n}`;
    const saved = this.savedAt(target.slot, target.n);
    this.slotNote.textContent = saved
      ? `${target.name} ${target.n} is saved${saved.label ? ` (${saved.label})` : ""}: saving replaces it.`
      : `${target.name} ${target.n} is empty.`;
  }

  private async save(): Promise<void> {
    const target = this.target();
    if (!target) return;
    const key = `${target.slot}:${target.n}`;
    const exists = this.savedAt(target.slot, target.n) !== undefined;
    if (exists && this.armed !== key) {
      this.armed = key;
      this.saveButton.textContent = "Click again to overwrite";
      this.saveButton.classList.replace("btn--primary", "btn--danger");
      return;
    }
    this.saveButton.disabled = true;
    this.message.textContent = "Saving…";
    const label = this.labelInput.value.trim();
    try {
      const answer = await this.options.onSave({ slot: target.slot, n: target.n, label, overwrite: exists });
      this.options.edit.status = answer.status;
      this.options.edit.slot = { slot: target.slot, n: target.n, label } satisfies DesignedSlotRef;
      this.renderSlot();
      this.message.textContent = answer.message;
    } catch (caught) {
      this.renderSlot();
      this.message.textContent = `Not saved: ${caught instanceof Error ? caught.message : "something went wrong."}`;
    }
  }

  /* ── Selection and defenders ─────────────────────────────────────────── */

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
    const top = Math.max(1, maxLevel(building.t, sim.kind));

    const heading = el("h3", "tribe-editor__heading", `${nameOf(building.t, sim.kind) || `Type ${building.t}`} (#${id})`);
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
    this.selection.replaceChildren(heading, levelRow, remove);
  }

  /** The Compound's defenders: how many of each Inferno monster, and at which academy level. */
  private renderDefenders(): void {
    const { sim } = this.options.edit;
    const housed = sim.housing();
    const summary = el("summary", undefined, "Compound defenders");
    const head = el("div", "tribe-editor__row tribe-editor__count tribe-editor__count--head");
    head.append(el("span", undefined, "Monster"), el("span", "tribe-editor__col", "Count"), el("span", "tribe-editor__col", "Level"));
    const rows = INFERNO_DEFENDERS.map((monster) => {
      const row = el("div", "tribe-editor__row tribe-editor__count");
      const count = el("input", "tribe-editor__number");
      count.type = "number";
      count.min = "0";
      count.value = String(housed[monster] ?? 0);
      count.setAttribute("aria-label", `${MONSTER_NAMES[monster] ?? monster} count`);
      count.addEventListener("change", () => {
        sim.setHousing(monster, Math.max(0, Number(count.value) || 0));
        this.options.onChanged();
      });
      const top = topAcademyLevel(monster);
      const level = el("input", "tribe-editor__number");
      level.type = "number";
      level.min = "1";
      level.max = String(top);
      level.value = String(Math.min(top, sim.academyLevel(monster)));
      level.setAttribute("aria-label", `${MONSTER_NAMES[monster] ?? monster} level`);
      level.addEventListener("change", () => {
        level.value = String(sim.setAcademyLevel(monster, Math.min(top, Number(level.value) || 1)));
        this.options.onChanged();
      });
      row.append(el("span", undefined, MONSTER_NAMES[monster] ?? monster), count, level);
      return row;
    });
    this.defenders.replaceChildren(summary, head, ...rows);
  }
}
