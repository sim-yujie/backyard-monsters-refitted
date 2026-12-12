import type { WastelandEditorStatus, WastelandTowerLevel } from "@/api/tribeEditor";
import { FROSTMAW_NAMES } from "@/game/combat/rules/frostmaw";
import type { WastelandEdit } from "@/game/tribeEditor/tribeEditSession";
import { Panel } from "@/ui/Panel";
import { button, el } from "./TribeEditorPanel";
import "@/ui/styles/tribe-editor.css";

/**
 * The tribe yard editor's Wasteland mode bar (LOCAL game only; owner, 8 Dec
 * 2026: live yards copied, converted, "loads into tribe editor for owner
 * tweaks"): which of the 43 Frozen Wasteland yards is open, its ring and
 * toughness, the 3D / 2D view, the selected building's level and Delete,
 * "Save Wasteland yard N" with a label, and the ways out.
 *
 * Round 2 (owner, 9 Dec 2026: "allow me to add infinite number of walls,
 * defense buildings including the new ones we made, as well as toggle the
 * level and the 2d and 3d view"): the build menu has Frostmaw's seven
 * defences first and no limits (`buildCatalogue.ts`), the level is a row of
 * level buttons with "Set all N to level L", and the view a 3D | 2D switch.
 */

/** Where the build menu's Frostmaw defences are: one line, the menu itself shows them. */
export const BUILD_HINT = "Build › Defensive: this yard's frost defences first, then the normal ones. No limits.";

/** The frost towers a yard may hold, in words: its arm's two ("Frost Spire + Aurora Beacon"), "all 5" on the Ice Throne. */
export const frostTowerWords = (types: readonly number[]): string =>
  types.length === 0
    ? "walls + traps only"
    : types.length >= 5
      ? "all 5 frost towers"
      : types.map((type) => FROSTMAW_NAMES[type] ?? String(type)).join(" + ");

/**
 * The levels a ring's yards stand at (owner, 11 Dec 2026; the server's
 * `WASTELAND_LEVEL_GROUPS`, sent with the yard): frost towers at the
 * toughness, then each tower group's level and fortification, as "frost 1,
 * Cannon/Sniper 4, ..." on Drift and "frost 5, Cannon/Sniper 8+F4, ..." on
 * the Ice Throne.
 */
export const ringBand = (toughness: number, groups: readonly WastelandTowerLevel[] = []): string =>
  [`frost ${toughness}`, ...groups.map(({ name, level, fort }) => `${name} ${level}${fort > 0 ? `+F${fort}` : ""}`)].join(", ");

/** The most levels shown as one button each; a type with more gets − / + (none in a Wasteland yard today). */
const LEVEL_BUTTONS_MAX = 10;

/** The yard's two views: the isometric yard, or the Yard Planner's flat Blueprint. */
export type WastelandView = "3d" | "2d";

export interface WastelandEditBarOptions {
  edit: WastelandEdit;
  /** The sim changed outside a yard route: the scene re-reads the yard. */
  onChanged: () => void;
  /** Saves; resolves with the new status and the line to show. */
  onSave: (label: string) => Promise<{ status: WastelandEditorStatus; message: string }>;
  /** Back to the picker. */
  onPick: () => void;
  /** Back to the player's own yard. */
  onExit: () => void;
  /** Opens the flat 2D plan (the Yard Planner's Blueprint view). */
  onPlan2d?: () => void;
  /** On a pooled yard (Drift, Gate, Hollow): opens pool yard `pick` (0 first) of the same slot. */
  onPool?: (pick: number) => void;
}

export class WastelandEditBar {
  readonly panel: Panel;
  readonly labelInput: HTMLInputElement;
  readonly saveButton: HTMLButtonElement;
  private readonly openLine: HTMLElement;
  private readonly message: HTMLElement;
  private readonly selection: HTMLElement;
  private readonly counts: HTMLElement;
  /** The 3D | 2D switch. */
  readonly viewButtons: Readonly<Record<WastelandView, HTMLButtonElement>>;
  private selected: number | null = null;

