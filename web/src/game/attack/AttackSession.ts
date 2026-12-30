import { sessionEnd } from "../combat/rules/sessionEnd.js";
import type { BattleSkins } from "./monsterSkins";
import { keepDepartures } from "./attackerDepartures";
import type { BaseLoadResponse } from "@/api/types";
import {
  ATTACK_COUNTDOWN_SECONDS,
  CHAMPION_MAX_FOOD_BONUS,
  championMaxPower,
  DECLARE_WAR_COUNTDOWN_SECONDS,
  DESCENT_YARDS,
  RETREAT_GRACE_SECONDS,
  TICKS_PER_SECOND,
  buildEngineYard,
  flingerPayload,
  championByType,
  championStat,
  createBattle,
  THRONE_KRAMPUS,
  damagePercent,
  dropRadius,
  felledCount,
  battleDefence,
  brukkargPowersOf,
  flingCost,
  flungMind,
  flungStance,
  isChampionStance,
  isZeroBrain,
  parseBrain,
  parseDefenderForces,
  toCombatYard,
  type BrainWeights,
  type FlungMind,
  type AttackEvent,
  type Battle,
  type BattleState,
  type BombDrop,
  type CombatTargetKind,
  type CombatYard,
  type FlingDrop,
  type FlingEvent,
  type FlingLog,
  type MonsterLevels,
  type MonsterRanks,
  type ResourceAmounts,
  type Roster,
  type ChampionStance,
  type DefenderChampion,
} from "@/game/combat/rules";
import { siegeLevelsOf } from "@/game/combat/rules/siege";
import { krallenAuraActive, krallenAuraRuns } from "@/game/yard/krallenAura";
import { rosterServed } from "./attackEntry";
import type { AttackTarget } from "./attackTarget";

/**
 * One attack, from the moment the enemy yard opens to the moment it is over.
 *
 * The session is the thing every attack panel reads and the one thing that
 * writes the fling log (`docs/design/attack-flow.md` §F2, §F5, §F6, §5.4). It
 * owns the target the map handed over, the attack load that came back, the
 * engine {@link Battle} built from the enemy yard, the attack clock, and the
 * {@link FlingLog} the save will carry. It knows nothing about the DOM or about
 * PixiJS: the scene drives it once a frame with {@link advance}, the panels
 * subscribe with {@link subscribe} and read {@link state}, and the input layer
 * appends events with {@link appendFling}, {@link appendBomb} and
 * {@link appendSiege}.
 *
 * ## The clock
 *
 * The attack clock runs in *battle* time, not wall time: `elapsedSeconds` is
 * `battle.tick / 80`. A frame at 2x advances the target tick twice as far, so
 * the countdown and the creeps speed up together and nothing is skipped (§F5,
 * "two speeds, 1x and 2x, no pause"). A playback also has 4x, and can skip to
 * its end ({@link skipToEnd}; defence replays, issue #362). The countdown is
 * 300 s, or 420 s when the attacker's alliance holds Declare War
 * (`stats.ts`), and the engine's own hard retreat lands 120 s after that.
 *
 * ## Ending
 *
 * The engine ends a battle only on its countdown (`engine.ts` `step`). §F6
 * adds two earlier ends the engine cannot see, because they depend on what the
 * attacker still has rather than on the field: nothing alive, nothing left to
 * send and no tool pending is `exhausted`; 100% damage is `destroyed`. So is
 * a yard with nothing left standing that a creep could attack, which is how
 * Flash's `ATTACK.Tick` ended an attack (`client/scripts/ATTACK.as:276-291`):
 * the percentage counts a trap that never fired at full health, so a flyer
 * army that flattens a trapped camp stops short of 100 while the field is, to
 * the attacker, finished. The session checks all of these after every advance.
 * A Retreat is `retreat`, and the countdown running out is `expired`.
 *
 * None of the automatic ends counts before the player's first action — a
 * drop, a bomb or a siege weapon (issue #79). A yard that opens already flat
 * has nothing standing at tick 0, and without this guard the attack would end
 * and the end screen would save it before anything was sent. Flash ticked
 * the same check from the first frame (`ATTACK.as:282-291`); this is a
 * deliberate departure. Only the countdown running out and a Retreat end an
 * attack the player never touched, and the end screen saves neither
 * ({@link hasActed}).
 *
 * ## The state machine
 *
 * `idle` (constructed) → `loaded` ({@link load}: the battle exists, the clock
 * is at zero) → `running` ({@link start}) → `ended` (any of the four reasons).
 * Events may be appended while `loaded` or `running`; the first fling while
 * `loaded` starts the clock rather than being refused, so an input layer that
 * fires before the scene's own `start()` does no harm.
 */

/** Where the session is in its life. */
export type AttackPhase = "idle" | "loaded" | "running" | "ended";

/**
 * Why an attack ended (§F6, §F7). `left` is the player leaving the attack
 * screen — a reload, a closed tab, navigating away — which ends the battle
 * where it stands (issue #138).
 */
export type AttackEndReason = "destroyed" | "exhausted" | "expired" | "retreat" | "left";

/**
 * The battle speeds, as ticks advanced per real second over 80. An attack
 * the player fights has 1x and 2x; 4x is a playback's alone (issue #362).
 */
export type AttackSpeed = 1 | 2 | 4;

/** The speeds an attack the player fights offers (§F5). */
export const LIVE_SPEEDS: readonly AttackSpeed[] = [1, 2];
/** The speeds a playback offers (issue #362). */
export const PLAYBACK_SPEEDS: readonly AttackSpeed[] = [1, 2, 4];

/** DEV ONLY: whether `target` is the Pit test page's fight (`src/pitTest/`); always false in a built game. */
const pitTestFight = (target: Pick<AttackTarget, "pitTest"> | null): boolean =>
  import.meta.env.DEV && target?.pitTest === true;
/** The speeds a fight on `target` offers: 1x and 2x, and 4x on the Pit test page alone. */
export const fightSpeeds = (target: Pick<AttackTarget, "pitTest"> | null): readonly AttackSpeed[] =>
  pitTestFight(target) ? PLAYBACK_SPEEDS : LIVE_SPEEDS;

/**
 * Skip to end runs the battle in slices of this many ticks (half a battle
 * second), as many a frame as {@link SKIP_FRAME_BUDGET_MS} allows, so the page
 * never freezes on a long battle.
 */
export const SKIP_SLICE_TICKS = 40;
/** How long one frame of Skip to end may run the engine for, in ms. */
export const SKIP_FRAME_BUDGET_MS = 12;

/**
 * A battle the player fights is run to its target in slices of this many
 * ticks, each checked for the end, so a long gap handed to
 * {@link AttackSession.advance} can be spread over several calls.
 */
export const CATCH_UP_SLICE_TICKS = 40;

/**
 * A single hand-over of at least this much real time is a gap, not a frame:
 * the tab was hidden or frozen. The session reports itself catching up
 * ({@link AttackSession.catchingUp}) until it has run it.
 */
export const CATCH_UP_GAP_SECONDS = 1;

/** A fling before the session stamps its tick and radius. */
export interface FlingInput {
  /** Drop centre, yard units — the same space as `buildingdata.X/Y`. */
  readonly x: number;
  readonly y: number;
  readonly monsters: Roster;
  /**
   * The champion to send with this drop. One per drop; across the attack, one
   * ordinary champion plus Krallen (see `AttackSession.championBlock`).
   */
  readonly champion?: {
    readonly t: number;
    readonly l: number;
    /** The Mode it is flung in (issue #220); the log carries it, and none is Hybrid. */
    readonly s?: ChampionStance;
  };
}

/** Krallen's champion type, the one champion Flash let go alongside another. */
export const KRALLEN_TYPE = 5;

