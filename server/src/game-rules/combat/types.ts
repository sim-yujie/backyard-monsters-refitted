import { hpLadder, maxHp, outpostHarvesterStock } from "./stats.js";
import type { BrainWeights } from "./brain.js";
import type { HabitWeights } from "./habits.js";
import type { ChampionStance } from "./stance.js";

/**
 * The shapes the Phase A bound model and the Phase B replay are written over.
 *
 * Two trees build these: the server's `attackContext.ts` out of a stored `Save`
 * row and a posted body, and the web client's Wild Monster Baiter out of a
 * `/base/load` response. Neither shape is spelled here — a save is JSON from a
 * Flash client this server cannot patch, and the shared module may import
 * nothing outside itself (`docs/design/server-combat.md` §3.2) — so the fields
 * are the ones both already read, and {@link toCombatYard} is the one place the
 * two absences that actually mean something are resolved: a missing `l` is
 * level 1 and a missing health entry is full health
 * (`client/scripts/BFOUNDATION.as:2975-2977`, `:3025`).
 *
 * Everything here is data. The rules live in `damagePercent.ts` and
 * `potential.ts`; the engine's own state lives in `engine.ts`.
 */

/* ── Resources ────────────────────────────────────────────────────────────── */

/** The four resources a yard holds, in the order every save spells them. */
export const RESOURCE_KEYS = ["r1", "r2", "r3", "r4"] as const;

/** `r1` twigs, `r2` pebbles, `r3` putty, `r4` goo. */
export type ResourceKey = (typeof RESOURCE_KEYS)[number];

/** One figure per resource: a pool, a delta, a cap or a bound. */
export type ResourceAmounts = Record<ResourceKey, number>;

/** Zero of each resource. */
export const noAmounts = (): ResourceAmounts => ({ r1: 0, r2: 0, r3: 0, r4: 0 });

/**
 * A number out of a save, with the client's tolerance for a string.
 *
 * Flash writes some numbers as strings and the server has always taken them
 * either way; anything unreadable is 0 rather than `NaN`, because a `NaN` in a
 * bound would compare false against every check and wave the save through.
 */
export const numberOf = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Reads `r1..r4` out of anything a save carries them on. */
export const amountsOf = (blob: unknown): ResourceAmounts => {
  const source = (blob ?? {}) as Record<string, unknown>;
  return {
    r1: numberOf(source.r1),
    r2: numberOf(source.r2),
    r3: numberOf(source.r3),
    r4: numberOf(source.r4),
  };
};

/* ── The yard ─────────────────────────────────────────────────────────────── */

/**
 * The fields of one `buildingdata` entry the combat rules read.
 *
 * The same subset `web/src/game/yard/yardModel.ts` reads, minus everything
 * that only decides how a building is drawn. An index signature is kept because
 * the real record carries two dozen more keys and a caller should be able to
 * hand the parsed entry straight in.
 */
export interface CombatBuildingData {
  /** Yard units, origin at the plot centre. */
  readonly X?: unknown;
  readonly Y?: unknown;
  /** Building type id. */
  readonly t?: unknown;
  readonly id?: unknown;
  /** Level. Absent means 1 (`BFOUNDATION.as:2975-2977`, `:3043-3048`). */
  readonly l?: unknown;
  /** Fortification level, 0 when absent. */
  readonly fort?: unknown;
  /** Current health. Absent means full (`:3025`). */
  readonly hp?: unknown;
  /** Harvester: units banked in the building's own buffer. */
  readonly st?: unknown;
  /** Seconds left on the initial build; present means level 0. */
  readonly cB?: unknown;
  /** Seconds left on an upgrade; a tower cannot fire while it runs. */
  readonly cU?: unknown;
  /** Seconds left on a fortification; a tower cannot fire while it runs. */
  readonly cF?: unknown;
  readonly [key: string]: unknown;
}

/** `buildingdata`, keyed by building id as a string. */
export type CombatBuildingDataMap = Readonly<Record<string, CombatBuildingData>>;

/** `buildinghealthdata`: current health keyed by building id. */
export type BuildingHealthMap = Readonly<Record<string, number>>;

