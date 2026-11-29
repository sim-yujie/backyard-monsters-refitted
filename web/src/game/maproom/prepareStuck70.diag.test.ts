import { DOMAdapter } from "pixi.js";
import { describe, expect, it } from "vitest";
import { borderProgram } from "./painted/BorderLayer";
import { cloudProgram } from "./painted/CloudLayer";
import { groundProgram, PaintedGround } from "./painted/PaintedGround";
import { fullLookPrograms } from "./painted/paintedLook";
import type { ProgramSource } from "./painted/shaderWarmup";
import { ProgramWarmer, warmPrograms } from "./painted/shaderWarmup";
import { PrepareTracker, prepareShows, STALL_MS, StallGuard } from "./prepareProgress";
import { PLACEMENT_GRIDS, placementProgram } from "./painted/PlacementLayer";

/**
 * Diagnosis tests for the follow-up to bug report 72 (29 Nov 2026): "Preparing map" stuck at 70% on
 * an Android tablet at Quality Low, after 9.2's stall guard. They pin down TODAY's behaviour (they
 * pass on v2.0.0-beta.9.2); a fix that changes it should change them on purpose.
 */

// GlProgram reads the GPU's float precision from a test canvas; these tests run without a DOM.
DOMAdapter.set({ ...DOMAdapter.get(), createCanvas: () => ({ getContext: () => null }) as unknown as HTMLCanvasElement });

/** A warmer as the bar sees it: which programs are ready, and when each began compiling. */
const fakeWarmer = ({ serial = false } = {}) => {
  const ready = new Set<ProgramSource>();
  const failed = new Set<ProgramSource>();
  const began = new Map<ProgramSource, number>();
  return {
    ready: (source: ProgramSource) => ready.has(source),
    failed: (source: ProgramSource) => failed.has(source),
    startedAt: (source: ProgramSource) => began.get(source) ?? null,
    compiling: (source: ProgramSource) => began.has(source) && !ready.has(source),
    serial,
    start(source: ProgramSource, at: number) {
      began.set(source, at);
    },
    finish(source: ProgramSource) {
      began.delete(source);
      ready.add(source);
    },
    /** Compiled and failed (a lost context: no program could even be made). */
    fail(source: ProgramSource) {
      began.delete(source);
      failed.add(source);
    },
    /** A lost-and-restored context: Pixi's program table is emptied, so nothing reads as ready. */
    forgetAll() {
      ready.clear();
    },
  };
};

/** The map's first open at Low with background compile (Chrome, Edge): what `preparePrograms` starts. */
const lowOpen = () => {
  const warmer = fakeWarmer();
  const tracker = new PrepareTracker(warmer);
  tracker.update(fullLookPrograms(warmer as unknown as ProgramWarmer, "low"));
  // `preparePrograms` asks for the Low ground, the borders and the fog at once (paintedLook.ts:54-62);
  // the sprite placements start only in `warmRest`, after the look is built (MapRenderer.ts:1030).
  for (const source of [groundProgram("low"), borderProgram(), cloudProgram()]) warmer.start(source, 0);
  // The small two finish in well under a second.
  warmer.finish(borderProgram());
  warmer.finish(cloudProgram());
  return { warmer, tracker };
};

describe("what 70% means at Quality Low (background compile)", () => {
  it("the bar counts the four sprite placement programs, which never start while the card shows", () => {
    const { tracker } = lowOpen();
    expect(PaintedGround.placementPrograms()).toHaveLength(4);
    // 400 ms each of 6,400: a quarter of the bar that cannot fill before the card ends.
    expect(tracker.waiting()).toEqual(["place-0", "place-1", "place-2", "place-3", "ground-low (compiling)"]);
  });

  it("70% is the Low ground compiling for about 9 s; the bar can never pass 71% before it is done", () => {
    const { tracker } = lowOpen();
    const at = (seconds: number) => tracker.percent(seconds * 1000);
    expect(at(4)).toBe(58); // where the tablet's ordinary ~4 s compile ends (bug report 72: Low opened in ~4 s)
    expect(at(9)).toBe(69);
    expect(at(9.3)).toBe(70);
    expect(at(11.3)).toBe(71);
    expect(at(60)).toBe(71);
    expect(at(600)).toBe(71);
  });

  it("the stall guard ends a slow Low compile only ~41 s after it began (71% at ~11 s, then 30 s still)", () => {
    const { tracker } = lowOpen();
    const guard = new StallGuard();
    let endedAt: number | null = null;
    for (let ms = 0; ms <= 120_000 && endedAt === null; ms += 1000) {
      if (guard.check({ show: true, percent: tracker.percent(ms) }, ms)) endedAt = ms;
    }
    expect(endedAt).toBe(12_000 + STALL_MS);
  });

  it("its report names the placements, not the Low ground it really waits for", () => {
    const { tracker } = lowOpen();
    const waiting = tracker.waiting();
    // MapRenderer.reportPrepareStall keeps the first two: "waits place-0, place-1 +3".
    expect(waiting.slice(0, 2)).toEqual(["place-0", "place-1"]);
  });
});

