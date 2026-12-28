import {
  DECLARE_WAR_COUNTDOWN_SECONDS,
  isChampionStance,
  RETREAT_GRACE_SECONDS,
  TICKS_PER_SECOND,
  type FlingEvent,
  type FlingLog,
} from "../../game-rules/combat/index.js";
import {
  sessionWindowSeconds,
  sessionFactsOf,
  type AttackSession,
  type AttackSessionFacts,
} from "./attackSession.js";
import { LANDING_HOLD_SECONDS } from "./attackWindow.js";

/**
 * An attack cannot be undone by never sending its result (issue #138).
 *
 * The web client sends one save per attack, at the end (`web/src/game/attack/plugins/end.ts`).
 * A player who reloads, closes the tab, loses the connection or has the browser
 * killed mid-battle sent nothing, and the attack session simply expired: the
 * flung monsters came home, the bombs were free (#90 charges them on the save)
 * and the defender's damage was lost. So while the attack runs the client
 * checkpoints it to the server — the fling log so far, the battle tick it has
 * reached, and which of its cells the monsters were housed in — after every
 * drop, bomb and siege weapon and every few seconds besides. An attack that
 * ends without a save is then finished by the server from the last checkpoint
 * (`finaliseAttack.ts`): the log is replayed with the shared engine up to the
 * checkpoint's tick, which is the moment the attacker was last seen, and the
 * result is written exactly as the client's own save would have written it.
 *
 * This module is pure: what a checkpoint is, whether one may replace the one
 * before it, and how it is written down. `attackCheckpointStore.ts` is the
 * half that talks to Redis.
 */

/** The last battle tick an attack can reach: Declare War's countdown plus the retreat grace. */
export const MAX_CHECKPOINT_TICK =
  (DECLARE_WAR_COUNTDOWN_SECONDS + RETREAT_GRACE_SECONDS) * TICKS_PER_SECOND;

/** More events than an attack can hold: 300 s of drops is nowhere near it. */
export const MAX_CHECKPOINT_EVENTS = 500;

/** More source cells than a player owns within flinger range. */
export const MAX_CHECKPOINT_SOURCES = 64;

/**
 * How long a checkpoint is kept if nothing finalises it. The sweep finalises
 * one within a minute of its session expiring; this is only the backstop that
 * stops a key living for ever if the server is down when it should have run.
 */
export const ATTACK_CHECKPOINT_TTL = 7 * 24 * 60 * 60;

/**
 * How long a load or the sweep waits before trying a timed-out landing
 * again, after its `timeouts`th deadline in a row: 2, 4, 8, 16 minutes, then
 * every 30. The finaliser still lands it in the end, as before. Shared by the
 * Map Room 2 finaliser (`finaliseAttack.ts`) and the rowless one
 * (`finaliseRowlessAttack.ts`).
 */
export const landingRetryDelaySeconds = (timeouts: number): number =>
  Math.min(30 * 60, 2 * 60 * 2 ** Math.max(0, timeouts - 1));

/** What the client sends. */
export interface CheckpointInput {
  /** Battle ticks the client's clock has reached. */
  tick: number;
  flinglog: FlingLog;
  /** The attacker's cells the roster was drawn from, in the order a fling spends them. */
  sources: string[];
}

/**
 * A checkpoint as stored: the input, the attack it belongs to, and what the
 * attack load recorded of it (issues #163, #165): the roster at entry, the
 * pool it served and the attacker's level. The session holding those expires
 * a minute after the attack's window, and the attack is often finished later
 * than that, so each checkpoint keeps its own copy: the finaliser caps and
 * credits the loot from them as the final save does (`finaliseAttack.ts`).
 */
export interface AttackCheckpoint extends CheckpointInput, AttackSessionFacts {
  attackerid: number;
  /** `saveuserid` of the defender's row, so the defender's own load can finish it. */
  defenderid: number;
  attackid: number;
  /** Server seconds at attack start, from the session: when it expires. */
  startedat: number;
  /** Server seconds when this checkpoint arrived. */
  at: number;
  /**
   * A Repeat attack's checkpoint, written by the server (`autoAttack.ts`):
   * its battle fights on to where a hand-played attack would have ended, the
   * checkpoint's tick only its cap (bug #77, `AbandonedInput.fightOn`). Never
   * on a checkpoint a client sent; absent on one written before patch 9.4,
   * which lands as it always did.
   */
  fightOn?: true;
  /**
   * The battle of a final save whose replay did not come back in time
   * (`deferredSave.ts`), and whether it `ended` or its attacker `left` it: the
   * attacker did save it. Never on a checkpoint a client sent as one.
   */
  saved?: "ended" | "left";
}

