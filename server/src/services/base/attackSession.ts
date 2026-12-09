import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { RULES_VERSION } from "../defences/rulesVersion.js";
import { ATTACK_STATS_VERSION } from "../../game-data/stats/attackStatsVersion.js";
import {
  MAX_RANK,
  championByType,
  frozenHabits,
  habitBookOf,
  hasHabits,
  hasMode,
  isFrozenHabits,
  isWildChampion,
  isZeroBrain,
  parseBrain,
  parseDefenderForces,
  type BrainWeights,
  type FrozenHabits,
  type DefenderForces,
  type ResourceAmounts,
} from "../../game-rules/combat/index.js";
import type { EntryHoused } from "../yard/attackRoster.js";
import { attackWindowSeconds, LONGEST_ATTACK_WINDOW_SECONDS } from "./attackWindow.js";

/**
 * Binds an attack result to the player who started the attack (issue #25).
 *
 * `/base/save` used to let any authenticated caller write to a base whose row
 * carried a non-zero `attackid` (the permission check in `baseSave.ts`). The
 * `attackid` minted at attack start was never stored against an attacker and
 * never compared, so a second account could post `damage`, `destroyed`,
 * `protected` and a loot delta against a base somebody else was attacking, and
 * collect `attackloot` into its own pool (`docs/specs/combat.md` §1).
 *
 * The fix is a per-attack session, minted server-side at attack start and read
 * back on the save. Nothing new is asked of the client: the binding is the
 * authenticated caller's userid compared against the attacker recorded when the
 * attack began. The archived Flash client does already send its `attackid`
 * (`client/scripts/BASE.as:3264`), so that is checked too when present, but it
 * is a consistency check, not the gate — a value the client holds cannot
 * authorise anything.
 *
 * This module is pure: it decides, and it says how a session is written down.
 * `attackSessionStore.ts` is the half that talks to Redis.
 */

/**
 * How long a session authorises saves for, from its start.
 *
 * Deliberately the same window as `isAttackActive` (`attackWindow.ts`), from
 * the same Declare War flag the attack load froze into both, so the two
 * cannot disagree: the moment the defender is free to be attacked by someone
 * else, the previous attacker can no longer write to the row. A session
 * minted before the flag was kept reads as an attack without Declare War.
 *
 * @param session - The session, or the checkpoint carrying its facts.
 */
export const sessionWindowSeconds = (session: { declareWar?: boolean }): number =>
  attackWindowSeconds(session.declareWar === true);

/**
 * How long the stored key is kept. A minute longer than the longest window, so
 * an attacker who is late gets the precise `expired` reason in the logs rather
 * than looking like someone who never started an attack at all.
 */
export const ATTACK_SESSION_TTL = LONGEST_ATTACK_WINDOW_SECONDS + 60;