  constructor(private readonly options: WastelandEditBarOptions) {
    const { edit } = options;
    this.panel = new Panel({
      title: "Wasteland yard editor",
      className: "tribe-editor tribe-edit-bar tribe-edit-bar--wasteland",
      closable: false,
    });

    // One line names the yard, its toughness and its towers' levels (the title and the ice-blue
    // frame say the mode), so the selected building's controls fit at 1280x720.
    this.openLine = el("p", "tribe-editor__open", `${edit.n}. ${edit.name}`);
    this.openLine.append(
      el("span", "tribe-editor__band", ` · ${frostTowerWords(edit.frostTowers)} · toughness ${edit.toughness} · levels ${ringBand(edit.toughness, edit.towerLevels)}`),
    );
    const ways = el("div", "tribe-editor__ways");
    ways.append(button("Other yard", () => options.onPick()), button("Exit to my yard", () => options.onExit()));
    // Drift, Gate and Hollow are dealt per player from a pool (owner, 11 Dec 2026): step through it, view only.
    const poolRow = el("div", "tribe-editor__row tribe-editor__pool");
    if (edit.pool) {
      const { pick, size, th } = edit.pool;
      const step = (by: number) => options.onPool?.((pick + by + size) % size);
      poolRow.append(
        button("‹", () => step(-1), "btn tribe-editor__pool-step"),
        el("span", undefined, `Pool yard ${pick + 1} of ${size} (live TH${th})`),
        button("›", () => step(1), "btn tribe-editor__pool-step"),
      );
    } else {
      poolRow.hidden = true;
    }

    // 3D | 2D (owner, 9 Dec 2026). The bar steps aside while the 2D plan is open; the
    // planner's own bar has 3D | Blueprint and Leave planner, which brings the bar back.
    this.viewButtons = { "3d": this.viewButton("3d"), "2d": this.viewButton("2d") };
    const views = el("div", "tribe-editor__modes tribe-editor__views");
    views.setAttribute("role", "group");
    views.setAttribute("aria-label", "View");
    views.append(this.viewButtons["3d"], this.viewButtons["2d"]);
    const viewRow = el("div", "tribe-editor__row");
    viewRow.append(el("span", undefined, "View"), views);
    this.setView("3d");

    this.labelInput = el("input", "tribe-editor__text");
    this.labelInput.type = "text";
    this.labelInput.maxLength = 40;
    this.labelInput.placeholder = edit.name;
    this.labelInput.value = edit.label === edit.name ? "" : edit.label;
    this.labelInput.setAttribute("aria-label", "Label");
    const labelRow = el("label", "tribe-editor__row");
    labelRow.append(el("span", undefined, "Label"), this.labelInput);

    this.saveButton = button(
      edit.viewOnly ? "View only: dealt per player" : `Save Wasteland yard ${edit.n}`,
      () => void this.save(),
      "btn btn--primary",
    );
    if (edit.viewOnly) this.saveButton.disabled = true;
    this.message = el("p", "tribe-editor__message");
    this.message.setAttribute("role", "status");

    this.counts = el("p", "tribe-editor__note tribe-editor__counts");
    this.selection = el("div", "tribe-editor__selection tribe-editor__selection--wasteland");

    // The ways out at the top, always in sight (Codex stand-in r1); the selected building
    // next, then Save: its level, Delete and Save stay on screen without scrolling at
    // 1280x720 (round 1 cut Delete off). The label, rarely changed, comes after.
    this.panel.setContent(
      this.openLine,
      ways,
      poolRow,
      viewRow,
      this.selection,
      this.saveButton,
      this.message,
      labelRow,
      this.counts,
      el("p", "tribe-editor__note", BUILD_HINT),
    );
    this.renderSelection();
    this.renderCounts();
  }

  /** Marks the view on screen (the scene calls it as the planner opens and closes). */
  setView(view: WastelandView): void {
    for (const [key, node] of Object.entries(this.viewButtons) as [WastelandView, HTMLButtonElement][]) {
      const on = key === view;
      node.setAttribute("aria-pressed", String(on));
      node.classList.toggle("is-active", on);
    }
  }