/**
 * Why a champion cannot be sent right now, or null when it can.
 *
 * - `unknown`: the attacker does not own a champion of that type.
 * - `hurt`: its health is zero.
 * - `away`: frozen in the Champion Chamber, juiced, or otherwise not active.
 * - `flung`: it has already been sent this attack.
 * - `oneChampion`: another ordinary champion holds the attack's one ordinary
 *   slot. Krallen never hits this.
 */
export type ChampionBlockReason = "unknown" | "hurt" | "away" | "flung" | "oneChampion";

/** A resource bomb before the session stamps its tick. */
export interface BombInput {
  readonly x: number;
  readonly y: number;
  /** A `BombStats` id: `tw0`..`pu3`. */
  readonly id: string;
}

/** A siege weapon before the session stamps its tick. */
export interface SiegeInput {
  readonly x: number;
  readonly y: number;
  readonly weapon: string;
}

/** What the panels read. Rebuilt on every {@link state} call; never mutated. */
export interface AttackSessionState {
  readonly phase: AttackPhase;
  /** Set once `phase` is `ended`, null before. */
  readonly endReason: AttackEndReason | null;
  /** Battle ticks elapsed. */
  readonly tick: number;
  /** `tick / 80`. */
  readonly elapsedSeconds: number;
  /** 300, or 420 under Declare War. */
  readonly countdownSeconds: number;
  /** Seconds left on the countdown, floored at 0. */
  readonly remainingSeconds: number;
  /**
   * Seconds left before the engine's hard retreat, which is the countdown
   * plus the 120 s grace. Equal to `remainingSeconds + 120` until the
   * countdown runs out, then counts the grace down on its own.
   */
  readonly hardStopSeconds: number;
  readonly declareWar: boolean;
  readonly speed: AttackSpeed;
  /** `damagePercent()` over the enemy yard right now, 0 to 100. */
  readonly damagePercent: number;
  /** Buildings at zero health so far. */
  readonly buildingsDestroyed: number;
  /** What the attacker has gained, before the storage cap. */
  readonly loot: ResourceAmounts;
  /**
   * What the defender has lost so far: less than `loot` when the attacker's
   * low-level bonus is on it. A defence replay shows this one (#362).
   */
  readonly defenderLoss: ResourceAmounts;
  readonly creepsFlung: number;
  readonly creepsAlive: number;
  readonly creepsKilled: number;
  /** Housed monsters still in range and not yet flung, by id. */
  readonly remaining: Roster;
  /** True while any champion could still be sent (`AttackSession.championBlock`). */
  readonly championAvailable: boolean;
  /** Every flung champion's health by type, zero for a death; empty when none was flung. */
  readonly championsHp: Readonly<Record<number, number>>;
  /** The types of the player's champions on the field now, which can be called back (#222); none once ended. */
  readonly championsOnField: readonly number[];
  /** Bombs and siege weapons WP4 reports as still usable (see `setUnusedTools`). */
  readonly unusedTools: number;
  /** Whether the player has dropped, bombed or sieged yet (issue #79). */
  readonly acted: boolean;
  /** How many events the fling log holds. */
  readonly eventCount: number;
}

/** A change listener; called with the fresh state. */
export type AttackSessionListener = (state: AttackSessionState) => void;

export interface AttackSessionOptions {
  readonly target: AttackTarget;
  /**
   * The combat seed. Minted at random when absent (§7, Q1): once the server
   * returns a `combatseed` on the attack load, the scene reads that instead
   * and the field written to the log is the same one.
   */
  readonly seed?: number;
  /**
   * The attacker's player level, for the engine's low-level loot bonus. Read
   * off the load's `attackerlevel` when absent, which is the level the
   * server's loot replay runs at (issue #167).
   */
  readonly playerLevel?: number;
  /**
   * Whether Declare War lengthens the countdown. The alliance power-ups are
   * gone: only a replay of an attack fought while it ran passes true.
   */
  readonly declareWar?: boolean;
  /**
   * Holds the clock until the first drop: {@link AttackSession.start} leaves
   * the session `loaded` and the first fling starts it, as a Flash practice
   * attack did (the Baiter's test, `docs/design/baiter-simulator.md` §5.2).
   * A real attack's clock runs from the scene's `start()`.
   */
  readonly clockFromFirstDrop?: boolean;
  /**
   * A wild monster raid on the player's own yard (issue #226 WP4): the
   * battle is fought as the server fought it (`raidFight.ts`), a main yard,
   * raiders at the defender's own academy levels and no countdown or hit
   * limit, and played back from the server's waves (`playScript`).
   */
  readonly raid?: boolean;
  /**
   * A raid's last wave's tick (`BattleOptions.raidSpawnsUntil`): the battle
   * does not end on an empty field before it, as the server's did not. The
   * Trojan Horse's army lands one monster at a time for about 46 s; without
   * this, the first few dying ended the fight on screen after ~8 s, and the
   * rest of the horse's army (Crabatrons, Project Xs) never came out. Absent,
   * 0: every wave lands at once, as a wild raid's do. Raids only.
   */
  readonly raidSpawnsUntil?: number;
  /**
   * The Descent yard attacked, 1 to 13 (Inferno WP 1.21): from yard 7 the
   * fight's burn takes health from every surface monster, as the server's
   * replay of it does. Absent: the target's own `descentYard`, which is
   * absent outside the Descent.
   */
  readonly descentYard?: number;
  /**
   * Which side is drawn in a skin (`monsterSkins.ts`): a frost raid's or
   * winter wave's raiders (`attackers`), a frost camp's defenders. Looks
   * only; the battle is the same. Absent, everyone is drawn as themselves.
   */
  readonly skins?: BattleSkins;
  /**
   * DEV ONLY (`?krampus=6`, `monsterSkins.ts` `devSkins`): a Krampus of this
   * level lands with the first drop, so the frost champion can be seen before
   * the raids that bring it exist. Never recorded in the log the server gets.
   */
  readonly devKrampus?: number;
  /**
   * DEV ONLY, a practice fight (`?monsterSkin=frost`, `?defenderSkin=frost`):
   * that side fights with the frost tribe's abilities (`frost.ts`), not only
   * its look. A real attack never sets it: the server replays it without.
   */
  readonly devFrost?: { readonly attackers?: boolean; readonly defenders?: boolean };
  /**
   * DEV ONLY, the local test game's Champion Arena (`?arena=1`,
   * `game/baiter/arena.ts`): the battle obeys a wild champion (Krampus) in
   * the attacker's fling, so he can be the arena's attacker.
   */
  readonly devWildChampions?: boolean;
  /**
   * DEV ONLY, a practice fight (`?frostmaw=1`, `?throne=1`): the yard fights
   * under the Frostmaw rules (`frostmaw.ts`), and with `throne` the Ice
   * Throne's Krampus (level 6, 3 crystals) defends it. A real Wasteland attack
   * says so on its target ({@link AttackTarget.frostmaw}) and its defence.
   */
  readonly devFrostmaw?: { readonly throne?: boolean };
  /** The clock {@link AttackSession.skipToEnd} budgets a frame by, in ms; `performance.now` by default. */
  readonly now?: () => number;
}

/** The Ice Throne's Krampus for a dev practice fight: level 6, 3 crystals, full health (`THRONE_KRAMPUS`). */
const devThroneKrampus = (): DefenderChampion => ({
  t: THRONE_KRAMPUS.t,
  l: THRONE_KRAMPUS.level,
  pl: THRONE_KRAMPUS.powerLevel,
  hp: championStat(`G${THRONE_KRAMPUS.t}`, "health", THRONE_KRAMPUS.level),
});

/**
 * A dev build's `?frostmaw=1` (and `?throne=1`), a practice fight under the
 * Frostmaw rules ({@link AttackSessionOptions.devFrostmaw}). Nothing otherwise.
 */