describe("a WebGL context lost and restored at once, mid-compile", () => {
  it("freezes the card at the exact percent it showed (it never goes back), then the guard ends it 30 s later", () => {
    const { warmer, tracker } = lowOpen();
    expect(tracker.percent(9_300)).toBe(70);
    // Restored before the warmer's next 100 ms poll: Pixi's programs are gone (borders and fog no
    // longer ready), the Low ground still reads as compiling.
    warmer.forgetAll();
    const guard = new StallGuard();
    const shown: number[] = [];
    let endedAt: number | null = null;
    for (let ms = 9_300; ms <= 60_000 && endedAt === null; ms += 1000) {
      const percent = tracker.percent(ms);
      shown.push(percent);
      if (guard.check({ show: true, percent }, ms)) endedAt = ms;
    }
    expect(new Set(shown)).toEqual(new Set([70]));
    expect(endedAt).toBe(9_300 + STALL_MS);
  });

  it("leaves the warmer's compile waiting for ever: a program of the lost context never reads as done", async () => {
    // A context restored between two polls: isContextLost() is false again, and asking about a
    // program made before the loss gives null (WebGL: INVALID_OPERATION, null), never true.
    const gl = {
      VERTEX_SHADER: 1,
      FRAGMENT_SHADER: 2,
      LINK_STATUS: 4,
      createShader: () => ({}),
      shaderSource: () => undefined,
      compileShader: () => undefined,
      createProgram: () => ({}),
      attachShader: () => undefined,
      detachShader: () => undefined,
      linkProgram: () => undefined,
      deleteShader: () => undefined,
      deleteProgram: () => undefined,
      isContextLost: () => false,
      getProgramParameter: () => null,
      getExtension: (name: string) => (name === "KHR_parallel_shader_compile" ? { COMPLETION_STATUS_KHR: 0x91b1 } : null),
    } as unknown as WebGL2RenderingContext;
    let polls = 0;
    const wait = () => {
      polls += 1;
      return polls < 3_000 ? Promise.resolve() : new Promise<void>(() => undefined);
    };
    let settled = false;
    void warmPrograms(gl, [{ vertex: "v", fragment: "f" }], wait).then(() => (settled = true));
    for (let i = 0; i < 3_100; i += 1) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(polls).toBe(3_000); // 300 s of polling at 100 ms
    expect(settled).toBe(false);
  });

  it("the warmer then reports that program as compiling for the rest of the page (later opens wait on it)", async () => {
    const gl = {
      VERTEX_SHADER: 1,
      FRAGMENT_SHADER: 2,
      LINK_STATUS: 4,
      createShader: () => ({}),
      shaderSource: () => undefined,
      compileShader: () => undefined,
      createProgram: () => ({}),
      attachShader: () => undefined,
      detachShader: () => undefined,
      linkProgram: () => undefined,
      deleteShader: () => undefined,
      deleteProgram: () => undefined,
      isContextLost: () => false,
      getProgramParameter: () => null,
      getExtension: (name: string) => (name === "KHR_parallel_shader_compile" ? { COMPLETION_STATUS_KHR: 0x91b1 } : null),
    } as unknown as WebGL2RenderingContext;
    let polls = 0;
    const wait = () => {
      polls += 1;
      return polls < 1_000 ? Promise.resolve() : new Promise<void>(() => undefined);
    };
    const warmer = new ProgramWarmer(gl, wait);
    const source = { vertex: "v2", fragment: "f2" };
    const first = warmer.warm(source);
    for (let i = 0; i < 1_100; i += 1) await Promise.resolve();
    expect(polls).toBe(1_000);
    expect(warmer.compiling(source)).toBe(true);
    expect(warmer.ready(source)).toBe(false);
    // A later open asks again and gets the same never-ending answer, not a new compile.
    expect(warmer.warm(source)).toBe(first);
  });
});

