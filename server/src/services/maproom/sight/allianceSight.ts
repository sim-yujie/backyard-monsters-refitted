import { BaseType } from "../../../enums/Base.js";
import { Save } from "../../../database/models/save.model.js";
import { User } from "../../../database/models/user.model.js";
import { postgres, redis } from "../../../server.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { flingerClocksNow } from "../../yard/flingerLevelsNow.js";
import { FLINGER_CLOCK_HORIZON_SECONDS } from "../../yard/derivedLevels.js";
import { withExtraReach, type HexShape } from "../../../game-rules/maproom/range.js";
import type { RevealedCell, SightSource } from "../../../game-rules/maproom/sight.js";
import { ownRevealedCells, ownSources, type OwnBaseSave } from "./sightBuilder.js";
import { allianceSightGenerationKey } from "./sightCacheKeys.js";
import { SightCountGrid } from "./sightGrid.js";

/**
 * An alliance's Map Room 2 sight union, kept up to date in memory instead of
 * rebuilt (server lag fix, 15 Dec 2026).
 *
 * The union used to be read whole from Postgres (every member's yard and
 * outposts, every Flinger played forward) and cached in Redis: 0.25-0.65 s of
 * blocked server for an alliance of 3,000-5,400 outposts, again after every
 * takeover by a member and every Flinger finish, and every `getarea` by a
 * member paid 15-30 ms to parse it back and fingerprint it.
 *
 * Now each alliance (per world) is read whole once, on the first look after a
 * server start, and from then on only the member whose sight changed is read
 * again, at the next look after the change:
 *
 * - **What a member adds**: their main yard's and outposts' circles and cells,
 *   from exactly the functions the whole read uses (`sightBuilder.ts`), with
 *   each yard's Flinger level as of now and the moment its own clock next
 *   changes it (`flingerClocksNow`).
 * - **The answer**: a count grid ({@link SightCountGrid}) of every member's
 *   circles (widened by the alliance's extra reach) and cells: visible when
 *   above 0. Swapping one member's part touches only their circles' cells.
 * - **Changes announced by a write** ({@link noteMemberChanged},
 *   {@link noteMembershipChanged}, called by `sightService.ts`'s
 *   invalidations): the member (or the member list) is marked and read again
 *   at the next look. A takeover or a move reads only the bases new to the
 *   member; a Flinger write reads all of that member's Flingers.
 * - **A Flinger finishing on its own clock**, which nothing writes: every
 *   yard's next change is known, so a look at or after the earliest one reads
 *   those yards again. Exact to the second, nothing runs while nobody looks.
 * - **Every write to what the union is built from, announced or not**: the
 *   database itself tells the server (`sightNotices.ts`, migration
 *   `20261226_AddSightNotices`): triggers on `bym.save` and `bym."user"` send
 *   the member (or the alliance whose member list changed) on the
 *   `bym_sight` channel when the write commits, ORM flush, `nativeUpdate` or
 *   hand-run SQL alike, and each notice becomes the same mark as above. A
 *   gap in hearing them (the first connect, a reconnect) has every alliance
 *   read whole at its next look ({@link forgetAllAllianceSights}).
 * - **A change made outside the server** (an offline account tool): it deletes
 *   the alliance's generation key in Redis (`sightCacheKeys.ts`); a look that
 *   finds the key gone or changed reads the alliance whole again.
 * - **A member's own sight read again** (`sightService.ts`, every 30 seconds
 *   while they look at the map): compared with what the union holds for them
 *   ({@link checkMember}); a difference (a write that announced nothing) has
 *   that member read again.
 *
 * One server process holds it today. A restart starts empty: each alliance is
 * read whole at its first look (the old rebuild's cost, once).
 */

/** The main save fields a member's part is built from. */
const MEMBER_SAVE_FIELDS = ["userid", "baseid", "homebase", "flinger", "outposts", "worldid"] as const;

type MemberSave = Pick<Save, (typeof MEMBER_SAVE_FIELDS)[number]>;

/** One yard's Flinger as last read: its level, and the moment (Unix seconds) its clock next changes it. */
interface YardClock {
  level: number | undefined;
  changeAt: number | undefined;
}

