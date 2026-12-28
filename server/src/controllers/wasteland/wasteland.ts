import z from "zod";

import type { User } from "../../database/models/user.model.js";
import { Status } from "../../enums/StatusCodes.js";
import { OWNED_KRAMPUS_READY } from "../../game-data/events/wastelandNumbers.js";
import { postgres } from "../../server.js";
import { fameGives } from "../../services/fame/fame.js";
import { mayVisit } from "../../services/friends/friendFlags.js";
import { readFrostChain } from "../../services/raids/frostChainStore.js";
import { frostWindowAt } from "../../services/raids/frostRaid.js";
import { callRefusal, wastelandInRun } from "../../services/wasteland/wasteland.js";
import { grantOwnedKrampus, type KrampusGrant } from "../../services/wasteland/ownedKrampus.js";
import {
  landWastelandYard,
  wastelandAttackGate,
  wastelandRefusedErr,
} from "../../services/wasteland/wastelandFight.js";
import {
  friendCalls,
  lockWasteland,
  helperThanks,
  markHelpsSeen,
  markThanksSeen,
  markKrampusClaimed,
  helpsPaidToday,
  paidHelps,
  readWasteland,
  writeWasteland,
} from "../../services/wasteland/wastelandStore.js";
import { wastelandView } from "../../services/wasteland/wastelandView.js";
import { friendCallView } from "../../services/wasteland/friendCallView.js";
import { yardRefusedErr } from "../../services/yard/yardErrors.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import type { KoaController } from "../../utils/KoaController.js";
import { defineYardAction } from "../yard/yardAction.js";
import { devCheckEnabled } from "../maproom/botCheck.js";
import { markEverydayKrampusClaimed, readEveryday } from "../../services/wasteland/everyday/everydayStore.js";
import { everydayOn } from "../../services/wasteland/everyday/everydaySwitch.js";
import { everydayState } from "./everydayWasteland.js";

/**
 * The Frozen Wasteland's routes (`services/wasteland/`):
 *
 * - `GET /bm/wasteland/state[?owner=<userid>]`: the map screen's answer, the
 *   player's own map or, with `owner`, a friend's call for help: only the
 *   called yard, never the friend's whole map (`friendCallView.ts`).
 * - `POST /bm/wasteland/help { baseid }`: Call for help on one open yard of
 *   the player's own map (replaces an earlier call); `{ baseid: null }` ends it.
 * - `POST /bm/wasteland/helped/seen { upTo }`: the "who helped" note shown.
 * - `POST /bm/wasteland/thanks/seen { upTo }`: the helper's thank-you note shown.
 * - `wasteland/krampus/claim` (a yard action, `/bm/yard/`): the Ice Throne's
 *   owned Krampus.
 * - DEV only: `POST /bm/wasteland/dev/attack { baseid, damage, owner? }`,
 *   a stand-in for the fight until wasteland-fights' start and landing exist.
 *
 * The attack itself is wasteland-fights' (`wastelandFight.ts` is the
 * contract between the two).
 */

