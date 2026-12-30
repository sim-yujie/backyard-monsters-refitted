import type { LootExtras } from "../base/lootExtras.js";
import type { AutoAttackResult, PlanAnswer } from "../base/autoAttack/autoAttack.js";
import type { SmartMoveAnswer } from "../base/autoAttack/smartMove.js";
import type { DefenderForces, LandFeatureId } from "../../game-rules/combat/index.js";
import type { HatcheryAddReport, HatcheryClearReport, HatcheryRemoveReport } from "../yard/hatchery.js";
import type { Preset, PresetSendReport } from "../yard/hccPresets.js";

/** Monster Dominion protocol. Event time in Unix seconds. No account identifiers. */
export type Stock = { r1: number; r2: number; r3: number; r4: number };
export type CatapultShot = { id: string; x: number; y: number; at?: number };
export type Drop = CatapultShot & { count: number };
/** Native combat events, in their original tick order. Champion stats and drop radius are stamped on the server. */
export type LiveFlingEvent =
  | { kind: "fling"; t: number; x: number; y: number; r: number; monsters: Readonly<Record<string, number>>; champion?: { t: number; s?: "offensive" | "defensive" | "hybrid" } }
  | { kind: "bomb"; t: number; x: number; y: number; id: string }
  | { kind: "retreat"; t: number }
  | { kind: "championRetreat"; t: number; c: number };
export type LayoutPosition = { id: number; x: number; y: number };
/**
 * The own yard a hatching order is for, the home yard without a cell. An order
 * names the Control Center (`"hcc"`, also the default) or one Hatchery's own queue.
 * `remote` runs an outpost with a Control Center of its own from the home one.
 */
type HatchPlace = { cell?: number; remote?: boolean };
/** `keep` leaves outposts under damage protection out of the attack, so they keep it. */
type AttackShields = { shields?: "keep" };
/** Monsters to send from one own yard to another. An outpost must be at one end. */
export type MonsterPair = { from: number; to: number; moved: Record<string, number> };
/** What a saved attack would do on a camp, as in Map Room 2. `baseid` is a cell. */
export type RepeatPlanView = PlanAnswer;
export type SmartMoveView = SmartMoveAnswer;
export type RepeatResult = AutoAttackResult;
export type PracticeAction =
  | { kind: "open" | "setup" | "start" }
  | { kind: "reset"; prepare?: boolean }
  | { kind: "refresh"; inspect?: number }
  | { kind: "advance"; seconds: number; inspect?: number }
  | HatchPlace & { kind: "hatch"; hatchery?: "hcc" | number; id: string; count: number }
  | HatchPlace & { kind: "hatch-remove"; hatchery: "hcc" | number; slot: number; count: "all" | number; stacks?: Preset; monster?: string }
  | HatchPlace & { kind: "hatch-clear"; hatchery?: "hcc" | number }
  | HatchPlace & { kind: "hatch-preset-save"; slot: number; stacks: Preset }
  | HatchPlace & { kind: "hatch-preset-send"; slot: number }
  | { kind: "juice"; cell: number; monsters: Record<string, number> }
  | { kind: "champion"; type: number }
  | { kind: "scout" | "capture" | "repair" | "rebuild-traps" | "repeat-plan" | "smart-move"; cell: number }
  | { kind: "move-monsters"; pairs: MonsterPair[] }
  /** The plan, fee and moves the player saw. Anything else now is refused. */
  | { kind: "repeat"; cell: number; recordedAt?: number; fee?: number; moves?: string }
  | { kind: "kit"; cell: number; kit: number }
  | { kind: "garrison"; cell: number; id: number; monster: string; count: number }
  | { kind: "build"; cell: number; type: number; x: number; y: number }
  | { kind: "walls"; cell: number; type: number; cells: { x: number; y: number }[] }
  | { kind: "upgrade" | "fortify"; cell: number; id: number }
  | { kind: "move"; cell: number; id: number; x: number; y: number }
  | { kind: "layout"; cell: number; positions: LayoutPosition[] }
  /** `moves` is the key of the smart moves to make first. `use` agrees that they may end an outpost's protection. */
  | { kind: "begin-attack"; cell: number; shields?: "keep" | "use"; moves?: string }
  | { kind: "attack-progress"; cell: number; attackId: string; tick: number; events: readonly LiveFlingEvent[]; finish?: boolean }
  | AttackShields & { kind: "attack"; cell: number; drops: Drop[]; bombs?: CatapultShot[] };
