import { describe, expect, it, vi } from "vitest";
import { lastLinkErrors, LINK_ERROR_MAX, ProgramWarmer, resetLinkErrors, warmPrograms } from "./shaderWarmup";

const COMPLETION_STATUS_KHR = 0x91b1;
const LINK_STATUS = 4;

/**
 * A stand-in WebGL2 context: each program finishes compiling after `polls` status checks (with the
 * parallel-compile extension), and links when `links` says so.
 */
const fakeGl = ({ parallel = true, polls = 3, links = [true], lost = false, fences = false, infoLog = "" } = {}) => {
  let made = 0;
  const asked = new Map<object, number>();
  /** Fences: each is signalled after `polls` status checks (Firefox: the GPU process finished the compile). */
  const fenceAsked = new Map<object, number>();
  const fenceGl = {
    SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
    SYNC_STATUS: 0x9114,
    SIGNALED: 0x9119,
    fenceSync: vi.fn(() => ({ fence: true })),
    flush: vi.fn(),
    getSyncParameter: vi.fn((fence: object) => {
      const count = (fenceAsked.get(fence) ?? 0) + 1;
      fenceAsked.set(fence, count);
      return count >= polls ? 0x9119 : 0x9118;
    }),
    deleteSync: vi.fn(),
  };
  const gl = {
    ...(fences ? fenceGl : {}),
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    LINK_STATUS,
    createShader: vi.fn(() => ({})),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    createProgram: vi.fn(() => ({ index: made++ })),
    attachShader: vi.fn(),
    detachShader: vi.fn(),
    linkProgram: vi.fn(),
    isContextLost: vi.fn(() => lost),
    getProgramParameter: vi.fn((program: { index: number }, name: number) => {
      if (name === COMPLETION_STATUS_KHR) {
        const count = (asked.get(program) ?? 0) + 1;
        asked.set(program, count);
        return count >= polls;
      }
      if (name === LINK_STATUS) return links[program.index] ?? true;
      return null;
    }),
    getProgramInfoLog: vi.fn(() => infoLog),
    deleteProgram: vi.fn(),
    deleteShader: vi.fn(),
    useProgram: vi.fn(),
    getExtension: vi.fn((name: string) =>
      parallel && name === "KHR_parallel_shader_compile" ? { COMPLETION_STATUS_KHR } : null,
    ),
  };
  return gl;
};

const source = { vertex: "v", fragment: "f" };

describe("compiling the painted map's shaders ahead (the Map Room freeze)", () => {
  it("waits for the background compile without ever asking the blocking link status early", async () => {
    const gl = fakeGl({ polls: 4 });
    const wait = vi.fn(async () => {
      // While waiting, nothing may have asked for LINK_STATUS: that is the call that freezes the page.
      expect(gl.getProgramParameter.mock.calls.some(([, name]) => name === LINK_STATUS)).toBe(false);
    });
    const result = await warmPrograms(gl as unknown as WebGL2RenderingContext, [source], wait);
    expect(result).toEqual([true]);
    expect(wait).toHaveBeenCalledTimes(3);
    expect(gl.compileShader).toHaveBeenCalledTimes(2);
    expect(gl.linkProgram).toHaveBeenCalledTimes(1);
  });

  it("says which programs failed to link, and frees everything it made", async () => {
    const gl = fakeGl({ links: [true, false, true], polls: 1 });
    const result = await warmPrograms(gl as unknown as WebGL2RenderingContext, [source, source, source], vi.fn(async () => {}));
    expect(result).toEqual([true, false, true]);
    expect(gl.deleteProgram).toHaveBeenCalledTimes(3);
    expect(gl.deleteShader).toHaveBeenCalledTimes(6);
  });

  it("never changes the context's bound program, so Pixi's state tracking stays right", async () => {
    const gl = fakeGl({ polls: 2 });
    await warmPrograms(gl as unknown as WebGL2RenderingContext, [source], vi.fn(async () => {}));
    expect(gl.useProgram).not.toHaveBeenCalled();
  });

  it("without the extension waits one step (the tiles draw first), then checks", async () => {
    const gl = fakeGl({ parallel: false });
    const wait = vi.fn(async () => {});
    expect(await warmPrograms(gl as unknown as WebGL2RenderingContext, [source], wait)).toEqual([true]);
    expect(wait).toHaveBeenCalledTimes(1);
  });

  it("without the extension (Firefox) waits for a fence after the links, never asking the link status early", async () => {
    const gl = fakeGl({ parallel: false, fences: true, polls: 4 });
    const wait = vi.fn(async () => {
      expect(gl.getProgramParameter.mock.calls.some(([, name]) => name === LINK_STATUS)).toBe(false);
    });
    expect(await warmPrograms(gl as unknown as WebGL2RenderingContext, [source, source], wait)).toEqual([true, true]);
    expect(wait).toHaveBeenCalledTimes(4);
    expect(gl.fenceSync).toHaveBeenCalledTimes(1);
    expect(gl.flush).toHaveBeenCalled();
    expect(gl.deleteSync).toHaveBeenCalledTimes(1);
  });

  it("hands each linked program to keep, and deletes only the ones it did not take", async () => {
    const gl = fakeGl({ polls: 1, links: [true, true, false] });
    const kept: number[] = [];
    const keep = (index: number): boolean => {
      kept.push(index);
      return index === 0;
    };
    const result = await warmPrograms(gl as unknown as WebGL2RenderingContext, [source, source, source], vi.fn(async () => {}), keep);
    expect(result).toEqual([true, true, false]);
    // A failed link is never offered.
    expect(kept).toEqual([0, 1]);
    expect(gl.deleteProgram).toHaveBeenCalledTimes(2);
    expect(gl.deleteShader).toHaveBeenCalledTimes(6);
  });

  it("stops waiting when the context is lost, and reports failure", async () => {
    const gl = fakeGl({ polls: 1000, lost: true });
    const wait = vi.fn(async () => {});
    expect(await warmPrograms(gl as unknown as WebGL2RenderingContext, [source], wait)).toEqual([false]);
    expect(wait).not.toHaveBeenCalled();
  });
});