/**
 * What kind of yard is being attacked: a player's main yard, a player's Map
 * Room 2 outpost (cell `b` 3), a Map Room 2 wild monster camp (cell `b` 1), a
 * Map Room 1 tribe, or an Inferno yard (a player's, or a Moloch tribe's on the
 * Inferno map), which loads with `EnumYardType.INFERNO_YARD` and so reads the
 * Inferno props table (`client/scripts/GLOBAL.as:718-719`,
 * `com/monsters/maproom_inferno/PlayerHandler.as:333`).
 *
 * It decides whether `destroyed` exists: `BASE.SaveB` writes it only for a
 * wild monster camp or an outpost (`client/scripts/BASE.as:3297-3308`); a main
 * yard never carries one. It also decides storage loot: a camp's hits draw
 * half and its falls are capped lower, and a camp's or a tribe's hits give a
 * fifth (`stats.ts`, `storageScalar`, `storageFallLoot`).
 */
export type CombatTargetKind = "main" | "outpost" | "wild" | "tribe" | "inferno";

/** One building, as the rules see it. */
export interface CombatBuilding {
  readonly id: number;
  readonly type: number;
  /** 1 or more once built; 0 while the initial build is still counting down. */
  readonly level: number;
  /** Yard units. */
  readonly x: number;
  readonly y: number;
  readonly fortification: number;
  /** `maxHp(type, level, kind)`, 0 for a type with no health ladder. */
  readonly maxHp: number;
  /** Health at the reference point: the stored map, or full when it has none. */
  readonly hp: number;
  /**
   * A harvester's banked buffer, which loot can also draw from: `st`, or on
   * an outpost the buffer an attack gives it (`stats.ts` `outpostHarvesterStock`).
   */
  readonly banked: number;
  /**
   * A trap that has already fired, or a type 53 past its expiry.
   *
   * Either one contributes to neither side of the damage percentage
   * (`BFOUNDATION.as:437-441`), so the two are one flag: what the sum cares
   * about is that the building is no longer counted, not why.
   */
  readonly spent: boolean;
}

/** The defender's yard at the reference point, plus what it is. */
export interface CombatYard {
  readonly kind: CombatTargetKind;
  /** Sorted by id, so every iteration over a yard is in one order (§3.4). */
  readonly buildings: readonly CombatBuilding[];
  /** The same buildings by id, for the health rules' lookups. */
  readonly byId: ReadonlyMap<number, CombatBuilding>;
}

/** What {@link toCombatYard} is handed. */
export interface CombatYardInput {
  readonly kind?: CombatTargetKind;
  readonly buildingdata?: CombatBuildingDataMap | null;
  readonly buildinghealthdata?: BuildingHealthMap | null;
  /** Ids whose trap has fired or whose type 53 has expired. */
  readonly spent?: Iterable<number>;
}

/**
 * A building's level, with the client's two defaults.
 *
 * `Export` omits the level when it is 1, and a building under its initial build
 * is level 0 with `cB` counting down (`BFOUNDATION.as:2975-2977`, `:3043-3048`).
 */
const levelOf = (data: CombatBuildingData): number => {
  const level = Math.floor(numberOf(data.l));
  if (level > 0) return level;
  return data.l === undefined && data.cB === undefined ? 1 : Math.max(0, level);
};

/**
 * Builds the yard the rules read out of a save's two building maps.
 *
 * One function rather than one per tree, because the two absences it resolves
 * are the two a reimplementation gets wrong: a level that is not written when
 * it is 1, and a health entry that is not written when the building is whole.
 * A yard built two ways would give the server and the Baiter two different
 * damage percentages for the same battle, which is the one thing
 * `docs/design/server-combat.md` §3.2 exists to prevent.
 */