interface PracticeTerrain {
  height?: number;
  /** Legacy terrain in saved battle views. */
  terrain?: "forest" | "rocks" | "marsh";
  /** Map Room 2 land feature and river edge mask. */
  lf?: LandFeatureId;
  rv?: number;
}
export interface PracticeCell extends PracticeTerrain {
  /** The native Map Room 2 level of a wild monster camp. */
  level?: number;
  id: number;
  x: number;
  y: number;
  kind: "main" | "outpost" | "wild";
  name: string;
  mine: boolean;
  inRange: boolean;
  damage: number;
  shieldUntil: number;
  repairAt: number;
  captureCost: number;
  canCapture: boolean;
  kit: number;
  flinger?: number;
  battleEndsAt?: number;
  /**
   * For a yard the viewer could attack: their own yards whose Flinger reaches it,
   * in the order an attack takes monsters (home, outposts without damage
   * protection, then protected ones). Only these yards' monsters can be flung.
   */
  reachedBy?: number[];
  /** The viewer opened an empty attack on this player and may try again then. */
  waitUntil?: number;
}
export interface PracticeYard extends PracticeCell {
  buildingdata: Record<string, { id: number; t: number; l?: number; x: number; y: number; fort?: number; [key: string]: unknown }>;
  buildinghealthdata: Record<string, number>;
  champion: { t: number; l: number; hp: number }[];
  /** Fired traps of the viewer's own yard, and the price to put them all back. */
  firedTraps?: { count: number; cost: Stock };
}
/** Monsters waiting in a Hatchery's or the Control Center's queue. */
export interface HatchStack { id: string; count: number }
/** One of the viewer's own yards. Monsters live, hatch and fight from the yard they are in. */
export interface YardArmy {
  cell: number;
  kind: "main" | "outpost";
  housed: Record<string, number>;
  /** Room in the Housing that works now. An army can be over it: it stays, and hatching waits. */
  capacity: number;
  used: number;
  /** Flinger level, 0 without one, and its reach in tiles. */
  flinger: number;
  range: number;
  /** Damage protection. An attack ends the home yard's, and an outpost's only if it gave a monster. */
  shieldUntil: number;
  /** No monsters move in or out while a battle runs here. */
  underAttack: boolean;
  /** In the order they take from the Control Center's queue. */
  hatcheries: {
    id: number; level: number; working: boolean;
    /** `readyAt` is 0 while the Hatchery is broken. `stalled`: finished, and waiting for room in Housing. */
    hatching: { id: string; readyAt: number; stalled?: true } | null;
    /** Its own queue. A Control Center replaces it. */
    queue: HatchStack[]; stacks: number; size: number;
  }[];
  /** The finished Control Center. `stacks` of `size` monsters fit, and `presets` is how many it offers in the yard itself. */
  hcc: { level: number; working: boolean; queue: HatchStack[]; stacks: number; size: number; presets: number } | null;
}
/** The home yard's army, and what belongs to the whole seat: champions and presets. */
export interface ArmyView {
  housed: Record<string, number>;
  capacity: number;
  used: number;
  /** Occupied Hatcheries match the first entries of `queue`, in order. */
  hatcheries?: { id?: number; working: boolean; occupied: boolean }[];
  /** The home Control Center can dispatch waiting stacks. */
  hccWorking?: boolean;
  /** The home yard's presets, and the one list every outpost shares. */
  hatchPresets?: Preset[];
  outPresets?: Preset[];
  queue: { id: string; count: number; readyAt: number }[];
  champions: { t: number; l: number; hp: number; maxHp: number; active: boolean }[];
}
export interface LiveDominionAttack {
  id: string;
  cell: number;
  seed: number;
  startedAt: number;
  endsAt: number;
  /** Until monsters land: the last moment to land them. The defender stays free to act. */
  landBy?: number;
  tick: number;
  events: readonly LiveFlingEvent[];
  yard: PracticeYard;
  resources: Stock;
  /** What landing adds to a camp's loot, in percent, so the battle's counter shows it. */
  lootextras?: LootExtras;
  defence: DefenderForces;
  /** What the yards in reach housed when the attack opened. */
  housed: Record<string, number>;
  /** The best Flinger among those yards. It sets how much one fling carries. Absent in older saves: level 4. */
  flingerLevel?: number;
  attackerResources: Stock;
  attackerChampions: { t: number; l: number; hp: number; pl?: number; fb?: number; s?: "offensive" | "defensive" | "hybrid" }[];
  catapultLevel: number;
}
/** One line of a player's event log. The extra fields describe an attack on them. */
export interface ActivityEntry {
  at: number;
  message: string;
  kind?: "attacked" | "lost";
  /** The other player's alias. Never an account name. */
  by?: string;
  yard?: { kind: "main" | "outpost"; cell: number; x: number; y: number };
  damage?: number;
  loot?: Stock;
  /** Housed monsters lost with fallen Housing. */
  housedLost?: number;
}
export interface PracticeView {
  preparing?: boolean;
  revision: number;
  now: number;
  startsAt: number;
  day: number;
  endsAt: number;
  attacksLeft: number;
  switchesLeft: number;
  alias: string;
  resources: Stock;
  cap: number;
  /** Made in an hour by all the viewer's yards. */
  income?: Stock;
  army: ArmyView;
  /** Every yard the viewer owns, the home yard first. */
  armies: YardArmy[];
  size: number;
  home: number;
  cells: PracticeCell[];
  ground?: (PracticeTerrain & { x: number; y: number; height: number })[];
  yard: PracticeYard | null;
  readings?: number;
  standings: { rank?: number; alias: string; you: boolean; points: number; outposts: number }[];
  log: ActivityEntry[];
  message: string;
  attack?: LiveDominionAttack;
  hatchResult?: HatcheryAddReport;
  hatchRemoveResult?: HatcheryRemoveReport;
  hatchClearResult?: HatcheryClearReport;
  hatchPresetResult?: PresetSendReport;
  repeatPlan?: RepeatPlanView;
  smartMove?: SmartMoveView;
  repeatResult?: RepeatResult;
  juiceResult?: { juiced: Record<string, number>; goo: number; lost: number; rate: number };
  lastBattle?: { cell: number; yard: PracticeYard; resources: Stock; replay: unknown };
}

