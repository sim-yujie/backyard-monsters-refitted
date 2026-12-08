import type { WastelandEditorStatus } from "@/api/tribeEditor";
import { FROSTMAW_NAMES } from "@/game/combat/rules/frostmaw";
import type { WastelandEdit } from "@/game/tribeEditor/tribeEditSession";
import { Panel } from "@/ui/Panel";
import { button, el, plan2dButton } from "./TribeEditorPanel";
import "@/ui/styles/tribe-editor.css";

/**
 * The tribe yard editor's Wasteland mode bar (LOCAL game only; owner, 8 Dec
 * 2026: live yards copied, converted, "loads into tribe editor for owner
 * tweaks"): which of the 43 Frozen Wasteland yards is open, its ring and
 * toughness, "Save Wasteland yard N" with a label, the selected building's
 * level (Frostmaw's towers 1-5) and Delete, how the build menu's defences
 * become Frostmaw's, and the ways out.
 */

/** What the build menu's defences become here (the sim's `FROSTIFY`). */
export const BUILD_HINT =
  "Build menu: Cannon or Laser = Snowball Mortar, Sniper or Railgun = Icicle Lance, Tesla = Frost Spire, " +
  "Aerial Defense = Aurora Beacon, Bunker = Hush Totem, Block = Rime Wall, trap = Ice Spike Trap.";

/** The levels a ring's towers were converted at (`frostConvert.ts` `frostBand`). */
export const ringBand = (toughness: number): string => (toughness >= 5 ? "5" : `${toughness}-${toughness + 1}`);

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
}

export class WastelandEditBar {
  readonly panel: Panel;
  readonly labelInput: HTMLInputElement;
  readonly saveButton: HTMLButtonElement;
  private readonly openLine: HTMLElement;
  private readonly message: HTMLElement;
  private readonly selection: HTMLElement;
  private readonly counts: HTMLElement;
  private selected: number | null = null;

  constructor(private readonly options: WastelandEditBarOptions) {
    const { edit } = options;
    this.panel = new Panel({
      title: "Wasteland yard editor",
      className: "tribe-editor tribe-edit-bar tribe-edit-bar--wasteland",
      closable: false,
    });

    const modeLine = el(
      "p",
      "tribe-editor__mode-chip tribe-editor__mode-chip--wasteland",
      `Mode: Frozen Wasteland · toughness ${edit.toughness}`,
    );
    this.openLine = el("p", "tribe-editor__open", `Open: ${edit.n}. ${edit.name}`);
    const band = el("p", "tribe-editor__note", `Towers here are level ${ringBand(edit.toughness)} (1-5).`);

    this.labelInput = el("input", "tribe-editor__text");
    this.labelInput.type = "text";
    this.labelInput.maxLength = 40;
    this.labelInput.placeholder = edit.name;
    this.labelInput.value = edit.label === edit.name ? "" : edit.label;
    this.labelInput.setAttribute("aria-label", "Label");
    const labelRow = el("label", "tribe-editor__row");
    labelRow.append(el("span", undefined, "Label"), this.labelInput);

    this.saveButton = button(`Save Wasteland yard ${edit.n}`, () => void this.save(), "btn btn--primary");
    this.message = el("p", "tribe-editor__message");
    this.message.setAttribute("role", "status");

    // Folded, so the bar stays short enough to show the selection and the ways out.
    const hint = el("details", "tribe-editor__housing");
    hint.append(el("summary", undefined, "What the build menu makes here"), el("p", "tribe-editor__note", BUILD_HINT));
    this.counts = el("p", "tribe-editor__note");
    this.selection = el("div", "tribe-editor__selection");

    const ways = el("div", "tribe-editor__ways");
    ways.append(button("Other yard", () => options.onPick()), button("Exit to my yard", () => options.onExit()));

    this.panel.setContent(
      modeLine,
      this.openLine,
      band,
      labelRow,
      this.saveButton,
      this.message,
      this.counts,
      hint,
      ...(options.onPlan2d ? [plan2dButton(options.onPlan2d)] : []),
      this.selection,
      ways,
    );
    this.renderSelection();
    this.renderCounts();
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
      this.saveButton.disabled = false;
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
      this.selection.replaceChildren(el("p", "tribe-editor__note", "Select a building to set its level."));
      return;
    }
    const id = building.id;
    const level = building.l === undefined ? 1 : Number(building.l);
    const top = Math.max(1, sim.topLevel(building.t));

    const heading = el("h3", "tribe-editor__heading", `${sim.nameOf(building.t) || `Type ${building.t}`} (#${id})`);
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
}