const userIdOf = (raw: unknown): number | null => {
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

export const wastelandState: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const now = getCurrentDateTime();
  const window = frostWindowAt(now);
  const ownerId = userIdOf((ctx.query as Record<string, unknown>).owner) ?? user.userid;
  const em = postgres.em.fork();
  // No Frostmaw run on: the everyday Wasteland, while it is switched on.
  if (!window && (await everydayOn(em))) {
    ctx.status = Status.OK;
    ctx.body = { error: 0, ...(await everydayState(em, user.userid, ownerId, now)) };
    return;
  }
  let owner: { userid: number; username: string } | null = null;
  if (ownerId !== user.userid) {
    if (!(await mayVisit(em, user.userid, ownerId))) throw wastelandRefusedErr("notFriend");
    const [row] = await em.execute<{ username: string }[]>(`SELECT username FROM bym."user" WHERE userid = ?`, [ownerId]);
    owner = { userid: ownerId, username: String(row?.username ?? "") };
  }
  const [chain, stored] = await Promise.all([readFrostChain(em, ownerId), readWasteland(em, ownerId)]);
  const record = window ? wastelandInRun(stored, window) : stored;
  if (owner && !record.call) throw wastelandRefusedErr("noCall");
  const [calls, helped, thanks, paidToday] = window
    ? await Promise.all([
        owner ? [] : friendCalls(em, user.userid, window.startsAt),
        owner ? [] : paidHelps(em, user.userid, window.startsAt, window.helperMinDamage),
        // The player's own thank-you notes (patch 11.10); the room shows them on the player's own map.
        owner ? [] : helperThanks(em, user.userid, window.startsAt, window.helperMinDamage),
        helpsPaidToday(em, user.userid, now, window.daySeconds),
      ])
    : [[], [], [], 0];
  // The "who helped" note offers fame for a friend who can get it now (beta 13).
  const unseen = helped.flatMap((help) => (help.seen || help.userid === undefined ? [] : [help.userid]));
  const gives = await fameGives(em, user.userid, unseen, new Date(now * 1000));
  const offered = helped.map((help) =>
    !help.seen && help.userid !== undefined && gives.get(help.userid)?.can === true ? { ...help, fame: true } : help
  );
  ctx.status = Status.OK;
  const view = wastelandView({ window, now, chain, record, owner, friendCalls: calls, helped: offered, thanks, helpsPaidToday: paidToday });
  // A friend's: their called yard alone (owner, 16 Dec 2026).
  ctx.body = { error: 0, ...(owner ? friendCallView(view) : view) };
};

const SeenSchema = z.object({ upTo: z.number().int().nonnegative() });

/**
 * `POST /bm/wasteland/helped/seen { upTo }` (patch 11.9, owner 16 Dec 2026):
 * the "who helped" note has shown the caller their paid helps up to `upTo`
 * (unix seconds, the newest it showed), so it does not come back on any
 * device. Marks only the run on now; again is no harm. Answers
 * `{ error: 0, marked }`.
 */
export const wastelandHelpedSeen: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const parsed = SeenSchema.safeParse(ctx.request.body ?? {});
  if (!parsed.success) throw wastelandRefusedErr("notWasteland");
  const window = frostWindowAt(getCurrentDateTime());
  if (!window) throw wastelandRefusedErr("off");
  const marked = await markHelpsSeen(postgres.em.fork(), user.userid, window.startsAt, parsed.data.upTo, window.helperMinDamage);
  ctx.status = Status.OK;
  ctx.body = { error: 0, marked };
};

/**
 * `POST /bm/wasteland/thanks/seen { upTo }` (patch 11.10, owner 16 Dec 2026):
 * the helper's thank-you note has shown their helps up to `upTo` (unix
 * seconds, the newest it showed), so it does not come back on any device.
 * As `helped/seen`, for the helper's side. Answers `{ error: 0, marked }`.
 */
export const wastelandThanksSeen: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const parsed = SeenSchema.safeParse(ctx.request.body ?? {});
  if (!parsed.success) throw wastelandRefusedErr("notWasteland");
  const window = frostWindowAt(getCurrentDateTime());
  if (!window) throw wastelandRefusedErr("off");
  const marked = await markThanksSeen(postgres.em.fork(), user.userid, window.startsAt, parsed.data.upTo, window.helperMinDamage);
  ctx.status = Status.OK;
  ctx.body = { error: 0, marked };
};

const HelpSchema = z.object({ baseid: z.union([z.string().max(8), z.null()]) });

export const wastelandHelp: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const parsed = HelpSchema.safeParse(ctx.request.body ?? {});
  if (!parsed.success) throw wastelandRefusedErr("notWasteland");
  const now = getCurrentDateTime();
  const window = frostWindowAt(now);
  const em = postgres.em.fork();
  if (!window) throw wastelandRefusedErr((await everydayOn(em)) ? "solo" : "off");
  const baseid = parsed.data.baseid;
  const chain = await readFrostChain(em, user.userid);
  const call = await em.transactional(async (tx) => {
    const record = await lockWasteland(tx, user.userid, window.startsAt);
    if (baseid === null) {
      await writeWasteland(tx, user.userid, { ...record, call: null });
      return null;
    }
    const refusal = callRefusal(window, now, chain, record, baseid);
    if (refusal) throw wastelandRefusedErr(refusal, { baseid });
    const next = { baseid, at: now };
    await writeWasteland(tx, user.userid, { ...record, call: next });
    return next;
  });
  ctx.status = Status.OK;
  ctx.body = { error: 0, call };
};