/** Why a checkpoint was not taken. */
export type CheckpointRefusal =
  | "malformed"
  | "empty"
  | "rewound"
  | "ahead"
  | "reseeded";

/** The key one defender row's checkpoint is kept under. */
export const attackCheckpointKey = (basesaveid: number) => `attack-checkpoint:${basesaveid}`;

/** Every defender row that holds a checkpoint, for the sweep. */
export const ATTACK_CHECKPOINT_INDEX = "attack-checkpoints";

/** The lock that makes an attack's result land once (`attackCheckpointStore.ts`). */
export const attackFinalLockKey = (basesaveid: number) => `attack-final:${basesaveid}`;

/** Held for no longer than a save or a finalisation can take. */
export const ATTACK_FINAL_LOCK_SECONDS = 30;

const EVENT_KINDS = new Set(["fling", "bomb", "siege", "retreat", "championRetreat"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isTick = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_CHECKPOINT_TICK;

const isCoordinate = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** One event of the log, checked for the fields the replay reads. */
const isEvent = (value: unknown): value is FlingEvent => {
  if (!isRecord(value) || typeof value.kind !== "string" || !EVENT_KINDS.has(value.kind)) return false;
  if (!isTick(value.t)) return false;
  if (value.kind === "retreat") return true;
  // One champion called back by its type (issue #222).
  if (value.kind === "championRetreat") return Number.isInteger(value.c);
  if (!isCoordinate(value.x) || !isCoordinate(value.y)) return false;
  if (value.kind === "bomb") return typeof value.id === "string";
  if (value.kind === "siege") return typeof value.weapon === "string";

  if (!isCoordinate(value.r) || !isRecord(value.monsters)) return false;
  for (const count of Object.values(value.monsters)) {
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) return false;
  }
  if (value.champion === undefined) return true;
  return (
    isRecord(value.champion) &&
    Number.isInteger(value.champion.t) &&
    Number.isInteger(value.champion.l) &&
    // Its power level (issue #202), absent from a log written before it.
    (value.champion.pl === undefined || Number.isInteger(value.champion.pl)) &&
    // Its food-bonus rank, absent from a log written before it.
    (value.champion.fb === undefined || Number.isInteger(value.champion.fb)) &&
    // Its Mode (issue #220), absent from a log written before it.
    (value.champion.s === undefined || isChampionStance(value.champion.s)) &&
    // Its brain (issue #219): read only to be replaced by the session's frozen
    // copy (`fightableLog`), but a client's log carries it, so it must parse.
    (value.champion.b === undefined || isBrainRecord(value.champion.b)) &&
    // Its habits and their version (champion modes round 2), replaced the same way.
    (value.champion.hv === undefined || Number.isInteger(value.champion.hv)) &&
    (value.champion.h === undefined || isBrainRecord(value.champion.h)) &&
    // Its health, replaced the same way by the session's frozen figure.
    (value.champion.hp === undefined || (typeof value.champion.hp === "number" && Number.isFinite(value.champion.hp)))
  );
};

/** A brain as a log carries it: named numbers, each finite; `parseBrain` makes it safe. */
const isBrainRecord = (value: unknown): boolean =>
  isRecord(value) &&
  Object.keys(value).length <= 8 &&
  Object.values(value).every((weight) => typeof weight === "number" && Number.isFinite(weight));

/**
 * Reads a fling log, checked for everything the replay reads: version 1, a
 * whole seed, and at most {@link MAX_CHECKPOINT_EVENTS} well-formed events,
 * each inside the longest attack. The attack save's loot is replayed from the
 * same log (`combat/attackLoot.ts`), so both paths read it the same way.
 *
 * The web client's mark that its champion takes its own room in the Flinger
 * (`championRoom`, `combat/flingRoom.ts`) is kept; it lives beside the shared
 * rules' `FlingLog` rather than in it, so the rules version is untouched.
 *
 * @param flinglog - The log, already JSON-parsed.
 * @returns The log, or null when it is not one.
 */
export const parseFlingLog = (flinglog: unknown): (FlingLog & { readonly championRoom?: 1 }) | null => {
  if (!isRecord(flinglog) || flinglog.v !== 1 || !Number.isSafeInteger(flinglog.seed)) return null;

  const events = flinglog.events;
  if (!Array.isArray(events) || events.length > MAX_CHECKPOINT_EVENTS || !events.every(isEvent)) {
    return null;
  }

  return {
    v: 1,
    seed: flinglog.seed as number,
    events: events as FlingEvent[],
    // Which Flinger rule the page fought under (`flingRoom.ts`); anything but 1 is the older one.
    ...(flinglog.championRoom === 1 && { championRoom: 1 as const }),
  };
};

/**
 * Reads a checkpoint off a request body.
 *
 * @param body - `tick`, `flinglog` and `sources`, already JSON-parsed.
 * @returns The checkpoint, or the reason it is not one.
 */
export const parseCheckpoint = (body: {
  tick: unknown;
  flinglog: unknown;
  sources: unknown;
}): CheckpointInput | { refused: CheckpointRefusal } => {
  const { tick, sources } = body;

  if (!isTick(tick)) return { refused: "malformed" };

  const log = parseFlingLog(body.flinglog);
  if (!log) return { refused: "malformed" };

  if (
    !Array.isArray(sources) ||
    sources.length > MAX_CHECKPOINT_SOURCES ||
    !sources.every((source) => typeof source === "string" && /^\d{1,20}$/.test(source))
  ) {
    return { refused: "malformed" };
  }

  // An attack with nothing dropped saves nothing (#79), so it has nothing to checkpoint.
  if (log.events.length === 0) return { refused: "empty" };

  // A tick behind the log's own last event is the client's clock read too early.
  const last = Math.max(...log.events.map((event) => event.t));

  return { tick: Math.max(tick, last), flinglog: log, sources: sources as string[] };
};

/**
 * Whether `next` may replace `stored`.
 *
 * A checkpoint only ever adds to what the server already holds: the same seed,
 * every stored event unchanged and in place, and a clock that has not gone
 * back. Without this a client could take a drop back out of the record by
 * checkpointing a shorter log, which is the very undo the checkpoint exists to
 * stop.
 *
 * @param stored - The checkpoint held now, or null for the first.
 * @param next - The one just sent.
 * @returns Null when it may, or why not.
 */
export const checkpointExtends = (
  stored: AttackCheckpoint | null,
  next: CheckpointInput
): CheckpointRefusal | null => {
  if (!stored) return null;
  if (stored.flinglog.seed !== next.flinglog.seed) return "reseeded";
  if (next.tick < stored.tick) return "rewound";

  const before = stored.flinglog.events;
  const after = next.flinglog.events;
  if (after.length < before.length) return "rewound";

  for (let at = 0; at < before.length; at++) {
    if (JSON.stringify(before[at]) !== JSON.stringify(after[at])) return "rewound";
  }
  return null;
};

/**
 * The record kept for a checkpoint.
 *
 * @param session - The attack session the checkpoint was bound to.
 * @param defenderid - `saveuserid` of the row under attack.
 * @param input - What the client sent.
 * @param now - Server seconds.
 */
export const newCheckpoint = (
  session: AttackSession,
  defenderid: number,
  input: CheckpointInput,
  now: number
): AttackCheckpoint => ({
  attackerid: session.attackerid,
  defenderid,
  attackid: session.attackid,
  startedat: session.startedat,
  at: now,
  ...input,
  ...(session.entryHoused && { entryHoused: session.entryHoused }),
  ...(session.defenderResources && { defenderResources: session.defenderResources }),
  ...(session.attackerResources && { attackerResources: session.attackerResources }),
  ...(session.attackerlevel !== undefined && { attackerlevel: session.attackerlevel }),
  ...(session.defenderForces && { defenderForces: session.defenderForces }),
  ...(session.championBrains && { championBrains: session.championBrains }),
  ...(session.championHealth && { championHealth: session.championHealth }),
  ...(session.attackerAcademy && { attackerAcademy: session.attackerAcademy }),
  ...(session.attackerRanks && { attackerRanks: session.attackerRanks }),
  ...(session.declareWar !== undefined && { declareWar: session.declareWar }),
  // The rules the attack started under, which its replay is gated on
  // (Krallen's Mode, patch 8.7, `battle.ts`).
  ...(session.rules !== undefined && { rules: session.rules }),
  // And the attack-stat table it started under (beta 10, `baseSave.ts`).
  ...(session.stats !== undefined && { stats: session.stats }),
  // And its fling room (patch 10.1), so the record says what it was held to.
  ...(session.flingRoom !== undefined && { flingRoom: session.flingRoom }),
});

export const serialiseCheckpoint = (checkpoint: AttackCheckpoint): string =>
  JSON.stringify(checkpoint);

/**
 * Reads a stored checkpoint back; anything unreadable is no checkpoint at all.
 *
 * @param raw - The stored value, if there was one.
 */
export const parseStoredCheckpoint = (raw: string | null | undefined): AttackCheckpoint | null => {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;

  const { attackerid, defenderid, attackid, startedat, at } = value;
  if (![attackerid, defenderid, attackid, startedat, at].every(Number.isSafeInteger)) return null;

  const input = parseCheckpoint({ tick: value.tick, flinglog: value.flinglog, sources: value.sources });
  if ("refused" in input) return null;

  return {
    attackerid: attackerid as number,
    defenderid: defenderid as number,
    attackid: attackid as number,
    startedat: startedat as number,
    at: at as number,
    ...input,
    ...sessionFactsOf(value),
    ...(value.fightOn === true && { fightOn: true as const }),
    ...((value.saved === "ended" || value.saved === "left") && { saved: value.saved as "ended" | "left" }),
  };
};

/**
 * The attack session a checkpoint was bound to, rebuilt from its copy: what
 * the attack save's loot rule reads (`attackLootOf`), whether or not the
 * session itself is still stored.
 *
 * @param checkpoint - The stored checkpoint.
 */
export const checkpointSession = (checkpoint: AttackCheckpoint): AttackSession => ({
  attackerid: checkpoint.attackerid,
  attackid: checkpoint.attackid,
  startedat: checkpoint.startedat,
  ...(checkpoint.entryHoused && { entryHoused: checkpoint.entryHoused }),
  ...(checkpoint.defenderResources && { defenderResources: checkpoint.defenderResources }),
  ...(checkpoint.attackerResources && { attackerResources: checkpoint.attackerResources }),
  ...(checkpoint.attackerlevel !== undefined && { attackerlevel: checkpoint.attackerlevel }),
  ...(checkpoint.defenderForces && { defenderForces: checkpoint.defenderForces }),
  ...(checkpoint.championBrains && { championBrains: checkpoint.championBrains }),
  ...(checkpoint.championHealth && { championHealth: checkpoint.championHealth }),
  ...(checkpoint.attackerAcademy && { attackerAcademy: checkpoint.attackerAcademy }),
  ...(checkpoint.attackerRanks && { attackerRanks: checkpoint.attackerRanks }),
  ...(checkpoint.declareWar !== undefined && { declareWar: checkpoint.declareWar }),
  ...(checkpoint.rules !== undefined && { rules: checkpoint.rules }),
  ...(checkpoint.stats !== undefined && { stats: checkpoint.stats }),
});

/**
 * Whether the attack a checkpoint belongs to can no longer be saved by its
 * attacker, so the server must finish it: the session window has closed.
 *
 * @param checkpoint - The stored checkpoint.
 * @param now - Server seconds.
 */
export const checkpointExpired = (checkpoint: AttackCheckpoint, now: number): boolean =>
  now - checkpoint.startedat >= sessionWindowSeconds(checkpoint);

/**
 * Whether the server has had its time to land the attack and has not
 * (`LANDING_HOLD_SECONDS`): it is then given up, its flung monsters spent.
 */
export const landingOverdue = (attack: { startedat: number; declareWar?: boolean }, now: number): boolean =>
  now - attack.startedat >= sessionWindowSeconds(attack) + LANDING_HOLD_SECONDS;

/** The fastest an attack plays: the screen's 2x (`LIVE_SPEEDS`, `web/src/game/attack/AttackSession.ts`). */
const FASTEST_PLAY = 2;
/** Spare seconds on that bound. */
const PLAY_SPARE_SECONDS = 5;

/**
 * Whether a checkpoint claims more battle than can have been played since the
 * attack began. An attack its attacker left lands at its checkpoint's tick, so
 * a tick ahead of the clock would be battle nobody fought.
 */
export const checkpointAhead = (startedat: number, tick: number, now: number): boolean =>
  tick > (now - startedat + PLAY_SPARE_SECONDS) * TICKS_PER_SECOND * FASTEST_PLAY;