export const devFrostmawOf = (search: string): { devFrostmaw?: { throne?: boolean } } => {
  const params = new URLSearchParams(search);
  const throne = params.get("throne") === "1";
  if (params.get("frostmaw") !== "1" && !throne) return {};
  return { devFrostmaw: throne ? { throne } : {} };
};

/**
 * A dev build's `?descentYard=N` (Inferno WP 1.21): the Descent yard, 1 to
 * 13, a practice fight burns as; nothing for anything else.
 */
export const devDescentYard = (search: string): { descentYard?: number } =>
  descentYardOf({ descentYard: Number(new URLSearchParams(search).get("descentYard")) });

/**
 * A target's Descent yard as session options (Inferno WP 1.21): the yard, 1
 * to 13, the server's attack start named; nothing outside the Descent.
 */
export const descentYardOf = (
  target: Pick<AttackTarget, "descentYard">,
): { descentYard?: number } => {
  const yard = target.descentYard;
  return yard !== undefined && Number.isInteger(yard) && yard >= 1 && yard <= DESCENT_YARDS
    ? { descentYard: yard }
    : {};
};

/** A random 32-bit seed for a battle the server has not seeded (§7, Q1). */
export const mintSeed = (): number => {
  const buffer = new Uint32Array(1);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(buffer);
    return buffer[0] ?? 0;
  }
  return Math.floor(Math.random() * 0x1_0000_0000);
};

/**
 * A champion's brain from the load's `attackerbrains` (issue #219): the one
 * the server froze into this attack at launch, made safe as the server makes
 * it, or null when it has none (a zero brain, which the log leaves out). The
 * own-yard load's copy is not read: a brain can learn between that load and
 * this attack's launch, and the server replays with the frozen one.
 */
export const servedBrain = (raw: unknown, t: number): BrainWeights | null => {
  if (typeof raw !== "object" || raw === null) return null;
  const brain = parseBrain((raw as Record<string, unknown>)[String(t)]);
  return isZeroBrain(brain) ? null : brain;
};

/**
 * What a flung champion's log entry carries of its mind, from the load's
 * `attackerbrains` as the server froze it at launch: its habits for the Mode
 * it is flung in, with their version (champion modes round 2), or its old
 * brain (Krallen, issue #219), or nothing. The server's replay stamps the
 * same from its own copy (`flungMind`).
 */
export const servedMind = (raw: unknown, t: number, stance: ChampionStance | undefined): FlungMind => {
  if (typeof raw !== "object" || raw === null) return {};
  return flungMind((raw as Record<string, unknown>)[String(t)], t, stance);
};

/**
 * A champion's health from the load's `attackerhealth`: what the server froze
 * into this attack at launch, after catching the attacker's yard up, and sends
 * it out at in the replay (`ATTACK.as:532`); null when the load has none (a
 * practice fight on the own yard), which sends it out at full health. The
 * own-yard load's copy is not read: a champion heals in its cage meanwhile.
 */
export const servedHealth = (raw: unknown, t: number): number | null => {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const hp = (raw as Record<string, unknown>)[String(t)];
  return typeof hp === "number" && Number.isFinite(hp) ? Math.max(0, Math.floor(hp)) : null;
};

/**
 * The academy levels from the load's `attackeracademy` (issue #201): the ones
 * the server froze into this attack at launch, after catching the attacker's
 * yard up, and replays with; null when the load has none (an older server),
 * so the roster's own stand. The own-yard load's copy can be older: a
 * training can finish between that load and this attack's launch.
 */
export const servedAcademy = (raw: unknown): MonsterLevels | null => {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const levels: Record<string, number> = {};
  for (const [id, level] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof level === "number" && Number.isSafeInteger(level) && level >= 1)
      levels[id] = level;
  }
  return levels;
};

/**
 * The Monster Lab ranks from the load's `attackerranks` (issue #352): the ones
 * the server froze into this attack with the academy. Only whole ranks 1 to 3
 * are kept; a monster with none is rank 0.
 */
export const servedRanks = (raw: unknown): MonsterRanks => {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const ranks: Record<string, number> = {};
  for (const [id, rank] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof rank === "number" && Number.isSafeInteger(rank) && rank >= 1 && rank <= 3) {
      ranks[id] = rank;
    }
  }
  return ranks;
};

/**
 * The load's `flingroom` (patch 10.1): what one fling of a normal attack may
 * carry, from the attacker's Flinger level when the server minted the attack.
 * Undefined unless it is a whole number of 0 or more.
 */
export const servedFlingRoom = (raw: unknown): number | undefined =>
  typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 0 ? raw : undefined;

/** The load's `attackerlevel`, when it is a whole level of 1 or more. */
export const servedLevel = (raw: unknown): number | undefined =>
  typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 1 ? raw : undefined;

/**
 * The load's `cellheight`, when it is a whole height of 0 or more; 0 otherwise,
 * which leaves every tower at its table range (`towerRange`).
 */
export const servedHeight = (raw: unknown): number =>
  typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 0 ? raw : 0;

/**
 * The target kind as the rules module spells it. The two agree by name, but a
 * Map Room 1 tribe, which the map hands over as `wild`, is the rules' `tribe`:
 * Flash's lower loot for a wild monster camp is Map Room 2's alone
 * (`BSTORAGE.as:77`, `:111`, `:117`). A Descent yard and a Moloch tribe of
 * the Inferno map and another player's Inferno yard (WP 3.5) are fought as Inferno yards (`docs/design/inferno.md` §2.4
 * "Yard kind"), as the server replays them.
 */
export const combatKind = (
  target: Pick<
    AttackTarget,
    "kind" | "mapversion" | "descentYard" | "infernoTribe" | "infernoPlayer" | "infernoRaid"
  >,
): CombatTargetKind =>
  target.descentYard !== undefined ||
  target.infernoTribe === true ||
  target.infernoPlayer === true ||
  target.infernoRaid === true
    ? "inferno"
    : target.kind === "wild" && target.mapversion === 1
      ? "tribe"
      : target.kind;

/** Housed monsters minus what has been flung, only the positive counts. */
const subtractRoster = (housed: Roster, flung: Roster): Roster => {
  const left: Record<string, number> = {};
  for (const [id, count] of Object.entries(housed)) {
    const remaining = count - (flung[id] ?? 0);
    if (remaining > 0) left[id] = remaining;
  }
  return left;
};

const rosterEmpty = (roster: Roster): boolean =>
  Object.values(roster).every((count) => count <= 0);

/** A drop refused while drops are paused (`AttackSession.holdDrops`); its message is the player's. */
export class DropsHeldError extends Error {
  constructor() {
    super("Reconnecting…");
    this.name = "DropsHeldError";
  }
}

/** A fling or bomb refused because the countdown has run out; its message is the player's. */
export class DropsClosedError extends Error {
  constructor() {
    super("Time is up: your monsters are pulling back.");
    this.name = "DropsClosedError";
  }
}

export class AttackSession {
  private target_: AttackTarget;
  readonly seed: number;

