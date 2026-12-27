import type { EntityManager } from "@mikro-orm/core";

import type { User } from "../../database/models/user.model.js";
import { Status } from "../../enums/StatusCodes.js";
import { postgres } from "../../server.js";
import { frostWindowAt } from "../../services/raids/frostRaid.js";
import { everydayMap, everydayMapWindow, everydayOver, openedChain } from "../../services/wasteland/everyday/everyday.js";
import { markEverydayGone, readEveryday } from "../../services/wasteland/everyday/everydayStore.js";
import { everydayOn } from "../../services/wasteland/everyday/everydaySwitch.js";
import { NO_WASTELAND } from "../../services/wasteland/wasteland.js";
import { wastelandRefusedErr } from "../../services/wasteland/wastelandFight.js";
import { wastelandView, type WastelandView } from "../../services/wasteland/wastelandView.js";
import { NO_FROST_CHAIN } from "../../services/raids/frostChain.js";
import type { KoaController } from "../../utils/KoaController.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";

/**
 * The everyday Frozen Wasteland's own answers (`services/wasteland/everyday/`,
 * `docs/design/everyday-wasteland.md`). Its map, attacks and Krampus claim go
 * through the event's routes (`wasteland.ts`, `wastelandAttack.ts`), which
 * turn here when no Frostmaw run is on and the switch is on.
 */

/** The map screen's answer for `user`'s own everyday map. Another player's is refused: solo only. */
export const everydayState = async (em: EntityManager, userid: number, ownerId: number, now: number): Promise<WastelandView> => {
  if (ownerId !== userid) throw wastelandRefusedErr("solo");
  const player = await readEveryday(em, userid);
  const { record } = player;
  const over = everydayOver(player);
  const opened = !over && record.openedAt !== null;
  const view = wastelandView({
    window: opened ? everydayMapWindow(record.openedAt) : null,
    now,
    chain: opened ? openedChain(record) : NO_FROST_CHAIN,
    record: opened ? everydayMap(record) : NO_WASTELAND,
    owner: null,
    friendCalls: [],
  });
  return { ...view, endsAt: null, everyday: true, ...(over && { gone: true as const }) };
};

/**
 * `POST /bm/wasteland/everyday/gone`: the snowstorm has covered the portal on
 * the player's yard, so it is gone for good. Refused until the Ice Throne has
 * fallen and Krampus is claimed; again is no harm. Answers `{ error: 0, gone: true }`.
 */
export const everydayWastelandGone: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const now = getCurrentDateTime();
  const em = postgres.em.fork();
  if (frostWindowAt(now) || !(await everydayOn(em))) throw wastelandRefusedErr("off");
  if (!(await markEverydayGone(em, user.userid, now))) throw wastelandRefusedErr("notYet");
  ctx.status = Status.OK;
  ctx.body = { error: 0, gone: true };
};
