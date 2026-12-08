import { devFrostChain, makeRaidDue } from "@/api/raid";
import { classicLook } from "@/game/classicLook";
import {
  footprintsShown,
  frostChainOf,
  playedKey,
  watcherDelayMs,
  watcherDelayOverride,
  watcherDue,
  watcherPhase,
  watcherSpot,
  walkSecondsFor,
  watcherWalked,
} from "@/game/raid/frostChain";
import { FrostFootprints, FrostWatcher, loadPrintArt, loadWatcherArt, type PrintArt } from "@/game/raid/FrostWatcher";
import { CameraGlide } from "@/game/raid/watcherGlide";
import { YARD_PLUGINS, type YardPlugin } from "../yardPlugins";

/**
 * Own-yard plugin for Frostmaw's Christmas chain (owner, 8 Dec 2026,
 * `game/raid/frostChain.ts`): on the main yard, while the load says a
 * Frostmaw run is on (`frostchain`), it plays what the load played. Step 1 or
 * 2: the heavy snowstorm for this visit (`YardRenderer.setFrostStorm`), gone
 * when the player leaves the yard (the map, another yard, an attack), kept
 * when the yard's store is only read afresh. Step 2: the
 * watcher just outside the north-east border a random 1-5 minutes in, the camera
 * gliding to it once and back (`watcherGlide.ts`), and its footprints
 * as it walks off. The footprints again on every later visit until step 3.
 */

/** The step last played, so a yard opened again on the same answer plays it once ({@link playedKey}). */
let playedStep: string | null = null;

/** Forgets {@link playedStep}, for tests. */
export const resetFrostChainPlugin = (): void => {
  playedStep = null;
};