  private viewButton(view: WastelandView): HTMLButtonElement {
    const node = button(
      view === "3d" ? "3D yard" : "2D plan",
      () => {
        if (view === "2d") this.options.onPlan2d?.();
      },
      "btn tribe-editor__mode tribe-editor__mode--wasteland tribe-editor__view",
    );
    node.dataset["view"] = view;
    node.title =
      view === "3d"
        ? "The yard as players see it: place, select and set levels here."
        : "A flat plan: move, store and remove many buildings at once, then Apply. Leave planner comes back here.";
    if (view === "2d" && !this.options.onPlan2d) node.disabled = true;
    return node;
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

  /** Re-reads the selected building and the counts after the yard changed. */
  refresh(): void {
    if (this.selected !== null && !this.options.edit.sim.building(this.selected)) this.selected = null;
    this.renderSelection();
    this.renderCounts();
  }

  private async save(): Promise<void> {
    const { edit } = this.options;
    this.saveButton.disabled = true;
    this.message.textContent = "Saving…";
    const label = this.labelInput.value.trim();
    try {
      const answer = await this.options.onSave(label);
      edit.status = answer.status;
      edit.label = label || edit.name;
      this.message.textContent = answer.message;
    } catch (caught) {
      this.message.textContent = `Not saved: ${caught instanceof Error ? caught.message : "something went wrong."}`;
    } finally {
      this.saveButton.disabled = edit.viewOnly;
    }
  }

  /** How many of each Frostmaw defence the yard holds now. */
  private renderCounts(): void {
    const tally = new Map<number, number>();
    for (const building of Object.values(this.options.edit.sim.buildings())) {
      if (FROSTMAW_NAMES[building.t]) tally.set(building.t, (tally.get(building.t) ?? 0) + 1);
    }
    const parts = [...tally.entries()].sort((a, b) => a[0] - b[0]).map(([t, count]) => `${count} ${FROSTMAW_NAMES[t]}`);
    this.counts.textContent = parts.length > 0 ? parts.join(" · ") : "No Frostmaw defences yet.";
  }

  private changed(): void {
    this.options.onChanged();
    this.renderSelection();
    this.renderCounts();
  }

  private renderSelection(): void {
    const { sim } = this.options.edit;
    const building = this.selected === null ? null : sim.building(this.selected);
    if (!building) {
      this.selection.replaceChildren(el("p", "tribe-editor__note", "Click a building in the yard to set its level."));
      return;
    }
    const id = building.id;
    const type = building.t;
    const level = building.l === undefined ? 1 : Number(building.l);
    const top = Math.max(1, sim.topLevel(type));
    const name = sim.nameOf(type) || `Type ${type}`;

    const heading = el("h3", "tribe-editor__heading", `${name} (#${id})`);
    const setLevel = (next: number): void => {
      sim.setLevel(id, next);
      this.changed();
    };

    const levelRow = el("div", "tribe-editor__row tribe-editor__row--stack");
    levelRow.append(el("span", undefined, top === 1 ? "Level 1 (it has one level)" : `Level ${level} (1–${top})`));
    if (top > 1 && top <= LEVEL_BUTTONS_MAX) {
      const levels = el("div", "tribe-editor__modes tribe-editor__levels");
      levels.setAttribute("role", "group");
      levels.setAttribute("aria-label", "Level");
      for (let one = 1; one <= top; one++) {
        const chip = button(String(one), () => setLevel(one), "btn tribe-editor__mode tribe-editor__mode--wasteland tribe-editor__level");
        const on = one === level;
        chip.classList.toggle("is-active", on);
        chip.setAttribute("aria-pressed", String(on));
        chip.setAttribute("aria-label", `Level ${one}`);
        levels.append(chip);
      }
      levelRow.append(levels);
    } else if (top > LEVEL_BUTTONS_MAX) {
      const stepper = el("div", "tribe-editor__row");
      const levelInput = el("input", "tribe-editor__number");
      levelInput.type = "number";
      levelInput.min = "1";
      levelInput.max = String(top);
      levelInput.value = String(level);
      levelInput.setAttribute("aria-label", "Level");
      levelInput.addEventListener("change", () => setLevel(Number(levelInput.value)));
      const minus = button("−", () => setLevel(level - 1), "btn btn--icon");
      minus.setAttribute("aria-label", "Level down");
      minus.disabled = level <= 1;
      const plus = button("+", () => setLevel(level + 1), "btn btn--icon");
      plus.setAttribute("aria-label", "Level up");
      plus.disabled = level >= top;
      stepper.append(minus, levelInput, plus);
      levelRow.append(stepper);
    }

    const actions = el("div", "tribe-editor__ways");
    const same = Object.values(sim.buildings()).filter((one) => one.t === type);
    if (top > 1 && same.length > 1) {
      const all = button(
        `All ${same.length} ${name}s → ${level}`,
        () => {
          for (const one of same) sim.setLevel(one.id, level);
          this.changed();
        },
        "btn tribe-editor__all",
      );
      all.title = `Set every ${name} in this yard to level ${level}.`;
      all.disabled = same.every((one) => (one.l === undefined ? 1 : Number(one.l)) === level);
      actions.append(all);
    }
    actions.append(
      button(
        "Delete",
        () => {
          sim.remove(id);
          this.selected = null;
          this.changed();
        },
        "btn btn--danger",
      ),
    );
    this.selection.replaceChildren(heading, levelRow, actions);
  }
}
