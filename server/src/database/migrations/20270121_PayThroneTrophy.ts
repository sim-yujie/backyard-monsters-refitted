import { Migration } from "@mikro-orm/migrations";

/**
 * The Krampus Skull Shrine for players whose Ice Throne fell before patch
 * 12.6 (owner, 22 Dec 2026: "retroactively give"): the Throne pays it from
 * 12.6 on (`frostChainStore.ts` `payFrostPrize`). Each such player without
 * it gets one under Build, on their main yard, and is marked paid, in one
 * statement: only a player marked here is given one, so running it again
 * gives nothing.
 */
export class Migration20270121_PayThroneTrophy extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      WITH paid AS (
        UPDATE "bym"."frostmaw_chain" c
           SET "prize_at" = now(), "updated_at" = now()
          FROM "bym"."frostmaw_wasteland" w, "bym"."user" u, "bym"."save" s
         WHERE w."userid" = c."userid" AND w."throne_cleared_at" IS NOT NULL AND c."prize_at" IS NULL
           AND u."userid" = c."userid" AND s."basesaveid" = u."save_basesaveid" AND s."type" = 'main'
        RETURNING s."basesaveid" AS id
      )
      UPDATE "bym"."save" s
         SET "researchdata" = jsonb_set(COALESCE(s."researchdata", '{}'::jsonb), '{b237}',
                                        to_jsonb(COALESCE((s."researchdata"->>'b237')::int, 0) + 1))
        FROM paid
       WHERE s."basesaveid" = paid.id;
    `);
  }

  /** A given trophy stays. */
  async down(): Promise<void> {}
}