describe("ProgramWarmer: the painted look's programs, each compiled once in the background", () => {
  it("is not ready until the compile has finished and linked", async () => {
    const gl = fakeGl({ polls: 3 });
    const warmer = new ProgramWarmer(gl as unknown as WebGL2RenderingContext, vi.fn(async () => {}));
    expect(warmer.ready(source)).toBe(false);
    const linked = warmer.warm(source);
    expect(warmer.ready(source)).toBe(false);
    expect(await linked).toBe(true);
    expect(warmer.ready(source)).toBe(true);
  });

  it("says a program is compiling between the ask and the answer (the map waits for it, not a fresh Low one)", async () => {
    const gl = fakeGl({ polls: 3 });
    const warmer = new ProgramWarmer(gl as unknown as WebGL2RenderingContext, vi.fn(async () => {}));
    expect(warmer.compiling(source)).toBe(false);
    const linked = warmer.warm(source);
    expect(warmer.compiling(source)).toBe(true);
    await linked;
    expect(warmer.compiling(source)).toBe(false);
    expect(warmer.ready(source)).toBe(true);
  });

  it("compiles the same text once, however often (and from whichever object) it is asked", async () => {
    const gl = fakeGl({ polls: 2 });
    const warmer = new ProgramWarmer(gl as unknown as WebGL2RenderingContext, vi.fn(async () => {}));
    const [a, b] = await Promise.all([warmer.warm(source), warmer.warm({ ...source })]);
    expect([a, b]).toEqual([true, true]);
    expect(await warmer.warm(source)).toBe(true);
    expect(gl.linkProgram).toHaveBeenCalledTimes(1);
    expect(warmer.ready({ vertex: "v", fragment: "f" })).toBe(true);
    expect(warmer.ready({ vertex: "v", fragment: "other" })).toBe(false);
  });

  it("remembers a failed link: never ready, and never compiled again", async () => {
    const gl = fakeGl({ polls: 1, links: [false] });
    const warmer = new ProgramWarmer(gl as unknown as WebGL2RenderingContext, vi.fn(async () => {}));
    expect(await warmer.warm(source)).toBe(false);
    expect(await warmer.warm(source)).toBe(false);
    expect(warmer.ready(source)).toBe(false);
    expect(gl.linkProgram).toHaveBeenCalledTimes(1);
  });

  it("says a program failed only once its link has failed (the progress bar counts it as done)", async () => {
    const gl = fakeGl({ polls: 1, links: [false] });
    const warmer = new ProgramWarmer(gl as unknown as WebGL2RenderingContext, vi.fn(async () => {}));
    expect(warmer.failed(source)).toBe(false);
    await warmer.warm(source);
    expect(warmer.failed(source)).toBe(true);
  });

  it("tells when each program really began compiling: not while it waits its turn, not after it is done", async () => {
    const gl = fakeGl({ parallel: false, fences: true, polls: 1 });
    const gates: (() => void)[] = [];
    const warmer = new ProgramWarmer(gl as unknown as WebGL2RenderingContext, () => new Promise<void>((open) => gates.push(open)));
    const other = { vertex: "v", fragment: "g" };
    const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
    const first = warmer.warm(source);
    const second = warmer.warm(other);
    await flush();
    expect(warmer.startedAt(source)).toEqual(expect.any(Number));
    expect(warmer.startedAt(other)).toBeNull();
    gates.shift()?.();
    await first;
    await flush();
    expect(warmer.startedAt(source)).toBeNull();
    expect(warmer.startedAt(other)).toEqual(expect.any(Number));
    gates.shift()?.();
    await second;
    expect(warmer.startedAt(other)).toBeNull();
    expect(warmer.ready(other)).toBe(true);
  });

  it("warms several together and answers for each", async () => {
    const gl = fakeGl({ polls: 1, links: [true, false] });
    const warmer = new ProgramWarmer(gl as unknown as WebGL2RenderingContext, vi.fn(async () => {}));
    expect(await warmer.warmAll([source, { vertex: "v", fragment: "g" }])).toEqual([true, false]);
  });

  it("hands linked programs to the host, and takes what the host already has as ready without compiling", async () => {
    const gl = fakeGl({ polls: 1 });
    const held = new Set<string>();
    const host = {
      has: (s: { fragment?: string }) => held.has(s.fragment ?? ""),
      adopt: vi.fn((s: { fragment?: string }) => {
        held.add(s.fragment ?? "");
        return true;
      }),
    };
    const warmer = new ProgramWarmer(gl as unknown as WebGL2RenderingContext, vi.fn(async () => {}), host);
    expect(await warmer.warm(source)).toBe(true);
    expect(host.adopt).toHaveBeenCalledTimes(1);
    expect(gl.deleteProgram).not.toHaveBeenCalled();
    expect(warmer.ready(source)).toBe(true);
    const other = { vertex: "v", fragment: "already" };
    held.add("already");
    expect(warmer.ready(other)).toBe(true);
    expect(await warmer.warm(other)).toBe(true);
    expect(gl.linkProgram).toHaveBeenCalledTimes(1);
  });

  it("compiles again what the host lost (its context was lost and restored)", async () => {
    const gl = fakeGl({ polls: 1 });
    const held = new Set<string>();
    const host = {
      has: (s: { fragment?: string }) => held.has(s.fragment ?? ""),
      adopt: (s: { fragment?: string }) => (held.add(s.fragment ?? ""), true),
    };
    const warmer = new ProgramWarmer(gl as unknown as WebGL2RenderingContext, vi.fn(async () => {}), host);
    await warmer.warm(source);
    held.clear();
    expect(warmer.ready(source)).toBe(false);
    expect(await warmer.warm(source)).toBe(true);
    expect(gl.linkProgram).toHaveBeenCalledTimes(2);
  });

  it("without the extension compiles one program at a time, in the order asked", async () => {
    const gl = fakeGl({ parallel: false, fences: true, polls: 2 });
    const warmer = new ProgramWarmer(gl as unknown as WebGL2RenderingContext, vi.fn(async () => {}));
    const second = { vertex: "v", fragment: "second" };
    const linkedBefore: number[] = [];
    gl.linkProgram.mockImplementation(() => {
      linkedBefore.push(gl.getProgramParameter.mock.calls.filter(([, name]) => name === LINK_STATUS).length);
    });
    expect(await warmer.warmAll([source, second])).toEqual([true, true]);
    // The second program was sent only after the first one's status was read.
    expect(linkedBefore).toEqual([0, 1]);
  });
});

