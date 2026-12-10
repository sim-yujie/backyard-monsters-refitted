import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { parseRaidView } from "@/api/raid";
import {
  FROSTMAW_LORE,
  championSilhouetteArt,
  frostmawPicture,
  hidesFrostmaw,
  isMystery,
  raidTribeTitle,
  showsReveal,
  silhouetteArt,
} from "./frostRaid";
import { beyondFront, easeInOutCubic, frostSnowOn, onFrostSnowChange, setFrostSnow } from "./frostSnow";
import { raidSheetAsks } from "./raidSheets";

/** Frostmaw's frost raids (beta 10, owner 29 Nov 2026): words, pictures, the wire and the snow. */

const onDisk = (src: string, root: "web" | "server"): boolean => {
  const path =
    root === "web"
      ? `../../../public${src.replace(/^.*?\/tribes\//, "/tribes/")}`
      : `../../../../server/public${src.replace(/^.*?\/assets\//, "/assets/")}`;
  return existsSync(fileURLToPath(new URL(path, import.meta.url)));
};

describe("a frost raid's names", () => {
  it("is '??? Tribe' while a mystery, 'Frostmaw Tribe' once met, and a tribe's own otherwise", () => {
    expect(raidTribeTitle({ tribe: "Frost", frost: true, mystery: true })).toBe("??? Tribe");
    expect(raidTribeTitle({ tribe: "Frost", frost: true })).toBe("Frostmaw Tribe");
    expect(raidTribeTitle({ tribe: "Kozu" })).toBe("Kozu Tribe");
    expect(isMystery({ tribe: "Kozu", mystery: true })).toBe(false);
  });

  it("reveals Frostmaw only for a landed frost raid the server marked", () => {
    expect(showsReveal({ tribe: "Frost", reveal: true })).toBe(true);
    expect(showsReveal({ tribe: "Frost" })).toBe(false);
    expect(showsReveal({ tribe: "Kozu", reveal: true })).toBe(false);
  });

  it("a result hides Frostmaw after the chain's steps 3 and 4 only (owner, 10 Dec 2026)", () => {
    expect(hidesFrostmaw({ tribe: "Frost", chainStep: 3 })).toBe(true);
    expect(hidesFrostmaw({ tribe: "Frost", chainStep: 4 })).toBe(true);
    expect(hidesFrostmaw({ tribe: "Frost", chainStep: 5, reveal: true })).toBe(false);
    expect(hidesFrostmaw({ tribe: "Frost", chainStep: 5 })).toBe(false);
    expect(hidesFrostmaw({ tribe: "Frost", reveal: true })).toBe(false);
    expect(hidesFrostmaw({ tribe: "Frost" })).toBe(false);
    expect(hidesFrostmaw({ tribe: "Kozu", chainStep: 3 })).toBe(false);
  });

  it("tells the owner's pick of the lore lines, short enough for a phone", () => {
    expect(FROSTMAW_LORE).toBe("Old as the first snowfall, he sends his frozen tribe to any yard that burns too warm.");
    expect(FROSTMAW_LORE.length).toBeLessThanOrEqual(90);
  });
});

describe("a frost raid's pictures", () => {
  it("cuts every raid monster's silhouette from a transparent picture on disk, and Krampus's", () => {
    for (const id of ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9", "C10", "C11", "C12", "C14", "C15", "C16"]) {
      expect(onDisk(silhouetteArt(id), "server"), id).toBe(true);
    }
    expect(silhouetteArt("C6")).toContain("C6-150.png");
    expect(silhouetteArt("C16")).toContain("C16-small.png");
    expect(onDisk(championSilhouetteArt(6, 6), "server")).toBe(true);
  });

  it("has the Frost Shaman's reveal painting in both looks", () => {
    expect(onDisk(frostmawPicture(false), "web")).toBe(true);
    expect(onDisk(frostmawPicture(true), "web")).toBe(true);
  });
});

describe("a frost raid on the wire (parseRaidView)", () => {
  const raw = { id: "r1", phase: "warning", tribe: "Frost", monsters: { C6: 3 }, attackAt: 9, warned: 0 };

  it("keeps frost, mystery and Krampus (champion type 6)", () => {
    expect(parseRaidView({ ...raw, frost: true, mystery: true, champion: { t: 6, l: 6 } })).toMatchObject({
      frost: true,
      mystery: true,
      champion: { t: 6, l: 6 },
    });
    const open = parseRaidView({ ...raw, frost: true });
    expect(open?.frost).toBe(true);
    expect(open?.mystery).toBeUndefined();
    // A mystery without frost is nothing.
    expect(parseRaidView({ ...raw, mystery: true })?.mystery).toBeUndefined();
    expect(parseRaidView({ ...raw, champion: { t: 7, l: 6 } })?.champion).toBeUndefined();
  });
});

describe("a frost raid's monster sheets", () => {
  it("warms the frost look of every monster that has one, the rest as themselves", () => {
    const urls = raidSheetAsks({ C6: 3, C12: 2 }, { t: 6, l: 6 }, "frost").map((ask) => ask.url);
    expect(urls.some((url) => url.includes("/frost/") && /ichi/i.test(url))).toBe(true);
    expect(urls.some((url) => url.includes("/frost/") && /dave|C12/i.test(url))).toBe(false);
    const plain = raidSheetAsks({ C6: 3 }).map((ask) => ask.url);
    expect(plain.some((url) => url.includes("/frost/"))).toBe(false);
  });
});

describe("the snowfield's state and the sweep's front", () => {
  it("tells its listeners of a change, once", () => {
    const heard = vi.fn();
    const stop = onFrostSnowChange(heard);
    setFrostSnow(true);
    setFrostSnow(true);
    expect(frostSnowOn()).toBe(true);
    setFrostSnow(false);
    stop();
    setFrostSnow(true);
    setFrostSnow(false);
    expect(heard.mock.calls).toEqual([[true], [false]]);
  });

  it("masks the part of the screen the front has not crossed", () => {
    // Before the front: all four corners; past it: nothing.
    expect(beyondFront(0, 0, 100, 100, -1)).toHaveLength(8);
    expect(beyondFront(0, 0, 100, 100, 201)).toEqual([]);
    // Halfway: the bottom right half; a quarter of the way, seven eighths.
    const area = (flat: number[]): number => {
      let twice = 0;
      for (let i = 0; i < flat.length; i += 2) {
        const j = (i + 2) % flat.length;
        twice += flat[i]! * flat[j + 1]! - flat[j]! * flat[i + 1]!;
      }
      return Math.abs(twice) / 2;
    };
    expect(area(beyondFront(0, 0, 100, 100, 100))).toBeCloseTo(5_000);
    expect(area(beyondFront(0, 0, 100, 100, 50))).toBeCloseTo(8_750);
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBe(0.5);
    expect(easeInOutCubic(1)).toBe(1);
  });
});
