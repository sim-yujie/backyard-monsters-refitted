import type { Context } from "koa";
import type { User } from "../../../database/models/user.model.js";
import { newVersionErr } from "../../../errors/errors.js";
import { COMPATIBLE_RULES_VERSIONS } from "../../../game-rules/combat/rulesCompat.js";
import { EVENT_OF_YARD } from "../../../game-data/tribes/events/index.js";
import { logger } from "../../../utils/logger.js";
import { RULES_VERSION } from "../../defences/rulesVersion.js";
import { ATTACK_STATS_VERSION } from "../../../game-data/stats/attackStatsVersion.js";

/**
 * The battle-rules stamp a game page sends (owner's fix 1, Desk 8, 23 Nov
 * 2026). After 8.3 went live, pages still on 8.2 fought the old yard layout
 * while the server replayed the new one: every save was refused, the server's
 * own replay landed instead, and each refusal flagged the player as a cheat.
 *
 * Now the page sends its rules version (its copy of the combat MANIFEST's
 * `version`) as `rules` when it starts an attack and with the save:
 *
 * - At the start, a stamp these rules do not play (missing, older, or not in
 *   {@link COMPATIBLE_RULES_VERSIONS}) is refused with `newVersionErr`
 *   before anything is spent. The server decides, so a cached page cannot
 *   slip through; a page from before this fix sends none and is refused.
 * - The session an attack start mints records the server's rules
 *   (`newAttackSession`). A save whose battle disagrees with the replay is
 *   an old page's, landed as before but never flagged, when its session was
 *   minted under rules these no longer play (or before sessions carried any).
 *
 * The game version is not compared: a release that leaves the battle rules
 * alone leaves the version alone, and forces no reload. One string compare
 * per attack start, on a field the request already carries.
 *
 * This file is outside `game-rules/combat`, so it is not in the MANIFEST and
 * changing it changes no rules version.
 */

/** The request field the stamp travels in, on an attack start and on `/base/save`. */
export const RULES_FIELD = "rules";

/** Longest stamp kept for the log line: a version is 16 hex. */
const STAMP_LOG_LENGTH = 32;

/**
 * Whether battles stamped `stamp` play the same on the rules `ours`: the same
 * version, or one listed as compatible. Anything that is not a string (no
 * stamp at all) does not.
 */
export const stampPlays = (
  stamp: unknown,
  ours: string = RULES_VERSION,
  compatible: readonly string[] = COMPATIBLE_RULES_VERSIONS
): boolean => typeof stamp === "string" && (stamp === ours || compatible.includes(stamp));

/** The stamp as a log line shows it: cut short, or null when none was sent. */
export const stampForLog = (stamp: unknown): string | null =>
  typeof stamp === "string" ? stamp.slice(0, STAMP_LOG_LENGTH) : null;

/** The stamp a request body carries, if any. */
export const stampOf = (body: unknown): unknown =>
  typeof body === "object" && body !== null ? (body as Record<string, unknown>)[RULES_FIELD] : undefined;