/**
 * Patch 9.3 (bug report 72 follow-up): a WebGL context lost and restored between two asks. Its old
 * programs and fences read null for ever (WebGL: another context's object), never "done", and the
 * compile, and the map's "Preparing map" card with it, waited for good.
 */
describe("a context lost and restored at once, mid-compile (patch 9.3)", () => {
  /** A context that is lost and back again after the first ask: old objects read null. */
  const restoredGl = ({ parallel }: { parallel: boolean }) => {
    const gl = fakeGl({ parallel, fences: !parallel, polls: 1_000 });
    const listeners: (() => void)[] = [];
    const canvas = { addEventListener: (type: string, run: () => void) => type === "webglcontextlost" && listeners.push(run) };
    let restored = false;
    const restore = (): void => {
      restored = true;
      for (const run of listeners) run();
    };
    const realStatus = gl.getProgramParameter.getMockImplementation()!;
    gl.getProgramParameter.mockImplementation((program, name) => (restored ? null : realStatus(program, name)));
    if (!parallel) {
      const realSync = (gl as unknown as { getSyncParameter: ReturnType<typeof vi.fn> }).getSyncParameter;
      const signalled = realSync.getMockImplementation()!;
      realSync.mockImplementation((fence: object) => (restored ? null : signalled(fence)));
    }
    return { gl: Object.assign(gl, { canvas }), restore };
  };

  for (const parallel of [true, false]) {
    const how = parallel ? "in the background (Chrome, Edge)" : "one at a time (Firefox, the live tablet)";
    it(`ends the compile as failed instead of waiting for ever, ${how}`, async () => {
      const { gl, restore } = restoredGl({ parallel });
      let waits = 0;
      const wait = async (): Promise<void> => {
        waits += 1;
        if (waits === 2) restore();
        if (waits > 50) throw new Error("still waiting");
      };
      expect(await warmPrograms(gl as unknown as WebGL2RenderingContext, [source], wait)).toEqual([false]);
      expect(waits).toBeLessThan(5);
    });
  }

  it("the warmer counts that program as failed (the card stops waiting), and compiles it again once asked", async () => {
    const { gl, restore } = restoredGl({ parallel: true });
    let waits = 0;
    let lostOnce = false;
    const warmer = new ProgramWarmer(gl as unknown as WebGL2RenderingContext, async () => {
      waits += 1;
      if (waits === 2 && !lostOnce) {
        lostOnce = true;
        restore();
      }
      if (waits > 50) throw new Error("still waiting");
    });
    expect(await warmer.warm(source)).toBe(false);
    expect(warmer.failed(source)).toBe(true);
    expect(warmer.compiling(source)).toBe(false);
    // The context is back and answers again: a later open asks, and it compiles afresh.
    gl.getProgramParameter.mockImplementation((_program, name) => (name === COMPLETION_STATUS_KHR || name === LINK_STATUS ? true : null));
    expect(await warmer.warm(source)).toBe(true);
    expect(warmer.ready(source)).toBe(true);
    expect(gl.linkProgram).toHaveBeenCalledTimes(2);
  });

  it("a program that really failed to link is still never tried again", async () => {
    const gl = fakeGl({ polls: 1, links: [false] });
    const warmer = new ProgramWarmer(gl as unknown as WebGL2RenderingContext, vi.fn(async () => {}));
    expect(await warmer.warm(source)).toBe(false);
    expect(await warmer.warm(source)).toBe(false);
    expect(gl.linkProgram).toHaveBeenCalledTimes(1);
  });
});