  private phase: AttackPhase = "idle";
  private endReason: AttackEndReason | null = null;
  private response: BaseLoadResponse | null = null;
  private battle_: Battle | null = null;
  private dropsHeld_ = false;
  private combatYard: CombatYard | null = null;
  private declareWar_: boolean;
  private countdownSeconds: number;
  private speed_: AttackSpeed = 1;
  /** Fractional target tick; the battle runs to its floor. */
  private targetTick = 0;
  /** Handed a gap of {@link CATCH_UP_GAP_SECONDS} or more that is not yet run ({@link catchingUp}). */
  private catchingUp_ = false;
  private readonly events: FlingEvent[] = [];
  private flung: Record<string, number> = {};
  /** Champion types flung so far this attack. */
  private readonly championsFlung = new Set<number>();
  /** Champion types called back with the Retreat champion button (#222). */
  private readonly championsRecalled = new Set<number>();
  private unusedTools = 0;
  /** Set by the first drop, bomb or siege; until then no automatic end applies (#79). */
  private acted = false;
  /**
   * A battle the server already fought, played back (issue #221's Watch):
   * the events still to apply, each at its own tick, and the tick the server
   * ran the battle to. Null for a battle the player fights.
   */
  private script: AttackEvent[] | null = null;
  private scriptEnd = 0;
  private scriptStamp_ = 0;
  /** {@link hold} keeps the clock still. */
  private held_ = false;
  /** {@link skipToEnd} is running the rest of a playback, slice by slice. */
  private skipping_ = false;
  /** The playback ended by skipping to it: nothing of its end was drawn. */
  private skipped_ = false;
  private readonly now: () => number;
  private readonly listeners = new Set<AttackSessionListener>();
  /** The last quarter-second the listeners heard about, to rate-limit `advance`. */
  private lastNotifiedQuarter = -1;
  private readonly playerLevel: number | undefined;
  private readonly clockFromFirstDrop: boolean;
  private readonly raid: boolean;
  private skins_: BattleSkins | null;
  private devKrampus: number;
  private readonly devFrost: { readonly attackers?: boolean; readonly defenders?: boolean };
  private readonly devWildChampions: boolean;
  private readonly devFrostmaw: { readonly throne?: boolean } | null;
  /** {@link AttackSessionOptions.raidSpawnsUntil}, 0 when absent. */
  private readonly raidSpawnsUntil: number;
  private readonly descentYard: number | undefined;
  /** The academy levels the battle is fought at: the load's, else the roster's. */
  private levels_: MonsterLevels;
  /** The Lab ranks the battle is fought at: the load's, else the roster's (issue #352). */
  private ranks_: MonsterRanks;

  constructor(options: AttackSessionOptions) {
    this.target_ = options.target;
    this.raid = options.raid ?? false;
    this.skins_ = options.skins ?? null;
    this.devKrampus = options.devKrampus ?? 0;
    this.devFrost = options.devFrost ?? {};
    this.devWildChampions = options.devWildChampions ?? false;
    this.devFrostmaw = options.devFrostmaw ?? null;
    this.raidSpawnsUntil = Math.max(0, Math.floor(options.raidSpawnsUntil ?? 0));
    // The option (the dev practice's `?descentYard`), else the Descent target's own yard.
    this.descentYard = options.descentYard ?? descentYardOf(options.target).descentYard;
    this.seed = options.seed ?? mintSeed();
    this.levels_ = options.target.roster.levels;
    this.ranks_ = options.target.roster.ranks ?? {};
    this.playerLevel = options.playerLevel;
    this.clockFromFirstDrop = options.clockFromFirstDrop ?? false;
    this.declareWar_ = options.declareWar ?? false;
    this.now = options.now ?? (() => performance.now());
    this.countdownSeconds = this.declareWar_
      ? DECLARE_WAR_COUNTDOWN_SECONDS
      : ATTACK_COUNTDOWN_SECONDS;
    // The load may have been handed over pre-fetched (View yard → Attack).
    if (options.target.load) this.load(options.target.load, options.declareWar);
  }

  /** What is attacked and with what; its army is the server's once loaded (`rosterServed`). */
  get target(): AttackTarget {
    return this.target_;
  }

  /* ── Lifecycle ──────────────────────────────────────────────────────── */

  /**
   * Builds the battle from the attack load's enemy yard. `idle` → `loaded`.
   *
   * The engine's yard is its own copy; the response is not mutated. Called at
   * most once — a second load is a programming error, since the fling log and
   * the seed belong to the first.
   */
  load(response: BaseLoadResponse, declareWar?: boolean): void {
    if (this.phase !== "idle") throw new Error("AttackSession: already loaded");
    this.response = response;
    // The army the server's replay will let this attack fling, not the map's copy of it.
    this.target_ = { ...this.target_, roster: rosterServed(this.target_.roster, response.attackerhoused) };
    this.declareWar_ = declareWar ?? false;
    this.countdownSeconds = this.declareWar_
      ? DECLARE_WAR_COUNTDOWN_SECONDS
      : ATTACK_COUNTDOWN_SECONDS;

    // A raid is fought on the player's own yard as a main yard (#226).
    // Moloch's raid on the Inferno yard (beta 11) on the Inferno's tables, as the server fought it.
    const kind = this.raid ? (this.target.infernoRaid ? "inferno" : "main") : combatKind(this.target);
    const buildingdata = response.buildingdata ?? {};
    const yard = buildEngineYard({
      buildingdata,
      buildinghealthdata: response.buildinghealthdata ?? null,
      resources: response.resources ?? null,
      kind,
      height: servedHeight(response.cellheight),
    });
    this.combatYard = toCombatYard({
      kind,
      buildingdata,
      buildinghealthdata: response.buildinghealthdata ?? null,
    });
    const playerLevel = this.playerLevel ?? servedLevel(response.attackerlevel);
    this.levels_ = servedAcademy(response.attackeracademy) ?? this.target.roster.levels;
    // The server freezes the ranks with the academy: a load that froze the
    // academy and sent no ranks means none are researched (issue #352).
    this.ranks_ =
      response.attackeracademy === undefined
        ? (this.target.roster.ranks ?? {})
        : servedRanks(response.attackerranks);
    const defence = battleDefence(parseDefenderForces(response.defenderforces));
    // The raid as `raidFight.ts` fights it: its seed, its hit limit, the
    // player's defence, the tick its last wave lands (the Trojan Horse's,
    // `trojanFight.ts`), and nothing of an attacker's.
    if (this.raid) {
      this.battle_ = keepDepartures(createBattle(yard, {
        seed: this.seed,
        ...defence,
        raid: true,
        // Only a wave's ranked Pokeys (`raidRanks`), as the server fought it.
        ranks: this.target.roster.ranks ?? {},
        ...(this.raidSpawnsUntil > 0 ? { raidSpawnsUntil: this.raidSpawnsUntil } : {}),
      }));
      this.phase = "loaded";
      this.notify();
      return;
    }
    // The Lab level of each siege weapon the attacker holds one of, as the
    // server's replay reads the same save (Inferno WP 6.8). None against an
    // Inferno yard, the Descent's included (`UI_TOP.as:289`).
    const siege = kind === "inferno" ? {} : siegeLevelsOf(this.target.roster.siege);
    const brukkarg = brukkargPowersOf(this.target.baseid);
    // Each attacker's departure kept for the drawing (bug #110, `attackerDepartures.ts`).
    this.battle_ = keepDepartures(createBattle(yard, {
      seed: this.seed,
      levels: this.levels_,
      ...(Object.keys(this.ranks_).length > 0 ? { ranks: this.ranks_ } : {}),
      ...(Object.keys(siege).length > 0 ? { siege } : {}),
      declareWar: this.declareWar_,
      ...(playerLevel === undefined ? {} : { playerLevel }),
      ...(this.descentYard === undefined ? {} : { descentYard: this.descentYard }),
      ...(this.devKrampus > 0 || this.devWildChampions ? { wildChampions: true } : {}),
      ...(this.devFrost.attackers ? { frostAttackers: true } : {}),
      ...(this.devFrost.defenders ? { frostDefenders: true } : {}),
      // The defence the server replays the battle against (issue #195).
      ...defence,
      // A Frostmaw yard (`frostmaw.ts`): the server's target says so; a dev practice may too.
      ...(this.target.frostmaw === true || this.devFrostmaw ? { frostmaw: true } : {}),
      // Brukkarg War's yards: their Twin Teslas, Burning Lasers and poison mist, as the server's replay has them.
      ...(brukkarg ? { brukkarg } : {}),
      // A Frostmaw yard's only champion is the Throne's: a dev practice without it has none.
      ...(this.devFrostmaw ? { defenderChampions: this.devFrostmaw.throne ? [devThroneKrampus()] : [] } : {}),
      // A Frostmaw yard's bunker monsters are frost (the server's defence says so; a dev practice copies it).
      ...(this.devFrostmaw ? { frostBunkers: true } : {}),
    }));
    this.phase = "loaded";
    this.notify();
  }

