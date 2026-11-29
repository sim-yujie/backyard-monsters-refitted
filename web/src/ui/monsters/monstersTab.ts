import type { YardChange, YardUiBinding } from "@/game/yard/YardStore";

/**
 * The contract between the Monsters screen and its tabs
 * (`docs/design/yard-buildings.md` §4.1, §4.9: WP2.6 and WP2.7 plug their tabs
 * in here without editing the shell).
 *
 * The screen owns the frame: the title bar, the tab strip, the header (housing
 * used/total, goo and putty), the "build one first" state for a tab whose
 * building the yard lacks, and the store subscription. A tab owns only its
 * body. To add one, write a {@link MonstersTab} and point its entry in
 * `MONSTERS_TABS` (`tabs.ts`) at a factory for it.
 *
 * Life of a tab:
 *
 * 1. `create(context)` runs the first time the tab is shown, never before;
 *    the tab builds its `element` once and keeps it.
 * 2. `show(focus)` runs every time the tab becomes the visible one, after the
 *    element is on the page, with what the opener asked to focus (a clicked
 *    Hatchery's id, a monster). Redraw here: the yard may have changed while
 *    the tab was hidden.
 * 3. `update(change)` runs on every store change while the tab is visible,
 *    `pending` ones included (only the set of running requests changed:
 *    re-sync disabled buttons, nothing else). Hidden tabs are not told.
 * 4. `tick()` runs once a second while the tab is visible, for countdowns and
 *    time-priced Shiny.
 * 5. `hide()`, when a tab has it, runs when the tab stops being the visible
 *    one: another tab is shown, or the screen closes. Take down anything the
 *    tab drew outside its element (the Hatch tab's numbers over the yard).
 * 6. `destroy()` runs when the screen is destroyed (the yard closes). Destroy
 *    any `ShinyButton` so none stays armed.
 *
 * The screen stays open after every action (§4.1); a tab reports an outcome
 * on its own status line.
 */

/**
 * The six tabs, in strip order (§4.1). Champion is the Champion Cage's and
 * Chamber's (owner, 12 Nov 2026: the champion lives with the monsters; the
 * buildings' panels open it).
 */
export const MonstersTabId = {
  UNLOCK: "unlock",
  HATCH: "hatch",
  HOUSING: "housing",
  TRAIN: "train",
  LAB: "lab",
  CHAMPION: "champion",
} as const;
export type MonstersTabId = (typeof MonstersTabId)[keyof typeof MonstersTabId];

export const MONSTERS_TAB_ORDER: readonly MonstersTabId[] = [
  MonstersTabId.UNLOCK,
  MonstersTabId.HATCH,
  MonstersTabId.HOUSING,
  MonstersTabId.TRAIN,
  MonstersTabId.LAB,
  MonstersTabId.CHAMPION,
];

/** What an opener asks the tab to put first. Every field is optional. */
export interface MonstersFocus {
  /**
   * The building that was clicked: a Hatchery or HCC selects its chip (§4.4);
   * a Juicer or Monster Bunker brings its section of the Housing tab into
   * view (the bunker chosen), a Champion Chamber its part of the Champion tab.
   */
  readonly buildingId?: number;
  /** A monster to select, by roster id. */
  readonly monster?: string;
  /** The Champion tab's view: the cage, or the Monster Madness abilities (crystals). */
  readonly view?: "cage" | "abilities";
}

/** What the screen hands a tab when it creates it. */
export interface MonstersTabContext {
  /**
   * The own yard: `binding.store` to read and to run actions (`YardStore.ts`,
   * "Hooks for the UI work packages"), `binding.scene`, `binding.notices`.
   */
  readonly binding: YardUiBinding;
  /** Switches the screen to another tab, e.g. from Hatch to Housing. */
  showTab(id: MonstersTabId, focus?: MonstersFocus): void;
  /**
   * The screen's "build one first" note for this tab (what to build, its Town
   * Hall), fresh each call: for an {@link MonstersTabDefinition.opensWithout}
   * tab to show in place of the part its building would fill.
   */
  emptyNote?(): HTMLElement;
}