/** One attack, as recorded when the attacker entered the defender's yard. */
export interface AttackSession {
  /** `userid` of the account that started the attack. */
  attackerid: number;
  /** The `attackid` minted onto the defender's row at attack start. */
  attackid: number;
  /** Server seconds at attack start. */
  startedat: number;
  /**
   * What each of the attacker's own yards housed at attack entry, after the
   * server caught their production up (`docs/design/yard-buildings.md` §4.6).
   * Caps what the attack save can take from each yard
   * (`services/yard/attackRoster.ts`). Absent on a session minted before it
   * existed, and for a Map Room 3 attack.
   */
  entryHoused?: EntryHoused;
  /**
   * The defender's resource pool as the attack load served it: the row's own,
   * or its owner's main pool for an outpost. The attack save replays the
   * battle over this pool to cap the loot (`combat/attackLoot.ts`), since an
   * outpost's pool is its owner's and can change while the attack runs.
   * Absent on a session minted before it existed.
   */
  defenderResources?: ResourceAmounts;
  /**
   * The attacker's own pool at attack start, after the load caught their
   * yard up. The bombs the attack fires are priced against it, and one it
   * could not afford does not fight in the server's replay (issue #23, C3):
   * the client decided against the pool it was shown, not against whatever
   * the pool holds by the time the save arrives. Absent on a session minted
   * before it existed.
   */
  attackerResources?: ResourceAmounts;
  /**
   * The attacker's player level at attack start, from their stored save
   * (`calculateBaseLevel`), which the attack load also hands the client for
   * the engine's low-level loot bonus (`ATTACK.as:678-680`, issue #167). The
   * loot replay runs at this level, so an honest client and the replay agree.
   * Absent on a session minted before it existed, whose client ran at no bonus.
   */
  attackerlevel?: number;
  /**
   * The defence the attack load served (issue #195): each bunker's garrison,
   * the defender's academy levels, the champion in its cage. The attack save
   * and the finaliser replay the battle against this, so they fight exactly
   * what the client fought even if the defender's row moves meanwhile. Absent
   * on a session minted before it existed; the replay then reads the row.
   */
  defenderForces?: DefenderForces;
  /**
   * Each of the attacker's champions' learned brain at attack start, by type
   * (issue #219), only those that have learned anything. The battle fights
   * with these and nothing else: the attack load serves them to the client as
   * `attackerbrains`, and every replay stamps them on the log's champions
   * (`fightableLog`), so a brain that changes meanwhile, or one a client
   * makes up, changes nothing. Absent on a session minted before it, whose
   * battle fought with none.
   */
  championBrains?: ChampionBrains;
  /**
   * Each of the attacker's champions' health at attack start, by type, after
   * the load caught their yard up. The battle sends a champion out at this
   * and nothing else, as Flash sent it at its stored `hp` (`ATTACK.as:532`):
   * the attack load serves it to the client as `attackerhealth`, and every
   * replay stamps it on the log's champions (`fightableLog`), so a champion
   * hurt in one attack is still hurt in the next, and a log cannot heal it.
   * Absent on a session minted before it, whose battle sent each at full.
   */
  championHealth?: ChampionHealth;
  /**
   * The attacker's academy levels at attack start, monster id → level, after
   * the load caught their yard up (issue #201). The attack load serves them to
   * the client as `attackeracademy` and every replay fights at these, so a
   * training that finished after the client last read its own yard, or that
   * finishes while the attack runs, changes nothing. Absent on a session
   * minted before it; the replay then reads the attacker's row.
   */
  attackerAcademy?: AcademyLevels;
  /**
   * The attacker's Monster Lab ranks at attack start, monster id → rank 1 to 3,
   * frozen with the academy (issue #352). The attack load serves them as
   * `attackerranks` and every replay fights at these, never at ranks a client
   * claims. Absent on a session minted before them, and when nothing is
   * researched: every monster fights at rank 0.
   */
  attackerRanks?: AcademyRanks;
  /**
   * Whether Declare War was running for the attacker's alliance at attack
   * start (issue #201), which set the client's longer countdown. The alliance
   * power-ups are gone and nothing writes it any more; a session (or
   * checkpoint) stored while Declare War ran still carries it, and its replay
   * fights with it. Absent means no Declare War.
   */
  declareWar?: boolean;
  /**
   * The battle rules the server played when the attack started (its combat
   * MANIFEST `version`, `services/defences/rulesVersion.ts`). Every attack
   * start refuses a page whose rules are not these, so it is the page's too
   * (`services/base/combat/rulesStamp.ts`). A save that disagrees with the
   * replay is an old page's, not flagged, when this is absent (a session
   * minted before it existed) or no longer plays.
   */
  rules?: string;
  /**
   * The attack-stat table the server held when the attack started (its
   * version, `game-data/stats/attackStatsVersion.ts`; beta 10). An attack
   * start refuses a page holding another table, so it is the page's too.
   * Absent on a session minted by a server from before beta 10. A save of an
   * attack started under another table comes from a page left open across a
   * release, and skips the private anticheat (`baseSave.ts`).
   */
  stats?: string;
  /**
   * What one fling of this attack may carry (patch 10.1, owner 4 Dec 2026):
   * the room of the highest Flinger among the attacker's yards that reach the
   * target, as it stood when the attack started (`flingRoomAtStart`). The
   * attack load serves it as `flingroom`, and the server judges every fling
   * by it (`recordFlingRoom.ts`), whatever the Flinger does meanwhile.
   * Absent on a session minted before 10.1, or when no Flinger level could
   * be read: 2,250 then, as before (`flingRoomOf`).
   */
  flingRoom?: number;
}

