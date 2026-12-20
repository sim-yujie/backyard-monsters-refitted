import { devFrostChain, makeRaidDue, markFrostSceneSeen } from "@/api/raid";
import type { FrostChainLoadState } from "@/api/types";
import { reportCaughtErrorWithDetail, reportCaughtInfo } from "@/game/bugReport/errorReporter";
import { classicLook } from "@/game/classicLook";
import { boardHoldsScreen } from "@/game/noticeBoard/startupGate";
import {
  LOCK_SAFETY_MARGIN_SECONDS,
  SCENE_SECONDS,
  WATCHER_RETRY_MS,
  WATCHER_WAIT_MAX_SECONDS,
  footprintsShown,
  forgetWatcherSeen,
  frostChainOf,
  krampusIn,
  krampusSpot,
  markWatcherSeen,
  playedKey,
  sceneOf,
  sceneSeenNow,
  seenToTell,
  setSceneLocked,
  walkSpeedFor,
  watcherComes,
  watcherDelayMs,
  watcherDelayOverride,
  watcherPhase,
  watcherKey,
  watcherSpot,
  watcherWalked,
  type WorldPoint,
  type YardPoint,
} from "@/game/raid/frostChain";
import { FrostFootprints, FrostWatcher, loadPrintArt, loadWatcherArt, type PrintArt } from "@/game/raid/FrostWatcher";
import { KrampusShade } from "@/game/raid/KrampusShade";
import { frostmawSaying, sceneMoment } from "@/game/raid/frostmawVoice";
import { CameraGlide, GLIDE_OUT_SECONDS } from "@/game/raid/watcherGlide";
import { FrostmawSays } from "@/ui/frostmaw/FrostmawSays";
import { WeatherLock } from "@/ui/yard/WeatherLock";
import { YARD_PLUGINS, type YardPlugin } from "../yardPlugins";
import { screenTakenExceptBoard } from "./announcements";

/**
 * Own-yard plugin for Frostmaw's Christmas chain (owner, 8 and 10 Dec 2026,
 * `game/raid/frostChain.ts`): on the main yard, while the load says a
 * Frostmaw run is on (`frostchain`), it plays what the load played. Step 1 or
 * 2 is a scene: the heavy snowstorm for this visit
 * (`YardRenderer.setFrostStorm`), gone when the player leaves the yard (the
 * map, another yard, an attack), kept when the yard's store is only read
 * afresh; the shaman (and at step 2 Krampus's silhouette) just outside the
 * north-east border 5 s in, the camera gliding to them once and back
 * (`watcherGlide.ts`), and their footprints as they walk off. From the storm
 * until they have gone the yard is locked (`WeatherLock`, `sceneLocked`).
 * Left before they appeared: the scene again on the next visit, until it
 * has (`watcherComes`). Seen is kept for the account by the server (patch
 * 11.1): a scene seen on one device never plays on another; one seen in this
 * browser and not yet known to the server is told it as the yard opens, and
 * does not play. The footprints on every later visit until step 3.
 * As the watchers walk off, the shaman says his line for the step (owner,
 * 12 Dec 2026: `frostmawLines.ts`, unnamed, his silhouette), once the yard
 * has no window or pop-up over it.
 *
 * A scene always ends and gives the yard back (frozen scene, 20 Dec 2026).
 * Beta 12's Notice Board held the screen while it waited to open by itself,
 * and waited for the scene's lock to go; the scene waited for the board's
 * hold to go. Neither moved: the storm, every button greyed, no watchers, for
 * as long as the player stayed. So: the scene never waits for the board
 * (the board waits for the scene); once due, the watchers wait for a busy
 * yard at most `WATCHER_WAIT_MAX_SECONDS` of shown page, then come anyway;
 * an error while they play gives the yard back at once; and a watchdog lets
 * the yard go if the lock has held it, page shown, longer than the scene could
 * (`LOCK_SAFETY_MARGIN_SECONDS`). Both last two go on the owner's dashboard.
 */

/** How long a scene waits for Krampus's sheet before he comes without it (his eyes first, his body as it lands), ms. */
const KRAMPUS_WAIT_MS = 6000;

/** How often the lock's watchdog looks, ms. */
const WATCHDOG_MS = 1000;

/** The step last played, so a yard opened again on the same answer plays it once ({@link playedKey}). */
let playedStep: string | null = null;

/** The scene's play ({@link watcherKey}) the server was told was seen in this page, so a yard opened again does not tell it twice. */
let toldSeen: string | null = null;

