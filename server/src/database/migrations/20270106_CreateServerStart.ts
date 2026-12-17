import { Migration } from "@mikro-orm/migrations";

/**
 * When the game server started (owner, desk card flag-review1, 17 Dec 2026;
 * `services/admin/serverStarts.ts`). Written by raw SQL; no entity.
 *
 * `server_start`: one row per start of the game server, written as it boots.
 * A release restarts it, and so does any other restart; for a few hours after
 * either, pages opened before it can send attack saves that disagree with the
 * new server, so the dashboard's Flagged list marks entries that came within
 * 3 hours of a start and tucks them away. `version` is the release tag for
 * the rows seeded here and null for a start the server wrote itself.
 *
 * Seeded once (only into an empty table) with every release before this
 * migration: the time each v2.0.0-beta tag was made, which is a few minutes
 * before that release restarted the live server. Additive only.
 */
export class Migration20270106_CreateServerStart extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "bym"."server_start" (
        "id"         bigserial   PRIMARY KEY,
        "started_at" timestamptz NOT NULL DEFAULT now(),
        "version"    text        NULL
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "server_start_at" ON "bym"."server_start" ("started_at");`);
    this.addSql(`
      INSERT INTO "bym"."server_start" ("started_at", "version")
      SELECT v.started_at::timestamptz, v.version
        FROM (VALUES
          ('2026-10-12T05:04:19Z', 'v2.0.0-beta.1'),
          ('2026-10-16T00:55:20Z', 'v2.0.0-beta.2'),
          ('2026-10-20T06:07:30Z', 'v2.0.0-beta.3'),
          ('2026-10-20T13:57:22Z', 'v2.0.0-beta.3.1'),
          ('2026-10-22T04:29:37Z', 'v2.0.0-beta.3.2'),
          ('2026-10-24T06:18:57Z', 'v2.0.0-beta.4'),
          ('2026-10-28T03:49:14Z', 'v2.0.0-beta.4.1'),
          ('2026-10-28T08:55:40Z', 'v2.0.0-beta.4.2'),
          ('2026-10-30T03:23:24Z', 'v2.0.0-beta.5'),
          ('2026-10-30T11:48:58Z', 'v2.0.0-beta.5.1'),
          ('2026-10-31T01:18:47Z', 'v2.0.0-beta.5.2'),
          ('2026-10-31T03:55:00Z', 'v2.0.0-beta.5.3'),
          ('2026-11-03T09:37:46Z', 'v2.0.0-beta.5.4'),
          ('2026-11-03T11:34:56Z', 'v2.0.0-beta.5.5'),
          ('2026-11-03T13:03:06Z', 'v2.0.0-beta.5.6'),
          ('2026-11-03T15:33:01Z', 'v2.0.0-beta.5.7'),
          ('2026-11-04T00:41:17Z', 'v2.0.0-beta.5.8'),
          ('2026-11-04T02:37:43Z', 'v2.0.0-beta.5.9'),
          ('2026-11-05T10:16:15Z', 'v2.0.0-beta.5.10'),
          ('2026-11-05T23:34:14Z', 'v2.0.0-beta.6'),
          ('2026-11-06T00:10:39Z', 'v2.0.0-beta.6.1'),
          ('2026-11-06T05:13:42Z', 'v2.0.0-beta.6.2'),
          ('2026-11-06T14:37:24Z', 'v2.0.0-beta.6.3'),
          ('2026-11-06T23:50:17Z', 'v2.0.0-beta.6.4'),
          ('2026-11-07T05:46:39Z', 'v2.0.0-beta.6.5'),
          ('2026-11-07T06:19:03Z', 'v2.0.0-beta.6.6'),
          ('2026-11-07T11:29:11Z', 'v2.0.0-beta.6.7'),
          ('2026-11-07T13:26:31Z', 'v2.0.0-beta.6.8'),
          ('2026-11-08T01:35:40Z', 'v2.0.0-beta.6.9'),
          ('2026-11-08T02:37:53Z', 'v2.0.0-beta.6.10'),
          ('2026-11-08T14:14:24Z', 'v2.0.0-beta.6.11'),
          ('2026-11-09T00:10:33Z', 'v2.0.0-beta.6.12'),
          ('2026-11-10T00:27:32Z', 'v2.0.0-beta.6.13'),
          ('2026-11-10T05:04:24Z', 'v2.0.0-beta.6.14'),
          ('2026-11-10T15:01:38Z', 'v2.0.0-beta.6.15'),
          ('2026-11-12T07:25:39Z', 'v2.0.0-beta.6.16'),
          ('2026-11-12T23:39:00Z', 'v2.0.0-beta.7'),
          ('2026-11-13T02:37:34Z', 'v2.0.0-beta.7.1'),
          ('2026-11-13T05:36:21Z', 'v2.0.0-beta.7.2'),
          ('2026-11-13T06:07:44Z', 'v2.0.0-beta.7.3'),
          ('2026-11-13T15:32:41Z', 'v2.0.0-beta.7.4'),
          ('2026-11-15T04:10:08Z', 'v2.0.0-beta.7.5'),
          ('2026-11-15T14:14:35Z', 'v2.0.0-beta.7.6'),
          ('2026-11-16T00:02:25Z', 'v2.0.0-beta.7.6.1'),
          ('2026-11-16T05:46:26Z', 'v2.0.0-beta.7.6.2'),
          ('2026-11-16T08:50:40Z', 'v2.0.0-beta.7.7'),
          ('2026-11-16T23:37:09Z', 'v2.0.0-beta.7.7.1'),
          ('2026-11-17T01:30:13Z', 'v2.0.0-beta.7.7.2'),
          ('2026-11-17T10:30:21Z', 'v2.0.0-beta.7.8'),
          ('2026-11-18T04:07:46Z', 'v2.0.0-beta.7.8.1'),
          ('2026-11-18T13:10:57Z', 'v2.0.0-beta.7.9'),
          ('2026-11-19T01:04:36Z', 'v2.0.0-beta.7.10'),
          ('2026-11-19T02:53:59Z', 'v2.0.0-beta.7.11'),
          ('2026-11-20T04:21:09Z', 'v2.0.0-beta.8'),
          ('2026-11-20T08:12:19Z', 'v2.0.0-beta.8.1'),
          ('2026-11-22T13:06:55Z', 'v2.0.0-beta.8.2'),
          ('2026-11-23T10:50:34Z', 'v2.0.0-beta.8.3'),
          ('2026-11-23T14:11:06Z', 'v2.0.0-beta.8.4'),
          ('2026-11-25T03:09:31Z', 'v2.0.0-beta.8.5'),
          ('2026-11-25T10:03:02Z', 'v2.0.0-beta.8.6'),
          ('2026-11-26T03:37:00Z', 'v2.0.0-beta.8.7'),
          ('2026-11-26T23:47:56Z', 'v2.0.0-beta.9'),
          ('2026-11-28T10:40:57Z', 'v2.0.0-beta.9.1'),
          ('2026-11-29T05:52:43Z', 'v2.0.0-beta.9.2'),
          ('2026-11-30T00:05:28Z', 'v2.0.0-beta.9.3'),
          ('2026-11-30T11:58:16Z', 'v2.0.0-beta.9.4'),
          ('2026-12-01T15:58:09Z', 'v2.0.0-beta.9.5'),
          ('2026-12-02T00:12:46Z', 'v2.0.0-beta.9.6'),
          ('2026-12-02T05:19:55Z', 'v2.0.0-beta.9.7'),
          ('2026-12-04T02:49:44Z', 'v2.0.0-beta.10'),
          ('2026-12-04T09:45:57Z', 'v2.0.0-beta.10.1'),
          ('2026-12-06T05:58:55Z', 'v2.0.0-beta.10.2'),
          ('2026-12-12T04:32:14Z', 'v2.0.0-beta.11'),
          ('2026-12-12T11:21:54Z', 'v2.0.0-beta.11.1'),
          ('2026-12-12T12:18:36Z', 'v2.0.0-beta.11.2'),
          ('2026-12-12T14:56:42Z', 'v2.0.0-beta.11.3'),
          ('2026-12-13T06:33:20Z', 'v2.0.0-beta.11.4'),
          ('2026-12-13T10:43:21Z', 'v2.0.0-beta.11.5'),
          ('2026-12-13T23:30:36Z', 'v2.0.0-beta.11.6'),
          ('2026-12-14T14:24:30Z', 'v2.0.0-beta.11.7'),
          ('2026-12-15T07:20:24Z', 'v2.0.0-beta.11.8'),
          ('2026-12-16T09:56:52Z', 'v2.0.0-beta.11.9'),
          ('2026-12-17T09:48:01Z', 'v2.0.0-beta.11.10')
        ) AS v (started_at, version)
       WHERE NOT EXISTS (SELECT 1 FROM "bym"."server_start");
    `);
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS "bym"."server_start";`);
  }
}
