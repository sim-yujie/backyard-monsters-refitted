import { Application, Container, UPDATE_PRIORITY } from "pixi.js";
// Pixi teaches the renderer to draw each kind of object (tiling sprites,
// meshes, text, bitmap text, nine-slice sprites, graphics) when that kind's
// module first runs, and a renderer only learns the kinds known when it is
// made. Most of them are used only past the sign-in screen, whose code now
// arrives later (`gameScenes.ts`), so they are named here to be known before
// `pixi.init` (a yard with no ground otherwise). `vite.config.ts` fails the
// build if one ends up anywhere else.
import "pixi.js/graphics";
import "pixi.js/mesh";
import "pixi.js/sprite-tiling";
import "pixi.js/text";
import "pixi.js/text-bitmap";
import "pixi.js/sprite-nine-slice";
import { createOverlay, type Overlay } from "@/ui/overlay";
import {
  captureScreen,
  gameFrameOf,
  lastCaptureStats,
  setGameFrameSource,
  setScreenNameSource,
} from "@/game/bugReport/screenCapture";
import { PerfOverlay } from "@/ui/PerfOverlay";
import { SceneManager, type SceneFactory } from "./SceneManager";
import { usePlainPictures } from "./plainPictures";
import { antialiasLogLine, chooseAntialias } from "./antialias";
import { notePictureLoads, releaseOnLeave } from "./releaseOnLeave";
import { withHold, withPresence, withProtection } from "./presenceScene";
import { holdReload } from "./settingsReload";
import { withIdle } from "./idleScene";
import { withMusic } from "./musicScene";
import { withWatchYardLeave } from "@/game/watchYard";
import { onBattleOver } from "@/game/presence/battleOver";
import { type DisconnectReason, IdleWatch, idleDurationText, idleTimingsFor } from "@/game/presence/idleWatch";
import { IdleWarning } from "@/ui/IdleWarning";
import { dreamOnDisconnect, enterYardView, setYardViewDisconnect, yardViewAvailable } from "@/game/yard/ambient/yardView";
import { livingYardOn } from "@/game/yard/ambient/ship";
import { setScreenTune } from "@/game/sound/sound";
import { authGeneration, getAuthToken, holdRequests, onAnswer, onRefusal, signedOutToken } from "@/api/http";
import { fetchMaintenance } from "@/api/maintenance";
import { MaintenanceBanner } from "@/ui/MaintenanceBanner";
import { MaintenanceWatch } from "./maintenanceWatch";
import { SIGNED_OUT_TEXT, watchSignedOut } from "./signedOutWatch";
import { stayProtected } from "@/api/presence";
import { ProtectionWatch, protectionTimingsFor } from "@/game/presence/protectionWatch";
import { onPlannerActivity } from "@/game/presence/plannerActivity";
import { yardAttack } from "@/game/presence/yardAttack";
import { StayProtectedPrompt } from "@/ui/StayProtectedPrompt";
import { CHECK_FIRST_TEXT, answerBotCheck, fetchBotCheck, forceBotCheck, isCheckFirstRefusal } from "@/api/botCheck";
import { devBotCheckButtonWanted, mountDevBotCheckButton } from "@/ui/devBotCheckButton";
import { BotCheckWatch } from "@/game/presence/botCheckWatch";
import { PlayTurnstile } from "@/game/presence/playTurnstile";
import { TURNSTILE_INVISIBLE_SITE_KEY } from "@/config";
import { fetchTurnstileStatus, reportTurnstile } from "@/api/playTurnstile";
import { loadTurnstile } from "@/app/scenes/turnstile";
import { BotCheckCard } from "@/ui/BotCheckCard";
import { BootScene } from "./scenes/BootScene";
import { logout, pauseSession } from "@/api/auth";
import { banWords } from "@/api/moderation";
import { worldChat } from "@/game/chat/chatSession";
import { setSignInNotice } from "./signInNotice";
import { LoginScene } from "./scenes/LoginScene";
import { AwayScene, awayText } from "./scenes/AwayScene";
import { SceneName } from "./sceneName";
import { INFERNO_YARD, MAIN_YARD, setOwnYardTarget } from "@/game/yard/ownYards";
import { guardTick } from "./guardedTick";
import { bindDominion, takeDominion } from "./dominionRoute";
import type { GameScenes } from "./gameScenes";
import { gameScenesSource } from "./gameLoader";
import { lazyScene } from "./lazyScene";
import { makeRaidDue } from "@/api/raid";
import { raidWatch } from "@/game/raid/raidWatch";
import { gpuTextureLimit } from "@/game/textureLimit";
import { reportGraphicsProblem, watchGraphics } from "@/game/graphicsLog";
import { reportCaughtErrorNow } from "@/game/bugReport/errorReporter";
import { graphicsStoppedNotice } from "@/ui/GraphicsStoppedNotice";
import { watchGraphicsStopped } from "./graphicsStopped";
import { guardUniformSync } from "./uniformSyncGuard";
import { graphicsStartError } from "./graphicsOff";
import { classicLook, setClassicLook } from "@/game/classicLook";
import { handToRoom } from "@/game/wasteland/roomEntry";
import { applySkin } from "@/ui/skin";
// A type only: the dev hook's code is loaded on demand, in DEV alone.
import type { DevDefenceOptions } from "@/game/defences/devWatchDefence";

