import type { EntityManager } from "@mikro-orm/postgresql";
import z from "zod";

import { DAILY_CHOICES, DAILY_FIRST, FIRST_KINDS, KEPT_FOR_ATTACKS, LOOK_KINDS, RADIO_KINDS, TEST_SECONDS, TESTS_AN_HOUR, radioSetup, type RadioKind, type RadioSetup } from "../../config/RadioTowerConfig.js";
import { RADIO_TOWER_TYPE } from "../yard/buildingJobs.js";
import { yardAsOf } from "../yard/clock/asOf.js";
import { fromLegacy } from "../yard/clock/legacy.js";
import type { LegacyYard } from "../yard/clock/types.js";
import { sentIn, zoneNamed } from "./quiet.js";
import type { RadioRefusal } from "./refusals.js";
import { readRadioOn, wakeRadio } from "./state.js";
import { budgetOf, endTry, lockTower, RANK, readTower, stopNews, type TowerRow } from "./store.js";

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
    tz: z.string().transform((tz, ctx) => {
      const name = zoneNamed(tz);
      if (name === null) ctx.addIssue({ code: "custom", message: "Unknown time zone" });
      return name ?? "UTC";
    }),
  })
  .partial()
  .strict();
export type RadioChange = z.infer<typeof RadioChangeSchema>;

/** A finished Radio Tower stands in the yard at `now`, damaged or not. */
export const hasRadioTower = (yard: LegacyYard | null | undefined, now: number): boolean =>
  Object.values(yardAsOf(fromLegacy(yard ?? {}, now), now).yard.buildings).some((one) => Number(one?.t) === RADIO_TOWER_TYPE && one.job?.k !== "build");

/** What the window hears while the Radio Tower is off: nothing of the player's is read. */
export const OFF_VIEW: RadioView = {
  available: false,
  discord: null,
  on: false,
  test: "none",
  paused: null,
  kinds: Object.fromEntries(RADIO_KINDS.map(({ id, first }) => [id, first])) as Record<RadioKind, boolean>,
  daily: DAILY_FIRST,
  dailyChoices: DAILY_CHOICES,
  kept: KEPT_FOR_ATTACKS,
  sentToday: 0,
  quiet: { on: false, from: 1380, to: 480 },
};

export const radioView = async (em: EntityManager, userid: number, now: number, setup: RadioSetup | null = radioSetup()): Promise<RadioView> => {
  if (!(await readRadioOn(em, setup))) return OFF_VIEW;
  const [tower, [user]] = await Promise.all([
    readTower(em, userid),
    em.execute<{ discord_id: string | null; discord_tag: string | null }[]>(
      `SELECT CASE WHEN discord_verified THEN discord_id END AS discord_id, discord_tag
         FROM bym."user" WHERE userid = ?`,
      [userid]
    ),
  ]);
  const linked = Boolean(user?.discord_id);
  const arrived = tower?.tested === true && tower.discord_id === user?.discord_id;
  const kinds = tower?.kinds ?? FIRST_KINDS;
  return {
    available: true,
    discord: linked ? user!.discord_tag || "Discord" : null,
    on: linked && tower?.is_on === true,
    test: tower?.test_until ? "sending" : tower?.test_failed ? "lost" : arrived ? "arrived" : "none",
    paused: linked ? (tower?.paused ?? null) : null,
    kinds: Object.fromEntries(RADIO_KINDS.map(({ id }) => [id, kinds.includes(id)])) as Record<RadioKind, boolean>,
    daily: tower?.daily ?? DAILY_FIRST,
    dailyChoices: DAILY_CHOICES,
    kept: KEPT_FOR_ATTACKS,
    sentToday: tower ? sentIn(budgetOf(tower), now) : 0,
    quiet: tower ? { on: tower.quiet_on, from: tower.quiet_from, to: tower.quiet_to } : OFF_VIEW.quiet,
  };
};