/** What one member adds to the union, and what it was built from. */
interface Member {
  sources: SightSource[];
  revealed: RevealedCell[];
  /** Every yard of theirs whose Flinger was read: present rows only. */
  clocks: Map<string, YardClock>;
  /** Every yard of theirs asked about, found or not. */
  asked: Set<string>;
  /** The first of their yards' clock changes. */
  dueAt: number | undefined;
}

/**
 * How a member is read again: `bases` reads only yards new to them (a
 * takeover, a move); `{ yards }` those yards' Flingers too (a write on one
 * yard); `all` every Flinger of theirs.
 */
export type MemberChange = "bases" | "all" | { yards: readonly string[] };

/** A member's marks since their last read, merged. */
interface Mark {
  all: boolean;
  yards: Set<string>;
}

const markOf = (change: MemberChange): Mark => ({
  all: change === "all",
  yards: new Set(typeof change === "object" ? change.yards : []),
});

const isMark = (change: MemberChange | Mark): change is Mark => typeof change === "object" && "all" in change;

const mergeMark = (dirty: Map<number, Mark>, userid: number, change: MemberChange | Mark): void => {
  const next = isMark(change) ? change : markOf(change);
  const known = dirty.get(userid);
  if (!known) {
    dirty.set(userid, { all: next.all, yards: new Set(next.yards) });
    return;
  }
  known.all ||= next.all;
  for (const yard of next.yards) known.yards.add(yard);
};

/** 32-bit mix (murmur3's finaliser), for the union's order-free content hash. */
const mix = (h: number): number => {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};
const sourceHash = (s: SightSource): number => mix(mix(Number(s.x) * 800 + Number(s.y)) ^ mix(Number(s.reach) + 0x9e3779b9));
const revealedHash = (c: RevealedCell): number => mix(mix(Number(c.x) * 800 + Number(c.y)) ^ 0x7f4a7c15);

class AllianceState {
  readonly members = new Map<number, Member>();
  /** Members marked by a write, read again at the next look. */
  readonly dirty = new Map<number, Mark>();
  /** The member list is read again at the next look (someone joined, left or was removed). */
  recheck = false;
  /** Counts up on every change to what the union holds (cached lists). */
  version = 0;
  /** Sum of every circle's and cell's hash: the same union always sums the same, whatever order it was built in. */
  hash = 0;
  /** How many circles reach at all: only those grow with the alliance's extra reach (`withExtraReach`). */
  reaching = 0;
  dueAt: number | undefined;
  grid: SightCountGrid | undefined;
  gridExtra = 0;
  lists: { version: number; extra: number; sources: SightSource[]; revealed: RevealedCell[] } | undefined;
  /** Looks run one after another, so a member is never read twice at once. */
  queue: Promise<unknown> = Promise.resolve();
  /** The alliance's generation in Redis when it was read whole (set before the read starts). */
  generation = "";
  /** How many players the member list held when last read (0: disbanded, the state is dropped). */
  listed = 0;

  constructor(
    readonly allianceId: number,
    readonly worldid: string,
    /** {@link listenEpoch} when the state was made: one made before the database's notices were heard is read whole again. */
    readonly epoch: number,
  ) {}
}

const states = new Map<string, AllianceState>();
/**
 * Alliances being read whole: a write announced meanwhile marks them too, and
 * is read right after. A state is in here from before its first read until it
 * is in `states`, so a mark announced at any moment of the read reaches it.
 */
const reading = new Set<AllianceState>();
const building = new Map<string, Promise<AllianceState>>();
const stateKey = (allianceId: number, worldid: string): string => `${allianceId}:${worldid}`;

const statesOf = (allianceId: number): AllianceState[] =>
  [...states.values(), ...reading].filter((state) => state.allianceId === allianceId);

/**
 * Counts up every time the database's notices of sight changes start being
 * heard again (`sightNotices.ts`): a state made before then may have missed a
 * notice, so it is read whole at its next look. Stays 0 where nothing listens
 * (tests, scripts): there every state is trusted.
 */
let listenEpoch = 0;

/** Runs `work` on the state after every earlier look's, so a member is never read twice at once. */
const inTurn = (state: AllianceState, work: () => Promise<void>): Promise<void> => {
  const next = state.queue.then(work);
  state.queue = next.catch(() => undefined);
  return next;
};

