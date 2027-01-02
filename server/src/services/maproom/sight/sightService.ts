export {
  allianceSightKey,
  allianceSightBuildKey,
  allianceSightGenerationKey,
  allianceSightLockKey,
  allianceSightOldKey,
} from "./sightCacheKeys.js";
import type { Save } from "../../../database/models/save.model.js";
import { User } from "../../../database/models/user.model.js";
import { postgres, redis } from "../../../server.js";
import { logger } from "../../../utils/logger.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { flingerLevelsWithNextChange } from "../../yard/flingerLevelsNow.js";
import { FLINGER_CLOCK_HORIZON_SECONDS, type FlingerClock } from "../../yard/derivedLevels.js";
import { isVisible, type RevealedCell, type SightSource } from "../../../game-rules/maproom/sight.js";
import { MAP_HEIGHT, MAP_WIDTH, withExtraReach, type HexShape } from "../../../game-rules/maproom/range.js";
import {
  NO_ALLIANCE,
  baseNumber,
  cellNumber,
  isWorldCell,
  readSightVersion,
  sightVersion,
  versionOfNumbers,
  type SightChanges,
} from "../../../game-rules/maproom/sightCells.js";
import { mr2HexShape } from "../../../config/MapRoom2Config.js";
import { allianceBonusesOfUser } from "../../alliance/allianceBonuses.js";
import {
  attackerRevealedCells,
  ownRevealedCells,
  ownSources,
  type OwnBaseSave,
} from "./sightBuilder.js";
import { markSightAlliances, markSightUsers } from "../live/liveMarks.js";
import {
  allianceSight,
  checkMember,
  noteMemberChanged,
  noteMembershipChanged,
  type AllianceSightView,
  type MemberChange,
} from "./allianceSight.js";
import { playerPart } from "./sightHistory.js";
import { sightNear, zoneCellKey, zoneVisibility } from "./zoneVisibility.js";

/**
 * The Map Room 2 fog of war sight service (issue #329,
 * `docs/design/fog-of-war.md` §4, §9): a player's whole sight — their own
 * circles and always-visible cells, their alliance's union of the same, and
 * the bases of anyone who has ever attacked them. The player's own half is
 * loaded from Postgres and cached in Redis for 30 seconds; the alliance's
 * union is kept up to date in memory (`allianceSight.ts`, patch 11.8).
 *
 * Read by `getarea`'s redaction, the live map and the view gate
 * ({@link getPlayerSightView}: the version and each zone's cells) and by the
 * `/worldmapv2/sight` route (`since`: what changed since the sight a map
 * holds; for a page from before that, {@link getPlayerSight}: the whole lists).
 *
 * `sightBuilder.ts` holds the database-free half: given a save's own fields
 * and its outposts' flinger levels, what circles and cells it contributes.
 */

/** Per-player sight: `sight:<uid>`. Own sources and revealed cells only — the alliance union is cached separately. */
export const playerSightKey = (userid: number): string => `sight:${userid}`;

/** The cache's normal life (`fog-of-war.md` §9): never longer than this, and never past Declare War's end. */
export const SIGHT_CACHE_TTL_SECONDS = 30;

/**
 * A sight circle, tagged with whose it is (`fog-of-war.md` §5.2, §7): the
 * client's minimap paints the two in different tints. Not part of the shared,
 * byte-for-byte-copied rule file — `isVisible` tests `x`, `y` and `reach`
 * alone and does not care which half a circle came from.
 */
export interface TaggedSightSource extends SightSource {
  kind: "own" | "ally";
}

/**
 * Each cell of a `getarea` zone (`x..x+width`, `y..y+height`, unwrapped) mapped
 * to whether the sight shows it, exactly as `zoneVisibility.ts` answers it over
 * the sight's whole list of circles and cells.
 */
export type ZoneVisibilityOf = (x: number, y: number, width: number, height: number, shape: HexShape) => Map<string, boolean>;

