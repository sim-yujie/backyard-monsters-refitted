import { attackResultPendingErr } from "../../errors/errors.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { redis } from "../../server.js";
import { logger } from "../../utils/logger.js";
import type { User } from "../../database/models/user.model.js";
import { readRowlessCheckpoint, type RowlessRef } from "./rowlessCheckpoint.js";

/**
 * What an attack that has landed answered, kept for a late final save of the
 * same attack (owner's fix A for every attack, patch 10.2).
 *
 * A phone put to sleep mid-fight is "last seen" when it slept; once the
 * attack's window closes the server lands it from its last checkpoint, its
 * battle fought on to its natural end (`AbandonedInput.fightOn`). The woken
 * phone plays the same battle on and sends its save long after: that save,
 * and a copy of a save that landed whose answer never arrived, is told it is
 * saved, with what the landing answered, never "no longer yours to save".
 * Map Room 1 tribes keep their own record (`mr1TribeSession.ts`); this holds
 * the same for every other kind of attack.
 *
 * One key per attacker and yard, the next landing on that yard replacing it,
 * so the keys stay bounded by the yards players attacked lately, not by every
 * attack. A key lives a day, long enough for a phone asleep all night; a Map
 * Room 2 attack saved by hand keeps its answer only {@link SAVED_RESULT_TTL}
 * (only a copy of its own save needs it), so the busiest kind costs little.
 */

/** The attacks that keep a landed answer here. */
export type LandedKind = "descent" | "inferno-tribe" | "event" | "wasteland" | "yard" | "inferno-player";

/** Long enough for a phone asleep all night; a late save after it gets the old refusal. */
export const LANDED_RESULT_TTL = 24 * 60 * 60;

/** A Map Room 2 attack saved by hand: long enough for a copy of its own save. */
export const SAVED_RESULT_TTL = 15 * 60;

/**
 * The key: the attacker and the yard (`baseid` for a yard with no row,
 * `basesaveid` for a row).
 */
export const landedResultKey = (kind: LandedKind, userid: number, yard: string | number) =>
  `attack-landed-result:${kind}:${userid}:${yard}`;

/**
 * Keeps what an attack's landing answered. Never throws: without it a late
 * save only meets the old refusal, and the attack has landed whatever happens.
 */
export const recordLandedResult = async (
  kind: LandedKind,
  userid: number,
  yard: string | number,
  attackid: number,
  answer: object,
  ttl: number = LANDED_RESULT_TTL
): Promise<void> => {
  try {
    await redis.setex(landedResultKey(kind, userid, yard), ttl, JSON.stringify({ attackid, answer }));
  } catch (err) {
    logger.error(`Recording the landed ${kind} attack of ${userid} on ${yard} failed: ${err}`);
  }
};

/**
 * The answer of the last attack the attacker landed on the yard, when it is
 * the attack the save names.
 *
 * @param submitted - The save's `attackid`, if it sent one.
 * @param anyWithout - Whether a save naming no attack takes the last one
 *   landed (a yard with no row, as Map Room 1's rule); a row's never does.
 */
export const readLandedResult = async <T extends object>(
  kind: LandedKind,
  userid: number,
  yard: string | number,
  submitted: number | undefined,
  anyWithout = true
): Promise<T | null> => {
  const raw = await redis.get(landedResultKey(kind, userid, yard));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { attackid?: unknown; answer?: unknown };
    const attackid = Number(parsed.attackid);
    if (!Number.isSafeInteger(attackid)) return null;
    if (submitted === undefined ? !anyWithout : attackid !== submitted) return null;
    return typeof parsed.answer === "object" && parsed.answer !== null ? (parsed.answer as T) : null;
  } catch {
    return null;
  }
};

/**
 * The binding refusals a final save meets once its attack is over: its
 * session gone (ended by the landing, or run out), its window closed, or the
 * attack already marked landed (`landRowlessOnce`).
 */
const LATE_REASONS: ReadonlySet<string> = new Set(["no-session", "expired", "landed"]);

/** A row's: also a session another attack on the row replaced. The landing on record must name the save's attack. */
const ROW_LATE_REASONS: ReadonlySet<string> = new Set([...LATE_REASONS, "wrong-attacker", "stale-attack"]);

const reasonOf = (err: ClientSafeError): string => String((err.data as { reason?: unknown } | undefined)?.reason);

/** Whether a final save on a yard with no row was refused because its attack is over. */
export const isLateRefusal = (err: unknown): err is ClientSafeError =>
  err instanceof ClientSafeError && LATE_REASONS.has(reasonOf(err));

/** Whether a final save on a row was refused because its attack is over or the row moved on. */
export const isLateRowRefusal = (err: unknown): err is ClientSafeError =>
  err instanceof ClientSafeError && ROW_LATE_REASONS.has(reasonOf(err));

/** The save's `attackid`, if it sent a real one. */
export const submittedAttackId = (attackid: unknown): number | undefined => {
  const id = Number(attackid);
  return attackid && Number.isSafeInteger(id) && id > 0 ? id : undefined;
};

/** The rowless kinds that keep their landed answer here (Map Room 1 keeps its own). */
export type RowlessLandedKind = Extract<RowlessRef["kind"], LandedKind>;

/**
 * The landed answer for a final save on a yard with no row that its binding
 * refused because the attack is over (Map Room 1's `answerLateSave`, for the
 * Descent, a Moloch tribe and an event yard):
 *
 * - the attack has landed (by an earlier copy of this save, or from its
 *   checkpoint by the finaliser): that landing's answer;
 * - it has not, but its window has closed with a checkpoint waiting for the
 *   minute sweep: it lands now, from the checkpoint, exactly as the sweep
 *   would (`finaliseRowlessAttack.ts`), and that landing's answer;
 * - anything else keeps its refusal.
 *
 * Called outside the kind's final lock: landing it takes the lock itself.
 *
 * @throws {ClientSafeError} `refused`, or `attackResultPendingErr` when the
 *   landing is busy elsewhere or its replay failed (the sweep still lands it).
 */
export const lateRowlessAnswer = async <T extends object>(
  user: User,
  ref: RowlessRef & { kind: RowlessLandedKind },
  submitted: number | undefined,
  refused: ClientSafeError
): Promise<T> => {
  const { userid } = user;
  const read = () => readLandedResult<T>(ref.kind, userid, ref.baseid, submitted);

  let landed = await read();
  let landedNow = false;
  if (!landed) {
    const stored = await readRowlessCheckpoint(ref);
    if (!stored || (submitted !== undefined && stored.checkpoint.attackid !== submitted)) throw refused;

    // Imported here: the finaliser imports the kinds' landings, which import this.
    const { finaliseRowlessAttack } = await import("./finaliseRowlessAttack.js");
    let outcome;
    try {
      outcome = await finaliseRowlessAttack(ref, "late-save");
    } catch (err) {
      logger.error(`Landing the ${ref.kind} attack of ${user.username} on ${ref.baseid} for its late save failed: ${err}`);
      throw attackResultPendingErr();
    }
    if (outcome === "busy") throw attackResultPendingErr();
    landed = await read();
    landedNow = outcome === "finalised";
    if (!landed) throw refused;
  }

  logger.info("Late {kind} save of {username} (userid {userid}) on {baseid} answered as saved", {
    event: "late-save-already-saved",
    kind: ref.kind,
    userid,
    username: user.username,
    baseid: ref.baseid,
    attackid: submitted ?? null,
    reason: reasonOf(refused),
    landedNow,
  });
  return landed;
};