  /**
   * Starts the clock. `loaded` → `running`; a no-op in any other phase, and
   * while {@link AttackSessionOptions.clockFromFirstDrop} holds the clock for
   * the first drop.
   */
  start(): void {
    if (this.phase !== "loaded" || this.clockFromFirstDrop) return;
    this.phase = "running";
    this.notify();
  }

  /**
   * Holds the battle's clock while something plays before the fight (the
   * Trojan Horse's banner, or the Christmas present's): time handed over
   * meanwhile is let go, so the first wave still lands on its own tick, as the
   * server fought it.
   */
  hold(on: boolean): void {
    this.held_ = on;
  }

  /**
   * Advances the battle by a frame's worth of real time at the current speed.
   *
   * A battle the player fights spends at most `budgetMs` of engine time on
   * it ({@link catchUp}); what is left over is run by the next calls. The
   * default has no budget, so the whole delta is run at once.
   *
   * Listeners hear about it at most four times a battle-second, plus whenever
   * the phase changes, so a DOM panel is not rebuilt sixty times a second for
   * a countdown that changes once.
   */
  advance(deltaSeconds: number, budgetMs = Number.POSITIVE_INFINITY): void {
    const battle = this.battle_;
    if (this.phase !== "running" || !battle || this.held_) return;

    if (this.skipping_) {
      this.skipSlices(battle);
      return;
    }
    this.targetTick += Math.max(0, deltaSeconds) * TICKS_PER_SECOND * this.speed_;
    if (deltaSeconds >= CATCH_UP_GAP_SECONDS) this.catchingUp_ = true;
    // A replay runs each frame's delta whole, as it always has; a raid's
    // playback is driven by the wall clock (`battleWallClock.ts`) and so is
    // budgeted like a fought battle: a tab hidden for minutes hands it the
    // lot on its return (owner, 30 Nov 2026).
    if (this.script && !(this.raid && Number.isFinite(budgetMs))) this.runToTarget(battle);
    else this.catchUp(battle, budgetMs);

    if (this.catchingUp_ && this.owedTicks <= CATCH_UP_SLICE_TICKS) this.catchingUp_ = false;
    if (this.phase !== "running") return;
    const quarter = Math.floor((battle.tick / TICKS_PER_SECOND) * 4);
    if (quarter !== this.lastNotifiedQuarter) {
      this.lastNotifiedQuarter = quarter;
      this.notify();
    }
  }

  /**
   * Runs the battle to the target tick: the script's events due by then, each
   * at its own tick, then the battle itself, and checks for the end. A
   * playback never runs past the tick the server stopped at, however long a
   * frame was: the battle on screen is the server's to that tick, not beyond.
   */
  private runToTarget(battle: Battle): void {
    // Sixty frames of 1/60 s sum to 79.999…, not 80; the nudge keeps a whole
    // second of frames worth a whole second of ticks.
    this.runScriptTo(battle, Math.floor(this.targetTick + 1e-6));
  }

  /** {@link runToTarget} to a given tick: the script's events due by then, the battle, the end. */
  private runScriptTo(battle: Battle, target: number): void {
    this.playScriptTo(battle, target);
    if (this.phase !== "running") return;
    battle.runTo(
      this.script ? Math.min(target, Math.max(battle.tick, this.scriptEnd)) : target,
    );
    this.checkEnd(battle);
  }

  /**
   * Runs a battle the player fights toward the target tick in slices of
   * {@link CATCH_UP_SLICE_TICKS}, checking for the end after each, until it
   * gets there or `budgetMs` is spent (at least one slice always runs). What
   * the budget leaves is not dropped: the target stays ahead of the battle and
   * the next call carries on, as Flash's banked loops did (`GLOBAL.as:1229-1238`).
   * A scene that drives the clock from the wall can so hand it a long gap — a
   * tab that was hidden — without freezing the page.
   *
   * A raid's playback goes the same way, each slice through the script
   * ({@link runScriptTo}): its waves still go in at their own ticks and it
   * still stops where the server's fight did, so slicing changes when the
   * battle is computed, never what it is.
   */
  private catchUp(battle: Battle, budgetMs: number): void {
    const target = Math.floor(this.targetTick + 1e-6);
    const until = this.now() + budgetMs;
    // The Pit test page's fight looks for its end on every tick, so it stops on the same one at any speed.
    const slice = pitTestFight(this.target_) ? 1 : CATCH_UP_SLICE_TICKS;
    while (this.phase === "running" && battle.tick < target) {
      const from = battle.tick;
      const to = Math.min(target, from + slice);
      if (this.script) {
        this.runScriptTo(battle, to);
      } else {
        battle.runTo(to);
        this.checkEnd(battle);
      }
      if (battle.tick <= from || this.now() >= until) break;
    }
  }

  /**
   * How many ticks the battle is behind the time it has been handed: what a
   * budget left for the next calls ({@link catchUp}). 0 once caught up, and
   * whenever the battle is not running.
   */
  get owedTicks(): number {
    const battle = this.battle_;
    if (this.phase !== "running" || !battle) return 0;
    return Math.max(0, Math.floor(this.targetTick + 1e-6) - battle.tick);
  }

  /**
   * Whether the session is still running a gap it was handed at once (at
   * least {@link CATCH_UP_GAP_SECONDS}: a tab back from hidden or frozen),
   * a budget at a time. A raid's battle layer draws nothing meanwhile
   * (`AttackBattleLayer.raidCatchingUp`). False once within a slice of the
   * wall clock, and whenever the battle is not running.
   */
  get catchingUp(): boolean {
    return this.catchingUp_ && this.phase === "running";
  }

  /**
   * One frame of {@link skipToEnd}: slices of {@link SKIP_SLICE_TICKS} until
   * the playback ends or the frame's budget is spent, and at least one. The
   * slices change nothing about the battle, only when it is computed: each
   * event still goes in at its own tick, as in {@link advance}.
   */
  private skipSlices(battle: Battle): void {
    const until = this.now() + SKIP_FRAME_BUDGET_MS;
    do {
      this.targetTick = Math.floor(this.targetTick + 1e-6) + SKIP_SLICE_TICKS;
      this.runToTarget(battle);
    } while (this.phase === "running" && this.now() < until);
    if (this.phase === "running") this.notify();
  }

  /**
   * Skip to end on a playback (issue #362): runs what is left of the battle
   * without drawing it, a few slices a frame from {@link advance}, to where
   * the server stopped, then ends as playing it through would have. The
   * battle layer draws nothing while it runs and shows the yard as the battle
   * left it once it is over ({@link skipped}). A no-op on an attack the player
   * fights, or one that is over.
   */
  skipToEnd(): void {
    if (!this.script || !this.battle_ || this.phase === "ended" || this.phase === "idle")
      return;
    if (this.skipping_) return;
    if (this.phase === "loaded") this.phase = "running";
    this.skipping_ = true;
    this.notify();
  }

  /** Whether {@link skipToEnd} is running the rest of the battle. */
  get skipping(): boolean {
    return this.skipping_;
  }

  /** Whether the playback ended by {@link skipToEnd}, so nothing of its end was drawn. */
  get skipped(): boolean {
    return this.skipped_;
  }

  /**
   * Ends the attack by choice (§F7). Appends the `retreat` event, which the
   * engine turns into every attacking creep leaving the field, and ends the
   * session at once with reason `retreat`. Idempotent once ended.
   */
  retreat(): void {
    const battle = this.battle_;
    if (this.phase === "ended" || this.phase === "idle" || !battle) return;
    const event: FlingEvent = { kind: "retreat", t: battle.tick };
    battle.apply(event);
    this.events.push(event);
    this.end("retreat");
  }