/**
 * Patch 10.3: what the driver said when a program would not link, for the map's stall report. The
 * 337 live "map held at Low" reports could not tell graphics memory pressure from a compile bug in
 * one driver without it.
 */
describe("the driver's own words from a failed link", () => {
  it("keeps the info log of a program that failed to link, tidied and newest first", async () => {
    resetLinkErrors();
    const gl = fakeGl({ polls: 1, links: [false], infoLog: "  ERROR: 0:143:\n  too many uniforms  " });
    await warmPrograms(gl as never, [{ fragment: "one" }]);
    expect(lastLinkErrors()[0]).toBe("ERROR: 0:143: too many uniforms");
  });

  it("keeps nothing for a program that linked, nor when the context is lost", async () => {
    resetLinkErrors();
    await warmPrograms(fakeGl({ polls: 1, infoLog: "nothing wrong" }) as never, [{ fragment: "ok" }]);
    expect(lastLinkErrors()).toHaveLength(0);
    await warmPrograms(fakeGl({ polls: 1, lost: true, infoLog: "context lost" }) as never, [{ fragment: "gone" }]);
    expect(lastLinkErrors()).toHaveLength(0);
  });

  it("keeps only the last few", async () => {
    resetLinkErrors();
    for (let n = 0; n < LINK_ERROR_MAX + 2; n += 1) {
      await warmPrograms(fakeGl({ polls: 1, links: [false], infoLog: `broke ${n}` }) as never, [{ fragment: `p${n}` }]);
    }
    expect(lastLinkErrors()).toHaveLength(LINK_ERROR_MAX);
    expect(lastLinkErrors()[0]).toBe(`broke ${LINK_ERROR_MAX + 1}`);
  });
});
