import type { Context } from "koa";
import type { CombatValidationMode } from "../../../config/CombatConfig.js";
import { User } from "../../../database/models/user.model.js";
import { attackReplayRejectedErr, attackResultPendingErr } from "../../../errors/errors.js";
import type { JsonObject } from "../../../types/JsonObject.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { logger } from "../../../utils/logger.js";
import { parseFlingLog } from "../attackCheckpoint.js";
import type { FlingLog } from "../../../game-rules/combat/index.js";
import type { Counts } from "../../yard/attackRoster.js";
import { logReport } from "../reportManager.js";
import type { AbandonedInput, AbandonedOutcome } from "./abandonedAttack.js";
import { battleMismatches, mismatchFigures, type ClientBattle } from "./battle.js";
import { stampForLog } from "./rulesStamp.js";
import {
  FINALISE_REPLAY_DEADLINE_MS,
  REPLAY_HARD_LIMIT_MS,
  ReplayTimeoutError,
  SAVE_REPLAY_DEADLINE_MS,
  isReplayWorkerLoadError,
  replayAbandonedInWorker,
  replayForSave,
} from "./replayRunner.js";

/**
 * The attack save's side of the server's battle (issue #23, C3 and C4): the
 * replay run for a save that ends an attack, and the record of where the save
 * disagreed with it. Shared by the Map Room 2 save (`baseSave.ts`) and the Map
 * Room 1 tribe save (`scaledMR1Tribes.ts`).
 */

/** A yard with no save row, by what it is: an Inferno Descent yard, a Moloch tribe, a Map Room 1 tribe. */
export type RowlessYard = "descent" | "inferno-tribe" | "mr1-tribe" | "event-yard" | "wasteland";

/** The base a save is for, as the log lines name it. */
export interface SavedBase {
  readonly baseid: string;
  /** Absent for a yard with no row (a Map Room 1 tribe, a Descent yard, a Moloch tribe). */
  readonly basesaveid?: number;
  /** What a yard with no row is; its base id alone can match a real save's. */
  readonly rowless?: RowlessYard;
}

/**
 * The yard tag the report message ends with, so the dashboard's Flagged list
 * can tell the yard apart without guessing from the base id (a Descent yard's
 * "201" is also some save's base id): "[save 1200]" for a yard with a row,
 * "[descent]" and the like for one without, nothing when neither is known.
 */
export const yardTag = (base: SavedBase): string =>
  base.basesaveid !== undefined ? ` [save ${base.basesaveid}]` : base.rowless ? ` [${base.rowless}]` : "";

/**
 * How long a save's replay may run. A save sent as the attacker left the
 * attack screen (`left`, issue #138) gets the finaliser's longer deadline:
 * its page is gone, so nobody is waiting on the answer and nothing would send
 * it again. Past the ordinary 5 s it used to land nothing at all where there
 * is no checkpoint to finish it from (a Map Room 1 tribe, the Descent, a
 * Moloch tribe), so leaving a big battle undid it (owner, 2 Nov 2026). The
 * final lock (30 s) still outlasts it.
 */
export const saveReplayDeadline = (input: Pick<AbandonedInput, "left">): number =>
  input.left === true ? FINALISE_REPLAY_DEADLINE_MS : SAVE_REPLAY_DEADLINE_MS;

/**
 * The save's battle replay, in a worker (issue #23, C5). A replay past its
 * deadline writes no game state: the session is left as it is, and the save's
 * log and tick are kept as the attack's checkpoint (`keep`), so the finaliser
 * lands the battle as it was finished. A resent save can still land it first.
 *
 * The battle itself fights on past the save's deadline (desk card
 * replay-pileup1, `replayForSave`): a resent copy of the same save joins it,
 * or takes its answer if it has ended, instead of fighting it again.
 *
 * @param handOff - What happens to the attack now, for the log line.
 * @param keep - Keeps the save's battle for the finaliser when its replay is put off (`deferredSave.ts`).
 * @throws {ClientSafeError} `attackResultPendingErr` when the replay timed out,
 *   or its worker failed to load.
 */
