import { isSoftwareRenderer, probeGraphics, type GraphicsProbe } from "@/game/quality";

/**
 * Whether the yard's renderer smooths its edges (antialiasing), decided before
 * Pixi makes it: it cannot change afterwards (owner, 17 Dec 2026, beta 12).
 * Off where WebGL draws in software with no graphics card (SwiftShader,
 * llvmpipe, Microsoft Basic Render Driver, ...): there antialiasing was about
 * 40% of every frame (a 1920x1080 frame took 135-170 ms). On everywhere else,
 * as before, and whenever the renderer cannot be named. `?aa=on` or `?aa=off`
 * forces it, for testing.
 */
export interface AntialiasChoice {
  readonly antialias: boolean;
  /** The renderer's name from a throwaway WebGL context, or null where it says nothing. */
  readonly renderer: string | null;
  /** Why: the URL said so, software drawing, or the default. */
  readonly reason: "url" | "software" | "default";
}

/** `?aa=on` / `?aa=off` from a query string; null when absent or anything else. */
export const antialiasOverride = (search: string): boolean | null => {
  try {
    const value = new URLSearchParams(search).get("aa")?.trim().toLowerCase();
    return value === "on" ? true : value === "off" ? false : null;
  } catch {
    return null;
  }
};

/** Decides the antialias flag ({@link AntialiasChoice}). Never throws: on any failure it stays on. */
export const chooseAntialias = (
  search: string = typeof window === "undefined" ? "" : window.location.search,
  probe: () => GraphicsProbe = probeGraphics,
): AntialiasChoice => {
  let renderer: string | null = null;
  try {
    renderer = probe().renderer;
  } catch {
    renderer = null;
  }
  const forced = antialiasOverride(search);
  if (forced !== null) return { antialias: forced, renderer, reason: "url" };
  if (isSoftwareRenderer(renderer)) return { antialias: false, renderer, reason: "software" };
  return { antialias: true, renderer, reason: "default" };
};

/** The one start-up line naming the renderer and the choice, for bug reports. */
export const antialiasLogLine = (choice: AntialiasChoice): string => {
  const why = choice.reason === "url" ? "set by ?aa=" : choice.reason === "software" ? "software drawing" : "default";
  return `[graphics] renderer: ${choice.renderer ?? "unknown"}; antialias ${choice.antialias ? "on" : "off"} (${why})`;
};