/**
 * Asks for the test message. One still on its way stays instead. Every way to
 * ask for one comes through here and shares the hour's {@link TESTS_AN_HOUR};
 * false when they are used up. An alert being tried is given up for it.
 */
const queueTest = async (tx: EntityManager, tower: TowerRow, now: number): Promise<boolean> => {
  if (tower.test_until !== null) return true;
  const recent = tower.test_times.filter((at) => at > now - 3600);
  if (recent.length >= TESTS_AN_HOUR) return false;
  if (tower.try_id !== null) await endTry(tx, tower, tower.unsure_at, false);
  await tx.execute(`UPDATE bym.radio_tower SET test_until = ?, due_at = ?, rank = ${RANK.chat}, test_failed = false, test_times = ?::bigint[] WHERE userid = ?`, [
    now + TEST_SECONDS,
    now,
    `{${[...recent, now].join(",")}}`,
    tower.userid,
  ]);
  return true;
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
  if (!setup || !(await readRadioOn(em, setup))) return "off";
  if (!hasRadioTower(yard, now)) return "noTower";
  const refusal = await em.transactional(async (tx): Promise<RadioRefusal | null> => {
    await tx.execute(`INSERT INTO bym.radio_tower (userid, kinds, daily) VALUES (?, ?::text[], ?) ON CONFLICT DO NOTHING`, [userid, `{${FIRST_KINDS.join(",")}}`, DAILY_FIRST]);
    await lockTower(tx, userid);
    const tower = (await readTower(tx, userid))!;
    const [user] = await tx.execute<{ account: string | null }[]>(`SELECT CASE WHEN discord_verified THEN discord_id END AS account FROM bym."user" WHERE userid = ?`, [userid]);
    const reached = tower.tested && tower.paused === null && tower.discord_id === user?.account;
    if (starting && !user?.account) return "notConnected";
    if (change.on !== false && (change.test || (change.on && !reached)) && !(await queueTest(tx, tower, now))) return "tooOften";

    const kinds = RADIO_KINDS.map(({ id }) => id).filter((id) => change.kinds?.[id] ?? tower.kinds.includes(id));
    // They are in the game: what happened before now is no news.
    const set: [string, unknown][] = [[`seen_at = GREATEST(seen_at, ?)`, now]];
    if (change.on !== undefined || change.test) set.push([`is_on = ?`, change.on ?? true]);
    if (change.kinds) set.push([`kinds = ?::text[]`, `{${kinds.join(",")}}`]);
    if (change.daily !== undefined) set.push([`daily = ?`, change.daily]);
    if (change.quiet) set.push([`quiet_on = ?`, change.quiet.on], [`quiet_from = ?`, change.quiet.from], [`quiet_to = ?`, change.quiet.to]);
    if (change.tz !== undefined) set.push([`tz = ?`, change.tz]);
    if (starting || change.kinds) {
      const looks = (change.on ?? (change.test ? true : tower.is_on)) && kinds.some((kind) => LOOK_KINDS.includes(kind));
      set.push([`told_to = ?`, now], looks ? [`look_at = GREATEST(scan_at, ?)`, now + 60] : [`look_at = ?`, null]);
    }
    await tx.execute(`UPDATE bym.radio_tower SET ${set.map(([sql]) => sql).join(", ")} WHERE userid = ?`, [...set.map(([, value]) => value), userid]);

    if (change.on === false) await stopNews(tx, userid);
    return null;
  });
  if (refusal === null && starting) wakeRadio();
  return refusal;
};

/**
 * The player disconnected Discord: alerts go off and the chat is forgotten;
 * the choices stay. In the caller's transaction, with the disconnecting itself.
 */
export const forgetRadioAccount = async (tx: EntityManager, userid: number): Promise<void> => {
  if (!(await lockTower(tx, userid))) return;
  await stopNews(tx, userid);
  await tx.execute(
    `UPDATE bym.radio_tower SET is_on = false, tested = false, test_failed = false, paused = NULL, discord_id = NULL, channel_id = NULL, look_at = NULL WHERE userid = ?`,
    [userid]
  );
};
