import type { User } from "../../database/models/user.model.js";
import { Status } from "../../enums/StatusCodes.js";
import { raidRefusedErr } from "../../errors/errors.js";
import { postgres } from "../../server.js";
import {
  engageRaid,
  finishRaid,
  forceFrostRaid,
  forceInfernoRaid,
  makeRaidDue,
  prepareRaid,
  setRaidPreference,
  startRaid,
} from "../../services/raids/raidFlow.js";
import { parseRaidPreference } from "../../services/raids/raidSchedule.js";
import { chainGapSeconds, chainInRun } from "../../services/raids/frostChain.js";
import { readFrostChain, setFrostChainForTest } from "../../services/raids/frostChainStore.js";
import { frostWindowAt } from "../../services/raids/frostRaid.js";
import { devPlaceChristmasGift } from "../../services/raids/christmasGift.js";
import { springTrojanHorse, unwrapChristmasGift } from "../../services/raids/trojanFight.js";
import { devPlaceTrojanHorse } from "../../services/raids/trojanHorse.js";
import type { KoaController } from "../../utils/KoaController.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { dayOf, frostHours } from "../../config/FrostmawDevClock.js";
import { devCheckEnabled } from "../maproom/botCheck.js";

/**
 * `POST /api/:apiVersion/bm/raid/<step>`: a wild monster raid on the player's
 * own yard (#226 WP3, `docs/design/wild-raids.md` §4.2). The raid itself is
 * opened by the presence ping (`controllers/maproom/presence.ts`); these are
 * the player's answers to it. Each is a real game action (`realActions.ts`),
 * so watching a raid keeps the player online. Refusals are
 * `raidRefusedErr` (`errors.ts`), `{ error, reason }`.
 *
 * - `engage { id }`: "Engage now". Answers `{ raid }`.
 * - `prepare { id }`: "Prepare defences". Answers `{ raid }`.
 * - `start { id }`: the fight, run by the server. Answers `{ raid, fight }`.
 * - `finish { id }`: the fight is over on the client. Answers `{ result }`.
 * - `frequency { preference: "more" | "same" | "less" }`. Answers
 *   `{ preference, nextAttack }`.
 * - `trojan {}`: springs the Trojan Horse, no warning, no body (#306 WP3,
 *   `docs/design/trojan-horse.md` §5-§7, issue #326). Answers `{ raid, fight }`
 *   like `start`; its own fight lands through the same `finish`.
 * - `gift {}`: unwraps the Christmas present (beta 13,
 *   `docs/design/christmas-present.md`), exactly as `trojan` springs the horse.
 * - `dev/due` (local server only): the next raid is due now; with
 *   `{ frost: true }` it is one of Frostmaw's frost raids (beta 10), and
 *   `forget: true` makes it a mystery again.
 * - `dev/trojan` (local server only): a Trojan Horse now, score and the
 *   once-per-account flag both ignored (`docs/design/trojan-horse.md` §7).
 * - `dev/gift { tribe? }` (local server only): a fresh Christmas present now,
 *   for anyone, however many they have had. Answers `{ id, x, y, from }`.
 * - `dev/frostchain { step?, hoursAgo?, forget? }` (local server only):
 *   Frostmaw's Christmas chain fast-forwarded in the run on now. Sets the
 *   last step done to `step` (default: as it is) and its time `hoursAgo`
 *   back (default: the run's gap, so the next step plays on the next yard
 *   load); `forget: true` also closes the rift and forgets the prize. Refused
 *   (`noRaid`) while no Frostmaw run is on. Answers `{ step, lastAt, gapHours }`.
 */

const raidIdOf = (body: unknown): unknown => (body as { id?: unknown } | undefined)?.id;

export const raidEngage: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  ctx.status = Status.OK;
  ctx.body = { error: 0, raid: await engageRaid(user.userid, raidIdOf(ctx.request.body), getCurrentDateTime()) };
};

export const raidPrepare: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  ctx.status = Status.OK;
  ctx.body = { error: 0, raid: await prepareRaid(user.userid, raidIdOf(ctx.request.body), getCurrentDateTime()) };
};

export const raidStart: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const start = await startRaid(postgres.em, user, raidIdOf(ctx.request.body), getCurrentDateTime());
  ctx.status = Status.OK;
  ctx.body = { error: 0, ...start };
};

export const raidFinish: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const result = await finishRaid(postgres.em, user, raidIdOf(ctx.request.body), getCurrentDateTime());
  ctx.status = Status.OK;
  ctx.body = { error: 0, result };
};

export const raidTrojan: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const start = await springTrojanHorse(postgres.em, user, getCurrentDateTime());
  ctx.status = Status.OK;
  ctx.body = { error: 0, ...start };
};

