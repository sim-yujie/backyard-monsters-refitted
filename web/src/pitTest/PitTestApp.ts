import { Application, Container } from "pixi.js";
import "pixi.js/graphics";
import "pixi.js/mesh";
import "pixi.js/sprite-tiling";
import "pixi.js/text";
import "pixi.js/text-bitmap";
import "pixi.js/sprite-nine-slice";
import { chooseAntialias } from "@/app/antialias";
import { guardTick } from "@/app/guardedTick";
import { usePlainPictures } from "@/app/plainPictures";
import { SceneManager, type Scene } from "@/app/SceneManager";
import { SceneName } from "@/app/sceneName";
import { AttackScene } from "@/app/scenes/AttackScene";
import { guardUniformSync } from "@/app/uniformSyncGuard";
import { gpuTextureLimit } from "@/game/textureLimit";
import { createOverlay } from "@/ui/overlay";
import { PitTest } from "./PitTest";
import { SetupScreen } from "./SetupScreen";

/**
 * The Pit test page's shell: the game's renderer, overlay and scene manager
 * (`app/App.ts`) without the game around them, and two screens, the setup and
 * the real attack scene. The attack scene's own ways out (the map, the yard)
 * lead to the setup here. Returns its stop.
 */
export const startPitTest = (host: HTMLElement): (() => void) => {
  const pixi = new Application();
  let stopped = false;
  let teardown = (): void => {};

  const start = async (): Promise<void> => {
    // Titan One before anything draws canvas text with it (`App.ts`).
    await document.fonts?.load('400 16px "Titan One"').catch(() => []);
    usePlainPictures();
    await pixi.init({
      resizeTo: host,
      antialias: chooseAntialias().antialias,
      background: "#11141a",
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      preference: ["webgl", "webgpu"],
    });
    if (stopped) return;
    gpuTextureLimit(pixi.renderer);
    guardUniformSync(pixi.renderer);

    host.append(pixi.canvas);
    const stage = new Container();
    pixi.stage.addChild(stage);
    const overlay = createOverlay(host);
    const { width, height } = pixi.screen;
    const scenes = new SceneManager(stage, pixi.renderer, overlay, pixi.canvas, width, height);

    const test = new PitTest((scene) => scenes.goTo(scene));
    const setup = (): Scene => {
      let screen: SetupScreen | null = null;
      return {
        enter: (context) => {
          screen = new SetupScreen(context.overlay.content, test);
        },
        exit: () => screen?.destroy(),
      };
    };
    for (const name of [SceneName.YARD, SceneName.MAP, SceneName.LOGIN]) scenes.register(name, setup);
    scenes.register(SceneName.ATTACK, () => new AttackScene(test.plugins()));

    const onResize = (w: number, h: number): void => scenes.resize(w, h);
    pixi.renderer.on("resize", onResize);
    const watch = new ResizeObserver(() => pixi.resize());
    watch.observe(host);
    const tick = guardTick((seconds) => scenes.tick(seconds));
    pixi.ticker.add((ticker) => tick.run(ticker.deltaMS / 1000));
    await scenes.start(SceneName.YARD);

    teardown = () => {
      watch.disconnect();
      pixi.renderer.off("resize", onResize);
      scenes.destroy();
      overlay.destroy();
      pixi.destroy(true, { children: true });
    };
    if (stopped) teardown();
  };

  start().catch((error: unknown) => {
    console.error("The Pit test page did not start:", error);
    host.textContent = `The Pit test page did not start: ${error instanceof Error ? error.message : String(error)}`;
  });
  return () => {
    stopped = true;
    teardown();
  };
};
