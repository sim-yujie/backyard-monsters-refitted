import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { RedisClient } from "bun";

import { memoryRedis } from "../../../testing/memoryRedis.js";

/**
 * The takeover chance's one-step changes, on a real Redis and on the tests'
 * stand-in for it, which must agree. The real one is opt-in, as the health
 * summary's is: `HEALTH_TEST_REDIS` names it.
 */
const url = process.env.HEALTH_TEST_REDIS;
const real = url ? new RedisClient(url) : null;
let redis = memoryRedis();
mock.module("../../../server.js", () => ({
  redis: new Proxy({}, { get: (_, name) => (...args: unknown[]) => (redis as any)[name](...args) }),
}));
const { endTakeoverGrant, offerTakeoverPrice, readTakeoverGrant, startTakeoverGrant, takeoverGrantKey } = await import("./takeoverGrantStore.js");

const ID = 994_499_001;
const grant = { attackerid: 2505, basesaveid: ID, baseid: "2000240208", expiresAt: Math.floor(Date.now() / 1000) + 600 };

for (const [name, client] of [["memory", memoryRedis()], ["real", real]] as const) {
  describe.skipIf(!client)(`the takeover chance, ${name} Redis`, () => {
    beforeEach(async () => {
      redis = client as typeof redis;
      await client!.del(takeoverGrantKey(ID));
    });
    afterAll(async () => {
      await client?.del(takeoverGrantKey(ID));
    });

    test("offers made at once, each on the same first reading: the lowest is kept, and no later one is dearer (review 2, no. 5)", async () => {
      await startTakeoverGrant(grant);
      const read = (await readTakeoverGrant(ID))!;
      const cheap = { resources: 1_250_000, shiny: 90, adjacent: false };
      const dear = { resources: 90_000_000_000, shiny: 900, adjacent: false };
      expect(await offerTakeoverPrice(read, cheap)).toEqual(cheap);
      expect(await offerTakeoverPrice(read, dear)).toEqual(cheap);
      expect(await readTakeoverGrant(ID)).toEqual({ ...grant, offered: { resources: 1_250_000, shiny: 90 } });
      const shown = await Promise.all(Array.from({ length: 40 }, (_, i) => offerTakeoverPrice(read, { resources: 2_000_000 - i, shiny: 100 - i })));
      const kept = (await readTakeoverGrant(ID))!.offered!;
      expect(kept).toEqual({ resources: 1_250_000, shiny: 61 });
      expect(Math.min(...shown.map((one) => one.shiny))).toBe(61);
      expect(await client!.ttl(takeoverGrantKey(ID))).toBeGreaterThan(600);
    });

    test("only the very chance named is priced or ended", async () => {
      expect(await offerTakeoverPrice(grant, { resources: 5, shiny: 5 })).toEqual({ resources: 5, shiny: 5 });
      expect(await readTakeoverGrant(ID)).toBeNull();
      const newer = { ...grant, attackerid: 7, expiresAt: grant.expiresAt + 100 };
      await startTakeoverGrant(newer);
      await offerTakeoverPrice(grant, { resources: 5, shiny: 5 });
      await endTakeoverGrant(grant);
      expect(await readTakeoverGrant(ID)).toEqual(newer);
      await endTakeoverGrant(newer);
      expect(await readTakeoverGrant(ID)).toBeNull();
    });
  });
}
