import { describe, expect, it } from "vitest";
import {
  CameraGlide,
  GLIDE_BACK_SECONDS,
  GLIDE_CANCEL_EVENTS,
  GLIDE_HOLD_SECONDS,
  GLIDE_OUT_SECONDS,
  glideEase,
  glidePhaseAt,
  type GlideCamera,
  type GlidePoint,
} from "./watcherGlide";

/** A camera over a 2000 x 1000 world on an 800 x 600 screen, clamped to the world as `Camera` is. */
const camera = (start: GlidePoint = { x: 600, y: 300 }, zoom = 1): GlideCamera & { position: GlidePoint; zoom: number } => {
  const width = 800 / zoom;
  const height = 600 / zoom;
  const clamp = (v: number, max: number): number => Math.min(Math.max(v, 0), max);
  const cam = {
    position: { ...start },
    zoom,
    dirty: false,
    setPosition(x: number, y: number) {
      cam.position = { x: clamp(x, 2000 - width), y: clamp(y, 1000 - height) };
    },
    centreOn(world: GlidePoint) {
      cam.setPosition(world.x - width / 2, world.y - height / 2);
    },
  };
  return cam;
};

const end = (GLIDE_OUT_SECONDS + GLIDE_HOLD_SECONDS + GLIDE_BACK_SECONDS) * 1000;

describe("the glide to the watcher", () => {
  it("eases out to frame it at the player's zoom, holds, and eases back to where the player was", () => {
    const cam = camera();
    const glide = new CameraGlide(cam, { x: 1000, y: 120 });
    expect(cam.position).toEqual({ x: 600, y: 300 });
    // Framed, but inside the world's top edge.
    expect(glide.target).toEqual({ x: 600, y: 0 });
    glide.tick(0);
    expect(cam.position).toEqual({ x: 600, y: 300 });
    glide.tick(500);
    expect(cam.position.y).toBeCloseTo(150, 5);
    glide.tick(GLIDE_OUT_SECONDS * 1000 + 10);
    expect(glide.phase).toBe("hold");
    expect(cam.position).toEqual({ x: 600, y: 0 });
    expect(cam.zoom).toBe(1);
    glide.tick((GLIDE_OUT_SECONDS + GLIDE_HOLD_SECONDS) * 1000 + 10);
    expect(glide.phase).toBe("back");
    expect(glide.tick(end + 1)).toBe(false);
    expect(glide.phase).toBe("done");
    expect(cam.position).toEqual({ x: 600, y: 300 });
  });

  it("plays once: done, it never moves the camera again", () => {
    const cam = camera();
    const glide = new CameraGlide(cam, { x: 1000, y: 120 });
    glide.tick(0);
    glide.tick(end + 1);
    cam.setPosition(100, 100);
    expect(glide.tick(end + 500)).toBe(false);
    expect(cam.position).toEqual({ x: 100, y: 100 });
  });

  it("phases and easing", () => {
    expect(glidePhaseAt(0)).toBe("out");
    expect(glidePhaseAt(GLIDE_OUT_SECONDS + 0.01)).toBe("hold");
    expect(glidePhaseAt(GLIDE_OUT_SECONDS + GLIDE_HOLD_SECONDS + 0.01)).toBe("back");
    expect(glidePhaseAt(end / 1000)).toBe("done");
    expect(glideEase(0)).toBe(0);
    expect(glideEase(0.5)).toBeCloseTo(0.5, 5);
    expect(glideEase(1)).toBe(1);
  });
});

describe("never fights the player", () => {
  for (const name of GLIDE_CANCEL_EVENTS) {
    it(`a ${name} ends it at once and leaves the camera where it is`, () => {
      const page = new EventTarget();
      const cam = camera();
      const glide = new CameraGlide(cam, { x: 1000, y: 120 });
      glide.listen(page);
      glide.tick(0);
      glide.tick(400);
      const there = { ...cam.position };
      page.dispatchEvent(new Event(name));
      expect(glide.phase).toBe("cancelled");
      expect(glide.tick(900)).toBe(false);
      expect(glide.tick(end + 1)).toBe(false);
      expect(cam.position).toEqual(there);
    });
  }

  it("a drag that moved the camera (or a zoom) ends it, and the camera stays where the player put it", () => {
    for (const move of [(cam: ReturnType<typeof camera>) => cam.setPosition(200, 250), (cam: ReturnType<typeof camera>) => (cam.zoom = 0.8)]) {
      const cam = camera();
      const glide = new CameraGlide(cam, { x: 1000, y: 120 });
      glide.tick(0);
      glide.tick(300);
      move(cam);
      const there = { ...cam.position };
      expect(glide.tick(350)).toBe(false);
      expect(glide.phase).toBe("cancelled");
      glide.tick(end + 1);
      expect(cam.position).toEqual(there);
    }
  });

  it("a window opening ends it where it is", () => {
    const cam = camera();
    const glide = new CameraGlide(cam, { x: 1000, y: 120 });
    glide.tick(0);
    glide.tick(600);
    const there = { ...cam.position };
    expect(glide.tick(650, true)).toBe(false);
    expect(glide.phase).toBe("cancelled");
    expect(cam.position).toEqual(there);
  });

  it("stops listening once over", () => {
    const page = new EventTarget();
    let listening = 0;
    const counted = {
      addEventListener: (...args: Parameters<EventTarget["addEventListener"]>) => {
        listening += 1;
        page.addEventListener(...args);
      },
      removeEventListener: (...args: Parameters<EventTarget["removeEventListener"]>) => {
        listening -= 1;
        page.removeEventListener(...args);
      },
    };
    const glide = new CameraGlide(camera(), { x: 1000, y: 120 });
    glide.listen(counted);
    expect(listening).toBe(GLIDE_CANCEL_EVENTS.length);
    glide.tick(0);
    glide.tick(end + 1);
    expect(listening).toBe(0);
  });
});
