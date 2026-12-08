import { LockMode } from "@mikro-orm/core";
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
import { frostTrophyPickKey, readFrostChain, setFrostChainForTest } from "../../services/raids/frostChainStore.js";
import { FROST_TROPHIES } from "../../game-data/events/frostRaids.js";
import { Save } from "../../database/models/save.model.js";
import { redis } from "../../server.js";
import { frostWindowAt } from "../../services/raids/frostRaid.js";
import { springTrojanHorse } from "../../services/raids/trojanFight.js";
import { devPlaceTrojanHorse } from "../../services/raids/trojanHorse.js";
import type { KoaController } from "../../utils/KoaController.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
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
 * - `dev/due` (local server only): the next raid is due now; with
 *   `{ frost: true }` it is one of Frostmaw's frost raids (beta 10), and
 *   `forget: true` makes it a mystery again.
 * - `dev/trojan` (local server only): a Trojan Horse now, score and the
 *   once-per-account flag both ignored (`docs/design/trojan-horse.md` §7).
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
  // Beta 11: Moloch's raid on the Inferno yard now (`forceInfernoRaid`), sized for `level` if given.
  if (body?.inferno === true) {
    const level = body.level === undefined ? undefined : Number(body.level);
    const forced = await forceInfernoRaid(postgres.em, user.userid, getCurrentDateTime(), level);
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
    trophy?: unknown;
    trophies?: unknown;
  };
  // The owner's trophy picker (`?frosttrophy=`): the trophy step 5 pays this player, here only.
  if (typeof body.trophy === "string" && body.trophy in FROST_TROPHIES) {
    const type = FROST_TROPHIES[body.trophy as keyof typeof FROST_TROPHIES];
    await redis.set(frostTrophyPickKey(user.userid), String(type), "EX", String(7 * 86_400));
    ctx.status = Status.OK;
    ctx.body = { error: 0, trophy: type };
    return;
  }
  // One of each trophy candidate into the decorations drawer, to place and compare.
  if (body.trophies === true) {
    await postgres.em.transactional(async (tx) => {
      const main = await tx.findOneOrFail(Save, { basesaveid: user.save!.basesaveid }, { lockMode: LockMode.PESSIMISTIC_WRITE });
      const research = { ...((main.researchdata ?? {}) as Record<string, unknown>) };
      for (const type of Object.values(FROST_TROPHIES)) research[`b${type}`] = (Number(research[`b${type}`]) || 0) + 1;
      main.researchdata = research as Save["researchdata"];
      await tx.flush();
    });
    ctx.status = Status.OK;
    ctx.body = { error: 0, trophies: Object.values(FROST_TROPHIES) };
    return;
  }
  const chain = chainInRun(await readFrostChain(postgres.em, user.userid), window);
  const step = body.step === undefined ? chain.step : Math.max(0, Math.min(5, Math.floor(Number(body.step) || 0)));
  const back = body.hoursAgo === undefined ? chainGapSeconds(window) : Math.max(0, Number(body.hoursAgo) || 0) * 3600;
  const lastAt = step === 0 ? null : Math.floor(now - back);
  await setFrostChainForTest(postgres.em, user.userid, window.startsAt, step, lastAt, body.forget === true);
  ctx.status = Status.OK;
  ctx.body = { error: 0, step, lastAt, gapHours: chainGapSeconds(window) / 3600 };
};
