import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";

import { ACHIEVEMENTS } from "./achievements.js";
import { ALL_BANNERS, BANNER_ID_MAX, BANNERS, bannerById } from "./banners.js";
import { FAME_BANNER } from "./fame.js";
import { titleById } from "./titles.js";
import { winnerTitleById } from "./winnerTitles.js";

const page = readFileSync(new URL("../../../web/src/game/banners.ts", import.meta.url), "utf8");
/** The page's own file names, for the banners whose picture is not named by their id (a repainted one). */
const files = new Map([...page.matchAll(/\{ id: "([^"]+)",[^}]*, file: "([^"]+)"[^}]*\}/g)].map(([, id, file]) => [id, file]));

const painting = (id: string): string => new URL(`../../../web/public/ui/cards/banners/${files.get(id) ?? id}.webp`, import.meta.url).pathname;

describe("banners and their paintings", () => {
  test("a banner waits for its painting exactly while there is none", () => {
    for (const banner of ALL_BANNERS) {
      // Painting added? Take `artPending` off the banner. No painting yet? Leave it on.
      expect({ id: banner.id, painted: !banner.artPending }).toEqual({ id: banner.id, painted: existsSync(painting(banner.id)) });
    }
  });

  test("the page's list has the same banners, names and words, in the same order", () => {
    const rows = [...page.matchAll(/\{ id: "([^"]+)", name: "([^"]+)", how: "([^"]+)", focus: "\d+% \d+%"(, winner: true)?(?:, file: "[^"]+")? \}/g)];
    expect(rows.map(([, id, name, how, winner]) => ({ id, name, how, winner: winner !== undefined }))).toEqual(
      ALL_BANNERS.map(({ id, name, how, obtain }) => ({ id, name, how, winner: obtain.kind === "winner" })),
    );
  });

  test("the fame banner is in the game", () => {
    expect(bannerById(FAME_BANNER)?.obtain).toEqual({ kind: "granted", source: "reward" });
  });
});

describe("how banners are obtained", () => {
  test("ids are unique and fit their column", () => {
    expect(new Set(ALL_BANNERS.map((banner) => banner.id)).size).toBe(ALL_BANNERS.length);
    for (const banner of ALL_BANNERS) expect(banner.id.length).toBeLessThanOrEqual(BANNER_ID_MAX);
  });

  test("each title, winner title and achievement a banner goes with exists", () => {
    for (const { id, obtain } of ALL_BANNERS) {
      const known =
        obtain.kind === "title"
          ? titleById(obtain.title) !== undefined
          : obtain.kind === "winner"
            ? winnerTitleById(obtain.title) !== undefined
            : obtain.kind === "achievement"
              ? ACHIEVEMENTS.some((one) => one.id === obtain.id)
              : true;
      expect({ id, known }).toEqual({ id, known: true });
    }
  });

  test("only Dominion waits for its rule, and stays out of the game", () => {
    expect(ALL_BANNERS.filter((banner) => banner.rulePending).map((banner) => banner.id)).toEqual(["dominion"]);
    expect(bannerById("dominion")).toBeUndefined();
    expect(BANNERS.length).toBe(ALL_BANNERS.length - 1);
  });
});