/** A player's sight as the map's cells are cut to it (`getarea`, the live map, the view gate). */
export interface PlayerSightView {
  /** The sight's version (`game-rules/maproom/sightCells.ts`), so a caller (the client) can tell when it has changed. */
  sv: string;
  zone: ZoneVisibilityOf;
  /** What brings a map holding the sight `have` ("" for none) to this one. */
  since: (have: string) => SightChanges;
  /** When (Unix seconds) the sight next changes with nothing written: a Flinger's countdown running out. */
  dueAt: number | undefined;
}

/** A player's complete sight, ready for `isVisible` (`game-rules/maproom/sight.ts`) to test a cell against. */
export interface PlayerSight extends PlayerSightView {
  sources: TaggedSightSource[];
  revealed: RevealedCell[];
}

/** A player's own half, as cached. */
interface OwnHalf {
  /** Their own circles. */
  sources: SightSource[];
  /** Their own cells. */
  cells: RevealedCell[];
  /** The bases of everyone who ever attacked them. */
  attackers: RevealedCell[];
  /** When (Unix seconds) one of their Flingers next changes by its clock alone. */
  dueAt?: number;
}

const EMPTY_HALF: OwnHalf = { sources: [], cells: [], attackers: [] };

/**
 * The main yards' and outposts' `baseid`s whose Flinger levels a sight needs.
 *
 * @param saves - The main saves (one player's own, or every member's of an alliance).
 */
const flingerBaseids = (saves: readonly Pick<Save, "baseid" | "outposts">[]): (string | undefined)[] =>
  saves.flatMap((save) => [save.baseid, ...(save.outposts ?? []).map(([, , baseid]) => baseid)]);

/**
 * Every base, on `worldid`, owned by someone who has ever attacked `userid`
 * (`bym.attack_logs`, `defender_userid = userid`; an outpost attack logs the
 * same `defender_userid` as the owner's main yard, so those count too).
 * Never expires and is never pruned by date.
 *
 * One query, plain rows (17 Dec 2026, database-read audit): each attacker
 * once (it read every attack-log row as an entity), and only `x, y` of
 * their cells, never an entity (a big attacker owns 1,000+ cells).
 */
export const ATTACKER_BASES_SQL = `
  SELECT c.x, c.y FROM bym.world_map_cell c
  WHERE c.world_id = ? AND c.uid IN (SELECT DISTINCT l.attacker_userid FROM bym.attack_logs l WHERE l.defender_userid = ?)`;

/**
 * @param userid - The player being asked about.
 * @param worldid - Their Map Room 2 world.
 */
const attackerBasesOn = async (
  userid: number,
  worldid: string,
): Promise<{ x: number; y: number }[]> => {
  const bases = await postgres.em.execute<{ x: number; y: number }[]>(ATTACKER_BASES_SQL, [worldid, userid]);
  return bases.map(({ x, y }) => ({ x: Number(x), y: Number(y) }));
};

/** The fields `loadOwnSight` needs off a main save. */
const SIGHT_SAVE_FIELDS = ["baseid", "homebase", "flinger", "outposts", "worldid"] as const;

/**
 * A main save as the sight rule reads it, with its Flinger level as of now
 * (`flingerLevelsNow`) in place of the `flinger` column, falling back to the
 * column for a row the lookup did not find.
 */
const asOwnBaseSave = (
  save: Pick<Save, "baseid" | "homebase" | "flinger" | "outposts">,
  flingerLevels: ReadonlyMap<string, number | undefined>,
): OwnBaseSave => ({
  homebase: save.homebase,
  flinger: flingerLevels.has(save.baseid) ? flingerLevels.get(save.baseid) : save.flinger,
  outposts: save.outposts ?? [],
});

/**
 * `user`'s own sight, uncached: their main yard and outposts' circles, plus
 * their own cells and every attacker's base as revealed cells.
 *
 * @param user - The player, with `user.save` already populated
 *   ({@link SIGHT_SAVE_FIELDS}).
 */