  /**
   * Ends the attack where it stands because the player is leaving the attack
   * screen (issue #138): the battle stops at this tick with everything that
   * happened standing, as if it had ended there. Unlike {@link retreat} no
   * event is logged — the creeps are not called back, the clock simply stops.
   * Idempotent once ended.
   */
  leave(): void {
    if (this.phase === "ended" || this.phase === "idle" || !this.battle_) return;
    this.end("left");
  }

  /**
   * Calls one champion back (issue #222): Flash's "Retreat" on the
   * champion's own button (`CHAMPIONBUTTON.as:98-103`). Appends the
   * `championRetreat` event, which the engine turns into that champion
   * leaving the field with the health it has; the attack goes on. Returns
   * whether there was a champion of type `t` on the field to call back.
   */
  retreatChampion(t: number): boolean {
    const battle = this.battle_;
    if (!battle || this.phase === "ended" || this.phase === "idle") return false;
    if (!this.championsOnField(battle).includes(t)) return false;
    const event: FlingEvent = { kind: "championRetreat", t: battle.tick, c: t };
    battle.apply(event);
    this.events.push(event);
    this.championsRecalled.add(t);
    this.afterEvent(battle);
    return true;
  }

  /* ── Playback ───────────────────────────────────────────────────────── */

  /**
   * Plays back a battle the server already fought instead of taking the
   * player's drops (issue #221, Watch on an auto-attack). Each event is
   * applied at its own tick, exactly as the server's replay applied it
   * (`server/src/services/base/combat/abandonedAttack.ts`: run to the event,
   * apply it), so with the same seed, yard and levels the battle on screen is
   * the one the server landed. A retreat ends the playback as a Retreat ends
   * an attack; otherwise it ends where the server stopped, or earlier on the
   * session's own ends once nothing is left to play.
   *
   * @param events - The fought log's events, in its order.
   * @param endTick - The tick the server ran the battle to.
   */
  playScript(events: readonly AttackEvent[], endTick: number): void {
    this.script = events
      .map((event, at) => ({ event, at }))
      .sort((one, other) => one.event.t - other.event.t || one.at - other.at)
      .map(({ event }) => event);
    this.scriptEnd = Math.max(0, Math.floor(endTick));
    this.scriptStamp_ += 1;
  }

  /** Counts the scripts handed to {@link playScript}, so a watcher sees a new one. */
  get scriptStamp(): number {
    return this.scriptStamp_;
  }

  /**
   * The monster types the script still has to bring on, by a raid's waves or a
   * replay's flings: the battle layer fetches their sheets at once. A raid's
   * roster is empty, so without this a sheet was only asked for when its first
   * monster came out, and a Trojan Horse's Crabatrons and Project Xs (the last
   * and biggest sheets) fought as green squares while theirs downloaded.
   */
  scriptedMonsters(): string[] {
    const ids = new Set<string>();
    for (const event of this.script ?? []) {
      if (event.kind !== "raid" && event.kind !== "fling") continue;
      for (const [id, count] of Object.entries(event.monsters)) {
        if (count > 0) ids.add(id);
      }
    }
    return [...ids];
  }

  /** Which side is drawn in a skin ({@link AttackSessionOptions.skins}); null for none. */
  get skins(): BattleSkins | null {
    return this.skins_;
  }

  /**
   * Draws a side in a skin from now on, for a caller that learns it after the
   * session is made (a raid's tribe arrives with its waves). Creeps already on
   * the field keep the look they came out with.
   */
  setSkins(skins: BattleSkins | null): void {
    this.skins_ = skins;
  }

  /** Whether this session plays a wild monster raid on the player's own yard (#226). */
  get raiding(): boolean {
    return this.raid;
  }

  /** Whether this session plays a battle back rather than fighting one. */
  get playback(): boolean {
    return this.script !== null;
  }

  /** Applies every scripted event due by `target`, each at its own tick. */
  private playScriptTo(battle: Battle, target: number): void {
    const script = this.script;
    if (!script) return;
    while (script.length > 0 && script[0]!.t <= target) {
      const event = script.shift()!;
      battle.runTo(Math.max(0, Math.floor(event.t)));
      battle.apply(event);
      this.acted = true;
      // A raid's wave is the server's, never the player's: it stays out of the fling log.
      if (event.kind === "raid") {
        for (const [id, count] of Object.entries(event.monsters)) {
          if (count > 0) this.flung[id] = (this.flung[id] ?? 0) + count;
        }
        this.checkEnd(battle);
        if (this.phase !== "running") return;
        continue;
      }
      this.events.push(event);
      if (event.kind === "retreat") {
        this.end("retreat");
        return;
      }
      if (event.kind === "fling") {
        for (const [id, count] of Object.entries(event.monsters)) {
          if (count > 0) this.flung[id] = (this.flung[id] ?? 0) + count;
        }
        if (event.champion) this.championsFlung.add(event.champion.t);
      }
      if (event.kind === "championRetreat") this.championsRecalled.add(event.c);
      this.checkEnd(battle);
      if (this.phase !== "running") return;
    }
  }

  /* ── Events ─────────────────────────────────────────────────────────── */

  /**
   * Appends a fling: stamps the tick and the drop radius, hands it to the
   * battle, and spends the roster. Returns the event as logged.
   *
   * Refuses, by throwing, a count above what is still housed, a champion
   * {@link championBlock} refuses, an empty drop, or a drop after the attack
   * ended — each is a
   * caller's bug, not a player's, and the army panel clamps before it gets
   * here (§F2 "after a drop").
   */
  appendFling(input: FlingInput): FlingDrop {
    const battle = this.requireBeforeRetreat("fling");
    const remaining = this.remaining();
    let total = 0;
    for (const [id, count] of Object.entries(input.monsters)) {
      if (count < 0 || !Number.isInteger(count)) {
        throw new RangeError(`AttackSession: bad count ${count} for ${id}`);
      }
      if (count > (remaining[id] ?? 0)) {
        throw new RangeError(
          `AttackSession: ${count} ${id} exceeds the ${remaining[id] ?? 0} left`,
        );
      }
      total += count;
    }
    if (input.champion) {
      const blocked = this.championBlock(input.champion.t);
      if (blocked) {
        throw new Error(
          `AttackSession: champion ${input.champion.t} cannot be flung (${blocked})`,
        );
      }
    } else if (total === 0) {
      throw new RangeError("AttackSession: an empty fling");
    }

    // The champion's own bucket widens the zone too (`ATTACK.as:645-653`, #143).
    const bucket = flingCost(input, this.levels_);
    const event: FlingDrop = {
      kind: "fling",
      t: battle.tick,
      x: input.x,
      y: input.y,
      r: dropRadius(bucket),
      monsters: { ...input.monsters },
      ...(input.champion ? { champion: this.flungChampion(input.champion) } : {}),
    };
    battle.apply(event);
    this.events.push(event);
    if (this.devKrampus > 0) {
      // Dev only: Krampus lands with the first drop, kept out of the log.
      battle.apply({ ...event, monsters: {}, champion: { t: 6, l: this.devKrampus } });
      this.devKrampus = 0;
    }
    for (const [id, count] of Object.entries(input.monsters)) {
      if (count > 0) this.flung[id] = (this.flung[id] ?? 0) + count;
    }
    if (input.champion) this.championsFlung.add(input.champion.t);
    this.acted = true;
    this.afterEvent(battle);
    return event;
  }

