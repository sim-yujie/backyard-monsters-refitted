import {
  footprintsOf,
  footprintsShown,
  frostChainOf,
  playedKey,
  watcherDelayMs,
  watcherDelayOverride,
  watcherDue,
  watcherLook,
  watcherPhase,
  watcherSpot,
  watcherWalkPoint,
  WATCHER_FADE_IN_SECONDS,
  type Footprint,
} from "@/game/raid/frostChain";
import { FrostFootprints, FrostWatcher } from "@/game/raid/FrostWatcher";
import { devFrostChain, makeRaidDue } from "@/api/raid";
import { YARD_PLUGINS, type YardPlugin } from "../yardPlugins";

/**
 * Own-yard plugin for Frostmaw's Christmas chain (owner, 8 Dec 2026,
 * `game/raid/frostChain.ts`): on the main yard, while the load says a
 * Frostmaw run is on (`frostchain`), it plays what the load played. Step 1 or
 * 2: the heavy snowstorm for this visit (`YardRenderer.setFrostStorm`), taken
 * away when the yard goes (the map, another yard, an attack). Step 2: the
 * watcher at the north edge a random 1-5 minutes in, and its footprints
 * after. The footprints again on every later visit until step 3.
 */

/** The step last played, so a yard opened again on the same answer plays it once ({@link playedKey}). */
let playedStep: string | null = null;

/** Forgets {@link playedStep}, for tests. */
export const resetFrostChainPlugin = (): void => {
  playedStep = null;
};

export const frostChainPlugin: YardPlugin = (mounts) => {
  const { store, renderer, scene } = mounts;
  if (store.kind !== "main") return;
  const state = frostChainOf(store.save);
  if (!state) return;
  const key = playedKey(state);
  const storm = key !== null && key !== playedStep;

  let alive = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let frame = 0;
  let watcher: FrostWatcher | null = null;
  let prints: FrostFootprints | null = null;
  let printsShown = 0;
  let trail: Footprint[] = [];

  const bounds = () => renderer.shown?.bounds ?? null;
  const spot = () => {
    const shown = bounds();
    return shown ? watcherSpot(shown.yardWidth, shown.yardHeight) : null;
  };

  /** The first `count` footprints on the ground, laid again whenever the yard is drawn afresh. */
  const showPrints = (count: number): void => {
    const shown = bounds();
    const at = spot();
    if (!shown || !at) return;
    trail = footprintsOf(at);
    printsShown = Math.min(count, trail.length);
    if (!prints) {
      prints = new FrostFootprints();
      prints.view.onRender = () => {
        const now = bounds();
        const here = spot();
        if (now && here) prints?.show(now, (trail = footprintsOf(here)), printsShown);
      };
      renderer.standAmongBuildings(prints.view);
    }
    prints.show(shown, trail, printsShown);
  };

  const stopWatcher = (): void => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (watcher) {
      renderer.leaveBuildings(watcher.view);
      watcher.destroy();
      watcher = null;
    }
  };

  /** The watcher comes out of the storm, stands, and walks off, leaving its prints. */
  const appear = (): void => {
    timer = null;
    const shown = bounds();
    const at = spot();
    if (!alive || !shown || !at || watcher) return;
    watcher = new FrostWatcher(watcherLook());
    watcher.place(shown, at);
    renderer.standAmongBuildings(watcher.view);
    const started = performance.now();
    const step = (now: number): void => {
      if (!alive || !watcher) return;
      const t = (now - started) / 1000;
      const phase = watcherPhase(t);
      const here = bounds();
      if (here && here !== shown) watcher.place(here);
      switch (phase.kind) {
        case "fadeIn":
          watcher.pose(t, phase.p, false);
          break;
        case "stand":
          watcher.pose(t, 1, false);
          break;
        case "walk": {
          watcher.moveTo(watcherWalkPoint(at, phase.p));
          // It fades into the storm over the walk's second half.
          watcher.pose(t, phase.p < 0.5 ? 1 : 1 - (phase.p - 0.5) * 2, true);
          // The prints show once it has stepped off them, then one a stride behind it.
          if (phase.p >= 0.12) showPrints(2 + Math.floor(phase.p * (footprintsOf(at).length - 2)));
          break;
        }
        case "gone":
          showPrints(Number.MAX_SAFE_INTEGER);
          stopWatcher();
          return;
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };

  if (footprintsShown(state)) showPrints(Number.MAX_SAFE_INTEGER);
  if (storm) {
    playedStep = key;
    renderer.setFrostStorm(true, "sweep");
    if (watcherDue(state)) timer = setTimeout(appear, watcherDelayOverride() ?? watcherDelayMs());
  }

  if (import.meta.env.DEV) {
    // For the checks and clips: the watcher now, the camera on its spot, the storm by hand.
    (globalThis as Record<string, unknown>)["__frostChain"] = {
      watcher: () => {
        if (timer) clearTimeout(timer);
        appear();
      },
      focus: () => {
        const at = spot();
        if (at) scene.centreOn(at.x + 60, at.y + 60);
      },
      storm: (on: boolean) => renderer.setFrostStorm(on, on ? "sweep" : "thaw"),
      prints: () => showPrints(Number.MAX_SAFE_INTEGER),
      // The server's fast-forward (`raid/dev/frostchain`); the next yard load plays the next step.
      set: (options: Parameters<typeof devFrostChain>[0]) => devFrostChain(options),
      // A wild raid due now (`raid/dev/due`): after the chain, half of them are Frostmaw's.
      due: () => makeRaidDue(),
      state,
      fadeInSeconds: WATCHER_FADE_IN_SECONDS,
    };
  }

  return () => {
    alive = false;
    if (timer) clearTimeout(timer);
    stopWatcher();
    if (prints) {
      renderer.leaveBuildings(prints.view);
      prints.destroy();
      prints = null;
    }
    // Leaving the yard ends the storm: it never comes back (owner, 8 Dec 2026).
    if (storm) renderer.setFrostStorm(false, "now");
    if (import.meta.env.DEV) delete (globalThis as Record<string, unknown>)["__frostChain"];
  };
};

YARD_PLUGINS.push(frostChainPlugin);