/** Drops a disbanded alliance's state (its member list came back empty), unless something was announced for it since. */
const dropIfDisbanded = (state: AllianceState): void => {
  if (state.listed || state.recheck || state.dirty.size) return;
  const key = stateKey(state.allianceId, state.worldid);
  if (states.get(key) === state) states.delete(key);
};

/** A member's Flinger levels as `ownSources` reads them. */
const levelsOf = (clocks: ReadonlyMap<string, YardClock>): Map<string, number | undefined> =>
  new Map([...clocks].map(([baseid, { level }]) => [baseid, level]));

/** `sightService.ts`'s `asOwnBaseSave`: the main yard's level as of now, or the column for a row not found. */
const asOwnBaseSave = (save: MemberSave, levels: ReadonlyMap<string, number | undefined>): OwnBaseSave => ({
  homebase: save.homebase,
  flinger: levels.has(save.baseid) ? levels.get(save.baseid) : save.flinger,
  outposts: save.outposts ?? [],
});

const yardsOf = (save: MemberSave): string[] =>
  [save.baseid, ...(save.outposts ?? []).map(([, , baseid]) => baseid)].filter((baseid): baseid is string => Boolean(baseid));

const memberOf = (save: MemberSave, clocks: Map<string, YardClock>, asked: Set<string>): Member => {
  const levels = levelsOf(clocks);
  const own = asOwnBaseSave(save, levels);
  let dueAt: number | undefined;
  for (const { changeAt } of clocks.values()) {
    if (changeAt !== undefined && (dueAt === undefined || changeAt < dueAt)) dueAt = changeAt;
  }
  return { sources: ownSources(own, levels), revealed: ownRevealedCells(own), clocks, asked, dueAt };
};

const clocksFrom = (read: Map<string, { level: number | undefined; changeIn: number | undefined }>, baseids: readonly string[], now: number) => {
  const clocks = new Map<string, YardClock>();
  for (const baseid of baseids) {
    const clock = read.get(baseid);
    if (clock) clocks.set(baseid, { level: clock.level, changeAt: clock.changeIn === undefined ? undefined : now + clock.changeIn });
  }
  return clocks;
};

const sameCells = (a: readonly { x: number; y: number }[], b: readonly { x: number; y: number }[]): boolean =>
  a.length === b.length && a.every((cell, i) => cell.x === b[i]!.x && cell.y === b[i]!.y);

const sameSources = (a: readonly SightSource[], b: readonly SightSource[]): boolean =>
  sameCells(a, b) && a.every((source, i) => source.reach === b[i]!.reach);

const widened = (source: SightSource, extra: number): SightSource =>
  extra > 0 ? { ...source, reach: withExtraReach(source.reach, extra) } : source;

const addToGrid = (grid: SightCountGrid, member: Member, extra: number, delta: 1 | -1): void => {
  for (const source of member.sources) grid.addSource(widened(source, extra), delta);
  for (const cell of member.revealed) grid.addRevealed(cell, delta);
};

const addToHash = (state: AllianceState, member: Member, sign: 1 | -1): void => {
  let sum = 0;
  for (const source of member.sources) {
    sum = (sum + sourceHash(source)) >>> 0;
    if (source.reach > 0) state.reaching += sign;
  }
  for (const cell of member.revealed) sum = (sum + revealedHash(cell)) >>> 0;
  state.hash = (state.hash + sign * sum) >>> 0;
};

const updateDueAt = (state: AllianceState): void => {
  let dueAt: number | undefined;
  for (const member of state.members.values()) {
    if (member.dueAt !== undefined && (dueAt === undefined || member.dueAt < dueAt)) dueAt = member.dueAt;
  }
  state.dueAt = dueAt;
};

