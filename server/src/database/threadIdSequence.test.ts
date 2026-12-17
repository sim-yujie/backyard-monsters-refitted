import { describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";
import ormConfig from "../mikro-orm.config.js";
import { Migration20270106_AddThreadIdSequence } from "./migrations/20270106_AddThreadIdSequence.js";
import { THREAD_ID_SEQUENCE } from "../services/mail/nextThreadId.js";

/** Pins the thread number sequence's migration without connecting to a database. */
describe("the thread number sequence migration (thread_threadid_unique)", () => {
  test("adds the sequence nextThreadId reads, starting after the highest thread number", async () => {
    const orm = await MikroORM.init({ ...ormConfig, host: "127.0.0.1", port: 1, debug: false, pool: { min: 0, max: 1 } });
    try {
      const migration = new Migration20270106_AddThreadIdSequence(orm.em.getDriver(), orm.config);
      await migration.up();
      const queries = migration.getQueries();
      expect(queries).toEqual([
        'CREATE SEQUENCE IF NOT EXISTS "bym"."thread_threadid_seq" AS integer MINVALUE 1;',
        `SELECT setval('"bym"."thread_threadid_seq"', COALESCE((SELECT MAX("threadid") FROM "bym"."thread"), 0) + 1, false);`,
      ]);
      expect(migration.isTransactional()).toBe(true);
      expect(THREAD_ID_SEQUENCE.replaceAll('"', "")).toBe("bym.thread_threadid_seq");
    } finally {
      await orm.close(true);
    }
  });
});
