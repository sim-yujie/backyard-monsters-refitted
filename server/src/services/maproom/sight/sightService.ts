import { allianceSightKey, allianceSightBuildKey, allianceSightLockKey, allianceSightInvalidationKeys } from "./sightCacheKeys.js";
export { allianceSightKey, allianceSightBuildKey, allianceSightLockKey, allianceSightOldKey } from "./sightCacheKeys.js";
import { BaseType } from "../../../enums/Base.js";
import { AttackLogs } from "../../../database/models/attacklogs.model.js";
import { Save } from "../../../database/models/save.model.js";
import { User } from "../../../database/models/user.model.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { postgres, redis } from "../../../server.js";
import { logger } from "../../../utils/logger.js";
import { flingerLevelsNow, flingerLevelsWithNextChange } from "../../yard/flingerLevelsNow.js";
import type { FlingerClock } from "../../yard/derivedLevels.js";
import type { RevealedCell, SightSource } from "../../../game-rules/maproom/sight.js";
import { withExtraReach } from "../../../game-rules/maproom/range.js";
import { allianceBonusesOfUser } from "../../alliance/allianceBonuses.js";
import {
  attackerRevealedCells,
  ownRevealedCells,
  ownSources,
  sightVersionOf,
  type OwnBaseSave,
} from "./sightBuilder.js";
import { markSightAlliances, markSightUsers } from "../live/liveMarks.js";

/**
 * The Map Room 2 fog of war sight service (issue #329,
 * `docs/design/fog-of-war.md` §4, §9): a player's whole sight — their own
 * circles and always-visible cells, their alliance's union of the same, and
 * the bases of anyone who has ever attacked them — loaded from Postgres and
 * cached in Redis.
 *
 * Nobody reads {@link getPlayerSight} yet: WP2 wires it into `getarea`'s
 * redaction, the new `/worldmapv2/sight` route and the view gate. This WP
 * only has to get the rule right and keep it cheap to ask twice.
 *
 * `sightBuilder.ts` holds the database-free half: given a save's own fields
 * and its outposts' flinger levels, what circles and cells it contributes.
 */

/** Per-player sight: `sight:<uid>`. Own sources and revealed cells only — the alliance union is cached separately. */
export const playerSightKey = (userid: number): string => `sight:${userid}`;

/** The cache's normal life (`fog-of-war.md` §9): never longer than this, and never past Declare War's end. */
export const SIGHT_CACHE_TTL_SECONDS = 30;

/**
 * The alliance union's life (map-lag fix, 25 Nov 2026). Rebuilding it reads
 * every member's yard and outposts: 250-390 ms for 30 members owning ~1,400
 * outposts, every 30 seconds while anyone in the alliance has the map open.
 * Every change to what it holds already drops it at once: a member joining,
 * leaving or being removed (`membership.ts`, `allianceModeration.ts`), a
 * member winning, losing or moving a base or a Flinger level changing on a
 * write (`invalidateSight`), a member's Flinger finish moved by a write
 * (an upgrade started, sped up, helped or cancelled:
 * {@link invalidateSightIfFlingerClockChanged}), an account deleted
 * (`deleteAccount.ts`). The one change no write announces, a member's
 * Flinger upgrade running out on its clock, ends the entry early instead
 * ({@link cachedAllianceSight}). Its
 * members' attackers are not in it (each player's own half, which keeps the
 * 30-second life: a past attacker moving drops nothing).
 */
export const ALLIANCE_SIGHT_CACHE_TTL_SECONDS = 300;

/**
 * Set by a rebuild of the alliance union before it reads, and dropped with
 * the union, so a rebuild that overlapped a drop (and so may have read the
 * members as they were) does not store its stale answer for the union's long
 * life ({@link cachedAllianceSight}).
 */

/** How long a rebuild's mark lasts: well past any rebuild. */
const BUILD_MARK_TTL_SECONDS = 60;

/**
 * A sight circle, tagged with whose it is (`fog-of-war.md` §5.2, §7): the
 * client's minimap paints the two in different tints. Not part of the shared,
 * byte-for-byte-copied rule file — `isVisible` tests `x`, `y` and `reach`
 * alone and does not care which half a circle came from.
 */
export interface TaggedSightSource extends SightSource {
  kind: "own" | "ally";
}

/** A player's complete sight, ready for `isVisible` (`game-rules/maproom/sight.ts`) to test a cell against. */
export interface PlayerSight {
  /** A short fingerprint of `sources` and `revealed`, so a caller can tell when either has changed. */
  sv: string;
  sources: TaggedSightSource[];
  revealed: RevealedCell[];
}

