import { afterEach, describe, expect, it } from "vitest";
import { forgetIdleRun, IdleTour, recallIdleRun, rememberIdleRun, type IdleStop } from "./idleTour";

/** Outposts along one row: hex distance is the column difference. */
const at = (col: number, label = `${col}, 100`): IdleStop => ({ cell: { col, row: 100 }, label });
const here = (col: number) => ({ col, row: 100 });

/** Presses Next `times` times, each from the outpost the last press showed (as the map does). */
const walk = (tour: IdleTour, from: number, times: number): string[] => {
  const seen: string[] = [];
  let middle = here(from);
  for (let i = 0; i < times; i += 1) {
    const step = tour.next(middle);
    if (!step) break;
    seen.push(`${step.stop.cell.col}:${step.position}/${step.total}`);
    middle = step.stop.cell;
  }
  return seen;
};

describe("IdleTour", () => {
  it("has nothing to show with no idle outpost", () => {
    const tour = new IdleTour();
    expect(tour.next(here(0))).toBeNull();
    expect(tour.position).toBe(0);
    expect(tour.total).toBe(0);
  });

  it("goes nearest first from the map's middle, counting 1 of N up", () => {
    const tour = new IdleTour();
    tour.setIdle([at(150), at(90), at(130), at(101), at(60)]);
    expect(tour.position).toBe(0);
    expect(tour.total).toBe(5);
    // From 100: 101 (1 away); from 101: 90 (11) beats 130 (29); from 90: 60 (30) beats 130 (40).
    expect(walk(tour, 100, 5)).toEqual(["101:1/5", "90:2/5", "60:3/5", "130:4/5", "150:5/5"]);
  });

  it("goes the short way round the world, across its edge", () => {
    const tour = new IdleTour();
    tour.setIdle([at(30), at(790), at(400)]);
    // From 5: 790 is 15 away over the edge, 30 is 25; from 790: 30 is 40 on, back over the edge.
    expect(walk(tour, 5, 3)).toEqual(["790:1/3", "30:2/3", "400:3/3"]);
  });

  it("measures from where the player is looking now, after a pan", () => {
    const tour = new IdleTour();
    tour.setIdle([at(10), at(20), at(200), at(210)]);
    expect(tour.next(here(12))!.stop.cell.col).toBe(10);
    // The player pans far away and presses again: the nearest from there.
    expect(tour.next(here(205))!.stop.cell.col).toBe(200);
    expect(tour.position).toBe(2);
  });

  it("breaks a tie by name, so the order never wobbles", () => {
    const tour = new IdleTour();
    tour.setIdle([at(110, "Zed"), at(90, "Alpha")]);
    expect(tour.next(here(100))!.stop.label).toBe("Alpha");
  });

  it("wraps round after the last one, into a new lap that does not start where it stands", () => {
    const tour = new IdleTour();
    tour.setIdle([at(100), at(103), at(110)]);
    expect(walk(tour, 100, 3)).toEqual(["100:1/3", "103:2/3", "110:3/3"]);
    // Standing on 110 (the last): the new lap starts on the nearest other one, 1 of 3 again.
    expect(walk(tour, 110, 4)).toEqual(["103:1/3", "100:2/3", "110:3/3", "103:1/3"]);
  });

  it("keeps showing the only idle outpost, 1 of 1", () => {
    const tour = new IdleTour();
    tour.setIdle([at(120)]);
    expect(walk(tour, 0, 3)).toEqual(["120:1/1", "120:1/1", "120:1/1"]);
  });

  it("drops an outpost whose worker got busy mid-run, shown or not", () => {
    const tour = new IdleTour();
    const all = [at(100), at(102), at(104), at(106)];
    tour.setIdle(all);
    expect(walk(tour, 100, 2)).toEqual(["100:1/4", "102:2/4"]);
    // The worker at 102 (shown) and 104 (not yet) start building.
    tour.setIdle([at(100), at(106)]);
    expect(tour.position).toBe(1);
    expect(tour.total).toBe(2);
    expect(walk(tour, 102, 2)).toEqual(["106:2/2", "100:1/2"]);
  });

  it("adds an outpost whose worker came free mid-run to the ones still to show", () => {
    const tour = new IdleTour();
    tour.setIdle([at(100), at(110)]);
    expect(walk(tour, 100, 1)).toEqual(["100:1/2"]);
    tour.setIdle([at(100), at(110), at(101)]);
    expect(walk(tour, 100, 3)).toEqual(["101:2/3", "110:3/3", "101:1/3"]);
  });

  it("counts an outpost jumped to by its own button, and goes on from it", () => {
    const tour = new IdleTour();
    tour.setIdle([at(100), at(105), at(150)]);
    tour.markShown({ col: 150, row: 100 });
    expect(tour.position).toBe(1);
    expect(walk(tour, 150, 3)).toEqual(["105:2/3", "100:3/3", "105:1/3"]);
    // An outpost that is not idle is not counted.
    tour.markShown({ col: 7, row: 7 });
    expect(tour.position).toBe(1);
  });

  it("starts again from the first press after a reset", () => {
    const tour = new IdleTour();
    tour.setIdle([at(100), at(110)]);
    walk(tour, 100, 1);
    tour.reset();
    expect(tour.position).toBe(0);
    expect(tour.next(here(100))).toMatchObject({ position: 1, total: 2, stop: { label: "100, 100" } });
  });

  it("picks a run up on the next visit where it was left (owner, 9 Dec: kept until turned off)", () => {
    const first = new IdleTour();
    first.setIdle([at(100), at(110), at(120), at(130)]);
    expect(walk(first, 100, 3)).toEqual(["100:1/4", "110:2/4", "120:3/4"]);
    const run = first.snapshot();

    // A new map: the outposts are known first, then the run is taken up.
    const second = new IdleTour();
    second.setIdle([at(100), at(110), at(120), at(130)]);
    second.restore(run);
    expect(second.position).toBe(3);
    expect(walk(second, 120, 2)).toEqual(["130:4/4", "120:1/4"]);
  });

  it("drops an outpost from a kept run whose worker got busy meanwhile", () => {
    const first = new IdleTour();
    first.setIdle([at(100), at(110), at(120)]);
    walk(first, 100, 2);
    const second = new IdleTour();
    second.setIdle([at(110), at(120)]);
    second.restore(first.snapshot());
    expect(second.position).toBe(1);
    expect(walk(second, 110, 1)).toEqual(["120:2/2"]);
  });
});

describe("the kept Next idle run", () => {
  afterEach(() => forgetIdleRun());

  it("is kept for the page and for one account only", () => {
    expect(recallIdleRun("1001")).toBeNull();
    const kept = { yard: "1001", run: { shown: ["100,100"], last: "100,100" }, stop: null };
    rememberIdleRun(kept);
    expect(recallIdleRun("1001")).toBe(kept);
    expect(recallIdleRun("2002")).toBeNull();
  });
});
