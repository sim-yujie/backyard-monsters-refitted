import {
  PIT_FIRST_BASEID,
  PIT_FLOORS_MAX,
  PIT_FLOORS_OPEN,
  PIT_MILESTONES,
  PIT_RAID_UNDER_HALL,
  PIT_WIN_DAMAGE,
  pitFloorLoot,
  type PitMilestone,
} from "../../config/PitConfig.js";
import { isSwitchOn } from "../../config/envValues.js";
import { UNDER_HALL_TYPE } from "../../game-data/buildingCosts.js";
import { designedYard } from "../../game-data/tribes/inferno/designedYards.js";
import { RESOURCE_KEYS, type ResourceAmounts } from "../../game-rules/combat/index.js";
import type { SaveData } from "../../types/EntityData.js";
import type { JsonObject } from "../../types/JsonObject.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { PIT_STORAGE_KEY } from "../base/economy/resourceBudget.js";
import type { DescentYardState } from "./descent.js";
import type { InfernoProgressRecord } from "./infernoProgress.js";

/**
 * The Cinder Pit's rules (beta 12, `config/PitConfig.ts`), pure: when the pit
 * raid comes, which floor is next, what an attack on a floor leaves, and what
 * a cleared floor pays. The routes are `controllers/inferno/pitAttack.ts`
 * (start), `pitLanding.ts` (the save that ends a floor attack) and the raid
 * flow (`raids/pitRaid.ts`, the raid that opens the pit).
 *
 * The floors are the Gauntlet yards the owner designs in the tribe yard
 * editor's Inferno mode ("Save as Gauntlet yard N" = floor N,
 * `game-data/tribes/inferno/gauntlet/`). Every player fights their own copy,
 * as with the Descent: what their attacks did to a floor is kept on their
 * `inferno_progress` row until it is cleared.
 */

/** The floor number, 1-based, a base id names, or null for any other base. */
export const pitFloorOf = (baseid: unknown): number | null => {
  const text = String(baseid ?? "");
  if (!/^\d+$/.test(text)) return null;
  const floor = Number(text) - PIT_FIRST_BASEID + 1;
  return Number.isInteger(floor) && floor >= 1 && floor <= PIT_FLOORS_MAX ? floor : null;
};

/** Whether `baseid` names a pit floor (open or not). */
export const isPitBaseid = (baseid: unknown): boolean => pitFloorOf(baseid) !== null;

/** The base id of floor `floor` (1-based). */
export const pitBaseidOf = (floor: number): string => String(PIT_FIRST_BASEID + floor - 1);

/**
 * `PIT_PLAYTEST=on`, for the owner's test game only (this branch, never live):
 * every floor with a yard file is open and any of them may be attacked at any
 * time. The monsters sent are spent, as in the real game (owner, 31 Dec 2026).
 */
export const pitPlaytest = (): boolean => isSwitchOn(process.env.PIT_PLAYTEST);

const floorsAllowed = (): number => (pitPlaytest() ? PIT_FLOORS_MAX : PIT_FLOORS_OPEN);

/** Floor `floor`'s yard, as the editor saved it, or undefined when it is not open (or has no file yet). */
export const pitFloorYardOf = (floor: number): SaveData | undefined =>
  floor >= 1 && floor <= floorsAllowed() ? designedYard("gauntlet", floor)?.yard : undefined;

/** How many floors can be fought: 1 up to the first one with no yard file, at most {@link PIT_FLOORS_OPEN}. */
export const pitFloorsOpen = (): number => {
  let open = 0;
  while (open < floorsAllowed() && pitFloorYardOf(open + 1)) open++;
  return open;
};

/** The level of the Under Hall in `buildingdata`, 0 with none (one still being built counts at its level). */
export const underHallLevelOf = (buildingdata: JsonObject | BuildingDataMap | null | undefined): number => {
  let level = 0;
  for (const row of Object.values(buildingdata ?? {})) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const building = row as { t?: unknown; l?: unknown };
    if (Number(building.t) !== UNDER_HALL_TYPE) continue;
    const l = Number(building.l);
    level = Math.max(level, Number.isFinite(l) && l > 0 ? Math.floor(l) : 1);
  }
  return level;
};

/** Whether the pit is open: its raid was won. */
export const pitOpen = (progress: InfernoProgressRecord): boolean => progress.pitOpenedAt !== null;

/**
 * Whether the Cinder Pit raid is waiting for this Inferno yard: the Under Hall
 * is at {@link PIT_RAID_UNDER_HALL} or more and the pit is still sealed.
 * Every yard already past hall 3 when beta 12 ships gets it too (owner 5 Dec).
 */
