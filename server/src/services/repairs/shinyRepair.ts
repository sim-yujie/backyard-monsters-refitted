import type { EntityManager } from "@mikro-orm/postgresql";

import { REPAIR_LIMITS } from "../../config/RepairConfig.js";
import { giveShiny } from "../admin/shinyAwards.js";
import { yardRefusedErr } from "../yard/yardErrors.js";
import { checkPress, givenToday, recordRepair, repairByRequest, seenOf, type RepairPreview, type RepairPress, type RepairRecord } from "./record.js";

/**
 * Giving back lost Shiny: the dashboard's Shiny gift (`shinyAwards.ts`) with
 * the preview, the limits and the record of every other repair, in the gift's
 * own transaction. The limit per day is counted under the player's main yard
 * lock, which every gift takes, so two at once cannot both fit under it.
 */

const num = (value: number): string => value.toLocaleString("en-US");

const plan = async (em: EntityManager, userid: number, credits: number, amount: number, now: number): Promise<RepairPreview> => {
  const { once, day } = REPAIR_LIMITS.shiny;
  if (amount > once) throw yardRefusedErr("overLimit", `At most ${num(once)} Shiny in one repair.`);
  const left = Math.max(0, day - (await givenToday(em, userid, now)).shiny);
  if (amount > left) throw yardRefusedErr("overDay", `This player can get ${num(left)} more Shiny today. The limit is ${num(day)} in 24 hours.`);
  return {
    kind: "shiny",
    title: "Give back Shiny",
    yard: "Main yard",
    changes: [{ label: "Shiny", before: num(credits), after: `${num(credits + amount)} (+${num(amount)})` }],
    same: "Buildings, jobs, resources and monsters stay the same.",
    warnings: [],
    message: `We have given you back ${num(amount)} Shiny that was lost. Sorry for the trouble!`,
    seen: seenOf(["shiny", amount]),
  };
};

export const previewShiny = async (em: EntityManager, userid: number, amount: number, now: number): Promise<RepairPreview> => {
  const [row] = await em.execute<{ credits: string | number }[]>(
    `SELECT s.credits FROM bym."user" u JOIN bym.save s ON s.basesaveid = u.save_basesaveid WHERE u.userid = ?`,
    [userid]
  );
  if (!row) throw yardRefusedErr("noMainYard", "This player has no yard yet.");
  return plan(em, userid, Number(row.credits), amount, now);
};

export const confirmShiny = async (
  em: EntityManager,
  player: { userid: number; username: string },
  amount: number,
  press: RepairPress,
  now: number
): Promise<{ record: RepairRecord; already: boolean }> => {
  let record: RepairRecord | null = null;
  // The gift itself wants a report of the player's own; a Discord ticket's report is only named in the record.
  const [own] = press.reportId === null ? [] : await em.execute<unknown[]>(`SELECT 1 FROM bym.bug_report WHERE id = ? AND userid = ?`, [press.reportId, player.userid]);
  let preview: RepairPreview | null = null;
  const done = await giveShiny(
    em,
    { userid: player.userid, amount, reason: press.reason, bugReportId: own ? press.reportId : null, requestId: press.requestId },
    press.by,
    now,
    {
      message: press.message,
      underLock: async (tx, save) => {
        preview = await plan(tx, player.userid, save.credits, amount, now);
        await checkPress(tx, press, preview);
      },
      alsoWrite: async (tx) => {
        record = await recordRepair(tx, player, preview!, press, now);
      },
    }
  );
  if (done.outcome === "given") return { record: record!, already: false };
  if (done.outcome === "already") {
    const earlier = await repairByRequest(em, press.requestId);
    if (earlier) return { record: earlier, already: true };
  }
  throw yardRefusedErr(done.outcome, done.outcome === "noMainYard" ? "This player has no yard yet." : "This could not be given. Reload the page and try again.");
};

