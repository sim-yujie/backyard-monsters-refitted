import type { BaseLoadResponse } from "@/api/types";
import {
  ARENA_CHAMPIONS,
  ARENA_NAMES,
  DEFAULT_ARENA,
  MAX_UNLOCKS,
  arenaAbilities,
  arenaLevels,
  clampArena,
  hasCage,
  hasUnlocks,
  type ArenaFighter,
  type ArenaSetup,
} from "@/game/baiter/arena";
import { championPortrait, showPortrait } from "@/game/portraits";
import { SpikePicker } from "@/ui/attack/SpikePicker";

/**
 * LOCAL TEST GAME ONLY: the Monster Baiter's **Arena** tab (`?arena=1`,
 * owner 30 Nov 2026, `game/baiter/arena.ts`). Two champions side by side,
 * the one the player drops and the one in the cage: each a champion, a level
 * and, for the crystal champions, how many abilities are unlocked (0 to 3,
 * never a raw power number), with the abilities that brings named under it.
 * Then the Empty yard switch, on by default, and **Start fight**.
 *
 * The picks are kept for the page's session, so the same fight can be run
 * again and again without picking it again. Nothing here talks to the
 * server: the fight is a Baiter test on a copy of the yard.
 */

// The arena's look, loaded only by the local test game: a static import would
// put its rules in the live game's stylesheet even with this module dropped.
if (import.meta.env.DEV) void import("@/ui/styles/arena.css");

export interface ArenaViewOptions {
  /** The own yard as it stands now: whether it has a cage to defend from. */
  readonly save: () => BaseLoadResponse;
  /** Why no fight can start now (the Baiter is damaged or busy), or null. */
  readonly blocked: string | null;
  readonly onStart: (setup: ArenaSetup) => void;
}

/** The last picks, for the next Arena tab this session. */
let remembered: ArenaSetup | null = null;

/** For tests: forget earlier picks. */
export const resetArenaMemory = (): void => {
  remembered = null;
};

type Side = "attacker" | "defender";

/** One side's controls. */
interface SideControls {
  readonly chips: Map<number, HTMLButtonElement>;
  readonly levels: HTMLElement;
  readonly unlockRow: HTMLElement;
  readonly unlocks: HTMLElement;
  readonly noUnlocks: HTMLElement;
  readonly abilities: HTMLElement;
}

const SIDE_TEXT: Readonly<Record<Side, { title: string; hint: string }>> = {
  attacker: { title: "Attacker", hint: "Tap the yard to drop" },
  defender: { title: "Defender", hint: "Waits in your cage" },
};

export class ArenaView {
  readonly element: HTMLElement;

  private setup: ArenaSetup;
  private readonly options: ArenaViewOptions;
  private readonly sides = new Map<Side, SideControls>();
  private readonly empty: HTMLInputElement;
  private readonly start: HTMLButtonElement;
  private readonly gate: HTMLElement;
  private readonly cage: boolean;
  private readonly spikes: SpikePicker;