  /**
   * A flung champion as the log records it: its type and level, the power
   * level (issue #202) and food-bonus rank its roster entry holds, which it
   * fights at and the server checks against the attacker's stored champion
   * (the food bonus adds the stats its cage card shows), and the Mode the
   * player picked (issue #220), which the server replays it in, its
   * learned habits or brain as the attack load froze it ({@link servedMind}),
   * and the health the attack load froze it at ({@link servedHealth}).
   * Krallen carries `aura` while her Krallen Hunt loot aura runs at the
   * attack load's clock ({@link krallenAuraRuns}); the server stamps its own.
   */
  private flungChampion(champion: NonNullable<FlingInput["champion"]>): {
    t: number;
    l: number;
    pl?: number;
    fb?: number;
    s?: ChampionStance;
    aura?: boolean;
  } & FlungMind & { hp?: number } {
    const entry = this.target.roster.champions.find((owned) => owned.t === champion.t);
    const pl = Number(entry?.pl);
    const fb = Number(entry?.fb);
    // Krallen has no Mode (patch 8.7): her log carries none, whatever was picked.
    const stance = flungStance(champion.t, isChampionStance(champion.s) ? champion.s : undefined);
    const mind = servedMind(this.response?.attackerbrains, champion.t, stance);
    const hp = servedHealth(this.response?.attackerhealth, champion.t);
    return {
      t: champion.t,
      l: champion.l,
      ...(Number.isInteger(pl) && pl > 0
        ? { pl: Math.min(pl, championMaxPower(championByType(champion.t) ?? "")) }
        : {}),
      ...(Number.isInteger(fb) && fb > 0 ? { fb: Math.min(fb, CHAMPION_MAX_FOOD_BONUS) } : {}),
      ...(stance ? { s: stance } : {}),
      ...mind,
      ...(hp !== null ? { hp } : {}),
      ...(krallenAuraRuns(entry, this.response?.currenttime) ? { aura: true } : {}),
    };
  }

  /** Appends a resource bomb at the current tick and hands it to the battle. */
  appendBomb(input: BombInput): BombDrop {
    const battle = this.requireBeforeRetreat("bomb");
    const event: BombDrop = {
      kind: "bomb",
      t: battle.tick,
      x: input.x,
      y: input.y,
      id: input.id,
    };
    battle.apply(event);
    this.events.push(event);
    this.acted = true;
    this.afterEvent(battle);
    return event;
  }

  /**
   * Appends a siege weapon at the current tick. The battle fights the Decoy,
   * the Vacuum or the Jars at the attacker's Siege Lab level, read off the
   * roster's `siege` stock at load (`BattleOptions.siege`, Inferno WP 6.5 to
   * 6.8); a weapon the attacker holds none of does nothing.
   */
  appendSiege(input: SiegeInput): Extract<FlingEvent, { kind: "siege" }> {
    const battle = this.requireLive("siege");
    const event = {
      kind: "siege" as const,
      t: battle.tick,
      x: input.x,
      y: input.y,
      weapon: input.weapon,
    };
    battle.apply(event);
    this.events.push(event);
    this.acted = true;
    this.afterEvent(battle);
    return event;
  }

  /**
   * How many bombs and siege weapons the attacker could still use, reported
   * by the pickers (WP4). While it is above zero the attack does not end as
   * `exhausted` on an empty field, because there is still something to send
   * (§F6). Zero until something reports otherwise.
   */
  setUnusedTools(count: number): void {
    const next = Math.max(0, Math.floor(count));
    if (next === this.unusedTools) return;
    this.unusedTools = next;
    if (this.battle_) this.checkEnd(this.battle_);
    this.notify();
  }

  /* ── Speed ──────────────────────────────────────────────────────────── */

  /**
   * Sets the battle speed. 4x is a playback's alone (issue #362): an attack
   * the player fights keeps 1x and 2x, and asking it for 4x does nothing.
   */
  setSpeed(speed: AttackSpeed): void {
    if (speed === this.speed_) return;
    if (!this.speeds.includes(speed)) return;
    this.speed_ = speed;
    this.notify();
  }

  get speed(): AttackSpeed {
    return this.speed_;
  }

  /** The speeds this session offers: a playback's, or an attack's. */
  get speeds(): readonly AttackSpeed[] {
    return this.script ? PLAYBACK_SPEEDS : fightSpeeds(this.target_);
  }

  /**
   * The attacker's academy levels the battle is fought at: the attack load's
   * frozen copy once loaded (issue #201, {@link servedAcademy}), the roster's
   * until then.
   */
  get levels(): MonsterLevels {
    return this.levels_;
  }

  /** The Monster Lab ranks the battle is fought at (issue #352), {@link servedRanks} once loaded. */
  get ranks(): MonsterRanks {
    return this.ranks_;
  }

  /**
   * What one fling may carry: the room the attack load served
   * (`flingroom`, patch 10.1: the attacker's Flinger level), else the one
   * the target's roster set (a Descent's or Moloch tribe's Flinger), else
   * 2,250 (`flingerPayload`: the Wild Monster Baiter, Watch, an older server).
   */
  get flingRoom(): number {
    return (
      servedFlingRoom(this.response?.flingroom) ?? this.target.roster.flingCapacity ?? flingerPayload()
    );
  }

  /* ── Reading ────────────────────────────────────────────────────────── */

  /** Whether the attack is over; {@link state}'s phase without building the rest. */
  get ended(): boolean {
    return this.phase === "ended";
  }

  /** Why the attack ended, or null while it runs; {@link state}'s `endReason` without the rest. */
  get endedBy(): AttackEndReason | null {
    return this.endReason;
  }

  /**
   * Pauses (or resumes) new drops, bombs and siege weapons: each is refused
   * with a {@link DropsHeldError} until released. The checkpoint package holds
   * them while the server has not confirmed its record of the attack for a
   * while (`plugins/checkpoint.ts`), so a player who cuts the connection
   * cannot go on dropping where the server cannot see it, then close the tab
   * and have the unseen part undone. The battle itself runs on.
   */
  holdDrops(held: boolean): void {
    this.dropsHeld_ = held;
  }

  /** Whether new drops are paused ({@link holdDrops}). */
  dropsHeld(): boolean {
    return this.dropsHeld_;
  }

  /** The running battle, or null before {@link load}. */
  battle(): Battle | null {
    return this.battle_;
  }

  /** The attack load the enemy yard was built from, or null before {@link load}. */
  attackLoad(): BaseLoadResponse | null {
    return this.response;
  }

  /**
   * The fling log as it stands: the §3.10 shape, resent in full on every save.
   * `championRoom` tells the server this page puts a picked champion into the
   * Flinger first (`Bucket.reserved`), so it holds every fling to that rule.
   */
  flingLog(): FlingLog {
    // The mark stays out of the shared rules' `FlingLog`, whose bytes set the
    // rules version stored defence replays are stamped with.
    const log: FlingLog & { readonly championRoom: 1 } = {
      v: 1,
      seed: this.seed,
      events: [...this.events],
      championRoom: 1,
    };
    return log;
  }

  /**
   * Whether the player has done anything yet: a drop, a bomb or a siege
   * weapon. Until then no automatic end applies, and an attack that ends
   * anyway (the countdown, or a Retreat) has nothing worth saving (#79).
   */
  hasActed(): boolean {
    return this.acted;
  }

  /** Housed monsters in range minus what has been flung. */
  remaining(): Roster {
    return subtractRoster(this.target.roster.monsters, this.flung);
  }

  /**
   * Each flung champion's health as the save should report it, by type; empty
   * when none was flung.
   *
   * The engine's figure is 0 only for a death; a champion that retreated or
   * walked home keeps the health it left with (`engine.ts` `step`), which is
   * what `attackerchampion` writes back over the attacker's stored champion.
   */
  championsHpAfter(): Readonly<Record<number, number>> {
    return this.championsHpOf(this.battle_?.state() ?? null);
  }

  /**
   * The attacker's report rows (issue #22): each monster type and champion
   * sent, born on the field and lost. Empty before the battle starts.
   */
  attackersAfter(): BattleState["attackers"] {
    return this.battle_?.state().attackers ?? [];
  }

