import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CHRISTMAS_GIFT_FOLDER, CHRISTMAS_GIFT_LEVELS, CHRISTMAS_GIFT_MODERN_ART } from "./christmasGiftArt";

const FOLDER = fileURLToPath(new URL(`../../../../server/public/assets/${CHRISTMAS_GIFT_FOLDER}`, import.meta.url));

describe("the Christmas present's art (beta 13)", () => {
  const [, closed, , open, closedShadow, , openShadow] = CHRISTMAS_GIFT_LEVELS[0]!;
  const modern = CHRISTMAS_GIFT_MODERN_ART[0]!;

  it("has every picture of both looks on disk, with the Modern ones' smaller copies", () => {
    const modernTops = [modern.top[0], modern.destroyed!.top[0]];
    for (const file of [
      ...[closed, open, closedShadow, openShadow].map((image) => image![0]),
      modern.shadow![0], modern.destroyed!.shadow![0],
      ...modernTops,
      ...modernTops.flatMap((top) => [top.replace("@2x", "@1.5x"), top.replace("@2x", "@1x")]),
    ]) {
      expect(existsSync(FOLDER + file), file).toBe(true);
    }
  });

  it("stands on the same line closed and open, 82 below the origin", () => {
    for (const image of [closed, open]) {
      const height = readFileSync(FOLDER + image![0]).readUInt32BE(20) / 2;
      expect(Math.abs(image![2] + height - 84), image![0]).toBeLessThanOrEqual(2);
    }
  });
});
