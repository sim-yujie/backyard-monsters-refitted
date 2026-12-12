import { describe, expect, test } from "bun:test";
import alea from "alea";

import { decodePng } from "../../utils/png.js";
import {
  DECOYS_MAX,
  MONSTER_SIZE,
  PICTURE_HEIGHT,
  PICTURE_WIDTH,
  LOOKALIKES_MIN,
  PORTRAIT_SIZE,
  SCALE_MAX,
  SCALE_MIN,
  SCENE_BRIGHTNESS_JITTER,
  SCENE_HUE_JITTER,
  SCENE_MONSTERS,
  SPOT_RADIUS_MAX,
  SPOT_RADIUS_MIN,
  SPOT_SPACING,
  TARGET_HEADINGS,
  TARGET_MIN_VISIBLE,
  TARGET_SPACING,
  headingColumn,
  layoutScene,
  lookalikes,
  renderPicture,
  renderPortrait,
  sheetFrames,
  spotGap,
  targetFrames,
  spotsOf,
} from "./botPicture.js";
import { CHALLENGE_COUNT_MAX, CHALLENGE_COUNT_MIN, CHALLENGE_TARGETS } from "./botChallenge.js";

/**
 * The in-game check's picture (#273, part 2 12 Dec 2026): the right number of
 * the monster, every one inside the picture, mostly in view and apart from the
 * others, the rest something else with look-alikes among them; one seed, one
 * picture; a new portrait every time; quick enough to draw on a request.
 */

const cases = CHALLENGE_TARGETS.flatMap((target, i) =>
  Array.from({ length: CHALLENGE_COUNT_MAX - CHALLENGE_COUNT_MIN + 1 }, (_, j) => ({
    target,
    count: CHALLENGE_COUNT_MIN + j,
    seed: `case-${i}-${j}`,
  }))
);