/**
 * Rules versions whose battles still play (they are in
 * {@link COMPATIBLE_RULES_VERSIONS}, so their defence replays stay
 * watchable) but whose pages must reload before they start an attack: what
 * changed is how the page builds an attack, not how a battle is fought.
 *
 * - `340b93ee964833b5` (v2.0.0-beta.10): its page fills every normal fling to
 *   2,250, and from patch 10.1 the room follows the attacker's Flinger level
 *   (`flingRoomAt`, owner 4 Dec 2026). Refused at its start, it reloads into
 *   a page that reads the room from the attack load; an attack it started
 *   before the release has a session with no room, held to 2,250 as before
 *   (`flingRoomOf`), so a page left open across the release is never refused
 *   for it, nor reported.
 *
 * Empty since Korath's Breath of Fire pace (owner, 5 Dec 2026) and patch
 * 10.2's wall rule (owner, 6 Dec 2026): beta 10's battles no longer play the
 * same (`rulesCompat.ts`), so its page is refused at the start as any older
 * page is, and the entry has nothing left to do.
 *
 * - `9f05c4c5b956e6fd` (v2.0.0-beta.12.3): its page fights a player's own
 *   Krampus by his level, with Frostbite at every level (owner, 20 Dec 2026,
 *   patch 12.4: his abilities now come from crystals). Its battles still play
 *   (`rulesCompat.ts`), but a page left open on it would go on giving him
 *   abilities no crystal unlocked, so it reloads before it starts an attack;
 *   an attack it started before the release replays with him by his level
 *   (`battle.ts`, `KRAMPUS_CRYSTALS_RULES`).
 * - `360e219400be7aa3` (v2.0.0-beta.12.4): its page heals a Housing Bunker's
 *   hurt defender that walks back in (bug #103), so its picture of an Inferno
 *   fight would part from the server's. An attack it started before the
 *   release replays with that healing (`battle.ts`, `HOUSED_WOUNDS_RULES`).
 *   Its loot counter also runs past an outpost owner's bank (22 Dec 2026),
 *   as 12.3's does; an attack open across the release keeps that counter and
 *   is held to the bank where it lands (`defenderLoss.ts`, `heldToOwnersBank`).
 * - The rest, up to `263b5454c9a18c59` (v2.0.0-beta.13 to 13.2): their pages
 *   have a Defensive Fomor pick his own building while nobody is hurt (patch
 *   13.3: he stays with the biggest group), so their picture of the fight
 *   would part from the server's. An attack one started before the release
 *   replays as it was fought (`battle.ts`, `fomorStays`).
 */
export const RELOAD_PAGE_RULES_VERSIONS: readonly string[] = [
  "9f05c4c5b956e6fd",
  "360e219400be7aa3",
  "9a8915907a969c6d",
  "6911a2cd02932ea0",
  "67961ef58a34fea3",
  "74a85d5971b25e41",
  "263b5454c9a18c59",
];

/**
 * Whether a page stamped `stamp` may start an attack: its rules play
 * ({@link stampPlays}) and are not ones a page must reload from
 * ({@link RELOAD_PAGE_RULES_VERSIONS}).
 */
export const pageMayAttack = (
  stamp: unknown,
  ours: string = RULES_VERSION,
  compatible: readonly string[] = COMPATIBLE_RULES_VERSIONS,
  reload: readonly string[] = RELOAD_PAGE_RULES_VERSIONS
): boolean => stampPlays(stamp, ours, compatible) && (stamp === ours || !reload.includes(stamp as string));

/**
 * The older rules versions under which Brukkarg War's yards already fight with
 * Brukkarg's powers (owner, 23 Dec 2026, beta 13; `BattleOptions.brukkarg`).
 * Beta 13's to 13.2's, `263b5454c9a18c59`, which patch 13.3's Fomor replaced,
 * and 13.3's to 13.12's, `a5846452f7f1bcf1`, which beta 14's Compounds replaced.
 * A page from before the bonus yards (24 Dec 2026) knows no powers for
 * 916-918 and was never live. When a later change moves the version again,
 * list the one it replaces here.
 */
const BRUKKARG_POWERS_RULES: readonly string[] = ["263b5454c9a18c59", "a5846452f7f1bcf1"];

/**
 * Whether a page or a session stamped `stamp` fights Brukkarg War's yards with
 * his powers. An attack started under older rules lands with ordinary towers
 * and no mist, as its page showed (`battle.ts`); an older page may start no new
 * one, though its rules play every other fight ({@link requirePageRules}).
 */
export const knowsBrukkargPowers = (stamp: unknown): boolean =>
  typeof stamp === "string" && (stamp === RULES_VERSION || BRUKKARG_POWERS_RULES.includes(stamp));

/**
 * Refuses an attack start from a page whose battle rules are not the
 * server's. Call it first on every attack-start route, before anything is
 * read for the attack or written: the refusal costs the player nothing.
 *
 * @param route - Which start, for the log line ("base/load", "inferno:descent"...).
 * @param baseid - The yard attacked, when it may be an event's.
 * @throws {ClientSafeError} `newVersionErr` when the stamp does not play, is
 *   one a page must reload from ({@link RELOAD_PAGE_RULES_VERSIONS}), or knows
 *   nothing of the Brukkarg War yard attacked ({@link knowsBrukkargPowers}).
 */