export const raidGift: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const start = await unwrapChristmasGift(postgres.em, user, getCurrentDateTime());
  ctx.status = Status.OK;
  ctx.body = { error: 0, ...start };
};

export const raidFrequency: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const preference = parseRaidPreference((ctx.request.body as { preference?: unknown } | undefined)?.preference);
  if (preference === null) throw raidRefusedErr("badRequest");
  ctx.status = Status.OK;
  ctx.body = { error: 0, ...(await setRaidPreference(postgres.em, user, preference)) };
};

/** DEV only: `app.routes.ts` mounts it on a local server alone, and it refuses anywhere else as well. */
export const raidDevDue: KoaController = async (ctx) => {
  if (!devCheckEnabled()) throw raidRefusedErr("badRequest");
  const user: User = ctx.authUser;
  const body = ctx.request.body as
    | { threat?: unknown; frost?: unknown; forget?: unknown; inferno?: unknown; level?: unknown }
    | undefined;
  // Beta 11: Moloch's raid on the Inferno yard now (`forceInfernoRaid`), planned for Inferno level `level` and at `threat`, if given.
  if (body?.inferno === true) {
    const level = body.level === undefined ? undefined : Number(body.level);
    const threat = Number.isFinite(Number(body.threat ?? Number.NaN)) ? Number(body.threat) : undefined;
    const forced = await forceInfernoRaid(postgres.em, user.userid, getCurrentDateTime(), level, threat);
    if (!forced) throw raidRefusedErr("noRaid");
    ctx.status = Status.OK;
    ctx.body = { error: 0, ...forced };
    return;
  }
  // Beta 10: Frostmaw's frost raid now, as the admin hook makes one (`forceFrostRaid`).
  if (body?.frost === true) {
    const forced = await forceFrostRaid(postgres.em, user.userid, getCurrentDateTime(), {
      due: true,
      forget: body.forget === true,
    });
    if (!forced) throw raidRefusedErr("notMainYard");
    ctx.status = Status.OK;
    ctx.body = { error: 0, ...forced };
    return;
  }
  // Beta 10: a test may set the threat the raid comes at.
  const threat = Number(body?.threat);
  ctx.status = Status.OK;
  ctx.body = {
    error: 0,
    ...(await makeRaidDue(postgres.em, user, getCurrentDateTime(), Number.isFinite(threat) ? threat : undefined)),
  };
};

/** DEV only: `app.routes.ts` mounts it on a local server alone, and it refuses anywhere else as well. */
export const raidDevTrojan: KoaController = async (ctx) => {
  if (!devCheckEnabled()) throw raidRefusedErr("badRequest");
  const user: User = ctx.authUser;
  ctx.status = Status.OK;
  ctx.body = { error: 0, ...(await devPlaceTrojanHorse(postgres.em, user, getCurrentDateTime())) };
};

/** DEV only: `app.routes.ts` mounts it on a local server alone, and it refuses anywhere else as well. */
export const raidDevGift: KoaController = async (ctx) => {
  if (!devCheckEnabled()) throw raidRefusedErr("badRequest");
  const user: User = ctx.authUser;
  const tribe = (ctx.request.body as { tribe?: unknown } | undefined)?.tribe;
  ctx.status = Status.OK;
  ctx.body = {
    error: 0,
    ...(await devPlaceChristmasGift(postgres.em, user, getCurrentDateTime(), typeof tribe === "string" ? tribe : undefined)),
  };
};

/** DEV only: `app.routes.ts` mounts it on a local server alone, and it refuses anywhere else as well. */
export const raidDevFrostChain: KoaController = async (ctx) => {
  if (!devCheckEnabled()) throw raidRefusedErr("badRequest");
  const user: User = ctx.authUser;
  const now = getCurrentDateTime();
  const window = frostWindowAt(now);
  if (!window) throw raidRefusedErr("noRaid");
  const body = (ctx.request.body ?? {}) as {
    step?: unknown;
    hoursAgo?: unknown;
    forget?: unknown;
  };
  const chain = chainInRun(await readFrostChain(postgres.em, user.userid), window);
  const step = body.step === undefined ? chain.step : Math.max(0, Math.min(5, Math.floor(Number(body.step) || 0)));
  // Frostmaw hours: real ones, or a 24th of the dev server's fast day (`config/FrostmawDevClock.ts`).
  const gapSeconds = chainGapSeconds(window);
  const back = body.hoursAgo === undefined ? gapSeconds : frostHours(Math.max(0, Number(body.hoursAgo) || 0), dayOf(window));
  const lastAt = step === 0 ? null : Math.floor(now - back);
  await setFrostChainForTest(postgres.em, user.userid, window.startsAt, step, lastAt, body.forget === true);
  ctx.status = Status.OK;
  ctx.body = { error: 0, step, lastAt, gapHours: Math.round((gapSeconds * 24) / dayOf(window)), gapSeconds };
};