const loadOwnSight = async (user: User): Promise<OwnHalf> => {
  const save = user.save;
  if (!save?.worldid) return EMPTY_HALF;

  const now = getCurrentDateTime();
  const [{ levels: flingerLevels, nextChangeIn }, attackerBases] = await Promise.all([
    flingerLevelsWithNextChange(flingerBaseids([save]), FLINGER_CLOCK_HORIZON_SECONDS),
    attackerBasesOn(user.userid, save.worldid),
  ]);
  const baseSave = asOwnBaseSave(save, flingerLevels);
  const sources = ownSources(baseSave, flingerLevels);
  const cells = ownRevealedCells(baseSave);
  // The alliance's union holds the same circles and cells for them: if it does not, a write changed
  // their sight without saying so, and the union reads them again (`allianceSight.ts`).
  if (user.alliance_id) checkMember(user.alliance_id, save.worldid, user.userid, sources, cells);

  return {
    sources,
    cells,
    attackers: attackerRevealedCells(attackerBases),
    ...(nextChangeIn !== undefined && { dueAt: now + nextChangeIn }),
  };
};

/** Reads a cached half, or null on a miss or a value Redis can no longer parse. */
const readCached = async (key: string): Promise<OwnHalf | null> => {
  const raw = await redis.get(key);
  if (!raw) return null;

  try {
    const half = JSON.parse(raw) as Partial<OwnHalf>;
    // A half written by the server before this one has no `attackers`.
    return half.sources && half.cells && half.attackers ? (half as OwnHalf) : null;
  } catch {
    return null;
  }
};

const cachedOwnSight = async (user: User): Promise<OwnHalf> => {
  const key = playerSightKey(user.userid);
  const cached = await readCached(key);
  if (cached) return cached;

  const fresh = await loadOwnSight(user);
  // Never kept past the moment one of their own Flingers finishes: their own ground shows at once.
  const left = fresh.dueAt === undefined ? SIGHT_CACHE_TTL_SECONDS : fresh.dueAt - getCurrentDateTime();
  if (left > 0) await redis.setex(key, Math.min(SIGHT_CACHE_TTL_SECONDS, left), JSON.stringify(fresh));
  return fresh;
};

/** A zone coordinate onto the world's `0..size-1` (a zone can run past the edge). */
const wrap = (n: number, size: number): number => ((n % size) + size) % size;

/** What a look at a player's sight is made of, before it is shaped for a caller. */
interface ResolvedSight {
  userid: number;
  /** The player's own circles (widened), their cells and attackers' bases. */
  own: OwnHalf;
  ownNumbers: readonly number[];
  attackerNumbers: readonly number[];
  /** The versions of those two. */
  ownVersion: string;
  attackerVersion: string;
  /** Their alliance's union on their world, or null outside an alliance. */
  ally: AllianceSightView | null;
}

/**
 * The player's own bases as the map is sent them: each cell once, with the
 * longest reach on it. Every base stands on a whole cell of the world (the map
 * places them); anything else could not be drawn and is left out here only.
 */
const ownNumbersOf = ({ sources, cells }: OwnHalf): number[] => {
  const reaches = new Map<number, { x: number; y: number; reach: number }>();
  for (const { x, y } of cells) if (isWorldCell(x, y)) reaches.set(cellNumber(x, y), { x, y, reach: 0 });
  for (const { x, y, reach } of sources) {
    const known = isWorldCell(x, y) ? reaches.get(cellNumber(x, y)) : undefined;
    if (known) known.reach = Math.max(known.reach, reach);
  }
  return [...reaches.values()].map(({ x, y, reach }) => baseNumber(x, y, reach));
};

const attackerNumbersOf = ({ attackers }: OwnHalf): number[] => [
  ...new Set(attackers.filter(({ x, y }) => isWorldCell(x, y)).map(({ x, y }) => cellNumber(x, y))),
];

const resolved = (userid: number, own: OwnHalf, ally: AllianceSightView | null): ResolvedSight => {
  const ownNumbers = ownNumbersOf(own);
  const attackerNumbers = attackerNumbersOf(own);
  return {
    userid,
    own,
    ownNumbers,
    attackerNumbers,
    ownVersion: versionOfNumbers(ownNumbers),
    attackerVersion: versionOfNumbers(attackerNumbers),
    ally,
  };
};

