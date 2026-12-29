import { Migration } from "@mikro-orm/migrations";

/**
 * $5 of the month's $20 for Claude is kept for reading Discord tickets (owner,
 * 29 Dec 2026, `services/serviceAccount/budget.ts`).
 *
 * - `bym.service_usage.used_for` can be `tickets`. Rows from before stay
 *   `discord`, tickets among them, and count as not about a ticket.
 * - `bym.discord_bot.share_told_month`: the month the owner was told that the
 *   $15 for reports and suggestions is used up; `limit_told_month` stays the
 *   whole $20.
 */
const usedFor = (values: string): string[] => [
  `ALTER TABLE "bym"."service_usage" DROP CONSTRAINT IF EXISTS "service_usage_used_for_check";`,
  `ALTER TABLE "bym"."service_usage" ADD CONSTRAINT "service_usage_used_for_check" CHECK ("used_for" IN (${values}));`,
];

export class Migration20270216_KeepMoneyForTickets extends Migration {
  async up(): Promise<void> {
    for (const line of usedFor("'reports', 'discord', 'tickets'")) this.addSql(line);
    this.addSql(`ALTER TABLE "bym"."discord_bot" ADD COLUMN IF NOT EXISTS "share_told_month" text NOT NULL DEFAULT '';`);
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."discord_bot" DROP COLUMN IF EXISTS "share_told_month";`);
    this.addSql(`UPDATE "bym"."service_usage" SET "used_for" = 'discord' WHERE "used_for" = 'tickets';`);
    for (const line of usedFor("'reports', 'discord'")) this.addSql(line);
  }
}
