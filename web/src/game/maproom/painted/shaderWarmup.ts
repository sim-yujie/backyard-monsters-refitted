import { noteShader } from "../openMarks";

/**
 * Compiles the painted map's shaders without freezing the page (MR2 plan step 10; the owner's
 * "Map Room crashed" report, 4 Nov 2026; Firefox taking 15-30 s every open, 4 Nov 2026).
 *
 * The ground shader is big: on Windows the browser turns it into Direct3D code, which takes seconds
 * (Low ~4 s, High 12-23 s on an RTX 3070 the first time). Pixi compiles a program the first time it
 * draws it and waits for the result, so the whole page stood still that long.
 *
 * Here each program is compiled and linked in the map's own WebGL context without asking whether it
 * is done (that question is what waits): Chrome answers it in the background through
 * `KHR_parallel_shader_compile`; Firefox has no such extension, but compiles in its GPU process
 * anyway, so a fence placed after the link tells when it is done (measured: page never stalled more
 * than 16 ms while High compiled for 16 s). Meanwhile the map shows today's tiles.
 *
 * The linked program is then handed to the renderer ({@link ProgramHost}), which uses it as is.
 * Before, it was deleted and Pixi compiled the same text again: Chrome found it in its shader cache,
 * but Firefox has none and compiled it all again, with the page frozen. A browser that compiles
 * only when asked (neither of the above) still stalls once, after the tiles had a chance to draw.
 */

/** A program's two sources, exactly as Pixi will compile them (`GlProgram.vertex` / `.fragment`). */
export interface ProgramSource {
  readonly vertex?: string;
  readonly fragment?: string;
}

/** Where linked programs go, so the renderer never compiles the same text a second time. */
export interface ProgramHost {
  /** Whether the renderer already has this program (linked earlier, maybe on an earlier map visit). */
  has(source: ProgramSource): boolean;
  /** Takes a linked program for this source; false if it cannot (the program is then deleted). */
  adopt(source: ProgramSource, program: WebGLProgram): boolean;
}

/** How often the compile is asked whether it is done. */
export const POLL_MS = 100;

/** Waits a little before asking again; replaceable for the tests. */
export type Wait = () => Promise<void>;

const pause: Wait = () => new Promise((resolve) => setTimeout(resolve, POLL_MS));

interface Started {
  readonly program: WebGLProgram;
  readonly shaders: readonly WebGLShader[];
}

/* ── What the driver said ───────────────────────────────────────────────── */

/** How many of the driver's link complaints are kept, and how much of each. */
export const LINK_ERROR_MAX = 3;
const LINK_WORDS_MAX = 120;

/**
 * The driver's own words from the programs that failed to link here (patch 10.3), newest first.
 * The map's stall report sends the first of them (`MapRenderer.reportPrepareStall`): without it the
 * 337 live "map held at Low" reports could not tell graphics memory pressure from a compile bug in
 * one Adreno/PowerVR driver. Nothing is read back by the game.
 */
const linkErrors: string[] = [];

/** The link failures seen on this page, newest first. */
export const lastLinkErrors = (): readonly string[] => [...linkErrors];

/** Tests: forget what the driver said. */
export const resetLinkErrors = (): void => {
  linkErrors.length = 0;
};

const noteLinkError = (gl: WebGL2RenderingContext, program: WebGLProgram): void => {
  try {
    const words = gl.getProgramInfoLog(program)?.replace(/\s+/g, " ").trim();
    if (!words) return;
    linkErrors.unshift(words.length > LINK_WORDS_MAX ? `${words.slice(0, LINK_WORDS_MAX - 1)}…` : words);
    linkErrors.length = Math.min(linkErrors.length, LINK_ERROR_MAX);
  } catch {
    // A dead context says nothing.
  }
};

/** The parallel-compile extension's one constant. */
interface ParallelCompile {
  readonly COMPLETION_STATUS_KHR: number;
}

const parallelOf = (gl: WebGL2RenderingContext): ParallelCompile | null =>
  gl.getExtension("KHR_parallel_shader_compile") as ParallelCompile | null;

const start = (gl: WebGL2RenderingContext, source: ProgramSource): Started | null => {
  const program = gl.createProgram();
  if (!program) return null;
  const shaders: WebGLShader[] = [];
  for (const [type, text] of [
    [gl.VERTEX_SHADER, source.vertex ?? ""],
    [gl.FRAGMENT_SHADER, source.fragment ?? ""],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) continue;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    shaders.push(shader);
  }
  // Linking without waiting: nothing blocks until the status is read.
  gl.linkProgram(program);
  return { program, shaders };
};

