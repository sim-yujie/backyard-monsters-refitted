import { Migration } from "@mikro-orm/migrations";

/**
 * Beta 10's one-time Korath reset (owner, desk 2 Dec 2026): Korath's
 * abilities unlock only with event gems (`services/events/championCrystals.ts`),
 * so nothing granted in beta 9 carries into beta 10.
 *
 * - Every Korath (`t` 4) in every save's `champion` list goes back to the
 *   power level his gems hold: `rewards.championAbilities.value["4"]`, 0 to 3,
 *   which is 0 for everyone at the release (Korath hatches at 0, the
 *   catalogue's `powerLevel`). A beta 9 Monster Madness prize, a hand edit or
 *   anything else that lifted `pl` is undone.
 * - Every `rewards.korathPower` (beta 9's Monster Madness prize) is set to 0.
 *   The key stays; nothing reads it any more.
 *
 * Additive and safe to run again: it only lowers or raises a Korath to his
 * gem count and zeroes `korathPower`, so a second run (or one after players
 * have spent gems) changes nothing. Only rows that differ are written, and
 * the count of each is logged (the release's db-init log shows it). On the
 * live database on 2 Dec 2026 it would touch 0 rows: 51 Koraths, all at
 * power 0, and no `korathPower`.
 */

/** A Korath's power level as his gems hold it, 0 to 3, from the row's `rewards`. */
const GEM_POWER = `LEAST(3, GREATEST(0, FLOOR(
  CASE WHEN jsonb_typeof(s.rewards #> '{championAbilities,value,4}') = 'number'
       THEN (s.rewards #> '{championAbilities,value,4}')::numeric ELSE 0 END)))::int`;

/** Whether champion entry `e` is a Korath whose `pl` is not `target`. */
const KORATH_OFF = (target: string): string => `(
  jsonb_typeof(e -> 't') = 'number' AND (e -> 't')::numeric = 4
  AND CASE jsonb_typeof(e -> 'pl')
        WHEN 'number' THEN (e -> 'pl')::numeric <> ${target}
        WHEN 'null' THEN ${target} <> 0
        ELSE e ? 'pl' OR ${target} <> 0
      END)`;

/** Every Korath back to his gem count; returns one row per save changed. */
export const RESET_KORATH_CHAMPIONS_SQL = `
  WITH target AS (
    SELECT s.basesaveid, ${GEM_POWER} AS power
    FROM bym.save s
    WHERE jsonb_typeof(s.champion) = 'array'
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(s.champion) e WHERE ${KORATH_OFF(GEM_POWER)}
      )
  )
  UPDATE bym.save s
  SET champion = (
    SELECT jsonb_agg(
      CASE WHEN jsonb_typeof(e -> 't') = 'number' AND (e -> 't')::numeric = 4
           THEN jsonb_set(e, '{pl}', to_jsonb(t.power))
           ELSE e END
      ORDER BY i)
    FROM jsonb_array_elements(s.champion) WITH ORDINALITY AS x(e, i)
  )
  FROM target t
  WHERE s.basesaveid = t.basesaveid
  RETURNING s.basesaveid`;

/** Every `rewards.korathPower` set to 0; returns one row per save changed. */
export const RESET_KORATH_POWER_REWARD_SQL = `
  UPDATE bym.save s
  SET rewards = jsonb_set(s.rewards, '{korathPower}', '{"id": "korathPower", "value": 0}'::jsonb)
  WHERE jsonb_typeof(s.rewards) = 'object'
    AND s.rewards ? 'korathPower'
    AND (s.rewards #> '{korathPower,value}') IS DISTINCT FROM '0'::jsonb
  RETURNING s.basesaveid`;

export class Migration20261217_ResetKorathPower extends Migration {
  async up(): Promise<void> {
    const champions = await this.execute(RESET_KORATH_CHAMPIONS_SQL);
    const rewards = await this.execute(RESET_KORATH_POWER_REWARD_SQL);
    console.log(
      `[migration] ResetKorathPower: ${champions.length} save(s) had a Korath set back to his gem power, ` +
        `${rewards.length} korathPower reward(s) set to 0`
    );
  }
}