export const replayBattleForSave = async (
  ctx: Context,
  user: User,
  base: SavedBase,
  input: AbandonedInput,
  handOff: string,
  keep: (arrivedAt: number) => Promise<unknown>
): Promise<AbandonedOutcome> => {
  const arrivedAt = getCurrentDateTime();
  try {
    const { outcome, claim } = await replayForSave(input, saveReplayDeadline(input), (deadlineMs) =>
      replayAbandonedInWorker(input, deadlineMs)
    );
    if (claim !== "fresh")
      logger.info(`Attack replay for {username} on base {baseid} ${claim === "joined" ? "joined" : "reused"}: a resent save`, {
        event: "attack-replay-shared",
        claim,
        userid: user.userid,
        username: user.username,
        baseid: base.baseid,
        basesaveid: base.basesaveid,
        rowless: base.rowless,
      });
    return outcome;
  } catch (err) {
    // A worker that never loaded fought no battle either (22 Nov 2026): the
    // save is left as a timed-out one is, for the finaliser to land.
    if (isReplayWorkerLoadError(err)) {
      logger.warn(`Attack replay for {username} on base {baseid} found no worker: ${handOff}`, {
        event: "attack-replay-worker-load-failed",
        userid: user.userid,
        username: user.username,
        baseid: base.baseid,
        basesaveid: base.basesaveid,
        error: err.reason,
        ip: ctx.ip,
      });
      await keep(arrivedAt);
      throw attackResultPendingErr();
    }
    if (!(err instanceof ReplayTimeoutError)) throw err;
    logger.warn(`Attack replay for {username} on base {baseid} timed out: ${handOff}`, {
      event: "attack-replay-timeout",
      userid: user.userid,
      username: user.username,
      baseid: base.baseid,
      basesaveid: base.basesaveid,
      deadlineMs: err.deadlineMs,
      // Past the save's own wait the battle fights on for a resend; past the hard limit it was stopped.
      stopped: err.deadlineMs >= REPLAY_HARD_LIMIT_MS,
      ip: ctx.ip,
    });
    await keep(arrivedAt);
    throw attackResultPendingErr();
  }
};

/** What the save's log flung and the replay's fightable log did not, by monster id: the page's army was not the server's. */
export const flingsLeftOut = (sent: unknown, fought: FlingLog): Counts => {
  const counted = (log: FlingLog | null): Counts => {
    const out: Counts = {};
    for (const event of log?.events ?? []) {
      if (event.kind !== "fling") continue;
      for (const [id, count] of Object.entries(event.monsters)) out[id] = (out[id] ?? 0) + count;
    }
    return out;
  };
  const kept = counted(fought);
  return Object.fromEntries(
    Object.entries(counted(parseFlingLog(sent)))
      .map(([id, count]) => [id, count - (kept[id] ?? 0)] as const)
      .filter(([, short]) => short > 0)
  );
};

/**
 * Where the client's save and the server's battle disagree (issue #23, C3),
 * under `COMBAT_SAVE_VALIDATION` (C7). The client's figures are never written
 * whatever the mode; the mode decides what a disagreement costs:
 *
 * - `off`    — nothing.
 * - `log`    — one `attack-replay-mismatch` warning and one `Report` row.
 * - `reject` — the same, then the save is refused with `attackReplayRejectedErr`,
 *   unless every field that differs is in {@link LOG_ONLY_FIELDS}.
 *
 * An honest client fought the same battle with the same engine, so it never
 * disagrees (`battle.test.ts`); any line here is a tampered save or a
 * divergence to fix. Called before any save key is applied, so a refusal
 * leaves every row as it was and the `Report` row's flush carries nothing but
 * itself (as `recordVerdict.ts` relies on for the economy audit).
 *
 * A Descent save passes `refuse: false` (owner, 12 Nov 2026): the same
 * warning and the same `Report` row, still "rejected", but no refusal; the
 * caller lands the server's own battle instead of the save's.
 *
 * An attack started on an old game page (`oldPage`, from its session's rules:
 * `rulesStamp.ts`, owner's fix 1, 23 Nov 2026) fought older battle rules than
 * the replay, so its disagreement is no sign of tampering: the save is
 * refused or overruled exactly as above, and the server's battle lands, but
 * it is logged as an `attack-save-old-page` and writes no `Report` row, so
 * the player is not flagged.
 *
 * @param storedBuildingdata - The defender's `buildingdata` before the save.
 * @returns Whether the save was overruled: `reject` mode, with a field that
 *   is not log-only. Only ever true with `refuse: false`; otherwise it throws.
 * @throws {ClientSafeError} `attackReplayRejectedErr` in `reject` mode, unless `refuse` is false.
 */