const krampusClaimAnswer = (granted: KrampusGrant) => ({
  report: { added: granted.added, into: granted.into },
  slices: {
    champion: granted.champions,
    ...(granted.buildingdata ? { buildingdata: granted.buildingdata } : {}),
  },
});

/** `wasteland/krampus/claim`: the throne's Krampus into the champion list, once ever. */
export const krampusClaimAction = defineYardAction({
  schema: z.object({}).passthrough(),
  run: async ({ save, user, now, em }) => {
    if (!OWNED_KRAMPUS_READY) throw yardRefusedErr("krampusSoon", "Krampus is not ready to join yards yet. Your claim is kept.");
    // The claim is kept after the run ends: the stored map's run, whatever runs now.
    const stored = await readWasteland(em, user.userid);
    // The everyday map's Throne, when the event's has no claim open.
    const eventOpen = stored.throneClearedAt !== null && stored.krampusClaimedAt === null;
    if (!eventOpen && (await everydayOn(em)) && (await readEveryday(em, user.userid)).record.throneClearedAt !== null) {
      const granted = grantOwnedKrampus(save, now);
      if (!(await markEverydayKrampusClaimed(em, user.userid, now))) {
        throw yardRefusedErr("krampusClaimed", "You have claimed Krampus already.");
      }
      return krampusClaimAnswer(granted);
    }
    if (stored.runStart === null || stored.throneClearedAt === null) throw yardRefusedErr("throneNotCleared", "Clear the Ice Throne first.");
    if (stored.krampusClaimedAt !== null) throw yardRefusedErr("krampusClaimed", "You have claimed Krampus already.");
    // Into the cage, else the Chamber; `409 krampusNoRoom` (claim kept) when neither has room.
    const granted = grantOwnedKrampus(save, now);
    if (!(await markKrampusClaimed(em, user.userid, stored.runStart, now))) {
      throw yardRefusedErr("krampusClaimed", "You have claimed Krampus already.");
    }
    // One Krampus ever: a Throne fallen on the everyday map too is settled with him, so its portal can go.
    await markEverydayKrampusClaimed(em, user.userid, now);
    return krampusClaimAnswer(granted);
  },
});

/**
 * DEV only (a local server): a stand-in for an attack on a Wasteland yard,
 * through the same gate and landing the real fight uses, with the damage
 * given. Removed once wasteland-fights' start and landing exist.
 */
export const wastelandDevAttack: KoaController = async (ctx) => {
  if (!devCheckEnabled()) throw wastelandRefusedErr("off");
  const user: User = ctx.authUser;
  const body = (ctx.request.body ?? {}) as { baseid?: unknown; damage?: unknown; owner?: unknown };
  const baseid = String(body.baseid ?? "");
  const damage = Math.max(0, Math.min(100, Number(body.damage) || 0));
  const ownerId = userIdOf(body.owner) ?? user.userid;
  const now = getCurrentDateTime();
  const em = postgres.em.fork();
  const grant = await wastelandAttackGate(em, { attackerId: user.userid, ownerId, baseid, now });
  const report = await em.transactional((tx) =>
    landWastelandYard(tx, {
      attackerId: user.userid,
      ownerId,
      runStart: grant.runStart,
      baseid,
      damage,
      health: {},
      loot: { r1: 0, r2: 0, r3: 0, r4: 0 },
      now,
      ...(grant.everyday && { everyday: true }),
    })
  );
  ctx.status = Status.OK;
  ctx.body = { error: 0, ...report };
};