/** Monster id → academy level, as {@link AttackSession.attackerAcademy} keeps it. */
export type AcademyLevels = Readonly<Record<string, number>>;

/** Monster id → Lab rank, as {@link AttackSession.attackerRanks} keeps it. */
export type AcademyRanks = Readonly<Record<string, number>>;

/**
 * Champion type → what its battle reads, as {@link AttackSession.championBrains}
 * keeps it: its habit book with their version for a champion that has habits
 * (champion modes round 2, `game-rules/combat/habits.ts`), else its old brain.
 * A session minted before habits holds old brains only, so its battle fights
 * as it was launched.
 */
export type ChampionBrains = Readonly<Record<string, BrainWeights | FrozenHabits>>;

/** Champion type → health, as {@link AttackSession.championHealth} keeps it. */
export type ChampionHealth = Readonly<Record<string, number>>;

/**
 * The health to freeze from the attacker's stored champions: each one's
 * whole `hp`, at least 0, by type; undefined when there are none.
 *
 * @param champions - The attacker's `champion` list as stored.
 */
export const healthOf = (champions: unknown): ChampionHealth | undefined => {
  if (!Array.isArray(champions)) return undefined;
  const out: Record<string, number> = {};
  for (const champion of champions) {
    const t = (champion as { t?: unknown } | null)?.t;
    // Every ownable champion: Gorgo to Krallen, and the owned Krampus (G7); never a wild one.
    if (typeof t !== "number" || !Number.isInteger(t)) continue;
    const id = championByType(t);
    if (id === undefined || isWildChampion(id)) continue;
    const hp = Number((champion as { hp?: unknown }).hp);
    out[String(t)] = Number.isFinite(hp) ? Math.max(0, Math.floor(hp)) : 0;
  }
  return Object.keys(out).length > 0 ? out : undefined;
};

/**
 * What to freeze for one champion type: for one with habits, its book `h`
 * with the version, if any habit is above 0. Krallen, with neither habits nor
 * a Mode, freezes nothing since patch 8.7 (owner, 25 Nov 2026, `hasMode`): she
 * fights as Flash's Krallen, so her old brain `b` is not fought with. Null
 * when there is nothing to freeze, which is today's champion.
 *
 * @param t - The champion type.
 * @param habits - The stored `h`, or a frozen book.
 * @param brain - The stored `b`, or a frozen brain.
 */
const frozenMindOf = (
  t: number,
  entry: { h?: unknown; hs?: unknown; hl?: unknown },
  brain: unknown,
): BrainWeights | FrozenHabits | null => {
  const id = championByType(t);
  // B's book (owner, 19 Nov): Active habits at their fixed weight, an old
  // save's weights migrated as the cage shows them.
  if (hasHabits(id)) return frozenHabits(habitBookOf(entry, id), id);
  if (!hasMode(id)) return null;
  const parsed = parseBrain(brain);
  return isZeroBrain(parsed) ? null : parsed;
};

const championTypeOf = (raw: unknown): number | null =>
  typeof raw === "number" && Number.isInteger(raw) && raw >= 1 && raw <= 5 ? raw : null;

/**
 * The minds to freeze from the attacker's stored champions, by type: each
 * habit book with any habit (`h`), made safe; undefined when there are none.
 * A champion with habits never freezes its old `b`: its habits started fresh.
 * Krallen freezes nothing since patch 8.7 (`frozenMindOf`); a session minted
 * before still carries her old brain, and its replay fights with it
 * (`frozenBrainsOf`).
 *
 * @param champions - The attacker's `champion` list as stored.
 */
export const brainsOf = (champions: unknown): ChampionBrains | undefined => {
  if (!Array.isArray(champions)) return undefined;
  const out: Record<string, BrainWeights | FrozenHabits> = {};
  for (const champion of champions) {
    const t = championTypeOf((champion as { t?: unknown } | null)?.t);
    if (t === null) continue;
    const entry = champion as { h?: unknown; hs?: unknown; hl?: unknown; b?: unknown };
    const mind = frozenMindOf(t, entry, entry.b);
    if (mind) out[String(t)] = mind;
  }
  return Object.keys(out).length > 0 ? out : undefined;
};