/** Puts a member's new part in place of their old one (none: they are no longer in the union). */
const replaceMember = (state: AllianceState, userid: number, next: Member | undefined): void => {
  const old = state.members.get(userid);
  const same = old && next && sameSources(old.sources, next.sources) && sameCells(old.revealed, next.revealed);
  if (!same && (old || next)) {
    if (old) {
      if (state.grid) addToGrid(state.grid, old, state.gridExtra, -1);
      addToHash(state, old, -1);
    }
    if (next) {
      if (state.grid) addToGrid(state.grid, next, state.gridExtra, 1);
      addToHash(state, next, 1);
    }
    state.version += 1;
    state.lists = undefined;
  }
  if (next) state.members.set(userid, next);
  else state.members.delete(userid);
  updateDueAt(state);
};

/** Reads one member again: their main yard on this world and the Flingers `change` asks for. */
const readMember = async (state: AllianceState, userid: number, mark: Mark): Promise<void> => {
  const [user, save] = await Promise.all([
    postgres.em.findOne(User, { userid }, { fields: ["userid", "alliance_id"], disableIdentityMap: true }),
    postgres.em.findOne(
      Save,
      { type: BaseType.MAIN, userid, worldid: state.worldid },
      { fields: MEMBER_SAVE_FIELDS, disableIdentityMap: true },
    ),
  ]);
  if (!user || user.alliance_id !== state.allianceId || !save) {
    replaceMember(state, userid, undefined);
    return;
  }

  const old = state.members.get(userid);
  const yards = yardsOf(save);
  const now = getCurrentDateTime();
  const stale = (baseid: string): boolean => {
    if (!old || mark.all || mark.yards.has(baseid) || !old.asked.has(baseid)) return true;
    const changeAt = old.clocks.get(baseid)?.changeAt;
    return changeAt !== undefined && changeAt <= now;
  };
  const ask = yards.filter(stale);
  const read = await flingerClocksNow(ask, FLINGER_CLOCK_HORIZON_SECONDS);
  const fresh = clocksFrom(read, ask, now);
  const asking = new Set(ask);
  const clocks = new Map<string, YardClock>();
  for (const baseid of yards) {
    const clock = asking.has(baseid) ? fresh.get(baseid) : old!.clocks.get(baseid);
    if (clock) clocks.set(baseid, clock);
  }
  replaceMember(state, userid, memberOf(save, clocks, new Set(yards)));
};

/** Reads the member list again: newcomers are read whole, leavers taken out. */
const recheckMembers = async (state: AllianceState): Promise<void> => {
  const rows = await postgres.em.find(User, { alliance_id: state.allianceId }, { fields: ["userid"], disableIdentityMap: true });
  state.listed = rows.length;
  const now = new Set(rows.map(({ userid }) => userid));
  for (const userid of state.members.keys()) if (!now.has(userid)) replaceMember(state, userid, undefined);
  // A member with no yard on this world is not in `members`; reading them costs one lookup and adds nothing.
  for (const userid of now) if (!state.members.has(userid)) mergeMark(state.dirty, userid, "all");
};

/**
 * Brings a known alliance up to date: member list, marked members, Flingers
 * whose clock has run out. A mark announced while it runs is never lost: it
 * lands in `dirty` (or `recheck`) after the part it marks was taken out, so
 * this look's next pass or the next look reads it. Drops the state once its
 * member list comes back empty.
 */
const catchUp = async (state: AllianceState): Promise<void> => {
  await catchUpPasses(state);
  dropIfDisbanded(state);
};

const catchUpPasses = async (state: AllianceState): Promise<void> => {
  // A few passes: a write announced while a member was being read is picked up by the same look.
  for (let pass = 0; pass < 3; pass++) {
    if (state.recheck) {
      // Cleared before the read, so a change announced during it marks it again;
      // put back if the read fails, so the change is not lost with it.
      state.recheck = false;
      try {
        await recheckMembers(state);
      } catch (error) {
        state.recheck = true;
        throw error;
      }
    }
    const now = getCurrentDateTime();
    if (state.dueAt !== undefined && state.dueAt <= now) {
      for (const [userid, member] of state.members) {
        if (member.dueAt !== undefined && member.dueAt <= now) mergeMark(state.dirty, userid, "bases");
      }
    }
    if (!state.dirty.size) return;
    const marked = [...state.dirty];
    state.dirty.clear();
    for (let i = 0; i < marked.length; i++) {
      try {
        await readMember(state, marked[i]![0], marked[i]![1]);
      } catch (error) {
        // Not read (Postgres failed): these stay marked for the next look.
        for (const [userid, mark] of marked.slice(i)) mergeMark(state.dirty, userid, mark);
        throw error;
      }
    }
  }
};