  constructor(options: ArenaViewOptions) {
    this.options = options;
    this.setup = clampArena(remembered ?? DEFAULT_ARENA);
    this.cage = hasCage(options.save());

    this.element = document.createElement("div");
    this.element.className = "baiter__view baiter__view--arena arena";

    const lead = document.createElement("p");
    lead.className = "baiter__note arena__note";
    lead.textContent = "Test game only. Pick two champions and watch them fight. Both are fully fed. Nothing is saved.";

    const sides = document.createElement("div");
    sides.className = "arena__sides";
    const versus = document.createElement("span");
    versus.className = "arena__vs";
    versus.setAttribute("aria-hidden", "true");
    versus.textContent = "VS";
    sides.append(this.side("attacker"), versus, this.side("defender"));

    // The Empty yard switch: on, only the cage and the Town Hall stand.
    this.empty = document.createElement("input");
    this.empty.type = "checkbox";
    this.empty.className = "arena__empty-box";
    this.empty.addEventListener("change", () => this.change({ ...this.setup, emptyYard: this.empty.checked }));
    const empty = document.createElement("label");
    empty.className = "arena__empty";
    const emptyText = document.createElement("span");
    emptyText.className = "arena__empty-text";
    const emptyName = document.createElement("strong");
    emptyName.textContent = "Empty yard";
    const emptyHint = document.createElement("span");
    emptyHint.className = "arena__empty-hint";
    emptyHint.textContent = "Only your cage and Town Hall stay. Turn off to include your whole yard.";
    emptyText.append(emptyName, emptyHint);
    empty.append(this.empty, emptyText);

    this.gate = document.createElement("p");
    this.gate.className = "baiter__gate arena__gate";
    this.gate.setAttribute("role", "status");
    this.start = document.createElement("button");
    this.start.type = "button";
    this.start.className = "btn btn--primary arena__start";
    this.start.textContent = "Start fight";
    this.start.addEventListener("click", () => {
      if (this.blockedText() !== null) return;
      this.options.onStart(this.setup);
    });
    const actions = document.createElement("div");
    actions.className = "baiter__actions arena__actions";
    actions.append(this.gate, this.start);

    const foot = document.createElement("div");
    foot.className = "arena__foot";
    foot.append(empty, actions);

    // Krampus's Ice Shards trials (owner, 2 Dec 2026): Today | A | B | C | D, also on a chip over the fight.
    this.spikes = new SpikePicker();
    this.spikes.element.classList.add("arena__spikes");

    this.element.append(lead, sides, this.spikes.element, foot);
    this.render();
  }

  /** The picks as they stand, for the tests. */
  get picks(): ArenaSetup {
    return this.setup;
  }

  /** Why Start fight is off, or null. */
  private blockedText(): string | null {
    if (this.options.blocked) return this.options.blocked;
    return this.cage ? null : "Your yard needs a Champion Cage for the defender to come out of.";
  }

  private change(setup: ArenaSetup): void {
    this.setup = clampArena(setup);
    this.render();
  }

  private changeFighter(side: Side, patch: Partial<ArenaFighter>): void {
    const fighter = { ...this.setup[side], ...patch };
    this.change({ ...this.setup, [side]: fighter });
  }

  private side(side: Side): HTMLElement {
    const text = SIDE_TEXT[side];
    const box = document.createElement("fieldset");
    box.className = `arena-side arena-side--${side}`;
    const legend = document.createElement("legend");
    legend.className = "arena-side__head";
    const title = document.createElement("strong");
    title.className = "arena-side__title";
    title.textContent = text.title;
    const hint = document.createElement("span");
    hint.className = "arena-side__hint";
    hint.textContent = text.hint;
    legend.append(title, hint);

    // The champions, as pictures with their names: one is picked.
    const chips = new Map<number, HTMLButtonElement>();
    const chipRow = document.createElement("div");
    chipRow.className = "arena-side__chips";
    chipRow.setAttribute("role", "radiogroup");
    chipRow.setAttribute("aria-label", `${text.title}: champion`);
    for (const t of ARENA_CHAMPIONS) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "arena-chip";
      chip.setAttribute("role", "radio");
      const name = ARENA_NAMES[t] ?? `G${t}`;
      const picture = document.createElement("span");
      picture.className = "arena-chip__picture";
      picture.setAttribute("aria-hidden", "true");
      const image = document.createElement("img");
      image.alt = "";
      image.decoding = "async";
      showPortrait(image, championPortrait(`G${t}`, 6, "icon"));
      image.addEventListener("error", () => {
        image.remove();
        picture.textContent = name.slice(0, 1);
      });
      picture.append(image);
      const label = document.createElement("span");
      label.className = "arena-chip__name";
      label.textContent = name;
      chip.append(picture, label);
      chip.addEventListener("click", () => this.changeFighter(side, { t }));
      chips.set(t, chip);
      chipRow.append(chip);
    }

