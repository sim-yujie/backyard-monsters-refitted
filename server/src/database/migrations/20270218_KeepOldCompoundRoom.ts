import { Migration } from "@mikro-orm/migrations";

/**
 * Beta 14 gives every Compound (type 128) of a level one room, less than one
 * Compound held before from level 4 up, and allows a second from Under Hall 4.
 * So nobody loses monsters, each Compound there now is marked with the level
 * whose old room it keeps, `kl`, until the yard's Compounds hold more together
 * (owner, 31 Dec 2026; `bunkerRoom`, `services/monsters/transferRules.ts`). An
 * upgrade already running counts as done.
 *
 * One time only: a Compound built or upgraded later is never marked. Safe to
 * run twice, and the release before this one ignores the mark.
 */
export class Migration20270218_KeepOldCompoundRoom extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      -- Inferno yards only: no outpost, so outpostpoints stay as they are.
      UPDATE "bym"."save" AS s
      SET "buildingdata" = s."buildingdata" || marked."rows"
      FROM (
        SELECT one."basesaveid", jsonb_object_agg(one."key", one."value" || jsonb_build_object('kl', one."level")) AS "rows"
        FROM (
          SELECT y."basesaveid", b."key", b."value",
            coalesce((b."value"->>'l')::numeric, 1) + CASE WHEN coalesce((b."value"->>'cU')::numeric, 0) > 0 THEN 1 ELSE 0 END AS "level"
          FROM "bym"."save" AS y
          CROSS JOIN LATERAL jsonb_each(y."buildingdata") AS b("key", "value")
          WHERE y."type" = 'inferno' AND jsonb_typeof(y."buildingdata") = 'object'
            AND jsonb_typeof(b."value") = 'object' AND b."value"->>'t' = '128' AND NOT b."value" ? 'kl'
        ) AS one
        WHERE one."level" >= 4
        GROUP BY one."basesaveid"
      ) AS marked
      WHERE s."basesaveid" = marked."basesaveid";
    `);
  }

  async down(): Promise<void> {
    this.addSql(`
      -- Inferno yards only: no outpost, so outpostpoints stay as they are.
      UPDATE "bym"."save" AS s
      SET "buildingdata" = s."buildingdata" || plain."rows"
      FROM (
        SELECT y."basesaveid", jsonb_object_agg(b."key", b."value" - 'kl') AS "rows"
        FROM "bym"."save" AS y
        CROSS JOIN LATERAL jsonb_each(y."buildingdata") AS b("key", "value")
        WHERE y."type" = 'inferno' AND jsonb_typeof(y."buildingdata") = 'object'
          AND jsonb_typeof(b."value") = 'object' AND b."value" ? 'kl'
        GROUP BY y."basesaveid"
      ) AS plain
      WHERE s."basesaveid" = plain."basesaveid";
    `);
  }
}
