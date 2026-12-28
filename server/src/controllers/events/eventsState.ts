import type { EntityManager } from "@mikro-orm/postgresql";
import z from "zod";

import type { User } from "../../database/models/user.model.js";
import { dominionView, type DominionView } from "../../services/dominion/roster.js";
import { dominionSeason } from "../../services/dominion/season.js";
import { clearStore, NO_CLEARS, type EventClearStore, type PlayerClears } from "../../services/events/eventClears.js";
import { eventPlayerOf, type EventPlayer } from "../../services/events/eventPlayer.js";
import { eventView, hasTierToClaim, type EventView } from "../../services/events/eventViews.js";
import type { EventProgressStore } from "../../services/events/progressStore.js";
import { visibleEvents } from "../../services/events/schedule.js";
import { onMapRoom2, readWelcome, welcomeStatus, type WelcomeStatus } from "../../services/events/mr2Welcome.js";
import { readRookie, rookieStatus, type RookiePassStatus } from "../../services/events/rookiePass.js";
import { checklistStatus, readChecklist, type StarterChecklistStatus } from "../../services/events/starterChecklist.js";
import { linkView, type DiscordLinkView } from "../../services/discordLink/link.js";
import { radioOn } from "../../services/radio/state.js";
import { logger } from "../../utils/logger.js";

/**
 * The Events page's reads, and the "What's new" screen's record:
 *
 * - `GET /bm/events`: the server's clock (`now`, so countdowns are right
 *   whatever the device's clock says), every event on now or starting within
 *   30 days with the player's progress (`services/events/eventViews.ts`),
 *   any that is over but still has a reward the player can claim, and the
 *   last "What's new" release the player has seen. Claims are yard
 *   actions (`controllers/yard/events.ts`). `mr2Welcome` is the player's
 *   "New to Map Room 2" card (`services/events/mr2Welcome.ts`), null when
 *   their 10 days are not running (it stays while both rewards are used).
 *   `clears` is the player's battle event clears (`eventClears.ts`): how
 *   many in all and those whose prize waits for the pick, which the page
 *   offers each time it opens (owner, 30 Nov 2026). `rookiePass` is a new
 *   player's Rookie Pass (`services/events/rookiePass.ts`) and
 *   `starterChecklist` their four first steps
 *   (`services/events/starterChecklist.ts`), each null when not shown.
 *   `discordLink` is "Connect Discord" (`services/discordLink/link.ts`), here
 *   so the page asks once; null while it is off. `radioTower`: the build
 *   list offers the Radio Tower.
 * - `POST /bm/whatsnew/seen { version }`: records that the player has seen
 *   the "What's new" cards up to `version` (a release name such as
 *   `2.0.0-beta.4`), so they pop up once per release on any device.
 *
 * The seen release is `bym.user.whatsnew_seen` (migration
 * `20261020_CreateEventProgressTable.ts`), read and written in raw SQL and
 * forgiving: if it cannot be read the answer says null and the client falls
 * back to what the device remembers.
 */

export interface EventsBody {
  error: 0;
  now: number;
  events: EventView[];
  dominion?: DominionView;
  whatsNewSeen: string | null;
  mr2Welcome: WelcomeStatus | null;
  clears: PlayerClears;
  rookiePass: RookiePassStatus | null;
  starterChecklist: StarterChecklistStatus | null;
  discordLink: DiscordLinkView | null;
  /** Whether the Radio Tower may be built and sends alerts (`services/radio/state.ts`). */
  radioTower: boolean;
}

export const WhatsNewSeenSchema = z.object({
  version: z
    .string()
    .min(1)
    .max(32)
    .regex(/^[0-9A-Za-z.+-]+$/),
});

/** The release the player last saw, or null (none yet, or not readable). */
export const readWhatsNewSeen = async (em: EntityManager, userid: number): Promise<string | null> => {
  try {
    const [row] = await em.execute<{ whatsnew_seen: string | null }[]>(
      `SELECT whatsnew_seen FROM bym."user" WHERE userid = ?`,
      [userid]
    );
    return row?.whatsnew_seen ?? null;
  } catch (error) {
    logger.warn("Could not read whatsnew_seen for {userid}: {error}", { userid, error: String(error) });
    return null;
  }
};

/** The player's clears, or none when they cannot be read (logged): the page still opens. */
export const readClears = async (em: EntityManager, userid: number, clears: EventClearStore = clearStore()): Promise<PlayerClears> => {
  try {
    return await clears.read(em, userid);
  } catch (error) {
    logger.warn("Could not read the event clears of {userid}: {error}", { userid, error: String(error) });
    return NO_CLEARS;
  }
};

/** `GET /bm/events`. `player` is read off the main yard (`eventPlayerOf`). */
export const eventsAnswer = async (
  em: EntityManager,
  store: EventProgressStore,
  user: User,
  now: number,
  player: EventPlayer = eventPlayerOf(user.save)
): Promise<EventsBody> => {
  const shown = visibleEvents(now);
  const [progress, whatsNewSeen, welcome, clears, rookie, checklist, dominion, discordLink] = await Promise.all([
    store.read(
      em,
      user.userid,
      shown.map((one) => one.event.id)
    ),
    readWhatsNewSeen(em, user.userid),
    readWelcome(em, user.userid, onMapRoom2(user.save), now),
    readClears(em, user.userid),
    readRookie(em, user.userid, user.save, now),
    readChecklist(em, user.userid, user.save, now),
    dominionView(em, user.userid, dominionSeason()?.startsAt ?? null, now, dominionSeason()?.registration).catch((error) => {
      logger.warn("Monster Dominion unavailable: {error}", { error: String(error) });
      return null;
    }),
    linkView(em, user),
  ]);
  return {
    error: 0,
    now,
    events: shown
      .map((one) => eventView(one, progress.get(one.event.id), now, player))
      .filter((view) => view.status !== "ended" || hasTierToClaim(view)),
    whatsNewSeen,
    ...(dominion && { dominion }),
    mr2Welcome: welcomeStatus(welcome, now),
    clears,
    rookiePass: rookieStatus(rookie, now),
    starterChecklist: checklistStatus(discordLink?.linked && checklist ? { discordAt: now, ...checklist } : checklist, user.save, now),
    discordLink,
    radioTower: radioOn(),
  };
};

/** `POST /bm/whatsnew/seen`. */
export const whatsNewSeenAnswer = async (
  em: EntityManager,
  user: User,
  body: unknown
): Promise<{ error: 0; version: string }> => {
  const { version } = WhatsNewSeenSchema.parse(body);
  await em.execute(`UPDATE bym."user" SET whatsnew_seen = ? WHERE userid = ?`, [version, user.userid]);
  return { error: 0, version };
};
