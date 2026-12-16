import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The server fund's writes are the owner's, and the game's read needs a
 * sign-in: read off the source, as `controllers/announcements/routes.test.ts` does.
 */

const source = readFileSync(join(import.meta.dir, "routes.ts"), "utf8");
const routes = [...source.matchAll(/router\.(get|post|put|patch|delete)\(`\$\{(admin|api)\}([^`]*)`,([^\n]*)/g)].map(
  ([, method, base, path, rest]) => ({ method: method!.toUpperCase(), base: base!, path: path!, rest: rest! })
);

describe("the server fund routes (controllers/serverFund/routes.ts)", () => {
  test("are the dashboard's read and write and the game's read", () => {
    expect(routes.map((r) => `${r.method} ${r.base} ${r.path}`)).toEqual([
      "GET api /bm/serverfund",
      "GET admin /server-fund",
      "POST admin /server-fund",
    ]);
  });

  test("the dashboard's go through the owner-only check; the game's needs a sign-in", () => {
    for (const route of routes.filter((r) => r.base === "admin")) expect(route.rest).toContain("apiVersion, adminOnly,");
    for (const route of routes.filter((r) => r.base === "api")) expect(route.rest).toContain("apiVersion, ...deps.signedIn,");
  });
});
