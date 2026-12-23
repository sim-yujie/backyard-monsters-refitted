import { Migration } from "@mikro-orm/migrations";

/**
 * An invitation to move keeps the price its sender was shown (Beta 13): their
 * share grows with their outposts, and accepting never charges them more than
 * this, however many outposts they win while it waits. Of each resource, on
 * the `migraterequest` message. Null on every other message and on
 * invitations sent before Beta 13, whose sender agreed to the flat share
 * (`services/mail/inviteRules.ts`).
 *
 * Additive only: one nullable column with no default, which Postgres adds
 * without rewriting the table.
 */
export class Migration20270126_AddInviteHostPrice extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."message" ADD COLUMN IF NOT EXISTS "hostprice" bigint NULL;`);
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE "bym"."message" DROP COLUMN IF EXISTS "hostprice";`);
  }
}