/** Loads Titan One (#223) before anything draws canvas text with it; see the
 * comment in `start()`. `document.fonts` is missing in some test environments
 * (jsdom), so this is a no-op there rather than a thrown error. */
async function loadTitanOne(): Promise<void> {
  const fonts = (document as { fonts?: FontFaceSet }).fonts;
  if (!fonts) return;
  try {
    await fonts.load('400 16px "Titan One"');
  } catch {
    // Fallback stack takes over; see the comment in `start()`.
  }
}

/**
 * The application shell.
 *
 * Owns the Pixi renderer, the HTML overlay above it and the scene manager that
 * decides what is on screen. Nothing game-specific lives here: scenes do the
 * work, App only keeps the canvas the right size and the clock running.
 */
export class App {
  readonly pixi: Application;
  readonly stage: Container;

  private overlay: Overlay | null = null;
  private perf: PerfOverlay | null = null;
  private scenes: SceneManager | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private idle: IdleWatch | null = null;
  private idleWarning: IdleWarning | null = null;
  private protection: ProtectionWatch | null = null;
  private stayPrompt: StayProtectedPrompt | null = null;
  private botCheck: BotCheckWatch | null = null;
  private playTurnstile: PlayTurnstile | null = null;
  private botCheckCard: BotCheckCard | null = null;
  private stopHearing: (() => void) | null = null;
  private stopTeam: (() => void) | null = null;
  private stopSignedOut: (() => void) | null = null;
  /** Gives the requests back that the away screen held ({@link holdRequests}). */
  private releaseRequests: (() => void) | null = null;
  private maintenance: MaintenanceWatch | null = null;
  private stopGraphicsWatch: (() => void) | null = null;
  private stopGraphicsStopped: (() => void) | null = null;
  private stopRelease: (() => void) | null = null;

  constructor(private readonly host: HTMLElement) {
    this.pixi = new Application();
    this.stage = new Container();
  }