/* ── Round 2: the live stuck opens were Chrome, Quality Medium (default), one compile at a time ── */

/** A first open at Medium where programs compile one at a time: up to the art wait (`warmRest`'s hold). */
const mediumSerialOpen = () => {
  const warmer = fakeWarmer({ serial: true });
  const tracker = new PrepareTracker(warmer);
  tracker.update(fullLookPrograms(warmer as unknown as ProgramWarmer, "medium"));
  // `preparePrograms`: the Low ground, the borders, the fog, one after another; then the look is built.
  for (const source of [groundProgram("low"), borderProgram(), cloudProgram()]) warmer.finish(source);
  return { warmer, tracker };
};
const placements = () => PLACEMENT_GRIDS.map(placementProgram);

describe("what 70% means at Medium, one compile at a time (the live case)", () => {
  it("the bar lists the Low ground, the small ones, the four placements and the Medium ground", () => {
    const warmer = fakeWarmer({ serial: true });
    const keys = fullLookPrograms(warmer as unknown as ProgramWarmer, "medium").map(({ key }) => key);
    expect(keys).toEqual(["ground-low", "borders", "clouds", "place-0", "place-1", "place-2", "place-3", "ground-medium"]);
  });

  it("33% while the art loads; 44% with the placements done; 70% is the Medium ground about 3.5 s into its compile", () => {
    const { warmer, tracker } = mediumSerialOpen();
    expect(tracker.percent(0)).toBe(33); // waiting for the art (warmRest's hold): nothing compiling
    for (const source of placements()) warmer.finish(source);
    expect(tracker.percent(0)).toBe(44);
    warmer.start(groundProgram("medium"), 0);
    expect(tracker.percent(3_400)).toBe(69);
    expect(tracker.percent(3_600)).toBe(70);
    expect(tracker.percent(60_000)).toBe(97); // its ceiling
  });

  it("a context lost during the art wait: the rest fail at once, the bar reads 100% and the card stays, listing nothing", () => {
    const { warmer, tracker } = mediumSerialOpen();
    expect(tracker.percent(0)).toBe(33);
    for (const source of [...placements(), groundProgram("medium")]) warmer.fail(source);
    expect(tracker.percent(100)).toBe(100);
    // The card ends only when the ground draws Medium (it never will) or the FIRST programs failed.
    expect(prepareShows({ classic: false, paintedWanted: true, failed: false, fullLook: false, hadWork: true })).toBe(true);
    // The report's "waits" list leaves failed programs out: "100% stood still, waits (nothing)".
    expect(tracker.waiting()).toEqual([]);
    const guard = new StallGuard();
    let endedAt: number | null = null;
    for (let ms = 100; ms <= 60_000 && endedAt === null; ms += 1000) {
      if (guard.check({ show: true, percent: tracker.percent(ms) }, ms)) endedAt = ms;
    }
    expect(endedAt).toBe(100 + STALL_MS);
  });

  it("~100 ms in the open's record: a compile on a lost context gives up after the first 100 ms wait, as failed", async () => {
    const gl = {
      VERTEX_SHADER: 1,
      FRAGMENT_SHADER: 2,
      LINK_STATUS: 4,
      createProgram: () => null, // WebGL on a lost context
      isContextLost: () => true,
      getExtension: () => null, // one compile at a time, and no fences on a lost context
    } as unknown as WebGL2RenderingContext;
    let waits = 0;
    const result = await warmPrograms(gl, [{ vertex: "v", fragment: "f" }], () => {
      waits += 1;
      return Promise.resolve();
    });
    expect(result).toEqual([false]);
    expect(waits).toBe(1);
  });
});