export const toCombatYard = (input: CombatYardInput): CombatYard => {
  const health = input.buildinghealthdata ?? {};
  const kind = input.kind ?? "main";
  const spent = new Set(input.spent ?? []);
  const buildings: CombatBuilding[] = [];

  for (const [key, data] of Object.entries(input.buildingdata ?? {})) {
    if (!data || typeof data !== "object") continue;

    const id = Math.floor(numberOf(data.id ?? key));
    const type = Math.floor(numberOf(data.t));
    const level = levelOf(data);
    const ceiling = maxHp(type, level, kind);
    const reported = health[String(id)];
    const stored = reported === undefined ? numberOf(data.hp ?? ceiling) : numberOf(reported);

    // A type with no ladder reads 0 either way; clamping keeps a stored map
    // that outran a downgrade from making a building healthier than it is.
    const hp = hpLadder(type, kind).length === 0 ? 0 : Math.max(0, Math.min(ceiling, stored));

    buildings.push({
      id,
      type,
      level,
      x: numberOf(data.X),
      y: numberOf(data.Y),
      fortification: Math.max(0, Math.floor(numberOf(data.fort))),
      maxHp: ceiling,
      hp,
      banked:
        kind === "outpost"
          ? outpostHarvesterStock(type, level, hp, ceiling)
          : Math.max(0, numberOf(data.st)),
      spent: spent.has(id),
    });
  }

  buildings.sort((one, other) => one.id - other.id);

  return {
    kind,
    buildings,
    byId: new Map(buildings.map((building) => [building.id, building])),
  };
};

/* ── The roster ───────────────────────────────────────────────────────────── */

/** Monster counts keyed by the id a roster spells (`C1`, `IC7`, …). */
export type Roster = Readonly<Record<string, number>>;

/** Academy levels keyed by monster id; an absent id is level 1. */
export type MonsterLevels = Readonly<Record<string, number>>;

/**
 * The attacker's champion while it is on the field.
 *
 * An attack may field one ordinary champion plus Krallen (`docs/design/server-combat.md`
 * §3.10, issue #74); this context carries one, which the damage bound will need
 * to widen to both once the audit reads champions. Matched to the stored entry
 * by `t` and read at its stored level, never the reported one.
 */
export interface ChampionOnField {
  /** `G1`..`G5`, the id the stat table is keyed by. */
  readonly id: string;
  readonly level: number;
  /** 0 to 3; it gates the abilities (`champions/Krallen.as:25`). */
  readonly powerLevel: number;
  /** The food-bonus rank, 0 to 3; it indexes the `bonus*` ladders (`ChampionBase.as:123-155`). */
  readonly foodBonus?: number;
  /**
   * Krallen's loot aura was earned and running when the attack began
   * (`champions.ts`, `hasLootAura`).
   */
  readonly lootAura?: boolean;
}

/** One entry of a `champion` or `attackerchampion` list (`ChampionSchema.ts`). */
export interface ChampionEntry {
  /** Champion type, 1 to 5. */
  readonly t: number;
  readonly hp: number;
  /** Evolution level. */
  readonly l: number;
  readonly ft: number;
  readonly fd: number;
  readonly fb: number;
  /** Power level. */
  readonly pl: number;
  /** 0 active, 1 frozen, 2 juiced. */
  readonly status: number;
  readonly nm?: string;
  readonly [key: string]: unknown;
}

/* ── The attack context ───────────────────────────────────────────────────── */

/**
 * The attacker's pool, caps and standing, which the loot rules of §2.4 read.
 *
 * `caps` is `storageCap(A)` per resource — one figure repeated today, because
 * the server's cap is not per resource — already raised by Krallen's `buffs`
 * when she is on the field (`client/scripts/ATTACK.as:696-702`).
 */
export interface AttackerStanding {
  readonly pool: ResourceAmounts;
  readonly caps: ResourceAmounts;
  /** Player level, for the low-level loot bonus (`ATTACK.as:678-680`). */
  readonly playerLevel: number;
  /** `A.catapult`; 0 when the attacker owns none, so no bomb is available. */
  readonly catapultLevel: number;
  /** True when `A.siege` holds a Vacuum (§6, item 4). */
  readonly hasVacuum: boolean;
}

/**
 * Everything one attack save's rules are read against (§2.1).
 *
 * Derived once by the server's `attackContext.ts` before the audit runs, and by
 * the Baiter from the roster the player chose. Every field is already resolved:
 * the bound model does no lookups of its own and touches no clock.
 */