/** One tab's body. See the life cycle above. */
export interface MonstersTab {
  readonly element: HTMLElement;
  show(focus: MonstersFocus): void;
  update(change: YardChange): void;
  tick(): void;
  hide?(): void;
  destroy(): void;
}

/** A tab as the screen registers it. */
export interface MonstersTabDefinition {
  readonly id: MonstersTabId;
  /** The word on the strip. */
  readonly label: string;
  /**
   * The building types that open this tab. When the yard holds none of them,
   * the screen shows what to build (the first type) and its Town Hall
   * requirement instead of the tab.
   */
  readonly buildings: readonly number[];
  /**
   * The tab opens even when the yard holds none of {@link buildings}, and
   * shows the screen's note itself ({@link MonstersTabContext.emptyNote}).
   * The Champion tab: its Abilities view spends Monster Madness crystals
   * before the player owns a champion or a cage (B10-13).
   */
  readonly opensWithout?: boolean;
  readonly create: (context: MonstersTabContext) => MonstersTab;
}

/** Building type ids of the monster buildings (`client/scripts/YARD_PROPS.as`). */
export const MonsterBuilding = {
  LOCKER: 8,
  HATCHERY: 13,
  HOUSING: 15,
  HCC: 16,
  ACADEMY: 26,
  LAB: 116,
  /** The Inferno yard's housing, the Compound (`HOUSINGBUNKER`). */
  HOUSING_BUNKER: 128,
  /** The Monster Juicer (`BUILDING9`): its controls are the Housing tab's. */
  JUICER: 9,
  /** The Monster Bunker: its controls are the Housing tab's too. */
  BUNKER: 22,
  CHAMPION_CAGE: 114,
  CHAMPION_CHAMBER: 119,
} as const;

/**
 * The tab each monster building opens (D4). The Juicer, the Bunker and the
 * champions' two buildings joined them on 12 Nov 2026 (owner: "Champion
 * cage, juicer, bunker should follow the same pattern"): each panel has an
 * Open button for its place in the screen.
 */
export const TAB_FOR_BUILDING: Readonly<Record<number, MonstersTabId>> = {
  [MonsterBuilding.LOCKER]: MonstersTabId.UNLOCK,
  [MonsterBuilding.HATCHERY]: MonstersTabId.HATCH,
  [MonsterBuilding.HCC]: MonstersTabId.HATCH,
  [MonsterBuilding.HOUSING]: MonstersTabId.HOUSING,
  [MonsterBuilding.HOUSING_BUNKER]: MonstersTabId.HOUSING,
  [MonsterBuilding.JUICER]: MonstersTabId.HOUSING,
  [MonsterBuilding.BUNKER]: MonstersTabId.HOUSING,
  [MonsterBuilding.ACADEMY]: MonstersTabId.TRAIN,
  [MonsterBuilding.LAB]: MonstersTabId.LAB,
  [MonsterBuilding.CHAMPION_CAGE]: MonstersTabId.CHAMPION,
  [MonsterBuilding.CHAMPION_CHAMBER]: MonstersTabId.CHAMPION,
};

/** The tab a building opens, or null for a building that is not a monster building. */
export const monstersTabFor = (type: number): MonstersTabId | null =>
  TAB_FOR_BUILDING[type] ?? null;

/**
 * Scrolls a tab's list, when it is its own scroller (desktop, tablet, a
 * phone on its side), so the picked row (`aria-pressed`) shows: the monster
 * picked may sit below the fold (neon review, beta 9), and on a short screen
 * the lit row beside the card is what names the monster whose buttons show
 * (old-layout fix, beta 9). On a phone held upright the page scrolls as a
 * whole and is left where it is.
 */
export const revealPicked = (list: HTMLElement): void => {
  if (list.scrollHeight <= list.clientHeight + 1) return;
  const row = list.querySelector<HTMLElement>('[aria-pressed="true"]');
  const item = row?.closest("li") ?? row;
  if (!item) return;
  const top = item.offsetTop - list.offsetTop;
  if (top < list.scrollTop || top + item.offsetHeight > list.scrollTop + list.clientHeight) {
    list.scrollTop = Math.max(0, top + item.offsetHeight - list.clientHeight);
  }
};