/**
 * A session's (or checkpoint's) frozen minds read back: a frozen book stays
 * a book, an old brain stays a brain, so a session minted before habits
 * still fights with its old brains.
 *
 * @param raw - The stored `championBrains`.
 */
export const frozenBrainsOf = (raw: Record<string, unknown>): ChampionBrains | undefined => {
  const out: Record<string, BrainWeights | FrozenHabits> = {};
  for (const [key, value] of Object.entries(raw)) {
    const t = championTypeOf(Number(key));
    if (t === null) continue;
    let mind: BrainWeights | FrozenHabits | null;
    if (isFrozenHabits(value)) {
      const id = championByType(t);
      mind = hasHabits(id) ? frozenHabits(value, id) : null;
    } else {
      const brain = parseBrain(value);
      mind = isZeroBrain(brain) ? null : brain;
    }
    if (mind) out[String(t)] = mind;
  }
  return Object.keys(out).length > 0 ? out : undefined;
};

/** Why a save was not accepted as this attack's result. */
export type AttackBindingReason =
  | "no-session"
  | "expired"
  | "wrong-attacker"
  | "stale-attack";

export type AttackBindingResult =
  | { ok: true }
  | { ok: false; reason: AttackBindingReason };

const OK: AttackBindingResult = { ok: true };

/** The key one defender row's current attack is stored under. */
export const attackSessionKey = (basesaveid: number) => `attack-session:${basesaveid}`;

/**
 * The key naming the defender row an attacker's latest attack is on, so a
 * route can ask whether a player is in an attack of their own (issue #366).
 * Written beside the session, with the same expiry.
 */
export const attackerSessionKey = (attackerid: number) => `attacker-session:${attackerid}`;

/**
 * A session as stored: three integers, so a stray key is readable by eye, or
 * JSON once it carries `entryHoused` or `defenderResources`.
 */
export const serialiseAttackSession = (session: AttackSession): string =>
  session.entryHoused ||
  session.defenderResources ||
  session.attackerResources ||
  session.defenderForces ||
  session.championBrains ||
  session.championHealth ||
  session.attackerAcademy ||
  session.attackerRanks ||
  session.declareWar !== undefined ||
  session.attackerlevel !== undefined ||
  session.rules !== undefined ||
  session.stats !== undefined ||
  session.flingRoom !== undefined
    ? JSON.stringify(session)
    : `${session.attackerid}:${session.attackid}:${session.startedat}`;

/** The `entryHoused` of a JSON session: base id → monster id → whole count ≥ 0. */
const entryHousedOf = (raw: unknown): EntryHoused | undefined => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: EntryHoused = {};
  for (const [baseid, housed] of Object.entries(raw as Record<string, unknown>)) {
    if (!housed || typeof housed !== "object" || Array.isArray(housed)) continue;
    const counts: Record<string, number> = {};
    for (const [id, count] of Object.entries(housed as Record<string, unknown>)) {
      if (Number.isSafeInteger(count) && (count as number) >= 0) counts[id] = count as number;
    }
    out[baseid] = counts;
  }
  return out;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The `defenderResources` of a JSON session: `r1`..`r4`, each finite and at least 0. */
const defenderResourcesOf = (raw: unknown): ResourceAmounts | undefined => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const pool = raw as Record<string, unknown>;
  const amounts = { r1: 0, r2: 0, r3: 0, r4: 0 };
  for (const key of ["r1", "r2", "r3", "r4"] as const) {
    const value = pool[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
    amounts[key] = value;
  }
  return amounts;
};

/** The `attackerAcademy` of a JSON session: monster id → whole level ≥ 1. */
const academyLevelsOf = (raw: unknown): AcademyLevels | undefined => {
  if (!isRecord(raw)) return undefined;
  const out: Record<string, number> = {};
  for (const [id, level] of Object.entries(raw)) {
    if (Number.isSafeInteger(level) && (level as number) >= 1) out[id] = level as number;
  }
  return out;
};

