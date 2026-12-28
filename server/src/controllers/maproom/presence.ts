import type { KoaController } from "../../utils/KoaController.js";
import { Status } from "../../enums/StatusCodes.js";
import { User } from "../../database/models/user.model.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { postgres, redis } from "../../server.js";
import { presenceAnswer } from "../../services/user/presenceAnswer.js";
import { raidOnPing, type RaidView } from "../../services/raids/raidFlow.js";
import { parseRaidScreen, recordRaidScreen } from "../../services/raids/raidStore.js";
import { hearPlannerWork } from "../../services/user/plannerWork.js";
import { logger } from "../../utils/logger.js";
import { noteActivePlayer } from "../../services/stats/activity.js";
import { noteLiveSeen } from "../../services/maproom/live/liveOnline.js";
import { noteRadioSeen } from "../../services/radio/state.js";

/**
 * How long one ping keeps the player online, in seconds: the life every other
 * writer of the key gives it (`baseLoad.ts`, `baseSave.ts`, `updateSaved.ts`).
 */
export const PRESENCE_TTL_SECONDS = 120;

/**
 * `POST /api/:apiVersion/bm/presence` — the web client's "I am still here"
 * (bot neighbours WP9, #242; `docs/design/bot-neighbours.md` §8).
 *
 * "Online" is the Redis key `last-seen:main:<userid>`: an attack load refuses
 * a main yard whose key is under 60 seconds old (`baseModeAttack.ts`), and the
 * neighbour lists read it as `saved`. Flash refreshed it with its 30-second
 * `updatesaved` poll; the web client never polls, so a web player sitting in
 * their yard read as offline a minute after the yard loaded and could be
 * attacked while they watched. The client now pings this every 30 seconds
 * while its tab is visible and the player is on any screen of the game: a
 * revenge lands only while the player is away.
 *
 * It refreshes the key and reads two more: no save is written, and one is
 * read only while an attack session runs on the main yard. It is not a real
 * game action (#271): a ping says a game is open, not that anyone is playing
 * it, and a player online by pings alone reads as offline ten minutes after
 * their last real action (`services/user/online.ts`).
 *
 * The answer (#275, `PresenceAnswer`) carries the server's clock, the last
 * real action, for the client's "Stay protected?" prompt, and an attack on
 * the main yard, for the banner that locks the yard while it runs.
 *
 * Wild monster raids (#226 WP3, `docs/design/wild-raids.md` §7.3): the body
 * says what the player is looking at, `{ where: "yard" | "other", planner }`
 * (the web yard sends `where: "yard"` and whether its Planner is open). It is
 * kept for as long as the ping counts, and a ping that says "yard, Planner
 * closed" may open a raid that is due (`raidOnPing`). The open raid comes back
 * as `raid`. A ping with no body (older clients, Flash) never gets one. A
 * raid that fails to open is logged and never fails the ping.
 */
export const presence: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  ctx.status = Status.OK;
  ctx.body = await answerPing(user, ctx.request.body);
};

/**
 * One presence ping, as `POST /bm/presence` answers it: the body it sends.
 * Shared with the chat socket's ping (`chat/chatPresence.ts`, beta 9), so
 * the two count and answer exactly alike. Runs on `postgres.em`, so the
 * caller provides a request context.
 *
 * @param user - The signed-in caller, loaded in full (its `save` is read).
 * @param body - The ping's body: `{ where, planner }`, or none.
 */
export const answerPing = async (user: User, body: unknown): Promise<Record<string, unknown>> => {
  const now = getCurrentDateTime();
  await redis.setex(`last-seen:main:${user.userid}`, PRESENCE_TTL_SECONDS, now.toString());
  noteLiveSeen(redis, user.userid);
  noteRadioSeen(user.userid, now);
  // Played today, for the owner's dashboard: a game left open past midnight counts on both days.
  noteActivePlayer(user.userid);

  const screen = parseRaidScreen(body);
  if (screen) await recordRaidScreen(user.userid, screen);
  let raid: RaidView | undefined;
  try {
    raid = await raidOnPing(postgres.em, user, screen, now);
  } catch (err) {
    logger.error("Could not check for a wild monster raid for userid {userid}: {error}", {
      event: "wild-raid-ping-failed",
      userid: user.userid,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return { error: 0, ...(await presenceAnswer(user, now)), ...(raid && { raid }) };
};

/**
 * `POST /api/:apiVersion/bm/presence/stay` — the "Stay protected?" prompt's
 * tap (#275): a real game action (`realActions.ts`), so the middleware moves
 * `last-action` to now once this answers, and the player is online again for
 * ten minutes. It refreshes the presence mark too, as a ping does, and
 * answers like one, with `lastAction` already now.
 *
 * The tap the web client makes for a player at work in the Yard Planner
 * carries the plan as it stands, as `plan` (beta.4): new work on the main
 * yard ends the bot check's run of stay taps (`services/user/plannerWork.ts`).
 * Hearing it never fails the tap.
 */
export const stayProtected: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const now = getCurrentDateTime();
  await redis.setex(`last-seen:main:${user.userid}`, PRESENCE_TTL_SECONDS, now.toString());
  noteLiveSeen(redis, user.userid);

  const plan = (ctx.request.body as { plan?: unknown } | undefined)?.plan;
  if (plan !== undefined) {
    try {
      await postgres.em.populate(user, ["save"]);
      await hearPlannerWork(user.userid, plan, user.save?.buildingdata);
    } catch (err) {
      logger.warn("Could not hear the Yard Planner plan on a stay tap for userid {userid}: {error}", {
        event: "stay-plan-failed",
        userid: user.userid,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  ctx.status = Status.OK;
  ctx.body = { error: 0, ...(await presenceAnswer(user, now, now)) };
};