/** Reads an alliance whole: every member with a main yard on the world, every Flinger. */
const readWhole = async (state: AllianceState): Promise<void> => {
  const { allianceId, worldid } = state;
  const users = await postgres.em.find(User, { alliance_id: allianceId }, { fields: ["userid"], disableIdentityMap: true });
  state.listed = users.length;
  const memberIds = users.map(({ userid }) => userid);
  if (!memberIds.length) return;

  const saves = await postgres.em.find(
    Save,
    { type: BaseType.MAIN, userid: { $in: memberIds }, worldid },
    { fields: MEMBER_SAVE_FIELDS, disableIdentityMap: true },
  );
  const now = getCurrentDateTime();
  const read = await flingerClocksNow(saves.flatMap(yardsOf), FLINGER_CLOCK_HORIZON_SECONDS);
  for (const save of saves) {
    const yards = yardsOf(save);
    replaceMember(state, save.userid, memberOf(save, clocksFrom(read, yards, now), new Set(yards)));
  }
};

/** The alliance's generation in Redis, made if there is none. */
const generationOf = async (allianceId: number): Promise<string> => {
  const key = allianceSightGenerationKey(allianceId);
  const known = await redis.get(key);
  if (known) return known;
  await redis.set(key, crypto.randomUUID(), "NX");
  return (await redis.get(key)) ?? "";
};

/** Moves what was announced for a state given up to the one replacing it. */
const carryMarks = (from: AllianceState, to: AllianceState): void => {
  to.recheck ||= from.recheck;
  for (const [userid, mark] of from.dirty) mergeMark(to.dirty, userid, mark);
};

/**
 * Reads an alliance whole and keeps it, unless its generation (or the
 * listener's epoch) moved during the read (then again, up to three times).
 *
 * The state is reachable for marks (`reading`, then `states`) from before its
 * generation is read until the end: no await of this function falls between
 * the two, so nothing announced during the read is lost.
 */
const build = async (allianceId: number, worldid: string): Promise<AllianceState> => {
  let state: AllianceState | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    const previous = state;
    const next = new AllianceState(allianceId, worldid, listenEpoch);
    reading.add(next);
    if (previous) {
      carryMarks(previous, next);
      reading.delete(previous);
    }
    state = next;
    let settled: boolean;
    try {
      next.generation = await generationOf(allianceId);
      await readWhole(next);
      settled =
        (await redis.get(allianceSightGenerationKey(allianceId))) === next.generation && next.epoch === listenEpoch;
    } catch (error) {
      reading.delete(next);
      throw error;
    }
    if (settled) break;
  }
  // Kept even if it kept moving: the next look finds the generation changed and reads it whole again.
  // Into `states` before out of `reading`, with no await between: a mark reaches it either way.
  states.set(stateKey(allianceId, worldid), state!);
  reading.delete(state!);
  // What a write announced during the read; in turn with any look that found it in `states` meanwhile.
  await inTurn(state!, () => catchUp(state!));
  return state!;
};

/** A known alliance, brought up to date, or read whole (first look, or its generation moved). One at a time per alliance. */
const upToDate = async (allianceId: number, worldid: string): Promise<AllianceState> => {
  const key = stateKey(allianceId, worldid);
  const pending = building.get(key);
  if (pending) return pending;

  const generation = await redis.get(allianceSightGenerationKey(allianceId));
  const known = states.get(key);
  if (known && generation === known.generation && known.epoch === listenEpoch) {
    await inTurn(known, () => catchUp(known));
    return known;
  }

  const again = building.get(key);
  if (again) return again;
  const made = build(allianceId, worldid);
  building.set(key, made);
  try {
    return await made;
  } finally {
    if (building.get(key) === made) building.delete(key);
  }
};

/** The grid for this extra reach and hex shape, made again from the members when either moved. */
const gridOf = (state: AllianceState, extra: number, shape: HexShape): SightCountGrid => {
  if (state.grid && state.grid.shape === shape && state.gridExtra === extra) return state.grid;
  const grid = new SightCountGrid(shape);
  for (const member of state.members.values()) addToGrid(grid, member, extra, 1);
  state.grid = grid;
  state.gridExtra = extra;
  return grid;
};

