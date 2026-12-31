import { Migration } from "@mikro-orm/migrations";

/**
 * The one message pinned at the top of an alliance's chat (beta 14; owner,
 * 31 Dec 2026). One row per alliance that ever pinned, with a copy of the
 * message, since the chat itself keeps only its newest lines
 * (`ALLIANCE_MESSAGE_LIMIT`). An unpin empties the row but keeps `rev`, which
 * goes up with every change, so a chat box can tell which of two is newer.
 * Goes with the alliance; stays when its author or whoever pinned it leaves.
 *
 * Additive: the release before this one never reads it.
 */
export class Migration20270219_AddAlliancePin extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS bym.alliance_pin (
        alliance_id INTEGER PRIMARY KEY REFERENCES bym.alliance(id) ON DELETE CASCADE,
        rev INTEGER NOT NULL DEFAULT 1,
        message_id BIGINT,
        author_id INTEGER REFERENCES bym."user"(userid) ON DELETE SET NULL,
        body TEXT,
        said_at TIMESTAMP,
        pinned_by INTEGER REFERENCES bym."user"(userid) ON DELETE SET NULL,
        pinned_at TIMESTAMP
      )
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS alliance_pin_author_id_index ON bym.alliance_pin (author_id) WHERE author_id IS NOT NULL`);
    this.addSql(`CREATE INDEX IF NOT EXISTS alliance_pin_pinned_by_index ON bym.alliance_pin (pinned_by) WHERE pinned_by IS NOT NULL`);
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS bym.alliance_pin`);
  }
}
