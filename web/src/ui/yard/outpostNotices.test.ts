import { describe, expect, it } from "vitest";

import type { CompletedJob } from "@/api/types";
import { groupCompletedJobs, jobLineText } from "./JobNotices";

/** One "While you were away" for the main yard and the outposts (yard clock, step 6). */
describe("jobs finished on outposts", () => {
  const completed = [
    { kind: "upgrade", id: 5, t: 20, at: 1, detail: { level: 5 } },
    { kind: "upgrade", id: "5", t: 20, at: 2, detail: { level: 3, outpost: [243, 206] } },
  ] as unknown as CompletedJob[];

  it("say where, beside the main yard's in the same line", () => {
    expect(jobLineText("away", completed)).toMatch(/^While you were away: 2 upgrades finished: .+ 5, .+ 3 at \(243, 206\)$/);
  });

  it("stay one short line, however much was built on however many outposts", () => {
    const kit = (x: number) => ({ kind: "build", id: "165 buildings", t: null, at: x, detail: { count: 165, outpost: [x, 9] } });
    const blocks = { kind: "build", id: "7", t: 17, at: 1, detail: { level: 5, count: 4, outpost: [1, 9] } };
    const line = jobLineText("away", [blocks, ...[2, 3, 4, 5, 6, 7, 8, 9].map(kit)] as unknown as CompletedJob[]);
    expect(line).toMatch(/^While you were away: 1324 builds finished: 4 x .+ 5 at \(1, 9\), 165 buildings at \(2, 9\), /);
    expect(line).toMatch(/at \(6, 9\), 3 more outposts$/);
    expect(jobLineText("away", [kit(2)] as unknown as CompletedJob[])).toBe("While you were away: 165 builds finished: outpost (2, 9)");
  });

  it("name the monsters hatched there", () => {
    const hatch = { kind: "hatch", id: "C1", t: null, at: 1, detail: { count: 10, outpost: [2, 9] } };
    expect(jobLineText("away", [hatch] as unknown as CompletedJob[])).toMatch(/10 monsters hatched: 10 .+ at \(2, 9\)$/);
  });

  it("select nothing: the building of that number here is another one", () => {
    expect(groupCompletedJobs(completed)[0]!.items.map((item) => item.buildingId)).toEqual([5, null]);
  });
});