/**
 * Fields a disagreement on is logged but never refused (issue #201). The server
 * never writes the client's `attackersiege` (it writes the replay's), and the
 * attacker's siege stock can honestly move under an attack (bought in another
 * tab after the map loaded), so refusing on it would cost honest players a
 * battle for a figure the save does not decide.
 */
export const LOG_ONLY_FIELDS: ReadonlySet<string> = new Set(["attackersiege"]);

export const recordBattleMismatches = async (
  ctx: Context,
  user: User,
  base: SavedBase,
  client: ClientBattle,
  battle: AbandonedOutcome,
  storedBuildingdata: JsonObject | null | undefined,
  mode: CombatValidationMode,
  {
    refuse = true,
    oldPage = false,
    pageRules,
    onFlagged,
    leftOut = {},
  }: {
    readonly refuse?: boolean;
    /**
     * Told when this save got its Flagged entry (the `Report` row), so the
     * caller writes no second entry for the same save (`baseSave.ts`, loot
     * claimed over the limit: owner's count once, 17 Dec 2026).
     */
    readonly onFlagged?: () => void;
    /** The monsters the save flung and the replay did not ({@link flingsLeftOut}), for the log line only. */
    readonly leftOut?: Counts;
    /** The attack was started on a page with older battle rules (`startedOnOldPage`). */
    readonly oldPage?: boolean;
    /** The stamp the save itself carried, for the log line only. */
    readonly pageRules?: unknown;
  } = {}
): Promise<boolean> => {
  if (mode === "off") return false;
  const fields = battleMismatches(client, battle, storedBuildingdata);
  if (fields.length === 0) return false;
  const refused = fields.filter((field) => !LOG_ONLY_FIELDS.has(field));
  const rejected = mode === "reject" && refused.length > 0;

  if (oldPage) {
    logger.info("Attack save {outcome} for {username} on base {baseid}: an old page's battle, landed from the replay", {
      event: "attack-save-old-page",
      outcome: rejected ? "rejected" : "logged",
      mode,
      userid: user.userid,
      username: user.username,
      baseid: base.baseid,
      basesaveid: base.basesaveid,
      rowless: base.rowless,
      fields,
      pageRules: stampForLog(pageRules),
      sent: { damage: client.damage, destroyed: client.destroyed },
      derived: { damage: battle.damage, destroyed: battle.destroyed, tick: battle.tick },
      ip: ctx.ip,
    });
    if (rejected && refuse) throw attackReplayRejectedErr(refused);
    return rejected;
  }

  // Each side's loot and champions' health, so a remaining disagreement can be told apart.
  const figures = mismatchFigures(client, battle);
  logger.warn("Attack save {outcome} for {username} on base {baseid}: disagrees with the replay on {fields}; damage sent {sentDamage}, replayed {replayedDamage}; monsters the server did not house {leftOut}", {
    event: "attack-replay-mismatch",
    outcome: rejected ? "rejected" : "flagged",
    mode,
    userid: user.userid,
    username: user.username,
    baseid: base.baseid,
    basesaveid: base.basesaveid,
    rowless: base.rowless,
    fields,
    sentDamage: client.damage,
    replayedDamage: battle.damage,
    leftOut,
    sent: { damage: client.damage, destroyed: client.destroyed, ...figures.sent },
    derived: { damage: battle.damage, destroyed: battle.destroyed, tick: battle.tick, ...figures.derived },
    ip: ctx.ip,
  });

  // The row can never be why a save fails: a database problem here is logged
  // and swallowed (as `recordVerdict.ts` does).
  try {
    await logReport(
      user,
      `Attack save on base ${base.baseid} ${rejected ? "rejected" : "flagged"} (${mode}): ` +
        `disagrees with the replay on ${fields.join(", ")}${yardTag(base)}`
    );
    onFlagged?.();
  } catch (err) {
    logger.error("Could not write the attack replay report row for userid {userid}: {error}", {
      userid: user.userid,
      error: err,
    });
  }

  if (rejected && refuse) throw attackReplayRejectedErr(refused);
  return rejected;
};
