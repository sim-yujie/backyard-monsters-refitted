import { markWastelandGone } from "@/api/wasteland";
import { reportCaughtErrorWithDetail } from "@/game/bugReport/errorReporter";
import { emergencePlaying } from "@/game/inferno/emergenceHold";
import { CameraGlide, GLIDE_OUT_SECONDS } from "@/game/raid/watcherGlide";
import { yardLookQuality } from "@/game/smooth/yardLook";
import { RIFT_SPOT, type FrozenRift } from "@/game/wasteland/FrozenRift";
import { RiftSnow } from "@/game/wasteland/RiftSnow";
import { LEAVING, LEAVING_CALM, WASTELAND_GONE_LINE, leavingLook, noteRiftGone } from "@/game/wasteland/riftLeaving";
import { yardToWorld } from "@/game/yard/YardGrid";
import { prefersReducedMotion } from "@/ui/reducedMotion";
import type { YardMounts } from "../yardPlugins";
import { screenBusy } from "./announcements";

/**
 * Plays the everyday portal's end on the own yard (`game/wasteland/riftLeaving.ts`),
 * for `frozenRift.ts`: Frostmaw's storm over the yard and the camera to the
 * portal, the squall, the word, and all back as it was. It waits for a quiet
 * moment (no window, no pop-up, the page shown); any input takes the camera
 * back and the snow goes on. For less motion or Low quality only the still
 * cloud, no storm and no camera.
 *
 * Left before the portal is covered, the server knows nothing and the next
 * visit plays it again. An error ends it at once with the portal gone: the
 * Throne's prizes and Krampus are the player's already.
 */

const FIRST_LOOK_MS = 1_200;
const LOOK_AGAIN_MS = 700;

type Mounts = Pick<YardMounts, "store" | "renderer" | "camera" | "overlay" | "scene" | "notices">;

export interface RiftLeaving {
  /** Seconds into the scene, null before it starts (pictures). */
  since(): number | null;
  stop(): void;
}

/** @param gone - The portal is under the snow: take it out of the yard. */
export const playRiftLeaving = (
  mounts: Mounts,
  rift: Pick<FrozenRift, "view">,
  gone: () => void,
  tell: () => Promise<unknown> = markWastelandGone,
): RiftLeaving => {
  const { store, renderer, camera, overlay, scene, notices } = mounts;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let frame = 0;
  let started: number | null = null;
  let snow: RiftSnow | null = null;
  let glide: CameraGlide | null = null;
  let stormMine = false;
  let covered = false;

  const windowOpen = (): boolean =>
    overlay.modal.childElementCount > 0 || document.querySelector(".popup-backdrop, .build-menu") !== null;
  const busy = (): boolean =>
    document.hidden ||
    screenBusy(mounts) ||
    emergencePlaying() ||
    windowOpen() ||
    scene.selectedBuilding() !== null ||
    scene.carrying() ||
    !renderer.shown?.bounds;

  const cover = (): void => {
    if (covered) return;
    covered = true;
    noteRiftGone(store.save.baseid);
    // Lost on the way, the next load plays the scene again: nothing else hangs on it.
    void tell().catch(() => {});
    gone();
  };

  const finish = (): void => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    glide?.cancel();
    glide = null;
    if (snow) {
      renderer.leaveBuildings(snow.view);
      snow.destroy();
      snow = null;
    }
    if (stormMine) renderer.setFrostStorm(false, "thaw");
    stormMine = false;
  };

  const start = (): void => {
    const calm = prefersReducedMotion() || yardLookQuality() === "low";
    const times = calm ? LEAVING_CALM : LEAVING;
    const squall = new RiftSnow(calm);
    snow = squall;
    let told = false;
    const place = (): void => {
      const bounds = renderer.shown?.bounds;
      if (!bounds) return;
      const at = yardToWorld(bounds, RIFT_SPOT.x, RIFT_SPOT.y);
      squall.view.position.set(at.x, at.y);
      squall.view.zIndex = rift.view.destroyed ? squall.view.zIndex : rift.view.zIndex + 1;
    };
    place();
    renderer.standAmongBuildings(squall.view);
    if (!calm) {
      if (!renderer.frostStorm) {
        renderer.setFrostStorm(true, "sweep");
        stormMine = true;
      }
      renderer.frostGust(times.clearing);
      const { x, y } = squall.view.position;
      glide = new CameraGlide(camera, { x, y: y - 90 }, times.clear + 1 - GLIDE_OUT_SECONDS);
      glide.listen(window);
    }
    const from = performance.now();
    started = from;
    const play = (now: number): void => {
      const t = Math.max(0, (now - from) / 1000);
      const look = leavingLook(t, times);
      place();
      squall.pose(t, look);
      if (!covered) rift.view.alpha = look.solid;
      if (glide && !glide.tick(now, windowOpen())) glide = null;
      if (!look.portal) cover();
      if (!told && look.blow >= 1) {
        told = true;
        notices.show("wasteland-gone", WASTELAND_GONE_LINE, { level: "info", timeoutMs: 8_000 });
      }
      if (look.over) finish();
      else frame = requestAnimationFrame(step);
    };
    const step = (now: number): void => {
      try {
        play(now);
      } catch (error) {
        cover();
        finish();
        reportCaughtErrorWithDetail("Frozen Wasteland leaving: error while it played", error instanceof Error ? (error.stack ?? error.message) : String(error));
      }
    };
    frame = requestAnimationFrame(step);
  };

  const look = (): void => {
    timer = null;
    if (busy()) timer = setTimeout(look, LOOK_AGAIN_MS);
    else start();
  };
  timer = setTimeout(look, FIRST_LOOK_MS);

  return {
    since: () => (started === null ? null : (performance.now() - started) / 1000),
    stop: () => {
      if (timer) clearTimeout(timer);
      timer = null;
      finish();
    },
  };
};