/** One cached half: a player's own, or an alliance's unioned members'. */
interface CachedHalf {
  sources: SightSource[];
  revealed: RevealedCell[];
}

const EMPTY_HALF: CachedHalf = { sources: [], revealed: [] };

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
 * @param userid - The player being asked about.
 * @param worldid - Their Map Room 2 world.
 */
const attackerBasesOn = async (
  userid: number,
  worldid: string,
): Promise<{ x: number; y: number }[]> => {
  const logs = await postgres.em.find(AttackLogs, { defender_userid: userid }, { fields: ["attacker_userid"] });
  const attackerIds = [...new Set(logs.map(({ attacker_userid }) => attacker_userid))];
  if (!attackerIds.length) return [];

  const bases = await postgres.em.find(
    WorldMapCell,
    { world: worldid, uid: { $in: attackerIds } },
    { fields: ["x", "y"] },
  );

  return bases.map(({ x, y }) => ({ x, y }));
};

/** The fields `loadOwnSight` and `loadAllianceSight` need off a main save. */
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
const loadOwnSight = async (user: User): Promise<CachedHalf> => {
  const save = user.save;
  if (!save?.worldid) return EMPTY_HALF;

  const [flingerLevels, attackerBases] = await Promise.all([
    flingerLevelsNow(flingerBaseids([save])),
    attackerBasesOn(user.userid, save.worldid),
  ]);
  const baseSave = asOwnBaseSave(save, flingerLevels);

  return {
    sources: ownSources(baseSave, flingerLevels),
    revealed: [...ownRevealedCells(baseSave), ...attackerRevealedCells(attackerBases)],
  };
};

/**
 * An alliance's unioned sight, uncached: every member on `worldid`'s own
 * circles and own cells (`fog-of-war.md` §3 rule 3 — rules 1 and 2 shared,
 * not rule 4: each player keeps their own attacker history private).
 *
 * @param allianceId - The alliance.
 * @param worldid - Only members on this world contribute (`fog-of-war.md` §8).
 */
const loadAllianceSight = async (
  allianceId: number,
  worldid: string,
): Promise<{ half: CachedHalf; nextChangeIn: number | undefined }> => {
  const members = await postgres.em.find(User, { alliance_id: allianceId }, { fields: ["userid"], disableIdentityMap: true });
  const memberIds = members.map(({ userid }) => userid);
  if (!memberIds.length) return { half: EMPTY_HALF, nextChangeIn: undefined };

  const saves = await postgres.em.find(
    Save,
    { type: BaseType.MAIN, userid: { $in: memberIds }, worldid },
    { fields: SIGHT_SAVE_FIELDS, disableIdentityMap: true },
  );

  const { levels: flingerLevels, nextChangeIn } = await flingerLevelsWithNextChange(
    flingerBaseids(saves),
    ALLIANCE_SIGHT_CACHE_TTL_SECONDS,
  );

  const sources: SightSource[] = [];
  const revealed: RevealedCell[] = [];

  for (const save of saves) {
    const baseSave = asOwnBaseSave(save, flingerLevels);
    sources.push(...ownSources(baseSave, flingerLevels));
    revealed.push(...ownRevealedCells(baseSave));
  }

  return { half: { sources, revealed }, nextChangeIn };
};

/** Reads a cached half, or null on a miss or a value Redis can no longer parse. */
const readCached = async (key: string): Promise<CachedHalf | null> => {
  const raw = await redis.get(key);
  if (!raw) return null;

  try {
    return JSON.parse(raw) as CachedHalf;
  } catch {
    return null;
  }
};

const cachedOwnSight = async (user: User): Promise<CachedHalf> => {
  const key = playerSightKey(user.userid);
  const cached = await readCached(key);
  if (cached) return cached;

  const fresh = await loadOwnSight(user);
  await redis.setex(key, SIGHT_CACHE_TTL_SECONDS, JSON.stringify(fresh));
  return fresh;
};

/** A rebuild lock left by a process that died runs out after this. */
const REBUILD_LOCK_TTL_SECONDS = 10;
/**
 * The union's shortest life, even when a member's Flinger finishes sooner: with one finish a
 * second away it used to be rebuilt every second. A circle grown by a Flinger finish shows up to
 * this late on the map.
 */
export const ALLIANCE_SIGHT_MIN_TTL_SECONDS = 15;


/** Local waiters share work. Foreign-process lock contenders fail closed without polling. */
const allianceBuilds = new Map<string, Promise<CachedHalf>>();
/**
 * Reads the union or shares one local rebuild, including its cancellation retries.
 * A foreign lock gets one cache re-read, then own sight only if still missing;
 * no polling or competing load. A crashed holder's lock expires after 10 seconds.
 */
