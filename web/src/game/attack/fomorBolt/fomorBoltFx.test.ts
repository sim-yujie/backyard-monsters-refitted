import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { Texture, TextureSource } from "pixi.js";
import { describe, expect, it } from "vitest";
import { PROJECTILE_TICKS } from "../creepFx";
import { spriteFor } from "../monsterSprites";
import {
  CELL,
  DRAWN_PX,
  FIT,
  FomorBoltFx,
  IMPACT_TICKS,
  LAUNCH_FRAMES,
  LAUNCH_TICKS,
  MIN_BOLT_SIZE,
  type BoltLook,
  boltLasts,
  boltSize,
  boltPieces,
  paintedFomorBoltFrom,
  sheetUrl,
} from "./fomorBoltFx";

const from = { x: 100, y: 100 };
const to = { x: 220, y: 100 };
const looks: BoltLook[] = ["modern", "classic"];
const at = (age: number, look: BoltLook = "modern", a = from, b = to, low = false) =>
  boltPieces({ look, from: a, to: b, age, low });
const parts = (age: number, look: BoltLook = "modern") => [...new Set(at(age, look).map((p) => p.part))];

/** Fomor spits every ~9 ticks at every level (112 ms, measured at L1 and L6). */
const SWING_GAP_TICKS = 9;

describe("Fomor's painted bolt, the Void eclipse orb (owner's pick, 2 Dec 2026)", () => {
  it("flashes in front of his mouth only before his next spit", () => {
    expect(LAUNCH_FRAMES.length).toBeGreaterThanOrEqual(3);
    expect(LAUNCH_FRAMES.length).toBeLessThanOrEqual(4);
    expect(LAUNCH_TICKS).toBeLessThan(SWING_GAP_TICKS);
    for (const look of looks) {
      expect(parts(0, look)).toEqual(["launch", "bolt"]);
      expect(parts(LAUNCH_TICKS - 0.01, look)).toContain("launch");
      expect(parts(LAUNCH_TICKS, look)).toEqual(["bolt"]);
      const launch = at(0, look).find((p) => p.part === "launch" && p.layer === "core")!;
      expect(launch.x).toBeGreaterThan(from.x + DRAWN_PX.launch / 2);
    }
  });

  it("flies for the shot's flight, then bursts upright where it lands, and is gone", () => {
    for (const look of looks) {
      expect(parts(PROJECTILE_TICKS - 0.01, look)).toEqual(["bolt"]);
      expect(parts(PROJECTILE_TICKS, look)).toEqual(["impact"]);
      const impact = at(PROJECTILE_TICKS, look).find((p) => p.layer === "core")!;
      expect([impact.part, impact.x, impact.y, impact.rotation]).toEqual(["impact", to.x, to.y, 0]);
      expect(at(boltLasts(), look)).toEqual([]);
      expect(at(-1, look)).toEqual([]);
    }
    expect(IMPACT_TICKS).toBe(16);
    expect(boltLasts()).toBe(PROJECTILE_TICKS + IMPACT_TICKS);
  });

  it("points the orb along its arc", () => {
    const rising = at(2).find((p) => p.part === "bolt" && p.layer === "core")!;
    const falling = at(14).find((p) => p.part === "bolt" && p.layer === "core")!;
    expect(rising.rotation).toBeLessThan(0);
    expect(falling.rotation).toBeGreaterThan(0);
  });

  it("draws nothing behind his mouth, whichever way he spits", () => {
    for (const look of looks) {
      for (const angle of [0, 0.7, 1.6, 2.5, 3.14, -2.2, -1.2]) {
        const b = { x: from.x + Math.cos(angle) * 110, y: from.y + Math.sin(angle) * 110 };
        const ux = Math.cos(angle);
        const uy = Math.sin(angle);
        for (let age = 0; age < PROJECTILE_TICKS; age += 0.5) {
          for (const p of at(age, look, from, b)) {
            // The piece's back end: the launch's root, the orb's tail (both laid along +x in the cell).
            const half = (Math.abs(p.scaleX) * FIT) / 2;
            const backX = p.x - Math.cos(p.rotation) * half;
            const backY = p.y - Math.sin(p.rotation) * half;
            const behind = (backX - from.x) * ux + (backY - from.y) * uy;
            expect(behind, `${look} ${p.part} ${p.layer} angle ${angle} age ${age}`).toBeGreaterThan(-4);
          }
        }
      }
    }
  });

  it("lands its nose on the target and keeps the painting the right way up when it flies left", () => {
    const late = at(PROJECTILE_TICKS - 0.01).find((p) => p.part === "bolt" && p.layer === "core")!;
    const nose = late.x + Math.cos(late.rotation) * ((late.scaleX * FIT) / 2);
    expect(nose).toBeCloseTo(to.x, 0);
    const left = { x: from.x - 110, y: from.y };
    expect(at(8, "modern", from, left).find((p) => p.part === "bolt" && p.layer === "core")!.scaleY).toBeLessThan(0);
    expect(at(8).find((p) => p.part === "bolt" && p.layer === "core")!.scaleY).toBeGreaterThan(0);
  });

  it("is drawn at neon's sizes: a 44 px orb and a 54 px burst at 100% zoom", () => {
    const shot = { x: 400, y: 100 };
    const core = at(PROJECTILE_TICKS / 2, "modern", from, shot).find((p) => p.part === "bolt" && p.layer === "core")!;
    expect(core.scaleX * FIT).toBeCloseTo(DRAWN_PX.bolt, 5);
    expect(DRAWN_PX).toEqual({ bolt: 44, launch: 30, impact: 54 });
  });

  it("is smaller on his smaller levels, in step with his drawing (level 6 the full size)", () => {
    const sizes = [1, 2, 3, 4, 5, 6].map((level) => boltSize(spriteFor("G3", level)!));
    expect(sizes[0]).toBe(MIN_BOLT_SIZE);
    expect(sizes[2]).toBeCloseTo(0.78, 2);
    expect(sizes[4]).toBe(1);
    expect(sizes[5]).toBe(1);
    for (let i = 1; i < 5; i += 1) expect(sizes[i]).toBeGreaterThanOrEqual(sizes[i - 1]!);
    // Every part shrinks by the share; the launch still starts in front of his mouth.
    const shot = { x: 400, y: 100 };
    const pieces = (size?: number) => boltPieces({ look: "modern", from, to: shot, age: 4, ...(size === undefined ? {} : { size }) });
    const full = pieces().filter((p) => p.layer === "core");
    const small = pieces(0.5).filter((p) => p.layer === "core");
    for (const part of ["launch", "bolt"] as const) {
      const a = full.find((p) => p.part === part)!;
      const b = small.find((p) => p.part === part)!;
      expect(Math.abs(b.scaleY) / Math.abs(a.scaleY)).toBeCloseTo(0.5, 5);
    }
    expect(small.find((p) => p.part === "launch")!.x).toBeGreaterThan(from.x + (DRAWN_PX.launch * 0.5) / 2);
    const impact = boltPieces({ look: "classic", from, to, age: PROJECTILE_TICKS, size: 0.5 }).find((p) => p.layer === "core")!;
    expect(impact.scaleX * FIT).toBeCloseTo(DRAWN_PX.impact * 0.5, 5);
  });

  it("paints each look untinted over a dark copy, with added light in Modern only (not on low effects)", () => {
    const layers = (look: BoltLook, low = false) =>
      at(8, look, from, to, low).filter((p) => p.part === "bolt").map((p) => p.layer);
    expect(layers("modern")).toEqual(["ink", "core", "glow"]);
    expect(layers("modern", true)).toEqual(["ink", "core"]);
    expect(layers("classic")).toEqual(["ink", "core"]);
    const [ink, core] = at(8, "classic");
    expect(core!.tint).toBe(0xffffff);
    expect(ink!.alpha).toBeLessThan(1);
    expect(Math.abs(ink!.scaleY)).toBeGreaterThan(Math.abs(core!.scaleY));
  });

  it("is on unless the address asks for the old orb", () => {
    expect(paintedFomorBoltFrom("")).toBe(true);
    expect(paintedFomorBoltFrom("?fomorbolt=old")).toBe(false);
    expect(paintedFomorBoltFrom("?fomorbolt=OLD")).toBe(false);
    // Round 2's other takes are gone: an old film link gets the void orb.
    expect(paintedFomorBoltFrom("?fomorbolt=lance")).toBe(true);
  });

  it("has a sheet per look on disk", () => {
    for (const look of looks) {
      expect(sheetUrl(look)).toBe(`/assets/fx/fomorbolt-void-${look}.webp`);
      expect(existsSync(resolve(__dirname, `../../../../../server/public${sheetUrl(look)}`)), look).toBe(true);
    }
  });
});

