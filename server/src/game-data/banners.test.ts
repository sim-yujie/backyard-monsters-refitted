import { existsSync } from "node:fs";
import { describe, expect, test } from "bun:test";

import { ALL_BANNERS, BANNERS, bannerById } from "./banners.js";
import { FAME_BANNER } from "./fame.js";

const painting = (id: string): string => new URL(`../../../web/public/ui/cards/banners/${id}.webp`, import.meta.url).pathname;

describe("banners and their paintings", () => {
  test("a banner is in the game exactly when its painting is", () => {
    for (const banner of ALL_BANNERS) {
      // Painting added? Take `artPending` off the banner. No painting yet? Leave it on.
      expect({ id: banner.id, shown: !banner.artPending }).toEqual({ id: banner.id, shown: existsSync(painting(banner.id)) });
    }
  });

  test("the fame banner is known, and hidden while it waits for its painting", () => {
    const fame = ALL_BANNERS.find((banner) => banner.id === FAME_BANNER);
    expect(fame?.obtain).toEqual({ kind: "granted", source: "reward" });
    expect(BANNERS.includes(fame!)).toBe(!fame!.artPending);
    expect(bannerById(FAME_BANNER) === undefined).toBe(fame!.artPending === true);
  });
});