/** An alliance's sight as one look reads it. */
export interface AllianceSightView {
  /** Changes whenever what the union holds changes, and only then (the same union hashes the same after a restart). */
  fingerprint: string;
  shape: HexShape;
  /** Whether a cell of the world (`0..799` both ways) is in the union, the alliance's extra reach included. */
  visible(x: number, y: number): boolean;
  /** Every member's circles, widened by the alliance's extra reach (the `/sight` route's list). */
  sources(): SightSource[];
  /** Every member's own cells. */
  revealed(): RevealedCell[];
}

/**
 * The alliance's sight union on `worldid`, up to date (see the file comment).
 *
 * @param allianceId - The alliance.
 * @param worldid - Only members with their main yard on this world count (`fog-of-war.md` §8).
 * @param extra - The alliance's extra reach (`allianceBonusesOfUser`), added to every circle.
 * @param shape - The world's hex shape.
 */
export const allianceSight = async (
  allianceId: number,
  worldid: string,
  extra: number,
  shape: HexShape,
): Promise<AllianceSightView> => {
  const state = await upToDate(allianceId, worldid);
  const grid = gridOf(state, extra, shape);
  const lists = () => {
    if (!state.lists || state.lists.version !== state.version || state.lists.extra !== extra) {
      const members = [...state.members.values()];
      state.lists = {
        version: state.version,
        extra,
        sources: members.flatMap((member) => member.sources.map((source) => widened(source, extra))),
        revealed: members.flatMap((member) => member.revealed),
      };
    }
    return state.lists;
  };
  // The extra reach as it changes the union: none while no circle reaches (`withExtraReach`).
  const grows = state.reaching > 0 ? withExtraReach(1, extra) - 1 : 0;
  return {
    fingerprint: `${state.hash.toString(16)}:${state.members.size}:${grows}`,
    shape,
    visible: (x, y) => grid.visible(x, y),
    sources: () => lists().sources,
    revealed: () => lists().revealed,
  };
};

/** A member's sight changed by a write (a base won, lost or moved; a Flinger level or finish moved): read them again at the next look. */
export const noteMemberChanged = (allianceId: number, userid: number, change: MemberChange): void => {
  for (const state of statesOf(allianceId)) mergeMark(state.dirty, userid, change);
};

/** Someone joined, left or was removed: read the member list again at the next look. */
export const noteMembershipChanged = (allianceId: number): void => {
  for (const state of statesOf(allianceId)) state.recheck = true;
};

/**
 * A member's own sight as just read from Postgres (`sightService.ts`, every 30
 * seconds while they look at the map), compared with what the union holds for
 * them: a difference means a write changed their sight without announcing it,
 * so they are read again at the next look.
 */
export const checkMember = (
  allianceId: number,
  worldid: string,
  userid: number,
  sources: readonly SightSource[],
  revealed: readonly RevealedCell[],
): void => {
  const state = states.get(stateKey(allianceId, worldid));
  if (!state || state.dirty.get(userid)?.all) return;
  const member = state.members.get(userid);
  if (member && sameSources(member.sources, sources) && sameCells(member.revealed, revealed)) return;
  mergeMark(state.dirty, userid, "all");
};

/** Bytes and counts held, for measuring. */
export const allianceSightMemory = (): { alliances: number; gridBytes: number; sources: number } => {
  let gridBytes = 0;
  let sources = 0;
  for (const state of states.values()) {
    gridBytes += state.grid?.bytes ?? 0;
    for (const member of state.members.values()) sources += member.sources.length;
  }
  return { alliances: states.size, gridBytes, sources };
};

/**
 * The database's notices of sight changes are heard again after a gap (the
 * listener's first connect, or a reconnect): anything announced in the gap
 * was missed, so every alliance is read whole at its next look.
 */
export const forgetAllAllianceSights = (): void => {
  listenEpoch += 1;
  states.clear();
};

/** Forgets every alliance (tests). */
export const resetAllianceSights = (): void => {
  states.clear();
  reading.clear();
  building.clear();
  listenEpoch = 0;
};