export const pitRaidWaiting = (progress: InfernoProgressRecord, underHall: number): boolean =>
  !pitOpen(progress) && underHall >= PIT_RAID_UNDER_HALL;

/** Whether floor `floor` (1-based) has been cleared. */
export const pitCleared = (progress: InfernoProgressRecord, floor: number): boolean =>
  progress.pitDestroyed[floor - 1] === 1;

/** The floor the player may attack now, 1-based: the first open one not yet cleared; null when all open ones are. */
export const nextPitFloor = (progress: InfernoProgressRecord, open: number = pitFloorsOpen()): number | null => {
  for (let floor = 1; floor <= open; floor++) if (!pitCleared(progress, floor)) return floor;
  return null;
};

/** Why a pit floor attack cannot start. */
export type PitRefusal = "pitSealed" | "notPitFloor" | "floorClosed" | "pitDone" | "notNextFloor";

/** Whether the player may attack `baseid` now, or why not. */
export const pitRefusal = (
  progress: InfernoProgressRecord,
  baseid: unknown,
  open: number = pitFloorsOpen()
): PitRefusal | null => {
  if (!pitOpen(progress)) return "pitSealed";
  const floor = pitFloorOf(baseid);
  if (floor === null) return "notPitFloor";
  if (floor > open) return "floorClosed";
  if (pitPlaytest()) return null;
  const next = nextPitFloor(progress, open);
  if (next === null) return "pitDone";
  return floor === next ? null : "notNextFloor";
};

/** The milestone floor `floor` pays once, or undefined. */
export const pitMilestoneOf = (floor: number): PitMilestone | undefined =>
  PIT_MILESTONES.find((one) => one.floor === floor);

/**
 * THE MONSTER UNLOCK HOOK: the new Inferno monsters the pit has unlocked
 * for this player, by id (`PIT_MONSTER_1`, Gobbard, at floor 20). A monster
 * is unlocked once its milestone is paid (`pit_rewards`); the landing that
 * pays it writes the unlock into the Inferno yard's `lockerdata`
 * (`pitLanding.ts`), and the Strongbox never sells it (`locker.ts`).
 */
export const pitMonsterUnlocks = (progress: InfernoProgressRecord): string[] =>
  PIT_MILESTONES.filter((one) => one.monster && progress.pitRewards[String(one.floor)] !== undefined).map(
    (one) => one.monster!
  );

/** The Inferno yard's `storedata` with the storage its paid milestones (`pit_rewards`) give, in whole percent together. */
export const withPitStorage = (
  storedata: JsonObject | null | undefined,
  rewards: Readonly<Record<string, number>>
): JsonObject => {
  const q = PIT_MILESTONES.reduce((sum, one) => sum + (rewards[String(one.floor)] !== undefined ? (one.storage ?? 0) : 0), 0);
  return { ...storedata, [PIT_STORAGE_KEY]: { q } };
};

/** What floor `floor` still has to give: its loot less what the attacks on it took. */
export const pitLootLeft = (floor: number, looted: Partial<ResourceAmounts> | undefined): ResourceAmounts => {
  const pool = pitFloorLoot(floor);
  const left = { r1: 0, r2: 0, r3: 0, r4: 0 };
  for (const key of RESOURCE_KEYS) left[key] = Math.max(0, pool[key] - Math.max(0, Math.floor(looted?.[key] ?? 0)));
  return left;
};

/** The fight's result on one floor, as the landing writes it. */
export interface PitResult {
  readonly floor: number;
  readonly damage: number;
  readonly health: Readonly<Record<string, number>>;
  /** The loot the attack took (already capped by {@link pitLootLeft}). */
  readonly loot: ResourceAmounts;
  /** The defenders the floor is left with, or undefined to keep what it had. */
  readonly monsters?: Readonly<Record<string, number>>;
}

/** The progress after a landed floor attack, and what it changed. */
export interface PitProgressUpdate {
  readonly pitDestroyed: number[];
  readonly pitBest: number[];
  readonly pitYards: Record<string, DescentYardState>;
  readonly pitRewards: Record<string, number>;
  /** The floor fell (90%+). */
  readonly won: boolean;
  /** What clearing it paid on top of the attack's loot: the rest of its loot. */
  readonly clearLoot: ResourceAmounts;
  /** The milestone paid now, if any. */
  readonly milestone: PitMilestone | null;
}

/**
 * The progress a landed floor attack leaves (the Descent's rule,
 * `descentProgressAfter`): a win at 90% damage or more clears the floor,
 * pays the rest of its loot and its milestone (once), and forgets what it
 * kept; a loss keeps the floor as the fight left it (health, defenders and
 * loot given), so the next attack goes on from there. Best damage only rises.
 */