export const requirePageRules = (
  ctx: Context,
  user: Pick<User, "userid" | "username">,
  stamp: unknown,
  route: string,
  baseid?: unknown
): void => {
  const brukkargYard = EVENT_OF_YARD.get(String(baseid)) === "brukwar";
  if (pageMayAttack(stamp) && (!brukkargYard || knowsBrukkargPowers(stamp))) return;
  logger.info("Attack start refused for {username}: the page plays older battle rules ({sent})", {
    event: "attack-start-old-page",
    route,
    userid: user.userid,
    username: user.username,
    sent: stampForLog(stamp),
    ours: RULES_VERSION,
    ip: ctx.ip,
  });
  throw newVersionErr();
};

/**
 * Refuses "Next wave" of Brukkarg War from a page that does not know his
 * catapult: the server would land shots the page neither warns of nor shows.
 * Every other wave event plays on any page, stamped or not.
 *
 * @throws {ClientSafeError} `newVersionErr`, before the wave is frozen.
 */
export const requireWaveRules = (user: Pick<User, "userid" | "username">, stamp: unknown, eventKey: string): void => {
  if (eventKey !== "brukwar" || knowsBrukkargPowers(stamp)) return;
  logger.info("Wave refused for {username}: the page plays older battle rules ({sent})", {
    event: "attack-start-old-page",
    route: `wave:${eventKey}`,
    userid: user.userid,
    username: user.username,
    sent: stampForLog(stamp),
    ours: RULES_VERSION,
  });
  throw newVersionErr();
};

/**
 * Whether an attack whose save disagrees with the server's replay was started
 * on an old page: its session holds no rules (minted before stamps existed)
 * or rules these no longer play. Such a save is landed from the replay as
 * any refused save is, but it is no sign of tampering, so it is not flagged.
 * The save's own stamp is never trusted for this: dropping it from a save
 * must not hide a tampered one.
 *
 * @param sessionRules - The `rules` of the attack's session.
 */
export const startedOnOldPage = (
  sessionRules: string | undefined,
  ours: string = RULES_VERSION,
  compatible: readonly string[] = COMPATIBLE_RULES_VERSIONS
): boolean => !stampPlays(sessionRules, ours, compatible);

/**
 * The request field the attack-stats stamp travels in, beside `rules`, on an
 * attack start that carries `attackData` (beta 10, owner's pick B+).
 */
export const STATS_FIELD = "stats";

/** The attack-stats stamp a request body carries, if any. */
export const statsStampOf = (body: unknown): unknown =>
  typeof body === "object" && body !== null ? (body as Record<string, unknown>)[STATS_FIELD] : undefined;

/**
 * Refuses an attack start from a page whose attack-stat table is not the
 * server's (`game-data/stats/attackStatsVersion.ts`): the training, hatching
 * and feeding ladders are not in the battle rules, so a release that changes
 * only them leaves `rules` alone, and without this the page would reach the
 * stat check in `validateAttack`. Call it right after {@link requirePageRules}
 * on a start that carries `attackData`.
 *
 * A page from before this stamp sends none and is let through:
 * `validateAttack` still refuses its old stats with "New version", never a
 * ban (`pastAttackStats.ts`).
 *
 * @param route - Which start, for the log line.
 * @throws {ClientSafeError} `newVersionErr` when the stamp is another table's.
 */
export const requirePageStats = (
  ctx: Context,
  user: Pick<User, "userid" | "username">,
  stamp: unknown,
  route: string,
  ours: string = ATTACK_STATS_VERSION
): void => {
  if (stamp === undefined || stamp === null || stamp === "" || stamp === ours) return;
  logger.info("Attack start refused for {username}: the page holds older monster stats ({sent})", {
    event: "attack-start-old-page",
    reason: "stats-stamp",
    route,
    userid: user.userid,
    username: user.username,
    sent: stampForLog(stamp),
    ours,
    ip: ctx.ip,
  });
  throw newVersionErr();
};

/**
 * Whether an attack was started under another attack-stat table than this
 * server's: its session records another version, or none (minted by a server
 * from before beta 10). Only a page left open across a release saves such an
 * attack, one that was in flight while the server restarted.
 *
 * @param sessionStats - The `stats` of the attack's session.
 */
export const startedOnOtherStats = (sessionStats: string | undefined, ours: string = ATTACK_STATS_VERSION): boolean =>
  sessionStats !== ours;