/**
 * Reads whether the program linked and frees its shaders. The program itself goes to `keep`
 * when it linked and `keep` takes it; otherwise it is deleted.
 */
const finish = (gl: WebGL2RenderingContext, started: Started | null, keep: (program: WebGLProgram) => boolean): boolean => {
  if (!started) return false;
  const linked = !gl.isContextLost() && Boolean(gl.getProgramParameter(started.program, gl.LINK_STATUS));
  // Read before the program is deleted, and only for a real failure: a lost context fails them all
  // and says nothing useful.
  if (!linked && !gl.isContextLost()) noteLinkError(gl, started.program);
  for (const shader of started.shaders) {
    gl.detachShader(started.program, shader);
    gl.deleteShader(shader);
  }
  if (!linked || !keep(started.program)) gl.deleteProgram(started.program);
  return linked;
};

/**
 * Waits, without blocking, until everything sent to the context so far is done: a fence after the
 * links. Where the browser compiles in another process (Firefox), this is when the compile ends;
 * elsewhere it may come at once, and the status read after it takes the stall. False when fences
 * are missing here.
 */
const fenceWait = async (gl: WebGL2RenderingContext, wait: Wait): Promise<boolean> => {
  const fence = typeof gl.fenceSync === "function" ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
  if (!fence) return false;
  gl.flush();
  // A fence from a context lost and restored meanwhile reads null for ever (patch 9.3): done, as failed.
  let status: unknown;
  do {
    await wait();
    status = gl.isContextLost() ? null : (gl.getSyncParameter(fence, gl.SYNC_STATUS) as unknown);
  } while (status !== null && status !== gl.SIGNALED);
  if (status !== null) gl.deleteSync(fence);
  return true;
};

/**
 * Whether a background compile has ended. A program from a context lost and restored between two
 * asks reads null for ever (WebGL: another context's object), never true: it has ended too, and
 * reads as not linked (patch 9.3; it waited for good before, and the map's card with it).
 */
const compileEnded = (gl: WebGL2RenderingContext, parallel: ParallelCompile, entry: Started | null): boolean => {
  if (entry === null || gl.isContextLost()) return true;
  const status = gl.getProgramParameter(entry.program, parallel.COMPLETION_STATUS_KHR) as unknown;
  return status === null || Boolean(status);
};

/**
 * Compiles and links each program in `gl` and resolves, once all are done, to whether each one
 * linked. Never touches the context's bound state, so Pixi's state tracking stays right. `keep`
 * may take each linked program (by its index); the rest are deleted.
 */
export const warmPrograms = async (
  gl: WebGL2RenderingContext,
  programs: readonly ProgramSource[],
  wait: Wait = pause,
  keep: (index: number, program: WebGLProgram) => boolean = () => false,
): Promise<boolean[]> => {
  const parallel = parallelOf(gl);
  const started = programs.map((source) => start(gl, source));
  if (parallel) {
    while (!started.every((entry) => compileEnded(gl, parallel, entry))) await wait();
  } else if (!(await fenceWait(gl, wait))) {
    // Neither: let the tiles draw first, then take the stall once.
    await wait();
  }
  return started.map((entry, index) => finish(gl, entry, (program) => keep(index, program)));
};

/**
 * Remembers which programs have been compiled in one WebGL context, and compiles more in the
 * background on request (plan step 10): the ground's Low program first, the player's own Quality's
 * and the sprite placement programs after it, and another Quality's when the player changes it.
 * Each program is compiled once; asking again returns the same answer. With a {@link ProgramHost}
 * the linked programs go to the renderer, and a program it already has is ready at once (so a map
 * opened again compiles nothing).
 *
 * Where the browser has no background-compile extension, programs are compiled one after another:
 * reading a finished program's details (which the host does) waits for every compile sent before it.
 */