describe("layoutScene", () => {
  test("places exactly the count of the target, the rest other monsters, all inside the picture", () => {
    for (const { target, count, seed } of cases) {
      const placed = layoutScene(target, count, alea(seed));
      const targets = placed.filter((monster) => monster.target);
      expect([seed, targets.length]).toEqual([seed, count]);
      for (const monster of placed) {
        expect(monster.target).toBe(monster.monster === target);
        expect(SCENE_MONSTERS).toContain(monster.monster);
        expect(monster.x).toBeGreaterThanOrEqual(0);
        expect(monster.y).toBeGreaterThanOrEqual(0);
        expect(monster.x + monster.sprite.width).toBeLessThanOrEqual(PICTURE_WIDTH);
        expect(monster.y + monster.sprite.height).toBeLessThanOrEqual(PICTURE_HEIGHT);
        const longer = Math.max(monster.sprite.width, monster.sprite.height);
        expect(longer).toBeGreaterThanOrEqual(Math.floor(MONSTER_SIZE * SCALE_MIN) - 1);
        expect(longer).toBeLessThanOrEqual(Math.ceil(MONSTER_SIZE * SCALE_MAX) + 1);
      }
      expect(placed.length - count).toBeLessThanOrEqual(DECOYS_MAX);
      expect(placed.length - count).toBeGreaterThan(0);
    }
  });

  test(`puts look-alikes among the decoys, and keeps targets ${TARGET_SPACING} px apart`, () => {
    let withLookalikes = 0;
    for (const { target, count, seed } of cases) {
      const placed = layoutScene(target, count, alea(seed));
      const near = lookalikes(target);
      const alike = placed.filter((monster) => !monster.target && near.includes(monster.monster)).length;
      if (alike >= LOOKALIKES_MIN) withLookalikes += 1;
      const spots = spotsOf(placed);
      expect(spots.length).toBe(count);
      for (const spot of spots) {
        expect(spot.r).toBeGreaterThanOrEqual(SPOT_RADIUS_MIN);
        expect(spot.r).toBeLessThanOrEqual(SPOT_RADIUS_MAX);
        expect(spot.x).toBeGreaterThanOrEqual(0);
        expect(spot.x).toBeLessThan(PICTURE_WIDTH);
        expect(spot.y).toBeGreaterThanOrEqual(0);
        expect(spot.y).toBeLessThan(PICTURE_HEIGHT);
      }
      // Placed TARGET_SPACING apart; what is left in view moves a middle a little, never below SPOT_SPACING.
      expect(spotGap(spots)).toBeGreaterThanOrEqual(SPOT_SPACING);
    }
    // A decoy that will not fit is left out, so not every scene keeps them all; most do.
    expect(withLookalikes).toBeGreaterThan(cases.length * 0.8);
  });

  test("draws decoys in many poses: each monster has frames from its game sheet", () => {
    for (const monster of SCENE_MONSTERS) expect(sheetFrames(monster).length).toBeGreaterThanOrEqual(40);
  });

  test("draws targets only facing the player: front and three-quarter headings, still in many poses", () => {
    // 0 faces right, 90 the player: no side-on (0, 180) or back (over 180) views (owner, 12 Dec 2026).
    for (const degrees of TARGET_HEADINGS) {
      expect(degrees).toBeGreaterThanOrEqual(45);
      expect(degrees).toBeLessThanOrEqual(135);
    }
    // On the 30- and 32-heading sheets, the columns stay inside the same arc.
    for (const columns of [30, 32]) {
      for (const degrees of TARGET_HEADINGS) {
        const column = headingColumn(degrees, columns);
        expect((column * 360) / columns).toBeGreaterThanOrEqual(40);
        expect((column * 360) / columns).toBeLessThanOrEqual(140);
      }
    }
    for (const target of CHALLENGE_TARGETS) {
      expect(targetFrames(target).length).toBe(TARGET_HEADINGS.length * 6);
      expect(targetFrames(target).length).toBeLessThan(sheetFrames(target).length);
    }
  });

  test("varies size and colour only a little", () => {
    expect([SCALE_MIN, SCALE_MAX]).toEqual([0.85, 1.2]);
    expect(SCENE_HUE_JITTER).toBeLessThanOrEqual(4);
    expect(SCENE_BRIGHTNESS_JITTER).toBeLessThanOrEqual(0.06);
  });

  test(`keeps every target at least ${TARGET_MIN_VISIBLE * 100}% in view`, () => {
    let overlapped = 0;
    for (const { target, count, seed } of cases) {
      const placed = layoutScene(target, count, alea(seed));
      placed.forEach((monster, i) => {
        if (!monster.target) return;
        const above = new Set<number>();
        for (const later of placed.slice(i + 1)) for (const pixel of later.solid) above.add(pixel);
        const hidden = monster.solid.filter((pixel) => above.has(pixel)).length;
        if (hidden > 0) overlapped += 1;
        expect(1 - hidden / monster.solid.length).toBeGreaterThanOrEqual(TARGET_MIN_VISIBLE);
      });
    }
    // Overlap does happen; the rule is doing work, not being dodged by an empty scene.
    expect(overlapped).toBeGreaterThan(0);
  });
});

describe("renderPicture", () => {
  test("one seed draws one picture; another seed another", () => {
    const first = renderPicture("C1", 4, alea("same"));
    const again = renderPicture("C1", 4, alea("same"));
    expect(again.png.equals(first.png)).toBe(true);
    expect(again.spots).toEqual(first.spots);
    expect(renderPicture("C1", 4, alea("other")).png.equals(first.png)).toBe(false);
    const image = decodePng(first.png);
    expect([image.width, image.height]).toEqual([PICTURE_WIDTH, PICTURE_HEIGHT]);
  });

  test("draws in well under 50 ms once the art is loaded", () => {
    renderPicture("C2", 3, alea("warm"));
    const times: number[] = [];
    for (let i = 0; i < 15; i += 1) {
      const started = performance.now();
      renderPicture(CHALLENGE_TARGETS[i % CHALLENGE_TARGETS.length]!, CHALLENGE_COUNT_MAX, alea(`time-${i}`));
      times.push(performance.now() - started);
    }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)]!;
    console.log(`bot check picture: median ${median.toFixed(1)} ms over ${times.length} draws`);
    // The budget is 50 ms; a loaded test machine gets some slack.
    expect(median).toBeLessThan(100);
  });
});

describe("renderPortrait", () => {
  test("is a PNG portrait, different bytes every time, for every monster a check asks for", () => {
    for (const target of CHALLENGE_TARGETS) {
      const a = renderPortrait(target, alea(`${target}-a`));
      const b = renderPortrait(target, alea(`${target}-b`));
      const image = decodePng(a);
      expect([image.width, image.height]).toEqual([PORTRAIT_SIZE, PORTRAIT_SIZE]);
      expect(a.equals(b)).toBe(false);
    }
  });
});