    const levels = segments(`${text.title}: level`);
    const levelRow = row("Level", levels);
    const unlocks = segments(`${text.title}: crystal unlocks`);
    for (let count = 0; count <= MAX_UNLOCKS; count += 1) {
      const choice = segment(String(count));
      choice.title = count === 0 ? "No abilities unlocked" : `${count} of 3 abilities unlocked`;
      choice.addEventListener("click", () => this.changeFighter(side, { unlocks: count }));
      unlocks.append(choice);
    }
    const unlockRow = row("Unlocks", unlocks);
    const noUnlocks = document.createElement("p");
    noUnlocks.className = "arena-side__none";

    const abilities = document.createElement("p");
    abilities.className = "arena-side__abilities";
    abilities.setAttribute("aria-live", "polite");

    box.append(legend, chipRow, levelRow, unlockRow, noUnlocks, abilities);
    this.sides.set(side, { chips, levels, unlockRow, unlocks, noUnlocks, abilities });
    return box;
  }

  private render(): void {
    remembered = this.setup;
    for (const [side, controls] of this.sides) this.renderSide(side, controls);
    this.empty.checked = this.setup.emptyYard;
    const blocked = this.blockedText();
    this.start.disabled = blocked !== null;
    this.start.title = blocked ?? "";
    this.gate.hidden = blocked === null;
    this.gate.textContent = blocked ?? "";
  }

  private renderSide(side: Side, controls: SideControls): void {
    const fighter = this.setup[side];
    for (const [t, chip] of controls.chips) {
      const picked = t === fighter.t;
      chip.setAttribute("aria-checked", String(picked));
      chip.classList.toggle("arena-chip--picked", picked);
      chip.tabIndex = picked ? 0 : -1;
    }
    // The level buttons: 1 to 6, Krallen 1 to 5.
    const top = arenaLevels(fighter.t);
    if (controls.levels.childElementCount !== top) {
      controls.levels.replaceChildren();
      for (let level = 1; level <= top; level += 1) {
        const choice = segment(String(level));
        choice.addEventListener("click", () => this.changeFighter(side, { l: level }));
        controls.levels.append(choice);
      }
    }
    pickSegment(controls.levels, fighter.l - 1);
    const crystal = hasUnlocks(fighter.t);
    controls.unlockRow.hidden = !crystal;
    controls.noUnlocks.hidden = crystal;
    if (crystal) pickSegment(controls.unlocks, fighter.unlocks);
    else
      controls.noUnlocks.textContent =
        fighter.t === 6 ? "Abilities come with his level." : "Krallen has no special abilities.";
    const names = arenaAbilities(fighter);
    // Krallen's note says it all: no second "none" line under it.
    controls.abilities.hidden = !crystal && names.length === 0;
    controls.abilities.textContent = `Abilities: ${names.length > 0 ? names.join(" · ") : "none unlocked"}`;
    controls.abilities.classList.toggle("arena-side__abilities--none", names.length === 0);
  }
}

/** A row of segment buttons, one picked. */
const segments = (label: string): HTMLElement => {
  const element = document.createElement("div");
  element.className = "arena-seg";
  element.setAttribute("role", "radiogroup");
  element.setAttribute("aria-label", label);
  return element;
};

const segment = (label: string): HTMLButtonElement => {
  const element = document.createElement("button");
  element.type = "button";
  element.className = "arena-seg__choice";
  element.setAttribute("role", "radio");
  element.textContent = label;
  return element;
};

/** Marks the segment at `index` picked and the others not. */
const pickSegment = (group: HTMLElement, index: number): void => {
  Array.from(group.children).forEach((child, at) => {
    child.setAttribute("aria-checked", String(at === index));
    child.classList.toggle("arena-seg__choice--picked", at === index);
    (child as HTMLElement).tabIndex = at === index ? 0 : -1;
  });
};

/** A caption and its control on one line. */
const row = (caption: string, control: HTMLElement): HTMLElement => {
  const element = document.createElement("div");
  element.className = "arena-side__row";
  const label = document.createElement("span");
  label.className = "arena-side__caption";
  label.textContent = caption;
  element.append(label, control);
  return element;
};