const versionOf = ({ ownVersion, attackerVersion, ally }: ResolvedSight): string =>
  sightVersion({ own: ownVersion, att: attackerVersion, ally: ally ? ally.version() : NO_ALLIANCE });

/**
 * What brings a map holding the sight `have` to this one: each of the three
 * sets only if its version moved, as the numbers that changed where the older
 * version is remembered (`sightHistory.ts`), else whole.
 */
const sinceOf = (sight: ResolvedSight, have: string): SightChanges => {
  const { userid, ownVersion, attackerVersion, ally } = sight;
  const held = readSightVersion(have);
  const own = playerPart(userid, "own", held?.own, ownVersion, Uint32Array.from(sight.ownNumbers).sort());
  const att = playerPart(userid, "att", held?.att, attackerVersion, Uint32Array.from(sight.attackerNumbers).sort());
  // The union may have moved on since the look: its version and its cells are both read here, in one go.
  const sv = versionOf(sight);
  const heldAlly = held?.ally === NO_ALLIANCE ? undefined : held?.ally;
  const allyPart = ally
    ? ally.since(heldAlly)
    : held?.ally === NO_ALLIANCE
      ? undefined
      : { w: 1 as const, d: "" };
  return { sv, ...(own && { own }), ...(att && { att }), ...(allyPart && { ally: allyPart }) };
};

/**
 * A player's sight: their own half (cached 30 s in Redis) and their alliance's
 * union, kept up to date in memory (`allianceSight.ts`).
 */
const resolveSight = async (user: User): Promise<ResolvedSight> => {
  await postgres.em.populate(user, ["save"], {
    fields: ["save.basesaveid", ...SIGHT_SAVE_FIELDS.map((field) => `save.${field}` as const)],
  });

  const save = user.save;
  if (!save?.worldid) return resolved(user.userid, EMPTY_HALF, null);

  const own = await cachedOwnSight(user);
  // Conquest's full Teratorn (+1 attack reach) widens every circle by the
  // same cells, so a target the flinger now reaches is never fogged. Every
  // circle here is the player's or an alliance mate's, and mates share the
  // alliance's bonus. Added after the caches, so a star bought shows at once.
  const extraReach = user.alliance_id ? (await allianceBonusesOfUser(postgres.em, user.userid)).reach : 0;
  const ally = user.alliance_id ? await allianceSight(user.alliance_id, save.worldid, extraReach, mr2HexShape()) : null;

  const widen = (source: SightSource): SightSource =>
    extraReach > 0 ? { ...source, reach: withExtraReach(source.reach, extraReach) } : source;
  return resolved(user.userid, { ...own, sources: own.sources.map(widen) }, ally);
};

/** The sooner of two moments, either of which may never come. */
const sooner = (a: number | undefined, b: number | undefined): number | undefined =>
  a === undefined ? b : b === undefined ? a : Math.min(a, b);

/** The player's own cells and attackers' bases: what shows with no circle over it. */
const shownCells = ({ cells, attackers }: OwnHalf): RevealedCell[] => [...cells, ...attackers];

/**
 * {@link ZoneVisibilityOf} for a resolved sight: the union's grid, or the own
 * half's circles and cells near the zone, asked of the shared rule.
 */
const zoneOf = ({ own, ally }: ResolvedSight): ZoneVisibilityOf => (x, y, width, height, shape) => {
  const shown = shownCells(own);
  // No union, or one kept for another hex shape: the lists, as `zoneVisibility.ts` always asked them.
  if (!ally || ally.shape !== shape) {
    const sources = ally ? [...own.sources, ...ally.sources()] : own.sources;
    const revealed = ally ? [...shown, ...ally.revealed()] : shown;
    return zoneVisibility({ sources, revealed }, x, y, width, height, shape);
  }
  const near = sightNear(own.sources, shown, x, y, width, height);
  const visibility = new Map<string, boolean>();
  for (let cellX = x; cellX <= x + width; cellX++) {
    for (let cellY = y; cellY <= y + height; cellY++) {
      const wrapped = { x: wrap(cellX, MAP_WIDTH), y: wrap(cellY, MAP_HEIGHT) };
      const seen = ally.visible(wrapped.x, wrapped.y) || isVisible(wrapped, near.sources, near.revealed, shape);
      visibility.set(zoneCellKey(cellX, cellY), seen);
    }
  }
  return visibility;
};