export interface AttackContext {
  /** `session.startedat` (`services/base/attackSession.ts:48-49`). */
  readonly startedAt: number;
  /** The server clock at the moment the save arrived, in unix seconds. */
  readonly now: number;
  /** `clamp(now - startedAt, 0, 540)`: Declare War plus the retreat grace. */
  readonly elapsedAttack: number;
  /** The seconds this save covers, `clamp(now - max(savetime, startedAt), …)`. */
  readonly elapsedSave: number;
  /** Academy levels, clamped as the client clamps (`CREATURES.as:75-81`). */
  readonly levels: MonsterLevels;
  /** Cumulative counts out of the attacker's cells this attack (§2.1). */
  readonly flung: Roster;
  /** The attacker's champion on the field, or null. */
  readonly champion: ChampionOnField | null;
  /**
   * Every champion the attacker has on the field, when there may be two (an
   * ordinary one and Krallen, issue #74); read instead of {@link champion}
   * when present.
   */
  readonly champions?: readonly ChampionOnField[];
  /** The defender's yard, countdowns advanced to `now` by `referenceYard`. */
  readonly yard: CombatYard;
  readonly attacker: AttackerStanding;
}

/**
 * The constants the bound model reads, a subset of `CombatConfig.ts` (§3.6).
 *
 * Passed in rather than imported so the module stays free of the server's
 * config, and so the Baiter can show a player what a nudge to one of them would
 * have refused. The defaults are {@link COMBAT_TOLERANCES}.
 */
export interface CombatTolerances {
  /** §2.3: the slack on the damage bound is 1%, never below this. */
  readonly damageSlackMin: number;
  readonly damageSlackFraction: number;
  /** §2.4: the most an attacker may gain over what the defender lost. */
  readonly lootGainRatio: number;
  /** §2.4: the largest looting multiplier against lootable damage. */
  readonly lootMultMax: number;
  /** §6 item 4: the Vacuum's untraced bonus, as a doubling of the allowance. */
  readonly vacuumLootSlack: number;
  /** §2.2: the points `damage` may differ by before it is a mismatch. */
  readonly damageTolerance: number;
}

/** The plan's figures (§3.6), so a caller may pass nothing and still be right. */
export const COMBAT_TOLERANCES: CombatTolerances = {
  damageSlackMin: 1000,
  damageSlackFraction: 0.01,
  lootGainRatio: 1.6,
  lootMultMax: 5,
  vacuumLootSlack: 2,
  damageTolerance: 1,
};

/* ── The verdict ──────────────────────────────────────────────────────────── */

/** Every rule the combat audit can report, as it appears on the wire (§3.9). */
export type CombatRule =
  | "malformed"
  | "unknownBuilding"
  | "healthRose"
  | "trapState"
  | "damageMismatch"
  | "destroyedMismatch"
  | "damageBudget"
  | "damageWithoutMonsters"
  | "lootExceedsLoss"
  | "lootExceedsDamage"
  | "lossExceedsPool"
  | "lootOverCap"
  | "bombSpend"
  | "attackerChampionMutated"
  | "rosterGrew"
  | "siegeGrew"
  | "defenderRosterGrew"
  | "championMutated"
  | "foreignKey"
  | "replayMismatch"
  | "replayTimeout";

/** One thing an attack save could not explain (§3.8). */
export interface CombatViolation {
  readonly rule: CombatRule;
  /** Building ids, the first {@link MAX_LISTED}. */
  readonly ids?: number[];
  readonly detail?: Record<string, unknown>;
  /**
   * Whether this rule refuses the save in `reject` mode.
   *
   * Decided by the rule and never by the mode, so one verdict serves both and
   * the log line can say which violations *would* have refused (§3.8).
   */
  readonly enforced: boolean;
}

/**
 * How many ids one violation lists.
 *
 * A forged save can name every building in a 575-entry yard; the log line and
 * the error body both want the evidence, not the census.
 */
export const MAX_LISTED = 20;

/** `ids` for a violation, trimmed and sorted so two runs read alike. */
export const listed = (ids: Iterable<number>): number[] =>
  [...ids].sort((one, other) => one - other).slice(0, MAX_LISTED);

/**
 * A reason the save is not readable at all, refused as a 400 rather than a 409.
 *
 * Only a broken or forged client sends one, so it never reaches the violation
 * list: the audit throws before it is worth bounding anything (§3.9).
 */