/** What an attack load records of the battle beside its binding: see {@link AttackSession}. */
export type AttackSessionFacts = Pick<
  AttackSession,
  | "entryHoused"
  | "defenderResources"
  | "attackerResources"
  | "attackerlevel"
  | "defenderForces"
  | "championBrains"
  | "championHealth"
  | "attackerAcademy"
  | "attackerRanks"
  | "declareWar"
  | "rules"
  | "stats"
  | "flingRoom"
>;

/**
 * The facts of a JSON record, each kept only when it reads cleanly: the
 * session's own, or the copy a checkpoint carries (`attackCheckpoint.ts`).
 *
 * @param {Record<string, unknown>} parsed - The record, JSON-parsed.
 * @returns {AttackSessionFacts} The facts found.
 */
export const sessionFactsOf = (parsed: Record<string, unknown>): AttackSessionFacts => {
  const entryHoused = entryHousedOf(parsed.entryHoused);
  const defenderResources = defenderResourcesOf(parsed.defenderResources);
  const attackerResources = defenderResourcesOf(parsed.attackerResources);
  const defenderForces = parseDefenderForces(parsed.defenderForces);
  const championBrains = isRecord(parsed.championBrains) ? frozenBrainsOf(parsed.championBrains) : undefined;
  const championHealth = isRecord(parsed.championHealth)
    ? healthOf(Object.entries(parsed.championHealth).map(([t, hp]) => ({ t: Number(t), hp })))
    : undefined;
  const attackerAcademy = academyLevelsOf(parsed.attackerAcademy);
  const attackerRanks = academyRanksOf(parsed.attackerRanks);
  const { attackerlevel, declareWar, rules, stats, flingRoom } = parsed;
  return {
    ...(entryHoused && { entryHoused }),
    ...(defenderForces && { defenderForces }),
    ...(defenderResources && { defenderResources }),
    ...(attackerResources && { attackerResources }),
    ...(championBrains && { championBrains }),
    ...(championHealth && { championHealth }),
    ...(Number.isSafeInteger(attackerlevel) &&
      (attackerlevel as number) >= 1 && { attackerlevel: attackerlevel as number }),
    ...(attackerAcademy && { attackerAcademy }),
    ...(attackerRanks && { attackerRanks }),
    ...(typeof declareWar === "boolean" && { declareWar }),
    ...(typeof rules === "string" && /^[0-9a-f]{16}$/.test(rules) && { rules }),
    ...(typeof stats === "string" && /^[0-9a-f]{16}$/.test(stats) && { stats }),
    ...(Number.isSafeInteger(flingRoom) && (flingRoom as number) >= 0 && { flingRoom: flingRoom as number }),
  };
};

/**
 * Reads a stored session back.
 *
 * Anything that is not three whole numbers (colon-separated, or in JSON with
 * `entryHoused`) is treated as no session at all
 * rather than thrown, so a key left behind by an older format refuses the save
 * instead of turning it into a 500.
 *
 * @param {string | null | undefined} raw - The stored value, if there was one.
 * @returns {AttackSession | null} The session, or null if nothing usable was stored.
 */
export const parseAttackSession = (raw: string | null | undefined): AttackSession | null => {
  if (!raw) return null;

  if (raw.startsWith("{")) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const { attackerid, attackid, startedat } = parsed;
      if (![attackerid, attackid, startedat].every(Number.isSafeInteger)) return null;
      return {
        attackerid: attackerid as number,
        attackid: attackid as number,
        startedat: startedat as number,
        ...sessionFactsOf(parsed),
      };
    } catch {
      return null;
    }
  }

  const parts = raw.split(":");
  if (parts.length !== 3) return null;

  const [attackerid, attackid, startedat] = parts.map((part) => Number(part));

  if (![attackerid, attackid, startedat].every(Number.isSafeInteger)) return null;

  return { attackerid: attackerid!, attackid: attackid!, startedat: startedat! };
};

interface BindingCheck {
  /** The session read back for the defender's row, or null if there is none. */
  session: AttackSession | null;
  /** `userid` of the account that sent the save. */
  callerid: number;
  /** The `attackid` currently on the defender's stored row. */
  storedAttackId: number;
  /** The `attackid` the client sent with the save, if it sent one. */
  submittedAttackId?: number;
  /** Server seconds now. */
  now: number;
}

