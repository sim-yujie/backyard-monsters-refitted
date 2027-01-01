import { describe, expect, it, vi } from "vitest";
import { Camera } from "./Camera";
import { CameraGlide } from "./cameraGlide";

const camera = (): Camera => {
  const one = new Camera({ minZoom: 0.1, maxZoom: 4 });
  one.resize(1000, 600);
  one.setPosition(100, 50);
  return one;
};

describe("CameraGlide: the yard slides out from under a building's card (owner, 31 Dec 2026)", () => {
  it("reaches its spot within a third of a second, and says so once", () => {
    const eye = camera();
    const glide = new CameraGlide(eye);
    const done = vi.fn();
    glide.start({ x: 300, y: 50 }, false, done);
    glide.step(0.1);
    expect(eye.position.x).toBeGreaterThan(100);
    expect(eye.position.x).toBeLessThan(300);
    glide.step(0.1);
    glide.step(0.1);
    expect(eye.position).toEqual({ x: 300, y: 50 });
    expect(glide.running).toBe(false);
    glide.step(0.1);
    expect(done).toHaveBeenCalledOnce();
  });

  it("goes there at once for less motion", () => {
    const eye = camera();
    new CameraGlide(eye).start({ x: 300, y: 50 }, true);
    expect(eye.position).toEqual({ x: 300, y: 50 });
  });

  it("lets go when the camera is moved or zoomed by anything else", () => {
    for (const move of [(eye: Camera) => eye.setPosition(0, 0), (eye: Camera) => eye.zoomAt(2, { x: 500, y: 300 })]) {
      const eye = camera();
      const glide = new CameraGlide(eye);
      glide.start({ x: 300, y: 50 });
      glide.step(0.1);
      move(eye);
      const held = { ...eye.position };
      glide.step(0.1);
      expect(eye.position).toEqual(held);
      expect(glide.running).toBe(false);
    }
  });
});