export const frostChainPlugin: YardPlugin = (mounts) => {
  const { store, renderer, scene, camera, overlay } = mounts;
  // Another of the player's yards opened in the same screen (an outpost, the Inferno): the storm is over.
  if (store.kind !== "main") {
    if (renderer.frostStorm) renderer.setFrostStorm(false, "now");
    return;
  }
  const state = frostChainOf(store.save);
  if (!state) return;
  const key = playedKey(state);
  const storm = key !== null && key !== playedStep;
  const watching = storm && watcherDue(state);
  const classic = classicLook();

  let alive = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let frame = 0;
  let watcher: FrostWatcher | null = null;
  /** The camera's one glide to the watcher as it comes (owner, desk frost-chain-r2), null when over. */
  let glide: CameraGlide | null = null;
  let prints: FrostFootprints | null = null;
  // Fetched as the yard opens, so the watcher is ready when it comes.
  const watcherArt = watching ? loadWatcherArt(classic) : null;
  const printArt: Promise<PrintArt | null> | null =
    watching || footprintsShown(state) ? loadPrintArt(classic) : null;

  const spot = () => {
    const shown = renderer.shown?.bounds;
    return shown ? watcherSpot(shown.yardWidth, shown.yardHeight) : null;
  };

  /** The prints at the watcher's spot, following the yard as it is drawn afresh. */
  const layPrints = async (): Promise<FrostFootprints | null> => {
    if (prints) return prints;
    const art = printArt ? await printArt : null;
    if (!alive || !art || prints) return prints;
    const laid = new FrostFootprints(art);
    laid.view.onRender = () => {
      const bounds = renderer.shown?.bounds;
      const at = spot();
      if (bounds && at) laid.place(bounds, at);
    };
    renderer.standAmongBuildings(laid.view);
    prints = laid;
    return laid;
  };

  /** A window, pop-up, panel, the Build menu or the Planner open: the glide neither starts nor goes on. */
  const windowOpen = (): boolean =>
    overlay.modal.childElementCount > 0 ||
    document.querySelector(".popup-backdrop, .build-menu") !== null ||
    scene.selectedBuilding() !== null ||
    scene.carrying() ||
    scene.plannerOpen();

  const stopGlide = (): void => {
    glide?.cancel();
    glide = null;
  };

  const stopWatcher = (): void => {
    stopGlide();
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (watcher) {
      renderer.leaveBuildings(watcher.view);
      watcher.destroy();
      watcher = null;
    }
  };

  /** The watcher comes out of the storm, stands, turns and walks off over its prints. */
  const appear = async (): Promise<void> => {
    timer = null;
    const art = watcherArt ? await watcherArt : null;
    const trail = await layPrints();
    const bounds = renderer.shown?.bounds;
    const at = spot();
    if (!alive || !bounds || !at || watcher) return;
    const layout = (await printArt)?.layout;
    const walk = layout?.walk ?? { x: 0.94, y: -0.34 };
    // It walks its trail and a stride past it, no further (neon r2).
    const seconds = walkSecondsFor(layout && layout.prints.length > 0 ? Math.max(...layout.prints.map((print) => print.along)) : 100);
    // A gust through the storm as it comes: something stirs, for a player who glances north (neon r1).
    renderer.frostGust(2.5);
    watcher = new FrostWatcher(art);
    watcher.place(bounds, at);
    renderer.standAmongBuildings(watcher.view);
    // The camera glides to it once, framing its body, and back; not over an open window.
    if (!windowOpen()) {
      glide = new CameraGlide(camera, { x: watcher.view.position.x, y: watcher.view.position.y - 60 });
      glide.listen(window);
    }
    trail?.show(0, false);
    const started = performance.now();
    const step = (now: number): void => {
      if (!alive || !watcher) return;
      const t = (now - started) / 1000;
      const here = renderer.shown?.bounds;
      if (here) watcher.place(here, spot() ?? at);
      const walked = watcherWalked(t, seconds);
      watcher.walkTo({ x: walk.x * walked, y: walk.y * walked });
      watcher.pose(t, seconds);
      if (glide && !glide.tick(now, windowOpen())) glide = null;
      if (watcherPhase(t, seconds).kind === "gone") {
        trail?.show(walked, true);
        stopWatcher();
        return;
      }
      trail?.show(walked, false);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };

  if (footprintsShown(state)) void layPrints().then((laid) => laid?.show(0, true));
  if (storm) {
    playedStep = key;
    renderer.setFrostStorm(true, "sweep");
    if (watching) timer = setTimeout(() => void appear(), watcherDelayOverride() ?? watcherDelayMs());
  }
  if (import.meta.env.DEV) {
    // For the checks and clips: the watcher now, the camera on its spot, the storm by hand.
    (globalThis as Record<string, unknown>)["__frostChain"] = {
      watcher: () => {
        if (timer) clearTimeout(timer);
        void appear();
      },
      focus: () => {
        const at = spot();
        if (at) scene.centreOn(at.x + 60, at.y + 60);
      },
      storm: (on: boolean) => renderer.setFrostStorm(on, on ? "sweep" : "thaw"),
      // Where its feet are on screen (CSS px), null while it is not there: for the clips' crops.
      where: () => {
        if (!watcher) return null;
        const at = watcher.view.getGlobalPosition();
        return { x: at.x, y: at.y };
      },
      prints: () => void layPrints().then((laid) => laid?.show(0, true)),
      // The server's fast-forward (`raid/dev/frostchain`); the next yard load plays the next step.
      set: (options: Parameters<typeof devFrostChain>[0]) => devFrostChain(options),
      // A wild raid due now (`raid/dev/due`): after the chain, half of them are Frostmaw's.
      due: () => makeRaidDue(),
      state,
    };
  }

  return () => {
    alive = false;
    if (timer) clearTimeout(timer);
    stopGlide();
    stopWatcher();
    if (prints) {
      renderer.leaveBuildings(prints.view);
      prints.destroy();
      prints = null;
    }
    // The storm stays while the player stays: this teardown is also the yard's store being
    // read afresh (a repair done, a reload). Leaving the yard screen destroys the renderer
    // and the storm with it; another yard in the same screen ends it above. It never
    // comes back (owner, 8 Dec 2026): the next load does not play the step again.
    if (import.meta.env.DEV) delete (globalThis as Record<string, unknown>)["__frostChain"];
  };
};

YARD_PLUGINS.push(frostChainPlugin);