export interface MalformedIssue {
  /** What was wrong, in the words the error body carries. */
  readonly issue: string;
  readonly detail?: Record<string, unknown>;
}

/**
 * A blob the rules do not model, passed through rather than parsed.
 *
 * The defender's `monsters` carries housing, bunkers and hatchery state in a
 * shape the server treats as opaque (`docs/server-api.md:784`); the audit
 * clamps the counts it understands and copies the rest, so the type says only
 * that it is an object.
 */
export type CombatBlob = Readonly<Record<string, unknown>>;

/** The fields the server works out for itself rather than storing what arrived. */
export interface CombatDerived {
  /** `min(stored, submitted)` per id, only the ids below full (§2.2). */
  readonly health: BuildingHealthMap;
  /** The sum over the derived health (§2.2). */
  readonly damage: number;
  /** Wild monster camps and outposts only; undefined elsewhere. */
  readonly destroyed: 0 | 1 | undefined;
  /** Gains capped at the attacker's storage, bomb spend preserved (§2.4). */
  readonly attackloot: ResourceAmounts;
  /** The stored entries with `hp = min(stored, sent)` (§2.5). */
  readonly attackerChampion: readonly ChampionEntry[];
  /** The stored blob with every housed count at `min(stored, sent)` (§2.6). */
  readonly defenderMonsters: CombatBlob;
  /** Outside Map Room 2 only; the client sends none within it (§2.5). */
  readonly attackCreatures: CombatBlob | undefined;
}

/** What one audited attack save came to (§3.8). */
export interface CombatVerdict {
  readonly violations: readonly CombatViolation[];
  readonly derived: CombatDerived;
  readonly context: {
    readonly elapsedAttack: number;
    readonly elapsedSave: number;
    readonly flung: Roster;
    readonly potential: number;
    readonly drop: number;
  };
}

/* ── Phase B: the fling log and the replay outcome ────────────────────────── */

/**
 * One thing the attacker did, at a tick (§3.10).
 *
 * The Flash client cannot produce this; the web client's attack flow (issue
 * #32) adds it, and the shape is fixed here so the engine (WP4) and the flow
 * are written to one contract.
 */
export type FlingEvent =
  | {
      readonly kind: "fling";
      /** Fast ticks since attack start, non-decreasing across the log. */
      readonly t: number;
      /** Yard units, the same space as `buildingdata.X/Y`. */
      readonly x: number;
      readonly y: number;
      /** Drop radius, `max(200, bucketTotal / 4) / 2`; the server recomputes it. */
      readonly r: number;
      readonly monsters: Roster;
      /**
       * The champion flung with the drop: its type, level, power level
       * (`pl`, 0 to 3, issue #202), which gates its abilities, and food-bonus
       * rank (`fb`, 0 to 3), which adds its `bonus*` stats as the cage card
       * shows them (`ChampionBase.as:123-155`). A log with neither fights it
       * at its level alone. `s` is the Mode it
       * was flung in (issue #220, `stance.ts`); a log with none fights it as
       * Hybrid, which is the Flash champion. `b` is its learned brain as the
       * attack froze it at launch (issue #219, `brain.ts`); none is a zero brain.
       * `hv` and `h` replace `b` for a champion with habits (`habits.ts`).
       * `hp` is the health it comes out with, the stored health the attack
       * froze at launch, as Flash spawned it (`ATTACK.as:532`,
       * `CREEPS.SpawnGuardian(..., hp, fb, pl)`); none is full health.
       */
      readonly champion?: {
        readonly t: number;
        readonly l: number;
        readonly pl?: number;
        readonly fb?: number;
        readonly s?: ChampionStance;
        readonly b?: Partial<BrainWeights>;
        /**
         * The habits' version (champion modes round 2, `habits.ts`): with it
         * the champion fights its Mode's instincts plus `h`, the habits of
         * that Mode as the attack froze them, and `b` is not read. A log
         * without it takes the old path, `b`, unchanged.
         */
        readonly hv?: number;
        readonly h?: HabitWeights;
        readonly hp?: number;
        /**
         * Krallen's loot aura, earned in the Krallen Hunt (owner, 13 Nov 2026,
         * `champions.ts`, `KRALLEN_AURA_LEVEL`): true when the player
         * looted 3x their hunt goal and the aura was still running when the
         * attack began. The server stamps it from the stored Krallen
         * (`attackLoot.ts`, `fightableLog`) and never reads the log's own.
         */
        readonly aura?: boolean;
      };
    }
  | {
      readonly kind: "bomb";
      readonly t: number;
      readonly x: number;
      readonly y: number;
      /** A {@link BombStats} id: `tw0`..`pu3`. */
      readonly id: string;
    }
  | {
      readonly kind: "siege";
      readonly t: number;
      readonly x: number;
      readonly y: number;
      readonly weapon: string;
    }
  | { readonly kind: "retreat"; readonly t: number }
  | {
      /**
       * One champion called back (issue #222), Flash's "Retreat" on its own
       * button (`CHAMPIONBUTTON.as:98-103`): `c` is its type, `t` in a save's
       * champion entry. It leaves with the health it has; the attack goes on.
       */
      readonly kind: "championRetreat";
      readonly t: number;
      readonly c: number;
    };