const cachedAllianceSight = async (allianceId: number, worldid: string): Promise<CachedHalf> => {
  const key = allianceSightKey(allianceId);
  const cached = await readCached(key);
  if (cached) return cached;
  const pending = allianceBuilds.get(key);
  if (pending) return pending;
  const build = rebuildAllianceSight(allianceId, worldid);
  allianceBuilds.set(key, build);
  try { return await build; }
  finally { if (allianceBuilds.get(key) === build) allianceBuilds.delete(key); }
};

/**
 * Re-reads membership and yards after cancellation, at most three times in total.
 * All local waiters share these attempts. Repeated cancellation fails closed.
 */
const rebuildAllianceSight = async (allianceId: number, worldid: string): Promise<CachedHalf> => {
  for (let attempt = 0; attempt < 3; attempt++) {
    const cached = await readCached(allianceSightKey(allianceId));
    if (cached) return cached;
    const half = await tryRebuildAllianceSight(allianceId, worldid);
    if (half) return half;
  }
  return EMPTY_HALF;
};

/** One token-owned load; undefined means invalidation or lock expiry cancelled it. */
const tryRebuildAllianceSight = async (allianceId: number, worldid: string): Promise<CachedHalf | undefined> => {
  const key = allianceSightKey(allianceId);
  const lock = allianceSightLockKey(allianceId);
  const mark = allianceSightBuildKey(allianceId);
  const token = crypto.randomUUID();
  // Acquisition and the cancellation mark must be atomic with invalidation.
  const acquired = await redis.send("EVAL", [`-- bymr:sight-acquire
    if redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2], 'NX') then
      redis.call('SET', KEYS[2], ARGV[1], 'EX', ARGV[3]); return 1
    end
    return 0`, "2", lock, mark, token, String(REBUILD_LOCK_TTL_SECONDS), String(BUILD_MARK_TTL_SECONDS)]);
  if (!Number(acquired)) return (await readCached(key)) ?? EMPTY_HALF;
  try {
    const { half, nextChangeIn } = await loadAllianceSight(allianceId, worldid);
    const life = Math.max(ALLIANCE_SIGHT_MIN_TTL_SECONDS,
      Math.ceil(Math.min(ALLIANCE_SIGHT_CACHE_TTL_SECONDS, nextChangeIn ?? ALLIANCE_SIGHT_CACHE_TTL_SECONDS)));
    const published = await redis.send("EVAL", [`-- bymr:sight-publish
      if redis.call('GET', KEYS[1]) ~= ARGV[1] or redis.call('GET', KEYS[2]) ~= ARGV[1] then return 0 end
      redis.call('SET', KEYS[3], ARGV[2], 'EX', ARGV[3]); return 1`,
      "3", lock, mark, key, token, JSON.stringify(half), String(life)]);
    // An invalidation during the read cancels both publication and this response.
    return Number(published) ? half : undefined;
  } finally {
    await redis.send("EVAL", [`-- bymr:sight-release
      if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
      return 0`, "1", lock, token]);
  }
};

/**
 * A player's complete sight: their own circles and cells, their alliance's
 * union of the same, and every attacker's base — cached in Redis, the own
 * half 30 seconds at most, the alliance union until a change drops it
 * (`fog-of-war.md` §9, {@link ALLIANCE_SIGHT_CACHE_TTL_SECONDS}).
 *
 * A player with no save yet, or a save never placed on a Map Room 2 world,
 * sees nothing: an empty sight, not an error (`emptyAreaResponse.ts` already
 * treats that the same way).
 *
 * @param user - The player. `user.save` is populated here if it is not
 *   already (`user.alliance_id` is a plain column, always loaded).
 */
