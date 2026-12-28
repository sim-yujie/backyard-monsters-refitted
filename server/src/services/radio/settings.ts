import type { EntityManager } from "@mikro-orm/postgresql";
import z from "zod";

import { DAILY_CHOICES, DAILY_FIRST, FIRST_KINDS, KEPT_FOR_ATTACKS, LOOK_KINDS, RADIO_KINDS, TEST_SECONDS, radioSetup, type RadioKind, type RadioSetup } from "../../config/RadioTowerConfig.js";
import { RADIO_TOWER_TYPE } from "../yard/buildingJobs.js";
import { yardAsOf } from "../yard/clock/asOf.js";
import { fromLegacy } from "../yard/clock/legacy.js";
import type { LegacyYard } from "../yard/clock/types.js";
import { isTimeZone, localTime } from "./quiet.js";
import type { RadioRefusal } from "./refusals.js";
import { readRadioOn, wakeRadio } from "./state.js";
import { dropAllAlerts, readTower } from "./store.js";
import { testText } from "./words.js";

/** The tower's window: what it shows, and what the player changes in it. */

export interface RadioView {
  /** Off, the window only says so. */
  readonly available: boolean;
  /** The connected Discord username, or null while none is connected. */
  readonly discord: string | null;
  readonly on: boolean;
  /** The first message: on its way, arrived, or lost; none asked for yet. */
  readonly test: "none" | "sending" | "arrived" | "lost";
  /** Why Discord cannot reach the player. */
  readonly paused: "blocked" | "left" | null;
  readonly kinds: Readonly<Record<RadioKind, boolean>>;
  readonly daily: number;
  readonly dailyChoices: readonly number[];
  /** How many of the day's last messages are kept for attacks, by daily limit. */
  readonly kept: Readonly<Record<number, number>>;
  readonly sentToday: number;
  /** Minutes of the player's own day. */
  readonly quiet: { readonly on: boolean; readonly from: number; readonly to: number };
}

const minute = z.number().int().min(0).max(1439);
/** A body's objects arrive as JSON text (`middleware/jsonBody.ts`). */
const fromText = (raw: unknown): unknown => {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
};
const KindsSchema = z.object(Object.fromEntries(RADIO_KINDS.map((kind) => [kind.id, z.boolean()])) as Record<RadioKind, z.ZodBoolean>).partial().strict();
export const RadioChangeSchema = z
  .object({
    on: z.boolean(),
    kinds: z.preprocess(fromText, KindsSchema),
    daily: z.union(DAILY_CHOICES.map((choice) => z.literal(choice)) as unknown as [z.ZodLiteral<5>, z.ZodLiteral<10>, z.ZodLiteral<20>]),
    quiet: z.preprocess(fromText, z.object({ on: z.boolean(), from: minute, to: minute }).strict()),
    tz: z.string().refine(isTimeZone),
  })
  .partial()
  .strict();
export type RadioChange = z.infer<typeof RadioChangeSchema>;

/** A finished Radio Tower stands in the yard at `now`, damaged or not. */
export const hasRadioTower = (yard: LegacyYard | null | undefined, now: number): boolean =>
  Object.values(yardAsOf(fromLegacy(yard ?? {}, now), now).yard.buildings).some((one) => Number(one?.t) === RADIO_TOWER_TYPE && one.job?.k !== "build");

export const radioView = async (em: EntityManager, userid: number, now: number, setup: RadioSetup | null = radioSetup()): Promise<RadioView> => {
  const [available, tower, [user]] = await Promise.all([
    readRadioOn(em, setup),
    readTower(em, userid),
    em.execute<{ discord_id: string | null; discord_tag: string | null; testing: boolean }[]>(
      `SELECT CASE WHEN discord_verified THEN discord_id END AS discord_id, discord_tag,
              EXISTS (SELECT 1 FROM bym.radio_message m WHERE m.userid = u.userid AND m.test) AS testing
         FROM bym."user" u WHERE userid = ?`,
      [userid]
    ),
  ]);
  const linked = Boolean(user?.discord_id);
  const arrived = tower?.tested === true && tower.discord_id === user?.discord_id;
  const kinds = tower?.kinds ?? FIRST_KINDS;
  return {
    available,
    discord: linked ? user!.discord_tag || "Discord" : null,
    on: linked && tower?.is_on === true,
    test: user?.testing ? "sending" : tower?.test_failed ? "lost" : arrived ? "arrived" : "none",
    paused: linked ? (tower?.paused ?? null) : null,
    kinds: Object.fromEntries(RADIO_KINDS.map(({ id }) => [id, kinds.includes(id)])) as Record<RadioKind, boolean>,
    daily: tower?.daily ?? DAILY_FIRST,
    dailyChoices: DAILY_CHOICES,
    kept: KEPT_FOR_ATTACKS,
    sentToday: tower && tower.day === localTime(now, tower.tz).day ? tower.day_count : 0,
    quiet: tower ? { on: tower.quiet_on, from: tower.quiet_from, to: tower.quiet_to } : { on: false, from: 1380, to: 480 },
  };
};

