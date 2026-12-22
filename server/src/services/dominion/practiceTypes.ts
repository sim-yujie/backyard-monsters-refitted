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
export type PracticeAction =
  | { kind: "open" | "setup" | "start" }
  | { kind: "reset"; prepare?: boolean }
  | { kind: "refresh"; inspect?: number }
  | { kind: "advance"; seconds: number; inspect?: number }
  | { kind: "hatch"; id: string; count: number }
  | { kind: "hatch-remove"; hatchery: "hcc" | number; slot: number; count: "all" | number; monster?: string }
  | { kind: "hatch-clear" }
  | { kind: "hatch-preset-save"; slot: number; stacks: Preset }
  | { kind: "hatch-preset-send"; slot: number }
  | { kind: "champion"; type: number }
  | { kind: "scout" | "capture" | "repair" | "rebuild-traps" | "repeat"; cell: number }
  | { kind: "kit"; cell: number; kit: number }
  | { kind: "garrison"; cell: number; id: number; monster: string; count: number }
  | { kind: "build"; cell: number; type: number; x: number; y: number }
  | { kind: "walls"; cell: number; type: number; cells: { x: number; y: number }[] }
  | { kind: "upgrade" | "fortify"; cell: number; id: number }
  | { kind: "move"; cell: number; id: number; x: number; y: number }
  | { kind: "layout"; cell: number; positions: LayoutPosition[] }
  | { kind: "begin-attack"; cell: number }
  | { kind: "attack-progress"; cell: number; attackId: string; tick: number; events: readonly LiveFlingEvent[]; finish?: boolean }
  | { kind: "attack"; cell: number; drops: Drop[]; bombs?: CatapultShot[] };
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
export interface ArmyView {
  housed: Record<string, number>;
  capacity: number;
  used: number;
  /** Occupied hatcheries correspond in order to the first entries of the shared queue. */
  hatcheries?: { id?: number; working: boolean; occupied: boolean }[];
  /** The home Control Center can dispatch waiting stacks, including orders from an outpost. */
  hccWorking?: boolean;
  hatchPresets?: Preset[];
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
  defence: DefenderForces;
  housed: Record<string, number>;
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
  army: ArmyView;
  size: number;
  home: number;
  cells: PracticeCell[];
  ground?: (PracticeTerrain & { x: number; y: number; height: number })[];
  yard: PracticeYard | null;
  readings?: number;
  standings: { rank?: number; alias: string; you: boolean; points: number; outposts: number }[];
  log: ActivityEntry[];
  message: string;
  repeatCell: number | null;
  attack?: LiveDominionAttack;
  hatchResult?: HatcheryAddReport;
  hatchRemoveResult?: HatcheryRemoveReport;
  hatchClearResult?: HatcheryClearReport;
  hatchPresetResult?: PresetSendReport;
  lastBattle?: { cell: number; yard: PracticeYard; resources: Stock; replay: unknown };
}