/** The complete record of an attack, resent in full on every save (§3.10). */
export interface FlingLog {
  readonly v: 1;
  /** The `combatseed` the attack-mode `/base/load` returned. */
  readonly seed: number;
  readonly events: readonly FlingEvent[];
}

/**
 * One wave of a wild monster raid on a player's own yard (issue #226,
 * `docs/design/wild-raids.md` §6.2), or one spawn of the Trojan Horse's army
 * (issue #325, `docs/design/trojan-horse.md` §4).
 *
 * No client writes one: the server plans the raid and builds the log, so a
 * client's {@link FlingLog} never carries this kind and the fling validator
 * refuses it. The engine takes it only in a raid battle
 * (`BattleOptions.raid`), and takes nothing else there. Every raider spawns at
 * the defender's own academy level for its type (fidelity note 17), not level
 * 1.
 */
export interface RaidEvent {
  readonly kind: "raid";
  /** Fast ticks since the raid started. */
  readonly t: number;
  /** The centre of the spawn disc, in yard units; off the yard, and may be off the grid. */
  readonly x: number;
  readonly y: number;
  /** The disc's radius on screen, as the planner chose it; not recomputed. */
  readonly r: number;
  readonly monsters: Roster;
  /**
   * Health and damage multiplier, read once when the wave lands (fidelity
   * note 17). Absent, 1: a wild raid's raiders fight at plain stats. The
   * Trojan Horse's army uses x0.4 to x1.0 by the player's score
   * (`docs/design/trojan-horse.md` §4, `BUILDING27.as:54-64`).
   */
  readonly strength?: number;
  /**
   * The raiders' level, in place of the defender's academy level; absent, the
   * academy's. A wave event's own (Wild Monster Invasion, `SPECIALEVENT.as`
   * `WAVES[n].level`: 1 to 6, the stat tables clamp it).
   */
  readonly level?: number;
  /**
   * The raiders' Monster Lab rank, 0 to 3, in place of Moloch's fixed ranks;
   * absent, those. A wave event's `powerup` (`MonsterBase.powerUpLevel`).
   */
  readonly rank?: number;
  /**
   * Seconds each raider lands enraged: Flash's `Enrage(2, 0)` for that long
   * (`WMATTACK.as:764-766`): twice as fast, swinging twice as often, no
   * armour. Absent or 0, none. A wave event's `rage`.
   */
  readonly rage?: number;
  /**
   * A wild champion that lands with the wave (beta 10, owner 27 Nov 2026,
   * `docs/design/wild-raids.md` "Beta 10 threat"): its type (1 Gorgo, 2
   * Drull, 3 Fomor, 4 Korath), level (1 to 6) and power level (`pl`, 0 to 3,
   * which gates its abilities as an attacker's does). It comes out at full
   * health (or `hp`), as a Hybrid with no learned brain, after the wave's
   * monsters, so a wave without one draws as before. The wave's
   * {@link strength} does not touch it.
   */
  readonly champion?: RaidChampion;
  /**
   * The wave's monsters are the frost tribe's (beta 10, `frost.ts`): its
   * Eye-ras, Teratorns and Fangs fight with frost, every other one is drawn
   * in its frost skin. Absent, they are themselves. The server builds the
   * log, so its fight, its replay and the page's playback all read it.
   */
  readonly frost?: true;
  /**
   * Every raider still on the yard leaves now, as an attacker's Retreat
   * sends its army home (beta 10's time limit: healers can keep a raider
   * fighting a defender for the whole 10-minute cap). Set on a wave of no
   * monsters; it does not hold the raid open ({@link raidSpawnsUntilOf}
   * reads only waves that land something).
   */
  readonly retreat?: true;
  /**
   * Brukkarg's catapult (Brukkarg War, beta 13, `brukkarg.ts`): the `BOMBS` id
   * he fires at the yard. On this tick the engine picks the spot, the biggest
   * group of towers still standing; the shot leaves
   * {@link CATAPULT_WARN_SECONDS} later, whatever has fallen by then. With no
   * tower standing he holds his fire. Set on a wave of no monsters.
   */
  readonly shot?: string;
  /**
   * The wave's monsters are giants (Beta 13's Christmas present,
   * `docs/design/christmas-present.md`): each is one of its kind drawn huge,
   * with its own health and damage, that bursts into a crowd of ordinary ones
   * where it falls. Absent, they are themselves.
   */
  readonly giant?: RaidGiant;
}

