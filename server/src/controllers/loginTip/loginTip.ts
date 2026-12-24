import z from "zod";

import { Save } from "../../database/models/save.model.js";
import { BaseType } from "../../enums/Base.js";
import { Status } from "../../enums/StatusCodes.js";
import { postgres, redis } from "../../server.js";
import {
  claimLoginTip,
  markLoginTipShown,
  quietLoginTips,
  TIP_KINDS,
  type LeaseStore,
} from "../../services/loginTip/loginTip.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import type { KoaController } from "../../utils/KoaController.js";

const ClaimSchema = z.object({ page: z.string().regex(/^[\w-]{8,64}$/) });
const ShownSchema = z.object({ kind: z.enum(TIP_KINDS) });

/**
 * `POST /bm/login-tip/claim { page }`: the page is about to open a login tip
 * (`services/loginTip/loginTip.ts`). Answers `{ error: 0, kinds }`, the kinds
 * it may show now, whose turn it is first; empty: none. `page` is a random name the page gave itself.
 */
export const loginTipClaim: KoaController = async (ctx) => {
  const { page } = ClaimSchema.parse(ctx.request.body);
  const { userid } = ctx.authUser;
  const em = postgres.em.fork();
  const readMain = () =>
    em.findOne(
      Save,
      { saveuserid: userid, type: BaseType.MAIN },
      { fields: ["points", "basevalue", "onboarding", "logintip"] }
    );
  const kinds = await claimLoginTip(redis as unknown as LeaseStore, readMain, userid, page, getCurrentDateTime());
  ctx.status = Status.OK;
  ctx.body = { error: 0, kinds };
};

/**
 * `POST /bm/login-tip/shown { kind }`: the tip has been drawn on the player's
 * screen. Answers `{ error: 0, marked }`; again within half an hour changes nothing.
 */
export const loginTipShown: KoaController = async (ctx) => {
  const { kind } = ShownSchema.parse(ctx.request.body);
  const marked = await markLoginTipShown(postgres.em.fork(), ctx.authUser.userid, kind, getCurrentDateTime());
  ctx.status = Status.OK;
  ctx.body = { error: 0, marked };
};

/** `POST /bm/login-tip/quiet`: "Don't remind me again today" was ticked. Answers `{ error: 0 }`. */
export const loginTipQuiet: KoaController = async (ctx) => {
  await quietLoginTips(postgres.em.fork(), ctx.authUser.userid, getCurrentDateTime());
  ctx.status = Status.OK;
  ctx.body = { error: 0 };
};