const viewOf = (sight: ResolvedSight): PlayerSightView => ({
  sv: versionOf(sight),
  zone: zoneOf(sight),
  since: (have) => sinceOf(sight, have),
  dueAt: sooner(sight.own.dueAt, sight.ally?.dueAt),
});

/**
 * A player's sight as the map's cells are cut to it: its version and each
 * zone's cells (`getarea`, the live map, the view gate). Never lists the
 * alliance's circles, so a member of a big alliance pays for their own half
 * only.
 *
 * @param user - The player. `user.save` is populated here if it is not
 *   already (`user.alliance_id` is a plain column, always loaded).
 */
export const getPlayerSightView = async (user: User): Promise<PlayerSightView> => {
  return viewOf(await resolveSight(user));
};

/**
 * A player's complete sight: their own circles and cells, their alliance's
 * union of the same, and every attacker's base (`fog-of-war.md` §9). The own
 * half is cached in Redis for 30 seconds at most; the alliance union is kept
 * up to date in memory (`allianceSight.ts`).
 *
 * A player with no save yet, or a save never placed on a Map Room 2 world,
 * sees nothing: an empty sight, not an error (`emptyAreaResponse.ts` already
 * treats that the same way).
 *
 * @param user - The player. `user.save` is populated here if it is not
 *   already (`user.alliance_id` is a plain column, always loaded).
 */
export const getPlayerSight = async (user: User): Promise<PlayerSight> => {
  const sight = await resolveSight(user);
  const { own, ally } = sight;
  const sources: TaggedSightSource[] = [
    ...own.sources.map((source) => ({ ...source, kind: "own" as const })),
    ...(ally?.sources() ?? []).map((source) => ({ ...source, kind: "ally" as const })),
  ];
  const revealed = [...shownCells(own), ...(ally?.revealed() ?? [])];
  return { ...viewOf(sight), sources, revealed };
};

/**
 * Drops a player's cached own sight: their flinger level changed, they won,
 * lost or relocated a base, or a new attack log just named them as defender
 * (`fog-of-war.md` §9). Never touches their alliance's cache.
 *
 * @param userid - The player whose sight changed.
 */
export const invalidatePlayerSight = (userid: number): Promise<number> => {
  // The live map (beta 9): their open map asks `/sight` again (`chat/liveGateway.ts`).
  markSightUsers([userid]);
  return redis.del(playerSightKey(userid));
};

/**
 * An alliance's member list changed: someone joined, left or was removed
 * (`fog-of-war.md` §9). The union reads its member list again at its next look
 * (`allianceSight.ts`), and the members' open maps ask `/sight` again.
 *
 * @param allianceId - The alliance whose membership changed.
 * @returns 0, as the Redis drop it replaced answered for a key with nothing left to drop.
 */
export const invalidateAllianceSight = async (allianceId: number): Promise<number> => {
  markSightAlliances([allianceId]);
  noteMembershipChanged(allianceId);
  return 0;
};

/** A player's alliance, read fresh for a caller holding only their id. */
const allianceIdOf = async (userid: number): Promise<Pick<User, "userid" | "alliance_id">> => {
  const row = await postgres.em.findOne(User, { userid }, { fields: ["userid", "alliance_id"] });
  return { userid, alliance_id: row?.alliance_id ?? null };
};