/** Forgets {@link playedStep} and {@link toldSeen}, for tests. */
export const resetFrostChainPlugin = (): void => {
  playedStep = null;
  toldSeen = null;
};

/**
 * Tells the server the scene of `state` was seen (patch 11.1), once a page.
 * A lost word is no harm: this browser's own mark keeps it from playing
 * here, and the next yard load here tells the server again.
 */
const tellSeen = (state: FrostChainLoadState): void => {
  const scene = sceneOf(state);
  const key = watcherKey(state);
  if (scene === null || key === null || toldSeen === key) return;
  toldSeen = key;
  void markFrostSceneSeen(scene).catch(() => {
    if (toldSeen === key) toldSeen = null;
  });
};

/** One figure of a scene and the prints it leaves: where it stands, which way and how fast it walks. */
interface Walker {
  readonly figure: FrostWatcher | KrampusShade;
  readonly at: () => YardPoint | null;
  readonly trail: FrostFootprints | null;
  readonly walk: WorldPoint;
  readonly speed: number;
}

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
  const baseid = store.save.baseid;
  const now = Number(store.save.currenttime) || Date.now() / 1000;
  // Seen on any device (the server), or in this browser; seen here before the server knew: told now, not played.
  const seen = sceneSeenNow(state, baseid);
  if (seenToTell(state, baseid)) tellSeen(state);
  // The scene plays on the visit that played its step, and again on later ones until it has appeared.
  const watching = watcherComes(state, seen, now);
  // Scene 2: Krampus beside the shaman, and his prints with its prints after.
  const krampus = krampusIn(sceneOf(state));
  // The storm: a step played on this answer, once; or the scene's return, with its storm.
  const storm = (key !== null && key !== playedStep && !seen) || (watching && !renderer.frostStorm);
  /** The prints lie as the yard opens: a scene done and not coming again to make them. */
  const printsAtOpen = footprintsShown(state) && !watching;
  const classic = classicLook();

  let alive = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let frame = 0;
  let walkers: Walker[] = [];
  /** The camera's one glide to the watchers as they come (owner, desk frost-chain-r2), null when over. */
  let glide: CameraGlide | null = null;
  let prints: FrostFootprints | null = null;
  let hoofPrints: FrostFootprints | null = null;
  /** When the watchers began to appear (`performance.now()`), for the dev hooks. */
  let appearedAt: number | null = null;
  /** When the scene first waited for Krampus's sheet, ms. */
  let waitedSince: number | null = null;
  /** How long the watchers have waited, due, with the page shown, ms; and when they last looked. */
  let waitedMs = 0;
  let lookedAt: number | null = null;
  /** The dashboard told once that they came over a busy yard. */
  let toldBusy = false;
  /** The lock's watchdog: its timer, the page-shown time the lock has held, and the most it may. */
  let watchdog: ReturnType<typeof setTimeout> | null = null;
  let heldMs = 0;
  let mayHoldMs = 0;
  const lock = new WeatherLock();
  /** His words as the scene ends, made when he speaks. */
  let says: FrostmawSays | null = null;
  let sayTimer: ReturnType<typeof setTimeout> | null = null;
  // Fetched as the yard opens, so the watchers are ready when they come.
  const watcherArt = watching ? loadWatcherArt(classic) : null;
  const printArt: Promise<PrintArt | null> | null = watching || printsAtOpen ? loadPrintArt(classic) : null;
  const hoofArt: Promise<PrintArt | null> | null = krampus && (watching || printsAtOpen) ? loadPrintArt(classic, true) : null;
  let shade: KrampusShade | null = krampus && watching ? new KrampusShade(classic) : null;

  const spot = () => {
    const shown = renderer.shown?.bounds;
    return shown ? watcherSpot(shown.yardWidth, shown.yardHeight) : null;
  };
  const hoofSpot = () => {
    const shown = renderer.shown?.bounds;
    return shown ? krampusSpot(shown.yardWidth, shown.yardHeight) : null;
  };

  /** A trail at a spot, following the yard as it is drawn afresh. */
  const lay = async (art: Promise<PrintArt | null> | null, at: () => YardPoint | null): Promise<FrostFootprints | null> => {
    const loaded = art ? await art : null;
    if (!alive || !loaded) return null;
    const laid = new FrostFootprints(loaded);
    laid.view.onRender = () => {
      const bounds = renderer.shown?.bounds;
      const where = at();
      if (bounds && where) laid.place(bounds, where);
    };
    renderer.standAmongBuildings(laid.view);
    return laid;
  };

  /** The shaman's prints, and Krampus's after scene 2, each laid once. */
  const layPrints = async (): Promise<void> => {
    if (!prints) {
      const laid = await lay(printArt, spot);
      if (prints || !alive) laid?.destroy();
      else prints = laid;
    }
    if (krampus && !hoofPrints) {
      const laid = await lay(hoofArt, hoofSpot);
      if (hoofPrints || !alive) laid?.destroy();
      else hoofPrints = laid;
    }
  };

  /** A window, pop-up, panel, the Build menu or the Planner open: the glide neither starts nor goes on. */
  const windowOpen = (): boolean =>
    overlay.modal.childElementCount > 0 ||
    document.querySelector(".popup-backdrop, .build-menu") !== null ||
    scene.selectedBuilding() !== null ||
    scene.carrying() ||
    scene.plannerOpen();

  /**
   * Something over the yard a player would miss the watchers behind: a window,
   * pop-up, Bob talking, the Build menu, the Planner, the yard not drawn yet,
   * or the page not shown. They wait.
   */
  const yardHidden = (): boolean =>
    document.hidden ||
    // Not the Notice Board's hold while it waits to open by itself: it waits for this scene
    // (`screenBusyExceptBoard`), and the scene waiting for it held both for good (beta 12).
    // Open, it is in the modal layer, below.
    screenTakenExceptBoard(mounts) ||
    overlay.modal.childElementCount > 0 ||
    document.querySelector(".popup-backdrop, .build-menu") !== null ||
    !renderer.shown?.bounds;

  /** What holds the scene back now, for the dashboard. */
  const blockers = (): string =>
    [
      `hidden=${document.hidden}`,
      `screenTaken=${screenTakenExceptBoard(mounts)}`,
      `board=${boardHoldsScreen()}`,
      `modal=${overlay.modal.childElementCount}`,
      `popup=${document.querySelector(".popup-backdrop, .build-menu") !== null}`,
      `drawn=${!!renderer.shown?.bounds}`,
      `waited=${Math.round(waitedMs / 1000)}s`,
      `watchers=${walkers.length}`,
    ].join(" ");

  /** The watchdog's look: the page-shown time the lock has held; past the most it may, the yard goes back. */
  const watch = (): void => {
    watchdog = null;
    if (!alive || !lock.shown) return;
    if (!document.hidden) heldMs += WATCHDOG_MS;
    if (heldMs >= mayHoldMs) {
      giveBack("Frostmaw scene: safety end (the lock held the yard too long)", blockers());
      return;
    }
    watchdog = setTimeout(watch, WATCHDOG_MS);
  };

  /** From now, the lock may hold the yard `ms` more of shown page. */
  const allowHold = (ms: number): void => {
    heldMs = 0;
    mayHoldMs = ms;
    if (watchdog === null) watchdog = setTimeout(watch, WATCHDOG_MS);
  };

  /**
   * The yard locked for the scene: from its storm on this visit until the watchers have gone;
   * at most the delay, their longest wait, Krampus's sheet, the scene and a margin.
   */
  const startLock = (delayMs: number): void => {
    setSceneLocked(true);
    // The banner on the game's root, beside the maintenance banner, not among the greyed doors.
    lock.show(overlay.content, overlay.root.parentElement ?? overlay.root);
    allowHold(delayMs + KRAMPUS_WAIT_MS + (WATCHER_WAIT_MAX_SECONDS + SCENE_SECONDS + LOCK_SAFETY_MARGIN_SECONDS) * 1000);
  };
  const endLock = (): void => {
    if (watchdog !== null) clearTimeout(watchdog);
    watchdog = null;
    if (!lock.shown) return;
    setSceneLocked(false);
    lock.hide();
  };

  /** Something went wrong: the watchers go, the yard is given back, and the owner hears of it. The storm stays. */
  const giveBack = (message: string, detail: string): void => {
    if (timer) clearTimeout(timer);
    timer = null;
    try {
      stopWatchers();
    } catch {
      // The figures half gone: the lock still goes below.
    }
    endLock();
    reportCaughtErrorWithDetail(message, detail);
  };
  const failed = (error: unknown): void => {
    const detail = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
    giveBack("Frostmaw scene: error while it played", detail);
  };

  /** The shaman's line for the scene's step, when nothing is over the yard (else a little later). */
  const speak = (): void => {
    sayTimer = null;
    const moment = sceneMoment(sceneOf(state));
    if (!alive || moment === null) return;
    if (yardHidden() || windowOpen()) {
      sayTimer = setTimeout(speak, WATCHER_RETRY_MS);
      return;
    }
    says ??= new FrostmawSays(overlay.content, "yard");
    says.say(frostmawSaying(moment));
  };

  const stopGlide = (): void => {
    glide?.cancel();
    glide = null;
  };

  const stopWatchers = (): void => {
    stopGlide();
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    for (const walker of walkers) {
      renderer.leaveBuildings(walker.figure.view);
      walker.figure.destroy();
    }
    if (walkers.length === 0) shade?.destroy();
    shade = null;
    walkers = [];
  };

  /** The watchers come out of the storm, stand, turn and walk off over their prints, and the yard is let go. */
  const appear = async (): Promise<void> => {
    timer = null;
    const art = watcherArt ? await watcherArt : null;
    await layPrints();
    const bounds = renderer.shown?.bounds;
    const at = spot();
    // Gone, already there, or the yard given back (the lock's safety, an error): nothing to play.
    if (!alive || walkers.length > 0 || !lock.shown) return;
    if (!bounds || !at) {
      // The yard not drawn: look again (the watchdog ends the lock if it never is).
      timer = setTimeout(appearWhenShown, WATCHER_RETRY_MS);
      return;
    }
    const shaman = new FrostWatcher(art);
    walkers.push({
      figure: shaman,
      at: spot,
      trail: prints,
      walk: (await printArt)?.layout.walk ?? { x: 0.94, y: -0.34 },
      speed: walkSpeedFor(prints?.length ?? 100),
    });
    if (shade) {
      walkers.push({
        figure: shade,
        at: hoofSpot,
        trail: hoofPrints,
        walk: (await hoofArt)?.layout.walk ?? { x: 0.94, y: -0.34 },
        speed: walkSpeedFor(hoofPrints?.length ?? 100),
      });
    }
    // A gust through the storm as they come: something stirs, for a player who glances north (neon r1).
    renderer.frostGust(2.5);
    for (const walker of walkers) {
      const where = walker.at();
      if (where) walker.figure.place(bounds, where);
      renderer.standAmongBuildings(walker.figure.view);
      walker.trail?.show(0, false);
    }
    // The camera glides to them once, framing their bodies, holds on them until they have walked
    // off (the player locked out meanwhile, owner 10 Dec 2026), and goes back; not over an open window.
    if (!windowOpen()) {
      const middle = walkers.reduce((sum, walker) => ({ x: sum.x + walker.figure.view.position.x, y: sum.y + walker.figure.view.position.y }), { x: 0, y: 0 });
      glide = new CameraGlide(camera, { x: middle.x / walkers.length, y: middle.y / walkers.length - 60 }, SCENE_SECONDS - GLIDE_OUT_SECONDS);
      // Not ended by a tap or a key, as it is elsewhere: the player is locked out and taps the greyed
      // buttons, and would lose the scene for it. A pan or a zoom moves the camera, which ends it.
    }
    // From their first frame: the scene's length and the margin, whatever happened before.
    allowHold((SCENE_SECONDS + LOCK_SAFETY_MARGIN_SECONDS) * 1000);
    const started = performance.now();
    appearedAt = started;
    let faded = false;
    const step = (time: number): void => {
      try {
        play(time);
      } catch (error) {
        failed(error);
      }
    };
    const play = (time: number): void => {
      if (!alive || walkers.length === 0) return;
      const t = (time - started) / 1000;
      // Faded in: seen, even if the player leaves before they walk off (owner, 10 Dec 2026).
      if (!faded && watcherPhase(t).kind !== "fadeIn") {
        faded = true;
        markWatcherSeen(state, baseid);
        tellSeen(state);
      }
      const here = renderer.shown?.bounds;
      const gone = watcherPhase(t).kind === "gone";
      for (const walker of walkers) {
        const where = walker.at();
        if (here && where) walker.figure.place(here, where);
        const walked = watcherWalked(t, walker.speed);
        walker.figure.walkTo({ x: walker.walk.x * walked, y: walker.walk.y * walked });
        if (walker.figure instanceof KrampusShade) walker.figure.pose(t, walker.walk, walker.speed);
        else walker.figure.pose(t, walker.speed);
        walker.trail?.show(walked, gone);
      }
      if (glide && !glide.tick(time, windowOpen())) glide = null;
      if (gone) {
        stopWatchers();
        endLock();
        speak();
        return;
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };

  /**
   * Due: they come when the yard is in view (and Krampus's sheet is in, a few seconds at most), else
   * look again shortly; but never wait longer than {@link WATCHER_WAIT_MAX_SECONDS} of shown page:
   * then they come over whatever holds the yard (the camera stays put over a window).
   */
  const appearWhenShown = (): void => {
    timer = null;
    if (!alive) return;
    const now = performance.now();
    if (lookedAt !== null && !document.hidden) waitedMs += now - lookedAt;
    lookedAt = now;
    const waitingForKrampus = shade !== null && !shade.ready && Date.now() - (waitedSince ??= Date.now()) < KRAMPUS_WAIT_MS;
    const busy = yardHidden() || waitingForKrampus;
    const waitedOut = !document.hidden && waitedMs >= WATCHER_WAIT_MAX_SECONDS * 1000;
    if (busy && !waitedOut) {
      timer = setTimeout(appearWhenShown, WATCHER_RETRY_MS);
      return;
    }
    if (busy && !toldBusy) {
      toldBusy = true;
      reportCaughtInfo("Frostmaw scene: watchers came over a busy yard", blockers());
    }
    void appear().catch(failed);
  };

  if (printsAtOpen) void layPrints().then(() => {
    prints?.show(0, true);
    hoofPrints?.show(0, true);
  });
  if (storm) {
    if (key !== null) playedStep = key;
    renderer.setFrostStorm(true, "sweep");
  }
  if (watching) {
    const delay = watcherDelayOverride() ?? watcherDelayMs();
    startLock(delay);
    timer = setTimeout(appearWhenShown, delay);
  }
  if (import.meta.env.DEV) {
    // For the checks and clips: the watchers now, the camera on their spot, the storm by hand.
    (globalThis as Record<string, unknown>)["__frostChain"] = {
      watcher: () => {
        if (timer) clearTimeout(timer);
        if (!lock.shown) startLock(0);
        void appear().catch(failed);
      },
      focus: () => {
        const at = spot();
        if (at) scene.centreOn(at.x + 60, at.y + 60);
      },
      storm: (on: boolean) => renderer.setFrostStorm(on, on ? "sweep" : "thaw"),
      // Where the shaman's feet are on screen (CSS px), null while it is not there: for the clips' crops.
      where: () => {
        const first = walkers[0];
        if (!first) return null;
        const point = first.figure.view.getGlobalPosition();
        return { x: point.x, y: point.y };
      },
      // Where Krampus's feet are on screen (CSS px), null outside scene 2.
      whereKrampus: () => {
        const second = walkers[1];
        if (!second) return null;
        const point = second.figure.view.getGlobalPosition();
        return { x: point.x, y: point.y };
      },
      locked: () => lock.shown,
      // The shaman's line for this scene's step now (pictures, checks).
      speak: () => speak(),
      // Seconds since the watchers began to appear, null before: for the clips' timing.
      since: () => (appearedAt === null ? null : (performance.now() - appearedAt) / 1000),
      prints: () =>
        void layPrints().then(() => {
          prints?.show(0, true);
          hoofPrints?.show(0, true);
        }),
      // The server's fast-forward (`raid/dev/frostchain`); the next yard load plays the next step.
      set: (options: Parameters<typeof devFrostChain>[0]) => devFrostChain(options),
      // A wild raid due now (`raid/dev/due`): after the chain, half of them are Frostmaw's.
      due: () => makeRaidDue(),
      // Forgets that the watchers were seen in this browser: the next yard visit brings them again.
      forget: () => forgetWatcherSeen(baseid),
      state,
    };
  }

  return () => {
    alive = false;
    if (timer) clearTimeout(timer);
    if (sayTimer) clearTimeout(sayTimer);
    says?.destroy();
    says = null;
    stopGlide();
    stopWatchers();
    endLock();
    for (const laid of [prints, hoofPrints]) {
      if (!laid) continue;
      renderer.leaveBuildings(laid.view);
      laid.destroy();
    }
    prints = null;
    hoofPrints = null;
    // The storm stays while the player stays: this teardown is also the yard's store being
    // read afresh (a repair done, a reload). Leaving the yard screen destroys the renderer
    // and the storm with it; another yard in the same screen ends it above. It comes
    // back on a later visit only with the scene not yet seen (owner, 10 Dec 2026).
    if (import.meta.env.DEV) delete (globalThis as Record<string, unknown>)["__frostChain"];
  };
};

YARD_PLUGINS.push(frostChainPlugin);