/**
 * Decides whether a save may be applied as the result of the attack recorded
 * against the defender's row.
 *
 * The order is the order the reasons are worth knowing in: an absent session
 * first, then a session that has run out, then the wrong account, then an
 * account that is the right attacker but is writing against an attack the row
 * has since moved on from.
 *
 * @param {BindingCheck} check - The stored session and what the save presents.
 * @returns {AttackBindingResult} `{ ok: true }`, or the reason it was refused.
 */
export const checkAttackBinding = ({
  session,
  callerid,
  storedAttackId,
  submittedAttackId,
  now,
}: BindingCheck): AttackBindingResult => {
  if (!session) return { ok: false, reason: "no-session" };

  if (now - session.startedat >= sessionWindowSeconds(session))
    return { ok: false, reason: "expired" };

  if (session.attackerid !== callerid) return { ok: false, reason: "wrong-attacker" };

  // The row has moved on to a different attack since this session was minted.
  if (session.attackid !== storedAttackId) return { ok: false, reason: "stale-attack" };

  // The client's own copy, when it sends a real one. A zero or a missing field
  // is not treated as a mismatch: the check above is the authority, and a value
  // the client holds is not evidence of anything on its own.
  if (submittedAttackId && submittedAttackId !== session.attackid)
    return { ok: false, reason: "stale-attack" };

  return OK;
};

/** The `attackerRanks` of a JSON session: monster id → whole rank 1 to 3; none when empty. */
const academyRanksOf = (raw: unknown): AcademyRanks | undefined => {
  if (!isRecord(raw)) return undefined;
  const out: Record<string, number> = {};
  for (const [id, rank] of Object.entries(raw)) {
    if (Number.isSafeInteger(rank) && (rank as number) >= 1 && (rank as number) <= MAX_RANK) {
      out[id] = rank as number;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
};

/**
 * A session for an attack starting now.
 *
 * @param {number} attackerid - The account starting the attack.
 * @param {number} attackid - The `attackid` minted onto the defender's row.
 * @param {EntryHoused} [entryHoused] - The attacker's yards' `housed` at entry.
 * @param {ResourceAmounts} [defenderResources] - The defender's pool as the attack load serves it.
 * @param {number} [attackerlevel] - The attacker's player level, which the attack load serves too.
 * @param {ResourceAmounts} [attackerResources] - The attacker's own pool at attack start.
 * @param {DefenderForces} [defenderForces] - The defence the attack load serves (issue #195).
 * @param {ChampionBrains} [championBrains] - The attacker's champions' brains, frozen (#219).
 * @param {AcademyLevels} [attackerAcademy] - The attacker's academy levels, which the attack load serves too (#201).
 * @param {AcademyRanks} [attackerRanks] - The attacker's Monster Lab ranks, frozen (#352).
 * @param {ChampionHealth} [championHealth] - The attacker's champions' health, frozen.
 * @param {number} [flingRoom] - What one fling may carry (`flingRoomAtStart`, patch 10.1).
 */
export const newAttackSession = (
  attackerid: number,
  attackid: number,
  entryHoused?: EntryHoused,
  defenderResources?: ResourceAmounts,
  attackerlevel?: number,
  attackerResources?: ResourceAmounts,
  defenderForces?: DefenderForces,
  championBrains?: ChampionBrains,
  attackerAcademy?: AcademyLevels,
  attackerRanks?: AcademyRanks,
  championHealth?: ChampionHealth,
  flingRoom?: number
): AttackSession => ({
  attackerid,
  attackid,
  startedat: getCurrentDateTime(),
  rules: RULES_VERSION,
  stats: ATTACK_STATS_VERSION,
  ...(entryHoused && { entryHoused }),
  ...(defenderForces && { defenderForces }),
  ...(defenderResources && { defenderResources }),
  ...(attackerResources && { attackerResources }),
  ...(attackerlevel !== undefined && { attackerlevel }),
  ...(championBrains && { championBrains }),
  ...(championHealth && { championHealth }),
  ...(attackerAcademy && { attackerAcademy }),
  ...(attackerRanks && Object.keys(attackerRanks).length > 0 && { attackerRanks }),
  ...(flingRoom !== undefined && { flingRoom }),
});