  async start(): Promise<void> {
    // Titan One (#223) is drawn straight to canvas by Phaser/Pixi text and
    // bitmap-font atlases (YardBuildings, YardJobBars, YardHatchMarks,
    // creepFx, LabelLayer, BlueprintLayer). Canvas text, unlike DOM text,
    // does not get redrawn when a web font finishes loading after the first
    // paint, so a scene built before the font is ready would be stuck
    // showing the fallback sans-serif. Nothing in index.html's markup is a
    // text node, so the browser has no reason to start fetching the font on
    // its own; this is what asks for it. Best-effort: an old browser without
    // the Font Loading API, or a font request that fails, still renders —
    // just with the fallback stack from --font-display/--font-body.
    await loadTitanOne();

    // Pictures load on the page as plain `<img>` pictures, not as ImageBitmaps
    // and not in Pixi's worker pool (`plainPictures.ts`, beta 8): each is held
    // once, not kept decoded on the page as well as on the graphics card.
    usePlainPictures();
    // Every ImageBitmap Pixi decodes is noted, to be closed when the page is
    // left for good (`releaseOnLeave.ts`, patch 7.12). With plain pictures the
    // texture loader makes none, so this only matters if that ever changes.
    notePictureLoads();

    // Antialiasing off where WebGL draws in software, with no graphics card
    // (owner, 17 Dec 2026): there it was ~40% of every frame. Decided before
    // the renderer is made, since it cannot change afterwards (`antialias.ts`).
    const smoothing = chooseAntialias();
    // eslint-disable-next-line no-console
    console.info(antialiasLogLine(smoothing));

    try {
      await this.pixi.init({
        // The canvas fills the game area (#game-root, pinned to the screen by
        // CSS) and `resizeTo` keeps the backing store in step. Not `window`:
        // on an iPhone a pinch zoom makes innerWidth/innerHeight report the
        // zoomed (smaller) size, a resize then shrinks the canvas, and when the
        // zoom goes back iOS often sends no resize, so the yard stayed in the
        // top-left corner (bug #51). The element's own size is its layout size,
        // which zoom never changes.
        resizeTo: this.host,
        antialias: smoothing.antialias,
        background: "#11141a",
        // Render at the display's true pixel density, capped so a 3x phone does
        // not ask the GPU for nine times the work for no visible gain.
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        autoDensity: true,
        // WebGL, else WebGPU; never Pixi's plain-canvas fallback, which cannot
        // draw the game (a broken screen). With neither, init throws and the
        // player gets the "graphics are off" message (`graphicsOff.ts`).
        preference: ["webgl", "webgpu"],
      });
    } catch (error) {
      throw graphicsStartError(error);
    }

    // The graphics card's texture limit, read before any picture is asked for:
    // the yard cuts building strips bigger than it (a black box otherwise) and
    // the monster sheets are fetched in a copy it can hold.
    gpuTextureLimit(this.pixi.renderer);
    // A context lost again as it came back left Pixi's uniform upload throwing every frame (`uniformSyncGuard.ts`).
    guardUniformSync(this.pixi.renderer);
    // A lost graphics context goes to the owner's dashboard with the card's
    // name and limit, for old phones that run out of graphics memory.
    this.stopGraphicsWatch = watchGraphics(this.pixi.renderer);
    // Graphics lost and not back: "Graphics stopped" with a Reload button over the blank screen (patch 9.3).
    this.stopGraphicsStopped = this.watchStopped();
    // Leaving the page (reload, another site) closes the decoded pictures, so a
    // reload does not hold two yards at once on a phone.
    this.stopRelease = releaseOnLeave({ stopDrawing: () => this.pixi.ticker.stop() });

    const canvas = this.pixi.canvas;
    this.host.append(canvas);
    this.pixi.stage.addChild(this.stage);

    this.overlay = createOverlay(this.host);
    // Backtick toggles a frame-time readout; costs nothing while hidden.
    this.perf = new PerfOverlay(this.pixi, this.host);

    this.scenes = new SceneManager(
      this.stage,
      this.pixi.renderer,
      this.overlay,
      canvas,
      this.pixi.screen.width,
      this.pixi.screen.height,
    );

    // The bug report's screenshot reads the game right after a fresh render,
    // and its "which screen" is the scene on show.
    setGameFrameSource(() => gameFrameOf(this.pixi));
    if (import.meta.env.DEV) {
      // Dev console: `await __bugReportShot.capture()` takes one, `.stats()` says what it held.
      (window as unknown as Record<string, unknown>).__bugReportShot = { capture: captureScreen, stats: lastCaptureStats };
    }
    setScreenNameSource(() => this.scenes?.activeScene ?? null);

    // "Stay protected?" nine minutes after the last real game action (#275),
    // on the server's clock. Every answer carrying `lastAction` moves it: the
    // presence ping's, the tap's, and every real action's own. A dev build
    // takes `?protect=40,20` (seconds) to test.
    const prompt = new StayProtectedPrompt(this.host, () => protection.stay());
    const protection = new ProtectionWatch({
      timings: protectionTimingsFor(window.location.search, import.meta.env.DEV),
      onShow: (endsAt) => prompt.show(endsAt),
      onHide: () => prompt.hide(),
      // Out of protection is disconnected, input or none (owner, 30 Oct).
      onLapse: (lapsed) => idle.lapse(lapsed),
      stay: stayProtected,
      account: getAuthToken,
      // A sign-out in the page stops it; the next sign-in starts it again (15 Dec 2026).
      signIn: authGeneration,
    });
    this.protection = protection;
    this.stayPrompt = prompt;

    // The in-game check (#273): the server asks for one when it sees bot-like
    // play, and says so as `checkPending` on the ping's answer and on every
    // real action's. It comes before both prompts: "Stay protected?" waits
    // while it is up (a tap would protect nothing), and so does "Still
    // there?", whose disconnect still comes on time.
    const card = new BotCheckCard(this.host, (taps, replay) => botCheck.choose(taps, replay));
    let idleWarnAt: number | null = null;
    let checkUp = false;
    const holdBack = (): void => protection.suppress(idleWarnAt !== null || checkUp);
    const botCheck = new BotCheckWatch({
      fetch: fetchBotCheck,
      answer: answerBotCheck,
      onShow: (view) => {
        checkUp = true;
        warning.hide();
        holdBack();
        card.show(view);
      },
      onHide: () => {
        checkUp = false;
        card.hide();
        if (idleWarnAt !== null) warning.show(idleWarnAt);
        holdBack();
      },
      account: getAuthToken,
      // A sign-out in the page stops it; the next sign-in starts it again (live bug, 15 Dec 2026).
      signIn: authGeneration,
    });
    this.botCheck = botCheck;
    this.botCheckCard = card;

    // The invisible Turnstile check (owner, 12 Dec 2026; record only): 20 s
    // after the first game screen, then every 30 minutes, a fresh token to the
    // server while the dashboard switch is on. Players see nothing.
    const playTurnstile = new PlayTurnstile({
      siteKey: TURNSTILE_INVISIBLE_SITE_KEY,
      status: fetchTurnstileStatus,
      report: reportTurnstile,
      load: loadTurnstile,
    });
    this.playTurnstile = playTurnstile;

    const stopAnswers = onAnswer(({ lastAction, now, checkPending }) => {
      if (typeof lastAction === "number") {
        protection.hear({ lastAction, ...(typeof now === "number" && { now }) });
      }
      if (typeof checkPending === "boolean") botCheck.hear(checkPending);
    });
    // A real action refused while a check waits (owner, 12 Dec 2026): the
    // check comes up (again), saying why. The refused window shows the same
    // words, the server's.
    const stopCheckFirst = onRefusal((error) => {
      if (!isCheckFirstRefusal(error)) return;
      card.nudge(CHECK_FIRST_TEXT);
      botCheck.remind();
    });
    // Work in the Yard Planner, which the server hears nothing of until Apply,
    // counts too: the watch taps "stay" for a player busy there, with the
    // plan, which the bot check reads as play (beta.4).
    const stopPlanner = onPlannerActivity((plan) => protection.active(plan));
    this.stopHearing = () => {
      stopAnswers();
      stopCheckFirst();
      stopPlanner();
    };

    // Ten minutes without input disconnects (#271). The 10 and the 1 minute
    // are `IDLE_TIMINGS`; a dev build takes `?idle=40,20` (seconds) to test.
    // Its "Still there?" comes first: "Stay protected?" waits while it is up,
    // and its button answers both when both are due.
    const scenes = this.scenes;
    // What the away screen says: idle input, or the protection run out (3 Nov).
    let awayReason: DisconnectReason = "idle";
    const warning = new IdleWarning(
      this.host,
      Date.now,
      () => {
        if (protection.due) protection.stay().catch(() => {});
      },
      // "Switch to Daydream" (owner, 5 Dec 2026), shown when the own Modern main yard is up.
      // None in production while the living yard is switched off (`game/yard/ambient/ship.ts`).
      livingYardOn() ? { available: yardViewAvailable, enter: () => void enterYardView() } : undefined,
    );
    const idle = new IdleWatch({
      timings: idleTimingsFor(window.location.search, import.meta.env.DEV),
      onWarn: (disconnectAt) => {
        idleWarnAt = disconnectAt;
        holdBack();
        if (!checkUp) warning.show(disconnectAt);
      },
      onCancelWarn: () => {
        idleWarnAt = null;
        warning.hide();
        holdBack();
      },
      onDisconnect: (reason) => {
        // On the own yard, the "Stay protected?" minute or the "Still there?"
        // countdown running out opens Daydream for the player instead of the
        // away screen (owner, 18 Dec 2026). It goes offline just as this does
        // (below), and a tap wakes them.
        if (dreamOnDisconnect()) return;
        awayReason = reason;
        protection.stop();
        botCheck.stop();
        playTurnstile.stop();
        // The away screen asks the server nothing (owner, 30 Nov 2026): the
        // maintenance watch pauses and every request is held back; Reconnect
        // reloads the page, whose start asks about maintenance first.
        this.maintenance?.pause();
        this.releaseRequests ??= holdRequests();
        // At once, not when the away screen opens: a tab in the background
        // draws no frames, so its screen change waits until it is shown.
        worldChat.stop();
        scenes.goTo(SceneName.AWAY);
      },
    });
    this.idle = idle;
    this.idleWarning = warning;

    // Daydream (owner, 5 Dec 2026, `game/yard/ambient/yardView.ts`): offline
    // as the away screen is, but the yard stays on screen and alive. Nothing
    // goes to the server from here on; its Back to game reloads the page.
    setYardViewDisconnect(() => {
      idleWarnAt = null;
      warning.hide();
      // Held off for good: the page is left only by a reload.
      idle.defer();
      protection.stop();
      prompt.hide();
      botCheck.stop();
      playTurnstile.stop();
      card.hide();
      this.maintenance?.pause();
      this.releaseRequests ??= holdRequests();
      worldChat.stop();
      // The yard music stops; only the weather sounds play.
      setScreenTune(null);
    });
    if (import.meta.env.DEV) {
      const dev = globalThis as Record<string, unknown>;
      dev["__idle"] = idle;
      dev["__protection"] = protection;
      dev["__yardAttack"] = yardAttack;
      // `__botCheck.force()` asks a local server for a check now (#273).
      dev["__botCheck"] = { watch: botCheck, force: forceBotCheck };
      // `VITE_BOTCHECK_DEV=1`: a "New bot check" button in the corner (playtest, no console needed).
      if (devBotCheckButtonWanted()) mountDevBotCheckButton(botCheck);
      // `__raid.watch.simulate({...})` pins a raid by hand; `__raid.due()` asks a local server for one now (#226).
      dev["__raid"] = { watch: raidWatch, due: makeRaidDue };
      // `__ownYard("inferno")` opens the own Inferno yard (beta 11, Moloch's raids), `__ownYard("main")` the main.
      dev["__ownYard"] = (kind: "main" | "inferno") => {
        setOwnYardTarget(kind === "inferno" ? INFERNO_YARD : MAIN_YARD);
        scenes.goTo(SceneName.YARD);
      };
      // `__defenceReplay.watch()` plays the stored defence fixture on the watch scene (#362).
      dev["__defenceReplay"] = {
        watch: async (options?: DevDefenceOptions) => {
          const [{ devDefenceRun }, { setWatchRun }] = await Promise.all([
            import("@/game/defences/devWatchDefence"),
            import("@/game/autoAttack/watchRun"),
          ]);
          setWatchRun(await devDefenceRun(options));
          scenes.goTo(SceneName.WATCH);
        },
      };
    }

    if (import.meta.env.DEV || import.meta.env.VITE_LAYOUT_CHECK === "1") {
      const dev = globalThis as Record<string, unknown>;
      // `__wastelandRoomPreview("classic")` opens the Frozen Wasteland's map room at its busiest, a yard's card
      // open, with no server (the layout check); it returns its close, which goes home to the yard. `helpedNew`:
      // the "who helped" note pops (patch 11.9); `thanksNew`: the helper's thank-you note (patch 11.10);
      // `everyday`: the everyday Wasteland, solo.
      dev["__wastelandRoomPreview"] = async (
        look: "modern" | "classic" = "modern",
        pick: string | null = "307",
        helpedNew = false,
        thanksNew = false,
        everyday = false
      ) => {
        const { previewEveryday, previewState } = await import("@/ui/wasteland/roomPreview");
        const was = classicLook();
        setClassicLook(look === "classic");
        document.documentElement.dataset["skin"] = "scrap";
        handToRoom({ save: null, notice: null, owner: null, preview: { state: everyday ? previewEveryday() : previewState(undefined, helpedNew, thanksNew), pick } });
        scenes.goTo(SceneName.WASTELAND);
        return () => {
          setClassicLook(was);
          applySkin();
          scenes.goTo(SceneName.YARD);
        };
      };
      // `__wastelandViewBarPreview("classic")`: a Wasteland yard's View bar at its longest (title, why it waits, Help attack)
      // over the yard on screen, with no server (the layout check); it returns its close.
      dev["__wastelandViewBarPreview"] = async (look: "modern" | "classic" = "modern") => {
        const { WastelandViewBar } = await import("@/ui/wasteland/WastelandViewBar");
        const was = classicLook();
        setClassicLook(look === "classic");
        document.documentElement.dataset["skin"] = "scrap";
        const host = this.overlay?.content;
        if (!host) return () => {};
        const bar = new WastelandViewBar({
          look: { owner: 2, ownerName: "agenttester", title: "Ice Throne · 100% destroyed", line: "Clear Keep 1, Keep 2, Keep 3, Keep 4, Keep 5, Keep 6 first.", go: "Help attack" },
          onAttack: () => {},
          onBack: () => {},
        }).mount(host);
        bar.setReady(true);
        return () => {
          bar.destroy();
          setClassicLook(was);
          applySkin();
        };
      };
    }

    // Every screen past sign-in keeps the player online (#242, `presenceScene.ts`)
    // and is watched for the idle disconnect, which an attack or a replay
    // (the Baiter's practice and a Watch included) holds off until it is left,
    // an attack until its battle is over.
    // "Stay protected?" waits while a Baiter test or its replay is up (#308).
    const game = (factory: SceneFactory, defer = false, simulation = false, over?: typeof onBattleOver): SceneFactory =>
      withPresence(
        withHold(withHold(withProtection(withIdle(factory, idle, { defer, ...(over && { over }) }), protection, { simulation }), botCheck), playTurnstile),
      );
    // Every screen asks for its own tune as it opens (`musicScene.ts`).
    // Every screen but the watched yard's own reload stops the dashboard's live yard watch (patch 11.4).
    const register = (name: SceneName, factory: SceneFactory) =>
      scenes.register(name, withMusic(name, withWatchYardLeave(name === SceneName.YARD, factory)));
    // The screens past sign-in come from their own script piece, fetched from
    // the start (`main.ts`, `gameLoader.ts`; beta 9 speed work).
    const later =
      (name: keyof GameScenes): SceneFactory =>
      () =>
        lazyScene(gameScenesSource, (scenes) => scenes[name]());
    register(SceneName.BOOT, () => new BootScene());
    register(SceneName.LOGIN, () => new LoginScene());
    register(SceneName.MAP, game(later("map")));
    register(SceneName.MAP_ROOM_1, game(later("mapRoom1")));
    register(SceneName.MAP_ROOM_2, game(later("mapRoom2")));
    register(SceneName.YARD, game(later("yard")));
    // A fight on screen holds back the reload a Style, Music or Monster detail change asks for (`settingsReload.ts`).
    const fight = (factory: SceneFactory): SceneFactory => withHold(factory, { hold: () => holdReload(() => "fight") });
    bindDominion(scenes);
    register(SceneName.DOMINION, game(takeDominion));
    register(SceneName.DOMINION_ATTACK, fight(game(takeDominion, true, false, onBattleOver)));
    register(SceneName.ATTACK, fight(game(later("attack"), true, false, onBattleOver)));
    register(SceneName.BAITER, fight(game(later("baiter"), true, true)));
    register(SceneName.BAITER_REPLAY, fight(game(later("baiterReplay"), true, true)));
    register(SceneName.WATCH, fight(game(later("watch"), true)));
    register(SceneName.RAID, fight(game(later("raid"), true)));
    register(SceneName.WASTELAND, game(later("wasteland")));
    register(
      SceneName.AWAY,
      () =>
        new AwayScene(
          awayText(
            awayReason,
            idleDurationText(
              awayReason === "protection" ? protection.timings.windowMs : idle.timings.disconnectMs,
            ),
          ),
          this.halt,
        ),
    );

    // Pixi's renderer resize; mirror it to the scenes.
    this.pixi.renderer.on("resize", this.handleResize);
    // Pixi only re-reads the game area's size on a window resize; this
    // catches every other change to it (phone toolbars, a devtools dock).
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.pixi.resize());
      this.resizeObserver.observe(this.host);
    }

    // Guarded: one throw in a scene's update must not stop Pixi asking for
    // the next frame (`guardedTick.ts`).
    const tick = guardTick((deltaSeconds) => this.scenes?.tick(deltaSeconds));
    this.pixi.ticker.add((ticker) => tick.run(ticker.deltaMS / 1000));
    // Pixi draws the stage on every frame; the map scene may say there is nothing new to draw
    // (`SceneContext.setRenderGate`), and the canvas then keeps showing the last frame. Every other
    // scene still draws on every frame. Same place in the frame as Pixi's own: after the scene.
    this.pixi.ticker.remove(this.pixi.render, this.pixi);
    this.pixi.ticker.add(
      () => {
        if (this.scenes?.wantsRender() ?? true) this.pixi.render();
      },
      undefined,
      UPDATE_PRIORITY.LOW,
    );

    // A ban from the game team signs the player out at once, saying why and
    // until when (the chat connection carries it, `game/chat/chatSession.ts`).
    this.stopTeam = worldChat.onTeam((event) => {
      if (event.kind !== "banned") return;
      protection.stop();
      botCheck.stop();
      playTurnstile.stop();
      logout();
      // A ban wave's suspension comes with no reason: the server's words say it (and how to appeal).
      setSignInNotice(!event.reason && event.text ? event.text : banWords(event.until, event.reason));
      scenes.goTo(SceneName.LOGIN);
    });

    // A sign-in lost while playing (another tab signed in, the session ran
    // out): the sign-in screen once, saying why, and no more requests with
    // the old token (`signedOutWatch.ts`, beta 10 server fix 1).
    this.stopSignedOut = watchSignedOut({
      onRefusal,
      currentToken: getAuthToken,
      lostToken: signedOutToken,
      signOut: () => {
        protection.stop();
        botCheck.stop();
        playTurnstile.stop();
        pauseSession();
        // Shown on every sign-in screen until the next sign-in: a late refusal
        // from a request already on its way may open the screen a second time.
        const generation = authGeneration();
        setSignInNotice(SIGNED_OUT_TEXT, { while: () => authGeneration() === generation });
        scenes.goTo(SceneName.LOGIN);
      },
    });

    // The maintenance switch (owner, 22 Nov 2026): a countdown card on every
    // screen, then everyone but the owner signed out at zero, the saved
    // session kept for Try again (`maintenanceWatch.ts`).
    const maintenanceBanner = new MaintenanceBanner(this.host);
    this.maintenance = new MaintenanceWatch({
      chat: worldChat,
      onRefusal,
      fetch: fetchMaintenance,
      signedIn: () => getAuthToken() !== null,
      banner: maintenanceBanner,
      signOut: () => {
        protection.stop();
        botCheck.stop();
        playTurnstile.stop();
        pauseSession();
        scenes.goTo(SceneName.LOGIN);
      },
    });
    this.maintenance.start();

    await this.scenes.start(SceneName.BOOT);
  }

  /**
   * Opens a scene from outside the app: only the layout check's own hooks use
   * it (main.ts, a dev build or VITE_LAYOUT_CHECK=1).
   */
  goTo(name: string): void {
    this.scenes?.goTo(name);
  }

  destroy(): void {
    this.stopTeam?.();
    this.stopTeam = null;
    this.stopSignedOut?.();
    this.stopSignedOut = null;
    this.releaseRequests?.();
    this.releaseRequests = null;
    this.maintenance?.stop();
    this.maintenance = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.idle?.destroy();
    this.idle = null;
    if (import.meta.env.DEV || import.meta.env.VITE_LAYOUT_CHECK === "1") {
      delete (globalThis as Record<string, unknown>)["__wastelandRoomPreview"];
      delete (globalThis as Record<string, unknown>)["__wastelandViewBarPreview"];
    }
    if (import.meta.env.DEV) {
      const dev = globalThis as Record<string, unknown>;
      delete dev["__idle"];
      delete dev["__protection"];
      delete dev["__yardAttack"];
      delete dev["__botCheck"];
      delete dev["__raid"];
      delete dev["__ownYard"];
      delete dev["__defenceReplay"];
    }
    this.idleWarning?.hide();
    this.idleWarning = null;
    this.stopHearing?.();
    this.stopHearing = null;
    this.protection?.stop();
    this.protection = null;
    this.stayPrompt?.hide();
    this.stayPrompt = null;
    this.botCheck?.stop();
    this.botCheck = null;
    this.botCheckCard?.hide();
    this.botCheckCard = null;
    this.playTurnstile?.destroy();
    this.playTurnstile = null;
    this.pixi.renderer.off("resize", this.handleResize);
    setGameFrameSource(null);
    bindDominion(undefined);
    this.scenes?.destroy();
    this.scenes = null;
    this.perf?.destroy();
    this.perf = null;
    this.overlay?.destroy();
    this.overlay = null;
    this.stopGraphicsWatch?.();
    this.stopGraphicsWatch = null;
    this.stopGraphicsStopped?.();
    this.stopGraphicsStopped = null;
    this.stopRelease?.();
    this.stopRelease = null;
    this.pixi.destroy(true, { children: true });
  }

  /**
   * "Graphics stopped" (`graphicsStopped.ts`). Reload first sends the lost context's report at once,
   * as a request that outlives the page: its own wait (10 s) may not have run out yet, and once
   * sent it is not sent twice (`graphicsLog.ts` sends a kind once a page load).
   */
  private watchStopped(): () => void {
    const renderer = this.pixi.renderer;
    let lostAt: number | null = null;
    const canvas = renderer.canvas as unknown as EventTarget;
    const noteLost = (): void => {
      lostAt ??= performance.now();
    };
    const noteBack = (): void => {
      lostAt = null;
    };
    canvas.addEventListener("webglcontextlost", noteLost);
    canvas.addEventListener("webglcontextrestored", noteBack);
    const notice = graphicsStoppedNotice(this.host, () => {
      const now = performance.now();
      const gone = lostAt === null ? "" : `, not back in ${Math.round((now - lostAt) / 1000)} s`;
      reportGraphicsProblem(
        "context-lost",
        "game canvas",
        `after ${Math.round((lostAt ?? now) / 1000)} s on the page${gone}, Reload pressed`,
        reportCaughtErrorNow,
      );
      window.location.reload();
    });
    const deviceLost = (renderer as { gpu?: { device?: { lost?: Promise<{ reason?: string }> } } }).gpu?.device?.lost;
    const stop = watchGraphicsStopped(canvas, notice, undefined, deviceLost);
    return () => {
      stop();
      canvas.removeEventListener("webglcontextlost", noteLost);
      canvas.removeEventListener("webglcontextrestored", noteBack);
    };
  }

  /** Stops the frame clock behind the disconnect screen (#271); the overlay is DOM and stays. */
  private readonly halt = (): void => {
    this.pixi.render();
    this.pixi.ticker.stop();
  };

  private readonly handleResize = (width: number, height: number): void => {
    this.scenes?.resize(width, height);
  };
}