export const pitProgressAfter = (progress: InfernoProgressRecord, result: PitResult, now: number): PitProgressUpdate => {
  const length = Math.max(progress.pitDestroyed.length, progress.pitBest.length, result.floor);
  const destroyed = Array.from({ length }, (_, index) => (progress.pitDestroyed[index] === 1 ? 1 : 0));
  const best = Array.from({ length }, (_, index) => progress.pitBest[index] ?? 0);
  const yards: Record<string, DescentYardState> = { ...progress.pitYards };
  const rewards: Record<string, number> = { ...progress.pitRewards };
  const baseid = pitBaseidOf(result.floor);
  const damage = Math.max(0, Math.min(100, Math.floor(result.damage)));
  const won = damage >= PIT_WIN_DAMAGE;
  const index = result.floor - 1;

  best[index] = Math.max(best[index] ?? 0, damage);
  const looted = { ...(yards[baseid]?.looted ?? { r1: 0, r2: 0, r3: 0, r4: 0 }) };
  for (const key of RESOURCE_KEYS) looted[key] = (looted[key] ?? 0) + result.loot[key];

  let clearLoot: ResourceAmounts = { r1: 0, r2: 0, r3: 0, r4: 0 };
  let milestone: PitMilestone | null = null;
  if (won) {
    clearLoot = pitLootLeft(result.floor, looted);
    destroyed[index] = 1;
    delete yards[baseid];
    const earned = pitMilestoneOf(result.floor);
    if (earned && rewards[String(result.floor)] === undefined) {
      rewards[String(result.floor)] = now;
      milestone = earned;
    }
  } else {
    const monsters = result.monsters ?? yards[baseid]?.monsters;
    yards[baseid] = { health: { ...result.health }, looted, ...(monsters && { monsters: { ...monsters } }) };
  }
  return { pitDestroyed: destroyed, pitBest: best, pitYards: yards, pitRewards: rewards, won, clearLoot, milestone };
};

/** One floor as the pit's window lists it. */
export interface PitFloorView {
  readonly floor: number;
  readonly baseid: string;
  readonly cleared: boolean;
  /** Best damage so far, 0-100; what carries over is the last attack's. */
  readonly best: number;
  /** Its loot, each resource. */
  readonly loot: number;
  /** What it pays once besides, if anything. */
  readonly milestone?: { readonly shiny: number; readonly monster?: string; readonly storage?: number };
}

/** What the client is told about the pit (`GET /bm/inferno/pit`, and the Inferno load's `pit`). */
export interface PitView {
  /** The pit raid was won. */
  readonly open: boolean;
  /** The pit raid is waiting (Under Hall 3+, pit sealed). */
  readonly raidWaiting: boolean;
  /** The Under Hall level the raid needs. */
  readonly raidHall: number;
  readonly raid: { readonly tries: number; readonly best: number };
  /** The floor to attack next, or null (all open floors cleared, or sealed). */
  readonly next: number | null;
  /** How many floors are open now. */
  readonly floorsOpen: number;
  /** Any floor may be attacked (`PIT_PLAYTEST`, the test game only). */
  readonly playtest?: true;
  readonly floors: readonly PitFloorView[];
  /** New monsters the pit has unlocked, by id. */
  readonly monsters: readonly string[];
}

/** The pit's view for an Inferno yard whose Under Hall is at `underHall`. */
export const pitViewOf = (progress: InfernoProgressRecord, underHall: number): PitView => {
  const open = pitFloorsOpen();
  return {
    open: pitOpen(progress),
    raidWaiting: pitRaidWaiting(progress, underHall),
    raidHall: PIT_RAID_UNDER_HALL,
    raid: { tries: progress.pitRaid.tries, best: progress.pitRaid.best },
    next: pitOpen(progress) ? nextPitFloor(progress, open) : null,
    floorsOpen: open,
    ...(pitPlaytest() && { playtest: true as const }),
    floors: Array.from({ length: open }, (_, index) => {
      const floor = index + 1;
      const milestone = pitMilestoneOf(floor);
      return {
        floor,
        baseid: pitBaseidOf(floor),
        cleared: pitCleared(progress, floor),
        best: progress.pitBest[index] ?? 0,
        loot: pitFloorLoot(floor).r1,
        ...(milestone && {
          milestone: {
            shiny: milestone.shiny,
            ...(milestone.monster && { monster: milestone.monster }),
            ...(milestone.storage && { storage: milestone.storage }),
          },
        }),
      };
    }),
    monsters: pitMonsterUnlocks(progress),
  };
};
