import type { YardChange, YardUiBinding } from "@/game/yard/YardStore";

/**
 * The contract between a monster building's window (`BuildingWindow.ts`) and
 * the job tab it shows first (owner, 15 Dec 2026: "go back to how flash did
 * it"; it was the six-tab Monsters screen's, `docs/design/yard-buildings.md`
 * §4.1, until then).
 *
 * The window owns the frame: the title bar, the job and Upgrade plates, and
 * the store subscription. A job tab owns only its body. To add one, write a
 * {@link MonstersTab} and add its entry to `MONSTERS_TABS` (`tabs.ts`) with
 * the building types that open it.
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
 *    one: Upgrade is shown, or the window closes. Take down anything the
 *    tab drew outside its element (the Hatch tab's numbers over the yard).
 * 6. `destroy()` runs when the window is destroyed (the yard closes). Destroy
 *    any `ShinyButton` so none stays armed.
 *
 * The window stays open after every action; a tab reports an outcome on its
 * own status line.
 */

/**
 * The job tabs, one per kind of monster building (owner, 15 Dec 2026):
 * Unlock is the Monster Locker's, Hatch the Hatcheries' and the HCC's,
 * Housing the Housings', Juice the Monster Juicer's, Bunker the Monster
 * Bunker's, Train the Academy's, Lab the Monster Lab's, Champion the
 * Champion Cage's and Freeze the Champion Chamber's ("nothing is left out").
 */
export const MonstersTabId = {
  UNLOCK: "unlock",
  HATCH: "hatch",
  HOUSING: "housing",
  JUICE: "juice",
  BUNKER: "bunker",
  TRAIN: "train",
  LAB: "lab",
  CHAMPION: "champion",
  FREEZE: "freeze",
} as const;
export type MonstersTabId = (typeof MonstersTabId)[keyof typeof MonstersTabId];

export const MONSTERS_TAB_ORDER: readonly MonstersTabId[] = [
  MonstersTabId.UNLOCK,
  MonstersTabId.HATCH,
  MonstersTabId.HOUSING,
  MonstersTabId.JUICE,
  MonstersTabId.BUNKER,
  MonstersTabId.TRAIN,
  MonstersTabId.LAB,
  MonstersTabId.CHAMPION,
  MonstersTabId.FREEZE,
];

/** What an opener asks the tab to put first. Every field is optional. */
export interface MonstersFocus {
  /**
   * The building that was clicked: a Hatchery or HCC selects its chip (§4.4),
   * a Monster Bunker is the bunker the Bunker tab shows.
   */
  readonly buildingId?: number;
  /** A monster to select, by roster id. */
  readonly monster?: string;
  /** The Champion tab's view: the cage or the Monster Madness abilities (crystals); `chamber` is the Freeze tab's. */
  readonly view?: "cage" | "chamber" | "abilities";
}

/** What the window hands a tab when it creates it. */
export interface MonstersTabContext {
  /**
   * The own yard: `binding.store` to read and to run actions (`YardStore.ts`,
   * "Hooks for the UI work packages"), `binding.scene`, `binding.notices`.
   */
  readonly binding: YardUiBinding;
  /**
   * Opens another job: the window of the building that does it (the Locker's
   * "Hatch" opens a Hatchery's window, Housing's "Juice some" the Juicer's).
   */
  showTab(id: MonstersTabId, focus?: MonstersFocus): void;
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

/** A job tab as `tabs.ts` registers it. */
export interface MonstersTabDefinition {
  readonly id: MonstersTabId;
  /** The word on the window's job plate. */
  readonly label: string;
  /**
   * The building types whose window opens on this tab. A link to the job
   * when the yard holds none of them says to build the first type.
   */
  readonly buildings: readonly number[];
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
  /** The Monster Juicer (`BUILDING9`). */
  JUICER: 9,
  /** The Monster Bunker. */
  BUNKER: 22,
  CHAMPION_CAGE: 114,
  CHAMPION_CHAMBER: 119,
} as const;

/** The job tab each monster building's window opens on (owner, 15 Dec 2026). */
export const TAB_FOR_BUILDING: Readonly<Record<number, MonstersTabId>> = {
  [MonsterBuilding.LOCKER]: MonstersTabId.UNLOCK,
  [MonsterBuilding.HATCHERY]: MonstersTabId.HATCH,
  [MonsterBuilding.HCC]: MonstersTabId.HATCH,
  [MonsterBuilding.HOUSING]: MonstersTabId.HOUSING,
  [MonsterBuilding.HOUSING_BUNKER]: MonstersTabId.HOUSING,
  [MonsterBuilding.JUICER]: MonstersTabId.JUICE,
  [MonsterBuilding.BUNKER]: MonstersTabId.BUNKER,
  [MonsterBuilding.ACADEMY]: MonstersTabId.TRAIN,
  [MonsterBuilding.LAB]: MonstersTabId.LAB,
  [MonsterBuilding.CHAMPION_CAGE]: MonstersTabId.CHAMPION,
  [MonsterBuilding.CHAMPION_CHAMBER]: MonstersTabId.FREEZE,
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
