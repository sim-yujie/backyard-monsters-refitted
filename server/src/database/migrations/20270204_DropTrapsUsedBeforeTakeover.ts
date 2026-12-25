import { Migration } from "@mikro-orm/migrations";

/**
 * Drops the used traps an outpost had when it was taken (bug 125, patch 13.2).
 *
 * Until Beta 13 a takeover left `save.firedtraps` as it was, and nothing
 * showed it. Beta 13 shows used traps, so owners saw a camp's old traps on
 * outposts where they never built one. A takeover empties the list now
 * (`takeoverCell.ts`); this clears what earlier ones left.
 *
 * Only outposts, and only entries that went off (`at`, unix seconds) up to the
 * moment of the takeover. Later ones are the owner's own, and armed traps are
 * in `buildingdata`, which this does not touch. A second run changes nothing.
 */
const WENT_OFF_BEFORE = `
  jsonb_typeof(trap->'at') = 'number' AND (trap->>'at')::numeric <= EXTRACT(EPOCH FROM s."takeover_date")`;

export const DROP_OLD_USED_TRAPS_SQL = `
  UPDATE "bym"."save" s
    SET "firedtraps" = COALESCE(
      (SELECT jsonb_agg(trap ORDER BY place)
         FROM jsonb_array_elements(s."firedtraps") WITH ORDINALITY AS list(trap, place)
         WHERE (${WENT_OFF_BEFORE}) IS NOT TRUE),
      '[]'::jsonb)
    WHERE s."type" = 'outpost'
      AND CASE WHEN jsonb_typeof(s."firedtraps") = 'array'
        THEN EXISTS (SELECT 1 FROM jsonb_array_elements(s."firedtraps") AS list(trap) WHERE ${WENT_OFF_BEFORE})
        ELSE false END;`;

export class Migration20270204_DropTrapsUsedBeforeTakeover extends Migration {
  async up(): Promise<void> {
    this.addSql(DROP_OLD_USED_TRAPS_SQL);
  }

  /** Nothing to undo: the dropped traps belonged to nobody. */
  async down(): Promise<void> {}
}
