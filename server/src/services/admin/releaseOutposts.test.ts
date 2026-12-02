import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
  allianceSightBuildKey,
  allianceSightLockKey,
  INVITE_REQUESTED,
  INVITE_VOID,
  landingDeferredKey,
  NEW_WORLD_NAME,
  WORLDS_CACHE_KEY,
} from "./releaseOutposts.js";

/**
 * The names releasing a banned player's outposts (`releaseOutposts.ts`)
 * copies from modules it cannot import (they import `server.ts`) still match
 * them. Read as source text, as `accountRedisKeys.test.ts` does. A failure
 * here means one was renamed: update the copy, or the release writes a state
 * nothing reads or leaves a key behind.
 */

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

const OWNERS: [file: string, text: string][] = [
  ["services/mail/inviteRules.ts", `REQUESTED = "${INVITE_REQUESTED}"`],
  ["services/mail/inviteRules.ts", `VOID = "${INVITE_VOID}"`],
  ["services/maproom/v2/joinOrCreateWorld.ts", `world.name = "${NEW_WORLD_NAME}"`],
  ["services/maproom/knownWorlds.ts", `WORLDS_CACHE_KEY = "${WORLDS_CACHE_KEY}"`],
  ["services/base/finaliseAttack.ts", "`attack-landing-deferred:${basesaveid}`"],
  ["services/maproom/sight/sightCacheKeys.ts", "`${allianceSightKey(id)}:build`"],
  ["services/maproom/sight/sightCacheKeys.ts", "`${allianceSightKey(id)}:lock`"],
  // The name a world takes from whoever holds its centre cell, which the release gives back.
  ["controllers/maproom/v2/takeoverCell.ts", "`${currentUser.username} Server`"],
];

describe("releaseOutposts.ts copies", () => {
  test.each(OWNERS)("%s still has %s", (file, text) => {
    expect(source(file)).toContain(text);
  });

  test("the key helpers build the keys their owners write", () => {
    expect(landingDeferredKey(12)).toBe("attack-landing-deferred:12");
    expect(allianceSightBuildKey(3)).toBe("sight:ally:3:build");
    expect(allianceSightLockKey(3)).toBe("sight:ally:3:lock");
  });

  test("nothing it imports reaches server.ts, so the script boots no server", () => {
    const seen = new Set<string>();
    const visit = (path: string) => {
      if (seen.has(path)) return;
      seen.add(path);
      const text = source(path);
      expect(text, `${path} imports server.ts`).not.toMatch(/from "(\.\.\/)+server\.js"/);
      for (const match of text.matchAll(/^import (?!type)[^;]*? from "(\.[^"]+)\.js";/gms)) {
        const target = new URL(`${match[1]}.ts`, new URL(`../../${path}`, import.meta.url));
        visit(target.pathname.split("/server/src/")[1]!);
      }
    };
    visit("services/admin/releaseOutposts.ts");
    visit("scripts/release-banned-outposts.ts");
    expect(seen.size).toBeGreaterThan(5);
  });
});