  /**
   * Whether the champion of type `t` fights with Krallen's loot aura: her
   * Krallen Hunt aura running at the attack load's clock, at any level
   * (`krallenAuraActive`). For the army row's sign; the fight reads the
   * log's `aura`, which the server stamps itself.
   */
  hasLootAura(t: number): boolean {
    const entry = this.target.roster.champions.find((owned) => owned.t === t);
    return krallenAuraActive(entry, this.response?.currenttime);
  }

  /**
   * Why the champion of type `t` cannot be sent now, or null when it can.
   *
   * Flash's rule (`client/scripts/UI_TOP.as:328-356`): the army list offers
   * the first healthy, active ordinary champion in the save's order and skips
   * any other ("User is initializing combat with more than one normal
   * champ."), and offers Krallen, type 5, on top of it. Each offered champion
   * has its own `Send`, disabled for good once it is flung
   * (`CHAMPIONBUTTON.as:65-70`, `CREEPS._flungGuardian`, cleared only when the
   * attack is torn down, `CREEPS.as:353-355`). So one ordinary champion and
   * Krallen may both fight in one attack, each sent once, and a dead or
   * retreated champion does not free its slot.
   */
  championBlock(t: number): ChampionBlockReason | null {
    const champions = this.target.roster.champions;
    const entry = champions.find((champion) => champion.t === t);
    if (!entry) return "unknown";
    if ((servedHealth(this.response?.attackerhealth, t) ?? entry.hp) <= 0) return "hurt";
    if (entry.status !== 0) return "away";
    if (this.championsFlung.has(t)) return "flung";
    if (t === KRALLEN_TYPE) return null;
    for (const flung of this.championsFlung) {
      if (flung !== KRALLEN_TYPE) return "oneChampion";
    }
    const offered = champions.find(
      (champion) => champion.t !== KRALLEN_TYPE && champion.hp > 0 && champion.status === 0,
    );
    return offered?.t === t ? null : "oneChampion";
  }

  /** Whether any champion could still be sent. */
  championAvailable(): boolean {
    return this.target.roster.champions.some(
      (champion) => this.championBlock(champion.t) === null,
    );
  }

  state(): AttackSessionState {
    const battle = this.battle_;
    const battleState: BattleState | null = battle ? battle.state() : null;
    const tick = battleState?.tick ?? 0;
    const elapsed = tick / TICKS_PER_SECOND;
    const remainingSeconds = Math.max(0, this.countdownSeconds - elapsed);
    const hardStopSeconds = Math.max(
      0,
      this.countdownSeconds + RETREAT_GRACE_SECONDS - elapsed,
    );
    return {
      phase: this.phase,
      endReason: this.endReason,
      tick,
      elapsedSeconds: elapsed,
      countdownSeconds: this.countdownSeconds,
      remainingSeconds,
      hardStopSeconds,
      declareWar: this.declareWar_,
      speed: this.speed_,
      damagePercent: battleState ? this.damageOf(battleState) : 0,
      buildingsDestroyed: battleState ? this.destroyedOf(battleState) : 0,
      loot: battleState?.loot ?? { r1: 0, r2: 0, r3: 0, r4: 0 },
      defenderLoss: battleState?.defenderLoss ?? { r1: 0, r2: 0, r3: 0, r4: 0 },
      creepsFlung: battleState?.creepsFlung ?? 0,
      creepsAlive: battleState?.creepsAlive ?? 0,
      creepsKilled: battleState?.creepsKilled ?? 0,
      remaining: this.remaining(),
      championAvailable: this.championAvailable(),
      championsHp: this.championsHpOf(battleState),
      // An ended attack has nobody left out there to call back (#308).
      championsOnField: battle && this.phase !== "ended" ? this.championsOnField(battle) : [],
      unusedTools: this.unusedTools,
      acted: this.acted,
      eventCount: this.events.length,
    };
  }

  /**
   * Hears about every change. Returns the unsubscribe. The listener is not
   * called on subscribe; read {@link state} for the opening picture.
   */
  subscribe(listener: AttackSessionListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /* ── Internals ──────────────────────────────────────────────────────── */

  /** The player's champions still fighting, by type, in the order they were flung. */
  private championsOnField(battle: Battle): number[] {
    if (this.championsFlung.size === 0) return [];
    const ids = new Set<string>();
    for (const creep of battle.creeps()) {
      if (creep.champion && !creep.friendly && creep.hp > 0) ids.add(creep.monsterId);
    }
    return [...this.championsFlung].filter((t) => {
      const id = championByType(t);
      return id !== undefined && ids.has(id) && !this.championsRecalled.has(t);
    });
  }

  /** The engine's per-id champion health, re-keyed by type for the save. */
  private championsHpOf(battleState: BattleState | null): Record<number, number> {
    const byType: Record<number, number> = {};
    for (const t of this.championsFlung) {
      const id = championByType(t);
      const hp = id === undefined ? undefined : battleState?.championsHp[id];
      byType[t] = hp ?? 0;
    }
    return byType;
  }

  /** {@link requireLive} for a fling or a bomb: the engine takes neither once the countdown is over. */
  private requireBeforeRetreat(what: string): Battle {
    const battle = this.requireLive(what);
    if (battle.tick >= this.countdownSeconds * TICKS_PER_SECOND) throw new DropsClosedError();
    return battle;
  }

  private requireLive(what: string): Battle {
    const battle = this.battle_;
    if (!battle || this.phase === "idle") throw new Error(`AttackSession: ${what} before load`);
    if (this.phase === "ended")
      throw new Error(`AttackSession: ${what} after the attack ended`);
    // Nothing new while the server's record of the attack is out of date (see `holdDrops`).
    if (this.dropsHeld_) throw new DropsHeldError();
    // An input layer that fires before the scene's start() starts the clock.
    if (this.phase === "loaded") this.phase = "running";
    return battle;
  }

  private afterEvent(battle: Battle): void {
    this.checkEnd(battle);
    this.notify();
  }

  /** The felled buildings "N of M" counts: no walls, as `countedBuildings` leaves them out of M. */
  private destroyedOf(battleState: BattleState): number {
    const yard = this.combatYard;
    return yard ? felledCount(yard, battleState.destroyedIds) : battleState.destroyedIds.length;
  }

  private damageOf(battleState: BattleState): number {
    return this.damageFor(battleState.health, battleState.firedTraps);
  }

  /**
   * `damagePercent()` over the enemy yard for a health map other than the
   * engine's: the battle layer's, which holds back what a bomb's particles
   * have not brought down yet (#148). Changes nothing.
   */
  damageFor(health: Readonly<Record<string, number>>, firedTraps: readonly number[]): number {
    const yard = this.combatYard;
    if (!yard) return 0;
    return damagePercent(yard, health, new Set(firedTraps));
  }

  /** Session policy runs only after complete engine steps/events. */
  private checkEnd(battle: Battle): void {
    if (this.phase !== "running") return;
    const nothingToSend = this.script
      ? this.script.length === 0
      : rosterEmpty(this.remaining()) && !this.championAvailable() && this.unusedTools === 0;
    const playbackEnded = (this.raid || !!this.script) &&
      (this.script?.length ?? 0) === 0 && battle.tick >= this.scriptEnd;
    const reason = sessionEnd(battle.endFacts(), battle.over(), this.acted,
      nothingToSend, !!this.raid, playbackEnded);
    if (reason) this.end(reason);
  }

  private end(reason: AttackEndReason): void {
    if (this.phase === "ended") return;
    this.phase = "ended";
    this.endReason = reason;
    if (this.skipping_) {
      this.skipping_ = false;
      this.skipped_ = true;
    }
    this.notify();
  }

  private notify(): void {
    if (this.listeners.size === 0) return;
    const snapshot = this.state();
    for (const listener of this.listeners) listener(snapshot);
  }
}