export const getPlayerSight = async (user: User): Promise<PlayerSight> => {
  await postgres.em.populate(user, ["save"], {
    fields: ["save.basesaveid", ...SIGHT_SAVE_FIELDS.map((field) => `save.${field}` as const)],
  });

  const save = user.save;
  if (!save?.worldid) return { sv: sightVersionOf([], []), sources: [], revealed: [] };

  const own = await cachedOwnSight(user);
  const ally = user.alliance_id
    ? await cachedAllianceSight(user.alliance_id, save.worldid)
    : EMPTY_HALF;

  // Conquest's full Teratorn (+1 attack reach) widens every circle by the
  // same cells, so a target the flinger now reaches is never fogged. Every
  // circle here is the player's or an alliance mate's, and mates share the
  // alliance's bonus. Added after the caches, so a star bought shows at once.
  const extraReach = user.alliance_id ? (await allianceBonusesOfUser(postgres.em, user.userid)).reach : 0;
  const widen = (source: SightSource): SightSource =>
    extraReach > 0 ? { ...source, reach: withExtraReach(source.reach, extraReach) } : source;
  const ownSources = own.sources.map(widen);
  const allySources = ally.sources.map(widen);

  const revealed = [...own.revealed, ...ally.revealed];
  // The fingerprint is taken on the untagged circles, so `kind` (added only
  // for the minimap's two-tint drawing) can never change `sv` on its own.
  const sv = sightVersionOf([...ownSources, ...allySources], revealed);
  const sources: TaggedSightSource[] = [
    ...ownSources.map((source) => ({ ...source, kind: "own" as const })),
    ...allySources.map((source) => ({ ...source, kind: "ally" as const })),
  ];

  return { sv, sources, revealed };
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
 * Drops an alliance's cached unioned sight: a member joined or left
 * (`fog-of-war.md` §9).
 *
 * @param allianceId - The alliance whose membership changed.
 */
export const invalidateAllianceSight = (allianceId: number): Promise<number> => {
  markSightAlliances([allianceId]);
  return redis.del(...allianceSightInvalidationKeys(allianceId));
};

/** A player's alliance, read fresh for a caller holding only their id. */
const allianceIdOf = async (userid: number): Promise<Pick<User, "userid" | "alliance_id">> => {
  const row = await postgres.em.findOne(User, { userid }, { fields: ["userid", "alliance_id"] });
  return { userid, alliance_id: row?.alliance_id ?? null };
};

/**
 * Drops a player's own cached sight and, when they have one, their
 * alliance's cached union too: a player's own sources or revealed cells
 * changed (a flinger level, a won, lost or relocated base), so whatever the
 * alliance cache combined them into is stale as well (`fog-of-war.md` §9).
 * `invalidatePlayerSight`/`invalidateAllianceSight` stay the right call on
 * their own where only one side moved (an attacker's revealed base is never
 * shared into the alliance union).
 *
 * @param who - The affected player, already loaded (`alliance_id` read
 *   straight off it), or just their id for a caller holding only the other
 *   side's `Save` (a takeover's previous owner, a relocate invite's
 *   inviter).
 */
export const invalidateSight = async (who: number | Pick<User, "userid" | "alliance_id">): Promise<void> => {
  const { userid, alliance_id } = typeof who === "number" ? await allianceIdOf(who) : who;

  await invalidatePlayerSight(userid);
  if (alliance_id) await invalidateAllianceSight(alliance_id);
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
 */
export const invalidateSightIfFlingerChanged = async (
  user: number | Pick<User, "userid" | "alliance_id">,
  before: number | undefined,
  after: number | undefined,
): Promise<void> => {
  if (before === after) return;
  await invalidateSight(user);
};

/**
 * {@link invalidateSight} when a write moved a yard's Flinger level or the
 * moment its countdown runs out ({@link FlingerClock}). The alliance union
 * runs out at the first member's Flinger finish it read
 * ({@link cachedAllianceSight}); an upgrade started, sped up, helped or
 * cancelled after that changes the moment without changing the level, so
 * only this drops it in time. Call it once the write has committed.
 *
 * @param user - The yard's owner, loaded or just their id.
 * @param before - `flingerClockOf` the yard before the write (undefined: the
 *   write did not happen, nothing to drop).
 * @param after - `flingerClockOf` the yard as written.
 */
export const invalidateSightIfFlingerClockChanged = async (
  user: number | Pick<User, "userid" | "alliance_id">,
  before: FlingerClock | undefined,
  after: FlingerClock | undefined,
): Promise<void> => {
  if (!before || !after) return;
  if (before.level === after.level && before.changeAt === after.changeAt) return;
  await invalidateSight(user);
};

/**
 * {@link invalidateSightIfFlingerChanged} for a yard an attack has just
 * landed on: the landing's catch-up can finish a Flinger upgrade
 * (`syncAttackedYardLevels`). Called after the landing commits, so it never
 * throws: a cache it could not drop runs out by itself within
 * {@link SIGHT_CACHE_TTL_SECONDS}, and the attack must not fail for it.
 *
 * @param yard - The defender's row as it was written: its owner and new `flinger`.
 * @param flingerBefore - Its `flinger` before the catch-up.
 */
export const invalidateSightAfterLanding = async (
  yard: Pick<Save, "userid" | "flinger">,
  flingerBefore: number | undefined,
): Promise<void> => {
  try {
    await invalidateSightIfFlingerChanged(yard.userid, flingerBefore, yard.flinger);
  } catch (error) {
    logger.warn("Sight of {userid} not dropped after an attack finished their Flinger upgrade", {
      userid: yard.userid,
      error,
    });
  }
};