export class ProgramWarmer {
  private readonly linked = new Map<string, boolean>();
  /**
   * Programs that failed because the context was lost while they compiled (patch 9.3): they read as
   * failed, so the map's card does not wait on them, but they are compiled again when asked once the
   * context is back (a real link failure is never tried again).
   */
  private readonly lostFailures = new Set<string>();
  /** How many times the context was lost, from its canvas's `webglcontextlost` events. */
  private losses = 0;
  private readonly pending = new Map<string, Promise<boolean>>();
  /** When each pending program really began compiling (after any queue), for the map's progress bar. */
  private readonly began = new Map<string, number>();
  /** The last compile in line, where they run one at a time. */
  private queue: Promise<unknown> = Promise.resolve();
  private readonly parallel: boolean;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly wait: Wait = pause,
    private readonly host: ProgramHost | null = null,
  ) {
    this.parallel = parallelOf(gl) !== null;
    const canvas = (gl as { canvas?: unknown }).canvas as Partial<EventTarget> | undefined;
    canvas?.addEventListener?.("webglcontextlost", () => {
      this.losses += 1;
    });
  }

  /** Each source object's key, so asking every frame does not rebuild and rehash ~100 kB of text. */
  private readonly keys = new WeakMap<ProgramSource, string>();

  private key(source: ProgramSource): string {
    let key = this.keys.get(source);
    if (key === undefined) {
      key = `${source.vertex ?? ""}\u0000${source.fragment ?? ""}`;
      this.keys.set(source, key);
    }
    return key;
  }

  /** Whether the program has compiled and linked here (false while it compiles, or if it failed). */
  ready(source: ProgramSource): boolean {
    if (this.host) return this.host.has(source);
    return this.linked.get(this.key(source)) === true;
  }

  /** True where programs compile one at a time (no `KHR_parallel_shader_compile`: Firefox). */
  get serial(): boolean {
    return !this.parallel;
  }

  /** Whether the program is compiling now (asked for, not answered yet). */
  compiling(source: ProgramSource): boolean {
    return !this.ready(source) && this.pending.has(this.key(source));
  }

  /** Whether the program was compiled here and failed to link (it will not be tried again). */
  failed(source: ProgramSource): boolean {
    return this.linked.get(this.key(source)) === false;
  }

  /**
   * When the program really began compiling (performance.now() ms), or null while it waits its turn
   * or is not compiling at all. Read by the map's "Preparing map" bar (`prepareProgress.ts`).
   */
  startedAt(source: ProgramSource): number | null {
    return this.began.get(this.key(source)) ?? null;
  }

  /** Compiles the program in the background (once) and resolves to whether it linked. */
  warm(source: ProgramSource): Promise<boolean> {
    if (this.host?.has(source)) return Promise.resolve(true);
    const key = this.key(source);
    // A program that failed only because the context was lost is compiled again once it is back.
    if (this.lostFailures.has(key) && !this.gl.isContextLost()) {
      this.lostFailures.delete(key);
      this.linked.delete(key);
    }
    const known = this.linked.get(key);
    // A program the host lost (its context was lost and restored) is compiled again.
    if (known === false || (known === true && !this.host)) return Promise.resolve(known);
    let pending = this.pending.get(key);
    if (!pending) {
      const requested = performance.now();
      const lossesBefore = this.losses;
      const compile = (): Promise<boolean> => {
        if (this.host?.has(source)) return Promise.resolve(true);
        // Timed for the map's open (`openMarks.ts`): from when it was asked for, and when it really began.
        const started = performance.now();
        this.began.set(key, started);
        return warmPrograms(this.gl, [source], this.wait, (_index, program) => this.host?.adopt(source, program) ?? false).then(
          ([ok]) => {
            noteShader(source, requested, started, performance.now(), Boolean(ok));
            return Boolean(ok);
          },
        );
      };
      const run = this.parallel ? compile() : (this.queue = this.queue.then(compile, compile));
      pending = (run as Promise<boolean>).then((ok) => {
        this.linked.set(key, ok);
        if (!ok && (this.losses !== lossesBefore || this.gl.isContextLost())) this.lostFailures.add(key);
        this.pending.delete(key);
        this.began.delete(key);
        return ok;
      });
      this.pending.set(key, pending);
    }
    return pending;
  }

  /**
   * Where programs compile one at a time (Firefox): compiles asked for from now on wait until
   * `until` settles. While a program compiles there, any call that needs an answer from the context
   * (Pixi asks one when it sets up a new texture) waits for that compile too, so the look's textures
   * are best set up first. Where the browser compiles in the background, nothing waits.
   */
  hold(until: Promise<unknown>): void {
    if (this.parallel) return;
    const settled = until.then(
      () => undefined,
      () => undefined,
    );
    this.queue = this.queue.then(
      () => settled,
      () => settled,
    );
  }

  /** Compiles several (at once where the browser can, else in this order) and resolves to each one's answer. */
  warmAll(sources: readonly ProgramSource[]): Promise<boolean[]> {
    return Promise.all(sources.map((source) => this.warm(source)));
  }
}