/**
 * Drops a player's own cached sight and, when they have one, has their
 * alliance's union read them again at its next look: a player's own sources
 * or revealed cells changed (a flinger level, a won, lost or relocated base),
 * so their part of the union is stale as well (`fog-of-war.md` §9).
 * `invalidatePlayerSight`/`invalidateAllianceSight` stay the right call on
 * their own where only one side moved (an attacker's revealed base is never
 * shared into the alliance union).
 *
 * @param who - The affected player, already loaded (`alliance_id` read
 *   straight off it), or just their id for a caller holding only the other
 *   side's `Save` (a takeover's previous owner, a relocate invite's
 *   inviter).
 * @param change - What the union reads again for them: `all` (the default)
 *   every one of their Flingers; `{ yards }` those yards' Flingers (a write
 *   on one yard); `bases` only yards new to them, for a write that moved or
 *   traded bases but changed no Flinger (a takeover).
 */
export const invalidateSight = async (
  who: number | Pick<User, "userid" | "alliance_id">,
  change: MemberChange = "all",
): Promise<void> => {
  const { userid, alliance_id } = typeof who === "number" ? await allianceIdOf(who) : who;

  await invalidatePlayerSight(userid);
  if (alliance_id) {
    markSightAlliances([alliance_id]);
    noteMemberChanged(alliance_id, userid, change);
  }
};

/**
 * {@link invalidateSight}, but only when a save's `flinger` actually moved —
 * `syncDerivedLevels` runs on every yard write regardless, and most leave it
 * unchanged (`derivedLevels.ts`).
 *
 * @param user - The save's owner, loaded or just their id (an outpost's own
 *   flinger level is cached under its main yard owner's sight, the same key
 *   `playerSightKey` uses).
 * @param before - `save.flinger` read before the write that might have
 *   changed it.
 * @param after - `save.flinger` read after.
 * @param yard - The `baseid` of the yard written, when known: the alliance's
 *   union then reads only that Flinger of theirs again (else all of them).
 */
export const invalidateSightIfFlingerChanged = async (
  user: number | Pick<User, "userid" | "alliance_id">,
  before: number | undefined,
  after: number | undefined,
  yard?: string,
): Promise<void> => {
  if (before === after) return;
  await invalidateSight(user, yard ? { yards: [yard] } : "all");
};

/**
 * {@link invalidateSight} when a write moved a yard's Flinger level or the
 * moment its countdown runs out ({@link FlingerClock}). The alliance union
 * reads a member's Flinger again when its clock runs out
 * (`allianceSight.ts`); an upgrade started, sped up, helped or cancelled
 * after that changes the moment without changing the level, so only this
 * tells it. Call it once the write has committed.
 *
 * @param user - The yard's owner, loaded or just their id.
 * @param before - `flingerClockOf` the yard before the write (undefined: the
 *   write did not happen, nothing to drop).
 * @param after - `flingerClockOf` the yard as written.
 * @param yard - The `baseid` of that yard, when known (as above).
 */
export const invalidateSightIfFlingerClockChanged = async (
  user: number | Pick<User, "userid" | "alliance_id">,
  before: FlingerClock | undefined,
  after: FlingerClock | undefined,
  yard?: string,
): Promise<void> => {
  if (!before || !after) return;
  if (before.level === after.level && before.changeAt === after.changeAt) return;
  await invalidateSight(user, yard ? { yards: [yard] } : "all");
};

/**
 * {@link invalidateSightIfFlingerChanged} for a yard an attack has just
 * landed on: the landing's catch-up can finish a Flinger upgrade
 * (`syncAttackedYardLevels`). Called after the landing commits, so it never
 * throws: the attack must not fail for it (the own cache runs out by itself
 * within {@link SIGHT_CACHE_TTL_SECONDS}, and the union reads the yard again
 * when the owner's own sight is next read, `allianceSight.ts`'s `checkMember`).
 *
 * @param yard - The defender's row as it was written: its owner and new `flinger`.
 * @param flingerBefore - Its `flinger` before the catch-up.
 */
export const invalidateSightAfterLanding = async (
  yard: Pick<Save, "userid" | "flinger"> & { baseid?: string },
  flingerBefore: number | undefined,
): Promise<void> => {
  try {
    await invalidateSightIfFlingerChanged(yard.userid, flingerBefore, yard.flinger, yard.baseid);
  } catch (error) {
    logger.warn("Sight of {userid} not dropped after an attack finished their Flinger upgrade", {
      userid: yard.userid,
      error,
    });
  }
};