/**
 * How a giant differs from an ordinary monster of its kind
 * ({@link RaidEvent.giant}). It walks, reaches, is aimed at and is splashed
 * as an ordinary one, from the one point it stands on: only {@link size} is
 * for show.
 */
export interface RaidGiant {
  /** How many times its usual size it is drawn, about its feet. */
  readonly size: number;
  /** Its health, times an ordinary one's (on top of {@link RaidEvent.strength}). */
  readonly health: number;
  /** Its damage a blow, times an ordinary one's (on top of the strength). */
  readonly damage: number;
  /** Ordinary monsters of its kind and level it leaves as it dies, which go on attacking. */
  readonly burst: number;
  /** The health and damage multiplier of those; absent 1. */
  readonly burstStrength?: number;
  /**
   * Seconds after which it bursts by itself where it stands, for a yard whose
   * towers never reach it; absent, only a kill bursts it.
   */
  readonly fuse?: number;
}

/** A wild champion in a raid wave ({@link RaidEvent.champion}). */
export interface RaidChampion {
  /** Champion type, 1 to 4 (`championByType`). */
  readonly t: number;
  /** Level, 1 to 6. */
  readonly l: number;
  /** Power level, 0 to 3; absent 0. */
  readonly pl?: number;
  /** Food-bonus rank, 0 to 3, adding its `bonus*` stats; absent 0. */
  readonly fb?: number;
  /** The health it comes out with, at most its full health; absent full. */
  readonly hp?: number;
  /**
   * Ticks after it lands that it leaves the yard if still standing, as a
   * champion called back does; absent, it stays until it falls or has
   * nothing left to attack. A lone champion the towers cannot reach would
   * otherwise keep a raid going to its 10-minute cap.
   */
  readonly leave?: number;
}

/** The complete record of a raid, which the server builds (issue #226). */
export interface RaidLog {
  readonly v: 1;
  /** The raid's own seed, rolled when it was planned. */
  readonly seed: number;
  readonly events: readonly RaidEvent[];
}

/** What a replay derives, which in `authoritative` mode is what is written (§2.8). */
export interface Outcome {
  readonly health: BuildingHealthMap;
  readonly damage: number;
  readonly destroyed: 0 | 1 | undefined;
  /** The defender's loss, as a negative delta per resource. */
  readonly defenderDelta: ResourceAmounts;
  /** The attacker's gain, before the storage cap. */
  readonly attackerLoot: ResourceAmounts;
  /** Ids of the traps that fired. */
  readonly firedTraps: readonly number[];
  /** The tick the battle ended on. */
  readonly ticks: number;
  /** `digest(state)` at every 800-tick checkpoint (§3.4). */
  readonly digests: readonly string[];
}

/**
 * Monster Lab ranks keyed by monster id, 0 to 3; an absent id is rank 0, the
 * plain monster (issue #352, `specialMoves.ts`).
 */
export type MonsterRanks = Readonly<Record<string, number>>;