/** Writes the player's first message, in place of one still waiting. */
const queueTest = async (tx: EntityManager, userid: number, now: number, gameUrl: string): Promise<void> => {
  await tx.execute(`DELETE FROM bym.radio_message WHERE userid = ? AND test`, [userid]);
  await tx.execute(`INSERT INTO bym.radio_message (userid, test, content, expires_at, next_try_at) VALUES (?, true, ?, ?, ?)`, [userid, testText(gameUrl), now + TEST_SECONDS, now]);
  await tx.execute(`UPDATE bym.radio_tower SET test_failed = false WHERE userid = ?`, [userid]);
};

/**
 * Saves what the player changed. Switching on sends the test message unless
 * one already reached this Discord account; `test` sends it again (after a
 * pause it is what starts the alerts again).
 */
export const changeRadio = async (
  em: EntityManager,
  userid: number,
  yard: LegacyYard | null | undefined,
  change: RadioChange & { readonly test?: boolean },
  now: number,
  setup: RadioSetup | null = radioSetup()
): Promise<RadioRefusal | null> => {
  const starting = change.on === true || change.test === true;
  if (starting && (!setup || !(await readRadioOn(em, setup)))) return "off";
  if (!hasRadioTower(yard, now)) return "noTower";
  const refusal = await em.transactional(async (tx): Promise<RadioRefusal | null> => {
    await tx.execute(`INSERT INTO bym.radio_tower (userid, kinds, daily) VALUES (?, ?::text[], ?) ON CONFLICT DO NOTHING`, [userid, `{${FIRST_KINDS.join(",")}}`, DAILY_FIRST]);
    const [row] = await tx.execute<{ kinds: RadioKind[]; reached: boolean; linked: boolean; is_on: boolean }[]>(
      `SELECT r.kinds, r.is_on, u.discord_verified AND u.discord_id IS NOT NULL AS linked,
              (r.tested AND r.paused IS NULL AND r.discord_id = u.discord_id) IS TRUE AS reached
         FROM bym.radio_tower r JOIN bym."user" u ON u.userid = r.userid WHERE r.userid = ? FOR UPDATE OF r`,
      [userid]
    );
    if (starting && !row!.linked) return "notConnected";

    const kinds = RADIO_KINDS.map(({ id }) => id).filter((id) => change.kinds?.[id] ?? row!.kinds.includes(id));
    const set: [string, unknown][] = [];
    if (change.on !== undefined || change.test) set.push([`is_on = ?`, change.on ?? true]);
    if (change.kinds) set.push([`kinds = ?::text[]`, `{${kinds.join(",")}}`]);
    if (change.daily !== undefined) set.push([`daily = ?`, change.daily]);
    if (change.quiet) set.push([`quiet_on = ?`, change.quiet.on], [`quiet_from = ?`, change.quiet.from], [`quiet_to = ?`, change.quiet.to]);
    if (change.tz !== undefined) set.push([`tz = ?`, change.tz]);
    // What ended before now is no news: they are in the game.
    if (starting || change.kinds) {
      const looks = (change.on ?? (change.test ? true : row!.is_on)) && kinds.some((kind) => LOOK_KINDS.includes(kind));
      set.push([`told_to = ?`, now], [`look_at = ?`, looks ? now + 60 : null]);
    }
    if (set.length > 0) await tx.execute(`UPDATE bym.radio_tower SET ${set.map(([sql]) => sql).join(", ")} WHERE userid = ?`, [...set.map(([, value]) => value), userid]);

    if (change.on === false) {
      await dropAllAlerts(tx, userid);
      await tx.execute(`DELETE FROM bym.radio_message WHERE userid = ?`, [userid]);
    } else if (change.test || (change.on && !row!.reached)) await queueTest(tx, userid, now, setup!.gameUrl);
    return null;
  });
  if (refusal === null && starting) wakeRadio();
  return refusal;
};

/** The player disconnected Discord: alerts go off and the chat is forgotten; the choices stay. */
export const forgetRadioAccount = async (em: EntityManager, userid: number): Promise<void> => {
  await em.execute(
    `UPDATE bym.radio_tower SET is_on = false, tested = false, test_failed = false, paused = NULL, discord_id = NULL, channel_id = NULL, look_at = NULL WHERE userid = ?`,
    [userid]
  );
  await em.execute(`DELETE FROM bym.radio_alert WHERE userid = ?`, [userid]);
  await em.execute(`DELETE FROM bym.radio_message WHERE userid = ?`, [userid]);
};