describe("FomorBoltFx", () => {
  const sheet = () =>
    new Texture({ source: new TextureSource({ width: CELL * 6, height: CELL * 3 }) });

  it("asks for its look's void sheet and draws once it is in", async () => {
    const asked: string[] = [];
    const fx = new FomorBoltFx({
      classic: true,
      low: false,
      load: (url) => {
        asked.push(url);
        return Promise.resolve(sheet());
      },
    });
    expect(fx.ready).toBe(false);
    fx.prepare();
    fx.prepare();
    await Promise.resolve();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("/assets/fx/fomorbolt-void-classic.webp");
    expect(fx.ready).toBe(true);
    fx.shoot(0, from, to);
    fx.update(4);
    expect(fx.root.children.filter((c) => c.visible)).toHaveLength(4); // launch and orb, each ink + painting
    fx.update(boltLasts());
    expect(fx.live).toBe(0);
    fx.destroy();
  });

  it("stays unready when the sheet fails, so today's orb is drawn", async () => {
    const warn = console.warn;
    console.warn = () => {};
    try {
      const fx = new FomorBoltFx({ classic: false, low: false, load: () => Promise.reject(new Error("offline")) });
      fx.prepare();
      await new Promise((settle) => setTimeout(settle, 0));
      expect(fx.failed).toBe(true);
      expect(fx.ready).toBe(false);
      fx.prepare();
      expect(fx.failed).toBe(true);
      fx.destroy();
    } finally {
      console.warn = warn;
    }
  });
});
