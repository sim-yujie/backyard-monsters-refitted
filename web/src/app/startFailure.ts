/**
 * "The game could not start" (`main.ts`): what the failure was, for the
 * owner's dashboard and for the player (bug report 112, Brave, 19 Dec 2026).
 *
 * Until patch 12.1 such a failure went only to the console: no error row, and
 * the window said nothing about why. Now it is sent at once with a few facts
 * about the browser's graphics, and the window gives the reason and, where it
 * can, what to try.
 *
 * One way there that was seen: Pixi asks for WebGL its own way (a WebGL 1
 * context with a stencil buffer, `isWebGLSupported`), while the graphics-off
 * check (`graphicsOff.ts`) takes any context. A browser that gives the one
 * and not the other ends in Pixi's "No available renderer for the current
 * environment" here, not in the graphics-off message.
 */

/** What the browser says about the game's graphics, read when the start failed. */
export interface StartFailureFacts {
  /** Brave (it reports itself as Chrome; only `navigator.brave` tells). */
  readonly brave: boolean;
  /** Pixi's own WebGL check: "ok", "no context", "no stencil" or the browser's words when it threw. */
  readonly webgl: string;
  /** Whether the browser offers WebGPU at all (`navigator.gpu`). */
  readonly webgpu: boolean;
}

/** Brave adds `navigator.brave`; every other Chromium leaves it out. */
export const isBraveBrowser = (nav: unknown = typeof navigator === "undefined" ? undefined : navigator): boolean => {
  try {
    const brave = (nav as { brave?: unknown } | undefined)?.brave;
    return typeof brave === "object" && brave !== null;
  } catch {
    return false;
  }
};

/**
 * Pixi's WebGL check (`isWebGLSupported`, Pixi 8): a WebGL 1 context asked for
 * with a stencil buffer, and the buffer really there. The context is let go at
 * once, as `graphicsOff.ts` does.
 */
export const pixiWebglCheck = (
  makeCanvas: () => HTMLCanvasElement = () => document.createElement("canvas"),
): string => {
  try {
    const gl = makeCanvas().getContext("webgl", { stencil: true, failIfMajorPerformanceCaveat: false }) as WebGLRenderingContext | null;
    if (!gl) return "no context";
    const stencil = gl.getContextAttributes()?.stencil === true;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return stencil ? "ok" : "no stencil";
  } catch (error) {
    return `threw: ${error instanceof Error ? error.message : String(error)}`;
  }
};

/** The facts, read now; never throws. */
export const readStartFailureFacts = (): StartFailureFacts => {
  let webgpu = false;
  try {
    webgpu = typeof navigator !== "undefined" && "gpu" in navigator && Boolean((navigator as { gpu?: unknown }).gpu);
  } catch {
    webgpu = false;
  }
  return { brave: isBraveBrowser(), webgl: pixiWebglCheck(), webgpu };
};

/** The error's own words, one line: "TypeError: x is undefined". */
export const startFailureReason = (error: unknown): string => {
  try {
    if (error instanceof Error) {
      const words = error.message.trim() || "(no message)";
      return error.name && error.name !== "Error" ? `${error.name}: ${words}` : words;
    }
    return String(error).trim() || "(no message)";
  } catch {
    return "(unknown)";
  }
};

/** The dashboard row's message: one row per kind of failure. */
export const startFailureMessage = (error: unknown): string => `Start failed: ${startFailureReason(error)}`;

/**
 * The row's detail: the facts first (a report sent as the page goes keeps
 * only its first 800 characters, `KEEPALIVE_STACK_MAX`), then the stack.
 */
export const startFailureDetail = (error: unknown, facts: StartFailureFacts): string => {
  const head = `brave=${facts.brave ? "yes" : "no"}; webgl=${facts.webgl}; webgpu=${facts.webgpu ? "yes" : "no"}`;
  let stack = "";
  try {
    stack = error instanceof Error && typeof error.stack === "string" ? error.stack : "";
  } catch {
    stack = "";
  }
  return stack ? `${head}\n${stack}` : head;
};

/** Whether the failure was the renderer's: Pixi found no WebGL or WebGPU it would use. */
export const isRendererFailure = (error: unknown): boolean =>
  /no available renderer|does not support webgl|webgl|webgpu/i.test(startFailureReason(error));

/**
 * What the player can try, or null with nothing better than Reload. Brave
 * first: its Shields change what the page's graphics and scripts are given,
 * and turning them off for the site is the player's quickest test.
 */
export const startFailureHint = (error: unknown, facts: StartFailureFacts): string | null => {
  if (facts.brave) {
    return isRendererFailure(error)
      ? "Using Brave? Turn Shields off for this site (the lion in the address bar), then Reload. If that does not help, turn on “Use graphics acceleration” in Brave’s settings."
      : "Using Brave? Turn Shields off for this site (the lion in the address bar), then Reload.";
  }
  if (isRendererFailure(error)) {
    return "Your browser would not let the game draw. Turn on hardware acceleration (graphics acceleration) in the browser’s settings, or try another browser.";
  }
  return null;
};
