import type { User } from "../../database/models/user.model.js";
import { Status } from "../../enums/StatusCodes.js";
import { raidRefusedErr } from "../../errors/errors.js";
import { postgres } from "../../server.js";
import { isSceneStep } from "../../services/raids/frostChain.js";
import { markFrostSeen } from "../../services/raids/frostChainStore.js";
import { frostWindowAt } from "../../services/raids/frostRaid.js";
import type { KoaController } from "../../utils/KoaController.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";

/**
 * `POST /bm/raid/frostchain/seen` (live patch 11.1, owner 12 Dec 2026): the
 * watchers of Frostmaw's scene `step` (1 or 2) have faded in on the player's
 * yard, so that scene does not come back on this account, on any device.
 * Marks only the step done now in the run on now (a word about an older step
 * marks nothing); again is no harm. Refused with no Frostmaw run on.
 *
 * Answers `{ error: 0, seen }`: whether that step is marked seen now.
 */
export const raidFrostChainSeen: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const window = frostWindowAt(getCurrentDateTime());
  if (!window) throw raidRefusedErr("noRaid");
  const step = Number((ctx.request.body as { step?: unknown } | undefined)?.step);
  if (!Number.isInteger(step) || !isSceneStep(step)) throw raidRefusedErr("badRequest");
  const seen = await markFrostSeen(postgres.em, user.userid, window.startsAt, step);
  ctx.status = Status.OK;
  ctx.body = { error: 0, seen };
};
